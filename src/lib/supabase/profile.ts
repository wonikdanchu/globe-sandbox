import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "./client";

export type ActivityType = "none" | "workout" | "work" | "hobby" | "rest" | "custom";

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  none: "선택 안 함",
  workout: "운동",
  work: "일",
  hobby: "취미 생활",
  rest: "휴식",
  custom: "직접 입력"
};

export const ACTIVITY_TYPES = (Object.keys(ACTIVITY_LABELS) as ActivityType[]).filter((type) => type !== "custom");
export const ACTIVITY_CUSTOM_MAX_LENGTH = 20;

export const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;
export const BIO_MAX_LENGTH = 100;
export const HANDLE_TAKEN_MESSAGE = "이미 사용 중인 아이디입니다.";
export const HANDLE_FORMAT_MESSAGE = "아이디는 영문 소문자, 숫자, 밑줄(_)로 3~20자까지 쓸 수 있어요.";

export type Profile = {
  id: string;
  handle: string;
  bio: string | null;
  avatar_path: string | null;
  activity: ActivityType;
  activity_custom: string | null;
  created_at: string;
  updated_at: string;
};

export type ProfileInput = {
  handle: string;
  bio: string | null;
  avatar_path: string | null;
};

export type UserSettings = {
  notify_interactions: boolean;
  notify_email: boolean;
  show_on_map: boolean;
};

export type SettingKey = keyof UserSettings;

export const DEFAULT_SETTINGS: UserSettings = {
  notify_interactions: true,
  notify_email: false,
  show_on_map: true
};

const PROFILE_COLUMNS = "id, handle, bio, avatar_path, activity, activity_custom, created_at, updated_at";
const SETTINGS_COLUMNS = Object.keys(DEFAULT_SETTINGS).join(", ");

/** Error whose message is safe to show to the user. */
export class ProfileError extends Error {
  code: string;
  constructor(message: string, code = "") {
    super(message);
    this.name = "ProfileError";
    this.code = code;
  }
}

export function toProfileError(error: unknown, fallback: string): ProfileError {
  if (error instanceof ProfileError) return error;
  const err = (error || {}) as { code?: string; message?: string; statusCode?: string | number; status?: number };
  const code = String(err.code || "");
  const message = err.message || "";
  if (code === "23505") return new ProfileError(HANDLE_TAKEN_MESSAGE, code);
  if (
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(message)
  ) {
    return new ProfileError("네트워크에 연결할 수 없어요. 인터넷 연결을 확인하고 다시 시도해 주세요.", "network");
  }
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || /bucket not found/i.test(message)) {
    return new ProfileError("프로필 저장소가 아직 준비되지 않았어요. 잠시 후 다시 시도해 주세요.", code);
  }
  if (code === "PGRST301" || code === "PGRST303" || /jwt expired/i.test(message)) {
    return new ProfileError("로그인이 만료되었어요. 다시 로그인해 주세요.", code);
  }
  if (code === "23514") return new ProfileError("입력한 내용이 형식에 맞지 않아요. 다시 확인해 주세요.", code);
  if (String(err.statusCode) === "413" || err.status === 413 || /exceeded the maximum allowed size|payload too large/i.test(message)) {
    return new ProfileError("사진 용량이 500KB를 넘어요. 다른 사진을 선택해 주세요.", "too_large");
  }
  return new ProfileError(fallback, code);
}

export function errorText(error: unknown, fallback: string): string {
  return toProfileError(error, fallback).message;
}

export function requireClient(): SupabaseClient {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) throw new ProfileError("로그인 설정이 아직 완료되지 않았어요.");
  return supabase;
}

export function normalizeHandle(value: string): string {
  return value.trim().toLowerCase().replace(/^@+/, "").trim();
}

export function isValidHandle(handle: string): boolean {
  return HANDLE_PATTERN.test(handle);
}

/** Counts code points, matching Postgres char_length. */
export function bioLength(value: string): number {
  return Array.from(value).length;
}

export function clampBio(value: string): string {
  return Array.from(value).slice(0, BIO_MAX_LENGTH).join("");
}

