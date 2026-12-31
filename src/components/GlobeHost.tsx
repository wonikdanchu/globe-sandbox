"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { setSharedCityNodes, type CityNode } from "@/lib/geoSnap";
import type { PlaceLayerContext } from "@/lib/placeDotsLayer";
import type { MapLocation } from "@/hooks/useMapUsers";
import { usePresence, type PresenceDot } from "@/hooks/usePresence";
import type { MapUserAnchor } from "./MapUserCard";
import type { LayerControls, LayerMode, LayerState } from "./LayerMenu";
import PlaceDotsLayer from "./PlaceDotsLayer";
import { PlaceInfoCardLayer, type PlaceAnchor } from "./PlaceInfoCard";
import { estimateCoordRoute, locateLandWhenReady } from "@/lib/coordTarget";
import { getRouteData, preloadRouteData, whenRouteNodesReady } from "@/lib/routeData";
import type { RouteOrigin, RouteStep } from "@/lib/routeEstimate";

type GlobeHandle = {
  destroy: () => void;
  getLayerContext?: () => (PlaceLayerContext & { nodes?: readonly CityNode[] }) | null;
  setPresenceDots?: (dots: PresenceDot[]) => void;
  setMapUsers?: (users: MapUserLabel[]) => void;
  closeMapUser?: () => void;
  closePlaceCard?: () => void;
  setActiveRoute?: (steps: RouteStep[]) => void;
  clearActiveRoute?: () => void;
  setCoordPin?: (lat: number, lng: number) => void;
  clearCoordPin?: () => void;
  clearPendingGlobeTap?: () => void;
  setLayerMode?: (mode: LayerMode) => void;
  setNightLights?: (on: boolean) => void;
  setStartFocus?: (lat?: number, lng?: number) => void;
  focusSelf?: (lat: number, lng: number, countryCode: string) => void;
};

export type MapUserLabel = { handle: string; lat: number; lng: number; self: boolean };

type GlobeNebulaApi = {
  create: (
    container: HTMLElement,
    options: {
      satelliteTextureUrl: string;
      countriesGeoJsonUrl: string;
      onSelectCountry: (code: string) => void;
      onSelectPin: (pin: unknown) => void;
      onLayerMode?: (mode: "cities" | "off" | "airports") => void;
      onSelectMapUser?: (anchor: MapUserAnchor | null) => void;
      onPlaceCard?: (anchor: PlaceAnchor | null) => void;
      onEmptyLandTap?: (point: { lat: number; lng: number; x: number; y: number }) => void;
      onLayersChange?: (state: LayerState) => void;
      waitForStartFocus?: boolean;
    }
  ) => GlobeHandle;
};

declare global {
  interface Window {
    Globe?: unknown;
    ILC_COUNTRY_CATALOG?: unknown;
    ILCGlobeNebula?: GlobeNebulaApi;
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-ilc-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "1") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.dataset.ilcSrc = src;
    script.onload = () => {
      script.dataset.loaded = "1";
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.body.appendChild(script);
  });
}

