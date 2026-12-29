"use client";

import { useEffect, useRef, useState } from "react";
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
      onClose: () => void;
      onLayerMode?: (mode: "cities" | "infra" | "airports") => void;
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
  const { dots, totalCount } = usePresence();
  const [layerMode, setLayerMode] = useState<"cities" | "infra" | "airports">("cities");
  const [sourceOpen, setSourceOpen] = useState(false);
  const sourceRef = useRef<HTMLDivElement | null>(null);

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
        },
        onClose: () => {
          console.log("onClose");
        },
        onLayerMode: (mode) => {
          setLayerMode(mode === "infra" || mode === "airports" ? mode : "cities");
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

  useEffect(() => {
    if (!sourceOpen) return;
    function onPointerDown(event: PointerEvent) {
      const root = sourceRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      setSourceOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [sourceOpen]);

  return (
    <>
      <div id="ilc-globe-host" ref={hostRef} />
      <div className="ilc-presence-badge" aria-live="polite">
        <span className="ilc-presence-badge-dot" />
        <span>내 위치</span>
        <span>현재 접속 {totalCount}</span>
        <span className="ilc-rhythm-badge-dot" />
        <span>{layerMode === "airports" ? "주요 공항 · 현지 시각" : layerMode === "infra" ? "해저케이블 거점 · 현지 시각" : "주요 도시 · 현지 시각"}</span>
      </div>
      <div className="ilc-source" ref={sourceRef}>
        {sourceOpen ? (
          <div className="ilc-source-caption">
            <p>
              도시:{" "}
              <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">
                GeoNames (CC BY 4.0)
              </a>
            </p>
            <p>
              해저케이블 거점:{" "}
              <a href="https://www.submarinecablemap.com/" target="_blank" rel="noopener noreferrer">
                TeleGeography Submarine Cable Map (지도 인용 CC BY-SA 4.0)
              </a>
            </p>
            <p>
              주요 공항:{" "}
              <a href="https://ourairports.com/data/" target="_blank" rel="noopener noreferrer">
                OurAirports (Public Domain)
              </a>
            </p>
          </div>
        ) : null}
        <button
          type="button"
          className="ilc-source-trigger"
          aria-expanded={sourceOpen}
          onClick={() => setSourceOpen((open) => !open)}
        >
          출처
        </button>
      </div>
    </>
  );
}
