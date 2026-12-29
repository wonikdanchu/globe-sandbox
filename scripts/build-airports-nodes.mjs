import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const airportsPath = path.join(root, "scripts", "raw", "airports.csv");
const citiesPath = path.join(root, "public", "data", "global-internet-nodes.json");
const catalogPath = path.join(root, "public", "globe", "countryCatalog.js");
const outPath = path.join(root, "public", "data", "airports-nodes.json");
const CLOSE_DEG = 0.04;

function parseCsv(source) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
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

function validIata(value) {
  return /^[A-Za-z]{3}$/.test(String(value || "").trim());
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

function countryNames(isoA2, catalog, displayKo, displayEn) {
  const item = catalog.get(isoA2);
  if (item) return { countryKo: item.nameKo, countryEn: item.nameEn, isoA2 };
  let countryKo = isoA2 || "";
  let countryEn = isoA2 || "";
  if (isoA2) {
    try { countryKo = displayKo.of(isoA2) || countryKo; } catch { /* keep code */ }
    try { countryEn = displayEn.of(isoA2) || countryEn; } catch { /* keep code */ }
  }
  return { countryKo, countryEn, isoA2: isoA2 || "" };
}

function nearestTz(lat, lng, cities) {
  let best = cities[0];
  let bestDist = Infinity;
  for (const city of cities) {
    const dist = angular({ lat, lng }, city);
    if (dist < bestDist) {
      best = city;
      bestDist = dist;
    }
  }
  return best.tz;
}

function rank(node) {
  return [
    node.airportType === "large" ? 1 : 0,
    node.scheduled ? 1 : 0,
    node.iata ? 1 : 0,
    node.weight
  ];
}

function better(a, b) {
  const ra = rank(a);
  const rb = rank(b);
  for (let i = 0; i < ra.length; i++) {
    if (ra[i] !== rb[i]) return ra[i] > rb[i];
  }
  return a.id < b.id;
}

function dedupe(nodes) {
  const kept = [];
  let merged = 0;
  const sorted = nodes.slice().sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
  for (const node of sorted) {
    const hit = kept.find((other) => angular(other, node) <= CLOSE_DEG);
    if (hit) {
      merged++;
      continue;
    }
    kept.push(node);
  }
  return { kept, merged };
}

function resolveDuplicateIata(nodes) {
  const byIata = new Map();
  const kept = [];
  let removed = 0;
  const duplicates = [];
  for (const node of nodes) {
    if (!node.iata) {
      kept.push(node);
      continue;
    }
    const prev = byIata.get(node.iata);
    if (!prev) {
      byIata.set(node.iata, node);
      kept.push(node);
      continue;
    }
    duplicates.push({ iata: node.iata, a: prev.id, b: node.id });
    if (better(node, prev)) {
      const index = kept.indexOf(prev);
      if (index >= 0) kept[index] = node;
      byIata.set(node.iata, node);
    }
    removed++;
  }
  return { kept, removed, duplicates };
}

function main() {
  for (const file of [airportsPath, citiesPath]) {
    if (!fs.existsSync(file)) {
      console.error("missing " + file);
      process.exit(1);
    }
  }

  const catalog = loadCatalog();
  const displayKo = new Intl.DisplayNames(["ko"], { type: "region" });
  const displayEn = new Intl.DisplayNames(["en"], { type: "region" });
  const cities = JSON.parse(fs.readFileSync(citiesPath, "utf8"));
  const cityTz = new Set(cities.map((city) => city.tz));
  const rows = parseCsv(fs.readFileSync(airportsPath, "utf8"));
  const header = rows[0];
  const idx = Object.fromEntries(header.map((name, i) => [name, i]));

  let largeValid = 0;
  let mediumValid = 0;
  let mediumScheduledIata = 0;
  let mediumIata = 0;
  let excludedType = 0;
  let excludedCoord = 0;

  const candidates = [];
  for (const row of rows.slice(1)) {
    if (!row || row.length < header.length) continue;
    const type = row[idx.type];
    if (type !== "large_airport" && type !== "medium_airport") {
      excludedType++;
      continue;
    }
    const lat = Number(row[idx.latitude_deg]);
    const lng = Number(row[idx.longitude_deg]);
    if (!validCoord(lat, lng) || !row[idx.id] || !row[idx.name]) {
      excludedCoord++;
      continue;
    }
    const iata = validIata(row[idx.iata_code]) ? String(row[idx.iata_code]).trim().toUpperCase() : "";
    const scheduled = String(row[idx.scheduled_service] || "").toLowerCase() === "yes";
    if (type === "large_airport") largeValid++;
    if (type === "medium_airport") {
      mediumValid++;
      if (iata) mediumIata++;
      if (iata && scheduled) mediumScheduledIata++;
    }
    candidates.push({ row, type, lat, lng, iata, scheduled });
  }

  const preferred = candidates.filter((item) => item.type === "large_airport" || (item.scheduled && item.iata));
  let rule = "large_airport + scheduled medium_airport with valid IATA";
  let selected = preferred;
  if (preferred.length > 4500) {
    rule = "preferred set exceeded 4500; kept large_airport and scheduled IATA medium_airport";
  } else if (preferred.length < 2000) {
    selected = candidates.filter((item) => item.type === "large_airport" || item.iata);
    rule = "preferred set under 2000; added medium_airport with valid IATA";
  }

  const continentById = new Map();
  const nodes = selected.map((item) => {
    const isoA2 = String(item.row[idx.iso_country] || "").toUpperCase();
    const names = countryNames(isoA2, catalog, displayKo, displayEn);
    const lat3 = round3(item.lat);
    const lng3 = round3(item.lng);
    const airportType = item.type === "large_airport" ? "large" : "medium";
    const weight = airportType === "large" ? 3 : item.scheduled ? 2 : 1;
    const icao = String(item.row[idx.icao_code] || item.row[idx.ident] || "").trim().toUpperCase();
    const id = "airport-" + item.row[idx.id];
    continentById.set(id, item.row[idx.continent] || "");
    return {
      id,
      nameEn: item.row[idx.name],
      nameKo: item.row[idx.name],
      iata: item.iata,
      icao,
      airportType,
      city: item.row[idx.municipality] || "",
      countryKo: names.countryKo,
      countryEn: names.countryEn,
      isoA2: names.isoA2,
      lat: lat3,
      lng: lng3,
      tz: nearestTz(lat3, lng3, cities),
      weight,
      scheduled: item.scheduled
    };
  });

  const deduped = dedupe(nodes);
  const iataResolved = resolveDuplicateIata(deduped.kept);
  const output = iataResolved.kept.map((node) => ({
    id: node.id,
    nameEn: node.nameEn,
    nameKo: node.nameKo,
    iata: node.iata,
    icao: node.icao,
    airportType: node.airportType,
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
  const iatas = new Set();
  let duplicateIds = 0;
  let duplicateIata = 0;
  for (const node of output) {
    if (ids.has(node.id)) duplicateIds++;
    ids.add(node.id);
    if (node.iata) {
      if (iatas.has(node.iata)) duplicateIata++;
      iatas.add(node.iata);
    }
    if (!validTimeZone(node.tz) || !cityTz.has(node.tz)) {
      console.error("invalid tz " + node.id + " " + node.tz);
      process.exit(1);
    }
  }
  if (duplicateIds || duplicateIata) {
    console.error(JSON.stringify({ duplicateIds, duplicateIata }));
    process.exit(1);
  }

  fs.writeFileSync(outPath, JSON.stringify(output));
  const continents = {};
  for (const node of output) {
    const key = continentById.get(node.id) || "unknown";
    continents[key] = (continents[key] || 0) + 1;
  }
  console.log(JSON.stringify({
    filteredLargeMediumValid: largeValid + mediumValid,
    largeValid,
    mediumValid,
    mediumIata,
    mediumScheduledIata,
    preferredCount: preferred.length,
    rule,
    selectedBeforeDedupe: selected.length,
    excludedType,
    excludedCoord,
    merged: deduped.merged,
    duplicateIataRemoved: iataResolved.removed,
    duplicateIataSamples: iataResolved.duplicates.slice(0, 12),
    total: output.length,
    large: output.filter((node) => node.airportType === "large").length,
    medium: output.filter((node) => node.airportType === "medium").length,
    continents,
    duplicateIds,
    duplicateIata,
    cityTz: cityTz.size,
    uniqueTz: new Set(output.map((node) => node.tz)).size
  }, null, 2));
}

main();
