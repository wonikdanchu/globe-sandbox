"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useMapUsers, type MapLocation, type MapViewer } from "@/hooks/useMapUsers";
import type { MapUser } from "@/lib/supabase/mapUsers";
import { formatLocation, formatMapUserLocation } from "@/lib/worldCountries";
import AuthSheet from "./AuthSheet";
import GlobeHost, { type MapUserLabel } from "./GlobeHost";
import type { LayerControls } from "./LayerMenu";
import type { PlaceVisibility } from "./PlaceMenu";
import MapUserCard, { type MapUserAnchor } from "./MapUserCard";

export default function GlobeApp() {
  const [viewer, setViewer] = useState<MapViewer>(null);
  const [shareLocation, setShareLocation] = useState(false);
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
  const [layers, setLayers] = useState<LayerControls | null>(null);
  const [places, setPlaces] = useState<PlaceVisibility>({ restaurants: false, cafes: false });
  const [placeError, setPlaceError] = useState("");
  const togglePlace = useCallback((kind: keyof PlaceVisibility) => {
    setPlaceError("");
    setPlaces((current) => ({ ...current, [kind]: !current[kind] }));
  }, []);
  const hidePlaces = useCallback(() => setPlaces({ restaurants: false, cafes: false }), []);
  const locateRef = useRef<(() => void) | null>(null);
  const locate = useCallback(() => locateRef.current?.(), []);

  return (
    <>
      <GlobeHost
        mapUsers={labels}
        mapUserOpen={!!selected}
        onSelectMapUser={setAnchor}
        onSelfLocation={setLocation}
        locateRef={locateRef}
        onLayersChange={setLayers}
        shareLocation={shareLocation}
        showRestaurants={places.restaurants}
        showCafes={places.cafes}
        onPlacesError={setPlaceError}
      />
      {anchor && selected && (
        <MapUserCard user={selected} anchor={anchor} locationName={formatMapUserLocation(selected)} onClose={close} />
      )}
      <AuthSheet
        locationName={location ? formatLocation(location.countryCode, location.city) : ""}
        onLocate={location ? locate : undefined}
        layers={layers}
        onViewerChange={setViewer}
        onShareChange={setShareLocation}
        places={places}
        placeError={placeError}
        onTogglePlace={togglePlace}
        onHidePlaces={hidePlaces}
      />
    </>
  );
}
