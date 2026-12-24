/**
 * What the chat shows when the model call fails mid-reply. The text goes out as a
 * Twiggy error body, the same shape as the API's other errors, so the chat UI
 * shows it instead of a generic line. The cart may have changed before the failure
 * (an add_to_cart can succeed first), so we point at the order panel instead of
 * promising it's unchanged.
 */

function statusOf(error: unknown): number | undefined {
  const e = error as { statusCode?: unknown; lastError?: { statusCode?: unknown } } | undefined;
  const status = e?.statusCode ?? e?.lastError?.statusCode; // RetryError wraps the last attempt
  return typeof status === "number" ? status : undefined;
}

export function isRateLimited(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return statusOf(error) === 429 || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(text);
}

export function genieTurnErrorText(error: unknown): string {
  const message = isRateLimited(error)
    ? "Genie is getting too many requests right now. Please wait a minute and try again."
    : "Genie hit a problem. Please try again; your order panel shows what's in your cart.";
  return JSON.stringify({ error: { code: isRateLimited(error) ? "RATE_LIMITED" : "MODEL_ERROR", message } });
}
