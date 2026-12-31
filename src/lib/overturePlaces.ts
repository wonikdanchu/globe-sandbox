export type PlaceKind = "restaurant" | "cafe";

export type PlaceDot = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  cityId: string;
  isoA2: string;
  cat: string;
  kind: PlaceKind;
};

type PlaceFile = {
  fields?: string[];
  items?: unknown[];
};

const FILES: Record<PlaceKind, string> = {
  restaurant: "/data/overture-restaurants-tier1.json",
  cafe: "/data/overture-cafes-tier1.json"
};

function readDots(kind: PlaceKind, file: PlaceFile): PlaceDot[] {
  const fields = file.fields ?? [];
  const idIndex = fields.indexOf("id");
  const nameIndex = fields.indexOf("name");
  const latIndex = fields.indexOf("lat");
  const lngIndex = fields.indexOf("lng");
  const cityIndex = fields.indexOf("cityId");
  const isoIndex = fields.indexOf("isoA2");
  const catIndex = fields.indexOf("cat");
  if (idIndex < 0 || nameIndex < 0 || latIndex < 0 || lngIndex < 0 || !Array.isArray(file.items)) {
    throw new Error(`${kind} 장소 파일 형식이 올바르지 않습니다.`);
  }

  const dots: PlaceDot[] = [];
  for (const row of file.items) {
    if (!Array.isArray(row)) continue;
    const id = row[idIndex];
    const name = row[nameIndex];
    const lat = row[latIndex];
    const lng = row[lngIndex];
    const cityId = row[cityIndex];
    const isoA2 = row[isoIndex];
    const cat = row[catIndex];
    if (typeof id !== "string" || typeof name !== "string" || typeof lat !== "number" || typeof lng !== "number") continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    dots.push({
      id,
      name,
      lat,
      lng,
      cityId: typeof cityId === "string" ? cityId : "",
      isoA2: typeof isoA2 === "string" ? isoA2 : "",
      cat: typeof cat === "string" ? cat : "",
      kind
    });
  }
  return dots;
}

async function loadKind(kind: PlaceKind): Promise<PlaceDot[]> {
  const response = await fetch(FILES[kind]);
  if (!response.ok) throw new Error(`${kind} 장소를 불러오지 못했어요.`);
  return readDots(kind, (await response.json()) as PlaceFile);
}

let pending: Promise<Record<PlaceKind, PlaceDot[]>> | null = null;

export function loadOverturePlaces(): Promise<Record<PlaceKind, PlaceDot[]>> {
  if (!pending) {
    pending = Promise.all([loadKind("restaurant"), loadKind("cafe")])
      .then(([restaurant, cafe]) => ({ restaurant, cafe }))
      .catch((error) => {
        pending = null;
        throw error;
      });
  }
  return pending;
}
