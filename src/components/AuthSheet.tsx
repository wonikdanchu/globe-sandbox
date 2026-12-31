"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ClipboardEvent, FormEvent, SyntheticEvent } from "react";
import type { User } from "@supabase/supabase-js";
import type { MapViewer } from "@/hooks/useMapUsers";
import { useProfile } from "@/hooks/useProfile";
import { leaveMapPresence } from "@/lib/supabase/mapUsers";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import AccountPanel from "./AccountPanel";
import ActivityMenu from "./ActivityMenu";
import DelayLetterButton from "./DelayLetterButton";
import LayerMenu, { type LayerControls } from "./LayerMenu";
import LocateButton from "./LocateButton";
import styles from "./AuthSheet.module.css";

const PENDING_KEY = "globe-auth-pending-otp";
const COOLDOWN_SECONDS = 60;
const CODE_LENGTH = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type PendingOtp = { email: string; sentAt: number };
type Busy = "" | "send" | "resend" | "verify" | "signout";

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function sanitizeCode(value: string): string {
  return value.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

function readPending(): PendingOtp | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOtp> | null;
    if (!parsed || typeof parsed.email !== "string" || typeof parsed.sentAt !== "number") return null;
    if (!EMAIL_PATTERN.test(parsed.email) || !Number.isFinite(parsed.sentAt)) return null;
    return { email: parsed.email, sentAt: parsed.sentAt };
  } catch {
    return null;
  }
}

function writePending(pending: PendingOtp | null) {
  try {
    if (pending) {
      window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ email: pending.email, sentAt: pending.sentAt }));
    } else {
      window.sessionStorage.removeItem(PENDING_KEY);
    }
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

function remainingCooldown(sentAt: number, now: number): number {
  const left = Math.ceil((sentAt + COOLDOWN_SECONDS * 1000 - now) / 1000);
  return Math.min(COOLDOWN_SECONDS, Math.max(0, left));
}

type AuthErrorLike = { name?: string; message?: string; status?: number; code?: string };

function isNetworkError(error: unknown): boolean {
  const err = (error || {}) as AuthErrorLike;
  if (err.name === "AuthRetryableFetchError" && !err.status) return true;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(err.message || "");
}

function authErrorMessage(error: unknown, action: Exclude<Busy, "">): string {
  const err = (error || {}) as AuthErrorLike;
  const code = err.code || "";
  const message = err.message || "";

  if (isNetworkError(error)) {
    return "네트워크에 연결할 수 없어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";
  }

  if (err.status === 429 || code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || /rate limit|only request this after/i.test(message)) {
    const seconds = message.match(/after (\d+) seconds?/i)?.[1];
    if (seconds) return `요청이 너무 잦아요. ${seconds}초 후에 다시 시도해 주세요.`;
    return "요청이 너무 많아요. 잠시 후에 다시 시도해 주세요.";
  }

  if (code === "email_address_invalid" || code === "validation_failed" || /invalid.*email|email.*invalid|validate email/i.test(message)) {
    if (action !== "verify") return "사용할 수 없는 이메일 주소예요. 주소를 다시 확인해 주세요.";
  }
  if (code === "email_address_not_authorized") return "이 이메일 주소로는 인증코드를 보낼 수 없어요.";
  if (code === "signup_disabled" || code === "otp_disabled" || code === "email_provider_disabled") {
    return "지금은 이메일 가입·로그인을 사용할 수 없어요.";
  }
  if (code === "user_banned") return "이 계정은 현재 로그인할 수 없어요.";

  if (action === "verify") {
    if (code === "otp_expired" || err.status === 403 || err.status === 400 || /expired|invalid/i.test(message)) {
      return "인증코드가 올바르지 않거나 만료되었어요. 다시 확인하거나 새 코드를 받아 주세요.";
    }
    return "인증코드를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
  }
  if (action === "signout") return "로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요.";
  return "인증코드를 보내지 못했어요. 잠시 후 다시 시도해 주세요.";
}

function stop(event: SyntheticEvent) {
  event.stopPropagation();
}

