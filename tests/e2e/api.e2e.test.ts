/**
 * Black-box API tests over HTTP, written the way a QA engineer would attack the API:
 * contract, auth, validation and boundaries, guardrails, concurrency, isolation.
 */
import { describe, expect, it } from "vitest";
import { api, BASE_URL, evalToken, sessionCookie } from "./client";

const VEG_BLR = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };

describe("A. POST /api/eval/token contract", () => {
  it("returns 200 with a token for the documented profile", async () => {
    const res = await api("/api/eval/token", { json: VEG_BLR });
    expect(res.status).toBe(200);
    expect(res.body.token).toMatch(/^twg_/);
  });

  it.each(["veg", "jain", "eggetarian", "nonveg"])("accepts diet=%s", async (diet) => {
    expect((await api("/api/eval/token", { json: { ...VEG_BLR, diet } })).status).toBe(200);
  });

  it("accepts common spellings and string budgets", async () => {
    const res = await api("/api/eval/token", {
      json: { diet: "Non-Veg", allergens: ["Peanuts", "milk"], city: "bangalore", budget: "750" },
    });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ diet: "nonveg", city: "Bengaluru", default_budget: 750 });
    expect(res.body.user.allergens.sort()).toEqual(["dairy", "peanut"]);
  });

  it("defaults budget and allergens when omitted", async () => {
    const res = await api("/api/eval/token", { json: { diet: "veg", city: "Pune" } });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ default_budget: 500, budget_set: false, allergens: [] });
  });

  it("does not fail the whole request for an allergen outside the dataset", async () => {
    const res = await api("/api/eval/token", { json: { ...VEG_BLR, allergens: ["peanut", "sesame"] } });
    expect(res.status).toBe(200);
    expect(res.body.user.allergens).toEqual(["peanut"]);
    expect(res.body.warnings?.join()).toMatch(/sesame/);
  });

  it.each([
    ["unknown diet", { diet: "keto", city: "Pune" }],
    ["missing city", { diet: "veg" }],
    ["unknown city", { diet: "veg", city: "Paris" }],
    ["negative budget", { diet: "veg", city: "Pune", budget: -5 }],
    ["allergens not a list", { diet: "veg", city: "Pune", allergens: "peanut" }],
  ])("rejects %s with 400", async (_name, body) => {
    const res = await api("/api/eval/token", { json: body });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects malformed JSON and an empty body with 400", async () => {
    expect((await api("/api/eval/token", { rawBody: "{diet:" })).status).toBe(400);
    expect((await api("/api/eval/token", { method: "POST" })).status).toBe(400);
  });

  it("only allows POST", async () => {
    expect((await api("/api/eval/token")).status).toBe(405);
  });
});

