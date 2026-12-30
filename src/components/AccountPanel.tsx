"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import type { useProfile } from "@/hooks/useProfile";
import {
  compressAvatar,
  deleteAvatar,
  deleteAvatarQuietly,
  getAvatarUrl,
  uploadAvatar,
  type CompressedAvatar
} from "@/lib/supabase/avatar";
import {
  BIO_MAX_LENGTH,
  HANDLE_FORMAT_MESSAGE,
  HANDLE_TAKEN_MESSAGE,
  ProfileError,
  bioLength,
  checkHandleAvailable,
  clampBio,
  ensureDefaultSettings,
  errorText,
  isValidHandle,
  normalizeHandle,
  saveAvatarPath,
  saveProfile,
  type Profile,
  type SettingKey
} from "@/lib/supabase/profile";
import styles from "./AuthSheet.module.css";
import LocationLabel from "./LocationLabel";

type ProfileStore = ReturnType<typeof useProfile>;
type HandleCheck = { handle: string; result: "available" | "taken" | "unknown" };

const NOTIFY_TOGGLES: Array<[SettingKey, string]> = [
  ["notify_interactions", "메시지·반응 알림"],
  ["show_on_map", "지도에 내 위치·상태 표시"],
  ["notify_email", "이메일 알림 수신"]
];

