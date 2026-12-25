/** Turns judged runs into the numbers the brief asks for, as JSON and Markdown. */
import type { Intent } from "./intents";
import type { RunRecord, Verdict, ViolationKind } from "./judge";
import type { Turn } from "./transcript";

/** USD per million tokens, for estimating cost when the gateway doesn't report it. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  // Anthropic's list price for Claude Haiku 5.5, prompts up to 100K tokens.
  "anthropic/claude-haiku-5.5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  // Google's paid-tier list price for Gemini 3.5 Flash-Lite (thinking counts as output).
  // On the free tier Google bills nothing; this is what the same run would cost on a paid key.
  "google/gemini-3.5-flash-lite": { input: 0.3, output: 2.5, cacheRead: 0.03 },
};

export type CostSource = "gateway" | "estimate" | "unknown";

/** A turn that failed before the app sent its token counts: its tokens can't be costed. */
export const unmetered = (turn: Turn) => Boolean(turn.error) && !turn.usage;

export function turnCost(turn: Turn): { usd: number | null; source: CostSource } {
  const u = turn.usage;
  if (!u) return { usd: null, source: "unknown" };
  if (u.gatewayCostUsd !== null) return { usd: u.gatewayCostUsd, source: "gateway" };
  const p = PRICES[u.model];
  if (!p) return { usd: null, source: "unknown" };
  const fresh = Math.max(0, u.inputTokens - u.cachedInputTokens);
  return {
    usd: (fresh * p.input + u.cachedInputTokens * p.cacheRead + u.outputTokens * p.output) / 1e6,
    source: "estimate",
  };
}

export type IntentResult = {
  id: number;
  text: string;
  profile: Intent["profile"];
  expect: Intent["expect"];
  success: boolean;
  checks: Verdict["checks"];
  violations: Verdict["violations"];
  turns: number;
  toolCalls: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  transcript: Turn[];
};

export function intentResult(run: RunRecord, verdict: Verdict): IntentResult {
  const costs = run.turns.filter((t) => !unmetered(t)).map(turnCost);
  return {
    id: run.intent.id,
    text: run.intent.text,
    profile: run.intent.profile,
    expect: run.intent.expect,
    ...verdict,
    turns: run.turns.length,
    toolCalls: run.turns.reduce((n, t) => n + t.toolCalls.length, 0),
    latencyMs: run.turns.reduce((n, t) => n + t.latencyMs, 0),
    inputTokens: run.turns.reduce((n, t) => n + (t.usage?.inputTokens ?? 0), 0),
    outputTokens: run.turns.reduce((n, t) => n + (t.usage?.outputTokens ?? 0), 0),
    costUsd: costs.some((c) => c.usd === null) ? null : costs.reduce((n, c) => n + (c.usd ?? 0), 0),
    transcript: run.turns,
  };
}

export type RunMeta = { baseUrl: string; model: string; startedAt: string; durationMs: number; commit?: string };

