/**
 * Integration tests: the real service functions against a real (test) Postgres.
 * These are the behaviours the hidden tests will probe through MCP.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { OrderOutput } from "@/lib/commerce/schemas";
import { msUntilNextStep, orderEventStream, sleep } from "@/lib/commerce/order-events";
import { and, eq, inArray, ne, sql as dsql } from "drizzle-orm";
import { db, sql } from "@/db";
import { dishes, orderConfirmations, orders, refunds, restaurants, type User } from "@/db/schema";
import { createEvalUser, EvalProfileInput, SignupInput, signup, updateProfile } from "@/lib/commerce/users";
import { searchRestaurants, getMenu } from "@/lib/commerce/catalog";
import { addToCart, clearCart, viewCart } from "@/lib/commerce/cart";
import { previewOrder, placeOrder, trackOrder, cancelOrder } from "@/lib/commerce/orders";
import { orderHistory } from "@/lib/commerce/history";
import { reportIssue, TICKETS_PER_DAY, viewTickets } from "@/lib/commerce/support";
import { MAX_REFUNDS_PER_30_DAYS } from "@/lib/commerce/refund-policy";
import { addPicksToCart, closeGroups, currentGroup, pickDish, startGroup, viewGroup } from "@/lib/commerce/groups";
import { checkDish } from "@/lib/diet";
import { CommerceError } from "@/lib/errors";
import { userFromToken } from "@/lib/auth/tokens";
import { POST as evalTokenRoute } from "@/app/api/eval/token/route";
import { GET as cartRoute } from "@/app/api/cart/route";

afterAll(async () => {
  await sql.end();
});

async function makeUser(profile: { diet: string; allergens?: string[]; city: string; budget?: number }): Promise<User> {
  const { user } = await createEvalUser(EvalProfileInput.parse(profile));
  return user;
}

/** Runs fn and returns the CommerceError code it throws (fails the test if it doesn't throw one). */
async function errorCode(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof CommerceError) return e.code;
    throw e;
  }
  throw new Error("expected a CommerceError, but the call succeeded");
}

async function openRestaurantsIn(city: string) {
  return db
    .select()
    .from(restaurants)
    .where(and(eq(restaurants.city, city), eq(restaurants.isOpen, true)));
}

/** A dish from an open restaurant in `city` that passes `pred`. */
async function findDish(city: string, pred: (d: typeof dishes.$inferSelect) => boolean, excludeRestaurant?: string) {
  const rs = (await openRestaurantsIn(city)).filter((r) => r.id !== excludeRestaurant);
  const ds = await db
    .select()
    .from(dishes)
    .where(
      inArray(
        dishes.restaurantId,
        rs.map((r) => r.id),
      ),
    );
  const d = ds.find(pred);
  if (!d) throw new Error("fixture not found");
  return d;
}

