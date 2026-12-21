/**
 * One Genie turn: connect to Twiggy's own MCP server as the user, give the model
 * those tools (with place_order behind the confirmation gate), and stream the reply.
 *
 * Genie is just another MCP client: it gets a bearer token that lives for this
 * turn only, so it has exactly the rights any other assistant would have.
 * Used by the chat route (streamed to the browser) and by the eval script.
 */
import { createMCPClient } from "@ai-sdk/mcp";
import { google } from "@ai-sdk/google";
import { isStepCount, streamText, type LanguageModel, type ModelMessage } from "ai";
import type { User } from "@/db/schema";
import { issueToken, revokeToken } from "@/lib/auth/tokens";
import { withConfirmationGate } from "./gated-tools";
import { buildSystemPrompt } from "./prompt";

/** Long enough for search -> menu -> several cart edits -> preview in one turn. */
const MAX_STEPS = 10;
const TURN_TOKEN_TTL_SECONDS = 600;

// Default Gemini model; override with GENIE_MODEL.
export const DEFAULT_GENIE_MODEL = "gemini-3.5-flash";

export function genieModel(): LanguageModel {
  return google(process.env.GENIE_MODEL || DEFAULT_GENIE_MODEL);
}

export type GenieTurnOptions = {
  user: User;
  messages: ModelMessage[];
  /** Where Twiggy's MCP server is, e.g. https://twiggy.vercel.app */
  baseUrl: string;
  model?: LanguageModel;
  abortSignal?: AbortSignal;
  /** How to reach the MCP server; defaults to the global fetch. Tests pass the route handler here. */
  mcpFetch?: typeof fetch;
};

export async function runGenieTurn({ user, messages, baseUrl, model, abortSignal, mcpFetch }: GenieTurnOptions) {
  const token = await issueToken(user.id, "genie", TURN_TOKEN_TTL_SECONDS);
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
    const tools = withConfirmationGate(await mcp.tools());
    return streamText({
      model: model ?? genieModel(),
      system: buildSystemPrompt(user, mcp.instructions),
      messages,
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      abortSignal,
      onFinish: cleanup,
      onError: cleanup,
      onAbort: cleanup,
    });
  } catch (err) {
    await cleanup();
    throw err;
  }
}
