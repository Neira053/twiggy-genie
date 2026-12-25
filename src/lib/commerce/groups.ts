/**
 * Group orders: the host shares a link, signed-in friends pick dishes from the same
 * restaurant, and the host adds the picks to their own cart.
 *
 * Guardrails stay in code at both steps. A friend can only pick dishes that fit the
 * friend's own diet and allergens. Adding the picks goes through the host's normal
 * add_to_cart, so the host's checks apply too (the host places and receives the
 * order), and ordering still needs a preview and the host's yes. Nothing here
 * touches the confirmation flow.
 */
import { randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { dishes, groupOrders, groupPicks, restaurants, users, type GroupOrder, type User } from "@/db/schema";
import { checkDish, type Diet } from "@/lib/diet";
import { CommerceError } from "@/lib/errors";
import { addToCart, viewCart } from "./cart";
import { userAllergens } from "./eligibility";
import { normalizeDishId } from "./ids";
import type { CartOutput } from "./schemas";

/** How long a share link works. */
export const GROUP_HOURS = 3;
/** Picks waiting for the host, per group. */
export const MAX_WAITING_PICKS = 50;

export const PickInput = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(20).default(1),
  mode: z.enum(["add", "set"]).default("add"),
});
export type PickInput = z.infer<typeof PickInput>;

export type GroupPickOutput = {
  pick_id: string;
  dish_id: string;
  name: string;
  price: number;
  veg_type: "veg" | "egg" | "nonveg";
  quantity: number;
  /** First name only: friends see each other's picks, not their profiles. */
  by: string;
  yours: boolean;
  status: "pending" | "added" | "refused";
  note: string | null;
};

export type GroupOutput = {
  code: string;
  path: string;
  host_name: string;
  you_are_host: boolean;
  restaurant: { restaurant_id: string; name: string; is_open: boolean };
  expires_at: string;
  picks: GroupPickOutput[];
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "A friend";
const isOpen = (g: GroupOrder, now = new Date()) => !g.closedAt && g.expiresAt > now;

async function present(group: GroupOrder, viewer: User): Promise<GroupOutput> {
  const [host] = await db.select({ name: users.name }).from(users).where(eq(users.id, group.hostUserId));
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, group.restaurantId));
  const picks = await db
    .select({ pick: groupPicks, dish: dishes, by: users.name })
    .from(groupPicks)
    .innerJoin(dishes, eq(dishes.id, groupPicks.dishId))
    .innerJoin(users, eq(users.id, groupPicks.userId))
    .where(eq(groupPicks.groupId, group.id))
    .orderBy(asc(groupPicks.addedAt));
  return {
    code: group.code,
    path: `/group/${group.code}`,
    host_name: firstName(host?.name ?? ""),
    you_are_host: viewer.id === group.hostUserId,
    restaurant: { restaurant_id: restaurant.id, name: restaurant.name, is_open: restaurant.isOpen },
    expires_at: group.expiresAt.toISOString(),
    picks: picks.map(({ pick, dish, by }) => ({
      pick_id: pick.id,
      dish_id: dish.id,
      name: dish.name,
      price: dish.price,
      veg_type: dish.vegType,
      quantity: pick.quantity,
      by: firstName(by),
      yours: pick.userId === viewer.id,
      status: pick.status,
      note: pick.note,
    })),
  };
}

async function openGroupOf(host: User): Promise<GroupOrder | null> {
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(
      and(eq(groupOrders.hostUserId, host.id), isNull(groupOrders.closedAt), gt(groupOrders.expiresAt, new Date())),
    )
    .limit(1);
  return group ?? null;
}

async function openGroupByCode(code: string): Promise<GroupOrder> {
  const [group] = await db.select().from(groupOrders).where(eq(groupOrders.code, code)).limit(1);
  if (!group)
    throw new CommerceError("NOT_FOUND", "This group order link doesn't exist.", "Check the link with the host.");
  if (!isOpen(group)) {
    throw new CommerceError("GROUP_CLOSED", "This group order has ended.", "Ask the host for a new link.");
  }
  return group;
}

// ---------- The host ----------

/** Starts sharing (or returns the link already shared) for the restaurant in the host's cart. */
export async function startGroup(host: User): Promise<GroupOutput> {
  const cart = await viewCart(host);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new CommerceError(
      "CART_EMPTY",
      "Add a dish first, so your friends know which restaurant you're ordering from.",
      "Pick a restaurant, then start the group order.",
    );
  }
  const current = await openGroupOf(host);
  if (current?.restaurantId === cart.restaurant.restaurant_id) return present(current, host);
  if (current) await db.update(groupOrders).set({ closedAt: new Date() }).where(eq(groupOrders.id, current.id));
  const [group] = await db
    .insert(groupOrders)
    .values({
      code: randomBytes(16).toString("base64url"),
      hostUserId: host.id,
      restaurantId: cart.restaurant.restaurant_id,
      expiresAt: new Date(Date.now() + GROUP_HOURS * 3_600_000),
    })
    .returning();
  return present(group, host);
}

