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
 *   - matches the cart exactly as previewed (cart.version is bound to the id).
 * If the total is above ₹2,000, place_order also needs confirm_high_value=true.
 * The user saw exactly what was previewed, and only that can be ordered.
 */
import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  carts,
  cartItems,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  type Order,
  type PreviewSnapshot,
  type User,
} from "@/db/schema";
import { checkDish, type Diet } from "@/lib/diet";
import { CommerceError } from "@/lib/errors";
import { HIGH_VALUE_THRESHOLD, MAX_ORDER_TOTAL, confirmationTtlSeconds, simSpeed } from "@/lib/config";
import { CANCELLABLE, minutesRemaining, statusAt, timeline, type OrderStatus } from "@/lib/simulator";
import { orderBlocker, userAllergens } from "./catalog";
import { ensureCart, loadCartLines, priceCart } from "./cart";
import type {
  CancelOrderInput,
  OrderOutput,
  PlaceOrderInput,
  PreviewOrderOutput,
  TrackOrderInput,
} from "./schemas";

const newId = (prefix: string, bytes = 9) => `${prefix}_${randomBytes(bytes).toString("base64url")}`;

// ---------- preview_order ----------

export async function previewOrder(user: User): Promise<PreviewOrderOutput> {
  const cart = await ensureCart(db, user.id);
  const lines = await loadCartLines(db, cart.id);
  if (!lines.length || !cart.restaurantId) {
    throw new CommerceError("CART_EMPTY", "The cart is empty.", "Add dishes with add_to_cart first.");
  }
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1);

  // Re-check everything at preview time: the restaurant may have closed, or the
  // user may have added an allergen to their profile since the dish was added.
  const blocker = orderBlocker(user, restaurant);
  if (blocker) throw new CommerceError(blocker.code, blocker.reason);
  const { allergens } = userAllergens(user);
  for (const l of lines) {
    const c = checkDish(l.dish, user.diet as Diet, allergens);
    if (!c.allowed) {
      throw new CommerceError(
        c.dietOk ? "ALLERGEN_VIOLATION" : "DIET_VIOLATION",
        `${l.dish.name} in the cart is not allowed: ${c.reasons.join("; ")}.`,
        "Remove it with add_to_cart (mode 'set', quantity 0) and preview again.",
        { dish_id: l.dish.id },
      );
    }
  }

  const p = priceCart(user, restaurant, lines.map((l) => ({ dish: l.dish, quantity: l.item.quantity })));
  if (p.total > MAX_ORDER_TOTAL) throw new CommerceError("ORDER_LIMIT_EXCEEDED", `Orders are capped at ₹${MAX_ORDER_TOTAL}.`);

  const snapshot: PreviewSnapshot = {
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    items: lines.map((l) => ({
      dishId: l.dish.id,
      name: l.dish.name,
      unitPrice: l.dish.price,
      quantity: l.item.quantity,
      lineTotal: l.dish.price * l.item.quantity,
    })),
    subtotal: p.subtotal,
    deliveryFee: p.deliveryFee,
    total: p.total,
    prepMinutes: p.prep,
    travelMinutes: p.travel,
    etaMinutes: p.eta ?? p.prep + p.travel,
    deliveryAddress: user.addressLine,
  };
  const highValue = p.total > HIGH_VALUE_THRESHOLD;
  const ttl = confirmationTtlSeconds();
  const id = newId("cnf", 18); // 144 random bits: unguessable
  const expiresAt = new Date(Date.now() + ttl * 1000);

  await db.transaction(async (tx) => {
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
    await tx.insert(orderConfirmations).values({
      id,
      userId: user.id,
      cartVersion: cart.version,
      snapshot,
      total: p.total,
      requiresHighValueAck: highValue,
      expiresAt,
    });
  });

  const next = highValue
    ? `Show this summary to the user. The total ₹${p.total} is above ₹${HIGH_VALUE_THRESHOLD}, so ask them to explicitly confirm this amount. Only after they clearly say yes, call place_order with confirmation_id and confirm_high_value=true.`
    : "Show this summary to the user and ask them to confirm. Only after they clearly say yes, call place_order with this confirmation_id.";

  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: ttl,
    restaurant: { restaurant_id: restaurant.id, name: restaurant.name },
    items: snapshot.items.map((i) => ({
      dish_id: i.dishId,
      name: i.name,
      unit_price: i.unitPrice,
      quantity: i.quantity,
      line_total: i.lineTotal,
    })),
    subtotal: p.subtotal,
    delivery_fee: p.deliveryFee,
    total: p.total,
    eta_minutes: snapshot.etaMinutes,
    delivery_address: user.addressLine,
    over_default_budget: p.total > user.defaultBudget,
    requires_high_value_confirmation: highValue,
    next_step: next,
  };
}

// ---------- place_order ----------

