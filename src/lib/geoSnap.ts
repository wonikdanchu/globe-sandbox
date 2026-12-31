import centroids from "@/data/country-centroids.json";
import { distanceKm, type LatLng, type PlaceNode } from "./placeInfo";

export type CountryCentroid = {
  isoA2: string;
  nameKo: string;
  nameEn: string;
  lat: number;
  lng: number;
  gridDeg: number;
};

export type SnappedLocation = {
  countryCode: string;
  nameKo: string;
  nameEn: string;
  lat: number;
  lng: number;
  gridDeg: number;
};

const byCode = new Map(
  (centroids as CountryCentroid[]).map((item) => [item.isoA2.toUpperCase(), item])
);

export function findCountry(countryCode: string): CountryCentroid | null {
  return byCode.get(String(countryCode || "").trim().toUpperCase()) || null;
}

function snap(value: number, gridDeg: number): number {
  return Math.round(value / gridDeg) * gridDeg;
}

function snapPoint(lat: number, lng: number, grid: number): { lat: number; lng: number } {
  const snappedLat = Math.max(-90, Math.min(90, snap(lat, grid)));
  let snappedLng = snap(lng, grid);
  if (snappedLng > 180) snappedLng -= 360;
  if (snappedLng < -180) snappedLng += 360;
  return { lat: Number(snappedLat.toFixed(4)), lng: Number(snappedLng.toFixed(4)) };
}

let byPoint: Map<string, CountryCentroid> | null = null;

/** Finds the country whose snapped grid cells include this point. */
export function findCountryAtPoint(lat: number, lng: number): CountryCentroid | null {
  if (!byPoint) {
    byPoint = new Map();
    for (const country of byCode.values()) {
      const grid = country.gridDeg > 0 ? country.gridDeg : 1;
      const reach = grid * 0.4;
      for (const dLat of [-reach, reach]) {
        for (const dLng of [-reach, reach]) {
          const point = snapPoint(country.lat + dLat, country.lng + dLng, grid);
          byPoint.set(`${point.lat},${point.lng}`, country);
        }
      }
    }
  }
  return byPoint.get(`${Number(lat.toFixed(4))},${Number(lng.toFixed(4))}`) || null;
}

/** Country center on the fixed grid; the same for every visitor. */
export function snapCountryLocation(country: CountryCentroid): SnappedLocation {
  const grid = country.gridDeg > 0 ? country.gridDeg : 1;
  return {
    countryCode: country.isoA2,
    nameKo: country.nameKo,
    nameEn: country.nameEn,
    ...snapPoint(country.lat, country.lng, grid),
    gridDeg: grid
  };
}

export type CityNode = PlaceNode & { isoA2?: string; weight?: number };
export type CitySnapSource = "coords" | "city" | "timezone";
export type CitySnap = { node: CityNode; source: CitySnapSource; distanceKm: number | null };
export type CitySnapInput = {
  countryCode: string | null | undefined;
  lat?: unknown;
  lng?: unknown;
  city?: string | null;
  tz?: string | null;
};

/** Accepts numbers or numeric strings; blank and out-of-range values are rejected. */
export function parseLatLng(lat: unknown, lng: unknown): LatLng | null {
  const read = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
  const a = read(lat), b = read(lng);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null;
}

function cityKey(code: string, name: string | null | undefined): string {
  let text = name || "";
  try {
    text = decodeURIComponent(text);
  } catch {
    // Keep the raw value.
  }
  text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase();
  text = text.replace(/\s*\(.*\)\s*$/, "").trim().replace(/^city of /, "").replace(/[\s-]+city$/, "");
  if (code === "KR") text = text.replace(/[\s-]+(si|gun|gu|eup|shi)$/, "");
  return text.replace(/[^a-z0-9\uac00-\ud7a3]/g, "");
}

const zoneCache = new Map<string, string>();
/** Browsers often report older aliases such as Asia/Calcutta. */
function zoneKey(tz: string): string {
  let key = zoneCache.get(tz);
  if (key === undefined) {
    try {
      key = new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone;
    } catch {
      key = tz;
    }
    zoneCache.set(tz, key);
  }
  return key;
}

