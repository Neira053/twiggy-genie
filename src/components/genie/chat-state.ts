import { getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import { isAffirmative } from "@/lib/genie/confirmation";
import { isToolError, readableToolOutput } from "./tool-output";

/** The longest message /api/chat accepts; the message box stops there. */
export const MAX_MESSAGE_CHARS = 2000;

/**
 * True when Genie is waiting for a "yes": its latest preview still stands (no cart
 * change or order since) and you've only said yes since it. Mirrors the server's
 * gate, so the buttons also show for the second "yes" above ₹2,000, and never when
 * a tap would be refused.
 */
export function awaitingConfirmation(messages: UIMessage[]): boolean {
  if (messages.at(-1)?.role !== "assistant") return false;
  let previewAt = -1;
  messages.forEach((m, i) => {
    for (const p of m.parts) {
      if (!isToolUIPart(p) || p.state !== "output-available" || isToolError(p.output)) continue;
      const name = getToolOrDynamicToolName(p);
      if (name === "preview_order") previewAt = i;
      else if (name === "add_to_cart" || name === "place_order" || name === "cancel_order") previewAt = -1;
    }
  });
  if (previewAt === -1) return false;
  return messages
    .slice(previewAt + 1)
    .filter((m) => m.role === "user")
    .every((m) => isAffirmative(m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ")));
}

/** The order Genie placed most recently in this chat, if any: the one to track live. */
export function placedOrderId(messages: UIMessage[]): string | null {
  for (const m of [...messages].reverse()) {
    for (const p of [...m.parts].reverse()) {
      if (!isToolUIPart(p) || getToolOrDynamicToolName(p) !== "place_order") continue;
      if (p.state !== "output-available" || isToolError(p.output)) continue;
      const id = (readableToolOutput(p.output) as { order_id?: unknown } | null)?.order_id;
      if (typeof id === "string") return id;
    }
  }
  return null;
}

/** All the words of one reply, for reading it aloud (tool cards are left out). */
export function replyText(message: UIMessage): string {
  return message.parts
    .map((p) => (p.type === "text" ? p.text.trim() : ""))
    .filter(Boolean)
    .join(" ");
}

const DEFAULT_CHAT_ERROR = "Genie couldn't answer that. Your cart is unchanged.";

/** Shown when a reply ends early without you pressing stop (the server's time limit). */
export const CUT_SHORT_TEXT =
  "Genie took too long to answer. Please try again; your order panel shows what's in your cart.";

/**
 * What to tell you when a chat request fails. The chat transport puts the server's
 * response body in the error message; when that is a Twiggy error, its message
 * ("You're sending messages too quickly...") says more than a generic line.
 */
export function chatErrorText(error: Error | undefined): string {
  try {
    const message = (JSON.parse(error?.message ?? "") as { error?: { message?: unknown } }).error?.message;
    if (typeof message === "string" && message.trim()) return message;
  } catch {
    // not a JSON body (network failure, stream error): fall through
  }
  return DEFAULT_CHAT_ERROR;
}
