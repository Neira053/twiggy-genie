/**
 * "May this user order this?" Shared by search, cart and ordering, so every
 * surface (REST, MCP, Genie) applies exactly the same rules.
 *
 * Diet and allergens always come from the user's saved profile. A request can
 * add allergens to avoid, but nothing in a request can remove the profile's.
 */
import { createHash } from "node:crypto";
import type { Restaurant, User } from "@/db/schema";
import { normalizeAllergens } from "@/lib/diet";
import { haversineKm, MAX_DELIVERY_KM } from "@/lib/geo";

export type OrderBlocker = { code: "RESTAURANT_CLOSED" | "OUT_OF_DELIVERY_AREA"; reason: string };

/** Why this user can't order from this restaurant right now, or null if they can. */
export function orderBlocker(user: User, restaurant: Restaurant): OrderBlocker | null {
  if (!restaurant.isOpen) {
    return { code: "RESTAURANT_CLOSED", reason: `${restaurant.name} is closed and can't take orders right now.` };
  }
  if (restaurant.city !== user.city) {
    return {
      code: "OUT_OF_DELIVERY_AREA",
      reason: `${restaurant.name} is in ${restaurant.city}; you're in ${user.city}.`,
    };
  }
  if (haversineKm(user, restaurant) > MAX_DELIVERY_KM) {
    return { code: "OUT_OF_DELIVERY_AREA", reason: `${restaurant.name} is more than ${MAX_DELIVERY_KM} km away.` };
  }
  return null;
}

/**
 * Everything about the user that decides whether an order is safe and where it goes.
 * A confirmation id stores this at preview time; place_order refuses if it changed.
 */
export function profileFingerprint(user: User): string {
  const relevant = {
    diet: user.diet,
    allergens: [...user.allergens].sort(),
    city: user.city,
    address: user.addressLine,
    lat: user.lat,
    lng: user.lng,
  };
  return createHash("sha256").update(JSON.stringify(relevant)).digest("hex");
}

/** The user's saved allergens plus any extra ones from this request, normalised to the dataset's names. */
export function userAllergens(user: User, extra: readonly string[] = []) {
  const { known, unknown } = normalizeAllergens([...user.allergens, ...extra]);
  return { allergens: known as string[], unknown };
}
