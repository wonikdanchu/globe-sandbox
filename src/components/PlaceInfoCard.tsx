"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { RefObject, SyntheticEvent } from "react";
import { buildPlaceInfo, formatDistance, placeTitle, type PlaceNode } from "@/lib/placeInfo";
import { getRouteData, preloadRouteData, whenRouteNodesReady } from "@/lib/routeData";
import { estimateRoute, formatMinutes, type RouteEstimate, type RouteOrigin, type RouteStep, type RouteStepType } from "@/lib/routeEstimate";
import authStyles from "./AuthSheet.module.css";
import styles from "./PlaceInfoCard.module.css";

/** Screen position of the tapped dot, captured once when the card opens. */
export type PlaceAnchor = {
  node: PlaceNode;
  x: number;
  y: number;
  /** Precomputed route for an empty-land tap. City, airport, cafe, and restaurant cards omit this. */
  routeOverride?: RouteEstimate;
  coordText?: string;
  routeNote?: string;
};
type RouteListener = (anchor: PlaceAnchor, steps: RouteStep[] | null) => void;

type Box = { left: number; top: number; right: number; bottom: number };
type Placement = { left: number; top: number; side: "above" | "below" };

const MARGIN = 12;
const GAP = 10;
const REFRESH_MS = 30000;
const PRELOAD_MS = 5000;
const MIN_TIMELINE = 96;

const STEP_LABEL: Record<RouteStepType, string> = { road: "육로", checkin: "수속", flight: "비행", transfer: "환승" };

function stop(event: SyntheticEvent) {
  event.stopPropagation();
}

// Native listeners, because React delegates from the document and would stop these too late.
const ISOLATED_EVENTS = ["pointerdown", "pointermove", "pointerup", "mousedown", "touchstart", "touchmove", "click", "wheel"];
const stopNative = (event: Event) => event.stopPropagation();

function StepIcon({ type }: { type: RouteStepType }) {
  return (
    <svg className={styles.stepIcon} data-type={type} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      {type === "road" && <circle cx="6" cy="6" r="3" fill="currentColor" />}
      {type === "checkin" && <rect x="3" y="3" width="6" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />}
      {type === "flight" && <path d="M6 1.5 10 10 6 8 2 10Z" fill="currentColor" />}
      {type === "transfer" && <circle cx="6" cy="6" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />}
    </svg>
  );
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function findObstacles(): Box[] {
  return Array.from(document.getElementsByClassName(authStyles.trigger))
    .concat(Array.from(document.getElementsByClassName("ilc-globe-credit-btn")))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left - 6, top: r.top - 6, right: r.right + 6, bottom: r.bottom + 6 }));
}

function placeCard(anchor: PlaceAnchor, width: number, height: number, area: Box, expanded = false): Placement {
  const minLeft = area.left + MARGIN;
  const maxLeft = Math.max(minLeft, area.right - MARGIN - width);
  const minTop = area.top + MARGIN;
  const maxTop = area.bottom - MARGIN - height;
  const clampLeft = (left: number) => Math.max(minLeft, Math.min(left, maxLeft));

  const obstacles = findObstacles();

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
  if (expanded) {
    // A tall card may cover its dot, but should stay clear of the corner controls.
    const want = Math.max(minTop, Math.min(anchor.y - height / 2, maxTop));
    const tops = [want, minTop, maxTop, ...obstacles.flatMap((o) => [o.top - height, o.bottom])]
      .filter(fits)
      .sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
    const free = tops.find((top) => !hits(left, top).length);
    const top = free ?? want;
    return done(left, top, top + height / 2 < anchor.y ? "above" : "below");
  }
  if (above >= minTop) return done(left, above, "above");
  return done(left, Math.max(minTop, Math.min(below, maxTop)), "below");
}

