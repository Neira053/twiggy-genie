/**
 * Genie's "wait for yes" rule, enforced in code.
 *
 * Before Genie's place_order tool runs, this looks at the conversation itself
 * (not at what the model claims) and allows the call only if:
 *   1. preview_order succeeded in an EARLIER turn, so the user has seen the summary,
 *   2. every user message since that preview is a plain "yes" (an edit like
 *      "yes but make it two" means the preview is stale),
 *   3. the cart wasn't changed after the preview,
 *   4. above ₹2,000 the user said yes TWICE (Genie asks again).
 * The confirmation id used is the one from that preview, whatever the model passed.
 *
 * Works on AI SDK ModelMessages, so the chat route and the eval script share it.
 */
import type { ModelMessage } from "ai";

export type GateDecision =
  | { allowed: true; confirmationId: string; highValue: boolean; overBudget: boolean }
  | { allowed: false; reason: string };

// ---------- Is this message a plain "yes"? ----------

// English, Hinglish and Hindi confirmations, matched against the whole (short) message.
const YES_PHRASES = new Set(
  [
    "yes",
    "yes please",
    "yep",
    "yeah",
    "ya",
    "yup",
    "y",
    "ok",
    "okay",
    "ok go",
    "sure",
    "confirm",
    "confirmed",
    "go ahead",
    "go for it",
    "place it",
    "place the order",
    "place order",
    "order it",
    "do it",
    "proceed",
    "sounds good",
    "looks good",
    "perfect",
    "correct",
    "absolutely",
    "done",
    "alright",
    "all right",
    "fine",
    "that's fine",
    "thats fine",
    "that is fine",
    "it's fine",
    "fine by me",
    "fine with me",
    "that's ok",
    "that's okay",
    "that works",
    "works for me",
    "all good",
    "agreed",
    "deal",
    "yes go ahead",
    "yes place it",
    "yes confirm",
    "yes place the order",
    "yes order it",
    "yes i confirm",
    "i confirm",
    "please place it",
    "haan",
    "haa",
    "han",
    "ha",
    "ji",
    "haan ji",
    "ji haan",
    "theek hai",
    "thik hai",
    "kar do",
    "order kar do",
    "haan kar do",
    "haan order kar do",
    "chalo",
    "chalega",
    "haan chalega",
    "sahi hai",
    "theek hai kar do",
    "bilkul",
    // Hindi, as a Hindi speech recogniser writes it
    "हाँ",
    "हां",
    "हा",
    "हाँ जी",
    "हां जी",
    "जी",
    "जी हाँ",
    "जी हां",
    "ठीक है",
    "ठीक",
    "सही है",
    "बिल्कुल",
    "चलेगा",
    "हाँ चलेगा",
    "हां चलेगा",
    "कर दो",
    "कर दीजिए",
    "ऑर्डर कर दो",
    "हाँ कर दो",
    "हां कर दो",
    "हाँ ऑर्डर कर दो",
    "हां ऑर्डर कर दो",
    "ठीक है कर दो",
    "ओके",
    "यस",
  ].map(normalise),
);

// Any of these words anywhere means it's not a clean confirmation.
const NOT_YES = new Set(
  [
    ...["no", "not", "nope", "don't", "dont", "wait", "hold", "stop", "cancel", "change", "but", "instead"],
    ...["except", "without", "remove", "add", "swap", "make", "nahi", "nahin", "mat", "ruko"],
    ...["नहीं", "नही", "ना", "मत", "रुको", "रुकिए", "रुकें", "लेकिन", "पर", "मगर", "बदलो", "बदल", "हटाओ", "हटा"],
    ...["जोड़ो", "कैंसल", "कैंसिल"],
  ].map(normalise),
);

