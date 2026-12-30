"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject, SyntheticEvent } from "react";
import { buildPlaceInfo, placeTitle, type LatLng, type PlaceNode } from "@/lib/placeInfo";
import authStyles from "./AuthSheet.module.css";
import styles from "./PlaceInfoCard.module.css";

/** Screen position of the tapped dot, captured once when the card opens. */
export type PlaceAnchor = { node: PlaceNode; x: number; y: number };

type Box = { left: number; top: number; right: number; bottom: number };
type Placement = { left: number; top: number; side: "above" | "below" };

const MARGIN = 12;
const GAP = 10;
const REFRESH_MS = 30000;

function stop(event: SyntheticEvent) {
  event.stopPropagation();
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function placeCard(anchor: PlaceAnchor, width: number, height: number, area: Box): Placement {
  const minLeft = area.left + MARGIN;
  const maxLeft = Math.max(minLeft, area.right - MARGIN - width);
  const minTop = area.top + MARGIN;
  const maxTop = area.bottom - MARGIN - height;
  const clampLeft = (left: number) => Math.max(minLeft, Math.min(left, maxLeft));

  const obstacles: Box[] = Array.from(document.getElementsByClassName(authStyles.trigger))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left - 6, top: r.top - 6, right: r.right + 6, bottom: r.bottom + 6 }));

  const hits = (left: number, top: number) =>
    obstacles.filter((o) => overlaps({ left, top, right: left + width, bottom: top + height }, o));
  const fits = (top: number) => top >= minTop && top <= maxTop;
  const done = (left: number, top: number, side: Placement["side"]): Placement => ({
    left: Math.round(left),
    top: Math.round(top),
    side
  });

  const left = clampLeft(anchor.x - width / 2);
  const above = anchor.y - GAP - height;
  const below = anchor.y + GAP;

  if (above >= minTop && !hits(left, above).length) return done(left, above, "above");
  if (fits(below) && !hits(left, below).length) return done(left, below, "below");

  // The buttons sit in the bottom corner, so flipping alone may not clear them.
  for (const [top, side] of [
    [above, "above"],
    [below, "below"]
  ] as const) {
    if (!fits(top)) continue;
    const blocked = hits(left, top);
    if (!blocked.length) return done(left, top, side);
    const options = [
      Math.min(...blocked.map((o) => o.left)) - width,
      Math.max(...blocked.map((o) => o.right))
    ].map(clampLeft);
    const free = options.find((x) => !hits(x, top).length && Math.abs(x + width / 2 - anchor.x) <= width / 2 + 40);
    if (free !== undefined) return done(free, top, side);
  }
  if (above >= minTop) return done(left, above, "above");
  return done(left, Math.max(minTop, Math.min(below, maxTop)), "below");
}

export default function PlaceInfoCard({
  anchor,
  self,
  onClose
}: {
  anchor: PlaceAnchor;
  self: Readonly<LatLng> | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const safeRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [pos, setPos] = useState<Placement | null>(null);
  const hasSelf = !!self;

  // Measured once per opening. Clock ticks never move the card.
  useLayoutEffect(() => {
    const el = ref.current;
    const safe = safeRef.current;
    if (!el || !safe) return;
    setPos(placeCard(anchor, el.offsetWidth, el.offsetHeight, safe.getBoundingClientRect()));
  }, [anchor, hasSelf]);

  useEffect(() => {
    let timer: number | undefined;
    const tick = () => setNow(new Date());
    const halt = () => {
      window.clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      halt();
      if (document.visibilityState !== "hidden") timer = window.setInterval(tick, REFRESH_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") tick();
      start();
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      halt();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const { name, code, country } = placeTitle(anchor.node);
  const info = buildPlaceInfo(anchor.node, self, now);

  return (
    <>
      <div ref={safeRef} className={styles.safeArea} aria-hidden="true" />
      <div
        ref={ref}
        className={styles.card}
        role="dialog"
        aria-label={`${name} 정보`}
        data-side={pos?.side}
        style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
        onPointerDown={stop}
        onPointerMove={stop}
        onPointerUp={stop}
        onPointerCancel={stop}
        onTouchStart={stop}
        onTouchMove={stop}
        onTouchEnd={stop}
        onTouchCancel={stop}
        onWheel={stop}
        onClick={stop}
        onDoubleClick={stop}
      >
        <div className={styles.head}>
          <p className={styles.title}>
            <span className={styles.name}>{name}</span>
            {code && <span className={styles.code}>{code}</span>}
            {country && <span className={styles.country}>{country}</span>}
          </p>
          <button type="button" className={styles.close} aria-label="닫기" onClick={onClose}>
            ×
          </button>
        </div>
        <p className={styles.line}>
          <span className={styles.time}>{info.localTime}</span>
          {info.isApproxTime && <span className={styles.approx}>근사</span>}
          {` · ${info.diff} · ${info.phase}`}
        </p>
        {info.travel && <p className={styles.line}>{info.travel}</p>}
        <p className={styles.line}>{info.sun}</p>
      </div>
    </>
  );
}

/** Holds the open card's state so opening it does not re-render the globe host. */
export function PlaceInfoCardLayer({
  showRef,
  self,
  onDismiss
}: {
  showRef: RefObject<((anchor: PlaceAnchor | null) => void) | null>;
  self: Readonly<LatLng> | null;
  onDismiss: () => void;
}) {
  const [open, setOpen] = useState<{ anchor: PlaceAnchor; key: number } | null>(null);

  useLayoutEffect(() => {
    showRef.current = (anchor) => setOpen((prev) => (anchor ? { anchor, key: (prev?.key ?? 0) + 1 } : null));
    return () => {
      showRef.current = null;
    };
  }, [showRef]);

  const close = useCallback(() => {
    setOpen(null);
    onDismiss();
  }, [onDismiss]);

  return open ? <PlaceInfoCard key={open.key} anchor={open.anchor} self={self} onClose={close} /> : null;
}
