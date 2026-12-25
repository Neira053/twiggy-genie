/**
 * What a user has ordered before, for "the usual" and "same as last time". Built
 * from their own saved orders (cancelled ones don't count) each time it's needed,
 * so there is nothing extra to store or keep in sync.
 */
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, orders, restaurants, type User } from "@/db/schema";

export type PastOrder = {
  order_id: string;
  restaurant: { restaurant_id: string; name: string };
  items: { dish_id: string; name: string; quantity: number }[];
  total: number;
  placed_at: string;
};

export type Favourite = {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  times_ordered: number;
  last_ordered_at: string;
};

export type OrderHistory = {
  /** Newest first. */
  recent: PastOrder[];
  /** Most-ordered dishes, then the most recent. */
  favourites: Favourite[];
  /** A dish ordered at least twice, if there is one. */
  usual: Favourite | null;
};

const LOOKBACK_ORDERS = 30;
const RECENT_ORDERS = 3;
const FAVOURITES = 5;
const USUAL_MIN_ORDERS = 2;

export const EMPTY_HISTORY: OrderHistory = { recent: [], favourites: [], usual: null };

/** The pure part: past orders (newest first) to favourites and the usual. */
export function summarizeHistory(past: PastOrder[]): OrderHistory {
  const byDish = new Map<string, Favourite>();
  for (const order of past) {
    for (const item of order.items) {
      const seen = byDish.get(item.dish_id);
      if (seen) {
        seen.times_ordered += 1; // one per order, however many plates
        continue;
      }
      byDish.set(item.dish_id, {
        dish_id: item.dish_id,
        name: item.name,
        restaurant_id: order.restaurant.restaurant_id,
        restaurant_name: order.restaurant.name,
        times_ordered: 1,
        last_ordered_at: order.placed_at, // orders come newest first
      });
    }
  }
  const favourites = [...byDish.values()]
    .sort((a, b) => b.times_ordered - a.times_ordered || b.last_ordered_at.localeCompare(a.last_ordered_at))
    .slice(0, FAVOURITES);
  const usual = favourites[0] && favourites[0].times_ordered >= USUAL_MIN_ORDERS ? favourites[0] : null;
  return { recent: past.slice(0, RECENT_ORDERS), favourites, usual };
}

export async function orderHistory(user: Pick<User, "id">): Promise<OrderHistory> {
  const rows = await db
    .select({
      id: orders.id,
      restaurantId: orders.restaurantId,
      restaurantName: restaurants.name,
      total: orders.total,
      placedAt: orders.placedAt,
    })
    .from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, user.id), ne(orders.status, "CANCELLED")))
    .orderBy(desc(orders.placedAt))
    .limit(LOOKBACK_ORDERS);
  if (rows.length === 0) return EMPTY_HISTORY;

  const items = await db
    .select({
      orderId: orderItems.orderId,
      dishId: orderItems.dishId,
      name: orderItems.name,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        rows.map((r) => r.id),
      ),
    );

  return summarizeHistory(
    rows.map((r) => ({
      order_id: r.id,
      restaurant: { restaurant_id: r.restaurantId, name: r.restaurantName },
      items: items
        .filter((i) => i.orderId === r.id)
        .map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity })),
      total: r.total,
      placed_at: r.placedAt.toISOString(),
    })),
  );
}