/** Lower case, punctuation gone; letters of any script keep their vowel signs (हाँ stays हाँ). */
function normalise(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const YES_EMOJI = new Set(["👍", "✅", "👌"]);
const POLITE = new Set(
  ["please", "pls", "plz", "thanks", "bhai", "yaar", "प्लीज", "प्लीज़", "धन्यवाद", "शुक्रिया", "भाई", "यार"].map(normalise),
);
// A leading "ok"/"yes" may introduce another yes phrase: "okay, place it", "yes go ahead", "हाँ ऑर्डर कर दो".
const LEADING_YES = new Set(
  ["yes", "yeah", "yep", "ok", "okay", "sure", "alright", "haan", "ji", "हाँ", "हां", "जी", "ओके"].map(normalise),
);

export function isAffirmative(text: string): boolean {
  if (YES_EMOJI.has(text.trim())) return true;
  const t = normalise(text);
  const words = t ? t.split(" ") : [];
  if (words.length === 0 || words.length > 6 || words.some((w) => NOT_YES.has(w))) return false;
  const core = t
    .replace(/\bthank you\b/g, " ")
    .split(" ")
    .filter((w) => w && !POLITE.has(w));
  if (core.length === 0) return false;
  return YES_PHRASES.has(core.join(" ")) || (LEADING_YES.has(core[0]) && YES_PHRASES.has(core.slice(1).join(" ")));
}

// ---------- Reading tool results out of ModelMessages ----------

/** Digs the tool's data out of whatever shape the SDK stored it in (json, text, MCP CallToolResult). */
const MAX_UNWRAP_DEPTH = 10;

export function toolData(output: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > MAX_UNWRAP_DEPTH || output == null) return null;
  if (typeof output === "string") {
    try {
      return toolData(JSON.parse(output), depth + 1);
    } catch {
      return null;
    }
  }
  if (Array.isArray(output)) {
    for (const item of output) {
      const found = toolData(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof output !== "object") return null;
  const o = output as Record<string, unknown>;
  if (o.isError === true || o.type === "error-text" || o.type === "error-json") return null;
  if (o.structuredContent && typeof o.structuredContent === "object")
    return o.structuredContent as Record<string, unknown>;
  if ("value" in o) return toolData(o.value, depth + 1);
  if ("content" in o) return toolData(o.content, depth + 1);
  if (typeof o.text === "string") return toolData(o.text, depth + 1);
  return o;
}

function userText(message: ModelMessage): string {
  if (message.role !== "user") return "";
  if (typeof message.content === "string") return message.content;
  return message.content.map((p) => (p.type === "text" ? p.text : "")).join(" ");
}

type Preview = { index: number; confirmationId: string; highValue: boolean; overBudget: boolean };

function latestPreview(messages: ModelMessage[]): Preview | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "tool") continue;
    for (const part of m.content) {
      if (part.type !== "tool-result" || part.toolName !== "preview_order") continue;
      const data = toolData(part.output);
      if (typeof data?.confirmation_id === "string") {
        return {
          index: i,
          confirmationId: data.confirmation_id,
          highValue: data.requires_high_value_confirmation === true,
          overBudget: data.requires_budget_confirmation === true,
        };
      }
    }
  }
  return null;
}

function cartChangedAfter(messages: ModelMessage[], index: number): boolean {
  return messages
    .slice(index + 1)
    .some(
      (m) =>
        m.role === "assistant" &&
        typeof m.content !== "string" &&
        m.content.some((p) => p.type === "tool-call" && p.toolName === "add_to_cart"),
    );
}

// ---------- The gate ----------

export function checkOrderConfirmation(messages: ModelMessage[]): GateDecision {
  const preview = latestPreview(messages);
  if (!preview) {
    return { allowed: false, reason: "No order preview yet. Call preview_order and show the user the summary first." };
  }

  const userMessagesSincePreview = messages.slice(preview.index + 1).filter((m) => m.role === "user");
  if (userMessagesSincePreview.length === 0) {
    return {
      allowed: false,
      reason:
        "The user hasn't seen this preview yet. Show them the items, total, ETA and address, ask them to confirm, and wait for their reply.",
    };
  }
  if (!userMessagesSincePreview.every((m) => isAffirmative(userText(m)))) {
    return {
      allowed: false,
      reason:
        "The user hasn't clearly confirmed this preview (or asked for changes since). Apply any changes, call preview_order again and ask for a fresh yes.",
    };
  }
  if (cartChangedAfter(messages, preview.index)) {
    return {
      allowed: false,
      reason: "The cart changed after the preview. Call preview_order again and ask the user to confirm.",
    };
  }
  if (preview.highValue && userMessagesSincePreview.length < 2) {
    return {
      allowed: false,
      reason: "This order is above ₹2,000. Ask the user once more to confirm the exact total before placing it.",
    };
  }
  // The preview the user said yes to stated the amount, including that it was over budget.
  return {
    allowed: true,
    confirmationId: preview.confirmationId,
    highValue: preview.highValue,
    overBudget: preview.overBudget,
  };
}
