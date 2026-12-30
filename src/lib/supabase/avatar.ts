import { getSupabaseBrowserClient } from "./client";
import { ProfileError, requireClient, toProfileError } from "./profile";

const BUCKET = "avatars";
const AVATAR_SIZE = 256;
const AVATAR_QUALITY = 0.82;
const MAX_AVATAR_BYTES = 512000;
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;

export type CompressedAvatar = { blob: Blob; ext: "webp" | "jpg" };

function isHeic(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new ProfileError(
          isHeic(file)
            ? "이 브라우저에서는 HEIC 사진을 열 수 없어요. JPG나 PNG로 변환한 사진을 선택해 주세요."
            : "사진을 열 수 없어요. JPG, PNG, WebP 사진을 선택해 주세요."
        )
      );
    };
    image.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, AVATAR_QUALITY));
}

/** Center-crops to a 256px square. Re-encoding through canvas drops EXIF metadata. */
export async function compressAvatar(file: File): Promise<CompressedAvatar> {
  if (!file.type.startsWith("image/") && !isHeic(file)) {
    throw new ProfileError("이미지 파일만 선택할 수 있어요.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ProfileError("사진 파일이 너무 커요. 30MB 이하의 사진을 선택해 주세요.");
  }

  const image = await loadImage(file);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const side = Math.min(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext("2d");
  const failMessage = "사진을 처리하지 못했어요. 다른 사진을 선택해 주세요.";
  if (!context || !side) throw new ProfileError(failMessage);

  const draw = () => {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  };

  draw();
  let blob = await toBlob(canvas, "image/webp");
  let ext: CompressedAvatar["ext"] = "webp";
  if (!blob || blob.type !== "image/webp") {
    // Safari falls back to PNG. JPEG has no alpha, so paint a background first.
    context.fillStyle = "#0d131d";
    context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    draw();
    blob = await toBlob(canvas, "image/jpeg");
    ext = "jpg";
  }
  if (!blob) throw new ProfileError(failMessage);
  if (blob.size > MAX_AVATAR_BYTES) {
    throw new ProfileError("압축한 사진이 500KB를 넘어요. 다른 사진을 선택해 주세요.", "too_large");
  }
  return { blob, ext };
}

export async function uploadAvatar(userId: string, avatar: CompressedAvatar): Promise<string> {
  const supabase = requireClient();
  const path = `${userId}/avatar-${Date.now()}.${avatar.ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, avatar.blob, {
    contentType: avatar.blob.type,
    cacheControl: "31536000",
    upsert: false
  });
  if (error) throw toProfileError(error, "사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요.");
  return path;
}

export async function deleteAvatar(path: string): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) throw toProfileError(error, "사진을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.");
}

export async function deleteAvatarQuietly(path: string | null | undefined): Promise<void> {
  if (!path) return;
  try {
    await deleteAvatar(path);
  } catch {
    // A leftover file must not block the user.
  }
}

export function getAvatarUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const supabase = getSupabaseBrowserClient();
  return supabase ? supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null;
}
