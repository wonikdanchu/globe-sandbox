// Arbitrary land taps reuse the loaded country outlines and the existing route estimator.
import { dayPart, distanceKm, type DayPhase, type LatLng } from "./placeInfo";
import { findWorldCountry } from "./worldCountries";
import {
  ROAD_DETOUR_FACTOR,
  ROAD_SPEED_LONG_KMH,
  estimateRoute,
  formatMinutes,
  type RouteData,
  type RouteEstimate,
  type RouteMode,
  type RouteNode,
  type RouteOrigin,
  type RouteStep
} from "./routeEstimate";
import { getRouteData, preloadRouteData, whenRouteNodesReady } from "./routeData";

export type CoordTarget = LatLng & {
  isoA2: string;
  isoKnown: boolean;
  nameKo: string;
  nameEn: string;
  nearbyCity: string;
  placeLabel: string;
  tz?: string;
};

export type CoordRouteResult = {
  route: RouteEstimate;
  note: string;
};

type Ring = number[];
type LandPiece = { rings: Ring[]; minX: number; minY: number; maxX: number; maxY: number; iso: string };
type LandIndex = { source: unknown; pieces: LandPiece[] };

const LONG_EGRESS_KM = 150;
const COORD_ID = "coord-target";

let landIndex: LandIndex | null = null;

export function normalizeCoord(lat: number, lng: number): LatLng | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let wrapped = lng;
  while (wrapped > 180) wrapped -= 360;
  while (wrapped < -180) wrapped += 360;
  const clamped = Math.max(-90, Math.min(90, lat));
  return { lat: Number(clamped.toFixed(5)), lng: Number(wrapped.toFixed(5)) };
}

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const yi = ring[i + 1];
    const yj = ring[j + 1];
    if (yi > y !== yj > y && x < ((ring[j] - ring[i]) * (y - yi)) / (yj - yi) + ring[i]) inside = !inside;
  }
  return inside;
}

function inPiece(piece: LandPiece, lng: number, lat: number): boolean {
  let x = lng;
  if (x < piece.minX && piece.maxX > 180) x += 360;
  if (x < piece.minX || x > piece.maxX || lat < piece.minY || lat > piece.maxY) return false;
  if (!inRing(piece.rings[0], x, lat)) return false;
  for (let i = 1; i < piece.rings.length; i++) if (inRing(piece.rings[i], x, lat)) return false;
  return true;
}

function makePiece(rings: number[][][], iso: string): LandPiece | null {
  const outer = rings[0];
  if (!outer || outer.length < 3) return null;
  let crosses = false;
  for (let i = 1; i < outer.length; i++) if (Math.abs(outer[i][0] - outer[i - 1][0]) > 180) crosses = true;
  const polar = outer.some((point) => Math.abs(point[1]) > 85);
  const flat = rings.map((ring) => {
    const out: number[] = [];
    for (const point of ring) out.push(crosses && !polar && point[0] < 0 ? point[0] + 360 : point[0], point[1]);
    return out;
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < flat[0].length; i += 2) {
    minX = Math.min(minX, flat[0][i]);
    maxX = Math.max(maxX, flat[0][i]);
    minY = Math.min(minY, flat[0][i + 1]);
    maxY = Math.max(maxY, flat[0][i + 1]);
  }
  return { rings: flat, minX, minY, maxX, maxY, iso };
}

function pieceIso(props: Record<string, unknown> | null | undefined, fallback = ""): string {
  for (const raw of [props?.iso_a2, props?.ISO_A2, props?.ISO_A2_EH, props?.isoA2, fallback]) {
    const code = String(raw ?? "");
    if (/^[A-Za-z]{2}$/.test(code)) return code.toUpperCase();
  }
  return "";
}

function decodeTopology(data: {
  arcs: number[][][];
  transform?: { scale: number[]; translate: number[] };
  objects: Record<string, { geometries?: { type?: string; arcs?: unknown; properties?: { name?: string } }[] }>;
}): LandPiece[] {
  const transform = data.transform;
  const arcs = data.arcs.map((arc) => {
    if (!transform) return arc;
    let x = 0;
    let y = 0;
    return arc.map((point) => {
      x += point[0];
      y += point[1];
      return [x * transform.scale[0] + transform.translate[0], y * transform.scale[1] + transform.translate[1]];
    });
  });
  const ring = (ids: number[]) => {
    const out: number[][] = [];
    for (const id of ids) {
      const arc = id < 0 ? arcs[~id].slice().reverse() : arcs[id];
      for (let i = out.length ? 1 : 0; i < arc.length; i++) out.push(arc[i]);
    }
    return out;
  };
  const pieces: LandPiece[] = [];
  const root = data.objects.countries ?? Object.values(data.objects)[0];
  for (const geom of root?.geometries ?? []) {
    const polys = geom.type === "Polygon" ? [geom.arcs as number[][]] : geom.type === "MultiPolygon" ? (geom.arcs as number[][][]) : [];
    for (const poly of polys) {
      const piece = makePiece(poly.map(ring), "");
      if (piece) pieces.push(piece);
    }
  }
  return pieces;
}

function decodeGeoJson(features: { properties?: Record<string, unknown> | null; geometry?: { type?: string; coordinates?: unknown } | null }[]): LandPiece[] {
  const pieces: LandPiece[] = [];
  for (const feature of features) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const iso = pieceIso(feature.properties);
    const polys =
      geometry.type === "Polygon"
        ? [geometry.coordinates as number[][][]]
        : geometry.type === "MultiPolygon"
          ? (geometry.coordinates as number[][][][])
          : [];
    for (const poly of polys) {
      const piece = makePiece(poly, iso);
      if (piece) pieces.push(piece);
    }
  }
  return pieces;
}

