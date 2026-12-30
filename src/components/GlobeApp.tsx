"use client";

import { useCallback, useMemo, useState } from "react";
import { useMapUsers, type MapLocation, type MapViewer } from "@/hooks/useMapUsers";
import type { MapUser } from "@/lib/supabase/mapUsers";
import { formatLocation, formatMapUserLocation } from "@/lib/worldCountries";
import AuthSheet from "./AuthSheet";
import GlobeHost, { type MapUserLabel } from "./GlobeHost";
import MapUserCard, { type MapUserAnchor } from "./MapUserCard";

export default function GlobeApp() {
  const [viewer, setViewer] = useState<MapViewer>(null);
  const [location, setLocation] = useState<MapLocation>(null);
  const [anchor, setAnchor] = useState<MapUserAnchor | null>(null);
  const others = useMapUsers(viewer, location);
  const profile = viewer?.profile ?? null;
  const visible = !!viewer?.visible;

  const users = useMemo<MapUser[]>(() => {
    const rest = profile ? others.filter((user) => user.handle !== profile.handle) : others;
    if (!profile || !visible || !location) return rest;
    const { handle, bio, avatar_path, activity, activity_custom } = profile;
    const { lat, lng, countryCode, city } = location;
    const self = { handle, bio, avatar_path, activity, activity_custom, lat, lng, country_code: countryCode, city };
    return [{ ...self, is_self: true }, ...rest];
  }, [others, profile, visible, location]);

  const labelKey = JSON.stringify(
    users.map((user): MapUserLabel => ({ handle: user.handle, lat: user.lat, lng: user.lng, self: user.is_self }))
  );
  const labels = useMemo(() => JSON.parse(labelKey) as MapUserLabel[], [labelKey]);

  const selected = anchor ? users.find((user) => user.handle === anchor.handle) : undefined;
  const close = useCallback(() => setAnchor(null), []);

  return (
    <>
      <GlobeHost
        activity={profile?.activity ?? "none"}
        mapUsers={labels}
        mapUserOpen={!!selected}
        onSelectMapUser={setAnchor}
        onSelfLocation={setLocation}
      />
      {anchor && selected && (
        <MapUserCard user={selected} anchor={anchor} locationName={formatMapUserLocation(selected)} onClose={close} />
      )}
      <AuthSheet locationName={location ? formatLocation(location.countryCode, location.city) : ""} onViewerChange={setViewer} />
    </>
  );
}
