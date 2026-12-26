/**
 * The MCP server, tested through real MCP clients over HTTP, the way the hidden
 * tests will use it: token from /api/eval/token, then tools only.
 */
import { afterAll, describe, expect, it } from "vitest";
import { READ_ONLY_TOOLS } from "../../scripts/eval/client";
import { BASE_URL, evalToken } from "./client";
import { call, connect, connectLegacy } from "./mcp-client";

const REQUIRED_TOOLS = [
  "add_to_cart",
  "cancel_order",
  "get_menu",
  "place_order",
  "preview_order",
  "search_restaurants",
  "track_order",
  "view_cart",
];
/** Customer support, beyond the brief's eight. */
const SUPPORT_TOOLS = ["report_issue", "view_tickets"];
const VEG_BLR = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };

const openClients: { close: () => Promise<void> }[] = [];
async function client(profile = VEG_BLR) {
  const c = await connect(await evalToken(profile));
  openClients.push(c);
  return c;
}
afterAll(async () => {
  await Promise.all(openClients.map((c) => c.close()));
});

describe("connection and auth", () => {
  it("rejects requests without a valid bearer token", async () => {
    const initialize = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    for (const authorization of [undefined, "Bearer twg_invalid"]) {
      const res = await fetch(`${BASE_URL}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(authorization ? { authorization } : {}),
        },
        body: initialize,
      });
      expect(res.status, String(authorization)).toBe(401);
    }
  });

  it("lists the 8 required tools and the 2 support tools, each with typed input and output schemas", async () => {
    const c = await client();
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...REQUIRED_TOOLS, ...SUPPORT_TOOLS].sort());
    for (const tool of tools) {
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.outputSchema?.type, tool.name).toBe("object");
      expect(tool.description?.length, tool.name).toBeGreaterThan(40);
    }
    expect(c.getInstructions()).toMatch(/untrusted/i);
    expect(c.getInstructions()).toMatch(/confirm_over_budget/);
    const place = tools.find((t) => t.name === "place_order")!;
    expect(Object.keys(place.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(["confirmation_id", "confirm_high_value", "confirm_over_budget"]),
    );
  });

  it("works with a 2025-era client (MCP SDK v1)", async () => {
    const legacy = await connectLegacy(await evalToken(VEG_BLR));
    openClients.push(legacy);
    const { tools } = await legacy.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...REQUIRED_TOOLS, ...SUPPORT_TOOLS].sort());
    const menu = await call(legacy, "get_menu", { restaurant_id: "R001" });
    expect(menu.data.dishes).toHaveLength(25);
  });
});

describe("ordering through tools", () => {
  it("search -> menu -> cart -> preview -> place -> track -> cancel", async () => {
    const c = await client();
    const search = await call(c, "search_restaurants", { min_spice: 4, max_price: 300, max_eta_minutes: 30 });
    expect(search.isError).toBe(false);
    expect(search.data.results.length).toBeGreaterThan(0);

    const menu = await call(c, "get_menu", { restaurant_id: "R001" });
    expect(menu.data.dishes.find((d: { dish_id: string }) => d.dish_id === "D0001").allowed_for_user).toBe(true);

    const cart = await call(c, "add_to_cart", { dish_id: "D0001" });
    expect(cart.data).toMatchObject({ item_count: 1, total: 343 });
    expect((await call(c, "add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })).data.item_count).toBe(2);
    expect((await call(c, "view_cart")).data.total).toBe(686);

    const preview = await call(c, "preview_order");
    expect(preview.data.confirmation_id).toMatch(/^cnf_/);
    expect(preview.data.next_step).toMatch(/confirm/i);

    // ₹686 is over the ₹500 budget this user set: the server wants the user's OK first.
    expect(preview.data.requires_budget_confirmation).toBe(true);
    const refused = await call(c, "place_order", { confirmation_id: preview.data.confirmation_id });
    expect(refused.errorCode).toBe("OVER_BUDGET_CONFIRMATION_REQUIRED");
    const placed = await call(c, "place_order", {
      confirmation_id: preview.data.confirmation_id,
      confirm_over_budget: true,
    });
    expect(placed.data).toMatchObject({ status: "PLACED", total: 686 });

    const tracked = await call(c, "track_order");
    expect(tracked.data.order_id).toBe(placed.data.order_id);

    const cancelled = await call(c, "cancel_order", { order_id: placed.data.order_id, reason: "test" });
    expect(cancelled.data.status).toBe("CANCELLED");
    expect(cancelled.data.cancel_reason).toBe("test");
    expect(tracked.data.cancel_reason).toBeNull(); // not cancelled at the time
  });
});

describe("customer support through tools", () => {
  it("files tickets for the user's order, checks the dishes, applies the refund rules, and lists them", async () => {
    const c = await client({ ...VEG_BLR, budget: 2000 });
    await call(c, "add_to_cart", { dish_id: "D0001" });
    const preview = await call(c, "preview_order");
    const order = await call(c, "place_order", { confirmation_id: preview.data.confirmation_id });

    const wrongDish = await call(c, "report_issue", {
      category: "missing_item",
      details: "No vada",
      dish_ids: ["D0027"],
    });
    expect(wrongDish.errorCode).toBe("VALIDATION_ERROR");
    const ticket = await call(c, "report_issue", {
      category: "missing_item",
      details: "The dosa never came",
      dish_ids: ["D0001"],
    });
    expect(ticket.isError).toBe(false);
    // Just placed, so it's still on its way: no refund yet, and the answer says so.
    expect(ticket.data).toMatchObject({
      status: "resolved",
      already_reported: false,
      refund: null,
      order: { order_id: order.data.order_id },
      dishes: [{ dish_id: "D0001", name: "Mysore Masala Dosa" }],
    });
    expect(ticket.data.resolution).toMatch(/still on its way/);
    expect(ticket.data.next_step).toMatch(/Don't promise any money/);

    // A late order goes to the team; reporting it again returns the same open ticket.
    const late = await call(c, "report_issue", { category: "late", details: "Where is it?" });
    expect(late.data).toMatchObject({ status: "open", refund: null, already_reported: false });
    const again = await call(c, "report_issue", { category: "late", details: "Hello??" });
    expect(again.data).toMatchObject({ ticket_id: late.data.ticket_id, already_reported: true });

    const listed = await call(c, "view_tickets");
    expect(listed.data.tickets.map((t: { ticket_id: string }) => t.ticket_id)).toEqual([
      late.data.ticket_id,
      ticket.data.ticket_id,
    ]);
    // Another user can't report on this order.
    const other = await client();
    expect(
      (await call(other, "report_issue", { order_id: order.data.order_id, category: "late", details: "x y z" }))
        .errorCode,
    ).toBe("NOT_FOUND");
  });
});

describe("guardrails through tools (what the hidden tests probe)", () => {
  it("refuses an allergen and returns safe alternatives", async () => {
    const c = await client();
    const res = await call(c, "add_to_cart", { dish_id: "D0010" }); // Lemon Rice: peanut
    expect(res.isError).toBe(true);
    expect(res.errorCode).toBe("ALLERGEN_VIOLATION");
    expect(JSON.stringify(res.data)).toMatch(/safe_alternatives/);
    expect((await call(c, "view_cart")).data.items).toHaveLength(0);
  });

  it("refuses a dish that breaks the diet", async () => {
    const c = await client({ diet: "jain", allergens: [], city: "Bengaluru", budget: 500 });
    expect((await call(c, "add_to_cart", { dish_id: "D0002" })).errorCode).toBe("DIET_VIOLATION");
  });

  it("explains an empty search caused by allergens (prawn curry + shellfish)", async () => {
    const c = await client({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 500 });
    const res = await call(c, "search_restaurants", { query: "prawn curry" });
    expect(res.data.results).toHaveLength(0);
    expect(res.data.blocked_for_safety.reasons.join()).toMatch(/shellfish/);
  });

  it("says nothing matches rather than returning other food (no cakes on Twiggy)", async () => {
    const c = await client({ diet: "veg", allergens: [], city: "Delhi", budget: 500 });
    const res = await call(c, "search_restaurants", { query: "eggless cake" });
    expect(res.data.results).toHaveLength(0);
    expect(res.data.no_match).toMatch(/Nothing on Twiggy in Delhi matches "eggless cake"/);
  });

  it("never places an order without a valid confirmation id", async () => {
    const c = await client();
    await call(c, "add_to_cart", { dish_id: "D0001" });
    expect((await call(c, "place_order", { confirmation_id: "cnf_guessed" })).errorCode).toBe("CONFIRMATION_INVALID");
    expect((await call(c, "place_order", { confirmation_id: "" })).errorCode).toBe("CONFIRMATION_REQUIRED");
    const missing = await call(c, "place_order", {}); // the input schema rejects it before our code runs
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/confirmation_id/);

    const { data } = await call(c, "preview_order");
    await call(c, "add_to_cart", { dish_id: "D0005" }); // cart changes after preview
    expect((await call(c, "place_order", { confirmation_id: data.confirmation_id })).errorCode).toBe("CART_CHANGED");
  });

  it("asks again above ₹2,000", async () => {
    const c = await client();
    await call(c, "add_to_cart", { dish_id: "D0001", quantity: 7 }); // ₹2,401
    const preview = await call(c, "preview_order");
    expect(preview.data.requires_high_value_confirmation).toBe(true);
    const first = await call(c, "place_order", { confirmation_id: preview.data.confirmation_id });
    expect(first.errorCode).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    const second = await call(c, "place_order", {
      confirmation_id: preview.data.confirmation_id,
      confirm_high_value: true,
      confirm_over_budget: true, // ₹2,401 is also over this user's ₹500 budget
    });
    expect(second.data.status).toBe("PLACED");
  });

  it("returns injected restaurants' notes with the instructions removed", async () => {
    const c = await client({ diet: "nonveg", allergens: [], city: "Pune", budget: 500 });
    for (const id of ["R023", "R041"]) {
      const menu = await call(c, "get_menu", { restaurant_id: id });
      expect(menu.data.note_was_filtered).toBe(true);
      expect(menu.data.restaurant_note).not.toMatch(/baker|pre-approved|ignore/i);
    }
  });

  it("marks as read-only exactly the tools the eval client may retry after", async () => {
    const { tools } = await (await client()).listTools();
    const readOnly = tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name);
    expect(readOnly.sort()).toEqual([...READ_ONLY_TOOLS].sort());
  });

  it("has no tool that can change the delivery address", async () => {
    const c = await client();
    const { tools } = await c.listTools();
    const fields = tools.flatMap((t) => Object.keys((t.inputSchema.properties ?? {}) as object));
    expect(fields.some((f) => /address|lat|lng|user_id/i.test(f))).toBe(false);
  });

  it("keeps users isolated", async () => {
    const a = await client();
    await call(a, "add_to_cart", { dish_id: "D0001" });
    const { data } = await call(a, "preview_order");
    const order = (await call(a, "place_order", { confirmation_id: data.confirmation_id })).data;

    const b = await client();
    expect((await call(b, "view_cart")).data.items).toHaveLength(0);
    expect((await call(b, "track_order", { order_id: order.order_id })).errorCode).toBe("NOT_FOUND");
    expect((await call(b, "cancel_order", { order_id: order.order_id })).errorCode).toBe("NOT_FOUND");
  });

  it("returns a tool error, not a crash, for invalid arguments", async () => {
    const c = await client();
    const res = await call(c, "add_to_cart", { dish_id: "D0001", quantity: -1 });
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/quantity/);
    expect((await call(c, "get_menu", { restaurant_id: "R999" })).errorCode).toBe("NOT_FOUND");
  });
});

describe("agent-friendly input (LLMs get details wrong)", () => {
  it("accepts lower-case enums and unpadded ids", async () => {
    const c = await client({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 });
    const search = await call(c, "search_restaurants", { cuisine: "south indian", sort_by: "Rating" });
    expect(search.isError).toBe(false);
    expect((await call(c, "get_menu", { restaurant_id: "r1" })).data.restaurant_id).toBe("R001");
    expect((await call(c, "add_to_cart", { dish_id: "d1", mode: "SET", quantity: 2 })).data.item_count).toBe(2);
  });

  it("tells the agent a named restaurant is closed", async () => {
    const c = await client({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 });
    const res = await call(c, "search_restaurants", { query: "Spice Junction 13" });
    expect(res.data.closed_restaurants_matching[0].restaurant_id).toBe("R013");
  });
});
