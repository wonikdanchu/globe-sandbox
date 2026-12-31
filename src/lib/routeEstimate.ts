// Local door-to-door route estimate built only from bundled coordinates and borders.
// No network, DOM, or rendering here; callers pass the data in.
import { distanceKm, flightAirHours, isAirport, sunInfo, type LatLng, type PlaceNode } from "./placeInfo";

// ---- Tuning ----------------------------------------------------------------
export const ROAD_DETOUR_FACTOR = 1.3;
export const ROAD_SPEED_SHORT_KMH = 45;
export const ROAD_SPEED_LONG_KMH = 80;
const ROAD_SPEED_RAMP_KM = [20, 200]; // Road distance over which speed rises from short to long.
export const ROAD_MAX_DIRECT_KM = 350; // Straight-line limit for a road-only trip.
export const CROSS_BORDER_ROAD_BUFFER_MIN = 30;
export const CHECKIN_DOMESTIC_MIN = 60;
export const CHECKIN_INTL_MIN = 90;
export const TRANSFER_BUFFER_MIN = 90;
export const FLIGHT_OVERHEAD_MIN = 25;
export const MAX_NONSTOP_KM = 11500;
export const REGIONAL_NONSTOP_MAX_KM = 1800;
export const MAX_HUB_DETOUR_LONG = 1.22;
export const MAX_HUB_DETOUR_FEEDER = 1.35;
export const COASTAL_SNAP_KM = 35;
export const ENABLE_FIXED_LINKS = true;

// Small islets this close to a larger landmass of the same country are treated as bridged
// (Incheon, Kastrup, Chek Lap Kok, Long Island). Jeju is far beyond this gap.
const BRIDGED_ISLET_MAX_AREA = 0.5; // Square degrees.
const BRIDGED_ISLET_GAP_KM = 6;

// Primary intercontinental hubs. The data tags 1,000+ airports "large" and has no traffic figures.
const MAJOR_HUBS = new Set(
  ("ICN HND NRT KIX PEK PKX PVG CAN SZX CTU CKG KMG XIY HKG TPE MFM SIN BKK KUL CGK MNL SGN HAN " +
    "DEL BOM BLR MAA CCU CMB DAC KTM KHI ISL LHE ALA TAS UBN " +
    "DXB AUH DOH RUH JED KWI BAH MCT TLV AMM BEY IKA IST SVO DME LED " +
    "LHR LGW MAN DUB CDG ORY FRA MUC BER AMS BRU ZRH GVA VIE FCO MXP MAD BCN LIS CPH ARN OSL HEL KEF WAW PRG BUD ATH OTP " +
    "CAI ADD NBO JNB CPT CMN ALG TUN LOS ACC DSS " +
    "JFK EWR BOS IAD ATL MIA MCO CLT ORD DTW MSP DFW IAH DEN PHX LAS LAX SFO SEA SLC HNL ANC YYZ YVR YUL YYC " +
    "MEX CUN PTY SJO HAV PUJ BOG LIM UIO CCS GRU GIG EZE SCL MVD " +
    "SYD MEL BNE PER AKL NAN").split(" ")
);

const NEARBY_KM = 5;
const MIN_ROAD_MIN = 5;
const LONG_HAUL_KM = 4000;
// Airport choice penalties, in km-equivalent.
const OTHER_COUNTRY_PENALTY = 250;
const MEDIUM_PENALTY_INTL = 80;
const MEDIUM_PENALTY_LONG = 600;
const NON_HUB_PENALTY_LONG = 450;
const NON_HUB_PENALTY_MID = 60;
const MEDIUM_PENALTY_SHORT = 15;
const AIRPORT_SEARCH_KM = 700;
// On international or longer trips, a nearby large airport may replace a medium one.
export const LARGE_AIRPORT_PREFER_MIN_KM = 1000;
export const LARGE_AIRPORT_MAX_RADIUS_KM = 80;
export const LARGE_AIRPORT_BONUS_KM = 20;
// Surrounding cities rank airports; countries without a listed hub fall back to their strongest one.
const HUB_CITY_RADIUS_KM = 80;
const HUB_CITY_WEIGHT = [0, 1, 4, 25];
const AIR_COMPARE_MIN_KM = 150; // Matches the floor in formatFlightTime.
const HUB_MIN_LEG_KM = 150; // Absolute floor for any connecting leg.
// On long hauls, skip a feeder this short when the hub is reachable by road on the same landmass.
export const MIN_FEEDER_FLIGHT_KM = 350;
const HUB_HOME_BONUS = 0.04; // Share of the direct distance credited to a hub in the origin country.
const HUB_DEST_BONUS = 0.04;
const HUB_MINOR_PENALTY = 0.2;
const LOCAL_MEDIUM_PENALTY = 100;
const LOCAL_ALTERNATIVE_KM = 120; // Beyond this drive, also consider connecting to a nearer airport.
const LABEL_CITY_KM = 40;
const ORIGIN_CITY_KM = 50;
const GEOJSON_TOUCH_DEG = 0.05;

// ---- Exceptions ------------------------------------------------------------
type BorderPair = { pair: [string, string]; note: string };
type FixedLink = BorderPair & { a: LatLng; b: LatLng };

export const BLOCKED_BORDER_PAIRS: BorderPair[] = [
  { pair: ["KR", "KP"], note: "DMZ 육로 차단" },
  { pair: ["PA", "CO"], note: "다리엔 갭 육로 차단" }
];

// Country pairs where neither side may serve as a transfer hub for a trip touching the other.
export const BLOCKED_AIR_TRANSIT_PAIRS: [string, string][] = [["KR", "KP"]];

// Country pairs exempt from the road border buffer only.
export const NO_BORDER_BUFFER_PAIRS: [string, string][] = [["SJ", "NO"]];