function hitPiece(pieces: LandPiece[], lat: number, lng: number): LandPiece | null {
  for (const piece of pieces) if (inPiece(piece, lng, lat)) return piece;
  return null;
}

function borderPieces(): LandPiece[] | null {
  const borders = getRouteData()?.borders;
  if (!borders) return null;
  if (landIndex?.source === borders) return landIndex.pieces;
  const pieces =
    borders.type === "Topology"
      ? decodeTopology(borders as Parameters<typeof decodeTopology>[0])
      : borders.type === "FeatureCollection"
        ? decodeGeoJson((borders as { features: Parameters<typeof decodeGeoJson>[0] }).features)
        : [];
  landIndex = { source: borders, pieces };
  return pieces;
}

const COMPASS_KO = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"] as const;
const NEAR_CITY_KM = 20;
const RAD = Math.PI / 180;

function nearestCity(lat: number, lng: number, isoA2: string, cities: RouteNode[]): RouteNode | null {
  let best: RouteNode | null = null;
  let bestKm = Infinity;
  let local: RouteNode | null = null;
  let localKm = Infinity;
  for (const city of cities) {
    const km = distanceKm({ lat, lng }, city);
    if (km < bestKm) {
      bestKm = km;
      best = city;
    }
    if (isoA2 && city.isoA2 === isoA2 && km < localKm) {
      localKm = km;
      local = city;
    }
  }
  return local ?? best;
}

function cityName(city: RouteNode): string {
  return city.nameKo || city.nameEn || "";
}

