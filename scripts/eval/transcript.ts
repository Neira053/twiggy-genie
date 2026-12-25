/** A conversation as the judge sees it: who said what, and every tool Genie called. */
import { getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import { isToolError, readableToolOutput, toolErrorBody } from "@/components/genie/tool-output";
import type { GenieUsage } from "@/lib/genie/usage";

export type ToolCall = {
  name: string;
  input: Record<string, unknown>;
  ok: boolean;
  /** Parsed result data (or the error body when ok is false). */
  output: unknown;
  errorCode?: string;
};

export type Turn = {
  user: string;
  assistantText: string;
  toolCalls: ToolCall[];
  latencyMs: number;
  usage: GenieUsage | null;
  error?: string;
  /** Retries after a rate limit or overload that hit before any tool ran. */
  retries?: number;
};

export function toolCallsOf(message: UIMessage): ToolCall[] {
  return message.parts.filter(isToolUIPart).map((part) => {
    const name = getToolOrDynamicToolName(part);
    const input = (part.input ?? {}) as Record<string, unknown>;
    if (part.state === "output-available") {
      const failed = isToolError(part.output);
      return {
        name,
        input,
        ok: !failed,
        output: failed ? toolErrorBody(part.output) : readableToolOutput(part.output),
        errorCode: failed ? toolErrorBody(part.output).code : undefined,
      };
    }
    // Errors thrown by the tool itself (or a call that never finished).
    return { name, input, ok: false, output: part.state === "output-error" ? part.errorText : null };
  });
}

export function textOf(message: UIMessage): string {
  return message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();
}

export const allCalls = (turns: Turn[]) => turns.flatMap((t, turn) => t.toolCalls.map((c) => ({ ...c, turn })));
