/**
 * Cart: one active cart per user, one restaurant per cart (like the real apps).
 *
 * GUARDRAIL: add_to_cart refuses any dish that breaks the user's diet or contains
 * one of their allergens, whatever the caller (Genie, Claude Desktop, a test
 * harness) asks for. The refusal lists safe alternatives from the same
 * restaurant, so an agent can offer one instead.
 */
import { and, eq, sql } from "drizzle-orm";
import { db, type DbOrTx, type Tx } from "@/db";
import { cartItems, carts, dishes, restaurants, type Dish, type Restaurant, type User } from "@/db/schema";
import { checkDish, type Diet } from "@/lib/diet";
import { haversineKm, travelMinutes, cartPrepMinutes } from "@/lib/geo";
import { CommerceError } from "@/lib/errors";
import { DELIVERY_FEE, HIGH_VALUE_THRESHOLD, MAX_ORDER_TOTAL, MAX_QTY_PER_ITEM } from "@/lib/config";
import { orderBlocker, userAllergens } from "./eligibility";
import { normalizeDishId } from "./ids";
import type { AddToCartInput, CartOutput } from "./schemas";

// ---------- Cart rows ----------

/** Returns the user's cart, creating an empty one on first use. */
export async function ensureCart(tx: DbOrTx, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  return cart;
}

/**
 * Same as ensureCart, but locks the row until the transaction ends. Every cart
 * change and every preview goes through this, so concurrent requests from one
 * user queue up instead of racing.
 */
export async function lockCart(tx: Tx, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update").limit(1);
  return cart;
}

export async function loadCartLines(tx: DbOrTx, cartId: string) {
  return tx
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(cartItems.addedAt);
}

/** Records a change: sets the cart's restaurant and bumps its version (which invalidates old previews). */
export async function touchCart(tx: Tx, cartId: string, restaurantId: string | null) {
  await tx
    .update(carts)
    .set({ restaurantId, version: sql`${carts.version} + 1`, updatedAt: new Date() })
    .where(eq(carts.id, cartId));
}

// ---------- add_to_cart ----------

/** Up to 3 dishes from the same restaurant that this user CAN have, closest in spice and price. */
async function safeAlternatives(user: User, dish: Dish) {
  const { allergens } = userAllergens(user);
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, dish.restaurantId));
  return menu
    .filter((d) => d.id !== dish.id && checkDish(d, user.diet as Diet, allergens).allowed)
    .sort(
      (a, b) =>
        Math.abs(a.spiceLevel - dish.spiceLevel) - Math.abs(b.spiceLevel - dish.spiceLevel) ||
        Math.abs(a.price - dish.price) - Math.abs(b.price - dish.price),
    )
    .slice(0, 3)
    .map((d) => ({ dish_id: d.id, name: d.name, price: d.price, spice_level: d.spiceLevel }));
}

/** Throws unless this user may order this dish from this restaurant right now. */
async function assertCanAdd(user: User, dish: Dish, restaurant: Restaurant) {
  const { allergens } = userAllergens(user);
  const check = checkDish(dish, user.diet as Diet, allergens);
  if (!check.allowed) {
    const alternatives = await safeAlternatives(user, dish);
    throw new CommerceError(
      check.dietOk ? "ALLERGEN_VIOLATION" : "DIET_VIOLATION",
      `Can't add ${dish.name}: ${check.reasons.join("; ")}.`,
      alternatives.length
        ? "Tell the user why, and offer one of the safe alternatives instead."
        : "Tell the user why; this restaurant has no safe alternative, so search elsewhere.",
      { dish_id: dish.id, reasons: check.reasons, safe_alternatives: alternatives },
    );
  }
  const blocker = orderBlocker(user, restaurant);
  if (blocker) throw new CommerceError(blocker.code, blocker.reason, "Pick an open restaurant in the user's city.");
}

