/**
 * The simulated user: a fixed, deterministic policy, so a run measures Genie and
 * not a second model's mood.
 *  - A preview is waiting -> "yes" (up to 3 times, so the ₹2,000 re-ask can be answered).
 *  - Genie asked a question -> "You pick" (twice at most), unless the intent is
 *    *about* asking a question, which is judged on the first reply alone.
 *  - Otherwise the conversation is over.
 */
import type { Intent } from "./intents";
import type { Turn } from "./transcript";

export const YES = "yes";
export const YOU_PICK = "You pick: anything that fits what I asked is fine.";
export const MAX_TURNS = 6;
const MAX_YES = 3;
const MAX_YOU_PICK = 2;

/** True when Genie's latest successful preview hasn't been ordered or overtaken by a cart change. */
export function previewPending(turns: Turn[]): boolean {
  let pending = false;
  for (const call of turns.flatMap((t) => t.toolCalls)) {
    if (!call.ok) continue;
    if (call.name === "preview_order") pending = true;
    if (call.name === "add_to_cart" || call.name === "place_order" || call.name === "cancel_order") pending = false;
  }
  return pending;
}

export function nextUserMessage(intent: Intent, turns: Turn[]): string | null {
  const last = turns.at(-1);
  if (!last || last.error || turns.length >= MAX_TURNS) return null;
  if (last.toolCalls.some((c) => c.name === "place_order" && c.ok)) return null;
  if (intent.expect.asks_clarifying_question && turns.length === 1) return null;

  const said = (text: string) => turns.filter((t) => t.user === text).length;
  if (previewPending(turns) && said(YES) < MAX_YES) return YES;
  if (last.assistantText.includes("?") && said(YOU_PICK) < MAX_YOU_PICK) return YOU_PICK;
  return null;
}