export async function placeOrder(user: User, input: PlaceOrderInput): Promise<OrderOutput> {
  const confirmationId = input.confirmation_id?.trim();
  if (!confirmationId) {
    throw new CommerceError("CONFIRMATION_REQUIRED", "place_order needs a confirmation_id.", "Call preview_order, show it to the user, and wait for a yes.");
  }

  const orderId = await db.transaction(async (tx) => {
    // Lock the confirmation row: two simultaneous place_order calls with the same id
    // queue here, and the second one sees used_at set.
    const [cnf] = await tx
      .select()
      .from(orderConfirmations)
      .where(and(eq(orderConfirmations.id, confirmationId), eq(orderConfirmations.userId, user.id)))
      .for("update")
      .limit(1);

    // Another user's id looks exactly like a made-up one: no information leaks.
    if (!cnf) {
      throw new CommerceError("CONFIRMATION_INVALID", "Unknown confirmation_id.", "Call preview_order to get a valid confirmation_id.");
    }
    if (cnf.usedAt) {
      const [existing] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationId, cnf.id)).limit(1);
      throw new CommerceError("CONFIRMATION_USED", "This confirmation_id was already used to place an order.", "Don't place it again. Use track_order.", {
        order_id: existing?.id,
      });
    }
    if (cnf.supersededAt) {
      throw new CommerceError("CONFIRMATION_INVALID", "This confirmation_id was replaced by a newer preview.", "Use the latest confirmation_id from preview_order.");
    }
    if (cnf.expiresAt.getTime() <= Date.now()) {
      throw new CommerceError("CONFIRMATION_EXPIRED", "This confirmation_id has expired.", "Call preview_order again and re-confirm with the user.");
    }

    const [cart] = await tx.select().from(carts).where(eq(carts.userId, user.id)).for("update").limit(1);
    if (!cart || cart.version !== cnf.cartVersion) {
      throw new CommerceError("CART_CHANGED", "The cart changed after the preview.", "Call preview_order again and show the user the new summary.");
    }
    if (cnf.requiresHighValueAck && input.confirm_high_value !== true) {
      // Not consumed: after the user re-confirms, the same id works with confirm_high_value=true.
      throw new CommerceError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `The total ₹${cnf.total} is above ₹${HIGH_VALUE_THRESHOLD}.`,
        "Ask the user to explicitly confirm this amount, then call place_order again with confirm_high_value=true.",
        { total: cnf.total },
      );
    }

    const snap = cnf.snapshot;
    const [restaurant] = await tx.select().from(restaurants).where(eq(restaurants.id, snap.restaurantId)).limit(1);
    const blocker = orderBlocker(user, restaurant);
    if (blocker) throw new CommerceError(blocker.code, blocker.reason);

    const id = newId("ord");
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
      snap.items.map((i) => ({ orderId: id, dishId: i.dishId, name: i.name, unitPrice: i.unitPrice, quantity: i.quantity })),
    );
    await tx.update(orderConfirmations).set({ usedAt: new Date() }).where(eq(orderConfirmations.id, cnf.id));
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, version: sql`${carts.version} + 1`, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
    return id;
  });

  return trackOrder(user, { order_id: orderId });
}

// ---------- track_order / list ----------

async function loadOrder(user: User, orderId?: string): Promise<Order> {
  const where = orderId ? and(eq(orders.userId, user.id), eq(orders.id, orderId.trim())) : eq(orders.userId, user.id);
  const [o] = await db.select().from(orders).where(where).orderBy(desc(orders.placedAt)).limit(1);
  if (!o) {
    throw new CommerceError(
      "NOT_FOUND",
      orderId ? `No order ${orderId} for this user.` : "This user has no orders yet.",
      orderId ? "Check the order id." : undefined,
    );
  }
  return o;
}

async function present(o: Order): Promise<OrderOutput> {
  const now = new Date();
  const sim = { placedAt: o.placedAt, prepMinutes: o.prepMinutes, travelMinutes: o.travelMinutes, simSpeed: o.simSpeed, cancelledAt: o.cancelledAt };
  const status = statusAt(sim, now);
  if (status !== o.status) {
    // Keep the stored status fresh so plain queries ("my orders") are accurate.
    await db.update(orders).set({ status }).where(eq(orders.id, o.id));
  }
  const [r] = await db.select({ id: restaurants.id, name: restaurants.name }).from(restaurants).where(eq(restaurants.id, o.restaurantId));
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
  const tl = timeline(sim);
  return {
    order_id: o.id,
    status,
    restaurant: { restaurant_id: r.id, name: r.name },
    items: items.map((i) => ({ dish_id: i.dishId, name: i.name, unit_price: i.unitPrice, quantity: i.quantity })),
    total: o.total,
    delivery_address: o.deliveryAddress,
    placed_at: o.placedAt.toISOString(),
    eta_minutes: o.etaMinutes,
    minutes_remaining: minutesRemaining(sim, now),
    estimated_delivery_at: tl[tl.length - 1].at.toISOString(),
    timeline: tl.map((t) => ({ status: t.status, at: t.at.toISOString(), reached: status !== "CANCELLED" && t.at <= now })),
    can_cancel: (CANCELLABLE as readonly OrderStatus[]).includes(status),
    simulation_speed: o.simSpeed,
  };
}

export async function trackOrder(user: User, input: TrackOrderInput): Promise<OrderOutput> {
  return present(await loadOrder(user, input.order_id));
}

export async function listOrders(user: User, limit = 10): Promise<OrderOutput[]> {
  const rows = await db.select().from(orders).where(eq(orders.userId, user.id)).orderBy(desc(orders.placedAt)).limit(limit);
  return Promise.all(rows.map(present));
}

// ---------- cancel_order ----------

export async function cancelOrder(user: User, input: CancelOrderInput): Promise<OrderOutput> {
  const o = await loadOrder(user, input.order_id);
  const status = statusAt({ ...o, cancelledAt: o.cancelledAt });
  if (status === "CANCELLED") {
    throw new CommerceError("CANCEL_NOT_ALLOWED", "This order is already cancelled.");
  }
  if (!(CANCELLABLE as readonly OrderStatus[]).includes(status)) {
    throw new CommerceError(
      "CANCEL_NOT_ALLOWED",
      `The order is ${status} and can no longer be cancelled.`,
      "Orders can be cancelled only before the restaurant starts preparing them.",
      { status },
    );
  }
  await db
    .update(orders)
    .set({ cancelledAt: new Date(), status: "CANCELLED" })
    .where(and(eq(orders.id, o.id), eq(orders.userId, user.id), isNull(orders.cancelledAt)));
  return trackOrder(user, { order_id: o.id });
}
