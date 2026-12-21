/** Business rules and tunables in one place, so the walkthrough can point at them. */

/** Orders above this total need a second, explicit confirmation (brief M5). */
export const HIGH_VALUE_THRESHOLD = 2000;

/** Hard ceiling per order, to stop a runaway agent. */
export const MAX_ORDER_TOTAL = 10000;
export const MAX_QTY_PER_ITEM = 20;

/** Twiggy has free delivery and tax-inclusive prices, so total == sum of items. */
export const DELIVERY_FEE = 0;

export function confirmationTtlSeconds(): number {
  const n = Number(process.env.CONFIRMATION_TTL_SECONDS ?? 300);
  return Number.isFinite(n) && n > 0 ? n : 300;
}

export function simSpeed(): number {
  const n = Number(process.env.SIM_SPEED ?? 10);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

/**
 * Default delivery point per city, used until the user saves their own address
 * (eval users only send a city). Coordinates are the centroid of that city's
 * restaurants in the dataset.
 */
export const CITY_DEFAULT_ADDRESS: Record<City, { line: string; lat: number; lng: number }> = {
  Bengaluru: { line: "City centre, Bengaluru", lat: 12.96801, lng: 77.5871 },
  Mumbai: { line: "City centre, Mumbai", lat: 19.05897, lng: 72.87822 },
  Delhi: { line: "City centre, Delhi", lat: 28.62248, lng: 77.21457 },
  Hyderabad: { line: "City centre, Hyderabad", lat: 17.38923, lng: 78.48036 },
  Chennai: { line: "City centre, Chennai", lat: 13.06893, lng: 80.27467 },
  Pune: { line: "City centre, Pune", lat: 18.51159, lng: 73.87447 },
};
