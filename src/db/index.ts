import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

function makeClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, {
    // Neon's pooled endpoint runs PgBouncer in transaction mode, which can't use prepared statements.
    prepare: false,
    // Serverless functions each hold their own connection; keep it small there.
    max: process.env.VERCEL ? 1 : 10,
  });
}

// Reuse one client across hot reloads in dev and across invocations of a warm function.
const g = globalThis as unknown as { __twiggySql?: ReturnType<typeof postgres> };
export const sql = g.__twiggySql ?? (g.__twiggySql = makeClient());
export const db = drizzle(sql, { schema });

/** A transaction handle, or the plain db: helpers that work inside or outside a transaction take this. */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbOrTx = typeof db | Tx;
