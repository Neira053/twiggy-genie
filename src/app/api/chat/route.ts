/**
 * POST /api/chat: one Genie turn, streamed as an AI SDK UI message stream.
 * Works with the web session (the Genie site) or a Twiggy bearer token (the eval
 * script). The conversation itself is kept by the client. The finished reply
 * carries usage metadata: model, steps, tokens and the gateway's cost.
 */
import { convertToModelMessages, validateUIMessages, type UIMessage } from "ai";
import { z } from "zod";
import { authenticate } from "@/lib/auth/context";
import { CommerceError } from "@/lib/errors";
import { errorResponse, parseBody } from "@/lib/http";
import { runGenieTurn } from "@/lib/genie/agent";
import { genieConfigured, genieModelId } from "@/lib/genie/model";
import { genieTurnErrorText } from "@/lib/genie/turn-error";
import { assertGenieRateLimit } from "@/lib/genie/rate-limit";
import { createUsageTracker } from "@/lib/genie/usage";
import { MAX_MESSAGE_CHARS } from "@/components/genie/chat-state";

export const maxDuration = 60;

/** A long chat is cut to its most recent messages; the cart and orders live on the server anyway. */
const MAX_MESSAGES = 40;
const MAX_USER_MESSAGE_CHARS = MAX_MESSAGE_CHARS; // the web message box stops at the same length

const ChatBody = z.object({ messages: z.array(z.unknown()).min(1) });

/** The newest message must be the user's, and not absurdly long. */
function assertValidLastMessage(messages: UIMessage[]) {
  const last = messages.at(-1);
  if (last?.role !== "user") throw new CommerceError("VALIDATION_ERROR", "The last message must be from the user.");
  const text = last.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  if (text.length > MAX_USER_MESSAGE_CHARS) {
    throw new CommerceError("VALIDATION_ERROR", `Messages can be at most ${MAX_USER_MESSAGE_CHARS} characters.`);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await authenticate(req);
    // Genie's own per-turn token can't start another Genie turn.
    if (!ctx || (ctx.via === "bearer" && ctx.tokenLabel === "genie")) {
      throw new CommerceError("UNAUTHORIZED", "Please sign in again to chat with Genie.");
    }

    const { messages } = await parseBody(req, ChatBody);
    const uiMessages = await validateUIMessages({ messages: messages.slice(-MAX_MESSAGES) }).catch(() => {
      throw new CommerceError("VALIDATION_ERROR", "Malformed chat messages.");
    });
    assertValidLastMessage(uiMessages);

    if (!genieConfigured()) {
      throw new CommerceError(
        "SERVICE_UNAVAILABLE",
        "Genie has no model access here: deploy on Vercel (AI Gateway) or set AI_GATEWAY_API_KEY.",
      );
    }
    await assertGenieRateLimit(ctx.user.id);

    const usage = createUsageTracker(genieModelId());
    const result = await runGenieTurn({
      user: ctx.user,
      messages: await convertToModelMessages(uiMessages),
      baseUrl: process.env.APP_URL ?? new URL(req.url).origin,
      abortSignal: req.signal,
      onStepEnd: usage.recordStep,
    });
    return result.toUIMessageStreamResponse({
      messageMetadata: ({ part }) => (part.type === "finish" ? { usage: usage.summary(part.totalUsage) } : undefined),
      onError: genieTurnErrorText, // agent.ts logs the cause; this is what the chat shows
    });
  } catch (err) {
    return errorResponse(err);
  }
}