export function isValidBio(value: string): boolean {
  return bioLength(value) <= BIO_MAX_LENGTH;
}

export async function loadProfileAndSettings(
  userId: string
): Promise<{ profile: Profile | null; settings: UserSettings | null }> {
  const supabase = requireClient();
  const [profileResult, settingsResult] = await Promise.all([
    supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", userId).maybeSingle<Profile>(),
    supabase.from("user_settings").select(SETTINGS_COLUMNS).eq("user_id", userId).maybeSingle<UserSettings>()
  ]);
  const error = profileResult.error || settingsResult.error;
  if (error) throw toProfileError(error, "프로필을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
  return { profile: profileResult.data, settings: settingsResult.data };
}

export async function checkHandleAvailable(candidate: string): Promise<boolean> {
  const supabase = requireClient();
  const { data, error } = await supabase.rpc("is_handle_available", { candidate: normalizeHandle(candidate) });
  if (error) throw toProfileError(error, "아이디 중복을 확인하지 못했어요.");
  return data === true;
}

export async function saveProfile(userId: string, input: ProfileInput): Promise<Profile> {
  const handle = normalizeHandle(input.handle);
  const bio = (input.bio || "").trim();
  if (!isValidHandle(handle)) throw new ProfileError(HANDLE_FORMAT_MESSAGE);
  if (!isValidBio(bio)) throw new ProfileError(`자기소개는 ${BIO_MAX_LENGTH}자까지 쓸 수 있어요.`);

  const supabase = requireClient();
  const { data, error } = await supabase
    .from("profiles")
    .upsert(
      { id: userId, handle, bio: bio || null, avatar_path: input.avatar_path },
      { onConflict: "id" }
    )
    .select(PROFILE_COLUMNS)
    .single<Profile>();
  if (error) throw toProfileError(error, "프로필을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
  return data;
}

/** Updates only the avatar so unsaved edits in the form stay unsaved. */
export async function saveAvatarPath(userId: string, avatarPath: string | null): Promise<Profile> {
  const supabase = requireClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ avatar_path: avatarPath })
    .eq("id", userId)
    .select(PROFILE_COLUMNS)
    .single<Profile>();
  if (error) throw toProfileError(error, "프로필 사진을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
  return data;
}

export async function saveActivity(userId: string, activity: ActivityType, custom = ""): Promise<Profile> {
  const text = activity === "custom" ? custom.trim() : "";
  if (activity === "custom" && !text) throw new ProfileError("현재 상황을 입력해 주세요.");
  if (Array.from(text).length > ACTIVITY_CUSTOM_MAX_LENGTH) {
    throw new ProfileError(`현재 상황은 ${ACTIVITY_CUSTOM_MAX_LENGTH}자까지 쓸 수 있어요.`);
  }
  const supabase = requireClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ activity, activity_custom: text || null })
    .eq("id", userId)
    .select(PROFILE_COLUMNS)
    .single<Profile>();
  if (error) throw toProfileError(error, "현재 상황을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
  return data;
}

export async function saveSettings(userId: string, changes: Partial<UserSettings>): Promise<UserSettings> {
  const supabase = requireClient();
  const { data, error } = await supabase
    .from("user_settings")
    .upsert({ user_id: userId, ...changes }, { onConflict: "user_id" })
    .select(SETTINGS_COLUMNS)
    .single<UserSettings>();
  if (error) throw toProfileError(error, "설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
  return data;
}

/** Creates the default settings row without overwriting one that already exists. */
export async function ensureDefaultSettings(userId: string): Promise<UserSettings> {
  const supabase = requireClient();
  const { error } = await supabase
    .from("user_settings")
    .upsert({ user_id: userId, ...DEFAULT_SETTINGS }, { onConflict: "user_id", ignoreDuplicates: true });
  if (error) throw toProfileError(error, "기본 설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
  const result = await supabase
    .from("user_settings")
    .select(SETTINGS_COLUMNS)
    .eq("user_id", userId)
    .single<UserSettings>();
  if (result.error) throw toProfileError(result.error, "기본 설정을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
  return result.data;
}
