"use client";

import { useEffect, useState } from "react";
import { getSharedCityNodes, resolveStoredLocation } from "@/lib/geoSnap";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { leaveMapPresence, listMapUsers, touchMapPresence, type MapUser } from "@/lib/supabase/mapUsers";
import type { Profile } from "@/lib/supabase/profile";
import { findWorldCountry } from "@/lib/worldCountries";

export type MapViewer = { userId: string; profile: Profile | null; visible: boolean } | null;
export type MapLocation = { lat: number; lng: number; countryCode: string; city: string } | null;

const POLL_MS = 20000;
const NONE: MapUser[] = [];

/** Places other members with the same rule as the viewer. Rows without a country keep their coordinates. */
function snapMapUser(user: MapUser): MapUser {
  const nodes = getSharedCityNodes();
  const country = findWorldCountry(user.country_code);
  if (!country || !nodes.length) return user;
  const { lat, lng, city } = resolveStoredLocation(country, nodes, user);
  return { ...user, lat, lng, city: city || null };
}

/** Keeps this member's presence fresh and polls the other members online. */
export function useMapUsers(viewer: MapViewer, location: MapLocation): MapUser[] {
  const [others, setOthers] = useState<MapUser[]>(NONE);
  const userId = viewer?.userId ?? "";
  const hasProfile = !!viewer?.profile;
  const visible = !!viewer?.visible;
  const lat = location?.lat;
  const lng = location?.lng;
  const countryCode = location?.countryCode ?? "";
  const city = location?.city ?? "";

  useEffect(() => {
    if (!getSupabaseBrowserClient()) return;
    let active = true;
    let running = false;
    let retry = 0;

    const sync = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        if (hasProfile && visible && lat !== undefined && lng !== undefined) {
          await touchMapPresence(lat, lng, countryCode, city).catch(() => {});
        } else if (hasProfile && !visible) {
          await leaveMapPresence().catch(() => {});
        }
        const users = await listMapUsers();
        if (!active) return;
        const next = users.filter((user) => !user.is_self).map(snapMapUser).sort((a, b) => a.handle.localeCompare(b.handle));
        setOthers((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
        // The globe may still be loading its city nodes on the first poll.
        if (next.length && !getSharedCityNodes().length && !retry) {
          retry = window.setTimeout(() => {
            if (active) setOthers((prev) => prev.map(snapMapUser));
          }, 3000);
        }
      } catch {
        // Keep the last known list until the next poll.
      } finally {
        running = false;
      }
    };

    void sync();
    const timer = window.setInterval(sync, POLL_MS);
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      window.clearTimeout(retry);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [userId, hasProfile, visible, lat, lng, countryCode, city]);

  return others;
}
