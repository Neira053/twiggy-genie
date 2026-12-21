/**
 * Per-user limit on Genie turns, so one account can't burn the LLM quota.
 * Every turn issues one short-lived "genie" token, so counting recent tokens
 * counts recent turns: no extra table or cache needed.
 */
import { and, count, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens } from "@/db/schema";
import { CommerceError } from "@/lib/errors";

export const GENIE_TURNS_PER_MINUTE = 10;

export async function assertGenieRateLimit(userId: string): Promise<void> {
  const since = new Date(Date.now() - 60_000);
  const [{ n }] = await db
    .select({ n: count() })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), eq(apiTokens.label, "genie"), gt(apiTokens.createdAt, since)));
  if (n >= GENIE_TURNS_PER_MINUTE) {
    throw new CommerceError("RATE_LIMITED", "You're sending messages too quickly. Please wait a minute.");
  }
}
