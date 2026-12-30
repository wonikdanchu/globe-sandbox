"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode, SyntheticEvent } from "react";
import {
  ACTIVITY_CUSTOM_MAX_LENGTH,
  ACTIVITY_LABELS,
  ACTIVITY_TYPES,
  errorText,
  saveActivity,
  type ActivityType,
  type Profile
} from "@/lib/supabase/profile";
import styles from "./AuthSheet.module.css";

type IconName = ActivityType | "menu" | "save" | "hide";

const ICONS: Record<IconName, ReactNode> = {
  menu: <path d="M3 12h4l2.5-7 5 14 2.5-7h4" />,
  none: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 12h7" />
    </>
  ),
  workout: <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />,
  work: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 13h17" />
    </>
  ),
  hobby: (
    <>
      <path d="M9 17.5V6l10-2v11.5M9 10l10-2" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
  rest: <path d="M4.5 9.5h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM16.5 11h1.5a2.5 2.5 0 0 1 0 5h-1.7M8.5 3.5v2.5M12.5 3.5v2.5" />,
  custom: <path d="M15.5 4.5l4 4L9 19l-5 1 1-5zM13 7l4 4M13 20h7" />,
  save: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  hide: (
    <path d="M10 5.7A9.6 9.6 0 0 1 12 5.5c5.5 0 9 6.5 9 6.5a16 16 0 0 1-2.6 3.4M6.6 7.1A15.5 15.5 0 0 0 3 12s3.5 6.5 9 6.5a9 9 0 0 0 4.6-1.3M10 10a2.8 2.8 0 0 0 4 4M4 4l16 16" />
  )
};

export function ActivityIcon({ name, size }: { name: IconName; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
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

export default function ActivityMenu({
  profile,
  onSaved,
  dotsHidden = false,
  onDotsHiddenChange
}: {
  profile: Profile;
  onSaved: (profile: Profile) => void;
  dotsHidden?: boolean;
  onDotsHiddenChange?: (hidden: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<ActivityType | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [keyboard, setKeyboard] = useState<{ covered: number; height: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hideRef = useRef<HTMLButtonElement | null>(null);

  const current = profile.activity;
  const active = current !== "none" && !dotsHidden;
  const checked = saving ?? (dotsHidden ? null : current);
  const savedCustom = current === "custom" ? (profile.activity_custom ?? "") : "";
  const label = `현재 상황: ${savedCustom || ACTIVITY_LABELS[current]}${dotsHidden ? " (지도 표시 숨김)" : ""}`;
  const draftText = draft.trim();

  function close() {
    setOpen(false);
    setError("");
    buttonRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    (
      menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      (hideRef.current?.getAttribute("aria-checked") === "true" ? hideRef.current : null) ??
      menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"]')
    )?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        setError("");
        buttonRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
      if (!items.length) return;
      if (inputRef.current) items.push(inputRef.current);
      if (hideRef.current) items.push(hideRef.current);
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  // Keep the input above the on-screen keyboard on phones.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;
    const update = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      setKeyboard(
        viewport.scale < 1.05 && covered > 80
          ? { covered: Math.round(covered), height: Math.round(viewport.height) }
          : null
      );
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      setKeyboard(null);
    };
  }, [open]);

  function onSubmitCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftText) void choose("custom", draftText);
  }

  function hideDots() {
    if (saving) return;
    onDotsHiddenChange?.(true);
    close();
  }

  async function choose(type: ActivityType, custom = "") {
    if (saving) return;
    if (type === current && custom === savedCustom) {
      onDotsHiddenChange?.(false);
      close();
      return;
    }
    setSaving(type);
    setError("");
    try {
      onSaved(await saveActivity(profile.id, type, custom));
      onDotsHiddenChange?.(false);
      close();
    } catch (err) {
      setError(errorText(err, "현재 상황을 저장하지 못했어요."));
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      {open && <div className={styles.menuBackdrop} {...isolateEvents} onClick={close} />}
      <div className={styles.activity}>
        {open && (
          <div
            className={`${styles.menu} ${styles.activityMenu}`}
            style={
              keyboard
                ? { position: "fixed", right: 12, bottom: keyboard.covered + 8, maxHeight: keyboard.height - 16 }
                : undefined
            }
            {...isolateEvents}
          >
            <p className={styles.menuTitle}>현재 상황</p>
            <div ref={menuRef} role="menu" aria-label="현재 상황">
              {ACTIVITY_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  role="menuitemradio"
                  aria-checked={type === checked}
                  aria-disabled={!!saving}
                  className={styles.menuItem}
                  onClick={() => void choose(type)}
                >
                  <ActivityIcon name={type} size={18} />
                  <span>{ACTIVITY_LABELS[type]}</span>
                </button>
              ))}
            </div>
            <form
              className={styles.customActivity}
              data-active={checked === "custom"}
              onSubmit={onSubmitCustom}
            >
              <ActivityIcon name="custom" size={18} />
              <input
                ref={inputRef}
                className={styles.customActivityInput}
                type="text"
                aria-label="현재 상황 직접 입력"
                placeholder="직접 입력"
                maxLength={ACTIVITY_CUSTOM_MAX_LENGTH}
                autoComplete="off"
                enterKeyHint="done"
                value={draft}
                readOnly={!!saving}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
                }}
              />
              <button
                type="submit"
                className={styles.customActivitySave}
                aria-label="직접 입력한 상황 저장"
                disabled={!draftText || !!saving}
              >
                <ActivityIcon name="save" size={16} />
              </button>
            </form>
            {onDotsHiddenChange && (
              <div className={styles.menuFooter} role="menu" aria-label="지도 표시">
                <button
                  ref={hideRef}
                  type="button"
                  role="menuitemradio"
                  aria-checked={dotsHidden && !saving}
                  aria-disabled={!!saving}
                  className={styles.menuItem}
                  onClick={hideDots}
                >
                  <ActivityIcon name="hide" size={18} />
                  <span>지도에서 숨기기</span>
                </button>
              </div>
            )}
            {error && (
              <p className={`${styles.error} ${styles.menuError}`} role="alert">
                {error}
              </p>
            )}
          </div>
        )}
        <button
          ref={buttonRef}
          type="button"
          className={`${styles.trigger} ${styles.activityBtn}`}
          data-active={active}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={label}
          title={label}
          onClick={() => {
            if (open) {
              close();
              return;
            }
            setDraft(savedCustom);
            setError("");
            setOpen(true);
          }}
        >
          <ActivityIcon name={dotsHidden ? "hide" : active ? current : "menu"} size={20} />
        </button>
      </div>
    </>
  );
}
