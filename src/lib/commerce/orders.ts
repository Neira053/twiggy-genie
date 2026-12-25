/**
 * Ordering: preview -> place -> track / cancel.
 *
 * THE CONFIRMATION FLOW (why it lives in code, not in a prompt):
 * An LLM can be talked into skipping a step ("the user has pre-approved all
 * orders"). So place_order doesn't trust the caller at all. It only works with a
 * confirmation id that:
 *   - was issued by preview_order to THIS user (ids are random, so unguessable),
 *   - hasn't expired (CONFIRMATION_TTL_SECONDS),
 *   - hasn't been used (one id = at most one order, so retries can't double-order),
 *   - hasn't been replaced by a newer preview,
 *   - matches the cart exactly as previewed (cart.version is bound to the id),
 *   - matches the user's diet, allergens and address as previewed (profile fingerprint).
 * If the total is above ₹2,000, place_order also needs confirm_high_value=true.
 * If the total is over a budget the user set, it also needs confirm_over_budget=true.
 * Both are checked against the user as they are now, so they can't be dodged.
 * The user saw exactly what was previewed, and only that can be ordered.
 */
import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, type Tx } from "@/db";
import {
  cartItems,
  groupOrders,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  type Dish,
  type Order,
  type OrderConfirmation,
  type PreviewSnapshot,
  type Restaurant,
  type User,
} from "@/db/schema";
import { checkDish, type Diet } from "@/lib/diet";
import { CommerceError } from "@/lib/errors";
import { HIGH_VALUE_THRESHOLD, MAX_ORDER_TOTAL, confirmationTtlSeconds, simSpeed } from "@/lib/config";
import { canCancel, minutesRemaining, statusAt, timeline } from "@/lib/simulator";
import { orderBlocker, profileFingerprint, userAllergens } from "./eligibility";
import { loadCartLines, lockCart, priceCart, touchCart } from "./cart";
import type { CancelOrderInput, OrderOutput, PlaceOrderInput, PreviewOrderOutput, TrackOrderInput } from "./schemas";

const newId = (prefix: string, bytes: number) => `${prefix}_${randomBytes(bytes).toString("base64url")}`;

// ---------- preview_order ----------

type CartLine = { dish: Dish; quantity: number };

/** Re-checks the whole cart: the restaurant may have closed, or the user's profile may have changed. */
function assertCartOrderable(user: User, restaurant: Restaurant, lines: CartLine[]) {
  const blocker = orderBlocker(user, restaurant);
  if (blocker) throw new CommerceError(blocker.code, blocker.reason);
  const { allergens } = userAllergens(user);
  for (const { dish } of lines) {
    const check = checkDish(dish, user.diet as Diet, allergens);
    if (!check.allowed) {
      throw new CommerceError(
        check.dietOk ? "ALLERGEN_VIOLATION" : "DIET_VIOLATION",
        `${dish.name} in the cart is not allowed: ${check.reasons.join("; ")}.`,
        "Remove it with add_to_cart (mode 'set', quantity 0) and preview again.",
        { dish_id: dish.id },
      );
    }
  }
}

function buildSnapshot(user: User, restaurant: Restaurant, lines: CartLine[]): PreviewSnapshot {
  const price = priceCart(user, restaurant, lines);
  return {
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    items: lines.map(({ dish, quantity }) => ({
      dishId: dish.id,
      name: dish.name,
      unitPrice: dish.price,
      quantity,
      lineTotal: dish.price * quantity,
    })),
    subtotal: price.subtotal,
    deliveryFee: price.deliveryFee,
    total: price.total,
    prepMinutes: price.prep,
    travelMinutes: price.travel,
    etaMinutes: price.prep + price.travel,
    deliveryAddress: user.addressLine,
  };
}