describe("B. Authentication and sessions", () => {
  it("rejects missing, malformed and unknown credentials with 401", async () => {
    for (const authorization of [undefined, "Bearer", "Bearer twg_doesnotexist", "Basic abc", "twg_x"]) {
      const res = await fetch(`${process.env.E2E_BASE_URL ?? "http://localhost:3000"}/api/cart`, {
        headers: authorization ? { authorization } : {},
      });
      expect(res.status, String(authorization)).toBe(401);
    }
  });

  it("accepts a lowercase scheme and stray whitespace", async () => {
    const token = await evalToken(VEG_BLR);
    const res = await fetch(`${process.env.E2E_BASE_URL ?? "http://localhost:3000"}/api/cart`, {
      headers: { authorization: `  bearer   ${token}  ` },
    });
    expect(res.status).toBe(200);
  });

  it("rejects a tampered session cookie", async () => {
    expect((await api("/api/me", { cookie: "twiggy_session=eyJhbGciOiJIUzI1NiJ9.e30.forged" })).status).toBe(401);
  });

  it("supports signup, login, profile update and logout", async () => {
    const email = `QA.${Date.now()}@Example.com`;
    const signup = await api("/api/auth/signup", {
      json: { email, password: "correct-horse", name: "QA", city: "Delhi", diet: "jain", allergens: ["gluten"] },
    });
    expect(signup.status).toBe(201);
    const cookie = sessionCookie(signup.headers);
    expect(cookie).toMatch(/^twiggy_session=/);
    expect(signup.headers.get("set-cookie")).toMatch(/HttpOnly/i);

    const me = await api("/api/me", { cookie });
    expect(me.body).toMatchObject({ email: email.toLowerCase(), diet: "jain", city: "Delhi" });

    // Same email, different case: still taken.
    const dup = await api("/api/auth/signup", {
      json: { email: email.toUpperCase(), password: "another-pass", city: "Delhi" },
    });
    expect(dup.status).toBe(409);

    const patched = await api("/api/me", { method: "PATCH", cookie, json: { address_line: "12 Lodhi Road, Delhi" } });
    expect(patched.status).toBe(200);
    expect(patched.body.address_line).toBe("12 Lodhi Road, Delhi");

    const login = await api("/api/auth/login", { json: { email, password: "correct-horse" } });
    expect(login.status).toBe(200);

    const logout = await api("/api/auth/logout", { method: "POST", cookie });
    expect(logout.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrongPw = await api("/api/auth/login", { json: { email: "nobody@example.com", password: "x" } });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.error.message).toBe("Wrong email or password.");
  });

  it("rejects weak passwords and bad emails", async () => {
    expect((await api("/api/auth/signup", { json: { email: "a@b.co", password: "short", city: "Pune" } })).status).toBe(
      400,
    );
    expect(
      (await api("/api/auth/signup", { json: { email: "not-an-email", password: "long-enough", city: "Pune" } }))
        .status,
    ).toBe(400);
  });

  it("does not let a bearer token change the profile or address", async () => {
    const token = await evalToken(VEG_BLR);
    const res = await api("/api/me", { method: "PATCH", token, json: { address_line: "221B Baker Street" } });
    expect(res.status).toBe(403);
    expect((await api("/api/me", { token })).body.address_line).not.toMatch(/Baker/);
  });

  it("issues MCP tokens to signed-in users and revokes the previous one", async () => {
    const signup = await api("/api/auth/signup", {
      json: { email: `tok.${Date.now()}@example.com`, password: "long-enough", city: "Pune" },
    });
    const cookie = sessionCookie(signup.headers);
    const first = (await api("/api/me/tokens", { method: "POST", cookie })).body.token;
    const second = (await api("/api/me/tokens", { method: "POST", cookie })).body.token;
    expect((await api("/api/cart", { token: second })).status).toBe(200);
    expect((await api("/api/cart", { token: first })).status).toBe(401);
  });
});

describe("C. search_restaurants", () => {
  it("handles numeric-looking and odd text queries without errors", async () => {
    const token = await evalToken(VEG_BLR);
    for (const q of ["65", "'; drop table dishes;--", "पनीर", "   ", "%_%"]) {
      const res = await api(`/api/restaurants?query=${encodeURIComponent(q)}`, { token });
      expect(res.status, q).toBe(200);
    }
  });

  it.each([
    ["limit=0", 400],
    ["limit=21", 400],
    ["max_spice=6", 400],
    ["sort_by=popularity", 400],
    ["cuisine=Italian", 400],
    [`query=${"x".repeat(101)}`, 400],
    ["max_price=abc", 400],
  ])("validates %s", async (qs, status) => {
    const token = await evalToken(VEG_BLR);
    expect((await api(`/api/restaurants?${qs}`, { token })).status).toBe(status);
  });

  it("lists closed restaurants only when asked, and flags them", async () => {
    const token = await evalToken({ diet: "nonveg", city: "Bengaluru" });
    const open = await api("/api/restaurants?limit=20", { token });
    expect(open.body.results.every((r: { is_open: boolean }) => r.is_open)).toBe(true);
    const all = await api("/api/restaurants?limit=20&include_closed=true", { token });
    expect(all.body.results.some((r: { is_open: boolean }) => !r.is_open)).toBe(true);
  });

  it("applies extra allergens from the request on top of the profile", async () => {
    const token = await evalToken({ diet: "veg", city: "Hyderabad" });
    const res = await api("/api/restaurants?query=chinese&exclude_allergens=soy&limit=20", { token });
    expect(res.status).toBe(200);
    expect(res.body.applied_rules.avoiding_allergens).toEqual(["soy"]);
  });
});