/** Initial bearing from the nearby city toward the tapped point, 0°–360°. */
function bearingDeg(from: LatLng, to: LatLng): number {
  const lat1 = from.lat * RAD;
  const lat2 = to.lat * RAD;
  const dLng = (to.lng - from.lng) * RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function placeLabelFor(point: LatLng, city: RouteNode | null): string {
  const name = city ? cityName(city) : "";
  if (!city || !name) return "선택한 위치";
  const km = distanceKm(city, point);
  if (!Number.isFinite(km) || km < NEAR_CITY_KM) return `${name} 부근`;
  const dir = COMPASS_KO[Math.round(bearingDeg(city, point) / 45) % 8];
  return `${name} ${dir}쪽 약 ${Math.round(km)}km`;
}

/** Land lookup against outlines already in memory. Sea and unloaded outlines return null. */
export function locateLand(lat: number, lng: number, polygons: unknown): CoordTarget | null {
  const point = normalizeCoord(lat, lng);
  if (!point) return null;
  const features = Array.isArray(polygons) ? (polygons as Parameters<typeof decodeGeoJson>[0]) : [];
  const outline = features.length ? decodeGeoJson(features) : [];
  const detailed = borderPieces();
  const landHit = detailed ? hitPiece(detailed, point.lat, point.lng) : hitPiece(outline, point.lat, point.lng);
  if (!landHit) return null;
  const countryHit = hitPiece(outline, point.lat, point.lng);
  const cities = getRouteData()?.cities ?? [];
  const isoKnown = !!countryHit?.iso;
  const isoA2 = countryHit?.iso || "";
  // Same-country city when the polygon ISO is known; otherwise the global nearest city.
  const city = nearestCity(point.lat, point.lng, isoKnown ? isoA2 : "", cities);
  const named = isoKnown ? findWorldCountry(isoA2) : null;
  const nearCity = city && distanceKm(point, city) <= 150 ? city : null;
  const countryKo = isoKnown ? named?.nameKo || named?.nameEn || isoA2 : "국가 미확인";
  const countryEn = isoKnown ? named?.nameEn || isoA2 : "Unknown country";
  return {
    ...point,
    isoA2: isoKnown ? isoA2 : city?.isoA2 || "",
    isoKnown,
    nameKo: countryKo,
    nameEn: countryEn,
    nearbyCity: city ? cityName(city) : "",
    placeLabel: placeLabelFor(point, city),
    tz: nearCity?.tz
  };
}

export async function locateLandWhenReady(lat: number, lng: number, polygons: unknown): Promise<CoordTarget | null> {
  preloadRouteData();
  await whenRouteNodesReady();
  if (!getRouteData()?.borders) {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  }
  return locateLand(lat, lng, polygons);
}

function nearestAirport(airports: RouteNode[], point: LatLng, isoA2: string, isoKnown: boolean): { airport: RouteNode; fallback: boolean; km: number } | null {
  const same = isoKnown && isoA2 ? airports.filter((airport) => airport.isoA2 === isoA2) : [];
  const pool = same.length ? same : airports;
  let best: RouteNode | null = null;
  let bestKm = Infinity;
  for (const airport of pool) {
    const km = distanceKm(point, airport);
    if (km < bestKm) {
      bestKm = km;
      best = airport;
    }
  }
  return best ? { airport: best, fallback: same.length === 0, km: bestKm } : null;
}

function roadLeg(from: LatLng, to: LatLng, fromLabel: string, toLabel: string): RouteStep {
  const km = distanceKm(from, to) * ROAD_DETOUR_FACTOR;
  const durationMin = Math.max(5, Math.round((km / ROAD_SPEED_LONG_KMH) * 60));
  return {
    type: "road",
    fromLabel,
    toLabel,
    durationMin,
    distanceKm: km,
    from: { lat: from.lat, lng: from.lng },
    to: { lat: to.lat, lng: to.lng }
  };
}

function airportLabel(airport: RouteNode): string {
  return airport.iata || airport.nameKo || airport.nameEn || "공항";
}

const MODE_LABEL: Record<RouteMode, string> = { road: "육로", nonstop: "항공 · 직항", onestop: "항공 · 1회 경유" };

function arrivalAt(pt: LatLng, when: Date): { solarTime: string; sky: DayPhase } {
  const utc = when.getUTCHours() * 60 + when.getUTCMinutes();
  const m = ((Math.round(utc + (pt.lng / 15) * 60) % 1440) + 1440) % 1440;
  const solarTime = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { solarTime, sky: dayPart(m) };
}

function finishRoute(mode: RouteMode, steps: RouteStep[], notes: string[], target: LatLng, precise: boolean): RouteEstimate {
  const totalMin = steps.reduce((sum, step) => sum + (Number.isFinite(step.durationMin) ? step.durationMin : 0), 0);
  const totalKm = steps.reduce((sum, step) => sum + (step.distanceKm ?? 0), 0);
  return {
    status: "ok",
    mode,
    summary: `${MODE_LABEL[mode]} · 약 ${formatMinutes(totalMin)}`,
    steps,
    totalMin,
    totalKm,
    notes,
    arrival: arrivalAt(target, new Date(Date.now() + totalMin * 60000)),
    precise
  };
}

/** Builds a route to a tapped coordinate without changing city or airport estimates. */
export function estimateCoordRoute(origin: RouteOrigin | null | undefined, target: CoordTarget, data: RouteData | null): CoordRouteResult {
  if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng)) {
    return { route: { status: "unknown", summary: "내 위치 미확인" }, note: "" };
  }
  if (!data?.airports.length) return { route: { status: "unknown", summary: "경로 준비 중" }, note: "" };

  const destLabel = target.placeLabel || "선택한 위치";
  const node: RouteNode = {
    id: COORD_ID,
    lat: target.lat,
    lng: target.lng,
    isoA2: target.isoKnown ? target.isoA2 : "",
    nameKo: destLabel,
    nameEn: destLabel,
    tz: target.tz
  };
  const direct = estimateRoute(origin, node, data);
  if (direct.status !== "ok") return { route: direct, note: "" };
  if (direct.mode === "road") return { route: direct, note: "" };

  const picked = nearestAirport(data.airports, target, target.isoA2, target.isoKnown);
  if (!picked) return { route: direct, note: "도착 공항을 찾지 못해 기존 경로를 표시합니다." };

  const via = estimateRoute(origin, picked.airport, data);
  const notes: string[] = [];
  if (!target.isoKnown || picked.fallback) notes.push("해당 국가 공항 데이터가 없어 가장 가까운 공항을 사용");
  if (picked.km >= LONG_EGRESS_KM) notes.push("인근 공항 거리 김(직선 기반 육로 추정)");
  const note = notes.join(" · ");

  if (via.status === "nearby" || (via.status === "ok" && via.mode === "road" && distanceKm(origin, target) <= 350)) {
    const steps = [roadLeg(origin, target, "내 위치", destLabel)];
    return { route: finishRoute("road", steps, notes, target, direct.precise), note };
  }
  if (via.status !== "ok") return { route: direct, note };

  const steps = via.steps.slice();
  if (picked.km >= 1) steps.push(roadLeg(picked.airport, target, airportLabel(picked.airport), destLabel));
  return { route: finishRoute(via.mode, steps, [...via.notes, ...notes], target, via.precise), note };
}