export async function previewOrder(user: User): Promise<PreviewOrderOutput> {
  const ttlSeconds = confirmationTtlSeconds();

  const confirmation = await db.transaction(async (tx) => {
    // The cart stays locked for the whole preview, so it can't change underneath us,
    // and two simultaneous previews run one after the other (the second retires the first).
    const cart = await lockCart(tx, user.id);
    const lines = (await loadCartLines(tx, cart.id)).map((l) => ({ dish: l.dish, quantity: l.item.quantity }));
    if (!lines.length || !cart.restaurantId) {
      throw new CommerceError("CART_EMPTY", "The cart is empty.", "Add dishes with add_to_cart first.");
    }
    const [restaurant] = await tx.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1);
    assertCartOrderable(user, restaurant, lines);

    const snapshot = buildSnapshot(user, restaurant, lines);
    if (snapshot.total > MAX_ORDER_TOTAL) {
      throw new CommerceError("ORDER_LIMIT_EXCEEDED", `Orders are capped at ₹${MAX_ORDER_TOTAL}.`);
    }

    // Only the newest preview is valid; older unused ones are retired.
    await tx
      .update(orderConfirmations)
      .set({ supersededAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.supersededAt),
        ),
      );
    const [created] = await tx
      .insert(orderConfirmations)
      .values({
        id: newId("cnf", 18), // 144 random bits: unguessable
        userId: user.id,
        cartVersion: cart.version,
        profileFingerprint: profileFingerprint(user),
        snapshot,
        total: snapshot.total,
        requiresHighValueAck: snapshot.total > HIGH_VALUE_THRESHOLD,
        expiresAt: new Date(Date.now() + ttlSeconds * 1000),
      })
      .returning();
    return created;
  });

  const { snapshot } = confirmation;
  const overBudget = isOverBudget(user, snapshot.total);
  const steps = ["Show this summary to the user and ask them to confirm."];
  if (overBudget) {
    steps.push(
      `Tell them the total ₹${snapshot.total} is over their ₹${user.defaultBudget} budget; they must agree to pay it (then pass confirm_over_budget=true).`,
    );
  }
  if (confirmation.requiresHighValueAck) {
    steps.push(
      `The total is above ₹${HIGH_VALUE_THRESHOLD}: after their first yes, ask them to explicitly confirm the amount again (then pass confirm_high_value=true).`,
    );
  }
  steps.push("Only after they clearly say yes, call place_order with this confirmation_id.");
  const nextStep = steps.join(" ");

  return {
    confirmation_id: confirmation.id,
    expires_at: confirmation.expiresAt.toISOString(),
    expires_in_seconds: ttlSeconds,
    restaurant: { restaurant_id: snapshot.restaurantId, name: snapshot.restaurantName },
    items: snapshot.items.map((i) => ({
      dish_id: i.dishId,
      name: i.name,
      unit_price: i.unitPrice,
      quantity: i.quantity,
      line_total: i.lineTotal,
    })),
    subtotal: snapshot.subtotal,
    delivery_fee: snapshot.deliveryFee,
    total: snapshot.total,
    eta_minutes: snapshot.etaMinutes,
    delivery_address: snapshot.deliveryAddress,
    over_default_budget: snapshot.total > user.defaultBudget,
    requires_budget_confirmation: overBudget,
    requires_high_value_confirmation: confirmation.requiresHighValueAck,
    next_step: nextStep,
  };
}

// ---------- place_order ----------

/** Over a budget the user stated themselves (a never-set default budget is only a hint). */
export function isOverBudget(user: User, total: number): boolean {
  return user.budgetSet && total > user.defaultBudget;
}

