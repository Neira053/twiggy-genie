/**
 * POST /api/chat: one Genie turn, streamed to the browser (AI SDK UI message stream).
 * Needs the signed-in web session; the conversation itself is kept by the client.
 */
import { convertToModelMessages, validateUIMessages, type UIMessage } from "ai";
import { z } from "zod";
import { authenticate } from "@/lib/auth/context";
import { CommerceError } from "@/lib/errors";
import { errorResponse, parseBody } from "@/lib/http";
import { runGenieTurn } from "@/lib/genie/agent";
import { genieConfigured } from "@/lib/genie/model";
import { assertGenieRateLimit } from "@/lib/genie/rate-limit";

export const maxDuration = 60;

/** A long chat is cut to its most recent messages; the cart and orders live on the server anyway. */
const MAX_MESSAGES = 40;
const MAX_USER_MESSAGE_CHARS = 2000;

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
    if (!ctx || ctx.via !== "session") {
      throw new CommerceError("UNAUTHORIZED", "Sign in to chat with Genie.");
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

    const result = await runGenieTurn({
      user: ctx.user,
      messages: await convertToModelMessages(uiMessages),
      baseUrl: process.env.APP_URL ?? new URL(req.url).origin,
      abortSignal: req.signal,
    });
    return result.toUIMessageStreamResponse({
      onError: () => "Genie hit a problem. Please try again.",
    });
  } catch (err) {
    return errorResponse(err);
  }
}
