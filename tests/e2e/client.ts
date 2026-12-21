/** Tiny HTTP client for the e2e suites. */

export const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

// Tests inspect arbitrary JSON bodies; `any` keeps the assertions readable.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export type ApiResponse<T = Json> = { status: number; body: T; headers: Headers };

export async function api<T = Json>(
  path: string,
  opts: { method?: string; token?: string; cookie?: string; json?: unknown; rawBody?: string } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.cookie = opts.cookie;
  let body: string | undefined;
  if (opts.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.rawBody !== undefined) {
    headers["content-type"] = "application/json";
    body = opts.rawBody;
  }
  const res = await fetch(BASE_URL + path, { method: opts.method ?? (body ? "POST" : "GET"), headers, body });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { status: res.status, body: parsed as T, headers: res.headers };
}

export type Profile = { diet: string; allergens?: string[]; city: string; budget?: number };

export async function evalToken(profile: Profile): Promise<string> {
  const res = await api<{ token: string }>("/api/eval/token", { json: profile });
  if (res.status !== 200) throw new Error(`eval token failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token;
}

/** "name=value" for the session cookie from a Set-Cookie header. */
export function sessionCookie(headers: Headers): string {
  const set = headers.get("set-cookie") ?? "";
  return set.split(";")[0];
}
