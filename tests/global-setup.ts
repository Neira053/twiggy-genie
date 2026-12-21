/** Before the test run: create the schema in the TEST database and seed it. */
import { execSync } from "node:child_process";

export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/twiggy_test";
  const env = { ...process.env, DATABASE_URL: url };
  execSync("npx drizzle-kit push --force", { env, stdio: "pipe" });
  execSync("npx tsx src/db/seed.ts", { env, stdio: "pipe" });
}
