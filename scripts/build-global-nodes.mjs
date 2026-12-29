import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawPath = path.join(root, "scripts", "raw", "cities15000.txt");
const existingPath = path.join(root, "public", "data", "global-internet-nodes.json");
const catalogPath = path.join(root, "public", "globe", "countryCatalog.js");
const countriesPath = path.join(root, "public", "data", "countries-110m.geojson");
const microPath = path.join(root, "public", "data", "microstates-outline.geojson");
const outPath = existingPath;

const TARGET_MIN = 3800;
const TARGET_MAX = 4500;
const TARGET = 4200;
const PRESERVE_DEG = 0.1;
const CLOSE_DEG = 0.08;
const COAST_DEG = 0.5;
const OCEAN_ERROR_DEG = 2.0;

const MICRO = new Set(["SG", "MT", "MC", "VA"]);

const CONTINENT = {
  AF: "Africa", DZ: "Africa", AO: "Africa", BJ: "Africa", BW: "Africa", BF: "Africa", BI: "Africa",
  CM: "Africa", CV: "Africa", CF: "Africa", TD: "Africa", KM: "Africa", CG: "Africa", CD: "Africa",
  CI: "Africa", DJ: "Africa", EG: "Africa", GQ: "Africa", ER: "Africa", SZ: "Africa", ET: "Africa",
  GA: "Africa", GM: "Africa", GH: "Africa", GN: "Africa", GW: "Africa", KE: "Africa", LS: "Africa",
  LR: "Africa", LY: "Africa", MG: "Africa", MW: "Africa", ML: "Africa", MR: "Africa", MU: "Africa",
  YT: "Africa", MA: "Africa", MZ: "Africa", NA: "Africa", NE: "Africa", NG: "Africa", RE: "Africa",
  RW: "Africa", SH: "Africa", ST: "Africa", SN: "Africa", SC: "Africa", SL: "Africa", SO: "Africa",
  ZA: "Africa", SS: "Africa", SD: "Africa", TZ: "Africa", TG: "Africa", TN: "Africa", UG: "Africa",
  EH: "Africa", ZM: "Africa", ZW: "Africa",
  AQ: "Antarctica",
  AL: "Europe", AD: "Europe", AT: "Europe", BY: "Europe", BE: "Europe", BA: "Europe", BG: "Europe",
  HR: "Europe", CY: "Europe", CZ: "Europe", DK: "Europe", EE: "Europe", FO: "Europe", FI: "Europe",
  FR: "Europe", DE: "Europe", GI: "Europe", GR: "Europe", GG: "Europe", VA: "Europe", HU: "Europe",
  IS: "Europe", IE: "Europe", IM: "Europe", IT: "Europe", JE: "Europe", XK: "Europe", LV: "Europe",
  LI: "Europe", LT: "Europe", LU: "Europe", MT: "Europe", MD: "Europe", MC: "Europe", ME: "Europe",
  NL: "Europe", MK: "Europe", NO: "Europe", PL: "Europe", PT: "Europe", RO: "Europe", RU: "Europe",
  SM: "Europe", RS: "Europe", SK: "Europe", SI: "Europe", ES: "Europe", SJ: "Europe", SE: "Europe",
  CH: "Europe", UA: "Europe", GB: "Europe", AX: "Europe",
  AG: "North America", AI: "North America", AW: "North America", BS: "North America", BB: "North America",
  BZ: "North America", BM: "North America", VG: "North America", CA: "North America", KY: "North America",
  CR: "North America", CU: "North America", CW: "North America", DM: "North America", DO: "North America",
  SV: "North America", GL: "North America", GD: "North America", GP: "North America", GT: "North America",
  HT: "North America", HN: "North America", JM: "North America", MQ: "North America", MX: "North America",
  MS: "North America", NI: "North America", PA: "North America", PR: "North America", BL: "North America",
  KN: "North America", LC: "North America", MF: "North America", PM: "North America", VC: "North America",
  SX: "North America", TT: "North America", TC: "North America", US: "North America", VI: "North America",
  BQ: "North America",
  AR: "South America", BO: "South America", BR: "South America", CL: "South America", CO: "South America",
  EC: "South America", FK: "South America", GF: "South America", GY: "South America", PY: "South America",
  PE: "South America", SR: "South America", UY: "South America", VE: "South America",
  AS: "Oceania", AU: "Oceania", CK: "Oceania", FJ: "Oceania", PF: "Oceania", GU: "Oceania", KI: "Oceania",
  MH: "Oceania", FM: "Oceania", NR: "Oceania", NC: "Oceania", NZ: "Oceania", NU: "Oceania", NF: "Oceania",
  MP: "Oceania", PW: "Oceania", PG: "Oceania", WS: "Oceania", SB: "Oceania", TK: "Oceania", TO: "Oceania",
  TV: "Oceania", VU: "Oceania", WF: "Oceania", PN: "Oceania",
  TF: "Antarctica", GS: "Antarctica",
  AFG: "Asia"
};

