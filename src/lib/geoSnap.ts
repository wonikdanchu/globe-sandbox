import centroids from "@/data/country-centroids.json";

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

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function snap(value: number, gridDeg: number): number {
  return Math.round(value / gridDeg) * gridDeg;
}

export function buildSnappedLocation(countryCode: string, sessionKey: string): SnappedLocation | null {
  const country = findCountry(countryCode);
  if (!country) return null;

  const grid = country.gridDeg > 0 ? country.gridDeg : 1;
  const latHash = fnv1a(sessionKey + ":lat:" + country.isoA2);
  const lngHash = fnv1a(sessionKey + ":lng:" + country.isoA2);
  const latOffset = ((latHash % 1000) / 1000 - 0.5) * grid * 0.8;
  const lngOffset = ((lngHash % 1000) / 1000 - 0.5) * grid * 0.8;
  const lat = Math.max(-90, Math.min(90, snap(country.lat + latOffset, grid)));
  let lng = snap(country.lng + lngOffset, grid);
  if (lng > 180) lng -= 360;
  if (lng < -180) lng += 360;

  return {
    countryCode: country.isoA2,
    nameKo: country.nameKo,
    nameEn: country.nameEn,
    lat: Number(lat.toFixed(4)),
    lng: Number(lng.toFixed(4)),
    gridDeg: grid
  };
}