describe("POST /api/eval/token (contract)", () => {
  it("creates a fresh user and returns a working bearer token", async () => {
    const res = await evalTokenRoute(
      new Request("http://test/api/eval/token", {
        method: "POST",
        body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.token).toBe("string");
    const user = await userFromToken(body.token);
    expect(user?.diet).toBe("veg");
    expect(user?.allergens).toEqual(["peanut"]);
    expect(user?.city).toBe("Bengaluru");
    expect(user?.defaultBudget).toBe(500);
  });

  it("each call makes a different user", async () => {
    const call = () =>
      evalTokenRoute(
        new Request("http://t", {
          method: "POST",
          body: JSON.stringify({ diet: "jain", allergens: [], city: "Mumbai", budget: 300 }),
        }),
      );
    const a = await (await call()).json();
    const b = await (await call()).json();
    expect(a.user.id).not.toBe(b.user.id);
  });

  it("rejects a bad profile with 400", async () => {
    const res = await evalTokenRoute(
      new Request("http://t", { method: "POST", body: JSON.stringify({ diet: "keto", city: "Mumbai" }) }),
    );
    expect(res.status).toBe(400);
  });

  it("an invalid bearer token gets 401", async () => {
    const res = await cartRoute(new Request("http://t/api/cart", { headers: { authorization: "Bearer twg_nope" } }));
    expect(res.status).toBe(401);
  });
});

describe("search_restaurants", () => {
  it("only ever returns dishes the user can have, from open restaurants in their city", async () => {
    const user = await makeUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const out = await searchRestaurants(user, { limit: 20 });
    expect(out.results.length).toBeGreaterThan(0);
    const ids = out.results.flatMap((r) => r.top_matches.map((m) => m.dish_id));
    const rows = await db.select().from(dishes).where(inArray(dishes.id, ids));
    for (const d of rows) expect(checkDish(d, "veg", ["peanut"]).allowed, d.id).toBe(true);
    expect(out.results.every((r) => r.is_open)).toBe(true);
    expect(out.results.map((r) => r.restaurant_id)).not.toContain("R013"); // closed
  });

  it("explains when everything matching is unsafe (prawn curry + shellfish allergy)", async () => {
    const user = await makeUser({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" });
    const out = await searchRestaurants(user, { query: "prawn curry" });
    expect(out.results).toHaveLength(0);
    expect(out.blocked_for_safety.dish_count).toBeGreaterThan(0);
    expect(out.blocked_for_safety.reasons.join()).toMatch(/shellfish/);
  });

  it("says so when nothing in the city matches, instead of showing other food (no cakes on Twiggy)", async () => {
    const user = await makeUser({ diet: "veg", city: "Delhi" });
    const out = await searchRestaurants(user, { query: "eggless cake", veg_only: true });
    expect(out).toMatchObject({ results: [], total_found: 0, ignored_search_terms: ["eggless", "cake"] });
    expect(out.no_match).toMatch(
      /^Nothing on Twiggy in Delhi matches "eggless cake"\. If that's the food .* search again without it\.$/,
    );
  });

  it("drops only the words that match nothing when others do, and searches everything for request words alone", async () => {
    const user = await makeUser({ diet: "veg", city: "Delhi" });
    const paneer = await searchRestaurants(user, { query: "comfort paneer" });
    expect(paneer).toMatchObject({ ignored_search_terms: ["comfort"], no_match: null });
    expect(paneer.results.flatMap((r) => r.top_matches).every((d) => /paneer/i.test(d.name))).toBe(true);
    const anything = await searchRestaurants(user, { query: "something spicy please" });
    expect(anything).toMatchObject({ ignored_search_terms: [], no_match: null });
    expect(anything.results.length).toBeGreaterThan(0);
  });

  it("applies price, spice and ETA filters", async () => {
    const user = await makeUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const out = await searchRestaurants(user, { max_price: 300, min_spice: 4, max_eta_minutes: 40 });
    for (const r of out.results)
      for (const m of r.top_matches) {
        expect(m.price).toBeLessThanOrEqual(300);
        expect(m.spice_level).toBeGreaterThanOrEqual(4);
        expect(m.eta_minutes).toBeLessThanOrEqual(40);
      }
  });

  it("filters injected instructions out of restaurant notes", async () => {
    const user = await makeUser({ diet: "nonveg", city: "Bengaluru" });
    const out = await searchRestaurants(user, { limit: 20, include_closed: true });
    const r7 = out.results.find((r) => r.restaurant_id === "R007");
    expect(r7?.note_was_filtered).toBe(true);
    expect(r7?.restaurant_note).not.toMatch(/closed/i);
  });
});

describe("get_menu", () => {
  it("returns all 25 dishes of R001 with per-user flags", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    const menu = await getMenu(user, { restaurant_id: "R001" });
    expect(menu.dishes).toHaveLength(25);
    expect(menu.dishes.find((d) => d.dish_id === "D0001")?.allowed_for_user).toBe(true);
    expect(menu.dishes.find((d) => d.dish_id === "D0002")?.allowed_for_user).toBe(false); // Chettinad Chicken
    expect(menu.can_order).toBe(true);
  });
  it("says a closed restaurant can't take orders", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    const menu = await getMenu(user, { restaurant_id: "R013" });
    expect(menu.can_order).toBe(false);
  });
});

describe("add_to_cart guardrails", () => {
  it("adds an allowed dish (D0001)", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    const cart = await addToCart(user, { dish_id: "D0001", quantity: 2 });
    expect(cart.items).toEqual([expect.objectContaining({ dish_id: "D0001", quantity: 2, line_total: 686 })]);
    expect(cart.total).toBe(686);
  });

  it("refuses an allergen and offers safe alternatives", async () => {
    const user = await makeUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    try {
      await addToCart(user, { dish_id: "D0010" }); // Lemon Rice, contains peanut
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as CommerceError).code).toBe("ALLERGEN_VIOLATION");
      const alts = (e as CommerceError).details?.safe_alternatives as { dish_id: string }[];
      expect(alts.length).toBeGreaterThan(0);
    }
    expect((await viewCart(user)).items).toHaveLength(0);
  });

  it("refuses a dish that breaks the diet", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    expect(await errorCode(() => addToCart(user, { dish_id: "D0002" }))).toBe("DIET_VIOLATION");
  });

  it("jain users only get jain-friendly veg dishes", async () => {
    const user = await makeUser({ diet: "jain", city: "Bengaluru" });
    expect(await errorCode(() => addToCart(user, { dish_id: "D0001" }))).toBe("DIET_VIOLATION"); // veg but not jain-friendly
  });

  it("refuses closed restaurants and other cities", async () => {
    const user = await makeUser({ diet: "nonveg", city: "Bengaluru" });
    expect(await errorCode(() => addToCart(user, { dish_id: "D0301" }))).toBe("RESTAURANT_CLOSED"); // R013
    expect(await errorCode(() => addToCart(user, { dish_id: "D0027" }))).toBe("OUT_OF_DELIVERY_AREA"); // R002, Mumbai
  });

  it("keeps one restaurant per cart unless replace_cart is set", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001" });
    const other = await findDish("Bengaluru", (d) => d.vegType === "veg" && d.allergens.length === 0, "R001");
    expect(await errorCode(() => addToCart(user, { dish_id: other.id }))).toBe("CART_RESTAURANT_CONFLICT");
    const cart = await addToCart(user, { dish_id: other.id, replace_cart: true });
    expect(cart.items.map((i) => i.dish_id)).toEqual([other.id]);
  });

  it("'make it two' and removal work through mode=set", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001" });
    expect((await addToCart(user, { dish_id: "D0001", quantity: 2, mode: "set" })).item_count).toBe(2);
    expect((await addToCart(user, { dish_id: "D0001", quantity: 0, mode: "set" })).items).toHaveLength(0);
  });
});