const ASIA = [
  "AE", "AF", "AM", "AZ", "BD", "BH", "BN", "BT", "CC", "CN", "CX", "GE", "HK", "ID", "IL", "IN", "IO",
  "IQ", "IR", "JO", "JP", "KG", "KH", "KP", "KR", "KW", "KZ", "LA", "LB", "LK", "MM", "MN", "MO", "MV",
  "MY", "NP", "OM", "PH", "PK", "PS", "QA", "SA", "SG", "SY", "TH", "TJ", "TL", "TM", "TR", "TW", "UZ",
  "VN", "YE"
];
for (const code of ASIA) CONTINENT[code] = "Asia";

const HARD_QUOTA = {
  CN: 168, IN: 148, US: 230, RU: 118, BR: 112, ID: 86, JP: 92, DE: 72, MX: 62, FR: 58, GB: 54,
  KR: 58, CA: 58, IT: 52, TR: 52, ES: 48, AR: 48, AU: 46, NG: 46, ZA: 42, EG: 32, PL: 36,
  UA: 34, TH: 36, VN: 36, PH: 38, PK: 40, BD: 28, IR: 34, SA: 28, CO: 34, PE: 28, CL: 28,
  TW: 28, MY: 28, NL: 24, BE: 18, SE: 22, NO: 18, FI: 16, NZ: 22, KE: 22, MA: 22, DZ: 22,
  IQ: 22, KZ: 20, UZ: 16, RO: 22, CZ: 16, HU: 14, AT: 14, CH: 14, PT: 16, GR: 18, CU: 14,
  VE: 18, EC: 16, GT: 12, MM: 16, KH: 12, LK: 14, NP: 12, ET: 16, TZ: 16, GH: 14, CD: 16,
  SD: 12, UG: 12, AO: 12, MZ: 12, CM: 12, CI: 12, SN: 10, TN: 12, LY: 10, YE: 12, SY: 12,
  JO: 10, LB: 8, IL: 12, AE: 12, KW: 8, QA: 8, OM: 10, BH: 6, HK: 6, MO: 4, KP: 10, MN: 8,
  AF: 10, AZ: 8, GE: 8, AM: 6, BY: 12, RS: 10, BG: 12, HR: 10, SK: 10, SI: 8, LT: 8, LV: 8,
  EE: 6, IE: 12, DK: 12, IS: 6, LU: 4, CY: 6, BA: 8, MK: 6, AL: 8, MD: 6, ME: 4, XK: 6,
  BO: 12, PY: 10, UY: 8, CR: 8, PA: 8, DO: 10, HN: 8, NI: 8, SV: 8, JM: 6, TT: 6, PR: 8,
  PG: 8, FJ: 4, NC: 4, PF: 3, GU: 3
};

function loadCatalog() {
  const source = fs.readFileSync(catalogPath, "utf8");
  const context = { console };
  context.window = context;
  context.global = context;
  vm.runInNewContext(source, context);
  const list = context.ILC_COUNTRY_CATALOG || [];
  const byIso = new Map();
  for (const item of list) byIso.set(item.isoA2, item);
  return byIso;
}

