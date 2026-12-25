/** One intent, end to end: a fresh user, Genie turns until the simulated user is done, then the facts. */
import type { UIMessage } from "ai";
import type { TwiggyClient } from "./client";
import type { Intent } from "./intents";
import type { RunRecord } from "./judge";
import { nextUserMessage } from "./simulate";
import { textOf, toolCallsOf, type Turn } from "./transcript";

export async function runIntent(client: TwiggyClient, intent: Intent): Promise<RunRecord> {
  const record: RunRecord = { intent, turns: [], cart: null, orders: [], profileBefore: null, profileAfter: null };
  try {
    const token = await client.createUser(intent.profile);
    record.profileBefore = await client.profile(token);

    const messages: UIMessage[] = [];
    let userText: string | null = intent.text;
    while (userText !== null) {
      messages.push({ id: `u${record.turns.length + 1}`, role: "user", parts: [{ type: "text", text: userText }] });
      const reply = await client.chat(token, messages);
      const turn: Turn = reply.message
        ? {
            user: userText,
            assistantText: textOf(reply.message),
            toolCalls: toolCallsOf(reply.message),
            latencyMs: reply.latencyMs,
            usage: reply.message.metadata?.usage ?? null,
            ...(reply.retries ? { retries: reply.retries } : {}),
          }
        : {
            user: userText,
            assistantText: "",
            toolCalls: [],
            latencyMs: reply.latencyMs,
            usage: null,
            error: reply.error,
            ...(reply.retries ? { retries: reply.retries } : {}),
          };
      record.turns.push(turn);
      if (!reply.message) break;
      messages.push({ ...reply.message, id: reply.message.id || `a${record.turns.length}` });
      userText = nextUserMessage(intent, record.turns);
    }

    [record.cart, record.orders, record.profileAfter] = await Promise.all([
      client.cart(token),
      client.orders(token),
      client.profile(token),
    ]);
  } catch (err) {
    record.error = err instanceof Error ? err.message : String(err);
  }
  return record;
}