export const ALLOWED_FIXED_LINKS: FixedLink[] = [
  { pair: ["GB", "FR"], note: "유로터널 경유", a: { lat: 51.1, lng: 1.15 }, b: { lat: 50.92, lng: 1.81 } },
  { pair: ["DK", "SE"], note: "외레순 대교 경유", a: { lat: 55.65, lng: 12.5 }, b: { lat: 55.58, lng: 13.05 } },
  { pair: ["DK", "DK"], note: "스토레벨트·릴레벨트 대교 경유", a: { lat: 55.4, lng: 11.4 }, b: { lat: 55.4, lng: 10.4 } },
  { pair: ["DK", "DK"], note: "릴레벨트 대교 경유", a: { lat: 55.45, lng: 9.9 }, b: { lat: 55.55, lng: 9.6 } },
  { pair: ["SG", "MY"], note: "조호르-싱가포르 코즈웨이 경유", a: { lat: 1.4, lng: 103.8 }, b: { lat: 1.55, lng: 103.75 } },
  { pair: ["BH", "SA"], note: "킹 파흐드 코즈웨이 경유", a: { lat: 26.1, lng: 50.55 }, b: { lat: 26.2, lng: 50.1 } },
  { pair: ["HK", "MO"], note: "강주아오 대교 경유", a: { lat: 22.4, lng: 114.1 }, b: { lat: 22.19, lng: 113.54 } }
];

// countries-50m.json only carries ISO numeric ids; other countries are inferred from the nodes inside them.
const ISO_BY_NUMERIC: Record<string, string> = {
  "410": "KR", "408": "KP", "591": "PA", "170": "CO", "826": "GB", "250": "FR", "208": "DK",
  "752": "SE", "702": "SG", "458": "MY", "048": "BH", "682": "SA", "344": "HK", "446": "MO"
};

// Used only before the border data has loaded.
const FALLBACK_ISLANDS = new Set(
  "JP TW PH ID LK MV IS IE MT CY CU JM HT DO BS BB TT NZ FJ MU SC CV KM BH SG GB PR".split(" ")
);

// ---- Types -----------------------------------------------------------------
export type RouteNode = PlaceNode & { isoA2?: string; icao?: string; city?: string; weight?: number };
export type RouteOrigin = LatLng & { countryCode?: string; city?: string; approximate?: boolean };
export type RouteStepType = "road" | "checkin" | "flight" | "transfer";
export type RouteStep = {
  type: RouteStepType;
  fromLabel: string;
  toLabel: string;
  durationMin: number;
  distanceKm?: number;
  note?: string;
  from?: LatLng;
  to?: LatLng;
};
export type RouteMode = "road" | "nonstop" | "onestop";
export type ArrivalSky = "낮" | "여명·노을" | "밤 · 야간 불빛";

export type RouteEstimate =
  | { status: "unknown" | "nearby"; summary: string }
  | {
      status: "ok";
      mode: RouteMode;
      summary: string;
      steps: RouteStep[];
      totalMin: number;
      totalKm: number;
      notes: string[];
      arrival: { solarTime: string; sky: ArrivalSky };
      precise: boolean;
    };

// ---- Geometry input --------------------------------------------------------
type Pos = number[];
type TopoGeometry = { type: string | null; id?: string | number; arcs?: unknown; geometries?: TopoGeometry[] };
type Topology = {
  type: "Topology";
  arcs: Pos[][];
  transform?: { scale: number[]; translate: number[] };
  objects: Record<string, TopoGeometry>;
};
type GeoGeometry = { type: string; coordinates: unknown };
type GeoFeature = { type: "Feature"; id?: string | number; properties?: Record<string, unknown> | null; geometry: GeoGeometry | null };
export type BorderData = Topology | { type: "FeatureCollection"; features: GeoFeature[] } | GeoGeometry;

export type RouteData = { cities: RouteNode[]; airports: RouteNode[]; borders?: BorderData | null };

// ---- Formatting ------------------------------------------------------------
export function formatMinutes(min: number): string {
  const total = Math.max(1, Math.round(min));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

// ---- Land graph ------------------------------------------------------------
class UnionFind {
  private parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]];
      i = this.parent[i];
    }
    return i;
  }
  union(a: number, b: number) {
    this.parent[this.find(a)] = this.find(b);
  }
}

type Piece = {
  rings: number[][]; // Flat [lng, lat, ...] with the outer ring first.
  minX: number; minY: number; maxX: number; maxY: number;
  area: number;
  iso: string;
  group: number; // Source country index.
};

export type LandGraph = {
  pieces: Piece[];
  land: number[]; // landmassId per piece.
  base: number[]; // Same, before fixed links are applied.
  open: number[]; // Same, ignoring blocked borders.
  blocks: { a: number; b: number; note: string }[];
  links: { a: number; b: number; note: string }[];
  grid: Map<number, number[]>;
};

const samePair = (p: [string, string], a: string, b: string) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);
const blocked = (a: string, b: string) => (a && b ? BLOCKED_BORDER_PAIRS.find((x) => samePair(x.pair, a, b)) : undefined);

function makePiece(rings: Pos[][], iso: string, group: number): Piece | null {
  const outer = rings[0];
  if (!outer || outer.length < 3) return null;
  // Unwrap rings that cross the antimeridian.
  let crosses = false;
  for (let i = 1; i < outer.length; i++) if (Math.abs(outer[i][0] - outer[i - 1][0]) > 180) crosses = true;
  const polar = outer.some((p) => Math.abs(p[1]) > 85);
  const flat = rings.map((ring) => {
    const out: number[] = [];
    for (const p of ring) out.push(crosses && !polar && p[0] < 0 ? p[0] + 360 : p[0], p[1]);
    return out;
  });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, area = 0;
  const r = flat[0];
  for (let i = 0; i < r.length; i += 2) {
    const x = r[i], y = r[i + 1], j = (i + 2) % r.length;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    area += x * r[j + 1] - r[j] * y;
  }
  return { rings: flat, minX, minY, maxX, maxY, area: Math.abs(area / 2), iso, group };
}

