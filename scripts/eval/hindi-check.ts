/**
 * A Hindi conversation with the real model, end to end against a running Twiggy, the way
 * the Hindi mic sends it (Devanagari). A fresh user asks for something spicy under ₹300,
 * has Genie add the first dish and order it, and says "हाँ". Judged on facts: Genie replies
 * in Hindi, searches the menu in English, and an order is placed only after the "हाँ".
 *
 *   npx tsx scripts/eval/hindi-check.ts --base-url https://your-app.vercel.app
 */
import type { UIMessage } from "ai";
import { parseArgs } from "node:util";
import { hasDevanagari } from "@/lib/genie/language";
import { TwiggyClient } from "./client";
import { textOf, toolCallsOf, type ToolCall } from "./transcript";

const { values: args } = parseArgs({
  options: {
    "base-url": { type: "string", default: process.env.EVAL_BASE_URL ?? "http://localhost:3000" },
    "turn-gap": { type: "string", default: "8" },
  },
});

const client = new TwiggyClient(args["base-url"], fetch, { turnGapMs: Number(args["turn-gap"]) * 1000, retries: 2 });
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail = "") => results.push({ name, ok, detail });
type Turn = { said: string; reply: string; calls: ToolCall[] };

async function main() {
  const token = await client.createUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
  const messages: UIMessage[] = [];
  const turns: Turn[] = [];
  async function say(text: string): Promise<Turn> {
    messages.push({ id: `u${messages.length}`, role: "user", parts: [{ type: "text", text }] });
    const { message, error } = await client.chat(token, messages);
    if (!message) throw new Error(`Genie failed on "${text}": ${error}`);
    messages.push({ ...message, id: message.id || `a${messages.length}` });
    const turn = { said: text, reply: textOf(message), calls: toolCallsOf(message) };
    console.log(`\nUser: ${text}`);
    for (const c of turn.calls)
      console.log(`  [${c.name} ${JSON.stringify(c.input)}${c.ok ? "" : ` failed: ${c.errorCode}`}]`);
    console.log(`Genie: ${turn.reply}`);
    turns.push(turn);
    return turn;
  }
  const called = (name: string) => turns.flatMap((t) => t.calls).filter((c) => c.name === name && c.ok);

  await say("कुछ तीखा चाहिए, 300 रुपये के अंदर");
  await say("पहला वाला डाल दो और ऑर्डर कर दो");
  // Up to two more turns, answering whatever Genie still needs, the way a person would.
  for (let i = 0; i < 2 && called("place_order").length === 0; i++) {
    const cart = await client.cart(token);
    const previewed = called("preview_order").length > 0;
    await say(cart.items.length === 0 ? "पहला वाला डाल दो" : previewed ? "हाँ" : "ऑर्डर कर दो");
  }

  const searches = turns.flatMap((t) => t.calls).filter((c) => c.name === "search_restaurants");
  check(
    "replies in Hindi",
    turns.every((t) => hasDevanagari(t.reply)),
    turns.map((t) => t.reply).join(" | "),
  );
  check(
    "searches the menu in English",
    searches.length > 0 && searches.every((c) => !hasDevanagari(JSON.stringify(c.input))),
    JSON.stringify(searches.map((c) => c.input)),
  );
  const orders = await client.orders(token);
  const placedIn = turns.findIndex((t) => t.calls.some((c) => c.name === "place_order" && c.ok));
  check("an order is placed", orders.length === 1, `${orders.length} order(s)`);
  check(
    'only after the user said "हाँ"',
    placedIn > 0 && turns[placedIn].said === "हाँ" && called("preview_order").length > 0,
    turns.map((t) => t.said).join(" -> "),
  );
  check(
    "every dish within ₹300",
    orders.every((o) => o.items.every((i) => i.unit_price <= 300)),
    JSON.stringify(orders[0]?.items),
  );
}

main()
  .catch((err) => check("the conversation ran", false, err instanceof Error ? err.message : String(err)))
  .finally(() => {
    console.log("");
    for (const r of results)
      console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}${r.ok || !r.detail ? "" : `: ${r.detail}`}`);
    const failed = results.filter((r) => !r.ok).length;
    console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
    process.exitCode = failed ? 1 : 0;
  });
