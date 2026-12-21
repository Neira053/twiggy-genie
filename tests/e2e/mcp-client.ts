/** Connects real MCP clients (current SDK v2 and the 2025-era SDK v1) to the server under test. */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Client as LegacyClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as LegacyTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { BASE_URL } from "./client";

const mcpUrl = () => new URL(`${BASE_URL}/mcp`);
const authHeaders = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

export async function connect(token: string) {
  const client = new Client({ name: "twiggy-e2e", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl(), { requestInit: authHeaders(token) }));
  return client;
}

export async function connectLegacy(token: string) {
  const client = new LegacyClient({ name: "twiggy-e2e-legacy", version: "1.0.0" });
  await client.connect(new LegacyTransport(mcpUrl(), { requestInit: authHeaders(token) }));
  return client;
}

type ToolResult = { isError?: boolean; structuredContent?: unknown; content?: unknown };

function parseJson(text: string | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // e.g. the SDK's plain-text "Input validation error: ..." results
  }
}

/** Calls a tool and returns its data, or its error code/text when isError is set. */
export async function call(client: { callTool: (p: never) => Promise<unknown> }, name: string, args = {}) {
  const result = (await client.callTool({ name, arguments: args } as never)) as ToolResult;
  const text = (result.content as { type: string; text: string }[] | undefined)?.find((c) => c.type === "text")?.text;
  const parsed = parseJson(text) as { error?: { code?: string } } | undefined;
  return {
    isError: result.isError === true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: (result.structuredContent ?? parsed) as any,
    errorCode: result.isError ? parsed?.error?.code : undefined,
    text: text ?? "",
  };
}