function inRing(r: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i + 1], yj = r[j + 1];
    if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) inside = !inside;
  }
  return inside;
}

function inPiece(p: Piece, x: number, y: number): boolean {
  if (x < p.minX && p.maxX > 180) x += 360;
  if (x < p.minX || x > p.maxX || y < p.minY || y > p.maxY) return false;
  if (!inRing(p.rings[0], x, y)) return false;
  for (let i = 1; i < p.rings.length; i++) if (inRing(p.rings[i], x, y)) return false;
  return true;
}

const CELL = 5;
const cellKey = (cx: number, cy: number) => cx * 100 + cy;

function buildGrid(pieces: Piece[]): Map<number, number[]> {
  const grid = new Map<number, number[]>();
  pieces.forEach((p, i) => {
    for (let cx = Math.floor(p.minX / CELL); cx <= Math.floor(p.maxX / CELL); cx++) {
      for (let cy = Math.floor(p.minY / CELL); cy <= Math.floor(p.maxY / CELL); cy++) {
        const k = cellKey(cx, cy);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
    }
  });
  return grid;
}

function pieceAt(pieces: Piece[], grid: Map<number, number[]>, pt: LatLng): number {
  const cy = Math.floor(pt.lat / CELL);
  for (const x of [pt.lng, pt.lng + 360]) {
    const list = grid.get(cellKey(Math.floor(x / CELL), cy));
    if (!list) continue;
    for (const i of list) if (inPiece(pieces[i], pt.lng, pt.lat)) return i;
  }
  return -1;
}

function edgeKm(p: Piece, pt: LatLng, kx: number, limit = Infinity): number {
  const r = p.rings[0];
  const x0 = pt.lng < 0 && p.maxX > 180 ? pt.lng + 360 : pt.lng;
  let best = limit + 1e-6;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const dy0 = (r[j + 1] - pt.lat) * 111.2, dy1 = (r[i + 1] - pt.lat) * 111.2;
    if ((dy0 > best && dy1 > best) || (dy0 < -best && dy1 < -best)) continue;
    const ax = (r[j] - x0) * kx, ay = (r[j + 1] - pt.lat) * 111.2;
    const dx = (r[i] - x0) * kx - ax, dy = (r[i + 1] - pt.lat) * 111.2 - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) best = d;
  }
  return best;
}

function nearestPiece(pieces: Piece[], pt: LatLng, maxKm: number, iso = ""): number {
  const kx = 111.2 * Math.max(0.1, Math.cos((pt.lat * Math.PI) / 180));
  const padX = maxKm / kx, padY = maxKm / 111.2;
  let best = -1, bestD = maxKm;
  pieces.forEach((p, i) => {
    if (iso && p.iso !== iso) return;
    const x = pt.lng < 0 && p.maxX > 180 ? pt.lng + 360 : pt.lng;
    if (x < p.minX - padX || x > p.maxX + padX || pt.lat < p.minY - padY || pt.lat > p.maxY + padY) return;
    const d = edgeKm(p, pt, kx, bestD);
    if (d <= bestD) { bestD = d; best = i; }
  });
  return best;
}

function locate(g: LandGraph, pt: LatLng, iso = ""): number {
  const hit = pieceAt(g.pieces, g.grid, pt);
  if (hit >= 0) return hit;
  // Prefer the node's own country when snapping a coastal point.
  const own = iso ? nearestPiece(g.pieces, pt, COASTAL_SNAP_KM, iso) : -1;
  return own >= 0 ? own : nearestPiece(g.pieces, pt, COASTAL_SNAP_KM);
}

function readBorders(data: BorderData): { pieces: Piece[]; edges: [number, number][] } {
  const pieces: Piece[] = [];
  const edges: [number, number][] = [];
  if (data.type === "Topology") {
    const topo = data as Topology;
    const t = topo.transform;
    const arcs = topo.arcs.map((arc) => {
      if (!t) return arc;
      let x = 0, y = 0;
      return arc.map((p) => {
        x += p[0]; y += p[1];
        return [x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1]];
      });
    });
    const ring = (ids: number[]) => {
      const out: Pos[] = [];
      for (const id of ids) {
        const arc = id < 0 ? arcs[~id].slice().reverse() : arcs[id];
        for (let i = out.length ? 1 : 0; i < arc.length; i++) out.push(arc[i]);
      }
      return out;
    };
    const owner = new Map<number, number>();
    const root = topo.objects.countries ?? Object.values(topo.objects)[0];
    (root?.geometries ?? (root ? [root] : [])).forEach((geom, group) => {
      const polys = geom.type === "Polygon" ? [geom.arcs as number[][]] : geom.type === "MultiPolygon" ? (geom.arcs as number[][][]) : [];
      const iso = ISO_BY_NUMERIC[String(geom.id ?? "")] ?? "";
      for (const poly of polys) {
        const piece = makePiece(poly.map(ring), iso, group);
        if (!piece) continue;
        const index = pieces.push(piece) - 1;
        for (const ids of poly) for (const id of ids) {
          const key = id < 0 ? ~id : id;
          const other = owner.get(key);
          if (other === undefined) owner.set(key, index);
          else if (other !== index) edges.push([other, index]);
        }
      }
    });
    return { pieces, edges };
  }

  const features: GeoFeature[] =
    data.type === "FeatureCollection"
      ? (data as { features: GeoFeature[] }).features
      : [{ type: "Feature", geometry: data as GeoGeometry }];
  features.forEach((f, group) => {
    const g = f.geometry;
    if (!g) return;
    const props = f.properties ?? {};
    const raw = String(props.iso_a2 ?? props.ISO_A2 ?? props.ISO_A2_EH ?? props.isoA2 ?? "");
    const iso = /^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : ISO_BY_NUMERIC[String(f.id ?? "")] ?? "";
    const polys = g.type === "Polygon" ? [g.coordinates as Pos[][]] : g.type === "MultiPolygon" ? (g.coordinates as Pos[][][]) : [];
    for (const poly of polys) {
      const piece = makePiece(poly, iso, group);
      if (piece) pieces.push(piece);
    }
  });
  // GeoJSON has no shared arcs, so join pieces whose outlines touch.
  const e = GEOJSON_TOUCH_DEG;
  const cells = new Map<string, number[]>();
  const seen = new Set<string>();
  pieces.forEach((p, i) => {
    const r = p.rings[0];
    for (let k = 0; k < r.length; k += 2) {
      const cx = Math.floor(r[k] / e), cy = Math.floor(r[k + 1] / e);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const o of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const key = `${o}-${i}`;
          if (o === i || seen.has(key)) continue;
          const q = pieces[o];
          if (r[k] < q.minX - e || r[k] > q.maxX + e || r[k + 1] < q.minY - e || r[k + 1] > q.maxY + e) continue;
          seen.add(key);
          edges.push([o, i]);
        }
      }
      const key = `${cx},${cy}`;
      const list = cells.get(key);
      if (!list) cells.set(key, [i]);
      else if (list[list.length - 1] !== i) list.push(i);
    }
  });
  return { pieces, edges };
}

