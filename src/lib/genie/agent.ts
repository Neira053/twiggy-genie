/**
 * One Genie turn: connect to Twiggy's own MCP server as the user, give the model
 * those tools (with place_order behind the confirmation gate), and stream the reply.
 *
 * Genie is just another MCP client: it gets a bearer token that lives for this
 * turn only, so it has exactly the rights any other assistant would have.
 * Used by the chat route (streamed to the browser) and by the eval script.
 */
import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type LanguageModel, type ModelMessage } from "ai";
import type { User } from "@/db/schema";
import { issueToken, revokeToken } from "@/lib/auth/tokens";
import { withConfirmationGate, withSearchGate } from "./gated-tools";
import { genieModel, genieModelRoute, genieProviderOptions } from "./model";
import { orderHistory } from "@/lib/commerce/history";
import { buildSystemPrompt } from "./prompt";

/** Long enough for search -> menu -> several cart edits -> preview in one turn. */
const MAX_STEPS = 10;
const TURN_TOKEN_TTL_SECONDS = 600;
/** The chat route may run 60 s; stop a little earlier so the stop is ours, and logged. */
const TURN_TIMEOUT_MS = 55_000;
/** A model call that hasn't started answering in this long is stuck. */
const FIRST_CHUNK_TIMEOUT_MS = 25_000;

export type GenieTurnOptions = {
  user: User;
  messages: ModelMessage[];
  /** Where Twiggy's MCP server is, e.g. https://twiggy.vercel.app */
  baseUrl: string;
  model?: LanguageModel;
  abortSignal?: AbortSignal;
  /** How to reach the MCP server; defaults to the global fetch. Tests pass the route handler here. */
  mcpFetch?: typeof fetch;
  /** Called after each model step (the chat route uses it to add up usage and cost). */
  onStepEnd?: (step: { providerMetadata?: Record<string, Record<string, unknown> | undefined> }) => void;
};

export async function runGenieTurn({
  user,
  messages,
  baseUrl,
  model,
  abortSignal,
  mcpFetch,
  onStepEnd,
}: GenieTurnOptions) {
  const [token, history] = await Promise.all([
    issueToken(user.id, "genie", TURN_TOKEN_TTL_SECONDS),
    orderHistory(user), // read fresh each turn, so an order placed a minute ago counts
  ]);
  const mcp = await createMCPClient({
    transport: {
      type: "http",
      url: `${baseUrl}/mcp`,
      headers: { Authorization: `Bearer ${token}` },
      ...(mcpFetch ? { fetch: mcpFetch } : {}),
    },
  });

  let closed = false;
  const cleanup = async () => {
    if (closed) return;
    closed = true;
    await mcp.close().catch(() => {});
    await revokeToken(token).catch(() => {});
  };

  try {
    const tools = withSearchGate(withConfirmationGate(await mcp.tools()));
    return streamText({
      model: model ?? genieModel(),
      system: buildSystemPrompt(user, mcp.instructions, new Date(), history),
      messages,
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      abortSignal,
      // Stop before the platform's 60 s limit kills the function silently.
      timeout: { totalMs: TURN_TIMEOUT_MS, firstChunkMs: FIRST_CHUNK_TIMEOUT_MS },
      ...(model ? {} : { providerOptions: genieProviderOptions() }),
      onStepEnd,
      onFinish: cleanup,
      // Replacing onError also replaces the SDK's default logging, so log here:
      // without it a model or key problem leaves nothing in the server logs.
      onError: async ({ error }) => {
        console.error(`Genie model call failed (${model ? "custom model" : genieModelRoute()}):`, error);
        await cleanup();
      },
      onAbort: async () => {
        if (!abortSignal?.aborted) console.warn("Genie turn stopped early: the model took too long.");
        await cleanup();
      },
    });
  } catch (err) {
    await cleanup();
    throw err;
  }
}
