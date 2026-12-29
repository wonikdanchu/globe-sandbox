"use client";

import { useEffect, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { PRESENCE_CHANNEL } from "@/lib/constants";
import { buildSnappedLocation, type SnappedLocation } from "@/lib/geoSnap";
import { getSupabase } from "@/lib/supabase";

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

async function fallbackCountryFromTimeZone(): Promise<string> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!timeZone) return "";
  const response = await fetch("/data/global-internet-nodes.json");
  const nodes = (await response.json()) as Array<{ tz?: string; isoA2?: string }>;
  if (!Array.isArray(nodes)) return "";
  const counts = new Map<string, number>();
  let best = "";
  let bestCount = 0;
  for (const node of nodes) {
    if (!node || node.tz !== timeZone || !node.isoA2) continue;
    const code = node.isoA2.toUpperCase();
    const next = (counts.get(code) || 0) + 1;
    counts.set(code, next);
    if (next > bestCount) {
      best = code;
      bestCount = next;
    }
  }
  return best;
}

async function resolveCountryCode(): Promise<string> {
  try {
    const response = await fetch("/api/geo", { cache: "no-store" });
    const geo = (await response.json()) as GeoResponse;
    if (geo.available && geo.countryCode) return geo.countryCode;
  } catch {
    // Fall through to the browser timezone when geo is unavailable.
  }
  try {
    return await fallbackCountryFromTimeZone();
  } catch {
    return "";
  }
}

export function usePresence() {
  const [dots, setDots] = useState<PresenceDot[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [status, setStatus] = useState("idle");

  useEffect(() => {
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let location: SnappedLocation | null = null;
    let joinedAt = 0;
    const sessionKey = createSessionKey();
    const supabase = getSupabase();

    function publishSync() {
      if (!channel || cancelled) return;
      const state = channel.presenceState<PresencePayload>();
      const buckets = new Map<string, PresenceDot>();
      let total = 0;

      Object.keys(state).forEach((key) => {
        const entries = state[key] || [];
        const latest = entries[entries.length - 1];
        if (!latest || typeof latest.lat !== "number" || typeof latest.lng !== "number") return;
        total += 1;
        const id = bucketKey(latest.lat, latest.lng);
        const current = buckets.get(id) || { lat: latest.lat, lng: latest.lng, count: 0, hasSelf: false };
        current.count += 1;
        if (key === sessionKey) current.hasSelf = true;
        buckets.set(id, current);
      });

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

    async function start() {
      setStatus("locating");
      const countryCode = await resolveCountryCode();
      if (cancelled) return;
      if (!countryCode) {
        setStatus("unavailable");
        return;
      }

      location = buildSnappedLocation(countryCode, sessionKey);
      if (!location) {
        setStatus("unavailable");
        return;
      }
      joinedAt = Date.now();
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
        if (nextStatus === "SUBSCRIBED" && document.visibilityState === "visible") {
          await trackSelf();
        }
      });
    }

    function onVisibility() {
      if (!channel) return;
      if (document.visibilityState === "hidden") {
        void channel.untrack();
      } else if (document.visibilityState === "visible") {
        void trackSelf();
      }
    }

    function onPageHide() {
      if (!channel || !supabase) return;
      void channel.untrack();
      void supabase.removeChannel(channel);
      channel = null;
    }

    start().catch(() => {
      if (!cancelled) setStatus("error");
    });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      if (channel && supabase) {
        void channel.untrack();
        void supabase.removeChannel(channel);
      }
      channel = null;
    };
  }, []);

  return { dots, totalCount, status };
}