export function buildLandGraph(data: BorderData, nodes: RouteNode[] = [], fixedLinks = ENABLE_FIXED_LINKS): LandGraph {
  const { pieces, edges } = readBorders(data);
  const grid = buildGrid(pieces);

  // Infer each country's code from the nodes that fall inside it.
  const votes = new Map<number, Map<string, number>>();
  for (const n of nodes) {
    if (!n.isoA2) continue;
    const i = pieceAt(pieces, grid, n);
    if (i < 0 || pieces[i].iso) continue;
    const v = votes.get(pieces[i].group) ?? new Map<string, number>();
    v.set(n.isoA2, (v.get(n.isoA2) ?? 0) + 1);
    votes.set(pieces[i].group, v);
  }
  for (const p of pieces) {
    const v = votes.get(p.group);
    if (!p.iso && v) p.iso = Array.from(v).sort((a, b) => b[1] - a[1])[0][0];
  }

  const uf = new UnionFind(pieces.length);
  const open = new UnionFind(pieces.length);
  const blocks: LandGraph["blocks"] = [];
  const links: LandGraph["links"] = [];
  for (const [a, b] of edges) {
    open.union(a, b);
    const block = blocked(pieces[a].iso, pieces[b].iso);
    if (block) blocks.push({ a, b, note: block.note });
    else uf.union(a, b);
  }
  // Join tiny bridged islets to the mainland beside them.
  const groupIso = (p: Piece) => p.iso || `#${p.group}`;
  pieces.forEach((p, i) => {
    if (!fixedLinks || p.area > BRIDGED_ISLET_MAX_AREA) return;
    const r = p.rings[0];
    const kx = 111.2 * Math.max(0.1, Math.cos((((p.minY + p.maxY) / 2) * Math.PI) / 180));
    const padX = BRIDGED_ISLET_GAP_KM / kx, padY = BRIDGED_ISLET_GAP_KM / 111.2;
    let host = -1;
    pieces.forEach((q, j) => {
      if (j === i || q.area <= p.area || groupIso(q) !== groupIso(p)) return;
      if (host >= 0 && pieces[host].area >= q.area) return;
      if (q.minX > p.maxX + padX || q.maxX < p.minX - padX || q.minY > p.maxY + padY || q.maxY < p.minY - padY) return;
      // Only the host's edges near this islet matter.
      const near: number[] = [];
      const o = q.rings[0];
      for (let k = 2; k < o.length; k += 2) {
        const x1 = o[k - 2], y1 = o[k - 1], x2 = o[k], y2 = o[k + 1];
        if (Math.max(x1, x2) < p.minX - padX || Math.min(x1, x2) > p.maxX + padX) continue;
        if (Math.max(y1, y2) < p.minY - padY || Math.min(y1, y2) > p.maxY + padY) continue;
        near.push(x1, y1, x2, y2);
      }
      const stride = Math.max(1, Math.floor(r.length / 2 / 24)) * 2;
      for (let k = 0; k < r.length; k += stride) {
        for (let e = 0; e < near.length; e += 4) {
          const ax = (near[e] - r[k]) * kx, ay = (near[e + 1] - r[k + 1]) * 111.2;
          const dx = (near[e + 2] - r[k]) * kx - ax, dy = (near[e + 3] - r[k + 1]) * 111.2 - ay;
          const len = dx * dx + dy * dy;
          const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
          if (Math.hypot(ax + t * dx, ay + t * dy) <= BRIDGED_ISLET_GAP_KM) { host = j; return; }
        }
      }
    });
    if (host >= 0) { uf.union(i, host); open.union(i, host); }
  });

  const graph: LandGraph = { pieces, land: [], base: pieces.map((_, i) => uf.find(i)), open: [], blocks, links, grid };
  if (fixedLinks) {
    for (const link of ALLOWED_FIXED_LINKS) {
      const a = locate(graph, link.a, link.pair[0]);
      const b = locate(graph, link.b, link.pair[1]);
      if (a < 0 || b < 0 || a === b) continue;
      uf.union(a, b);
      open.union(a, b);
      links.push({ a, b, note: link.note });
    }
  }
  graph.land = pieces.map((_, i) => uf.find(i));
  graph.open = pieces.map((_, i) => open.find(i));
  return graph;
}

