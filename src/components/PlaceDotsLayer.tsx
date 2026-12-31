"use client";

import { useEffect, useRef, useState } from "react";
import type { CityNode } from "@/lib/geoSnap";
import { loadOverturePlaces, type PlaceDot, type PlaceKind } from "@/lib/overturePlaces";
import type { PlaceNode } from "@/lib/placeInfo";
import {
  createPlaceDotsLayer,
  type PlaceDotsLayer as PlaceLayer,
  type PlaceHitDot,
  type PlaceLayerContext
} from "@/lib/placeDotsLayer";
import type { PlaceAnchor } from "./PlaceInfoCard";

export const PLACE_DOT_COLORS: Record<PlaceKind, string> = {
  restaurant: "#FFFFFF",
  cafe: "#FFFFFF"
};

export type PlaceLayerHost = {
  getLayerContext?: () => (PlaceLayerContext & { nodes?: readonly CityNode[] }) | null;
};

const TAP_DRAG_PX = 6;
const TAP_MAX_MS = 480;
const CITY_TAP_RADIUS_PX = 20;
const CITY_ALTITUDE = 0.004;

function nearestCityDistance(
  context: PlaceLayerContext,
  cities: readonly CityNode[],
  clientX: number,
  clientY: number
): number | null {
  if (!context.globe.getScreenCoords) return null;
  const canvas = context.globe.renderer().domElement;
  const rect = canvas.getBoundingClientRect();
  const tapX = clientX - rect.left;
  const tapY = clientY - rect.top;
  const camera = context.globe.camera().position;
  let best: number | null = null;
  for (const city of cities) {
    const pos = context.globe.getCoords(city.lat, city.lng, CITY_ALTITUDE);
    if (camera.x * pos.x + camera.y * pos.y + camera.z * pos.z <= pos.x * pos.x + pos.y * pos.y + pos.z * pos.z) continue;
    const screen = context.globe.getScreenCoords(city.lat, city.lng, CITY_ALTITUDE);
    if (!screen) continue;
    const dist = Math.hypot(screen.x - tapX, screen.y - tapY);
    if (dist <= CITY_TAP_RADIUS_PX && (best === null || dist < best)) best = dist;
  }
  return best;
}

function placeNode(dot: PlaceHitDot, cities: readonly CityNode[]): PlaceNode {
  const city = cities.find((node) => node.id === dot.cityId);
  const cityName = city?.nameKo || city?.nameEn || "";
  const country = city?.countryKo || city?.countryEn || "";
  const where = [cityName, country].filter(Boolean).join(", ");
  return {
    id: dot.id,
    lat: dot.lat,
    lng: dot.lng,
    nameKo: dot.name,
    nameEn: dot.name,
    countryKo: where,
    countryEn: where,
    tz: city?.tz,
    kindLabel: dot.kind === "cafe" ? "카페" : "식당"
  };
}

export default function PlaceDotsLayer({
  host,
  showRestaurants,
  showCafes,
  venueCardOpen,
  onSelect,
  onMissTap,
  onError
}: {
  host: PlaceLayerHost;
  showRestaurants: boolean;
  showCafes: boolean;
  venueCardOpen: () => boolean;
  onSelect: (anchor: PlaceAnchor) => void;
  onMissTap: () => void;
  onError?: (message: string) => void;
}) {
  const [ready, setReady] = useState(false);
  const layerRef = useRef<{ layer: PlaceLayer; dots: Record<PlaceKind, PlaceDot[]>; cities: readonly CityNode[] } | null>(
    null
  );
  const onSelectRef = useRef(onSelect);
  const onMissTapRef = useRef(onMissTap);
  const onErrorRef = useRef(onError);
  const venueCardOpenRef = useRef(venueCardOpen);
  onSelectRef.current = onSelect;
  onMissTapRef.current = onMissTap;
  onErrorRef.current = onError;
  venueCardOpenRef.current = venueCardOpen;

  useEffect(() => {
    let cancelled = false;
    const timer = window.setInterval(() => {
      const context = host.getLayerContext?.();
      if (!context) return;
      window.clearInterval(timer);
      void loadOverturePlaces()
        .then((dots) => {
          if (cancelled) return;
          layerRef.current = {
            layer: createPlaceDotsLayer(context, PLACE_DOT_COLORS),
            dots,
            cities: context.nodes ?? []
          };
          setReady(true);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          onErrorRef.current?.(error instanceof Error ? error.message : "장소를 불러오지 못했어요.");
        });
    }, 200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      layerRef.current?.layer.dispose();
      layerRef.current = null;
    };
  }, [host]);

  useEffect(() => {
    const current = layerRef.current;
    if (!ready || !current) return;
    current.layer.setDots("restaurant", showRestaurants ? current.dots.restaurant : []);
    current.layer.setDots("cafe", showCafes ? current.dots.cafe : []);
  }, [ready, showRestaurants, showCafes]);

  useEffect(() => {
    if (!ready) return;
    let start: { x: number; y: number; t: number; id: number } | null = null;
    let dragged = false;
    let multi = false;

    const onDown = (event: PointerEvent) => {
      if (!event.isPrimary) {
        multi = true;
        return;
      }
      multi = false;
      dragged = false;
      const hostEl = document.getElementById("ilc-globe-host");
      if (!hostEl || !(event.target instanceof Node) || !hostEl.contains(event.target)) {
        start = null;
        return;
      }
      start = { x: event.clientX, y: event.clientY, t: event.timeStamp, id: event.pointerId };
    };

    const onMove = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (dx * dx + dy * dy >= TAP_DRAG_PX * TAP_DRAG_PX) dragged = true;
    };

    const onUp = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const began = start;
      start = null;
      if (multi || dragged || event.timeStamp - began.t > TAP_MAX_MS) return;
      const current = layerRef.current;
      if (!current) return;
      const hit = current.layer.hitTest(event.clientX, event.clientY);
      const context = host.getLayerContext?.();
      const cityDistance = context ? nearestCityDistance(context, current.cities, event.clientX, event.clientY) : null;
      const placeDistance = hit ? Math.hypot(hit.x - event.clientX, hit.y - event.clientY) : null;
      if (hit && (cityDistance === null || (placeDistance !== null && placeDistance <= cityDistance))) {
        event.stopImmediatePropagation();
        onSelectRef.current({
          node: placeNode(hit.dot, current.cities),
          x: hit.x,
          y: hit.y
        });
        const canvas = host.getLayerContext?.()?.globe.renderer().domElement;
        canvas?.dispatchEvent(
          new PointerEvent("pointercancel", { bubbles: true, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY })
        );
        return;
      }
      if (venueCardOpenRef.current()) {
        // City and airport taps are handled by the globe after this listener.
        window.setTimeout(() => {
          if (venueCardOpenRef.current()) onMissTapRef.current();
        }, 0);
      }
    };

    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, [ready, host]);

  return null;
}
