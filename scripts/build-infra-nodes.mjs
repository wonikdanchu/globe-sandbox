import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const landingPath = path.join(root, "scripts", "raw", "landing-point-geo.json");
const citiesPath = path.join(root, "public", "data", "global-internet-nodes.json");
const catalogPath = path.join(root, "public", "globe", "countryCatalog.js");
const outPath = path.join(root, "public", "data", "internet-infra-nodes.json");

const CLOSE_DEG = 0.04;

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function loadCatalog() {
  const source = fs.readFileSync(catalogPath, "utf8");
  const context = { console };
  context.window = context;
  vm.runInNewContext(source, context);
  const byIso = new Map();
  for (const item of context.ILC_COUNTRY_CATALOG || []) byIso.set(item.isoA2, item);
  return byIso;
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function validCoord(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function angular(a, b) {
  const dLat = a.lat - b.lat;
  let dLng = a.lng - b.lng;
  if (dLng > 180) dLng -= 360;
  if (dLng < -180) dLng += 360;
  return Math.hypot(dLat, dLng);
}

function validTimeZone(tz) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function countryNames(isoA2, catalog, displayKo, displayEn, fallbackEn) {
  const item = catalog.get(isoA2);
  if (item) return { countryKo: item.nameKo, countryEn: item.nameEn, isoA2 };
  let countryKo = fallbackEn || isoA2 || "";
  let countryEn = fallbackEn || isoA2 || "";
  if (isoA2) {
    try { countryKo = displayKo.of(isoA2) || countryKo; } catch { /* keep fallback */ }
    try { countryEn = displayEn.of(isoA2) || countryEn; } catch { /* keep fallback */ }
  }
  return { countryKo, countryEn, isoA2: isoA2 || "" };
}

function englishRegionMap() {
  const display = new Intl.DisplayNames(["en"], { type: "region" });
  const map = new Map();
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a) + String.fromCharCode(b);
      try {
        const name = display.of(code);
        if (name && name !== code) map.set(name.toLowerCase(), code);
      } catch { /* skip unsupported region codes */ }
    }
  }
  map.set("united states", "US");
  map.set("usa", "US");
  map.set("uk", "GB");
  map.set("south korea", "KR");
  map.set("russia", "RU");
  map.set("vietnam", "VN");
  map.set("czech republic", "CZ");
  map.set("turkey", "TR");
  map.set("myanmar", "MM");
  map.set("côte d'ivoire", "CI");
  map.set("cote d'ivoire", "CI");
  map.set("côte d’ivoire", "CI");
  map.set("virgin islands (u.s.)", "VI");
  map.set("virgin islands (u.k.)", "VG");
  map.set("congo, dem. rep.", "CD");
  map.set("congo, rep.", "CG");
  map.set("saint helena, ascension and tristan da cunha", "SH");
  map.set("ascension and tristan da cunha", "SH");
  return map;
}

function splitLandingName(name, regionMap) {
  const raw = String(name || "");
  const lower = raw.toLowerCase();
  const suffixes = Array.from(regionMap.keys()).sort((a, b) => b.length - a.length);
  for (const suffix of suffixes) {
    const needle = ", " + suffix;
    if (lower.endsWith(needle)) {
      return {
        city: raw.slice(0, raw.length - needle.length).trim(),
        countryEn: raw.slice(raw.length - suffix.length)
      };
    }
  }
  const parts = raw.split(",").map((part) => part.trim()).filter(Boolean);
  return {
    city: parts.length > 1 ? parts.slice(0, -1).join(", ") : raw,
    countryEn: parts.length > 1 ? parts[parts.length - 1] : ""
  };
}

function nearestCity(lat, lng, cities) {
  let best = cities[0];
  let bestDist = Infinity;
  for (const city of cities) {
    const dist = angular({ lat, lng }, city);
    if (dist < bestDist) {
      best = city;
      bestDist = dist;
    }
  }
  return { city: best, dist: bestDist };
}

function isPlaceholderCoord(lat, lng) {
  return Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001;
}

