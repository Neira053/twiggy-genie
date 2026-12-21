/**
 * Before the test run: wipe the TEST database, apply the migrations, and seed it,
 * so every run starts from the same state and the migrations themselves get tested.
 */
import { execSync } from "node:child_process";
import postgres from "postgres";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/twiggy_test";
  if (!/test/i.test(new URL(url).pathname)) {
    throw new Error(`Refusing to reset ${url}: the test database name must contain "test".`);
  }

  const sql = postgres(url, { onnotice: () => {} });
  await sql.unsafe("drop schema if exists drizzle cascade; drop schema public cascade; create schema public;");
  await sql.end();

  const env = { ...process.env, DATABASE_URL: url };
  execSync("npx drizzle-kit migrate", { env, stdio: "pipe" });
  execSync("npx tsx src/db/seed.ts", { env, stdio: "pipe" });
}
