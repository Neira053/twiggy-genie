/**
 * A fake LLM for tests: each model call plays the next scripted step (tool calls or text).
 * It lets us test Genie's loop, tools and guardrails deterministically, with no API key.
 */
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4, convertArrayToReadableStream } from "ai/test";

export type ScriptedStep = { text: string } | { toolCalls: { name: string; input: Record<string, unknown> }[] };

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};

function streamFor(step: ScriptedStep, callIndex: number): LanguageModelV4StreamPart[] {
  if ("text" in step) {
    return [
      { type: "stream-start", warnings: [] },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: step.text },
      { type: "text-end", id: "t" },
      { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
    ];
  }
  return [
    { type: "stream-start", warnings: [] },
    ...step.toolCalls.map((call, i): LanguageModelV4StreamPart => ({
      type: "tool-call",
      toolCallId: `call-${callIndex}-${i}`,
      toolName: call.name,
      input: JSON.stringify(call.input),
    })),
    { type: "finish", usage, finishReason: { unified: "tool-calls", raw: "tool_calls" } },
  ];
}

export function scriptedModel(steps: ScriptedStep[]) {
  let call = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[Math.min(call, steps.length - 1)];
      const parts = streamFor(step, call);
      call++;
      return { stream: convertArrayToReadableStream(parts) };
    },
  });
}
