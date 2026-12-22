/**
 * What one Genie turn used: steps, tokens and, when the AI Gateway reports it, cost.
 * Sent to the client as the reply's message metadata, which is how the eval script
 * measures cost without access to the server.
 */
import type { LanguageModelUsage } from "ai";

export type GenieUsage = {
  model: string;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  /** Sum of what the gateway billed for each step; null when no step reported a cost. */
  gatewayCostUsd: number | null;
};

type StepLike = { providerMetadata?: Record<string, Record<string, unknown> | undefined> };

/** The gateway's per-call cost, if this step's metadata carries one (a number or a numeric string). */
export function gatewayCostOf(step: StepLike): number | null {
  const raw = step.providerMetadata?.gateway?.cost;
  const n = typeof raw === "string" ? Number(raw) : raw;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
}

export function createUsageTracker(model: string) {
  let steps = 0;
  let gatewayCostUsd: number | null = null;
  return {
    /** Pass as streamText's onStepEnd. */
    recordStep(step: StepLike) {
      steps += 1;
      const cost = gatewayCostOf(step);
      if (cost !== null) gatewayCostUsd = (gatewayCostUsd ?? 0) + cost;
    },
    summary(total: LanguageModelUsage): GenieUsage {
      return {
        model,
        steps,
        inputTokens: total.inputTokens ?? 0,
        outputTokens: total.outputTokens ?? 0,
        cachedInputTokens: total.inputTokenDetails?.cacheReadTokens ?? 0,
        gatewayCostUsd,
      };
    },
  };
}