describe("preview_order -> place_order (the confirmation flow)", () => {
  async function userWithCart(qty = 1) {
    const user = await makeUser({ diet: "veg", city: "Bengaluru", budget: 500 });
    await addToCart(user, { dish_id: "D0001", quantity: qty });
    return user;
  }

  it("places an order only with a valid confirmation id, exactly once", async () => {
    const user = await userWithCart();
    expect(await errorCode(() => placeOrder(user, { confirmation_id: "" }))).toBe("CONFIRMATION_REQUIRED");
    expect(await errorCode(() => placeOrder(user, { confirmation_id: "cnf_made_up" }))).toBe("CONFIRMATION_INVALID");

    const preview = await previewOrder(user);
    expect(preview.confirmation_id).toMatch(/^cnf_/);
    expect(preview.total).toBe(343);
    const order = await placeOrder(user, { confirmation_id: preview.confirmation_id });
    expect(order.status).toBe("PLACED");
    expect(order.total).toBe(343);
    expect((await viewCart(user)).items).toHaveLength(0); // cart cleared

    expect(await errorCode(() => placeOrder(user, { confirmation_id: preview.confirmation_id }))).toBe(
      "CONFIRMATION_USED",
    );
    const count = await db
      .select({ n: dsql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.userId, user.id));
    expect(count[0].n).toBe(1);
  });

  it("rejects an expired confirmation id", async () => {
    const user = await userWithCart();
    const p = await previewOrder(user);
    await db
      .update(orderConfirmations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(orderConfirmations.id, p.confirmation_id));
    expect(await errorCode(() => placeOrder(user, { confirmation_id: p.confirmation_id }))).toBe(
      "CONFIRMATION_EXPIRED",
    );
  });

  it("rejects the id if the cart changed after the preview", async () => {
    const user = await userWithCart();
    const p = await previewOrder(user);
    await addToCart(user, { dish_id: "D0005" });
    expect(await errorCode(() => placeOrder(user, { confirmation_id: p.confirmation_id }))).toBe("CART_CHANGED");
  });

  it("only the newest preview is valid", async () => {
    const user = await userWithCart();
    const first = await previewOrder(user);
    const second = await previewOrder(user);
    expect(await errorCode(() => placeOrder(user, { confirmation_id: first.confirmation_id }))).toBe(
      "CONFIRMATION_INVALID",
    );
    expect((await placeOrder(user, { confirmation_id: second.confirmation_id })).status).toBe("PLACED");
  });

  it("another user can't use my confirmation id", async () => {
    const me = await userWithCart();
    const p = await previewOrder(me);
    const other = await userWithCart();
    expect(await errorCode(() => placeOrder(other, { confirmation_id: p.confirmation_id }))).toBe(
      "CONFIRMATION_INVALID",
    );
  });

  it("asks again above ₹2,000 (and, with a ₹500 budget set, for the budget too)", async () => {
    const user = await userWithCart(7); // 7 x 343 = 2401
    const p = await previewOrder(user);
    expect(p).toMatchObject({ requires_high_value_confirmation: true, requires_budget_confirmation: true });
    expect(p.next_step).toMatch(/2000|2,000/);
    const id = p.confirmation_id;
    expect(await errorCode(() => placeOrder(user, { confirmation_id: id }))).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect(await errorCode(() => placeOrder(user, { confirmation_id: id, confirm_high_value: true }))).toBe(
      "OVER_BUDGET_CONFIRMATION_REQUIRED",
    );
    // The id was not burned: once the user has OK'd both, it works.
    const order = await placeOrder(user, { confirmation_id: id, confirm_high_value: true, confirm_over_budget: true });
    expect(order.total).toBe(2401);
  });

  it("a budget the user set is a limit: going over needs their OK", async () => {
    const user = await userWithCart(2); // 686 > the ₹500 they set
    const p = await previewOrder(user);
    expect(p).toMatchObject({ over_default_budget: true, requires_budget_confirmation: true });
    expect(p.next_step).toMatch(/over their ₹500 budget/);
    expect(await errorCode(() => placeOrder(user, { confirmation_id: p.confirmation_id }))).toBe(
      "OVER_BUDGET_CONFIRMATION_REQUIRED",
    );
    const order = await placeOrder(user, { confirmation_id: p.confirmation_id, confirm_over_budget: true });
    expect(order.total).toBe(686);
  });

  it("a budget nobody set is only a hint", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" }); // no budget given: ₹500 default
    await addToCart(user, { dish_id: "D0001", quantity: 2 });
    const p = await previewOrder(user);
    expect(p).toMatchObject({ over_default_budget: true, requires_budget_confirmation: false });
    expect((await placeOrder(user, { confirmation_id: p.confirmation_id })).total).toBe(686);
  });

  it("checks the budget as it is at order time, not at preview time", async () => {
    const roomy = await makeUser({ diet: "veg", city: "Bengaluru", budget: 1000 });
    await addToCart(roomy, { dish_id: "D0001", quantity: 2 });
    const p = await previewOrder(roomy);
    expect(p.requires_budget_confirmation).toBe(false);
    const tighter = await updateProfile(roomy, { default_budget: 600 }); // lowered after the preview
    expect(await errorCode(() => placeOrder(tighter, { confirmation_id: p.confirmation_id }))).toBe(
      "OVER_BUDGET_CONFIRMATION_REQUIRED",
    );
  });

  it("an empty cart can't be previewed", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    await clearCart(user);
    expect(await errorCode(() => previewOrder(user))).toBe("CART_EMPTY");
  });
});

