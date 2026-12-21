/** Helpers for showing MCP tool results (CallToolResult objects) in the UI. */

type CallToolResultLike = {
  isError?: boolean;
  structuredContent?: unknown;
  content?: { type: string; text?: string }[];
};

/** The useful data inside a tool result: structuredContent, else the parsed text block. */
export function readableToolOutput(output: unknown): unknown {
  const result = output as CallToolResultLike | undefined;
  if (result?.structuredContent) return result.structuredContent;
  const text = result?.content?.find((c) => c.type === "text")?.text;
  if (!text) return output;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** MCP tool errors arrive as normal results with isError: true. */
export function isToolError(output: unknown): boolean {
  return (output as CallToolResultLike | undefined)?.isError === true;
}