const isolateEvents = {
  onPointerDown: stop,
  onPointerMove: stop,
  onPointerUp: stop,
  onTouchStart: stop,
  onTouchMove: stop,
  onTouchEnd: stop,
  onWheel: stop,
  onClick: stop,
  onDoubleClick: stop
};

export default function AuthSheet({
  locationName = "",
  dotsHidden,
  onDotsHiddenChange,
  onLocate,
  layers,
  onViewerChange,
  onShareChange
}: {
  layers?: LayerControls | null;
  locationName?: string;
  onLocate?: () => void;
  dotsHidden?: boolean;
  onDotsHiddenChange?: (hidden: boolean) => void;
  onViewerChange?: (viewer: MapViewer) => void;
  onShareChange?: (share: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<PendingOtp | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(0);

  const busyRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const backdropPressRef = useRef(false);

  const userId = user?.id ?? "";
  const store = useProfile(userId);
  const needsSetup = store.status === "ready" && !store.profile;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const showSettings = settingsOpen && !!store.profile;
  const viewerProfile = store.profile;
  const viewerVisible = store.settings.show_on_map;

  useEffect(() => {
    onViewerChange?.(userId ? { userId, profile: viewerProfile, visible: viewerVisible } : null);
  }, [onViewerChange, userId, viewerProfile, viewerVisible]);

  useEffect(() => {
    if (!onShareChange) return;
    // Guests keep a private location for their own dot and routes, and never join the shared map.
    if (!authReady || !userId || !store.profile || store.status === "loading" || store.status === "idle") {
      onShareChange(false);
      return;
    }
    onShareChange(store.settings.show_on_map);
  }, [authReady, onShareChange, store.profile, store.settings.show_on_map, store.status, userId]);

  useEffect(() => {
    if (needsSetup) setOpen(true);
  }, [needsSetup, userId]);

  const updatePending = useCallback((next: PendingOtp | null) => {
    writePending(next);
    setPending(next);
    setCode("");
    if (next) setNow(Date.now());
  }, []);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setConfigured(false);
      setAuthReady(true);
      return;
    }

    let active = true;
    let authChanged = false;

    const applyUser = (next: User | null) => {
      if (!active) return;
      setUser(next);
      if (next) {
        updatePending(null);
        setEmail("");
      }
    };

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION") authChanged = true;
      applyUser(session?.user ?? null);
      if (event === "INITIAL_SESSION") setAuthReady(true);
    });

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active || authChanged) return;
        const session = data.session;
        if (!session) {
          setAuthReady(true);
          const stored = readPending();
          if (stored) {
            setPending(stored);
            setNow(Date.now());
            setOpen(true);
          }
          return;
        }
        applyUser(session.user);
        setAuthReady(true);
        // Confirm the cached session with the server; transient failures keep the cached user.
        const result = await supabase.auth.getUser();
        if (!active || authChanged) return;
        if (result.data.user) applyUser(result.data.user);
        else if (result.error && (result.error.name === "AuthSessionMissingError" || result.error.code === "user_not_found")) {
          applyUser(null);
        }
      })
      .catch(() => {
        if (active) setAuthReady(true);
        // Keep the globe usable if the session can't be read.
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [updatePending]);

  const cooldown = pending ? remainingCooldown(pending.sentAt, now) : 0;
  const counting = open && cooldown > 0;

  useEffect(() => {
    if (!open || !pending) return;
    setNow(Date.now());
  }, [open, pending]);

  useEffect(() => {
    if (!counting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [counting]);

  const close = useCallback(() => {
    setOpen(false);
    setSettingsOpen(false);
    setError("");
    setNotice("");
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== "Tab" || !sheetRef.current) return;
      const focusable = Array.from(
        sheetRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), textarea:not(:disabled)")
      ).filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      const outside = !sheetRef.current.contains(current) || current === sheetRef.current;
      if (event.shiftKey && (current === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, close]);

  const step = !configured ? "config" : user ? "account" : pending ? "code" : "email";

  useEffect(() => {
    if (!open) return;
    const finePointer = window.matchMedia?.("(pointer: fine)").matches;
    const target = finePointer && inputRef.current ? inputRef.current : sheetRef.current;
    target?.focus({ preventScroll: true });
  }, [open, step]);

  async function run(action: Exclude<Busy, "">, task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(action);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (err) {
      setError(authErrorMessage(err, action));
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  }

  async function sendCode(normalizedEmail: string, action: "send" | "resend") {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    await run(action, async () => {
      const { error: sendError } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: { shouldCreateUser: true }
      });
      if (sendError) throw sendError;
      updatePending({ email: normalizedEmail, sentAt: Date.now() });
      if (action === "resend") {
        setNotice("새 인증코드를 보냈어요.");
        inputRef.current?.focus({ preventScroll: true });
      }
    });
  }

  function onSubmitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      setError("이메일 주소를 입력해 주세요.");
      return;
    }
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setError("이메일 형식이 올바르지 않아요. 예: name@example.com");
      return;
    }
    void sendCode(normalizedEmail, "send");
  }

  function onSubmitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !pending) return;
    if (code.length !== CODE_LENGTH) {
      setNotice("");
      setError("인증코드 6자리를 모두 입력해 주세요.");
      return;
    }
    const normalizedEmail = pending.email;
    void run("verify", async () => {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: normalizedEmail,
        token: code,
        type: "email"
      });
      if (verifyError) throw verifyError;
      const verified = data.user ?? data.session?.user ?? null;
      if (!verified) throw new Error("missing user");
      updatePending(null);
      setEmail("");
      setUser(verified);
    });
  }

  function onResend() {
    if (!pending || remainingCooldown(pending.sentAt, Date.now()) > 0) return;
    void sendCode(pending.email, "resend");
  }

  function onChangeEmail() {
    if (busyRef.current) return;
    setEmail(pending?.email ?? "");
    updatePending(null);
    setError("");
    setNotice("");
  }

  function onSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void run("signout", async () => {
      // Leaving the map needs the session, so do it before signing out.
      await leaveMapPresence().catch(() => {});
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        const { data } = await supabase.auth.getSession();
        if (data.session) throw signOutError;
      }
      updatePending(null);
      setEmail("");
      setUser(null);
      setSettingsOpen(false);
    });
  }

  function onPasteCode(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text");
    if (!pasted) return;
    event.preventDefault();
    const digits = pasted.replace(/\D/g, "");
    if (!digits) return;
    const input = event.currentTarget;
    const start = input.selectionStart ?? code.length;
    const end = input.selectionEnd ?? code.length;
    const next = digits.length >= CODE_LENGTH ? digits : code.slice(0, start) + digits + code.slice(end);
    setCode(sanitizeCode(next));
    setError("");
  }

  const title =
    step !== "account" ? "로그인" : needsSetup ? "초기 프로필 설정" : showSettings ? "설정" : "프로필";
  const triggerLabel = !user ? "로그인" : store.profile ? store.profile.handle : needsSetup ? "설정" : "프로필";
  const feedback = (
    <>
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
    </>
  );

  return (
    <div className={styles.root}>
      {onLocate && <LocateButton raised={!!store.profile} stacked={!!layers} onLocate={onLocate} />}
      {layers && <LayerMenu raised={!!store.profile} controls={layers} />}
      {store.profile && (
        <ActivityMenu
          key={store.profile.id}
          profile={store.profile}
          onSaved={store.setProfile}
          dotsHidden={dotsHidden}
          onDotsHiddenChange={onDotsHiddenChange}
        />
      )}
      {store.profile && <DelayLetterButton key={`letter-${store.profile.id}`} />}
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={triggerLabel}
        title={triggerLabel}
        onClick={() => {
          setNow(Date.now());
          setOpen(true);
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M4.5 20.5c0-3.9 3.4-6.5 7.5-6.5s7.5 2.6 7.5 6.5" />
        </svg>
        {needsSetup && <span className={styles.dot} aria-hidden="true" />}
      </button>

      {open && (
        <div
          className={styles.overlay}
          {...isolateEvents}
          onPointerDown={(event) => {
            stop(event);
            backdropPressRef.current = event.target === event.currentTarget;
          }}
          onClick={(event) => {
            stop(event);
            if (event.target === event.currentTarget && backdropPressRef.current) close();
            backdropPressRef.current = false;
          }}
        >
          <div
            ref={sheetRef}
            className={step === "account" ? `${styles.sheet} ${styles.sheetWide}` : styles.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="globe-auth-title"
            tabIndex={-1}
            {...isolateEvents}
          >
            <div className={styles.header}>
              <div className={styles.titleRow}>
                {step === "account" && showSettings && (
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-label="프로필로 돌아가기"
                    autoFocus
                    onClick={() => {
                      setSettingsOpen(false);
                      requestAnimationFrame(() => sheetRef.current?.querySelector<HTMLElement>("[data-settings-btn]")?.focus());
                    }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M15 5l-7 7 7 7" />
                    </svg>
                  </button>
                )}
                <h2 id="globe-auth-title" className={styles.title}>
                  {title}
                </h2>
              </div>
              <button type="button" className={styles.close} aria-label="닫기" onClick={close}>
                ×
              </button>
            </div>

            {step === "config" && (
              <p className={styles.text}>
                로그인 설정이 아직 완료되지 않았어요. <code>NEXT_PUBLIC_SUPABASE_URL</code>과{" "}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> 환경변수를 확인해 주세요.
              </p>
            )}

            {step === "email" && (
              <form className={styles.form} onSubmit={onSubmitEmail} noValidate>
                <p className={styles.text}>이메일로 받은 6자리 인증코드로 가입하거나 로그인할 수 있어요.</p>
                <input
                  key="email"
                  ref={inputRef}
                  className={styles.input}
                  type="email"
                  name="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="name@example.com"
                  aria-label="이메일 주소"
                  aria-invalid={!!error}
                  value={email}
                  readOnly={busy === "send"}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError("");
                  }}
                />
                {feedback}
                <button type="submit" className={styles.primary} disabled={!!busy}>
                  {busy === "send" ? "보내는 중…" : "인증코드 받기"}
                </button>
              </form>
            )}

            {step === "code" && pending && (
              <form className={styles.form} onSubmit={onSubmitCode} noValidate>
                <p className={styles.text}>
                  <strong className={styles.strong}>{pending.email}</strong> 주소로 보낸 6자리 인증코드를 입력해 주세요.
                </p>
                <input
                  key="code"
                  ref={inputRef}
                  className={`${styles.input} ${styles.code}`}
                  type="text"
                  name="one-time-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  placeholder="000000"
                  aria-label="6자리 인증코드"
                  aria-invalid={!!error}
                  value={code}
                  readOnly={!!busy}
                  onPaste={onPasteCode}
                  onChange={(event) => {
                    setCode(sanitizeCode(event.target.value));
                    setError("");
                  }}
                />
                {feedback}
                <button type="submit" className={styles.primary} disabled={!!busy}>
                  {busy === "verify" ? "확인 중…" : "확인"}
                </button>
                <div className={styles.actions}>
                  <button type="button" className={styles.link} disabled={!!busy || cooldown > 0} onClick={onResend}>
                    {busy === "resend" ? "보내는 중…" : cooldown > 0 ? `다시 보내기 (${cooldown}초)` : "다시 보내기"}
                  </button>
                  <button type="button" className={styles.link} disabled={!!busy} onClick={onChangeEmail}>
                    이메일 바꾸기
                  </button>
                </div>
              </form>
            )}

            {step === "account" && user && (
              <div className={styles.form}>
                <AccountPanel
                  key={user.id}
                  userId={user.id}
                  email={user.email ?? ""}
                  locationName={locationName}
                  store={store}
                  showSettings={showSettings}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
                {feedback}
                <button type="button" className={styles.secondary} disabled={!!busy} onClick={onSignOut}>
                  {busy === "signout" ? "로그아웃 중…" : "로그아웃"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
