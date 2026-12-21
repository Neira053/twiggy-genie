/**
 * Opaque bearer tokens: "twg_" + 32 random bytes (base64url).
 * Only the SHA-256 hash is stored. Looking a token up = hash it, find the row.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens, users, type User } from "@/db/schema";

export const TOKEN_PREFIX = "twg_";

export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Creates and stores a new token. The plaintext is returned once and never stored. */
export async function issueToken(userId: string, label: "mcp" | "genie" | "eval"): Promise<string> {
  const token = generateToken();
  await db.insert(apiTokens).values({ userId, tokenHash: hashToken(token), label });
  return token;
}

export async function userFromToken(token: string): Promise<User | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const rows = await db
    .select({ user: users, tokenId: apiTokens.id })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt)))
    .limit(1);
  if (!rows[0]) return null;
  // Best-effort usage stamp; don't block the request on it.
  void db
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiTokens.id, rows[0].tokenId))
    .catch(() => {});
  return rows[0].user;
}

export async function revokeTokens(userId: string, label: "mcp" | "genie" | "eval") {
  await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.userId, userId), eq(apiTokens.label, label), isNull(apiTokens.revokedAt)));
}