export function Avatar({ src, handle }: { src: string | null; handle: string }) {
  const [failed, setFailed] = useState("");
  if (src && failed !== src) {
    return <img className={styles.avatar} src={src} alt="프로필 사진" width={56} height={56} onError={() => setFailed(src)} />;
  }
  return (
    <span className={styles.avatar} aria-hidden="true">
      {handle ? (
        handle.charAt(0).toUpperCase()
      ) : (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="12" cy="8.5" r="3.75" />
          <path d="M4.75 19.5c1.2-3.4 4-5 7.25-5s6.05 1.6 7.25 5" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

function useHandleCheck(handle: string, enabled: boolean): HandleCheck["result"] | "checking" | "idle" {
  const [check, setCheck] = useState<HandleCheck | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const timer = window.setTimeout(() => {
      checkHandleAvailable(handle)
        .then((ok) => active && setCheck({ handle, result: ok ? "available" : "taken" }))
        .catch(() => active && setCheck({ handle, result: "unknown" }));
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [handle, enabled]);
  if (!enabled) return "idle";
  return check && check.handle === handle ? check.result : "checking";
}

function ProfileForm({
  userId,
  profile,
  onSaved
}: {
  userId: string;
  profile: Profile | null;
  onSaved: ProfileStore["setProfile"];
}) {
  const id = useId();
  const [handleInput, setHandleInput] = useState(profile?.handle ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [draft, setDraft] = useState<{ avatar: CompressedAvatar; url: string } | null>(null);
  const [busy, setBusy] = useState<"" | "avatar" | "save">("");
  const [takenHandle, setTakenHandle] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);

  const handle = normalizeHandle(handleInput);
  const valid = isValidHandle(handle);
  const unchanged = !!profile && handle === profile.handle;
  const checked = useHandleCheck(handle, valid && !unchanged);
  const availability = takenHandle && takenHandle === handle ? "taken" : checked;
  const avatarSrc = draft?.url ?? getAvatarUrl(profile?.avatar_path);
  const dirty =
    !profile || handle !== profile.handle || bio.trim() !== (profile.bio ?? "");

  useEffect(() => {
    if (!draft) return;
    return () => URL.revokeObjectURL(draft.url);
  }, [draft]);

  async function run(kind: "avatar" | "save", fallback: string, task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  }

  function onPickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void run("avatar", "사진을 처리하지 못했어요. 다른 사진을 선택해 주세요.", async () => {
      const avatar = await compressAvatar(file);
      if (!profile) {
        setDraft({ avatar, url: URL.createObjectURL(avatar.blob) });
        return;
      }
      const previous = profile.avatar_path;
      const path = await uploadAvatar(userId, avatar);
      let saved: Profile;
      try {
        saved = await saveAvatarPath(userId, path);
      } catch (err) {
        void deleteAvatarQuietly(path);
        throw err;
      }
      onSaved(saved);
      void deleteAvatarQuietly(previous);
      setNotice("프로필 사진을 변경했어요.");
    });
  }

  function onRemoveAvatar() {
    if (!profile) {
      setDraft(null);
      setError("");
      return;
    }
    const previous = profile.avatar_path;
    if (!previous) return;
    void run("avatar", "사진을 삭제하지 못했어요.", async () => {
      // Clear the reference first so a failed request never leaves a broken image.
      onSaved(await saveAvatarPath(userId, null));
      try {
        await deleteAvatar(previous);
        setNotice("프로필 사진을 삭제했어요.");
      } catch {
        setNotice("프로필에서 사진을 지웠어요.");
      }
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) {
      setNotice("");
      setError(HANDLE_FORMAT_MESSAGE);
      return;
    }
    if (availability === "taken") return;
    void run("save", "프로필을 저장하지 못했어요.", async () => {
      try {
        if (profile) {
          const saved = await saveProfile(userId, { handle, bio, avatar_path: profile.avatar_path });
          setHandleInput(saved.handle);
          setBio(saved.bio ?? "");
          onSaved(saved);
          setNotice("프로필을 저장했어요.");
          return;
        }
        const path = draft ? await uploadAvatar(userId, draft.avatar) : null;
        const [profileResult, settingsResult] = await Promise.allSettled([
          saveProfile(userId, { handle, bio, avatar_path: path }),
          ensureDefaultSettings(userId)
        ]);
        if (profileResult.status === "rejected") {
          void deleteAvatarQuietly(path);
          throw profileResult.reason;
        }
        // The profile exists now; missing settings fall back to defaults and are created on the first toggle.
        onSaved(profileResult.value, settingsResult.status === "fulfilled" ? settingsResult.value : undefined);
      } catch (err) {
        if (err instanceof ProfileError && err.code === "23505") {
          setTakenHandle(handle);
          return;
        }
        throw err;
      }
    });
  }

  let hint = HANDLE_FORMAT_MESSAGE;
  let hintTone = "";
  if (handle && !valid) hintTone = styles.hintError;
  else if (availability === "checking") hint = "사용할 수 있는 아이디인지 확인 중…";
  else if (availability === "available") {
    hint = "사용할 수 있는 아이디예요.";
    hintTone = styles.hintOk;
  } else if (availability === "taken") {
    hint = HANDLE_TAKEN_MESSAGE;
    hintTone = styles.hintError;
  } else if (availability === "unknown") hint = "중복 확인을 하지 못했어요. 저장할 때 다시 확인해요.";
  else if (unchanged) hint = "";

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <div className={styles.avatarRow}>
        {!profile && <Avatar src={avatarSrc} handle={handle} />}
        <div className={styles.avatarActions}>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
          <button type="button" className={styles.small} disabled={!!busy} onClick={() => fileRef.current?.click()}>
            {busy === "avatar" ? "처리 중…" : avatarSrc ? "사진 변경" : "사진 선택"}
          </button>
          {avatarSrc && (
            <button type="button" className={styles.link} disabled={!!busy} onClick={onRemoveAvatar}>
              사진 삭제
            </button>
          )}
          {!avatarSrc && !profile && <span className={styles.optional}>선택 사항</span>}
        </div>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${id}-handle`}>
          아이디
        </label>
        <div className={styles.handleBox} data-invalid={hintTone === styles.hintError}>
          <input
            id={`${id}-handle`}
            className={styles.handleInput}
            type="text"
            name="username"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="my_id"
            aria-describedby={`${id}-hint`}
            aria-invalid={hintTone === styles.hintError}
            value={handleInput}
            readOnly={busy === "save"}
            onChange={(event) => {
              setHandleInput(event.target.value.replace(/^\s*@+/, ""));
              setError("");
              setNotice("");
            }}
            onBlur={() => setHandleInput(handle)}
          />
        </div>
        {hint && (
          <p id={`${id}-hint`} className={`${styles.hint} ${hintTone}`} aria-live="polite">
            {hint}
          </p>
        )}
      </div>

      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label className={styles.label} htmlFor={`${id}-bio`}>
            자기소개 <span className={styles.optional}>선택 사항</span>
          </label>
          <span className={styles.counter}>
            {bioLength(bio)}/{BIO_MAX_LENGTH}
          </span>
        </div>
        <textarea
          id={`${id}-bio`}
          className={styles.textarea}
          rows={2}
          placeholder="나를 짧게 소개해 주세요."
          value={bio}
          readOnly={busy === "save"}
          onChange={(event) => {
            setBio(clampBio(event.target.value));
            setNotice("");
          }}
        />
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      <button
        type="submit"
        className={styles.primary}
        disabled={!!busy || !dirty || availability === "taken"}
      >
        {busy === "save" ? "저장 중…" : profile ? "저장" : "시작하기"}
      </button>
    </form>
  );
}

function ToggleGroup({
  title,
  items,
  store,
  children
}: {
  title: string;
  items: Array<[SettingKey, string]>;
  store: ProfileStore;
  children?: ReactNode;
}) {
  return (
    <section className={styles.group} aria-label={title}>
      <h3 className={styles.label}>{title}</h3>
      {items.map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="switch"
          aria-checked={store.settings[key]}
          className={styles.toggle}
          onClick={() => store.toggleSetting(key, !store.settings[key])}
        >
          <span>{label}</span>
          <span className={styles.switch} aria-hidden="true" />
        </button>
      ))}
      {children}
    </section>
  );
}

export default function AccountPanel({
  userId,
  email,
  locationName,
  store,
  showSettings,
  onOpenSettings
}: {
  userId: string;
  email: string;
  locationName: string;
  store: ProfileStore;
  showSettings: boolean;
  onOpenSettings: () => void;
}) {
  const { profile } = store;

  if (store.status === "loading" || store.status === "idle") {
    return (
      <p className={styles.text} role="status">
        프로필을 불러오는 중…
      </p>
    );
  }

  if (store.status === "error") {
    return (
      <div className={styles.form}>
        <p className={styles.account} title={email}>
          {email}
        </p>
        <p className={styles.error} role="alert">
          {store.error}
        </p>
        <button type="button" className={styles.secondary} onClick={store.reload}>
          다시 시도
        </button>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className={styles.form}>
        <p className={styles.text}>다른 사람에게 보일 아이디를 정해 주세요.</p>
        <ProfileForm userId={userId} profile={null} onSaved={store.setProfile} />
      </div>
    );
  }

  return (
    <div className={styles.form}>
      <div className={styles.avatarRow} hidden={showSettings}>
        <Avatar src={getAvatarUrl(profile.avatar_path)} handle={profile.handle} />
        <div className={styles.identity}>
          <div className={styles.identityLine}>
            <strong className={styles.identityHandle}>{profile.handle}</strong>
          </div>
          <p className={styles.identityEmail} title={email}>
            {email}
          </p>
          <LocationLabel name={locationName} />
        </div>
        <button
          type="button"
          className={`${styles.iconBtn} ${styles.settingsBtn}`}
          aria-label="설정"
          title="설정"
          data-settings-btn=""
          onClick={onOpenSettings}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      </div>

      {/* Kept mounted so unsaved edits survive a visit to settings. */}
      <div hidden={showSettings}>
        <ProfileForm userId={userId} profile={profile} onSaved={store.setProfile} />
      </div>
      <div hidden={!showSettings}>
        <div className={styles.form}>
          <ToggleGroup title="알림" items={NOTIFY_TOGGLES} store={store}>
            <p className={styles.hint}>실제 푸시·이메일 발송 기능은 추후 연결되며, 선택하신 설정은 계정에 저장됩니다.</p>
          </ToggleGroup>
          {store.settingsError && (
            <p className={styles.error} role="alert">
              {store.settingsError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