export default function PlaceInfoCard({
  anchor,
  self,
  onClose,
  onRoute
}: {
  anchor: PlaceAnchor;
  self: Readonly<RouteOrigin> | null;
  onClose: () => void;
  onRoute?: RouteListener;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const safeRef = useRef<HTMLDivElement | null>(null);
  const routeRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const timelineId = useId();
  const [now, setNow] = useState(() => new Date());
  const [pos, setPos] = useState<Placement | null>(null);
  const [expanded, setExpanded] = useState(false);
  // Fixed for this opening; borders that finish loading later apply the next time.
  const [route, setRoute] = useState<RouteEstimate>(() => anchor.routeOverride ?? estimateRoute(self, anchor.node, getRouteData()));
  const hasSelf = !!self;
  const routeSelf = useRef(self);

  useEffect(() => {
    preloadRouteData();
    if (anchor.routeOverride) {
      setRoute(anchor.routeOverride);
      return;
    }
    if (routeSelf.current !== self) {
      routeSelf.current = self;
      setRoute(estimateRoute(self, anchor.node, getRouteData()));
    }
    if (!self || getRouteData()) return;
    let live = true;
    whenRouteNodesReady().then(() => {
      if (live && getRouteData()) setRoute(estimateRoute(self, anchor.node, getRouteData()));
    });
    return () => {
      live = false;
    };
  }, [anchor, self]);

  // Shares the route already computed for this card with the globe overlay.
  useLayoutEffect(() => {
    if (!onRoute) return;
    onRoute(anchor, route.status === "ok" ? route.steps : null);
    return () => onRoute(anchor, null);
  }, [anchor, route, onRoute]);

  useEffect(() => {
    const el = routeRef.current;
    if (!el) return;
    const onClick = (event: Event) => {
      if ((event.target as Element).closest("button[aria-expanded]")) setExpanded((v) => !v);
    };
    el.addEventListener("click", onClick);
    for (const type of ISOLATED_EVENTS) el.addEventListener(type, stopNative, { passive: true });
    return () => {
      el.removeEventListener("click", onClick);
      for (const type of ISOLATED_EVENTS) el.removeEventListener(type, stopNative);
    };
  }, []);

  // Measured once per opening and once per toggle. Clock ticks never move the card.
  useLayoutEffect(() => {
    const el = ref.current;
    const safe = safeRef.current;
    if (!el || !safe) return;
    const area = safe.getBoundingClientRect();
    const timeline = timelineRef.current;
    if (expanded && timeline) {
      timeline.style.maxHeight = "";
      const width = el.offsetWidth;
      const left = Math.max(area.left + MARGIN, Math.min(anchor.x - width / 2, area.right - MARGIN - width));
      // Keep the card within the free band above the bottom controls.
      const floor = findObstacles()
        .filter((o) => o.left < left + width && o.right > left && o.top > (area.top + area.bottom) / 2)
        .reduce((y, o) => Math.min(y, o.top), area.bottom - MARGIN);
      const chrome = el.offsetHeight - timeline.offsetHeight;
      const room = Math.max(MIN_TIMELINE, Math.floor(floor - area.top - MARGIN - chrome));
      if (room < timeline.offsetHeight) timeline.style.maxHeight = `${room}px`;
    }
    setPos(placeCard(anchor, el.offsetWidth, el.offsetHeight, area, expanded));
  }, [anchor, hasSelf, expanded, route]);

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
        {anchor.coordText ? <p className={styles.coord}>{anchor.coordText}</p> : null}
        <p className={styles.line}>
          <span className={styles.time}>{info.localTime}</span>
          {info.isApproxTime && <span className={styles.approx}>근사</span>}
          {` · ${info.diff} · ${info.phase}`}
        </p>
        {info.travel && <p className={styles.line}>{info.travel}</p>}
        <p className={styles.line}>{info.sun}</p>
        <div ref={routeRef} className={styles.route} data-open={expanded || undefined}>
          {route.status === "ok" ? (
            <>
              <button
                type="button"
                className={styles.routeToggle}
                aria-expanded={expanded}
                aria-controls={timelineId}
              >
                <span className={styles.routeSummary}>{route.summary}</span>
                <svg className={styles.chevron} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                  <path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <div id={timelineId} ref={timelineRef} className={styles.timeline} hidden={!expanded}>
                <p className={styles.timelineHead}>
                  <span>예상 경로</span>
                  <span className={styles.stepSub}>{formatDistance(route.totalKm)}</span>
                </p>
                <ol className={styles.steps}>
                  {route.steps.map((step, i) => {
                    const sub = [step.distanceKm !== undefined ? formatDistance(step.distanceKm) : "", step.note ?? ""]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <li key={i} className={styles.step}>
                        <StepIcon type={step.type} />
                        <div className={styles.stepBody}>
                          <p className={styles.stepMain}>
                            {STEP_LABEL[step.type]} · {step.fromLabel}
                            {step.toLabel !== step.fromLabel && ` → ${step.toLabel}`}
                          </p>
                          {sub && <p className={styles.stepSub}>{sub}</p>}
                        </div>
                        <span className={styles.stepTime}>약 {formatMinutes(step.durationMin)}</span>
                      </li>
                    );
                  })}
                </ol>
                {route.notes
                  .filter((note) => note && !route.steps.some((s) => s.note?.includes(note)) && !(anchor.routeNote && anchor.routeNote.includes(note)))
                  .map((note) => (
                    <p key={note} className={styles.routeNote}>{note}</p>
                  ))}
                <p className={styles.arrival}>
                  도착 무렵 현지 약 {route.arrival.solarTime} · {route.arrival.sky}
                </p>
              </div>
            </>
          ) : (
            <p className={styles.routeEmpty}>{route.summary}</p>
          )}
        </div>
        {anchor.routeNote ? <p className={styles.coordNote}>{anchor.routeNote}</p> : null}
      </div>
    </>
  );
}

/** Holds the open card's state so opening it does not re-render the globe host. */
export function PlaceInfoCardLayer({
  showRef,
  self,
  onDismiss,
  onRoute
}: {
  showRef: RefObject<((anchor: PlaceAnchor | null) => void) | null>;
  self: Readonly<RouteOrigin> | null;
  onDismiss: () => void;
  onRoute?: RouteListener;
}) {
  const [open, setOpen] = useState<{ anchor: PlaceAnchor; key: number } | null>(null);

  // Wait for the globe's own loading so the shared HTTP cache can serve these files.
  useEffect(() => {
    const timer = window.setTimeout(preloadRouteData, PRELOAD_MS);
    return () => window.clearTimeout(timer);
  }, []);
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

  return open ? <PlaceInfoCard key={open.key} anchor={open.anchor} self={self} onClose={close} onRoute={onRoute} /> : null;
}