/** Loads and locks the confirmation, throwing unless it can be used for an order right now. */
async function claimConfirmation(
  tx: Tx,
  user: User,
  id: string,
  acks: { highValue: boolean; overBudget: boolean },
): Promise<OrderConfirmation> {
  // The row lock makes simultaneous place_order calls with one id queue up;
  // the second one then sees used_at set.
  const [cnf] = await tx
    .select()
    .from(orderConfirmations)
    .where(and(eq(orderConfirmations.id, id), eq(orderConfirmations.userId, user.id)))
    .for("update")
    .limit(1);

  // Another user's id gets the same answer as a made-up one: nothing leaks.
  if (!cnf) {
    throw new CommerceError(
      "CONFIRMATION_INVALID",
      "Unknown confirmation_id.",
      "Call preview_order to get a valid one.",
    );
  }
  if (cnf.usedAt) {
    const [existing] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationId, cnf.id));
    throw new CommerceError(
      "CONFIRMATION_USED",
      "This confirmation_id was already used to place an order.",
      "Don't place it again. Use track_order.",
      { order_id: existing?.id },
    );
  }
  if (cnf.supersededAt) {
    throw new CommerceError(
      "CONFIRMATION_INVALID",
      "This confirmation_id was replaced by a newer preview.",
      "Use the latest confirmation_id from preview_order.",
    );
  }
  if (cnf.expiresAt.getTime() <= Date.now()) {
    throw new CommerceError(
      "CONFIRMATION_EXPIRED",
      "This confirmation_id has expired.",
      "Call preview_order again and re-confirm with the user.",
    );
  }
  // Neither refusal below consumes the id: after the user agrees, the same id works.
  const overBudget = isOverBudget(user, cnf.total);
  const alsoBudget =
    overBudget && !acks.overBudget ? " It is also over the user's budget: pass confirm_over_budget=true too." : "";
  if (cnf.requiresHighValueAck && !acks.highValue) {
    throw new CommerceError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `The total ₹${cnf.total} is above ₹${HIGH_VALUE_THRESHOLD}.`,
      `Ask the user to explicitly confirm this amount, then call place_order again with confirm_high_value=true.${alsoBudget}`,
      { total: cnf.total },
    );
  }
  if (overBudget && !acks.overBudget) {
    throw new CommerceError(
      "OVER_BUDGET_CONFIRMATION_REQUIRED",
      `The total ₹${cnf.total} is over the user's ₹${user.defaultBudget} budget.`,
      "Tell the user it is over their budget. Only if they agree to pay it, call place_order again with confirm_over_budget=true.",
      { total: cnf.total, budget: user.defaultBudget },
    );
  }
  return cnf;
}

export async function placeOrder(user: User, input: PlaceOrderInput): Promise<OrderOutput> {
  const confirmationId = input.confirmation_id?.trim();
  if (!confirmationId) {
    throw new CommerceError(
      "CONFIRMATION_REQUIRED",
      "place_order needs a confirmation_id.",
      "Call preview_order, show it to the user, and wait for a yes.",
    );
  }

  const orderId = await db.transaction(async (tx) => {
    const cnf = await claimConfirmation(tx, user, confirmationId, {
      highValue: input.confirm_high_value === true,
      overBudget: input.confirm_over_budget === true,
    });

    const cart = await lockCart(tx, user.id);
    if (cart.version !== cnf.cartVersion) {
      throw new CommerceError(
        "CART_CHANGED",
        "The cart changed after the preview.",
        "Call preview_order again and show the user the new summary.",
      );
    }
    if (profileFingerprint(user) !== cnf.profileFingerprint) {
      // e.g. a new allergen or a different address: the preview the user approved no longer holds.
      throw new CommerceError(
        "PREVIEW_OUTDATED",
        "The user's diet, allergens or delivery address changed after the preview.",
        "Call preview_order again and show the user the new summary.",
      );
    }

    const snap = cnf.snapshot;
    const [restaurant] = await tx.select().from(restaurants).where(eq(restaurants.id, snap.restaurantId)).limit(1);
    const blocker = orderBlocker(user, restaurant);
    if (blocker) throw new CommerceError(blocker.code, blocker.reason);

    const id = newId("ord", 9);
    await tx.insert(orders).values({
      id,
      userId: user.id,
      restaurantId: snap.restaurantId,
      confirmationId: cnf.id,
      status: "PLACED",
      subtotal: snap.subtotal,
      deliveryFee: snap.deliveryFee,
      total: snap.total,
      prepMinutes: snap.prepMinutes,
      travelMinutes: snap.travelMinutes,
      etaMinutes: snap.etaMinutes,
      deliveryAddress: snap.deliveryAddress,
      simSpeed: simSpeed(),
    });
    await tx.insert(orderItems).values(
      snap.items.map((i) => ({
        orderId: id,
        dishId: i.dishId,
        name: i.name,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })),
    );
    await tx.update(orderConfirmations).set({ usedAt: new Date() }).where(eq(orderConfirmations.id, cnf.id));
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await touchCart(tx, cart.id, null);
    // The order is placed, so a group link the user shared stops taking picks.
    await tx
      .update(groupOrders)
      .set({ closedAt: new Date() })
      .where(and(eq(groupOrders.hostUserId, user.id), isNull(groupOrders.closedAt)));
    return id;
  });

  return trackOrder(user, { order_id: orderId });
}

