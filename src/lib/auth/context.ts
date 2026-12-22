/**
 * The one place that answers "who is making this request?".
 * Accepts either `Authorization: Bearer twg_...` (MCP clients, scripts) or the
 * web session cookie (the Genie site). Every service function receives the
 * resulting user from here, never a user id from the request body, which is
 * what keeps users isolated from each other.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, type User } from "@/db/schema";
import { CommerceError } from "@/lib/errors";
import { tokenOwner, type TokenLabel } from "./tokens";
import { SESSION_COOKIE, verifySessionJwt } from "./session";

export type AuthContext = { user: User; via: "bearer"; tokenLabel: TokenLabel } | { user: User; via: "session" };

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function bearerFrom(req: Request): string | null {
  const h = req.headers.get("authorization");
  if (!h) return null;
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m ? m[1].trim() : null;
}

export async function authenticate(req: Request): Promise<AuthContext | null> {
  const bearer = bearerFrom(req);
  if (bearer) {
    const owner = await tokenOwner(bearer);
    return owner ? { user: owner.user, via: "bearer", tokenLabel: owner.label } : null;
  }
  const jwt = readCookie(req, SESSION_COOKIE);
  if (jwt) {
    const userId = await verifySessionJwt(jwt);
    if (!userId) return null;
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return user ? { user, via: "session" } : null;
  }
  return null;
}

export async function requireAuth(req: Request): Promise<AuthContext> {
  const ctx = await authenticate(req);
  if (!ctx) {
    throw new CommerceError(
      "UNAUTHORIZED",
      "Missing or invalid credentials.",
      "Send 'Authorization: Bearer <token>' (get one from POST /api/eval/token or your Twiggy settings page), or log in.",
    );
  }
  return ctx;
}