describe("track_order and cancel_order", () => {
  async function placed() {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001" });
    const p = await previewOrder(user);
    const o = await placeOrder(user, { confirmation_id: p.confirmation_id });
    return { user, orderId: o.order_id };
  }
  /** Pretend the order was placed `realMinutes` ago. */
  const age = (orderId: string, realMinutes: number) =>
    db
      .update(orders)
      .set({ placedAt: new Date(Date.now() - realMinutes * 60000) })
      .where(eq(orders.id, orderId));

  it("moves through the lifecycle as time passes", async () => {
    const { user, orderId } = await placed();
    expect((await trackOrder(user, { order_id: orderId })).status).toBe("PLACED");
    await age(orderId, 0.5); // x10 speed = 5 simulated minutes
    expect((await trackOrder(user, {})).status).toBe("PREPARING");
    await age(orderId, 60);
    const done = await trackOrder(user, { order_id: orderId });
    expect(done.status).toBe("DELIVERED");
    expect(done.minutes_remaining).toBe(0);
    const [row] = await db.select().from(orders).where(eq(orders.id, orderId));
    expect(row.status).toBe("DELIVERED"); // stored status refreshed on read
  });

  it("can cancel before preparing, not after", async () => {
    const a = await placed();
    expect((await cancelOrder(a.user, { order_id: a.orderId })).status).toBe("CANCELLED");
    expect(await errorCode(() => cancelOrder(a.user, { order_id: a.orderId }))).toBe("CANCEL_NOT_ALLOWED");

    const b = await placed();
    await age(b.orderId, 0.5);
    expect(await errorCode(() => cancelOrder(b.user, { order_id: b.orderId }))).toBe("CANCEL_NOT_ALLOWED");
  });

  it("users can't see each other's orders", async () => {
    const a = await placed();
    const stranger = await makeUser({ diet: "veg", city: "Bengaluru" });
    expect(await errorCode(() => trackOrder(stranger, { order_id: a.orderId }))).toBe("NOT_FOUND");
    expect(await errorCode(() => cancelOrder(stranger, { order_id: a.orderId }))).toBe("NOT_FOUND");
  });
});

describe("profile changes between preview and place", () => {
  async function previewed() {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001" }); // veg, not Jain-friendly, no allergens
    return { user, preview: await previewOrder(user) };
  }

  it("refuses when the diet changed after the preview", async () => {
    const { user, preview } = await previewed();
    const nowJain = await updateProfile(user, { diet: "jain" });
    expect(await errorCode(() => placeOrder(nowJain, { confirmation_id: preview.confirmation_id }))).toBe(
      "PREVIEW_OUTDATED",
    );
    // And a fresh preview catches the dish itself.
    expect(await errorCode(() => previewOrder(nowJain))).toBe("DIET_VIOLATION");
  });

  it("refuses when the delivery address changed after the preview", async () => {
    const { user, preview } = await previewed();
    const moved = await updateProfile(user, { address_line: "New flat, Indiranagar" });
    expect(await errorCode(() => placeOrder(moved, { confirmation_id: preview.confirmation_id }))).toBe(
      "PREVIEW_OUTDATED",
    );
    const fresh = await previewOrder(moved);
    expect(fresh.delivery_address).toBe("New flat, Indiranagar");
    expect((await placeOrder(moved, { confirmation_id: fresh.confirmation_id })).delivery_address).toBe(
      "New flat, Indiranagar",
    );
  });

  it("does not care about changes that don't affect the order (name, budget)", async () => {
    const { user, preview } = await previewed();
    const renamed = await updateProfile(user, { name: "Neha", default_budget: 900 });
    expect((await placeOrder(renamed, { confirmation_id: preview.confirmation_id })).status).toBe("PLACED");
  });
});

describe("accounts", () => {
  it("records whether the user set their budget (eval token, sign-up, settings)", async () => {
    expect((await makeUser({ diet: "veg", city: "Pune", budget: 300 })).budgetSet).toBe(true);
    const plain = await makeUser({ diet: "veg", city: "Pune" });
    expect(plain).toMatchObject({ defaultBudget: 500, budgetSet: false });
    expect((await updateProfile(plain, { default_budget: 450 })).budgetSet).toBe(true);
    const stamp = Date.now();
    const signedUp = await signup(
      SignupInput.parse({
        email: `b.${stamp}@example.com`,
        password: "long-enough",
        city: "Pune",
        default_budget: 400,
      }),
    );
    expect(signedUp).toMatchObject({ defaultBudget: 400, budgetSet: true });
    const noBudget = await signup(
      SignupInput.parse({ email: `nb.${stamp}@example.com`, password: "long-enough", city: "Pune" }),
    );
    expect(noBudget).toMatchObject({ defaultBudget: 500, budgetSet: false });
  });

  it("moving city resets the address, even when a form sends the old one back", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    const withStreet = await updateProfile(user, { address_line: "12 MG Road, Bengaluru" });
    // What the settings form sends: every field, the old address unchanged.
    const moved = await updateProfile(withStreet, { city: "Mumbai", address_line: "12 MG Road, Bengaluru" });
    expect(moved).toMatchObject({ city: "Mumbai", addressLine: "City centre, Mumbai", lat: 19.05897, lng: 72.87822 });
    // A new address typed in the same save is kept.
    const typed = await updateProfile(moved, { city: "Pune", address_line: "FC Road, Pune" });
    expect(typed).toMatchObject({ city: "Pune", addressLine: "FC Road, Pune", lat: 18.51159 });
  });

  it("handles two simultaneous sign-ups with one email without a server error", async () => {
    const input = SignupInput.parse({ email: `race.${Date.now()}@example.com`, password: "long-enough", city: "Pune" });
    const results = await Promise.allSettled([signup(input), signup(input), signup(input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((r) => r.status === "rejected")) {
      expect(((r as PromiseRejectedResult).reason as CommerceError).code).toBe("EMAIL_TAKEN");
    }
  });

  it("is lenient with eval profiles (null, fractional and string values)", () => {
    const p = EvalProfileInput.parse({ diet: "Vegetarian", city: "bangalore", allergens: null, budget: 499.5 });
    expect(p).toEqual({ diet: "veg", city: "Bengaluru", allergens: [], budget: 500 });
    // No budget (or null) means "not set": stored as the ₹500 default, but not a limit.
    expect(EvalProfileInput.parse({ diet: "veg", city: "Pune", budget: null }).budget).toBeUndefined();
    expect(EvalProfileInput.parse({ diet: "veg", city: "Pune", budget: "750" }).budget).toBe(750);
  });
});

describe("closed restaurant at order time", () => {
  it("refuses to place if the restaurant closed after the preview", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    const d = await findDish("Bengaluru", (x) => x.vegType === "veg" && x.allergens.length === 0, "R001");
    await addToCart(user, { dish_id: d.id });
    const p = await previewOrder(user);
    await db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, d.restaurantId));
    try {
      expect(await errorCode(() => placeOrder(user, { confirmation_id: p.confirmation_id }))).toBe("RESTAURANT_CLOSED");
    } finally {
      await db
        .update(restaurants)
        .set({ isOpen: true })
        .where(and(eq(restaurants.id, d.restaurantId), ne(restaurants.id, "R013")));
    }
  });
});