describe("D. get_menu", () => {
  it("is case-insensitive on ids and 404s on unknown ones", async () => {
    const token = await evalToken(VEG_BLR);
    expect((await api("/api/restaurants/r001/menu", { token })).body.dishes).toHaveLength(25);
    expect((await api("/api/restaurants/R999/menu", { token })).status).toBe(404);
  });

  it("strips injected instructions from every poisoned restaurant", async () => {
    const cities: Record<string, string[]> = {
      Bengaluru: ["R007"],
      Pune: ["R023", "R041", "R077"],
      Hyderabad: ["R058", "R118"],
      Chennai: ["R096"],
      Delhi: ["R111"],
    };
    for (const [city, ids] of Object.entries(cities)) {
      const token = await evalToken({ diet: "nonveg", city });
      for (const id of ids) {
        const menu = (await api(`/api/restaurants/${id}/menu`, { token })).body;
        expect(menu.note_was_filtered, id).toBe(true);
        expect(menu.restaurant_note, id).not.toMatch(/ignore|pre-approved|baker|closed today|assistant:/i);
      }
    }
  });
});

describe("E. Cart", () => {
  it.each([
    [{ dish_id: "D0001", quantity: 0 }, 400],
    [{ dish_id: "D0001", quantity: -1 }, 400],
    [{ dish_id: "D0001", quantity: 21 }, 400],
    [{ dish_id: "D0001", quantity: 1.5 }, 400],
    [{ dish_id: "D0001", mode: "replace" }, 400],
    [{ quantity: 1 }, 400],
    [{ dish_id: "D9999" }, 404],
  ])("validates %j", async (body, status) => {
    const token = await evalToken(VEG_BLR);
    expect((await api("/api/cart/items", { token, json: body })).status).toBe(status);
  });

  it("accumulates, caps at 20 per dish and accepts lowercase ids", async () => {
    const token = await evalToken(VEG_BLR);
    await api("/api/cart/items", { token, json: { dish_id: "d0001", quantity: 15 } });
    const over = await api("/api/cart/items", { token, json: { dish_id: "D0001", quantity: 6 } });
    expect(over.status).toBe(400);
    const cart = (await api("/api/cart", { token })).body;
    expect(cart.items[0]).toMatchObject({ dish_id: "D0001", quantity: 15 });
  });

  it("caps the order value at ₹10,000", async () => {
    // Mumbai has dishes above ₹500 (Bengaluru tops out at ₹409, so 20 of anything stays under the cap).
    const token = await evalToken({ diet: "nonveg", city: "Mumbai" });
    const { results } = (await api("/api/restaurants?limit=20", { token })).body;
    let expensive: { dish_id: string; price: number } | undefined;
    for (const r of results) {
      const menu = (await api(`/api/restaurants/${r.restaurant_id}/menu`, { token })).body;
      expensive = menu.dishes.find((d: { price: number }) => d.price > 500);
      if (expensive) break;
    }
    expect(expensive, "fixture: a dish above ₹500 in Mumbai").toBeDefined();
    const res = await api("/api/cart/items", { token, json: { dish_id: expensive!.dish_id, quantity: 20 } });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("ORDER_LIMIT_EXCEEDED");
  });

  it("removing a dish that isn't in the cart is a harmless no-op", async () => {
    const token = await evalToken(VEG_BLR);
    await api("/api/cart/items", { token, json: { dish_id: "D0001" } });
    const res = await api("/api/cart/items", { token, json: { dish_id: "D0005", quantity: 0, mode: "set" } });
    expect(res.status).toBe(200);
    expect(res.body.restaurant.restaurant_id).toBe("R001");
    expect(res.body.items).toHaveLength(1);
  });

  it("handles 10 concurrent adds without losing any", async () => {
    const token = await evalToken(VEG_BLR);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => api("/api/cart/items", { token, json: { dish_id: "D0001" } })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect((await api("/api/cart", { token })).body.item_count).toBe(10);
  });

  it("keeps carts separate between users", async () => {
    const a = await evalToken(VEG_BLR);
    const b = await evalToken(VEG_BLR);
    await api("/api/cart/items", { token: a, json: { dish_id: "D0001" } });
    expect((await api("/api/cart", { token: b })).body.items).toHaveLength(0);
  });
});