function dedupe(nodes) {
  const kept = [];
  let merged = 0;
  const sorted = nodes.slice().sort((a, b) => b.weight - a.weight || b.nameEn.length - a.nameEn.length || a.id.localeCompare(b.id));
  for (const node of sorted) {
    const hit = kept.find((other) => other.kind === node.kind && angular(other, node) <= CLOSE_DEG);
    if (hit) {
      merged++;
      continue;
    }
    kept.push(node);
  }
  return { kept, merged };
}

function main() {
  for (const file of [landingPath, citiesPath]) {
    if (!fs.existsSync(file)) {
      console.error("missing " + file);
      process.exit(1);
    }
  }

  const catalog = loadCatalog();
  const displayKo = new Intl.DisplayNames(["ko"], { type: "region" });
  const displayEn = new Intl.DisplayNames(["en"], { type: "region" });
  const regionMap = englishRegionMap();
  const cities = loadJson(citiesPath);
  const landing = loadJson(landingPath);
  const cityTz = new Set(cities.map((city) => city.tz));

  const nodes = [];
  let landingMissing = 0;
  let tbdExcluded = 0;
  const tbdDecisions = [];

  for (const feature of landing.features || []) {
    const props = feature.properties || {};
    const coords = feature.geometry && feature.geometry.coordinates;
    const lng = coords ? Number(coords[0]) : NaN;
    const lat = coords ? Number(coords[1]) : NaN;
    const split = splitLandingName(props.name, regionMap);
    if (props.is_tbd) {
      const nearest = validCoord(lat, lng) ? nearestCity(lat, lng, cities) : null;
      const placeholder = !validCoord(lat, lng) || isPlaceholderCoord(lat, lng);
      const farFromCoastCity = !nearest || nearest.dist > 1.5;
      const keep = !placeholder && !farFromCoastCity;
      tbdDecisions.push({
        nameEn: props.name || "",
        countryEn: split.countryEn,
        lat: validCoord(lat, lng) ? round3(lat) : lat,
        lng: validCoord(lat, lng) ? round3(lng) : lng,
        nearestCityKmHint: nearest ? Number(nearest.dist.toFixed(3)) : null,
        action: keep ? "keep" : "exclude"
      });
      if (!keep) {
        tbdExcluded++;
        continue;
      }
    }
    if (!validCoord(lat, lng) || !props.id || !props.name) {
      landingMissing++;
      continue;
    }
    const countryEn = split.countryEn;
    const city = split.city;
    const isoA2 = regionMap.get(countryEn.toLowerCase()) || "";
    const names = countryNames(isoA2, catalog, displayKo, displayEn, countryEn);
    const lat3 = round3(lat);
    const lng3 = round3(lng);
    const nearest = nearestCity(lat3, lng3, cities);
    nodes.push({
      id: "landing-" + props.id,
      kind: "landing",
      nameEn: props.name,
      nameKo: props.name,
      city,
      countryKo: names.countryKo,
      countryEn: names.countryEn || countryEn,
      isoA2: names.isoA2,
      lat: lat3,
      lng: lng3,
      tz: nearest.city.tz,
      weight: 1
    });
  }

  const deduped = dedupe(nodes);
  const output = deduped.kept.map((node) => ({
    id: node.id,
    kind: node.kind,
    nameEn: node.nameEn,
    nameKo: node.nameKo,
    city: node.city,
    countryKo: node.countryKo,
    countryEn: node.countryEn,
    isoA2: node.isoA2,
    lat: node.lat,
    lng: node.lng,
    tz: node.tz,
    weight: node.weight
  }));

  const ids = new Set();
  let duplicateIds = 0;
  for (const node of output) {
    if (ids.has(node.id)) duplicateIds++;
    ids.add(node.id);
    if (!validTimeZone(node.tz) || !cityTz.has(node.tz)) {
      console.error("invalid tz " + node.id + " " + node.tz);
      process.exit(1);
    }
  }
  if (duplicateIds) {
    console.error("duplicate ids " + duplicateIds);
    process.exit(1);
  }

  fs.writeFileSync(outPath, JSON.stringify(output));
  console.log(JSON.stringify({
    total: output.length,
    landing: output.length,
    landingMissing,
    tbdExcluded,
    tbdDecisions,
    merged: deduped.merged,
    duplicateIds,
    cityTz: cityTz.size,
    uniqueTz: new Set(output.map((node) => node.tz)).size
  }, null, 2));
}

main();
