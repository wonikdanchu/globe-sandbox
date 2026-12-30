import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSessionFetch } from "./sessionFetch";

let client: SupabaseClient | null = null;

/** Browser-only auth client. Returns null on the server or when env vars are missing. */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === "undefined") return null;
  if (client) return client;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  if (!url || !key) return null;

  try {
    client = createBrowserClient(url, key, {
      // Keep a separate storage key from the anonymous presence client in ../supabase.ts.
      cookieOptions: { name: "sb-globe-auth-token" },
      global: { fetch: createSessionFetch(key, () => client?.auth ?? null) }
    });
  } catch {
    client = null;
  }
  return client;
}