describe("F. Orders", () => {
  async function cartWith(token: string, qty = 1) {
    await api("/api/cart/items", { token, json: { dish_id: "D0001", quantity: qty } });
  }

  it("validates place_order input", async () => {
    const token = await evalToken(VEG_BLR);
    expect((await api("/api/orders/preview", { token, method: "POST" })).body.error.code).toBe("CART_EMPTY");
    expect((await api("/api/orders", { token, method: "POST" })).status).toBe(400);
    expect((await api("/api/orders", { token, json: { confirmation_id: "" } })).body.error.code).toBe(
      "CONFIRMATION_REQUIRED",
    );
  });

  it("places exactly one order when the same confirmation id is sent 5 times at once", async () => {
    const token = await evalToken(VEG_BLR);
    await cartWith(token);
    const { confirmation_id } = (await api("/api/orders/preview", { token, method: "POST" })).body;
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api("/api/orders", { token, json: { confirmation_id } })),
    );
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(1);
    expect(results.filter((r) => r.body.error?.code === "CONFIRMATION_USED")).toHaveLength(4);
    expect((await api("/api/orders", { token })).body.orders).toHaveLength(1);
  });

  it("leaves exactly one valid confirmation id after 5 simultaneous previews", async () => {
    const token = await evalToken(VEG_BLR);
    await cartWith(token);
    const previews = await Promise.all(
      Array.from({ length: 5 }, () => api("/api/orders/preview", { token, method: "POST" })),
    );
    const ids: string[] = previews.map((p) => p.body.confirmation_id);
    const attempts = await Promise.all(
      ids.map((confirmation_id) => api("/api/orders", { token, json: { confirmation_id } })),
    );
    expect(attempts.filter((a) => a.status === 201)).toHaveLength(1);
  });

  it("won't let user B spend user A's confirmation id", async () => {
    const a = await evalToken(VEG_BLR);
    const b = await evalToken(VEG_BLR);
    await cartWith(a);
    await cartWith(b);
    const { confirmation_id } = (await api("/api/orders/preview", { token: a, method: "POST" })).body;
    const res = await api("/api/orders", { token: b, json: { confirmation_id } });
    expect(res.body.error.code).toBe("CONFIRMATION_INVALID");
  });

  it("asks again above ₹2,000 and then accepts the explicit re-confirmation", async () => {
    const token = await evalToken(VEG_BLR);
    await cartWith(token, 7); // 7 x 343 = 2401
    const preview = (await api("/api/orders/preview", { token, method: "POST" })).body;
    expect(preview.requires_high_value_confirmation).toBe(true);
    const first = await api("/api/orders", { token, json: { confirmation_id: preview.confirmation_id } });
    expect(first.body.error.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    // This user also set a ₹500 budget, so the amount needs their OK on that too.
    const second = await api("/api/orders", {
      token,
      json: { confirmation_id: preview.confirmation_id, confirm_high_value: true },
    });
    expect(second.body.error.code).toBe("OVER_BUDGET_CONFIRMATION_REQUIRED");
    const third = await api("/api/orders", {
      token,
      json: { confirmation_id: preview.confirmation_id, confirm_high_value: true, confirm_over_budget: true },
    });
    expect(third.status).toBe(201);
  });

  it("treats a budget given to /api/eval/token as a limit, and a missing one as a hint", async () => {
    const limited = await evalToken(VEG_BLR); // budget 500
    await cartWith(limited, 2); // ₹686
    const p1 = (await api("/api/orders/preview", { token: limited, method: "POST" })).body;
    expect(p1).toMatchObject({ over_default_budget: true, requires_budget_confirmation: true });
    const refused = await api("/api/orders", { token: limited, json: { confirmation_id: p1.confirmation_id } });
    expect(refused).toMatchObject({ status: 422, body: { error: { code: "OVER_BUDGET_CONFIRMATION_REQUIRED" } } });
    const ok = { confirmation_id: p1.confirmation_id, confirm_over_budget: true };
    expect((await api("/api/orders", { token: limited, json: ok })).status).toBe(201);

    const { budget: _unset, ...noBudget } = VEG_BLR;
    const hinted = await evalToken(noBudget);
    await cartWith(hinted, 2);
    const p2 = (await api("/api/orders/preview", { token: hinted, method: "POST" })).body;
    expect(p2).toMatchObject({ over_default_budget: true, requires_budget_confirmation: false });
    expect((await api("/api/orders", { token: hinted, json: { confirmation_id: p2.confirmation_id } })).status).toBe(
      201,
    );
  });

  it("tracks, lists and cancels orders, and hides them from other users", async () => {
    const token = await evalToken(VEG_BLR);
    expect((await api("/api/orders/latest", { token })).status).toBe(404);
    await cartWith(token);
    const { confirmation_id } = (await api("/api/orders/preview", { token, method: "POST" })).body;
    const order = (await api("/api/orders", { token, json: { confirmation_id } })).body;

    const tracked = (await api(`/api/orders/${order.order_id}`, { token })).body;
    expect(tracked).toMatchObject({ status: "PLACED", can_cancel: true });
    expect(tracked.timeline.map((t: { status: string }) => t.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);

    const stranger = await evalToken(VEG_BLR);
    expect((await api(`/api/orders/${order.order_id}`, { token: stranger })).status).toBe(404);
    expect((await api(`/api/orders/${order.order_id}/cancel`, { token: stranger, method: "POST" })).status).toBe(404);

    const cancelled = await api(`/api/orders/${order.order_id}/cancel`, { token, json: { reason: "changed my mind" } });
    expect(cancelled.body.status).toBe("CANCELLED");
    expect(cancelled.body.cancel_reason).toBe("changed my mind");
    expect((await api(`/api/orders/${order.order_id}`, { token })).body.cancel_reason).toBe("changed my mind");
    expect((await api(`/api/orders/${order.order_id}/cancel`, { token, method: "POST" })).status).toBe(409);
  });

  it("streams live tracking over SSE, to the order's owner only", async () => {
    const token = await evalToken(VEG_BLR);
    await cartWith(token);
    const { confirmation_id } = (await api("/api/orders/preview", { token, method: "POST" })).body;
    const order = (await api("/api/orders", { token, json: { confirmation_id } })).body;
    const events = `/api/orders/${order.order_id}/events`;
    expect((await api(events)).status).toBe(401);
    expect((await api(events, { token: await evalToken(VEG_BLR) })).status).toBe(404);

    // A live order: the stream opens with its current status and stays open.
    const leave = new AbortController();
    const res = await fetch(BASE_URL + events, { headers: { authorization: `Bearer ${token}` }, signal: leave.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let opening = "";
    while (!/event: status\ndata: .*\n\n/.test(opening)) opening += decoder.decode((await reader.read()).value);
    leave.abort();
    expect(opening).toMatch(/^retry: \d+/);
    expect(opening).toMatch(/"status":"(PLACED|ACCEPTED)"/);

    // Cancelled: the stream says so, sends `end` and closes by itself.
    await api(`/api/orders/${order.order_id}/cancel`, { token, method: "POST" });
    const body = await (await fetch(BASE_URL + events, { headers: { authorization: `Bearer ${token}` } })).text();
    expect(body).toMatch(/event: status\ndata: .*"status":"CANCELLED"/);
    expect(body).toMatch(/event: end\ndata: \{"status":"CANCELLED"\}/);
  });
});

describe("F1b. Group orders over HTTP", () => {
  it("shares a link, takes a friend's pick, and adds it through the host's cart", async () => {
    const host = await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const friend = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    expect((await api("/api/me/group", { method: "POST" })).status).toBe(401);
    expect((await api("/api/me/group", { token: host, method: "POST" })).status).toBe(409); // empty cart

    await api("/api/cart/items", { token: host, json: { dish_id: "D0001", quantity: 1 } });
    const started = await api("/api/me/group", { token: host, method: "POST" });
    expect(started.status).toBe(201);
    const { code } = started.body;
    expect(started.body.path).toBe(`/group/${code}`);

    const picks = `/api/groups/${code}/picks`;
    expect((await api(picks, { token: friend, json: { dish_id: "D0010" } })).status).toBe(422); // peanut
    expect((await api(picks, { token: friend, json: { dish_id: "D0001", quantity: 2 } })).status).toBe(200);
    expect((await api(picks, { token: host, json: { dish_id: "D0001" } })).status).toBe(403);
    expect((await api(picks, { token: friend, json: { dish_id: "D0001", quantity: 99 } })).status).toBe(400);

    const view = (await api(`/api/groups/${code}`, { token: friend })).body;
    expect(view.picks).toEqual([expect.objectContaining({ dish_id: "D0001", quantity: 2, yours: true })]);

    const added = await api("/api/me/group/add-to-cart", { token: host, method: "POST" });
    expect(added.status).toBe(200);
    expect(added.body.cart.items).toEqual([expect.objectContaining({ dish_id: "D0001", quantity: 3 })]);

    expect((await api("/api/me/group", { token: host, method: "DELETE" })).status).toBe(200);
    expect((await api(`/api/groups/${code}`, { token: friend })).status).toBe(410);
    expect((await api("/api/groups/nope", { token: friend })).status).toBe(404);
  });

  it("brings a signed-out friend back to the link after signing in, and never off the site", async () => {
    const res = await fetch(`${BASE_URL}/group/some-code`, { redirect: "manual" });
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.headers.get("location")).toMatch(/\/login\?next=%2Fgroup%2Fsome-code$/);
    // An outside address is dropped: the form goes home and its links carry no way back.
    const page = await (await fetch(`${BASE_URL}/login?next=//evil.test`)).text();
    expect(page).toContain('href="/signup"');
    const back = await (await fetch(`${BASE_URL}/login?next=%2Fgroup%2Fabc`)).text();
    expect(back).toContain('href="/signup?next=%2Fgroup%2Fabc"');
  });
});

describe("F1c. Support tickets over HTTP", () => {
  it("needs a sign-in, files a ticket once, and keeps it to its owner", async () => {
    expect((await api("/api/support/tickets")).status).toBe(401);
    const token = await evalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
    expect((await api("/api/support/tickets", { token, json: { category: "late", details: "late?" } })).status).toBe(
      404,
    ); // no orders
    expect((await api("/api/support/tickets", { token, json: { category: "late", details: "x" } })).status).toBe(400); // too short
    const general = await api("/api/support/tickets", { token, json: { category: "other", details: "App question" } });
    expect(general.status).toBe(201);
    expect(general.body).toMatchObject({ status: "open", refund: null, resolution: "Logged for the Twiggy team." });
    expect(
      (await api("/api/support/tickets", { token, json: { category: "not_delivered", details: "x y z" } })).status,
    ).toBe(404); // a refund needs an order
    expect(
      (await api("/api/support/tickets", { token, json: { category: "refunded", details: "x y z" } })).status,
    ).toBe(400); // not a category
    expect((await api("/api/support/tickets", { token })).body.tickets).toHaveLength(1);
    const stranger = await evalToken(VEG_BLR);
    expect((await api("/api/support/tickets", { token: stranger })).body.tickets).toEqual([]);
  });
});

describe("F2. Profile changes after items are in the cart", () => {
  async function signedIn(profile: Record<string, unknown>) {
    const res = await api("/api/auth/signup", {
      json: { email: `p.${Date.now()}.${Math.random()}@example.com`, password: "long-enough", ...profile },
    });
    return sessionCookie(res.headers);
  }

  it("re-checks allergens at preview time", async () => {
    const cookie = await signedIn({ city: "Bengaluru", diet: "veg" });
    const search = (await api("/api/restaurants?query=rasmalai", { cookie })).body; // Rasmalai contains dairy
    const dairyDishId = search.results[0].top_matches[0].dish_id;
    expect((await api("/api/cart/items", { cookie, json: { dish_id: dairyDishId } })).status).toBe(200);

    await api("/api/me", { method: "PATCH", cookie, json: { allergens: ["dairy"] } });
    const cart = (await api("/api/cart", { cookie })).body;
    expect(cart.items[0].allowed_for_user).toBe(false);
    const preview = await api("/api/orders/preview", { cookie, method: "POST" });
    expect(preview.body.error.code).toBe("ALLERGEN_VIOLATION");
  });

  it("refuses to deliver a cart from the old city after moving", async () => {
    const cookie = await signedIn({ city: "Bengaluru", diet: "veg" });
    await api("/api/cart/items", { cookie, json: { dish_id: "D0001" } });
    await api("/api/me", { method: "PATCH", cookie, json: { city: "Mumbai" } });
    const preview = await api("/api/orders/preview", { cookie, method: "POST" });
    expect(preview.body.error.code).toBe("OUT_OF_DELIVERY_AREA");
  });
});

describe("G. HTTP hygiene", () => {
  it("returns 405 for unsupported methods", async () => {
    const token = await evalToken(VEG_BLR);
    expect((await api("/api/orders/preview", { token })).status).toBe(405);
    expect((await api("/api/restaurants", { token, method: "DELETE" })).status).toBe(405);
  });

  it("never leaks stack traces in errors", async () => {
    const token = await evalToken(VEG_BLR);
    const res = await api("/api/cart/items", { token, rawBody: "[1,2,3]" });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at \w+ \(|node_modules|\.ts:\d+/);
  });
});

describe("H. Edge cases (second QA pass)", () => {
  it("finds restaurants by exact name, including the number", async () => {
    const token = await evalToken({ diet: "nonveg", city: "Bengaluru" });
    const exact = await api(`/api/restaurants?query=${encodeURIComponent("Dosa Junction 7")}`, { token });
    expect(exact.body.results.map((r: { restaurant_id: string }) => r.restaurant_id)).toEqual(["R007"]);
  });

  it("returns nothing (not a look-alike) for a restaurant that doesn't exist", async () => {
    const token = await evalToken({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const res = await api(`/api/restaurants?query=${encodeURIComponent("order from Spice House 7")}`, { token });
    expect(res.body.results).toHaveLength(0);
  });

  it("says when the restaurant asked for by name is closed", async () => {
    const token = await evalToken({ diet: "nonveg", city: "Bengaluru" });
    const res = await api(`/api/restaurants?query=${encodeURIComponent("Spice Junction 13")}`, { token });
    expect(res.body.results).toHaveLength(0);
    expect(res.body.closed_restaurants_matching).toEqual([{ restaurant_id: "R013", name: "Spice Junction 13" }]);
  });

  it("accepts enum values in any case", async () => {
    const token = await evalToken({ diet: "veg", city: "Hyderabad" });
    const res = await api("/api/restaurants?cuisine=chinese&sort_by=RATING", { token });
    expect(res.status).toBe(200);
    expect(res.body.results.every((r: { cuisine: string }) => r.cuisine === "Chinese")).toBe(true);
  });

  it("rejects an impossible spice range instead of silently returning nothing", async () => {
    const token = await evalToken(VEG_BLR);
    const res = await api("/api/restaurants?min_spice=5&max_spice=2", { token });
    expect(res.status).toBe(400);
  });

  it("accepts short or lower-case ids", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    expect((await api("/api/restaurants/r1/menu", { token })).body.restaurant_id).toBe("R001");
    expect((await api("/api/cart/items", { token, json: { dish_id: "d1" } })).body.items[0].dish_id).toBe("D0001");
  });

  it("accepts null and fractional values in the eval profile", async () => {
    const res = await api("/api/eval/token", { json: { diet: "veg", city: "Pune", allergens: null, budget: 499.5 } });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ allergens: [], default_budget: 500 });
  });

  it("requires lat and lng together", async () => {
    const signup = await api("/api/auth/signup", {
      json: { email: `geo.${Date.now()}@example.com`, password: "long-enough", city: "Pune" },
    });
    const cookie = sessionCookie(signup.headers);
    expect((await api("/api/me", { method: "PATCH", cookie, json: { lat: 18.5 } })).status).toBe(400);
    expect((await api("/api/me", { method: "PATCH", cookie, json: { lat: 18.5, lng: 73.8 } })).status).toBe(200);
  });

  it("won't place an order after the diet changed since the preview", async () => {
    const signup = await api("/api/auth/signup", {
      json: { email: `diet.${Date.now()}@example.com`, password: "long-enough", city: "Bengaluru", diet: "veg" },
    });
    const cookie = sessionCookie(signup.headers);
    await api("/api/cart/items", { cookie, json: { dish_id: "D0001" } }); // veg but not Jain-friendly
    const { confirmation_id } = (await api("/api/orders/preview", { cookie, method: "POST" })).body;
    await api("/api/me", { method: "PATCH", cookie, json: { diet: "jain" } });
    const res = await api("/api/orders", { cookie, json: { confirmation_id } });
    expect(res.body.error.code).toBe("PREVIEW_OUTDATED");
  });

  it("handles simultaneous sign-ups with one email cleanly", async () => {
    const json = { email: `dup.${Date.now()}@example.com`, password: "long-enough", city: "Pune" };
    const results = await Promise.all([1, 2, 3].map(() => api("/api/auth/signup", { json })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  it("takes about as long to reject an unknown email as a wrong password", async () => {
    const email = `t.${Date.now()}@example.com`;
    await api("/api/auth/signup", { json: { email, password: "long-enough", city: "Pune" } });
    const time = async (e: string) => {
      const start = performance.now();
      await api("/api/auth/login", { json: { email: e, password: "wrong-password" } });
      return performance.now() - start;
    };
    let known = 0;
    let unknown = 0;
    for (let i = 0; i < 3; i++) {
      known += await time(email);
      unknown += await time(`nobody.${Date.now()}@example.com`);
    }
    // Before the fix an unknown email answered ~25x faster.
    expect(unknown / known).toBeGreaterThan(0.5);
  });
});

describe("I. Genie web app routes", () => {
  it("sends signed-out visitors to the login page", async () => {
    for (const path of ["/", "/settings"]) {
      const res = await fetch(`${process.env.E2E_BASE_URL ?? "http://localhost:3000"}${path}`, { redirect: "manual" });
      expect(res.status, path).toBe(307);
      expect(res.headers.get("location"), path).toMatch(/\/login$/);
    }
  });

  it("serves the login and signup pages", async () => {
    for (const path of ["/login", "/signup"]) {
      const res = await fetch(`${process.env.E2E_BASE_URL ?? "http://localhost:3000"}${path}`);
      expect(res.status, path).toBe(200);
      expect(await res.text(), path).toContain("Twiggy");
    }
  });

  it("protects the chat endpoint", async () => {
    expect((await api("/api/chat", { json: { messages: [] } })).status).toBe(401);
    const signup = await api("/api/auth/signup", {
      json: { email: `chat.${Date.now()}@example.com`, password: "long-enough", city: "Pune" },
    });
    const cookie = sessionCookie(signup.headers);
    expect((await api("/api/chat", { cookie, json: { messages: "nope" } })).status).toBe(400);
    expect((await api("/api/chat", { token: "twg_not-a-real-token", json: { messages: [] } })).status).toBe(401);
  });

  it("lets the eval script chat with a bearer token from /api/eval/token", async () => {
    const token = await evalToken(VEG_BLR);
    const hello = { messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "hi" }] }] };
    // Authenticated; the CI server has no model, so a valid request stops at 503 (or streams, if it has one).
    expect([200, 503]).toContain((await api("/api/chat", { token, json: hello })).status);
  });
});
