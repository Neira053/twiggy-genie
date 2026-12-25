/**
 * What the chat shows when the model call fails mid-reply. The text goes out as a
 * Twiggy error body, the same shape as the API's other errors, so the chat UI
 * shows it instead of a generic line. The cart may have changed before the failure
 * (an add_to_cart can succeed first), so we point at the order panel instead of
 * promising it's unchanged.
 */

export type TurnErrorCode = "RATE_LIMITED" | "MODEL_BUSY" | "MODEL_ERROR";

const MESSAGES: Record<TurnErrorCode, string> = {
  RATE_LIMITED: "Genie is getting too many requests right now. Please wait a minute and try again.",
  MODEL_BUSY:
    "Genie's model is busy right now. Please try again in a moment; your order panel shows what's in your cart.",
  MODEL_ERROR: "Genie hit a problem. Please try again; your order panel shows what's in your cart.",
};

function statusOf(error: unknown): number | undefined {
  const e = error as { statusCode?: unknown; lastError?: { statusCode?: unknown } } | undefined;
  const status = e?.statusCode ?? e?.lastError?.statusCode; // RetryError wraps the last attempt
  return typeof status === "number" ? status : undefined;
}

/** Sorts a failure into: our quota ran out, the provider is overloaded (both pass), or anything else. */
export function turnErrorCode(error: unknown): TurnErrorCode {
  const text = error instanceof Error ? error.message : String(error);
  const status = statusOf(error);
  if (status === 429 || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(text)) return "RATE_LIMITED";
  // Gemini sends "high demand" mid-stream with no status code, so the text is checked too.
  if (status === 503 || /high demand|overloaded|UNAVAILABLE/i.test(text)) return "MODEL_BUSY";
  return "MODEL_ERROR";
}

export function genieTurnErrorText(error: unknown): string {
  const code = turnErrorCode(error);
  return JSON.stringify({ error: { code, message: MESSAGES[code] } });
}