function validTimeZone(tz, cache) {
  if (cache.has(tz)) return cache.get(tz);
  let ok = false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    ok = true;
  } catch {
    ok = false;
  }
  cache.set(tz, ok);
  return ok;
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function angular(a, b) {
  const dLat = a.lat - b.lat;
  let dLng = a.lng - b.lng;
  if (dLng > 180) dLng -= 360;
  if (dLng < -180) dLng += 360;
  return Math.hypot(dLat, dLng);
}

function cellKey(lat, lng, cell) {
  return Math.floor((lat + 90) / cell) + ":" + Math.floor((lng + 180) / cell);
}

function makeIndex(cell) {
  return { cell, buckets: new Map() };
}

function indexAdd(index, node) {
  const key = cellKey(node.lat, node.lng, index.cell);
  let bucket = index.buckets.get(key);
  if (!bucket) {
    bucket = [];
    index.buckets.set(key, bucket);
  }
  bucket.push(node);
}

function indexNear(index, lat, lng, limit) {
  const reach = Math.ceil(limit / index.cell) + 1;
  const lat0 = Math.floor((lat + 90) / index.cell);
  const lng0 = Math.floor((lng + 180) / index.cell);
  const hits = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const bucket = index.buckets.get((lat0 + dy) + ":" + (lng0 + dx));
      if (!bucket) continue;
      for (const node of bucket) {
        if (angular({ lat, lng }, node) <= limit) hits.push(node);
      }
    }
  }
  return hits;
}

function hangulName(alternates) {
  if (!alternates) return "";
  const parts = alternates.split(",");
  let best = "";
  for (const part of parts) {
    const text = part.trim();
    if (!/^[\uAC00-\uD7A3]+$/.test(text)) continue;
    if (text.length < 2) continue;
    if (!best || text.length < best.length) best = text;
  }
  return best;
}

function weightOf(city) {
  const pop = city.population || 0;
  if (pop >= 2000000 || (city.featureCode === "PPLC" && pop >= 200000)) return 3;
  if (pop >= 350000 || (city.featureCode === "PPLA" && pop >= 150000)) return 2;
  return 1;
}

function spacingFor(city, index) {
  const dense = city.featureCode === "PPLC" || city.featureCode === "PPLA" || (city.population || 0) >= 200000;
  if (dense) return 0.16;
  const neighbors = indexNear(index, city.lat, city.lng, 0.42);
  if (neighbors.length >= 2) return 0.18;
  return 0.34;
}

function countryQuota(iso, available, existingCount) {
  if (HARD_QUOTA[iso]) return Math.max(HARD_QUOTA[iso], existingCount);
  const quota = 3 + Math.round(2.6 * Math.sqrt(available) + 1.8 * Math.log(available + 1));
  return Math.max(existingCount, Math.min(22, quota));
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return [];
}

