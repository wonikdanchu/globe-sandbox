// Pure time, sun, and distance helpers for the place card. No network or data files.

export type LatLng = { lat: number; lng: number };

export type PlaceNode = LatLng & {
  id: string;
  nameKo?: string;
  nameEn?: string;
  countryKo?: string;
  countryEn?: string;
  tz?: string;
  /** Fixed UTC offset in minutes, used when no IANA zone is given. */
  utcOffsetMinutes?: number;
  iata?: string;
  airportType?: string;
  /** Short label shown beside the name, such as 식당 or 카페. */
  kindLabel?: string;
};

export type DayPhase = "새벽" | "아침" | "낮" | "저녁" | "밤";
export type PolarState = "day" | "night" | null;

const RAD = Math.PI / 180;
const DAY_MINUTES = 1440;
const EARTH_RADIUS_KM = 6371;

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormatter(tz: string): Intl.DateTimeFormat | null {
  if (formatters.has(tz)) return formatters.get(tz) ?? null;
  let formatter: Intl.DateTimeFormat | null = null;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  } catch {
    formatter = null;
  }
  formatters.set(tz, formatter);
  return formatter;
}

/** Current UTC offset of an IANA zone, including daylight saving time. */
export function zoneOffsetMinutes(tz: string, now: Date): number | null {
  const formatter = zoneFormatter(tz);
  if (!formatter || typeof formatter.formatToParts !== "function") return null;
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(now)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const { year, month, day, hour, minute, second } = parts;
  if (![year, month, day, hour, minute, second].every(Number.isFinite)) return null;
  // Some engines still report midnight as 24.
  const wall = Date.UTC(year, month - 1, day, hour % 24, minute, second);
  const actual = Math.floor(now.getTime() / 1000) * 1000;
  return Math.round((wall - actual) / 60000);
}

export function targetOffset(node: PlaceNode, now: Date): { targetOffsetMinutes: number; isApproxTime: boolean } {
  const exact = node.tz ? zoneOffsetMinutes(node.tz, now) : null;
  if (exact !== null) return { targetOffsetMinutes: exact, isApproxTime: false };
  if (typeof node.utcOffsetMinutes === "number" && Number.isFinite(node.utcOffsetMinutes)) {
    return { targetOffsetMinutes: node.utcOffsetMinutes, isApproxTime: false };
  }
  return { targetOffsetMinutes: Math.round(node.lng / 15) * 60, isApproxTime: true };
}

