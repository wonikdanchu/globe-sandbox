"use client";

import { useEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import styles from "./AuthSheet.module.css";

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

export default function DelayLetterButton() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  function close() {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  return (
    <>
      {open && <div className={styles.menuBackdrop} {...isolateEvents} onClick={close} />}
      <div className={styles.letter}>
        {open && (
          <div className={`${styles.menu} ${styles.letterPanel}`} role="dialog" aria-label="딜레이 편지" {...isolateEvents}>
            <p className={styles.label}>딜레이 편지</p>
            <p className={styles.hint}>딜레이 편지 기능은 준비 중이에요.</p>
          </div>
        )}
        <button
          ref={buttonRef}
          type="button"
          className={`${styles.trigger} ${styles.activityBtn}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label="딜레이 편지"
          title="딜레이 편지"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M11 18H4.5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2V10" />
            <path d="M3 6l8.5 6 8.5-6" />
            <circle cx="17" cy="16.5" r="4.5" />
            <path d="M17 14.3v2.2l1.5 1.1" />
          </svg>
        </button>
      </div>
    </>
  );
}