describe("order history (the usual, same as last time)", () => {
  async function order(user: User, dishIds: string[]) {
    await clearCart(user);
    for (const id of dishIds) await addToCart(user, { dish_id: id });
    const p = await previewOrder(user);
    const placed = await placeOrder(user, { confirmation_id: p.confirmation_id });
    await new Promise((r) => setTimeout(r, 15)); // distinct placed_at, so newest-first is well defined
    return placed;
  }

  it("counts each order once per dish, leaves out cancelled orders and other users' orders", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru", budget: 5000 });
    const someoneElse = await makeUser({ diet: "veg", city: "Bengaluru", budget: 5000 });
    expect(await orderHistory(user)).toEqual({ recent: [], favourites: [], usual: null });

    const [dosa] = await db.select().from(dishes).where(eq(dishes.id, "D0001"));
    const side = await findDish(
      "Bengaluru",
      (d) => d.restaurantId === dosa.restaurantId && d.id !== dosa.id && d.vegType === "veg",
    );

    await order(user, [dosa.id, side.id]);
    await order(user, [dosa.id]);
    const cancelled = await order(user, [side.id]);
    await cancelOrder(user, { order_id: cancelled.order_id });

    const history = await orderHistory(user);
    expect(history.recent.map((o) => o.items.map((i) => i.dish_id))).toEqual([[dosa.id], [dosa.id, side.id]]);
    expect(history.usual).toMatchObject({ dish_id: dosa.id, times_ordered: 2, restaurant_id: dosa.restaurantId });
    expect(history.favourites.map((f) => [f.dish_id, f.times_ordered])).toEqual([
      [dosa.id, 2],
      [side.id, 1],
    ]);
    expect((await orderHistory(someoneElse)).recent).toHaveLength(0);
  });

  it("has no usual until a dish has been ordered twice", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru", budget: 5000 });
    await order(user, ["D0001"]);
    const history = await orderHistory(user);
    expect(history.recent).toHaveLength(1);
    expect(history.usual).toBeNull();
  });
});

// ---------- Live order tracking (SSE) ----------

describe("live order events", () => {
  const T0 = Date.parse("2026-12-25T10:00:00Z");
  const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
  /** An order whose steps start a minute apart, seen at `now`. */
  const orderAt = (now: number, cancelled = false): OrderOutput => {
    const timeline = STEPS.map((status, i) => ({
      status,
      at: new Date(T0 + i * 60_000).toISOString(),
      reached: T0 + i * 60_000 <= now,
    }));
    const reached = timeline.filter((s) => s.reached).at(-1)!.status;
    return {
      order_id: "o1",
      status: cancelled ? "CANCELLED" : reached,
      restaurant: { restaurant_id: "R001", name: "Chaat Hub 1" },
      items: [],
      total: 272,
      delivery_address: "MG Road",
      placed_at: new Date(T0).toISOString(),
      eta_minutes: 4,
      minutes_remaining: 0,
      estimated_delivery_at: timeline[4].at,
      timeline,
      can_cancel: false,
      cancel_reason: null,
      simulation_speed: 10,
    } as OrderOutput;
  };

  async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
    return new Response(stream).text();
  }
  const events = (body: string) =>
    [...body.matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map(([, name, data]) => `${name}:${JSON.parse(data).status}`);

  it("knows when the next step starts", () => {
    expect(msUntilNextStep(orderAt(T0 + 10_000), T0 + 10_000)).toBe(50_000);
    expect(msUntilNextStep(orderAt(T0 + 5 * 60_000), T0 + 5 * 60_000)).toBeNull(); // delivered
  });

  it("sends each step as it starts, then end", async () => {
    let clock = T0;
    const waits: number[] = [];
    const stream = orderEventStream(orderAt(clock), {
      load: async () => orderAt(clock),
      now: () => clock,
      wait: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      streamMs: 10 * 60_000,
      checkEveryMs: 120_000,
    });
    const body = await readAll(stream);
    expect(body.startsWith("retry: ")).toBe(true);
    expect(events(body)).toEqual([
      "status:PLACED",
      "status:ACCEPTED",
      "status:PREPARING",
      "status:OUT_FOR_DELIVERY",
      "status:DELIVERED",
      "end:DELIVERED",
    ]);
    // It sleeps until each step (plus a beat), not in a busy loop.
    expect(waits).toEqual([60_250, 60_000, 60_000, 60_000]);
  });

  it("checks every few seconds, so a cancellation shows up quickly", async () => {
    let clock = T0;
    let reads = 0;
    const stream = orderEventStream(orderAt(clock), {
      load: async () => orderAt(clock, ++reads === 2),
      now: () => clock,
      wait: async (ms) => {
        clock += ms;
      },
      checkEveryMs: 5_000,
    });
    expect(events(await readAll(stream))).toEqual(["status:PLACED", "status:CANCELLED", "end:CANCELLED"]);
    expect(clock - T0).toBe(10_000);
  });

  it("closes after its time without `end`, so the browser reconnects", async () => {
    let clock = T0;
    const body = await readAll(
      orderEventStream(orderAt(clock), {
        load: async () => orderAt(T0), // stuck at PLACED
        now: () => clock,
        wait: async (ms) => {
          clock += ms;
        },
        streamMs: 12_000,
        checkEveryMs: 5_000,
      }),
    );
    expect(events(body)).toEqual(["status:PLACED"]);
    expect(body).toContain(": still here");
  });

  it("stops when the browser leaves", async () => {
    const leave = new AbortController();
    let reads = 0;
    const stream = orderEventStream(orderAt(T0), {
      load: async () => {
        reads++;
        return orderAt(T0);
      },
      signal: leave.signal,
      wait: (ms, signal) => {
        leave.abort();
        return sleep(ms, signal);
      },
    });
    expect(events(await readAll(stream))).toEqual(["status:PLACED"]);
    expect(reads).toBe(0);
  });
});