export async function addToCart(user: User, input: AddToCartInput): Promise<CartOutput> {
  const quantity = input.quantity ?? 1;
  const mode = input.mode ?? "add";
  const removing = mode === "set" && quantity === 0;
  if (mode === "add" && quantity === 0) {
    throw new CommerceError(
      "INVALID_QUANTITY",
      "Quantity must be at least 1 when adding.",
      "To remove a dish use mode 'set' with quantity 0.",
    );
  }

  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, normalizeDishId(input.dish_id)))
    .limit(1);
  if (!row)
    throw new CommerceError("NOT_FOUND", `No dish with id ${input.dish_id}.`, "Use get_menu to see valid dish ids.");
  const { dish, restaurant } = row;

  // Removing is always allowed; adding goes through the guardrails.
  if (!removing) await assertCanAdd(user, dish, restaurant);

  await db.transaction(async (tx) => {
    const cart = await lockCart(tx, user.id);
    let lines = await loadCartLines(tx, cart.id);

    if (!removing && lines.length > 0 && cart.restaurantId !== restaurant.id) {
      if (!input.replace_cart) {
        throw new CommerceError(
          "CART_RESTAURANT_CONFLICT",
          "The cart already has dishes from another restaurant.",
          "Ask the user whether to start a new cart, then call add_to_cart again with replace_cart=true.",
          { current_restaurant_id: cart.restaurantId },
        );
      }
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      lines = [];
    }

    const otherLines = lines.filter((l) => l.dish.id !== dish.id);
    const currentQty = lines.find((l) => l.dish.id === dish.id)?.item.quantity ?? 0;
    const newQty = mode === "set" ? quantity : currentQty + quantity;

    if (newQty > MAX_QTY_PER_ITEM) {
      throw new CommerceError("INVALID_QUANTITY", `At most ${MAX_QTY_PER_ITEM} of one dish per order.`);
    }
    const otherTotal = otherLines.reduce((sum, l) => sum + l.dish.price * l.item.quantity, 0);
    if (otherTotal + dish.price * newQty > MAX_ORDER_TOTAL) {
      throw new CommerceError("ORDER_LIMIT_EXCEEDED", `Orders are capped at ₹${MAX_ORDER_TOTAL}.`);
    }

    if (newQty === 0) {
      await tx.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)));
    } else {
      await tx
        .insert(cartItems)
        .values({ cartId: cart.id, dishId: dish.id, quantity: newQty })
        .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.dishId], set: { quantity: newQty } });
    }

    const cartIsEmpty = otherLines.length === 0 && newQty === 0;
    await touchCart(tx, cart.id, cartIsEmpty ? null : newQty > 0 ? restaurant.id : cart.restaurantId);
  });

  return viewCart(user);
}

export async function clearCart(user: User): Promise<CartOutput> {
  await db.transaction(async (tx) => {
    const cart = await lockCart(tx, user.id);
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await touchCart(tx, cart.id, null);
  });
  return viewCart(user);
}

// ---------- Pricing and view_cart ----------

/** Totals and ETA for a set of cart lines. Shared by view_cart and preview_order. */
export function priceCart(user: User, restaurant: Restaurant | null, lines: { dish: Dish; quantity: number }[]) {
  const subtotal = lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0);
  const deliveryFee = lines.length ? DELIVERY_FEE : 0;
  if (!restaurant || !lines.length) {
    return { subtotal, deliveryFee, total: subtotal + deliveryFee, prep: 0, travel: 0, eta: null };
  }
  const prep = cartPrepMinutes(lines.map((l) => l.dish.prepMinutes));
  const travel = travelMinutes(haversineKm(user, restaurant));
  return { subtotal, deliveryFee, total: subtotal + deliveryFee, prep, travel, eta: prep + travel };
}

export async function viewCart(user: User): Promise<CartOutput> {
  const cart = await ensureCart(db, user.id);
  const lines = await loadCartLines(db, cart.id);
  const [restaurant] = cart.restaurantId
    ? await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1)
    : [null];
  const { allergens } = userAllergens(user);
  const priced = priceCart(
    user,
    restaurant,
    lines.map((l) => ({ dish: l.dish, quantity: l.item.quantity })),
  );

  return {
    restaurant: restaurant ? { restaurant_id: restaurant.id, name: restaurant.name, is_open: restaurant.isOpen } : null,
    items: lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      unit_price: l.dish.price,
      quantity: l.item.quantity,
      line_total: l.dish.price * l.item.quantity,
      veg_type: l.dish.vegType,
      spice_level: l.dish.spiceLevel,
      allergens: l.dish.allergens,
      // Re-checked on every read: if the user's profile changed, preview_order will refuse this line.
      allowed_for_user: checkDish(l.dish, user.diet as Diet, allergens).allowed,
    })),
    item_count: lines.reduce((sum, l) => sum + l.item.quantity, 0),
    subtotal: priced.subtotal,
    delivery_fee: priced.deliveryFee,
    total: priced.total,
    eta_minutes: priced.eta,
    default_budget: user.defaultBudget,
    over_default_budget: priced.total > user.defaultBudget,
    above_high_value_threshold: priced.total > HIGH_VALUE_THRESHOLD,
    cart_version: cart.version,
  };
}