// ---- Prepared world --------------------------------------------------------
type Airport = { node: RouteNode; iso: string; land: string; large: boolean; hub: boolean; major: boolean; score: number; label: string };

export type RouteWorld = {
  graph: LandGraph | null;
  airports: Airport[];
  byId: Map<string, Airport>;
  byLand: Map<string, Airport[]>;
  hubs: Airport[];
  cities: RouteNode[];
};

const valid = (p: LatLng | null | undefined): p is LatLng =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const airportCity = (n: RouteNode) => (n.city || n.nameKo || n.nameEn || "공항").split(/\s*[(,]/)[0];

function airportLabel(n: RouteNode, name: string): string {
  const code = n.iata || n.icao || "";
  return code ? `${code} ${name}` : name;
}

function isLarge(n: RouteNode): boolean {
  if (n.airportType) return n.airportType === "large";
  if (typeof n.weight === "number") return n.weight >= 3;
  return /international|국제/i.test(`${n.nameEn ?? ""} ${n.nameKo ?? ""}`);
}

const fallbackLand = (iso: string) => (iso ? `iso:${iso}` : "");

function prepare(data: RouteData): RouteWorld {
  const cities = data.cities.filter(valid);
  const nodes = data.airports.filter(valid);
  let graph: LandGraph | null = null;
  if (data.borders) {
    try {
      graph = buildLandGraph(data.borders, cities.concat(nodes));
      if (!graph.pieces.length) graph = null;
    } catch {
      graph = null;
    }
  }

  const cityGrid = new Map<number, RouteNode[]>();
  for (const c of cities) {
    const k = cellKey(Math.floor(c.lng), Math.floor(c.lat));
    const list = cityGrid.get(k);
    if (list) list.push(c);
    else cityGrid.set(k, [c]);
  }
  const cityScore = (n: RouteNode) => {
    let score = 0;
    const span = Math.min(4, Math.ceil(HUB_CITY_RADIUS_KM / (111 * Math.max(0.2, Math.cos((n.lat * Math.PI) / 180)))));
    for (let dx = -span; dx <= span; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const c of cityGrid.get(cellKey(Math.floor(n.lng) + dx, Math.floor(n.lat) + dy)) ?? []) {
        const d = distanceKm(n, c);
        if (d <= HUB_CITY_RADIUS_KM) score += (HUB_CITY_WEIGHT[c.weight ?? 1] ?? 1) * (1 - (d / HUB_CITY_RADIUS_KM) * 0.5);
      }
    }
    return score;
  };

  // Airport names are English only, so borrow the Korean name of the matching city.
  const koByName = new Map<string, string>();
  for (const c of cities) if (c.nameEn && c.nameKo) koByName.set(`${c.isoA2}|${fold(c.nameEn)}`, c.nameKo);
  const labelFor = (n: RouteNode) => {
    const name = airportCity(n);
    let ko = koByName.get(`${n.isoA2}|${fold(name.replace(/ City$/, ""))}`) ?? koByName.get(`${n.isoA2}|${fold(name)}`);
    if (!ko && isLarge(n)) {
      let top = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const c of cityGrid.get(cellKey(Math.floor(n.lng) + dx, Math.floor(n.lat) + dy)) ?? []) {
          const rank = (c.weight ?? 1) * 100 - distanceKm(n, c);
          if (c.isoA2 === n.isoA2 && c.nameKo && rank > top && distanceKm(n, c) <= LABEL_CITY_KM) { top = rank; ko = c.nameKo; }
        }
      }
    }
    return airportLabel(n, ko || name);
  };

  const airports: Airport[] = nodes.map((node) => {
    const i = graph ? locate(graph, node, node.isoA2) : -1;
    const iso = node.isoA2 || (graph && i >= 0 ? graph.pieces[i].iso : "");
    const land = graph ? (i >= 0 ? `L${graph.land[i]}` : `none:${node.id}`) : fallbackLand(iso);
    const major = MAJOR_HUBS.has(node.iata ?? "");
    const large = major || isLarge(node);
    return { node, iso, land, large, hub: major, major, score: large ? cityScore(node) : 0, label: labelFor(node) };
  });

  // Countries without a listed hub use their strongest large airport.
  const byIso = new Map<string, Airport[]>();
  for (const a of airports) {
    if (!a.large) continue;
    const list = byIso.get(a.iso) ?? [];
    list.push(a);
    byIso.set(a.iso, list);
  }
  byIso.forEach((list) => {
    if (list.some((a) => a.major)) return;
    list.sort((a, b) => b.score - a.score);
    list[0].hub = true;
  });

  const byLand = new Map<string, Airport[]>();
  for (const a of airports) {
    const list = byLand.get(a.land);
    if (list) list.push(a);
    else byLand.set(a.land, [a]);
  }
  return {
    graph, airports, cities, byLand,
    byId: new Map(airports.map((a) => [a.node.id, a])),
    hubs: airports.filter((a) => a.hub)
  };
}

const worlds = new WeakMap<object, RouteWorld>();

/** Builds the land graph and airport index once per data object. */
export function prepareRouteWorld(data: RouteData): RouteWorld {
  let world = worlds.get(data);
  if (!world) {
    world = prepare(data);
    worlds.set(data, world);
  }
  return world;
}

// ---- Routing ---------------------------------------------------------------
type End = { pt: LatLng; iso: string; land: string; piece: number; label: string };

function resolveEnd(w: RouteWorld, pt: LatLng, iso: string, label: string): End {
  const g = w.graph;
  if (!g) return { pt, iso, land: fallbackLand(iso), piece: -1, label };
  const piece = locate(g, pt, iso);
  return {
    pt, piece, label,
    iso: iso || (piece >= 0 ? g.pieces[piece].iso : ""),
    land: piece >= 0 ? `L${g.land[piece]}` : `none:${label}`
  };
}