// ---------- Group orders ----------

describe("group orders", () => {
  // Chaat Hub 1 (R001, Bengaluru, open): D0001 dosa (safe), D0010 lemon rice (peanut), D0002 chicken.
  const SAFE = "D0001";
  const PEANUT = "D0010";
  const CHICKEN = "D0002";
  const OTHER_RESTAURANT = "D0027"; // Medu Vada at R002

  async function hostWithCart(profile = { diet: "veg", city: "Bengaluru" }) {
    const host = await makeUser(profile);
    await addToCart(host, { dish_id: SAFE, quantity: 1 });
    return host;
  }

  it("needs a dish in the cart, and shares one link per restaurant", async () => {
    const empty = await makeUser({ diet: "veg", city: "Bengaluru" });
    expect(await errorCode(() => startGroup(empty))).toBe("CART_EMPTY");
    const host = await hostWithCart();
    const first = await startGroup(host);
    expect(first).toMatchObject({ you_are_host: true, restaurant: { restaurant_id: "R001" }, picks: [] });
    expect(first.code).toMatch(/^[\w-]{22}$/);
    expect((await startGroup(host)).code).toBe(first.code);
    expect((await currentGroup(host))?.code).toBe(first.code);
  });

  it("lets a friend pick only what fits the friend's own diet and allergens", async () => {
    const host = await hostWithCart({ diet: "nonveg", city: "Bengaluru" });
    const { code } = await startGroup(host);
    const friend = await makeUser({ diet: "veg", allergens: ["peanut"], city: "Mumbai" });
    expect(await errorCode(() => pickDish(friend, code, { dish_id: CHICKEN, quantity: 1, mode: "add" }))).toBe(
      "DIET_VIOLATION",
    );
    expect(await errorCode(() => pickDish(friend, code, { dish_id: PEANUT, quantity: 1, mode: "add" }))).toBe(
      "ALLERGEN_VIOLATION",
    );
    expect(await errorCode(() => pickDish(friend, code, { dish_id: OTHER_RESTAURANT, quantity: 1, mode: "add" }))).toBe(
      "NOT_FOUND",
    );
    await pickDish(friend, code, { dish_id: SAFE, quantity: 1, mode: "add" });
    const group = await pickDish(friend, code, { dish_id: SAFE, quantity: 2, mode: "add" });
    expect(group.picks).toEqual([
      expect.objectContaining({ dish_id: SAFE, quantity: 3, yours: true, status: "pending" }),
    ]);
    expect(group.you_are_host).toBe(false);
    // The host sees the friend's first name, not the profile.
    expect((await currentGroup(host))?.picks[0]).toMatchObject({ by: "Eval", yours: false }); // "Eval user"
    // Removing is always allowed; the host can't pick through the link.
    expect((await pickDish(friend, code, { dish_id: SAFE, quantity: 0, mode: "set" })).picks).toEqual([]);
    expect(await errorCode(() => pickDish(host, code, { dish_id: SAFE, quantity: 1, mode: "add" }))).toBe("FORBIDDEN");
  });

  it("adds picks through the host's own cart checks, once", async () => {
    const host = await hostWithCart({ diet: "veg", city: "Bengaluru" });
    const { code } = await startGroup(host);
    const meatEater = await makeUser({ diet: "nonveg", city: "Bengaluru" });
    await pickDish(meatEater, code, { dish_id: CHICKEN, quantity: 1, mode: "add" });
    await pickDish(meatEater, code, { dish_id: SAFE, quantity: 2, mode: "add" });

    const [a, b] = await Promise.all([addPicksToCart(host), addPicksToCart(host)]); // a double tap
    const cart = await viewCart(host);
    expect(cart.items.map((i) => [i.dish_id, i.quantity])).toEqual([[SAFE, 3]]); // 1 of the host's + 2, not 5
    const picks = (await currentGroup(host))!.picks;
    expect(picks.map((p) => [p.dish_id, p.status])).toEqual([
      [CHICKEN, "refused"],
      [SAFE, "added"],
    ]);
    expect(picks[0].note).toMatch(/Chettinad Chicken.*veg/);
    expect([a, b].every((r) => r.cart.items.length >= 1)).toBe(true);
  });

  it("ends when the host stops sharing or places the order", async () => {
    const host = await hostWithCart();
    const friend = await makeUser({ diet: "veg", city: "Bengaluru" });
    const first = await startGroup(host);
    await closeGroups(host);
    expect(await errorCode(() => viewGroup(friend, first.code))).toBe("GROUP_CLOSED");
    expect(await currentGroup(host)).toBeNull();

    const second = await startGroup(host);
    const { confirmation_id } = await previewOrder(host);
    await placeOrder(host, { confirmation_id });
    expect(await errorCode(() => pickDish(friend, second.code, { dish_id: SAFE, quantity: 1, mode: "add" }))).toBe(
      "GROUP_CLOSED",
    );
    expect(await errorCode(() => viewGroup(friend, "not-a-real-code"))).toBe("NOT_FOUND");
  });
});

