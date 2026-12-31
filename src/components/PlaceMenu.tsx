"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode, SyntheticEvent } from "react";
import { ActivityIcon } from "./ActivityMenu";
import styles from "./AuthSheet.module.css";

export type PlaceVisibility = { restaurants: boolean; cafes: boolean };

const ICONS = {
  restaurant: (
    <>
      <path d="M7 3.5v7.5a2 2 0 0 0 4 0V3.5M9 11v9.5" />
      <path d="M16.5 3.5c0 3.8-1.6 5-1.6 8.2V21M16.5 3.5c2.2 0 2.8 2.2 2.8 5.8" />
    </>
  ),
  cafe: (
    <>
      <path d="M5.5 9h11v5.2a4.4 4.4 0 0 1-4.4 4.4h-2.2A4.4 4.4 0 0 1 5.5 14.2z" />
      <path d="M16.5 10.4h1.6a2.4 2.4 0 0 1 0 4.8h-1.7" />
      <path d="M8.2 4.2v2.2M12 4.2v2.2" />
    </>
  ),
  menu: (
    <>
      <path d="M6.2 4v6.4a1.8 1.8 0 0 0 3.6 0V4M8 10.4V20" />
      <path d="M15.2 9.2h6.2v3.4a3.1 3.1 0 0 1-3.1 3.1h-.1" />
      <path d="M21.4 10.4h1.1a1.7 1.7 0 0 1 0 3.4h-1.2" />
    </>
  )
} satisfies Record<string, ReactNode>;

function PlaceIcon({ name, size }: { name: keyof typeof ICONS; size: number }) {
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

const ITEMS = [
  { key: "restaurants", icon: "restaurant", label: "식당" },
  { key: "cafes", icon: "cafe", label: "카페" }
] as const;

export default function PlaceMenu({
  shown,
  onToggle,
  onHide,
  error
}: {
  shown: PlaceVisibility;
  onToggle: (kind: keyof PlaceVisibility) => void;
  onHide: () => void;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const anyShown = shown.restaurants || shown.cafes;
  const allHidden = !anyShown;
  const triggerIcon = shown.restaurants && !shown.cafes ? "restaurant" : shown.cafes && !shown.restaurants ? "cafe" : "menu";
  const triggerLabel = shown.restaurants && shown.cafes ? "식당·카페" : shown.restaurants ? "식당" : shown.cafes ? "카페" : "식당·카페 표시";

  function close() {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    (
      menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      menuRef.current?.querySelector<HTMLElement>("button")
    )?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("button") ?? []);
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  return (
    <>
      {open && <div className={styles.menuBackdrop} {...isolateEvents} onClick={close} />}
      <div className={styles.activity}>
        {open && (
          <div
            ref={menuRef}
            className={`${styles.menu} ${styles.activityMenu}`}
            role="menu"
            aria-label="식당·카페"
            {...isolateEvents}
          >
            <p className={styles.menuTitle}>현재 상황</p>
            {ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitemcheckbox"
                aria-checked={shown[item.key]}
                className={styles.menuItem}
                onClick={() => onToggle(item.key)}
              >
                <PlaceIcon name={item.icon} size={18} />
                <span>{item.label}</span>
              </button>
            ))}
            <div className={styles.menuFooter} role="none">
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={allHidden}
                className={styles.menuItem}
                onClick={() => {
                  onHide();
                  close();
                }}
              >
                <ActivityIcon name="hide" size={18} />
                <span>지도에서 숨기기</span>
              </button>
            </div>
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
          data-active={anyShown}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={triggerLabel}
          title={triggerLabel}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <PlaceIcon name={triggerIcon} size={20} />
        </button>
      </div>
    </>
  );
}
