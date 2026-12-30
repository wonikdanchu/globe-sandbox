import { countryFromTimeZone, localizeCity } from "@/lib/server/location";
import { findWorldCountry } from "@/lib/worldCountries";

function respond(body: unknown) {
  return Response.json(body, { headers: { "Cache-Control": "private, no-store" } });
}

/** Approximate connection location from Vercel's IP geolocation headers. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  let country = findWorldCountry(request.headers.get("x-vercel-ip-country"));
  let city = country ? localizeCity(country.isoA2, request.headers.get("x-vercel-ip-city")) : "";

  if (!country && process.env.NODE_ENV !== "production") {
    country = findWorldCountry(params.get("country")) || findWorldCountry(process.env.DEV_FALLBACK_COUNTRY) || findWorldCountry("KR");
    const sample = params.get("city") ?? (country?.isoA2 === "KR" ? "Seoul" : "");
    city = country ? localizeCity(country.isoA2, sample) : "";
  }

  // A time zone only tells the country.
  if (!country) country = findWorldCountry(countryFromTimeZone(params.get("tz")));
  if (!country) return respond({ available: false });

  return respond({ available: true, countryCode: country.isoA2, city });
}
