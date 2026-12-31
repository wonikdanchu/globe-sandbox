"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode, SyntheticEvent } from "react";
import { ActivityIcon } from "./ActivityMenu";
import styles from "./AuthSheet.module.css";

export type LayerMode = "cities" | "off" | "airports" | "both";
export type LayerState = { mode: LayerMode; lightsOn: boolean; lightsFailed: boolean };
export type LayerControls = LayerState & {
  setMode: (mode: LayerMode) => void;
  setLights: (on: boolean) => void;
};

const ICONS = {
  bulb: (
    <>
      <path d="M10 18.5h4M10.7 21h2.6M12 7a4.6 4.6 0 0 0-2.7 8.3c.5.4.8 1 .8 1.7h3.8c0-.7.3-1.3.8-1.7A4.6 4.6 0 0 0 12 7z" />
      <path d="M12 2.5v1.6M5.3 5.2l1.1 1.1M18.7 5.2l-1.1 1.1M3 11.5h1.6M19.4 11.5H21" />
    </>
  ),
  cities: <path d="M3.5 20.5h17M5.5 20.5V9.5h5M10.5 20.5v-17h8v17M13.5 7.5h2M13.5 11h2M13.5 14.5h2" />,
  airports: (
    <path d="M21 15.5v-2l-7.5-4.5V5a1.5 1.5 0 0 0-3 0v4L3 13.5v2l7.5-2.3V18l-2 1.5V21l3.5-1 3.5 1v-1.5l-2-1.5v-4.8z" />
  ),
  lights: <path d="M10 4c.6 4.4 2.6 6.4 7 7-4.4.6-6.4 2.6-7 7-.6-4.4-2.6-6.4-7-7 4.4-.6 6.4-2.6 7-7zM18.5 15v5M16 17.5h5" />
} satisfies Record<string, ReactNode>;

const MODES = [
  { mode: "cities", label: "도시" },
  { mode: "airports", label: "공항" }
] as const;

function Icon({ name, size }: { name: keyof typeof ICONS; size: number }) {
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

export default function LayerMenu({ raised, controls }: { raised: boolean; controls: LayerControls }) {
  const { mode, lightsOn, lightsFailed, setMode, setLights } = controls;
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  function close() {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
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

  const shown = { cities: mode === "cities" || mode === "both", airports: mode === "airports" || mode === "both" };
  const allHidden = mode === "off" && !lightsOn;

  // The menu stays open so several layers can be picked in a row.
  function toggle(layer: keyof typeof shown) {
    const next = { ...shown, [layer]: !shown[layer] };
    setMode(next.cities && next.airports ? "both" : next.cities ? "cities" : next.airports ? "airports" : "off");
  }

  function hideAll() {
    setMode("off");
    if (lightsOn) setLights(false);
    close();
  }

  return (
    <>
      {open && <div className={styles.menuBackdrop} {...isolateEvents} onClick={close} />}
      <div className={`${styles.activity} ${styles.layers}`} data-raised={raised}>
        {open && (
          <div
            ref={menuRef}
            className={`${styles.menu} ${styles.activityMenu}`}
            role="menu"
            aria-label="지도 표시"
            {...isolateEvents}
          >
            <p className={styles.menuTitle}>지도 표시</p>
            {MODES.map((item) => (
              <button
                key={item.mode}
                type="button"
                role="menuitemcheckbox"
                aria-checked={shown[item.mode]}
                className={styles.menuItem}
                onClick={() => toggle(item.mode)}
              >
                <Icon name={item.mode} size={18} />
                <span>{item.label}</span>
              </button>
            ))}
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={lightsOn}
              aria-disabled={lightsFailed}
              title={lightsFailed ? "야간 불빛 이미지를 불러올 수 없습니다" : undefined}
              className={styles.menuItem}
              onClick={() => {
                if (!lightsFailed) setLights(!lightsOn);
              }}
            >
              <Icon name="lights" size={18} />
              <span>야간 불빛</span>
            </button>
            <div className={styles.menuFooter} role="none">
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={allHidden}
                className={styles.menuItem}
                onClick={hideAll}
              >
                <ActivityIcon name="hide" size={18} />
                <span>지도에서 숨기기</span>
              </button>
            </div>
          </div>
        )}
        <button
          ref={buttonRef}
          type="button"
          className={`${styles.trigger} ${styles.activityBtn}`}
          data-active={!allHidden}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="도시·공항·불빛 설정"
          title="도시·공항·불빛 설정"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <Icon name="bulb" size={20} />
        </button>
      </div>
    </>
  );
}