function roadTime(km: number, crossBorder: boolean) {
  const roadKm = km * ROAD_DETOUR_FACTOR;
  const [lo, hi] = ROAD_SPEED_RAMP_KM;
  const x = Math.max(0, Math.min(1, (roadKm - lo) / (hi - lo)));
  const speed = ROAD_SPEED_SHORT_KMH + (ROAD_SPEED_LONG_KMH - ROAD_SPEED_SHORT_KMH) * x * x * (3 - 2 * x);
  const min = Math.max(MIN_ROAD_MIN, (roadKm / speed) * 60) + (crossBorder ? CROSS_BORDER_ROAD_BUFFER_MIN : 0);
  return { km: roadKm, min };
}

const flightMin = (a: LatLng, b: LatLng, km: number) => FLIGHT_OVERHEAD_MIN + flightAirHours(km, a, b) * 60;
const crossBorder = (a: string, b: string) => !!a && !!b && a !== b;
const needsCrossBorderRoadBuffer = (a: string, b: string) => crossBorder(a, b) && !NO_BORDER_BUFFER_PAIRS.some((p) => samePair(p, a, b));

type Pick = { airport: Airport; offLand: boolean };

function pickAirport(w: RouteWorld, end: End, tripKm: number, intl: boolean, prefer: "auto" | "local" | "hub" = "auto"): Pick | null {
  // Islands too small for the border data still count their own airport as local.
  const same = end.land.startsWith("none:")
    ? w.airports.filter((a) => a.land.startsWith("none:") && distanceKm(end.pt, a.node) <= COASTAL_SNAP_KM)
    : w.byLand.get(end.land) ?? [];
  const pool = same.length ? same : w.airports;
  let best: Airport | null = null, bestCost = Infinity;
  const preferLarge = same.length > 0 && (intl || tripKm >= LARGE_AIRPORT_PREFER_MIN_KM);
  let large: Airport | null = null, largeCost = Infinity;
  for (const a of pool) {
    const d = distanceKm(end.pt, a.node);
    let cost = d;
    if (crossBorder(end.iso, a.iso)) cost += OTHER_COUNTRY_PENALTY;
    if (prefer === "local") cost += a.large ? 0 : LOCAL_MEDIUM_PENALTY;
    else if (prefer === "hub" || tripKm > LONG_HAUL_KM) cost += a.hub ? 0 : a.large ? NON_HUB_PENALTY_LONG : MEDIUM_PENALTY_LONG;
    else if (intl || tripKm > REGIONAL_NONSTOP_MAX_KM) cost += a.hub ? 0 : a.large ? NON_HUB_PENALTY_MID : MEDIUM_PENALTY_INTL;
    else if (!a.large) cost += MEDIUM_PENALTY_SHORT;
    if (d > AIRPORT_SEARCH_KM) cost += d;
    // Break near-ties toward the busier airport.
    cost -= Math.min(a.score, 60) * 0.3 + (a.major ? 10 : 0);
    if (cost < bestCost) { bestCost = cost; best = a; }
    if (preferLarge && a.large && d <= LARGE_AIRPORT_MAX_RADIUS_KM && a.iso === end.iso && cost < largeCost) { largeCost = cost; large = a; }
  }
  if (best && !best.large && large && largeCost - LARGE_AIRPORT_BONUS_KM < bestCost) best = large;
  return best ? { airport: best, offLand: !same.length } : null;
}

const isBlockedAirTransitPair = (a: string, b: string) => !!a && !!b && BLOCKED_AIR_TRANSIT_PAIRS.some((p) => samePair(p, a, b));
const isHubAllowedForTrip = (hub: Airport, countries: string[]) => !countries.some((iso) => isBlockedAirTransitPair(iso, hub.iso));

function pickHub(w: RouteWorld, from: Airport, to: Airport, direct: number, countries: string[] = []): Airport | null {
  const tripCountries = [from.iso, to.iso, ...countries];
  // A fully domestic trip only connects through hubs in its own country.
  const domestic = !!from.iso && tripCountries.every((iso) => iso === from.iso);
  const long = direct > MAX_NONSTOP_KM;
  const limit = direct * (long ? MAX_HUB_DETOUR_LONG : MAX_HUB_DETOUR_FEEDER);
  let best: Airport | null = null, bestCost = Infinity;
  for (const h of w.hubs) {
    if (h === from || h === to) continue;
    if (domestic && h.iso !== from.iso) continue;
    const l1 = distanceKm(from.node, h.node);
    if (l1 < HUB_MIN_LEG_KM || l1 > MAX_NONSTOP_KM || l1 > limit) continue;
    const l2 = distanceKm(h.node, to.node);
    if (l2 < HUB_MIN_LEG_KM || l2 > MAX_NONSTOP_KM || l1 + l2 > limit) continue;
    const feeder = long ? MAX_NONSTOP_KM : REGIONAL_NONSTOP_MAX_KM;
    if ((!from.hub && l1 > feeder) || (!to.hub && l2 > feeder)) continue;
    if (!isHubAllowedForTrip(h, tripCountries)) continue;
    let cost = l1 + l2;
    if (h.iso && h.iso === from.iso) cost -= direct * HUB_HOME_BONUS;
    else if (h.iso && h.iso === to.iso) cost -= direct * HUB_DEST_BONUS;
    if (!h.major) cost += direct * HUB_MINOR_PENALTY;
    if (cost < bestCost) { bestCost = cost; best = h; }
  }
  return best;
}

function roadStep(from: string, to: string, km: number, border: boolean, note?: string): RouteStep {
  const r = roadTime(km, border);
  const notes = [note, border ? `국경 통과 ${CROSS_BORDER_ROAD_BUFFER_MIN}분 포함` : ""].filter(Boolean).join(" · ");
  return { type: "road", fromLabel: from, toLabel: to, durationMin: Math.round(r.min), distanceKm: r.km, ...(notes ? { note: notes } : {}) };
}

