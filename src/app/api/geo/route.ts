import { NextResponse } from "next/server";
import { findCountry } from "@/lib/geoSnap";

export const dynamic = "force-dynamic";

function normalizeCountry(value: string | null): string {
  const code = String(value || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "";
}

function geoResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function GET(request: Request) {
  const headerCountry = normalizeCountry(request.headers.get("x-vercel-ip-country"));
  let countryCode = headerCountry;

  if (!countryCode && process.env.NODE_ENV !== "production") {
    const queryCountry = normalizeCountry(new URL(request.url).searchParams.get("country"));
    countryCode = queryCountry || normalizeCountry(process.env.DEV_FALLBACK_COUNTRY || "KR") || "KR";
  }

  const country = countryCode ? findCountry(countryCode) : null;
  if (!country) return geoResponse({ available: false });

  return geoResponse({
    available: true,
    countryCode: country.isoA2,
    nameKo: country.nameKo,
    nameEn: country.nameEn,
    lat: country.lat,
    lng: country.lng,
    gridDeg: country.gridDeg
  });
}
