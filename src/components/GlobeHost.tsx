"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { usePresence, type PresenceDot } from "@/hooks/usePresence";

type GlobeHandle = {
  destroy: () => void;
  setPresenceDots?: (dots: PresenceDot[]) => void;
};

type GlobeNebulaApi = {
  create: (
    container: HTMLElement,
    options: {
      satelliteTextureUrl: string;
      countriesGeoJsonUrl: string;
      onSelectCountry: (code: string) => void;
      onSelectPin: (pin: unknown) => void;
      onLayerMode?: (mode: "cities" | "airports") => void;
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

export default function GlobeHost() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<GlobeHandle | null>(null);
  const dotsRef = useRef<PresenceDot[]>([]);
  const { dots } = usePresence();

  dotsRef.current = dots;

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
        }
      });
      globeRef.current = instance;
      instance.setPresenceDots?.(dotsRef.current);
    }

    start().catch((error) => {
      if (!cancelled) console.error(error);
    });

    return () => {
      cancelled = true;
      if (instance) {
        instance.destroy();
        instance = null;
      }
      if (globeRef.current) globeRef.current = null;
    };
  }, []);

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

  return <div id="ilc-globe-host" ref={hostRef} />;
}