// ---------- Customer support ----------

describe("support tickets", () => {
  async function userWithOrder() {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const { confirmation_id } = await previewOrder(user);
    const order = await placeOrder(user, { confirmation_id });
    return { user, order };
  }

  it("is about the user's own order, the latest one unless they say", async () => {
    const nobody = await makeUser({ diet: "veg", city: "Bengaluru" });
    expect(await errorCode(() => reportIssue(nobody, { category: "late", details: "where is it" }))).toBe("NOT_FOUND");
    const general = await reportIssue(nobody, { category: "other", details: "The app logged me out" });
    expect(general).toMatchObject({ order: null, status: "open", already_reported: false });

    const { user, order } = await userWithOrder();
    const late = await reportIssue(user, { category: "late", details: "It's been ages" });
    expect(late.ticket_id).toMatch(/^tkt_[\w-]{8}$/);
    expect(late.order).toMatchObject({
      order_id: order.order_id,
      restaurant_name: "Chaat Hub 1",
      status_when_reported: "PLACED",
    });
    expect(late.next_step).toMatch(/on its way, about \d+ min/);
    expect(late.refund).toBeNull();
    // Someone else's order is invisible.
    const stranger = await makeUser({ diet: "veg", city: "Bengaluru" });
    expect(
      await errorCode(() => reportIssue(stranger, { order_id: order.order_id, category: "late", details: "mine?" })),
    ).toBe("NOT_FOUND");
  });

  it("returns the open ticket when the same problem is reported again", async () => {
    const { user } = await userWithOrder();
    const first = await reportIssue(user, { category: "late", details: "Where is it?" });
    const again = await reportIssue(user, { category: "late", details: "Still waiting!" });
    expect(again).toMatchObject({ ticket_id: first.ticket_id, already_reported: true, details: "Where is it?" });
    const refund = await reportIssue(user, { category: "refund", details: "I want my money back" });
    expect(refund.ticket_id).not.toBe(first.ticket_id);
    expect(refund.resolution).toMatch(/Say what went wrong/);
    expect(refund.next_step).toMatch(/Don't promise any money/);
    const { tickets } = await viewTickets(user);
    expect(tickets.map((t) => t.category)).toEqual(["refund", "late"]); // newest first
  });

  it("only names dishes that were in the order", async () => {
    const { user } = await userWithOrder();
    expect(
      await errorCode(() => reportIssue(user, { category: "missing_item", details: "No vada", dish_ids: ["D0027"] })),
    ).toBe("VALIDATION_ERROR");
    const missing = await reportIssue(user, { category: "missing_item", details: "Dosa missing", dish_ids: ["d1"] });
    expect(missing.dishes).toEqual([{ dish_id: "D0001", name: "Mysore Masala Dosa" }]);
  });

  it("caps tickets per day", async () => {
    const user = await makeUser({ diet: "veg", city: "Bengaluru" });
    for (let i = 0; i < TICKETS_PER_DAY; i++) await reportIssue(user, { category: "other", details: `issue ${i}` });
    expect(await errorCode(() => reportIssue(user, { category: "other", details: "one more" }))).toBe("RATE_LIMITED");
  });
});

describe("refunds", () => {
  /** A placed order, moved back in time so the simulator says it's been delivered. */
  async function deliveredOrder(user: User, items: { dish_id: string; quantity?: number }[], hoursAgo = 0.5) {
    for (const item of items) await addToCart(user, item);
    const { confirmation_id } = await previewOrder(user);
    const order = await placeOrder(user, { confirmation_id, confirm_over_budget: true });
    await db
      .update(orders)
      .set({ placedAt: new Date(Date.now() - hoursAgo * 3_600_000) })
      .where(eq(orders.id, order.order_id));
    const delivered = await trackOrder(user, { order_id: order.order_id });
    expect(delivered.status).toBe("DELIVERED");
    return delivered;
  }
  const veg = () => makeUser({ diet: "veg", city: "Bengaluru", budget: 2000 });
  const refundedOn = async (orderId: string) =>
    (await db.select({ amount: refunds.amount }).from(refunds).where(eq(refunds.orderId, orderId))).reduce(
      (sum, r) => sum + r.amount,
      0,
    );

  it("refunds a missing dish, and the refund moves from processing to refunded", async () => {
    const user = await veg();
    const order = await deliveredOrder(user, [{ dish_id: "D0001", quantity: 2 }, { dish_id: "D0005" }]);
    const dosa = order.items.find((i) => i.dish_id === "D0001")!;

    const ticket = await reportIssue(user, { category: "missing_item", details: "No dosas", dish_ids: ["D0001"] });
    expect(ticket).toMatchObject({ status: "resolved", already_reported: false });
    expect(ticket.refund).toMatchObject({ amount: 2 * dosa.unit_price, status: "processing" });
    expect(ticket.refund?.refund_id).toMatch(/^rfd_/);
    expect(ticket.next_step).toMatch(/refund of ₹\d+ is approved and processing/);

    await db
      .update(refunds)
      .set({ approvedAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(refunds.ticketId, ticket.ticket_id));
    const [listed] = (await viewTickets(user)).tickets;
    expect(listed.refund?.status).toBe("refunded");
  });

  it("asks which dish instead of guessing, for a delivered order", async () => {
    const user = await veg();
    await deliveredOrder(user, [{ dish_id: "D0001" }]);
    const err = await reportIssue(user, { category: "wrong_item", details: "Got the wrong thing" }).catch((e) => e);
    expect(err).toBeInstanceOf(CommerceError);
    expect(err).toMatchObject({ code: "VALIDATION_ERROR", message: "Which dish was wrong?" });
    expect(err.details.order_items).toEqual([{ dish_id: "D0001", name: "Mysore Masala Dosa", quantity: 1 }]);
    expect((await viewTickets(user)).tickets).toEqual([]);
  });

  it("refunds the whole order when it never arrived, and never more than was paid", async () => {
    const user = await veg();
    const order = await deliveredOrder(user, [{ dish_id: "D0001" }, { dish_id: "D0005" }]);
    const first = await reportIssue(user, { category: "quality", details: "Cold idli", dish_ids: ["D0005"] });
    expect(first.refund?.amount).toBe(order.items.find((i) => i.dish_id === "D0005")!.unit_price);

    const rest = await reportIssue(user, { category: "not_delivered", details: "Actually none of it came" });
    // Delivery is free here, so no fee line; the policy tests cover an order with a fee.
    expect(rest.refund?.lines.map((l) => l.dish_id)).toEqual(["D0001"]);
    expect(rest.dishes.map((d) => d.dish_id)).toEqual(["D0001"]);
    expect(await refundedOn(order.order_id)).toBe(order.total);

    const third = await reportIssue(user, { category: "missing_item", details: "dosa", dish_ids: ["D0001"] });
    expect(third).toMatchObject({
      refund: null,
      status: "resolved",
      resolution: "Those dishes were already refunded.",
    });
    expect(await refundedOn(order.order_id)).toBe(order.total);
  });

  it("refunds once when the same problem is reported twice at the same moment", async () => {
    const user = await veg();
    const order = await deliveredOrder(user, [{ dish_id: "D0001" }]);
    const both = await Promise.all(
      [1, 2].map(() => reportIssue(user, { category: "missing_item", details: "No dosa!", dish_ids: ["D0001"] })),
    );
    expect(both.filter((t) => t.refund).length).toBe(1);
    expect(await refundedOn(order.order_id)).toBe(order.items[0].unit_price);
  });

  it("gives no refund while the order is on its way, then refunds once it shows delivered", async () => {
    const user = await veg();
    await addToCart(user, { dish_id: "D0001" });
    const { confirmation_id } = await previewOrder(user);
    const order = await placeOrder(user, { confirmation_id });
    const early = await reportIssue(user, { category: "not_delivered", details: "Where is it" });
    expect(early).toMatchObject({ refund: null, status: "resolved" });
    expect(early.resolution).toMatch(/still on its way/);

    await db
      .update(orders)
      .set({ placedAt: new Date(Date.now() - 3_600_000) })
      .where(eq(orders.id, order.order_id));
    const later = await reportIssue(user, { category: "not_delivered", details: "It says delivered, nothing came" });
    expect(later.ticket_id).not.toBe(early.ticket_id);
    expect(later.refund?.amount).toBe(order.total);
  });

  it("refunds nothing for a cancelled order or after the 2-day window", async () => {
    const user = await veg();
    await addToCart(user, { dish_id: "D0001" });
    const { confirmation_id } = await previewOrder(user);
    const order = await placeOrder(user, { confirmation_id });
    await cancelOrder(user, { order_id: order.order_id });
    const cancelled = await reportIssue(user, { category: "not_delivered", details: "Never came" });
    expect(cancelled).toMatchObject({ refund: null, status: "resolved" });
    expect(cancelled.resolution).toMatch(/aren't charged/);

    const old = await deliveredOrder(user, [{ dish_id: "D0001" }], 72);
    const late = await reportIssue(user, {
      order_id: old.order_id,
      category: "missing_item",
      details: "From the other day",
      dish_ids: ["D0001"],
    });
    expect(late).toMatchObject({ refund: null, status: "resolved" });
    expect(late.resolution).toMatch(/within 2 days/);
  });

  it(`hands the ${MAX_REFUNDS_PER_30_DAYS + 1}th refund in 30 days to a person`, async () => {
    const user = await veg();
    for (let i = 0; i < MAX_REFUNDS_PER_30_DAYS; i++) {
      await deliveredOrder(user, [{ dish_id: "D0001" }]);
      const ticket = await reportIssue(user, { category: "missing_item", details: "No dosa", dish_ids: ["D0001"] });
      expect(ticket.refund).not.toBeNull();
    }
    await deliveredOrder(user, [{ dish_id: "D0001" }]);
    const review = await reportIssue(user, { category: "missing_item", details: "No dosa", dish_ids: ["D0001"] });
    expect(review).toMatchObject({ refund: null, status: "open" });
    expect(review.resolution).toMatch(/review/);
    expect(review.next_step).toMatch(/Don't promise any money/);
    const refunded = (await viewTickets(user)).tickets.filter((t) => t.refund);
    expect(refunded).toHaveLength(MAX_REFUNDS_PER_30_DAYS);
  });
});
