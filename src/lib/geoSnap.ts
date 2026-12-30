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

export function buildSnappedLocation(countryCode: string, sessionKey: string): SnappedLocation | null {
  const country = findCountry(countryCode);
  return country ? snapCountryLocation(country, sessionKey) : null;
}

export function snapCountryLocation(country: CountryCentroid, sessionKey: string): SnappedLocation {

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