function collectPolygons(geo) {
  const polygons = [];
  for (const feature of geo.features || []) {
    for (const polygon of polygonsOf(feature.geometry)) {
      let minLng = 180;
      let maxLng = -180;
      let minLat = 90;
      let maxLat = -90;
      for (const ring of polygon) {
        for (const point of ring) {
          if (point[0] < minLng) minLng = point[0];
          if (point[0] > maxLng) maxLng = point[0];
          if (point[1] < minLat) minLat = point[1];
          if (point[1] > maxLat) maxLat = point[1];
        }
      }
      polygons.push({ rings: polygon, minLng, maxLng, minLat, maxLat });
    }
  }
  return polygons;
}

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygon(lng, lat, polygon) {
  if (!polygon.length || !pointInRing(lng, lat, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i++) {
    if (pointInRing(lng, lat, polygon[i])) return false;
  }
  return true;
}

function distToSegment(lng, lat, ax, ay, bx, by) {
  const cos = Math.cos((lat * Math.PI) / 180);
  const px = lng * cos;
  const py = lat;
  const x1 = ax * cos;
  const y1 = ay;
  const x2 = bx * cos;
  const y2 = by;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

function coastDistance(lng, lat, polygons) {
  let best = Infinity;
  const scan = (bounded) => {
    for (const polygon of polygons) {
      if (
        bounded && (
          lng < polygon.minLng - 3 || lng > polygon.maxLng + 3 ||
          lat < polygon.minLat - 3 || lat > polygon.maxLat + 3
        )
      ) continue;
      for (const ring of polygon.rings) {
        for (let i = 1; i < ring.length; i++) {
          const dist = distToSegment(lng, lat, ring[i - 1][0], ring[i - 1][1], ring[i][0], ring[i][1]);
          if (dist < best) best = dist;
        }
      }
    }
  };
  scan(true);
  if (!Number.isFinite(best)) scan(false);
  return best;
}

function landStatus(node, polygons) {
  for (const polygon of polygons) {
    if (
      node.lng < polygon.minLng || node.lng > polygon.maxLng ||
      node.lat < polygon.minLat || node.lat > polygon.maxLat
    ) continue;
    if (pointInPolygon(node.lng, node.lat, polygon.rings)) return { inside: true, coast: 0 };
  }
  const coast = coastDistance(node.lng, node.lat, polygons);
  return { inside: false, coast };
}

function regionBoost(city) {
  const lat = city.lat;
  const lng = city.lng;
  const iso = city.isoA2;
  if (iso === "US" && lng <= -114) return 1.15;
  if (iso === "US" && lng >= -88 && lat >= 40) return 1.12;
  if (iso === "US" && lng >= -82) return 1.08;
  if (iso === "CN" && lng >= 110) return 1.18;
  if (iso === "KR" || iso === "JP" || iso === "TW") return 1.1;
  if ((iso === "BR" || iso === "AR") && lng >= -55) return 1.12;
  if (["TH", "VN", "MY", "PH", "ID", "SG", "KH", "MM", "LA"].includes(iso)) return 1.08;
  if (iso === "IN" && (lng <= 74 || lng >= 80) && lat <= 22) return 1.1;
  if (CONTINENT[iso] === "Europe") return 1.06;
  if (CONTINENT[iso] === "Africa" || ["SA", "AE", "IQ", "IR", "IL", "JO", "LB", "KW", "QA", "OM", "YE"].includes(iso)) return 1.08;
  if (iso === "AU" || iso === "NZ") return 1.1;
  return 1;
}

function main() {
  if (!fs.existsSync(rawPath)) {
    console.error("missing scripts/raw/cities15000.txt");
    process.exit(1);
  }

  const catalog = loadCatalog();
  const displayKo = new Intl.DisplayNames(["ko"], { type: "region" });
  const displayEn = new Intl.DisplayNames(["en"], { type: "region" });
  const tzCache = new Map();
  const existing = JSON.parse(fs.readFileSync(existingPath, "utf8"));
  if (!Array.isArray(existing) || !existing.length) {
    console.error("existing nodes missing");
    process.exit(1);
  }

  const preserved = existing.map((node) => ({
    id: node.id,
    isoA2: node.isoA2,
    nameKo: node.nameKo,
    nameEn: node.nameEn,
    countryKo: node.countryKo,
    countryEn: node.countryEn,
    lat: round3(node.lat),
    lng: round3(node.lng),
    tz: node.tz,
    weight: node.weight,
    preserved: true
  }));

  const lines = fs.readFileSync(rawPath, "utf8").split(/\r?\n/);
  const cities = [];
  let skippedInvalid = 0;
  let skippedMicro = 0;
  for (const line of lines) {
    if (!line) continue;
    const cols = line.split("\t");
    if (cols[6] !== "P") continue;
    const lat = Number(cols[4]);
    const lng = Number(cols[5]);
    const tz = cols[17];
    const isoA2 = cols[8];
    if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) || !isoA2 || !validTimeZone(tz, tzCache)) {
      skippedInvalid++;
      continue;
    }
    if (MICRO.has(isoA2)) {
      skippedMicro++;
      continue;
    }
    cities.push({
      geonameId: cols[0],
      name: cols[1],
      asciiname: cols[2] || cols[1],
      alternates: cols[3] || "",
      lat,
      lng,
      featureCode: cols[7],
      isoA2,
      population: Number(cols[14]) || 0,
      tz
    });
  }

  const accepted = [];
  const index = makeIndex(0.5);
  const ids = new Set();
  const duplicateNearExisting = new Set();

  for (const node of preserved) {
    if (ids.has(node.id)) {
      console.error("duplicate preserved id " + node.id);
      process.exit(1);
    }
    ids.add(node.id);
    accepted.push(node);
    indexAdd(index, node);
  }

  function countryNames(isoA2) {
    const item = catalog.get(isoA2);
    if (item) return { countryKo: item.nameKo, countryEn: item.nameEn };
    let countryKo = isoA2;
    let countryEn = isoA2;
    try { countryKo = displayKo.of(isoA2) || isoA2; } catch { countryKo = isoA2; }
    try { countryEn = displayEn.of(isoA2) || isoA2; } catch { countryEn = isoA2; }
    return { countryKo, countryEn };
  }

  function toNode(city) {
    const names = countryNames(city.isoA2);
    return {
      id: "gn-" + city.geonameId,
      isoA2: city.isoA2,
      nameKo: hangulName(city.alternates) || city.asciiname || city.name,
      nameEn: city.asciiname || city.name,
      countryKo: names.countryKo,
      countryEn: names.countryEn,
      lat: round3(city.lat),
      lng: round3(city.lng),
      tz: city.tz,
      weight: weightOf(city),
      featureCode: city.featureCode,
      population: city.population
    };
  }

  function canPlace(city, limit) {
    const probe = { lat: round3(city.lat), lng: round3(city.lng) };
    const nearExisting = indexNear(index, probe.lat, probe.lng, PRESERVE_DEG).some((node) => node.preserved);
    if (nearExisting) {
      duplicateNearExisting.add(city.geonameId);
      return false;
    }
    return indexNear(index, probe.lat, probe.lng, limit).length === 0;
  }

  function place(city, limit) {
    if (!canPlace(city, limit)) return false;
    const node = toNode(city);
    if (ids.has(node.id)) return false;
    ids.add(node.id);
    accepted.push(node);
    indexAdd(index, node);
    return true;
  }

  const byCountry = new Map();
  for (const city of cities) {
    if (!byCountry.has(city.isoA2)) byCountry.set(city.isoA2, []);
    byCountry.get(city.isoA2).push(city);
  }

  const existingCount = new Map();
  for (const node of preserved) existingCount.set(node.isoA2, (existingCount.get(node.isoA2) || 0) + 1);

  const capitals = cities
    .filter((city) => city.featureCode === "PPLC" || city.featureCode === "PPLA")
    .sort((a, b) => b.population - a.population || a.geonameId.localeCompare(b.geonameId));

  let capitalAdded = 0;
  for (const city of capitals) {
    const limit = city.featureCode === "PPLC" ? 0.14 : 0.18;
    if (place(city, limit)) capitalAdded++;
  }

  const countryAdded = new Map();
  for (const node of accepted) countryAdded.set(node.isoA2, (countryAdded.get(node.isoA2) || 0) + 1);

  const rankedCountries = [...byCountry.keys()].sort();
  for (const iso of rankedCountries) {
    const list = byCountry.get(iso).slice().sort((a, b) => {
      const scoreA = a.population * regionBoost(a);
      const scoreB = b.population * regionBoost(b);
      return scoreB - scoreA || a.geonameId.localeCompare(b.geonameId);
    });
    const quota = countryQuota(iso, list.length, existingCount.get(iso) || 0);
    for (const city of list) {
      if ((countryAdded.get(iso) || 0) >= quota) break;
      if (accepted.length >= TARGET_MAX) break;
      const limit = spacingFor(city, index);
      if (place(city, limit)) countryAdded.set(iso, (countryAdded.get(iso) || 0) + 1);
    }
  }

  if (accepted.length < TARGET_MIN) {
    const leftovers = cities.slice().sort((a, b) => b.population - a.population);
    for (const city of leftovers) {
      if (accepted.length >= TARGET) break;
      const quota = countryQuota(city.isoA2, (byCountry.get(city.isoA2) || []).length, existingCount.get(city.isoA2) || 0);
      const cap = Math.round(quota * 1.25);
      if ((countryAdded.get(city.isoA2) || 0) >= cap) continue;
      if (place(city, 0.28)) countryAdded.set(city.isoA2, (countryAdded.get(city.isoA2) || 0) + 1);
    }
  }

  if (accepted.length > TARGET_MAX) {
    const removable = accepted
      .filter((node) => !node.preserved && node.featureCode !== "PPLC")
      .sort((a, b) => (a.population || 0) - (b.population || 0));
    const drop = new Set();
    for (const node of removable) {
      if (accepted.length - drop.size <= TARGET_MAX) break;
      drop.add(node.id);
    }
    for (let i = accepted.length - 1; i >= 0; i--) {
      if (drop.has(accepted[i].id)) accepted.splice(i, 1);
    }
  }

  const polygons = collectPolygons(JSON.parse(fs.readFileSync(countriesPath, "utf8")))
    .concat(collectPolygons(JSON.parse(fs.readFileSync(microPath, "utf8"))));

  const islandExceptions = [];
  const oceanDropped = [];
  const kept = [];
  for (const node of accepted) {
    const status = landStatus(node, polygons);
    const offshore = !status.inside && status.coast > 0.15;
    if (!status.inside && status.coast > COAST_DEG) {
      if (!node.preserved && (!Number.isFinite(node.lat) || !Number.isFinite(node.lng))) {
        oceanDropped.push(node.id + " invalid coordinates");
        continue;
      }
      islandExceptions.push({
        id: node.id,
        nameEn: node.nameEn,
        isoA2: node.isoA2,
        lat: node.lat,
        lng: node.lng,
        coast: Number.isFinite(status.coast) ? Number(status.coast.toFixed(2)) : null,
        preserved: !!node.preserved
      });
    } else if (offshore) {
      islandExceptions.push({
        id: node.id,
        nameEn: node.nameEn,
        isoA2: node.isoA2,
        lat: node.lat,
        lng: node.lng,
        coast: Number.isFinite(status.coast) ? Number(status.coast.toFixed(2)) : null,
        preserved: !!node.preserved
      });
    }
    kept.push(node);
  }

  const output = kept.map((node) => ({
    id: node.id,
    isoA2: node.isoA2,
    nameKo: node.nameKo,
    nameEn: node.nameEn,
    countryKo: node.countryKo,
    countryEn: node.countryEn,
    lat: node.lat,
    lng: node.lng,
    tz: node.tz,
    weight: node.weight
  }));

  const seen = new Set();
  let duplicateIds = 0;
  for (const node of output) {
    if (seen.has(node.id)) duplicateIds++;
    seen.add(node.id);
    if (!validTimeZone(node.tz, tzCache)) {
      console.error("invalid tz " + node.id + " " + node.tz);
      process.exit(1);
    }
  }

  let closePairs = 0;
  const closeIndex = makeIndex(0.2);
  for (const node of output) {
    if (indexNear(closeIndex, node.lat, node.lng, CLOSE_DEG).length) closePairs++;
    indexAdd(closeIndex, node);
  }

  if (duplicateIds || closePairs || output.length < TARGET_MIN || output.length > TARGET_MAX) {
    console.error(JSON.stringify({ count: output.length, duplicateIds, closePairs }, null, 2));
    process.exit(1);
  }

  fs.writeFileSync(outPath, JSON.stringify(output));

  const continents = {};
  for (const node of output) {
    const name = CONTINENT[node.isoA2] || "Other";
    continents[name] = (continents[name] || 0) + 1;
  }

  const preservedKept = output.filter((node) => !String(node.id).startsWith("gn-")).length;
  console.log(JSON.stringify({
    sourceCities: cities.length,
    skippedInvalid,
    skippedMicro,
    preservedInput: existing.length,
    preservedKept,
    capitalAdded,
    duplicateNearExisting: duplicateNearExisting.size,
    count: output.length,
    continents,
    duplicateIds,
    closePairs,
    oceanDropped: oceanDropped.length,
    oceanDroppedIds: oceanDropped.slice(0, 20),
    islandExceptions: islandExceptions.length,
    islandSample: islandExceptions.slice(0, 24),
    uniqueTz: new Set(output.map((node) => node.tz)).size
  }, null, 2));
}

main();