export default function GlobeHost({
  mapUsers,
  mapUserOpen,
  onSelectMapUser,
  onSelfLocation,
  locateRef,
  onLayersChange,
  shareLocation,
  showRestaurants,
  showCafes,
  onPlacesError
}: {
  onLayersChange: (controls: LayerControls | null) => void;
  locateRef: RefObject<(() => void) | null>;
  mapUsers: MapUserLabel[];
  mapUserOpen: boolean;
  onSelectMapUser: (anchor: MapUserAnchor | null) => void;
  onSelfLocation: (location: MapLocation) => void;
  shareLocation: boolean;
  showRestaurants: boolean;
  showCafes: boolean;
  onPlacesError: (message: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<GlobeHandle | null>(null);
  const layerHost = useRef({
    getLayerContext: () => globeRef.current?.getLayerContext?.() ?? null
  }).current;
  const dotsRef = useRef<PresenceDot[]>([]);
  const { dots, selfLocation, status } = usePresence(shareLocation);
  // undefined while locating, null when the location is unknown.
  const startFocus = selfLocation ?? (status === "unavailable" || status === "error" ? null : undefined);
  const startFocusRef = useRef(startFocus);
  startFocusRef.current = startFocus;
  useEffect(() => {
    if (startFocus !== undefined) globeRef.current?.setStartFocus?.(startFocus?.lat, startFocus?.lng);
  }, [startFocus]);
  const mapUsersRef = useRef<MapUserLabel[]>(mapUsers);
  const selectRef = useRef(onSelectMapUser);
  const placeCardRef = useRef<((anchor: PlaceAnchor | null) => void) | null>(null);
  const routeAnchorRef = useRef<PlaceAnchor | null>(null);
  const venueCardRef = useRef(false);
  const placeCardOpenRef = useRef(false);
  const closeOnlyRef = useRef(false);
  const selfRef = useRef<RouteOrigin | null>(null);
  const emptyTapRef = useRef<(point: { lat: number; lng: number; x: number; y: number }) => void>(() => {});
  selfRef.current = selfLocation;
  const clearCoordTarget = useCallback(() => {
    globeRef.current?.clearCoordPin?.();
  }, []);
  const dismissPlaceCard = useCallback(() => {
    venueCardRef.current = false;
    placeCardOpenRef.current = false;
    routeAnchorRef.current = null;
    globeRef.current?.clearActiveRoute?.();
    globeRef.current?.closePlaceCard?.();
    clearCoordTarget();
  }, [clearCoordTarget]);
  const venueKindRef = useRef("");
  const selectVenue = useCallback((anchor: PlaceAnchor) => {
    globeRef.current?.closePlaceCard?.();
    clearCoordTarget();
    placeCardOpenRef.current = true;
    venueCardRef.current = true;
    venueKindRef.current = anchor.node.kindLabel ?? "";
    routeAnchorRef.current = anchor;
    globeRef.current?.clearActiveRoute?.();
    placeCardRef.current?.(anchor);
  }, [clearCoordTarget]);
  const missVenueTap = useCallback(() => {
    if (!venueCardRef.current) return;
    venueCardRef.current = false;
    routeAnchorRef.current = null;
    globeRef.current?.clearActiveRoute?.();
    placeCardRef.current?.(null);
  }, []);
  const venueCardOpen = useCallback(() => venueCardRef.current, []);
  useEffect(() => {
    if (!venueCardRef.current) return;
    if (venueKindRef.current === "식당" && !showRestaurants) missVenueTap();
    if (venueKindRef.current === "카페" && !showCafes) missVenueTap();
  }, [showRestaurants, showCafes, missVenueTap]);
  useEffect(() => {
    preloadRouteData();
    const onDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".ilc-globe-ui")) return;
      closeOnlyRef.current = !!(placeCardOpenRef.current || venueCardRef.current);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);
  emptyTapRef.current = (point) => {
    if (closeOnlyRef.current) {
      closeOnlyRef.current = false;
      if (placeCardOpenRef.current || venueCardRef.current) {
        venueCardRef.current = false;
        placeCardOpenRef.current = false;
        routeAnchorRef.current = null;
        globeRef.current?.clearActiveRoute?.();
        globeRef.current?.closePlaceCard?.();
        placeCardRef.current?.(null);
        clearCoordTarget();
        return;
      }
    }
    const polygons = (globeRef.current?.getLayerContext?.()?.globe as { polygonsData?: () => unknown } | undefined)?.polygonsData?.();
    void locateLandWhenReady(point.lat, point.lng, polygons).then(async (land) => {
      if (!land || closeOnlyRef.current) return;
      await whenRouteNodesReady();
      if (closeOnlyRef.current) return;
      const planned = estimateCoordRoute(selfRef.current, land, getRouteData());
      const title = land.placeLabel || "선택한 위치";
      const anchor: PlaceAnchor = {
        node: {
          id: "coord-target",
          lat: land.lat,
          lng: land.lng,
          nameKo: title,
          nameEn: title,
          countryKo: land.nameKo,
          countryEn: land.nameEn,
          tz: land.tz
        },
        x: point.x,
        y: point.y,
        routeOverride: planned.route,
        coordText: `${land.lat.toFixed(5)}, ${land.lng.toFixed(5)}`,
        routeNote: planned.note || undefined
      };
      globeRef.current?.clearPendingGlobeTap?.();
      globeRef.current?.clearActiveRoute?.();
      globeRef.current?.setCoordPin?.(land.lat, land.lng);
      placeCardOpenRef.current = true;
      venueCardRef.current = false;
      routeAnchorRef.current = anchor;
      placeCardRef.current?.(anchor);
      if (planned.route.status === "ok" && planned.route.steps.length) globeRef.current?.setActiveRoute?.(planned.route.steps);
    });
  };
  const showRoute = useCallback((anchor: PlaceAnchor, steps: RouteStep[] | null) => {
    if (anchor !== routeAnchorRef.current) return;
    if (steps?.length) globeRef.current?.setActiveRoute?.(steps);
    else globeRef.current?.clearActiveRoute?.();
  }, []);

  dotsRef.current = dots;
  mapUsersRef.current = mapUsers;
  selectRef.current = onSelectMapUser;

  useEffect(() => {
    if (selfLocation) {
      const { lat, lng, countryCode, city } = selfLocation;
      onSelfLocation({ lat, lng, countryCode, city });
    }
  }, [selfLocation, onSelfLocation]);

  useEffect(() => {
    if (!selfLocation) return;
    const { lat, lng, countryCode } = selfLocation;
    locateRef.current = () => globeRef.current?.focusSelf?.(lat, lng, countryCode);
    return () => {
      locateRef.current = null;
    };
  }, [selfLocation, locateRef]);

  useEffect(() => {
    globeRef.current?.setMapUsers?.(mapUsers);
  }, [mapUsers]);

  useEffect(() => {
    if (!mapUserOpen) globeRef.current?.closeMapUser?.();
  }, [mapUserOpen]);

  useEffect(() => {
    let cancelled = false;
    let instance: GlobeHandle | null = null;

    async function start() {
      await loadScript("/vendor/globe.gl.min.js");
      if (cancelled) return;
      await loadScript("/globe/countryCatalog.js");
      if (cancelled) return;
      await loadScript("/globe/globeNebula.js");
      if (cancelled || !hostRef.current || !window.ILCGlobeNebula) return;

      instance = window.ILCGlobeNebula.create(hostRef.current, {
        satelliteTextureUrl: "./textures/earth-2k.jpg",
        countriesGeoJsonUrl: "./data/countries-110m.geojson",
        onSelectCountry: (code) => {
          console.log("onSelectCountry", code);
        },
        onSelectPin: (pin) => {
          console.log("onSelectPin", pin);
        },
        waitForStartFocus: startFocusRef.current === undefined,
        onSelectMapUser: (anchor) => selectRef.current(anchor),
        onPlaceCard: (anchor) => {
          venueCardRef.current = false;
          placeCardOpenRef.current = !!anchor;
          routeAnchorRef.current = anchor;
          globeRef.current?.clearActiveRoute?.();
          if (anchor) clearCoordTarget();
          placeCardRef.current?.(anchor);
        },
        onEmptyLandTap: (point) => emptyTapRef.current(point),
        onLayersChange: (state) =>
          onLayersChange({
            ...state,
            setMode: (mode) => globeRef.current?.setLayerMode?.(mode),
            setLights: (on) => globeRef.current?.setNightLights?.(on)
          })
      });
      globeRef.current = instance;
      setSharedCityNodes(() => globeRef.current?.getLayerContext?.()?.nodes ?? []);
      if (startFocusRef.current) instance.setStartFocus?.(startFocusRef.current.lat, startFocusRef.current.lng);
      instance.setPresenceDots?.(dotsRef.current);
      instance.setMapUsers?.(mapUsersRef.current);
    }

    start().catch((error) => {
      if (!cancelled) console.error(error);
    });

    return () => {
      cancelled = true;
      setSharedCityNodes(null);
      routeAnchorRef.current = null;
      if (instance) {
        instance.destroy();
        instance = null;
      }
      if (globeRef.current) globeRef.current = null;
      placeCardRef.current?.(null);
      onLayersChange(null);
    };
  }, [onLayersChange]);

  useEffect(() => {
    globeRef.current?.setPresenceDots?.(dots);
  }, [dots]);

  useLayoutEffect(() => {
    const syncModePosition = () => {
      const card = document.querySelector(".ilc-globe-card");
      const cardOpen = !!(card && card.classList.contains("is-open"));
      const cardHeight = cardOpen ? card.getBoundingClientRect().height : 0;
      const modeBottom = cardOpen ? 12 + cardHeight + 10 : 12;
      document.documentElement.style.setProperty("--ilc-mode-bottom", `${modeBottom}px`);
    };

    syncModePosition();

    let cardObserver: ResizeObserver | null = null;
    let cardClassObserver: MutationObserver | null = null;
    const attachCard = () => {
      const card = document.querySelector(".ilc-globe-card");
      if (!card || cardObserver) return;
      cardObserver = new ResizeObserver(syncModePosition);
      cardObserver.observe(card);
      cardClassObserver = new MutationObserver(syncModePosition);
      cardClassObserver.observe(card, { attributes: true, attributeFilter: ["class"] });
      syncModePosition();
    };

    attachCard();
    const hostObserver = new MutationObserver(attachCard);
    if (hostRef.current) hostObserver.observe(hostRef.current, { childList: true, subtree: true });

    return () => {
      cardObserver?.disconnect();
      cardClassObserver?.disconnect();
      hostObserver.disconnect();
      document.documentElement.style.removeProperty("--ilc-mode-bottom");
    };
  }, []);

  return (
    <>
      <div id="ilc-globe-host" ref={hostRef} />
      <PlaceDotsLayer
        host={layerHost}
        showRestaurants={showRestaurants}
        showCafes={showCafes}
        venueCardOpen={venueCardOpen}
        onSelect={selectVenue}
        onMissTap={missVenueTap}
        onError={onPlacesError}
      />
      <PlaceInfoCardLayer showRef={placeCardRef} self={selfLocation} onDismiss={dismissPlaceCard} onRoute={showRoute} />
    </>
  );
}
