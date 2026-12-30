import countries from "@/data/world-countries.json";
import { findCountryAtPoint, type CountryCentroid } from "./geoSnap";

const byCode = new Map((countries as CountryCentroid[]).map((item) => [item.isoA2, item]));

export function findWorldCountry(code: string | null | undefined): CountryCentroid | null {
  return byCode.get(String(code || "").trim().toUpperCase()) || null;
}

/** "대한민국 서울", or just the country when the city is unknown or repeats it. */
export function formatLocation(countryCode: string | null | undefined, city: string | null | undefined): string {
  const country = findWorldCountry(countryCode);
  if (!country) return "";
  const name = country.nameKo || country.nameEn;
  const place = (city || "").trim();
  return place && place !== name ? `${name} ${place}` : name;
}

export function formatMapUserLocation(user: {
  lat: number;
  lng: number;
  country_code?: string | null;
  city?: string | null;
}): string {
  // Rows written before country codes were stored only have coordinates.
  const code = user.country_code || findCountryAtPoint(user.lat, user.lng)?.isoA2;
  return formatLocation(code, user.city);
}
