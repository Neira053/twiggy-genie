/**
 * Delivery ETA = dish prep time + travel time (brief M2).
 * Travel time: straight-line (haversine) distance, times a road factor, at an average rider speed.
 */

export const ROAD_FACTOR = 1.3; // roads are ~30% longer than the straight line
export const RIDER_SPEED_KMPH = 25; // average city speed for a delivery bike
export const MAX_DELIVERY_KM = 15; // beyond this (straight line) we don't deliver

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function travelMinutes(distanceKm: number): number {
  return Math.ceil(((distanceKm * ROAD_FACTOR) / RIDER_SPEED_KMPH) * 60);
}

/** Kitchens cook a cart's dishes in parallel, so the cart's prep time is its slowest dish. */
export function cartPrepMinutes(prepMinutes: number[]): number {
  return prepMinutes.length ? Math.max(...prepMinutes) : 0;
}

export function etaMinutes(prep: number, travel: number): number {
  return prep + travel;
}
