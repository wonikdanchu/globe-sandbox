"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useMapUsers, type MapLocation, type MapViewer } from "@/hooks/useMapUsers";
import { ENABLE_DUMMY_DOTS } from "@/lib/dummyActivityDots";
import type { MapUser } from "@/lib/supabase/mapUsers";
import { formatLocation, formatMapUserLocation } from "@/lib/worldCountries";
import AuthSheet from "./AuthSheet";
import GlobeHost, { type MapUserLabel } from "./GlobeHost";
import type { LayerControls } from "./LayerMenu";
import MapUserCard, { type MapUserAnchor } from "./MapUserCard";

export default function GlobeApp() {
  const [viewer, setViewer] = useState<MapViewer>(null);
  const [shareLocation, setShareLocation] = useState(false);
  const [location, setLocation] = useState<MapLocation>(null);
  const [anchor, setAnchor] = useState<MapUserAnchor | null>(null);
  const others = useMapUsers(viewer, location);
  const profile = viewer?.profile ?? null;
  const visible = !!viewer?.visible;
  const [dotsHidden, setDotsHidden] = useState(false);
  // Hiding only lasts while signed in, since guests have no menu to undo it.
  if (dotsHidden && !profile) setDotsHidden(false);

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
  const [layers, setLayers] = useState<LayerControls | null>(null);
  const locateRef = useRef<(() => void) | null>(null);
  const locate = useCallback(() => locateRef.current?.(), []);

  return (
    <>
      <GlobeHost
        activity={profile && dotsHidden ? "hidden" : (profile?.activity ?? "none")}
        mapUsers={labels}
        mapUserOpen={!!selected}
        onSelectMapUser={setAnchor}
        onSelfLocation={setLocation}
        locateRef={locateRef}
        onLayersChange={setLayers}
        shareLocation={shareLocation}
      />
      {anchor && selected && (
        <MapUserCard user={selected} anchor={anchor} locationName={formatMapUserLocation(selected)} onClose={close} />
      )}
      <AuthSheet
        locationName={location ? formatLocation(location.countryCode, location.city) : ""}
        dotsHidden={dotsHidden}
        onDotsHiddenChange={ENABLE_DUMMY_DOTS ? setDotsHidden : undefined}
        onLocate={location ? locate : undefined}
        layers={layers}
        onViewerChange={setViewer}
        onShareChange={setShareLocation}
      />
    </>
  );
}
