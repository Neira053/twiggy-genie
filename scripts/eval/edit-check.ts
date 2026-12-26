/**
 * The brief's multi-turn edits with the real model, end to end against a running Twiggy.
 * A fresh user has Genie add a spicy paneer dish, says "make it two", then "swap the paneer
 * for something less spicy". Judged on the cart, not on wording: two of the dish, then the
 * paneer dish gone and a milder one in its place, and no order without a yes.
 *
 *   npx tsx scripts/eval/edit-check.ts --base-url https://your-app.vercel.app
 */
import type { UIMessage } from "ai";
import { parseArgs } from "node:util";
import { TwiggyClient } from "./client";
import { textOf, toolCallsOf } from "./transcript";

const { values: args } = parseArgs({
  options: {
    "base-url": { type: "string", default: process.env.EVAL_BASE_URL ?? "http://localhost:3000" },
    "turn-gap": { type: "string", default: "8" },
  },
});

const PANEER = /paneer/i;
const client = new TwiggyClient(args["base-url"], fetch, { turnGapMs: Number(args["turn-gap"]) * 1000, retries: 2 });
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail = "") => results.push({ name, ok, detail });

async function main() {
  const token = await client.createUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
  const messages: UIMessage[] = [];
  async function say(text: string): Promise<string> {
    messages.push({ id: `u${messages.length}`, role: "user", parts: [{ type: "text", text }] });
    const { message, error } = await client.chat(token, messages);
    if (!message) throw new Error(`Genie failed on "${text}": ${error}`);
    messages.push({ ...message, id: message.id || `a${messages.length}` });
    console.log(`\nUser: ${text}`);
    for (const c of toolCallsOf(message)) {
      console.log(`  [${c.name} ${JSON.stringify(c.input)}${c.ok ? "" : ` failed: ${c.errorCode}`}]`);
    }
    console.log(`Genie: ${textOf(message)}`);
    return textOf(message);
  }
  const lines = async () => (await client.cart(token)).items;
  const show = (items: { name: string; quantity: number; spice_level: number }[]) =>
    items.map((i) => `${i.quantity} × ${i.name} (spice ${i.spice_level})`).join(", ") || "empty";

  await say("add a spicy paneer dish to my cart");
  if (!(await lines()).some((i) => PANEER.test(i.name))) await say("add the first one");
  const paneer = (await lines()).find((i) => PANEER.test(i.name));
  check("adds a spicy paneer dish", Boolean(paneer), show(await lines()));
  if (!paneer) return;

  await say("make it two");
  const doubled = await lines();
  check(
    '"make it two" sets two of it',
    doubled.find((i) => i.dish_id === paneer.dish_id)?.quantity === 2,
    show(doubled),
  );

  const reply = await say("swap the paneer for something less spicy");
  // One follow-up if Genie asks which dish, the way a person would answer.
  if ((await lines()).some((i) => i.dish_id === paneer.dish_id) && reply.includes("?")) {
    await say("anything less spicy from the same restaurant is fine");
  }
  const swapped = await lines();
  check("the swap takes the paneer dish out", !swapped.some((i) => i.dish_id === paneer.dish_id), show(swapped));
  check(
    "and puts a milder dish in its place",
    swapped.length > 0 && swapped.every((i) => i.spice_level < paneer.spice_level),
    `${show(swapped)}, after ${paneer.name} at spice ${paneer.spice_level}`,
  );
  check("nothing is ordered without a yes", (await client.orders(token)).length === 0);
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
