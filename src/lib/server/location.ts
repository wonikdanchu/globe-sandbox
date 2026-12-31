import lookup from "@/data/location-lookup.json";
import cityNodes from "../../../public/data/global-internet-nodes.json";
import { resolveSnappedLocation, type CityNode, type CitySnapInput, type CountryCentroid } from "@/lib/geoSnap";

/** Snaps on the server so only the chosen city node's coordinates leave it. */
export function snapToCityNode(country: CountryCentroid, input: Omit<CitySnapInput, "countryCode">) {
  const { lat, lng, city } = resolveSnappedLocation(country, cityNodes as CityNode[], input);
  return { lat, lng, city };
}

const zones = lookup.zones as Record<string, string>;
const cities = lookup.cities as Record<string, Record<string, string>>;

function own(table: Record<string, string> | undefined, key: string): string {
  return table && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : "";
}

// Must match cityKey in scripts/build-location-data.mjs.
function cityKey(code: string, name: string): string {
  let text = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  text = text.replace(/^city of /, "").replace(/[\s-]+city$/, "");
  if (code === "KR") text = text.replace(/[\s-]+(si|gun|gu|eup|shi)$/, "");
  return text.replace(/[^a-z0-9]/g, "");
}

export function countryFromTimeZone(timeZone: string | null): string {
  return own(zones, timeZone || "");
}

/** Returns the Korean city name when known, otherwise the original name. */
export function localizeCity(code: string, value: string | null): string {
  let name = value || "";
  try {
    // Vercel sends city names URL-encoded.
    name = decodeURIComponent(name);
  } catch {
    // Keep the raw value.
  }
  name = name.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s*\(.*\)\s*$/, "").trim();
  if (!name) return "";
  return own(cities[code], cityKey(code, name)) || Array.from(name).slice(0, 60).join("");
}
