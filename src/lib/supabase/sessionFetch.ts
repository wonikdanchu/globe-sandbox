import type { SupabaseClient } from "@supabase/supabase-js";

type Auth = SupabaseClient["auth"];

const EXPIRED_PATTERN = /jwt expired|token is expired|token has expired|expired token|"?exp"? claim timestamp check failed/i;

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function bearer(init?: RequestInit): string {
  const value = new Headers(init?.headers).get("Authorization") || "";
  return value.startsWith("Bearer ") ? value.slice(7) : "";
}

/** Reads the subject of a JWT without verifying it. Only used to avoid mixing accounts. */
function subject(token: string): string {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return String(JSON.parse(atob(payload)).sub || "");
  } catch {
    return "";
  }
}

function canReplay(input: RequestInfo | URL, init?: RequestInit): boolean {
  if (typeof Request !== "undefined" && input instanceof Request) return false;
  return !(typeof ReadableStream !== "undefined" && init?.body instanceof ReadableStream);
}

/**
 * The server sends an absolute expiry time. Re-express it on this device's clock
 * so the automatic refresh runs on time even when that clock is wrong.
 */
async function withLocalExpiry(response: Response): Promise<Response> {
  let body: Record<string, unknown> | null;
  try {
    body = await response.clone().json();
  } catch {
    return response;
  }
  if (!body || !body.access_token || !body.refresh_token) return response;
  const lifetime = Number(body.expires_in);
  if (!Number.isFinite(lifetime) || lifetime <= 0) return response;

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  const expiresAt = Math.floor(Date.now() / 1000) + lifetime;
  return new Response(JSON.stringify({ ...body, expires_at: expiresAt }), {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function isExpiredRejection(response: Response): Promise<boolean> {
  if (response.status !== 400 && response.status !== 401 && response.status !== 403) return false;
  try {
    const body = await response.clone().json();
    const text = [body?.message, body?.msg, body?.error_description, body?.error]
      .filter((part) => typeof part === "string")
      .join(" ");
    return EXPIRED_PATTERN.test(text);
  } catch {
    return false;
  }
}

/** fetch for the signed-in client that keeps sessions alive across clock differences. */
export function createSessionFetch(apiKey: string, getAuth: () => Auth | null): typeof fetch {
  let refreshing: Promise<string> | null = null;

  async function renew(auth: Auth, rejected: string): Promise<string> {
    const { data } = await auth.getSession();
    const current = data.session?.access_token;
    if (!current) return "";
    // Another request or tab already renewed the token.
    if (current !== rejected) return current;

    const result = await auth.refreshSession();
    if (result.data.session) return result.data.session.access_token;
    if (result.error?.name === "AuthRetryableFetchError") {
      throw new TypeError("Failed to fetch");
    }
    const latest = (await auth.getSession()).data.session?.access_token;
    return latest && latest !== rejected ? latest : "";
  }

  return async (input, init) => {
    const url = requestUrl(input);
    const isAuth = url.includes("/auth/v1/");
    const response = await fetch(input, init);

    if (isAuth && response.ok) {
      return /\/auth\/v1\/(token|verify|signup)(\?|$)/.test(url) ? withLocalExpiry(response) : response;
    }
    if (response.ok) return response;
    // Only the user lookup may be retried on the auth server; token calls must never recurse.
    if (isAuth && !(/\/auth\/v1\/user(\?|$)/.test(url) && (init?.method || "GET").toUpperCase() === "GET")) {
      return response;
    }

    const rejected = bearer(init);
    const auth = getAuth();
    if (!auth || !rejected || rejected === apiKey || !canReplay(input, init)) return response;
    if (!(await isExpiredRejection(response))) return response;

    if (!refreshing) {
      refreshing = renew(auth, rejected).finally(() => {
        refreshing = null;
      });
    }
    const next = await refreshing;
    if (!next || next === rejected || subject(next) !== subject(rejected)) return response;

    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${next}`);
    return fetch(input, { ...init, headers });
  };
}
