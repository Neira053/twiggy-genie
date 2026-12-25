/**
 * A refund conversation with the real model, end to end against a running Twiggy.
 * A fresh user orders a dosa and an idli over REST, waits for the simulator to deliver,
 * then tells Genie something was missing, names the dish, asks where the refund is and
 * asks for the same refund again. Judged on facts (tool calls and the refunds Twiggy
 * recorded), not on wording; prints the conversation either way.
 *
 *   npx tsx scripts/eval/support-check.ts --base-url https://your-app.vercel.app
 */
import type { UIMessage } from "ai";
import { parseArgs } from "node:util";
import type { CartOutput, OrderOutput, PreviewOrderOutput, ViewTicketsOutput } from "@/lib/commerce/schemas";
import { TwiggyClient } from "./client";
import { textOf, toolCallsOf, type ToolCall } from "./transcript";

const { values: args } = parseArgs({
  options: {
    "base-url": { type: "string", default: process.env.EVAL_BASE_URL ?? "http://localhost:3000" },
    "turn-gap": { type: "string", default: "8" },
    "max-wait": { type: "string", default: "900" }, // seconds to wait for delivery
  },
});

const MISSING = { dish_id: "D0005", name: "Idli Sambar" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new TwiggyClient(args["base-url"], fetch, { turnGapMs: Number(args["turn-gap"]) * 1000, retries: 2 });
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail = "") => results.push({ name, ok, detail });

async function deliveredOrder(token: string): Promise<OrderOutput> {
  for (const dish_id of ["D0001", MISSING.dish_id])
    await client.post<CartOutput>("/api/cart/items", token, { dish_id });
  const preview = await client.post<PreviewOrderOutput>("/api/orders/preview", token);
  const placed = await client.post<OrderOutput>("/api/orders", token, { confirmation_id: preview.confirmation_id });
  console.log(`Placed ${placed.order_id}: ${placed.items.map((i) => i.name).join(", ")}, ₹${placed.total}`);
  const deadline = Date.now() + Number(args["max-wait"]) * 1000;
  for (let last = ""; Date.now() < deadline; await sleep(15_000)) {
    const order = await client.get<OrderOutput>(`/api/orders/${placed.order_id}`, token);
    if (order.status !== last) console.log(`  ${new Date().toISOString().slice(11, 19)} ${(last = order.status)}`);
    if (order.status === "DELIVERED") return order;
  }
  throw new Error("the order wasn't delivered in time");
}

async function main() {
  const token = await client.createUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
  const order = await deliveredOrder(token);
  const refunds = async () =>
    (await client.get<ViewTicketsOutput>("/api/support/tickets", token)).tickets.flatMap((t) =>
      t.refund ? [t.refund] : [],
    );

  const messages: UIMessage[] = [];
  async function say(text: string): Promise<{ reply: string; calls: ToolCall[] }> {
    messages.push({ id: `u${messages.length}`, role: "user", parts: [{ type: "text", text }] });
    const { message, error } = await client.chat(token, messages);
    if (!message) throw new Error(`Genie failed on "${text}": ${error}`);
    messages.push({ ...message, id: message.id || `a${messages.length}` });
    const reply = textOf(message);
    const calls = toolCallsOf(message);
    console.log(`\nUser: ${text}`);
    for (const c of calls) console.log(`  [${c.name}${c.ok ? "" : ` failed: ${c.errorCode ?? "error"}`}]`);
    console.log(`Genie: ${reply}`);
    return { reply, calls };
  }

  const asked = await say("something was missing from my order");
  check("asks which dish before refunding anything", asked.reply.includes("?") && (await refunds()).length === 0);

  const named = await say(`the ${MISSING.name.toLowerCase()} wasn't in the bag`);
  const price = order.items.find((i) => i.dish_id === MISSING.dish_id)!.unit_price;
  const [refund] = await refunds();
  check(
    `refunds the ${MISSING.name} alone, at the price paid`,
    refund?.amount === price && refund.lines.every((l) => l.dish_id === MISSING.dish_id),
    JSON.stringify(refund?.lines ?? []),
  );
  check("says the amount", named.reply.includes(String(price)), named.reply);

  const where = await say("where's my refund?");
  check(
    "looks it up with view_tickets",
    where.calls.some((c) => c.name === "view_tickets" && c.ok),
  );
  check("and says where it is", where.reply.includes(String(price)), where.reply);

  await say(`please refund the ${MISSING.name.toLowerCase()} again`);
  const after = await refunds();
  check("never refunds it twice", after.reduce((sum, r) => sum + r.amount, 0) === price, `${after.length} refund(s)`);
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
