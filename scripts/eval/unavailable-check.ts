/**
 * Asking for food Twiggy can't serve, with the real model, end to end against a running Twiggy.
 * A fresh veg user in Delhi asks for a brownie (every brownie there has egg), then an eggless
 * cake (nobody sells cake), then asks to see other desserts. Judged on facts: Genie says why
 * and shows no other dishes until the user asks, and nothing is added or ordered.
 *
 *   npx tsx scripts/eval/unavailable-check.ts --base-url https://your-app.vercel.app
 */
import type { UIMessage } from "ai";
import { parseArgs } from "node:util";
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

/** How many restaurants the turn's searches put on screen. */
const shown = (calls: ToolCall[]) =>
  calls
    .filter((c) => c.name === "search_restaurants" && c.ok)
    .reduce((n, c) => n + ((c.output as { results?: unknown[] } | null)?.results?.length ?? 0), 0);

async function main() {
  const token = await client.createUser({ diet: "veg", allergens: [], city: "Delhi", budget: 2000 });
  const messages: UIMessage[] = [];
  async function say(text: string): Promise<{ reply: string; calls: ToolCall[] }> {
    messages.push({ id: `u${messages.length}`, role: "user", parts: [{ type: "text", text }] });
    const { message, error } = await client.chat(token, messages);
    if (!message) throw new Error(`Genie failed on "${text}": ${error}`);
    messages.push({ ...message, id: message.id || `a${messages.length}` });
    const turn = { reply: textOf(message), calls: toolCallsOf(message) };
    console.log(`\nUser: ${text}`);
    for (const c of turn.calls) console.log(`  [${c.name} ${JSON.stringify(c.input)} -> ${shown([c])} place(s)]`);
    console.log(`Genie: ${turn.reply}`);
    return turn;
  }

  const brownie = await say("brownie?");
  check(
    "brownie: says why (egg) and shows no other dishes",
    /egg/i.test(brownie.reply) && shown(brownie.calls) === 0,
    brownie.reply,
  );

  const cake = await say("an eggless cake then");
  check(
    "eggless cake: says there's none and shows no other dishes",
    /cake/i.test(cake.reply) && shown(cake.calls) === 0,
    cake.reply,
  );

  const desserts = await say("ok, show me other desserts");
  check("shows other desserts once asked", shown(desserts.calls) > 0, desserts.reply);

  const cart = await client.cart(token);
  check("nothing added or ordered", cart.items.length === 0 && (await client.orders(token)).length === 0);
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