function wrapMinutes(m: number): number {
  return ((m % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

/** Local clock bands: 새벽 0–6, 아침 6–11, 낮 11–17, 저녁 17–21, 밤 21–24. */
export function dayPart(localMinutes: number): DayPhase {
  const minutes = wrapMinutes(Math.floor(localMinutes));
  if (minutes < 6 * 60) return "새벽";
  if (minutes < 11 * 60) return "아침";
  if (minutes < 17 * 60) return "낮";
  if (minutes < 21 * 60) return "저녁";
  return "밤";
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function hhmm(minutes: number): string {
  const m = wrapMinutes(Math.round(minutes));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

function clock12(minutes: number): string {
  const m = wrapMinutes(Math.floor(minutes));
  const hour = Math.floor(m / 60);
  return `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${pad(m % 60)}`;
}

function duration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes}분`;
  return minutes ? `${hours}시간 ${minutes}분` : `${hours}시간`;
}

export function formatTimeDiff(diffMinutes: number): string {
  if (diffMinutes === 0) return "같은 시간대";
  return `내 시간보다 ${duration(Math.abs(diffMinutes))} ${diffMinutes > 0 ? "빠름" : "느림"}`;
}

/** NOAA approximation of the sun's position for the given UTC moment. */
function solarTerms(now: Date) {
  const yearStart = Date.UTC(now.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((now.getTime() - yearStart) / 86400000) + 1;
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcMinutes / 60 - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  return { utcMinutes, eqTime, decl };
}

export function sunInfo({ lat, lng }: LatLng, targetOffsetMinutes: number, now: Date) {
  const { utcMinutes, eqTime, decl } = solarTerms(now);
  // Stay just off the poles, where cos(lat) reaches zero.
  const phi = Math.max(-89.9, Math.min(89.9, lat)) * RAD;
  const cosH = Math.cos(90.833 * RAD) / (Math.cos(phi) * Math.cos(decl)) - Math.tan(phi) * Math.tan(decl);

  let polarState: PolarState = null;
  let sunrise = "";
  let sunset = "";
  if (cosH > 1) polarState = "night";
  else if (cosH < -1) polarState = "day";
  else {
    const ha = Math.acos(cosH) / RAD;
    sunrise = hhmm(720 - 4 * (lng + ha) - eqTime + targetOffsetMinutes);
    sunset = hhmm(720 - 4 * (lng - ha) - eqTime + targetOffsetMinutes);
  }

  const solarMinutes = wrapMinutes(utcMinutes + eqTime + 4 * lng);
  const hourAngle = (solarMinutes / 4 - 180) * RAD;
  const cosZenith = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle);
  const elev = 90 - Math.acos(Math.max(-1, Math.min(1, cosZenith))) / RAD;
  const phase = dayPart(utcMinutes + targetOffsetMinutes);

  return { polarState, sunrise, sunset, elev, phase };
}

export function distanceKm(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(km: number): string {
  if (km < 1) return "1km 미만";
  return `약 ${String(Math.round(km)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}km`;
}

// 거리 기반 + 편서풍 근사 추정치(실시간 항로·공역 우회 미반영).
// 동쪽으로 가는 중위도 구간은 더 빠르게, 서쪽은 더 느리게 계산합니다.
export function formatFlightTime(distanceKm: number, from: LatLng, to: LatLng): string {
  if (distanceKm < 150) return "";
  const hours = 0.65 + flightAirHours(distanceKm, from, to);
  return `비행 약 ${duration(Math.round((hours * 60) / 15) * 15)}`;
}

/** Airborne hours from the distance and wind model, without ground overhead. */
export function flightAirHours(distanceKm: number, from: LatLng, to: LatLng): number {
  const t = Math.min(1, Math.max(0, (distanceKm - 1200) / 5800));
  const baseSpeedKmh = 710 + 135 * t;

  let dLngDeg = to.lng - from.lng;
  if (dLngDeg > 180) dLngDeg -= 360;
  if (dLngDeg < -180) dLngDeg += 360;
  const avgLatRad = (((from.lat + to.lat) / 2) * Math.PI) / 180;
  const dLngKm = ((dLngDeg * Math.PI) / 180) * 6371 * Math.cos(avgLatRad);
  const eastRatio = Math.min(1, Math.max(-1, dLngKm / distanceKm));
  const latBand = Math.sin(2 * Math.abs(avgLatRad));
  const windBoostKmh = 75 * eastRatio * latBand;
  const effectiveSpeedKmh = baseSpeedKmh + windBoostKmh;

  return distanceKm / effectiveSpeedKmh;
}

export function isAirport(node: PlaceNode): boolean {
  return node.airportType === "large" || node.airportType === "medium";
}

export function placeTitle(node: PlaceNode): { name: string; code: string; country: string } {
  const name = node.nameKo || node.nameEn || "";
  const code = isAirport(node) && node.iata ? `(${node.iata})` : node.kindLabel || "";
  const country = node.countryKo || node.countryEn || "";
  return { name, code, country: country === name ? "" : country };
}

export function buildPlaceInfo(node: PlaceNode, self: LatLng | null, now: Date) {
  const { targetOffsetMinutes, isApproxTime } = targetOffset(node, now);
  const deviceOffsetMinutes = -now.getTimezoneOffset();
  const diffMinutes = targetOffsetMinutes - deviceOffsetMinutes;
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const sun = sunInfo(node, targetOffsetMinutes, now);

  let travel = "";
  if (self && Number.isFinite(self.lat) && Number.isFinite(self.lng)) {
    const km = distanceKm(self, node);
    const flight = formatFlightTime(km, self, node);
    travel = `내 위치에서 ${formatDistance(km)}${flight ? ` · ${flight}` : ""}`;
  }

  return {
    localTime: clock12(utcMinutes + targetOffsetMinutes),
    isApproxTime,
    diff: formatTimeDiff(diffMinutes),
    phase: dayPart(utcMinutes + targetOffsetMinutes),
    travel,
    sun: sun.polarState
      ? `일출·일몰 없음 (${sun.polarState === "night" ? "극야" : "백야"})`
      : `일출 ${sun.sunrise} · 일몰 ${sun.sunset}`
  };
}
