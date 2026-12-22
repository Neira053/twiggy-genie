/**
 * Opaque bearer tokens: "twg_" + 32 random bytes (base64url).
 * Only the SHA-256 hash is stored. Looking a token up = hash it, find the row.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens, users, type User } from "@/db/schema";

export const TOKEN_PREFIX = "twg_";

export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type TokenLabel = "mcp" | "genie" | "eval";

/**
 * Creates and stores a new token. The plaintext is returned once and never stored.
 * With ttlSeconds the token stops working after that time even if nobody revokes it.
 */
export async function issueToken(userId: string, label: TokenLabel, ttlSeconds?: number): Promise<string> {
  const token = generateToken();
  const expiresAt = ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000) : null;
  await db.insert(apiTokens).values({ userId, tokenHash: hashToken(token), label, expiresAt });
  return token;
}

/** Revokes one specific token (e.g. Genie's per-turn token once the turn is over). */
export async function revokeToken(token: string) {
  await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(eq(apiTokens.tokenHash, hashToken(token)));
}

export async function userFromToken(token: string): Promise<User | null> {
  return (await tokenOwner(token))?.user ?? null;
}

/** The user behind an active (not revoked, not expired) token, and what the token was issued for. */
export async function tokenOwner(token: string): Promise<{ user: User; label: TokenLabel } | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const rows = await db
    .select({ user: users, tokenId: apiTokens.id, label: apiTokens.label })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(
      and(
        eq(apiTokens.tokenHash, hashToken(token)),
        isNull(apiTokens.revokedAt),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, new Date())),
      ),
    )
    .limit(1);
  if (!rows[0]) return null;
  // Best-effort usage stamp; don't block the request on it.
  void db
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiTokens.id, rows[0].tokenId))
    .catch(() => {});
  return { user: rows[0].user, label: rows[0].label as TokenLabel };
}

export async function revokeTokens(userId: string, label: TokenLabel) {
  await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.userId, userId), eq(apiTokens.label, label), isNull(apiTokens.revokedAt)));
}
