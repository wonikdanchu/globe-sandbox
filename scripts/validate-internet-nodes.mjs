import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const nodesPath = path.join(root, "public", "data", "global-internet-nodes.json");
const countriesPath = path.join(root, "public", "data", "countries-110m.geojson");
const microPath = path.join(root, "public", "data", "microstates-outline.geojson");

const ALLOW_OFFSHORE = new Set([
  // 110m polygons omit these small islands or place the city just outside the coarse coast.
  "kr-jeju",
  "mv-male",
  "mu-portlouis",
  "pf-papeete",
  "gu-hagatna",
  "jp-naha",
  "vu-portvila"
]);

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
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
    for (const polygon of polygonsOf(feature.geometry)) polygons.push(polygon);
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
  const qx = x1 + dx * t;
  const qy = y1 + dy * t;
  return Math.hypot(px - qx, py - qy);
}

function nearCoast(lng, lat, polygons, limit) {
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (let i = 1; i < ring.length; i++) {
        if (distToSegment(lng, lat, ring[i - 1][0], ring[i - 1][1], ring[i][0], ring[i][1]) <= limit) return true;
      }
    }
  }
  return false;
}

function onLand(lng, lat, polygons) {
  for (const polygon of polygons) {
    if (pointInPolygon(lng, lat, polygon)) return true;
  }
  return nearCoast(lng, lat, polygons, 0.45);
}

function validTimeZone(tz) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const nodes = loadJson(nodesPath);
const polygons = collectPolygons(loadJson(countriesPath)).concat(collectPolygons(loadJson(microPath)));
const errors = [];
const seenId = new Set();

if (!Array.isArray(nodes)) {
  console.error("nodes json is not an array");
  process.exit(1);
}

for (let i = 0; i < nodes.length; i++) {
  const node = nodes[i];
  const label = node && node.id ? node.id : "index " + i;
  if (!node || typeof node !== "object") {
    errors.push(label + ": invalid object");
    continue;
  }
  for (const key of ["id", "isoA2", "nameKo", "nameEn", "countryKo", "countryEn", "lat", "lng", "tz", "weight"]) {
    if (node[key] == null || node[key] === "") errors.push(label + ": missing " + key);
  }
  if (seenId.has(node.id)) errors.push(label + ": duplicate id");
  seenId.add(node.id);
  if (!(node.lat >= -90 && node.lat <= 90 && node.lng >= -180 && node.lng <= 180)) {
    errors.push(label + ": lat/lng out of range");
  }
  if (!validTimeZone(node.tz)) errors.push(label + ": invalid tz " + node.tz);
}

let closePairs = 0;
for (let i = 0; i < nodes.length; i++) {
  for (let j = i + 1; j < nodes.length; j++) {
    const dLat = nodes[i].lat - nodes[j].lat;
    let dLng = nodes[i].lng - nodes[j].lng;
    if (dLng > 180) dLng -= 360;
    if (dLng < -180) dLng += 360;
    if (Math.hypot(dLat, dLng) <= 0.08) {
      closePairs++;
      errors.push(nodes[i].id + " ~ " + nodes[j].id + ": closer than 0.08 deg");
    }
  }
}

const ocean = [];
for (const node of nodes) {
  if (ALLOW_OFFSHORE.has(node.id)) continue;
  if (!onLand(node.lng, node.lat, polygons)) ocean.push(node.id + " " + node.lat + "," + node.lng);
}

console.log(JSON.stringify({
  count: nodes.length,
  closePairs,
  oceanCount: ocean.length,
  ocean,
  errorCount: errors.length,
  errors: errors.slice(0, 40)
}, null, 2));

if (errors.length || ocean.length) process.exit(1);
