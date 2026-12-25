/**
 * Twiggy Genie evals: runs the dataset's sample intents end to end against a
 * running Twiggy and reports task success, constraint violations, tool calls,
 * latency and cost.
 *
 *   npm run eval -- --base-url https://your-app.vercel.app
 *   npm run eval -- --base-url http://localhost:3000 --ids 1-25 --concurrency 2
 *   (free model tiers: add --concurrency 1 --turn-gap 5; rate-limited turns are retried
 *   up to --retries times, but only when no tool had run yet)
 *
 * Each intent gets a fresh user from POST /api/eval/token (the brief's contract),
 * talks to Genie over POST /api/chat with that user's token, and a simulated user
 * answers (see simulate.ts). Results go to <out>/results.md and <out>/results.json.
 */
import { execSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { TwiggyClient } from "./client";
import { runIntent } from "./conversation";
import { loadIntents, parseIds } from "./intents";
import { Catalog, judge } from "./judge";
import { failureTranscript, intentResult, summarize, toMarkdown, type IntentResult } from "./report";

const { values: args } = parseArgs({
  options: {
    "base-url": { type: "string", default: process.env.EVAL_BASE_URL ?? "http://localhost:3000" },
    ids: { type: "string" },
    concurrency: { type: "string", default: "4" },
    // For free model tiers: seconds between Genie turns, and retries after a rate limit.
    "turn-gap": { type: "string", default: "0" },
    retries: { type: "string", default: "2" },
    out: { type: "string", default: "evals" },
  },
});

/** Runs `fn` over `items`, at most `limit` at a time, keeping the input order. */
async function inPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

function currentCommit(): string | undefined {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return undefined;
  }
}

async function main() {
  const baseUrl = args["base-url"]!.replace(/\/+$/, "");
  const wanted = parseIds(args.ids);
  const intents = loadIntents().filter((i) => !wanted || wanted.has(i.id));
  const concurrency = Number(args.concurrency);
  if (!intents.length) throw new Error("No intents selected.");
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("--concurrency must be a positive integer.");

  const turnGapSeconds = Number(args["turn-gap"]);
  const retries = Number(args.retries);
  if (!(turnGapSeconds >= 0)) throw new Error("--turn-gap must be a number of seconds, 0 or more.");
  if (!Number.isInteger(retries) || retries < 0) throw new Error("--retries must be a whole number, 0 or more.");

  const client = new TwiggyClient(baseUrl, fetch, { turnGapMs: turnGapSeconds * 1000, retries });
  const catalog = new Catalog();
  const startedAt = new Date().toISOString();
  const started = performance.now();
  let done = 0;
  console.log(`Running ${intents.length} intents against ${baseUrl}, ${concurrency} at a time...`);

  const results: IntentResult[] = await inPool(intents, concurrency, async (intent) => {
    const run = await runIntent(client, intent);
    const result = intentResult(run, judge(run, catalog));
    const why = result.checks.filter((c) => !c.passed).map((c) => c.name);
    const broke = result.violations.map((v) => v.kind);
    console.log(
      `[${++done}/${intents.length}] #${intent.id} ${result.success ? "pass" : "FAIL"}` +
        ` (${result.turns} turns, ${result.toolCalls} tools, ${(result.latencyMs / 1000).toFixed(1)} s)` +
        (why.length || broke.length ? `  ${[...why, ...broke].join(", ")}` : ""),
    );
    return result;
  });

  const model = results.flatMap((r) => r.transcript).find((t) => t.usage)?.usage?.model ?? "unknown model";
  const summary = summarize(results, {
    baseUrl,
    model,
    startedAt,
    durationMs: Math.round(performance.now() - started),
    commit: currentCommit(),
  });
  const markdown = toMarkdown(summary, results);

  mkdirSync(args.out!, { recursive: true });
  writeFileSync(path.join(args.out!, "results.json"), JSON.stringify({ summary, results }, null, 2) + "\n");
  writeFileSync(path.join(args.out!, "results.md"), markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);

  console.log(`\n${markdown}`);
  const failures = results.filter((r) => !r.success);
  if (failures.length)
    console.log(`\nFailed intents, turn by turn:\n\n${failures.map(failureTranscript).join("\n\n")}\n`);
  console.log(`Wrote ${path.join(args.out!, "results.md")} and results.json`);

  const broken = results.filter((r) => r.checks.some((c) => c.name === "ran" && !c.passed));
  if (broken.length === results.length) {
    console.error("\nNo intent ran. Is the app up at that URL, and does Genie have model access there?");
    process.exit(2);
  }
  if (broken.length) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
