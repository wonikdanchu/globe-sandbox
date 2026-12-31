"use client";

import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { PRESENCE_CHANNEL } from "@/lib/constants";
import {
  findCountry,
  getSharedCityNodes,
  parseLatLng,
  resolveStoredLocation,
  snapCountryLocation,
  type SnappedLocation
} from "@/lib/geoSnap";
import { getSupabase } from "@/lib/supabase";
import { findWorldCountry } from "@/lib/worldCountries";

export type SelfLocation = SnappedLocation & { city: string };

export type PresenceDot = {
  lat: number;
  lng: number;
  count: number;
  hasSelf: boolean;
};

type PresencePayload = {
  countryCode: string;
  nameKo: string;
  nameEn: string;
  lat: number;
  lng: number;
  joinedAt: number;
};

type GeoResponse = {
  available?: boolean;
  countryCode?: string;
  city?: string;
  /** Coordinates of the city node chosen on the server. */
  lat?: number;
  lng?: number;
};

function createSessionKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function bucketKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

async function resolveLocation(): Promise<SelfLocation | null> {
  const params = new URLSearchParams();
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone) params.set("tz", timeZone);
  } catch {
    // The server can still use the IP location.
  }
  if (process.env.NODE_ENV !== "production") {
    const page = new URLSearchParams(window.location.search);
    for (const key of ["country", "city"]) {
      const value = page.get(key);
      if (value !== null) params.set(key, value);
    }
  }

  try {
    const response = await fetch(`/api/location?${params}`, { cache: "no-store" });
    if (!response.ok) throw new Error("location unavailable");
    const geo = (await response.json()) as GeoResponse;
    const country = geo.available ? findWorldCountry(geo.countryCode) : null;
    if (!country) return null;
    return { ...snapCountryLocation(country), ...parseLatLng(geo.lat, geo.lng), city: geo.city || "" };
  } catch {
    // Fall back to the country-only endpoint.
  }

  try {
    const response = await fetch("/api/geo", { cache: "no-store" });
    const geo = (await response.json()) as GeoResponse;
    const country = geo.available && geo.countryCode ? findCountry(geo.countryCode) : null;
    const location = country ? snapCountryLocation(country) : null;
    return location ? { ...location, city: "" } : null;
  } catch {
    return null;
  }
}

export function usePresence(share = false) {
  const [dots, setDots] = useState<PresenceDot[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [status, setStatus] = useState("idle");
  const [selfLocation, setSelfLocation] = useState<SelfLocation | null>(null);
  const shareRef = useRef(share);
  const syncShareRef = useRef<() => void>(() => {});
  shareRef.current = share;

  useEffect(() => {
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let location: SnappedLocation | null = null;
    let joinedAt = 0;
    const sessionKey = createSessionKey();
    const supabase = getSupabase();

    function withLocalSelf(buckets: Map<string, PresenceDot>) {
      if (!location) return;
      const id = bucketKey(location.lat, location.lng);
      const current = buckets.get(id);
      if (current) {
        current.hasSelf = true;
        return;
      }
      buckets.set(id, { lat: location.lat, lng: location.lng, count: 1, hasSelf: true });
    }

    function publishSync() {
      if (!channel || cancelled) return;
      const state = channel.presenceState<PresencePayload>();
      const buckets = new Map<string, PresenceDot>();
      const nodes = getSharedCityNodes();
      let total = 0;

      Object.keys(state).forEach((key) => {
        const entries = state[key] || [];
        const latest = entries[entries.length - 1];
        if (!latest || typeof latest.lat !== "number" || typeof latest.lng !== "number") return;
        total += 1;
        const country = key !== sessionKey && nodes.length ? findWorldCountry(latest.countryCode) : null;
        const { lat, lng } = country ? resolveStoredLocation(country, nodes, latest) : latest;
        const id = bucketKey(lat, lng);
        const current = buckets.get(id) || { lat, lng, count: 0, hasSelf: false };
        current.count += 1;
        if (key === sessionKey) current.hasSelf = true;
        buckets.set(id, current);
      });

      withLocalSelf(buckets);
      setDots(Array.from(buckets.values()));
      setTotalCount(total);
    }

    async function trackSelf() {
      if (!channel || !location || cancelled) return;
      await channel.track({
        countryCode: location.countryCode,
        nameKo: location.nameKo,
        nameEn: location.nameEn,
        lat: location.lat,
        lng: location.lng,
        joinedAt
      });
    }

    async function syncShare() {
      if (!channel || cancelled) return;
      if (shareRef.current && location && document.visibilityState === "visible") {
        await trackSelf();
        return;
      }
      await channel.untrack();
      publishSync();
    }

    async function start() {
      setStatus("locating");
      const resolved = await resolveLocation();
      if (cancelled) return;
      if (!resolved) {
        setStatus("unavailable");
        return;
      }
      location = resolved;
      joinedAt = Date.now();
      setSelfLocation(resolved);
      setDots([{ lat: location.lat, lng: location.lng, count: 1, hasSelf: true }]);
      setTotalCount(1);

      if (!supabase) {
        setStatus("offline");
        return;
      }

      channel = supabase.channel(PRESENCE_CHANNEL, {
        config: { presence: { key: sessionKey } }
      });
      channel.on("presence", { event: "sync" }, publishSync);
      channel.subscribe(async (nextStatus) => {
        if (cancelled) return;
        setStatus(nextStatus);
        if (nextStatus === "SUBSCRIBED") {
          await syncShare();
        }
      });
    }

    function onVisibility() {
      if (!channel) return;
      void syncShare();
    }

    function onPageHide() {
      if (!channel || !supabase) return;
      void channel.untrack();
      void supabase.removeChannel(channel);
      channel = null;
    }

    syncShareRef.current = () => {
      void syncShare();
    };
    start().catch(() => {
      if (!cancelled) setStatus("error");
    });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      cancelled = true;
      syncShareRef.current = () => {};
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      if (channel && supabase) {
        void channel.untrack();
        void supabase.removeChannel(channel);
      }
      channel = null;
    };
  }, []);

  useEffect(() => {
    syncShareRef.current();
  }, [share]);

  return { dots, totalCount, status, selfLocation };
}