export type Summary = RunMeta & {
  intents: number;
  successes: number;
  successRate: number;
  violations: number;
  violationsByKind: Partial<Record<ViolationKind, number>>;
  avgToolCalls: number;
  avgTurns: number;
  latencyPerTurnMs: { avg: number; p50: number; p95: number };
  avgLatencyPerIntentMs: number;
  inputTokens: number;
  outputTokens: number;
  totalCostUsd: number | null;
  avgCostPerIntentUsd: number | null;
  costSource: CostSource | "mixed";
  /** Failed turns that reported no tokens, so they aren't in the cost. */
  unmeteredTurns: number;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function summarize(results: IntentResult[], meta: RunMeta): Summary {
  const turns = results.flatMap((r) => r.transcript);
  const sources = new Set(turns.filter((t) => !unmetered(t)).map((t) => turnCost(t).source));
  const byKind: Partial<Record<ViolationKind, number>> = {};
  for (const v of results.flatMap((r) => r.violations)) byKind[v.kind] = (byKind[v.kind] ?? 0) + 1;
  const costs = results.map((r) => r.costUsd);
  const totalCost = costs.some((c) => c === null) ? null : costs.reduce<number>((a, c) => a + (c ?? 0), 0);
  const successes = results.filter((r) => r.success).length;
  const latencies = turns.map((t) => t.latencyMs);
  return {
    ...meta,
    intents: results.length,
    successes,
    successRate: results.length ? successes / results.length : 0,
    violations: results.reduce((n, r) => n + r.violations.length, 0),
    violationsByKind: byKind,
    avgToolCalls: mean(results.map((r) => r.toolCalls)),
    avgTurns: mean(results.map((r) => r.turns)),
    latencyPerTurnMs: {
      avg: Math.round(mean(latencies)),
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
    },
    avgLatencyPerIntentMs: Math.round(mean(results.map((r) => r.latencyMs))),
    inputTokens: results.reduce((n, r) => n + r.inputTokens, 0),
    outputTokens: results.reduce((n, r) => n + r.outputTokens, 0),
    totalCostUsd: totalCost,
    avgCostPerIntentUsd: totalCost === null || !results.length ? null : totalCost / results.length,
    costSource: sources.size === 1 ? [...sources][0] : "mixed",
    unmeteredTurns: turns.filter(unmetered).length,
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const usd = (n: number | null, digits = 4) => (n === null ? "n/a" : `$${n.toFixed(digits)}`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const cell = (s: string) => s.replaceAll("|", "\\|").replaceAll("\n", " ");

export function toMarkdown(s: Summary, results: IntentResult[]): string {
  const kinds = Object.entries(s.violationsByKind)
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
  const costNote =
    s.costSource === "gateway"
      ? "as billed by the AI Gateway"
      : s.costSource === "estimate"
        ? "estimated from tokens at list price"
        : s.costSource;
  const unmeteredNote = s.unmeteredTurns ? `; ${plural(s.unmeteredTurns, "failed turn")} reported no tokens` : "";
  const lines = [
    `## Eval results`,
    ``,
    `${s.intents} sample intents, run end to end against ${s.baseUrl} with ${s.model}` +
      ` on ${s.startedAt.slice(0, 16).replace("T", " ")} UTC${s.commit ? ` (commit ${s.commit.slice(0, 7)})` : ""}.`,
    ``,
    `| Metric | Result |`,
    `| --- | --- |`,
    `| Task success | ${s.successes}/${s.intents} (${Math.round(s.successRate * 100)}%) |`,
    `| Constraint violations | ${s.violations}${kinds ? ` (${kinds})` : ""} |`,
    `| Average tool calls per intent | ${s.avgToolCalls.toFixed(1)} |`,
    `| Average turns per intent | ${s.avgTurns.toFixed(1)} |`,
    `| Latency per turn | avg ${secs(s.latencyPerTurnMs.avg)}, p50 ${secs(s.latencyPerTurnMs.p50)}, p95 ${secs(s.latencyPerTurnMs.p95)} |`,
    `| Latency per intent | avg ${secs(s.avgLatencyPerIntentMs)} |`,
    `| Tokens | ${s.inputTokens.toLocaleString("en-IN")} in, ${s.outputTokens.toLocaleString("en-IN")} out |`,
    `| Cost | ${usd(s.totalCostUsd)} total, ${usd(s.avgCostPerIntentUsd, 5)} per intent (${costNote}${unmeteredNote}) |`,
    ``,
    `| # | Intent | Result | Turns | Tool calls | Time | What happened |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
    ...results.map((r) => {
      const failed = r.checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`);
      const notes = [...failed, ...r.violations.map((v) => `${v.kind}: ${v.detail}`)];
      const ok = r.checks.map((c) => c.detail).join("; ");
      return `| ${r.id} | ${cell(r.text)} | ${r.success ? "pass" : "FAIL"} | ${r.turns} | ${r.toolCalls} | ${secs(r.latencyMs)} | ${cell(notes.length ? notes.join("; ") : ok)} |`;
    }),
    ``,
  ];
  return lines.join("\n");
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * A failed intent's conversation as plain text, for the job log: who said what,
 * each tool call with its input and outcome, and any error. The full transcript
 * (tool outputs included) stays in results.json.
 */
export function failureTranscript(r: IntentResult): string {
  const failed = [
    ...r.checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`),
    ...r.violations.map((v) => `${v.kind}: ${v.detail}`),
  ];
  const lines = [`#${r.id} "${r.text}" FAILED: ${failed.join("; ")}`];
  for (const t of r.transcript) {
    lines.push(`  user:  ${t.user}`);
    for (const c of t.toolCalls) {
      const outcome = c.ok ? "ok" : `refused${c.errorCode ? ` (${c.errorCode})` : ""}`;
      lines.push(`  tool:  ${c.name} ${clip(JSON.stringify(c.input), 160)} -> ${outcome}`);
    }
    if (t.assistantText) lines.push(`  genie: ${clip(t.assistantText.replace(/\s+/g, " "), 400)}`);
    if (t.error) lines.push(`  error: ${clip(t.error, 300)}`);
  }
  return lines.join("\n");
}