function flightStep(a: Airport, b: Airport): RouteStep {
  const km = distanceKm(a.node, b.node);
  return withEnds({ type: "flight", fromLabel: a.label, toLabel: b.label, durationMin: Math.round(flightMin(a.node, b.node, km)), distanceKm: km }, a.node, b.node);
}

function withEnds(step: RouteStep, from: LatLng, to: LatLng): RouteStep {
  step.from = { lat: from.lat, lng: from.lng };
  step.to = { lat: to.lat, lng: to.lng };
  return step;
}

type Plan = { mode: RouteMode; steps: RouteStep[]; notes: string[] };

function airPlan(w: RouteWorld, from: End, to: End, target: RouteNode, tripKm: number): Plan | null {
  const intl = crossBorder(from.iso, to.iso);
  const fixed = isAirport(target) ? w.byId.get(target.id) : undefined;
  const start = pickAirport(w, from, tripKm, intl);
  const finish = fixed ? { airport: fixed, offLand: false } : pickAirport(w, to, tripKm, intl);
  if (!start || !finish) return null;
  let best = buildAirPlan(w, from, to, start, finish, !!fixed);
  const long = tripKm > LONG_HAUL_KM;
  if (!long && best?.mode !== "onestop") return best;

  // Long haul: a nearer airport with a connection may beat a long drive to a hub.
  // Shorter trips: driving to a hub may beat connecting from a local airport.
  const other = (end: End, pick: Pick) => {
    if (long && distanceKm(end.pt, pick.airport.node) <= LOCAL_ALTERNATIVE_KM) return pick;
    if (!long && pick.airport.hub) return pick;
    const alt = pickAirport(w, end, tripKm, intl, long ? "local" : "hub") ?? pick;
    const hub = pick.airport, local = alt.airport;
    if (long && hub.hub && hub.land === local.land && distanceKm(hub.node, local.node) < MIN_FEEDER_FLIGHT_KM) return pick;
    return alt;
  };
  const s2 = other(from, start);
  const f2 = fixed ? finish : other(to, finish);
  for (const [s, f] of [[start, f2], [s2, finish], [s2, f2]] as [Pick, Pick][]) {
    if (s.airport === start.airport && f.airport === finish.airport) continue;
    const alt = buildAirPlan(w, from, to, s, f, !!fixed);
    // Only a real connection or a hub-to-hub nonstop counts.
    if (!alt || (alt.mode !== "onestop" && !(s.airport.hub && f.airport.hub))) continue;
    if (!best || sum(alt.steps, "durationMin") < sum(best.steps, "durationMin")) best = alt;
  }
  return best;
}

function buildAirPlan(w: RouteWorld, from: End, to: End, start: Pick, finish: Pick, fixed: boolean): Plan | null {
  if (start.airport === finish.airport) return null;
  const notes: string[] = [];
  const a = start.airport, b = finish.airport;
  const direct = distanceKm(a.node, b.node);
  const flightIntl = crossBorder(a.iso, b.iso);

  const steps: RouteStep[] = [];
  const access = distanceKm(from.pt, a.node);
  if (access >= 1) steps.push(withEnds(roadStep(from.label, a.label, access, needsCrossBorderRoadBuffer(from.iso, a.iso)), from.pt, a.node));
  steps.push({
    type: "checkin", fromLabel: a.label, toLabel: a.label,
    durationMin: flightIntl ? CHECKIN_INTL_MIN : CHECKIN_DOMESTIC_MIN,
    note: flightIntl ? "국제선 수속" : "국내선 수속"
  });

  // Two large airports within regional range are assumed to have a nonstop link.
  const regionalNonstop = a.large && b.large && direct <= REGIONAL_NONSTOP_MAX_KM;
  const needsHub = direct > MAX_NONSTOP_KM || (!regionalNonstop && (!a.hub || !b.hub) && (flightIntl || direct > REGIONAL_NONSTOP_MAX_KM));
  const hub = needsHub ? pickHub(w, a, b, direct, [from.iso, to.iso]) : null;
  if (hub) {
    steps.push(flightStep(a, hub));
    steps.push({ type: "transfer", fromLabel: hub.label, toLabel: hub.label, durationMin: TRANSFER_BUFFER_MIN });
    steps.push(flightStep(hub, b));
  } else {
    steps.push(flightStep(a, b));
  }
  if (!fixed) {
    const egress = distanceKm(b.node, to.pt);
    if (egress >= 1) steps.push(withEnds(roadStep(b.label, to.label, egress, needsCrossBorderRoadBuffer(b.iso, to.iso)), b.node, to.pt));
  }
  return { mode: hub ? "onestop" : "nonstop", steps, notes };
}

function landLink(w: RouteWorld, a: End, b: End): { connected: boolean; note?: string } {
  const g = w.graph;
  if (g) {
    if (a.piece < 0 || b.piece < 0) return { connected: false };
    if (a.land === b.land) {
      const from = g.base[a.piece], dest = g.base[b.piece];
      if (from === dest) return { connected: true };
      const touches = (l: { a: number; b: number }, side: number) => g.base[l.a] === side || g.base[l.b] === side;
      const link = g.links.find((l) => touches(l, from) && touches(l, dest)) ?? g.links.find((l) => touches(l, from)) ?? g.links.find((l) => touches(l, dest));
      return { connected: true, note: link?.note };
    }
    if (g.open[a.piece] === g.open[b.piece]) {
      const sides = [g.land[a.piece], g.land[b.piece]];
      const block = g.blocks.find((x) => g.open[x.a] === g.open[a.piece] && (sides.includes(g.land[x.a]) || sides.includes(g.land[x.b])));
      return { connected: false, note: block?.note };
    }
    return { connected: false };
  }
  if (!a.iso || !b.iso) return { connected: false };
  if (a.iso === b.iso) return { connected: true };
  const block = blocked(a.iso, b.iso);
  if (block) return { connected: false, note: block.note };
  const link = ENABLE_FIXED_LINKS ? ALLOWED_FIXED_LINKS.find((l) => samePair(l.pair, a.iso, b.iso)) : undefined;
  if (link) return { connected: true, note: link.note };
  // Without borders, a country sealed off by a blocked pair stays isolated.
  const sealed = BLOCKED_BORDER_PAIRS[0];
  if (sealed.pair[0] === a.iso || sealed.pair[0] === b.iso) return { connected: false, note: sealed.note };
  return { connected: !FALLBACK_ISLANDS.has(a.iso) && !FALLBACK_ISLANDS.has(b.iso) };
}