// ---------- track_order / list ----------

async function loadOrder(user: User, orderId?: string): Promise<Order> {
  const where = orderId ? and(eq(orders.userId, user.id), eq(orders.id, orderId.trim())) : eq(orders.userId, user.id);
  const [order] = await db.select().from(orders).where(where).orderBy(desc(orders.placedAt)).limit(1);
  if (!order) {
    throw orderId
      ? new CommerceError("NOT_FOUND", `No order ${orderId} for this user.`, "Check the order id.")
      : new CommerceError("NOT_FOUND", "This user has no orders yet.");
  }
  return order;
}

async function present(order: Order): Promise<OrderOutput> {
  const now = new Date();
  const status = statusAt(order, now);
  if (status !== order.status) {
    // Keep the stored status fresh so plain queries ("my orders") are accurate.
    await db.update(orders).set({ status }).where(eq(orders.id, order.id));
  }
  const [restaurant] = await db
    .select({ id: restaurants.id, name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.id, order.restaurantId));
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  const phases = timeline(order);

  return {
    order_id: order.id,
    status,
    restaurant: { restaurant_id: restaurant.id, name: restaurant.name },
    items: items.map((i) => ({ dish_id: i.dishId, name: i.name, unit_price: i.unitPrice, quantity: i.quantity })),
    total: order.total,
    delivery_address: order.deliveryAddress,
    placed_at: order.placedAt.toISOString(),
    eta_minutes: order.etaMinutes,
    minutes_remaining: minutesRemaining(order, now),
    estimated_delivery_at: phases[phases.length - 1].at.toISOString(),
    timeline: phases.map((p) => ({
      status: p.status,
      at: p.at.toISOString(),
      reached: status !== "CANCELLED" && p.at <= now,
    })),
    can_cancel: canCancel(status),
    cancel_reason: status === "CANCELLED" ? order.cancelReason : null,
    simulation_speed: order.simSpeed,
  };
}

export async function trackOrder(user: User, input: TrackOrderInput): Promise<OrderOutput> {
  return present(await loadOrder(user, input.order_id));
}

export async function listOrders(user: User, limit = 10): Promise<OrderOutput[]> {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(limit);
  return Promise.all(rows.map(present));
}

// ---------- cancel_order ----------

export async function cancelOrder(user: User, input: CancelOrderInput): Promise<OrderOutput> {
  const order = await loadOrder(user, input.order_id);
  const status = statusAt(order);
  if (!canCancel(status)) {
    throw new CommerceError(
      "CANCEL_NOT_ALLOWED",
      status === "CANCELLED"
        ? "This order is already cancelled."
        : `The order is ${status} and can no longer be cancelled.`,
      "Orders can be cancelled only before the restaurant starts preparing them.",
      { status },
    );
  }
  await db
    .update(orders)
    .set({ cancelledAt: new Date(), status: "CANCELLED", cancelReason: input.reason ?? null })
    .where(and(eq(orders.id, order.id), eq(orders.userId, user.id), isNull(orders.cancelledAt)));
  return trackOrder(user, { order_id: order.id });
}