export async function currentGroup(host: User): Promise<GroupOutput | null> {
  const group = await openGroupOf(host);
  return group ? present(group, host) : null;
}

/** Stops sharing the host's link. Called when the host taps Stop, and after an order is placed. */
export async function closeGroups(host: User): Promise<void> {
  await db
    .update(groupOrders)
    .set({ closedAt: new Date() })
    .where(and(eq(groupOrders.hostUserId, host.id), isNull(groupOrders.closedAt)));
}

/**
 * Puts the waiting picks in the host's cart through the host's own add_to_cart, so
 * every guardrail applies; a pick it refuses is marked with the reason. Picks are
 * claimed first, so tapping twice can't add them twice.
 */
export async function addPicksToCart(host: User): Promise<{ cart: CartOutput; group: GroupOutput }> {
  const group = await openGroupOf(host);
  if (!group) throw new CommerceError("NOT_FOUND", "You have no group order open.", "Start one from your order panel.");
  const claimed = await db
    .update(groupPicks)
    .set({ status: "added" })
    .where(and(eq(groupPicks.groupId, group.id), eq(groupPicks.status, "pending")))
    .returning();
  for (const pick of claimed) {
    try {
      await addToCart(host, { dish_id: pick.dishId, quantity: pick.quantity, mode: "add" });
    } catch (err) {
      if (!(err instanceof CommerceError)) throw err;
      await db.update(groupPicks).set({ status: "refused", note: err.message }).where(eq(groupPicks.id, pick.id));
    }
  }
  return { cart: await viewCart(host), group: await present(group, host) };
}

// ---------- Friends ----------

export async function viewGroup(viewer: User, code: string): Promise<GroupOutput> {
  return present(await openGroupByCode(code), viewer);
}

/** A friend picks a dish (mode "add"), changes how many (mode "set"), or removes it (set 0). */
export async function pickDish(friend: User, code: string, input: PickInput): Promise<GroupOutput> {
  const group = await openGroupByCode(code);
  if (friend.id === group.hostUserId) {
    throw new CommerceError(
      "FORBIDDEN",
      "This is your own group order: add your dishes in the chat with Genie.",
      "The host orders through their cart.",
    );
  }
  const dishId = normalizeDishId(input.dish_id);
  const pending = and(
    eq(groupPicks.groupId, group.id),
    eq(groupPicks.userId, friend.id),
    eq(groupPicks.dishId, dishId),
    eq(groupPicks.status, "pending"),
  );
  if (input.mode === "set" && input.quantity === 0) {
    await db.delete(groupPicks).where(pending); // removing is always allowed
    return present(group, friend);
  }
  if (input.quantity === 0) {
    throw new CommerceError(
      "INVALID_QUANTITY",
      "Quantity must be at least 1.",
      "To remove a pick use mode 'set' with 0.",
    );
  }

  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, dishId))
    .limit(1);
  if (!row || row.dish.restaurantId !== group.restaurantId) {
    throw new CommerceError("NOT_FOUND", "That dish isn't on this restaurant's menu.", "Pick from the menu shown.");
  }
  // The friend's own diet and allergens decide what the friend may pick.
  const check = checkDish(row.dish, friend.diet as Diet, userAllergens(friend).allergens);
  if (!check.allowed) {
    throw new CommerceError(
      check.dietOk ? "ALLERGEN_VIOLATION" : "DIET_VIOLATION",
      `Can't add ${row.dish.name}: ${check.reasons.join("; ")}.`,
      "Pick a dish that fits your profile.",
      { dish_id: row.dish.id, reasons: check.reasons },
    );
  }
  if (!row.restaurant.isOpen) {
    throw new CommerceError("RESTAURANT_CLOSED", `${row.restaurant.name} is closed right now.`, "Try again later.");
  }

  await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(groupPicks).where(pending).for("update");
    const quantity = input.mode === "set" ? input.quantity : (existing?.quantity ?? 0) + input.quantity;
    if (quantity > 20) {
      throw new CommerceError("INVALID_QUANTITY", "At most 20 of one dish.", "Pick a smaller number.");
    }
    if (existing) {
      await tx.update(groupPicks).set({ quantity }).where(eq(groupPicks.id, existing.id));
      return;
    }
    const [{ waiting }] = await tx
      .select({ waiting: sql<number>`count(*)::int` })
      .from(groupPicks)
      .where(and(eq(groupPicks.groupId, group.id), eq(groupPicks.status, "pending")));
    if (waiting >= MAX_WAITING_PICKS) {
      throw new CommerceError(
        "ORDER_LIMIT_EXCEEDED",
        "This group order has enough picks for now.",
        "Wait for the host.",
      );
    }
    await tx.insert(groupPicks).values({ groupId: group.id, userId: friend.id, dishId, quantity });
  });
  return present(group, friend);
}