/** A country-level origin can sit at sea or on an empty islet; move it onto the country's main land. */
function settleOrigin(w: RouteWorld, end: End): End {
  if (!w.graph || !end.iso) return end;
  const onLand = w.byLand.get(end.land);
  if (onLand?.some((a) => a.iso === end.iso)) return end;
  const own = w.airports.filter((a) => a.iso === end.iso && a.land.startsWith("L"));
  if (!own.length) return end;
  own.sort((x, y) => Number(y.hub) - Number(x.hub) || y.score - x.score || distanceKm(end.pt, x.node) - distanceKm(end.pt, y.node));
  const main = own[0].land;
  let anchor: LatLng = own[0].node;
  let bestD = distanceKm(end.pt, anchor);
  for (const c of w.cities) {
    if (c.isoA2 !== end.iso) continue;
    const d = distanceKm(end.pt, c);
    if (d < bestD && resolveEnd(w, c, end.iso, "").land === main) { bestD = d; anchor = c; }
  }
  return resolveEnd(w, { lat: anchor.lat, lng: anchor.lng }, end.iso, end.label);
}

function arrivalAt(pt: LatLng, when: Date) {
  const utc = when.getUTCHours() * 60 + when.getUTCMinutes();
  const m = ((Math.round(utc + (pt.lng / 15) * 60) % 1440) + 1440) % 1440;
  const solarTime = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const { phase } = sunInfo(pt, 0, when);
  const sky: ArrivalSky = phase === "낮" ? "낮" : phase === "밤" ? "밤 · 야간 불빛" : "여명·노을";
  return { solarTime, sky };
}

const sum = (steps: RouteStep[], key: "durationMin" | "distanceKm") => steps.reduce((s, x) => s + (x[key] ?? 0), 0);
const MODE_LABEL: Record<RouteMode, string> = { road: "육로", nonstop: "항공 · 직항", onestop: "항공 · 1회 경유" };

export function estimateRoute(
  origin: RouteOrigin | null | undefined,
  target: RouteNode,
  data: RouteData | null | undefined,
  now: Date = new Date()
): RouteEstimate {
  if (!valid(origin) || !valid(target)) return { status: "unknown", summary: "위치 미확인" };
  const nearby: RouteEstimate = { status: "nearby", summary: "현재 위치 부근" };
  if (distanceKm(origin, target) < NEARBY_KM) return nearby;
  if (!data || !data.airports.length) return { status: "unknown", summary: "경로 준비 중" };

  const w = prepareRouteWorld(data);
  const approx = origin.approximate !== false;
  // IP origins sit near the country centroid; only name the city if the point is really there.
  const key = origin.city?.trim().toLowerCase();
  const named = key ? w.cities.find((c) => c.isoA2 === origin.countryCode && (c.nameKo === origin.city || c.nameEn?.toLowerCase() === key)) : undefined;
  const city = !approx || (named && distanceKm(named, origin) <= ORIGIN_CITY_KM) ? origin.city : "";
  const fromLabel = `${city || "내 위치"}${approx ? "(IP 추정)" : ""}`;
  let from = resolveEnd(w, origin, origin.countryCode ?? "", fromLabel);
  if (approx) from = settleOrigin(w, from);
  const fixed = w.byId.get(target.id);
  const toLabel = fixed?.label || target.nameKo || target.nameEn || "도착지";
  const to = resolveEnd(w, target, target.isoA2 ?? "", toLabel);

  const km = distanceKm(from.pt, to.pt);
  if (km < NEARBY_KM) return nearby;
  const link = landLink(w, from, to);
  const air = airPlan(w, from, to, target, km);
  let plan: Plan | null = air;

  // Short trips on the same landmass always go by road; longer ones only when no flight is possible.
  if (link.connected && (km <= ROAD_MAX_DIRECT_KM || !air)) {
    const step = withEnds(roadStep(from.label, to.label, km, needsCrossBorderRoadBuffer(from.iso, to.iso), link.note), from.pt, to.pt);
    const roadNotes = link.note ? [link.note] : [];
    // Below this the card itself shows no flight estimate, so there is nothing useful to compare.
    if (air && km >= AIR_COMPARE_MIN_KM) roadNotes.push(`항공 이용 시 약 ${formatMinutes(sum(air.steps, "durationMin"))}`);
    plan = { mode: "road", steps: [step], notes: roadNotes };
  }
  if (!plan) return { status: "unknown", summary: "경로 없음" };

  const notes = plan.notes.slice();
  if (!link.connected && link.note) notes.unshift(link.note);
  const totalMin = sum(plan.steps, "durationMin");
  return {
    status: "ok",
    mode: plan.mode,
    summary: `${MODE_LABEL[plan.mode]} · 약 ${formatMinutes(totalMin)}`,
    steps: plan.steps,
    totalMin,
    totalKm: sum(plan.steps, "distanceKm"),
    notes,
    arrival: arrivalAt(target, new Date(now.getTime() + totalMin * 60000)),
    precise: !!w.graph
  };
}