const nodeIndex = new WeakMap<readonly CityNode[], Map<string, CityNode[]>>();
function nodesIn(nodes: readonly CityNode[], code: string): CityNode[] {
  let index = nodeIndex.get(nodes);
  if (!index) {
    index = new Map();
    for (const n of nodes) {
      if (!n || !n.isoA2 || n.airportType || !parseLatLng(n.lat, n.lng)) continue;
      const list = index.get(n.isoA2);
      if (list) list.push(n);
      else index.set(n.isoA2, [n]);
    }
    nodeIndex.set(nodes, index);
  }
  return index.get(code) ?? [];
}

/** Highest weight wins; ties keep the data file's order, which lists major cities first. */
function strongest(list: CityNode[]): CityNode | null {
  let best: CityNode | null = null;
  for (const n of list) if (!best || (n.weight ?? 0) > (best.weight ?? 0)) best = n;
  return best;
}

/**
 * Picks one city node inside the given country: nearest to the coordinates,
 * then by city name, then the main city of the time zone. Null means use the country center.
 */
export function resolveClosestCityNode(nodes: readonly CityNode[], input: CitySnapInput): CitySnap | null {
  const code = String(input.countryCode || "").trim().toUpperCase();
  const list = code ? nodesIn(nodes, code) : [];
  if (!list.length) return null;

  const at = parseLatLng(input.lat, input.lng);
  if (at) {
    let best = list[0], bestKm = Infinity;
    for (const n of list) {
      const km = distanceKm(at, n);
      if (km < bestKm) { best = n; bestKm = km; }
    }
    return { node: best, source: "coords", distanceKm: bestKm };
  }

  const key = cityKey(code, input.city);
  if (key) {
    const node = strongest(list.filter((n) => cityKey(code, n.nameEn) === key || cityKey(code, n.nameKo) === key));
    if (node) return { node, source: "city", distanceKm: null };
  }

  if (input.tz) {
    const zone = zoneKey(input.tz);
    const node = strongest(list.filter((n) => n.tz && (n.tz === input.tz || zoneKey(n.tz) === zone)));
    if (node) return { node, source: "timezone", distanceKm: null };
  }
  return null;
}

/** The node's own name, so the label always matches where the dot is drawn. */
export function cityNodeName(node: CityNode): string {
  return node.nameKo || node.nameEn || "";
}

/** One shared result for the viewer and for other members. */
export function resolveSnappedLocation(
  country: CountryCentroid,
  nodes: readonly CityNode[],
  input: Omit<CitySnapInput, "countryCode">
): SnappedLocation & { city: string } {
  const base = snapCountryLocation(country);
  const snap = resolveClosestCityNode(nodes, { ...input, countryCode: country.isoA2 });
  if (!snap) return { ...base, city: input.city || "" };
  return { ...base, lat: snap.node.lat, lng: snap.node.lng, city: cityNodeName(snap.node) };
}

/**
 * Re-applies the same rule to a stored position. Stored coordinates count only when
 * they already sit on a city node; older rows hold a country center, so those go by name.
 */
export function resolveStoredLocation(
  country: CountryCentroid,
  nodes: readonly CityNode[],
  stored: { lat: number; lng: number; city?: string | null }
): SnappedLocation & { city: string } {
  const onNode = nodesIn(nodes, country.isoA2).some((n) => Math.abs(n.lat - stored.lat) < 1e-6 && Math.abs(n.lng - stored.lng) < 1e-6);
  return resolveSnappedLocation(country, nodes, onNode ? stored : { city: stored.city });
}

// City nodes the globe has already loaded, shared so nothing is fetched twice.
let sharedNodes: () => readonly CityNode[] = () => [];
export function setSharedCityNodes(read: (() => readonly CityNode[]) | null) {
  sharedNodes = read ?? (() => []);
}
export function getSharedCityNodes(): readonly CityNode[] {
  return sharedNodes();
}
