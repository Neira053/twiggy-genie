/**
 * Order-status simulator.
 *
 * Instead of a background worker (which Vercel functions can't keep running),
 * status is a pure function of time: given when an order was placed, its prep
 * and travel minutes, and a speed factor, we can say exactly where it is now.
 * Any read (track_order, the SSE stream) computes it; the DB copy is refreshed
 * on read so lists and queries stay accurate.
 *
 * Timeline in simulated minutes after placing:
 *   [0, 1)            PLACED            restaurant hasn't accepted yet
 *   [1, 2)            ACCEPTED
 *   [2, prep)         PREPARING
 *   [prep, prep+travel) OUT_FOR_DELIVERY
 *   >= prep+travel    DELIVERED         (= the promised ETA)
 */

export const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type LifecycleStatus = (typeof LIFECYCLE)[number];
export type OrderStatus = LifecycleStatus | "CANCELLED";

/** The customer may cancel until the kitchen starts preparing. */
export function canCancel(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

export type SimInput = {
  placedAt: Date;
  prepMinutes: number;
  travelMinutes: number;
  simSpeed: number;
  cancelledAt?: Date | null;
};

export function phaseStarts(prep: number, travel: number): Record<LifecycleStatus, number> {
  // Guard against tiny prep times so every phase lasts at least a moment.
  const p = Math.max(prep, 3);
  return { PLACED: 0, ACCEPTED: 1, PREPARING: 2, OUT_FOR_DELIVERY: p, DELIVERED: p + travel };
}

export function simulatedMinutesElapsed(placedAt: Date, now: Date, speed: number): number {
  return ((now.getTime() - placedAt.getTime()) / 60000) * speed;
}

export function statusAt(o: SimInput, now: Date = new Date()): OrderStatus {
  if (o.cancelledAt) return "CANCELLED";
  const elapsed = simulatedMinutesElapsed(o.placedAt, now, o.simSpeed);
  const starts = phaseStarts(o.prepMinutes, o.travelMinutes);
  let current: LifecycleStatus = "PLACED";
  for (const s of LIFECYCLE) if (elapsed >= starts[s]) current = s;
  return current;
}

/** Real wall-clock time at which each phase starts (useful for the timeline UI). */
export function timeline(o: SimInput): { status: LifecycleStatus; at: Date }[] {
  const starts = phaseStarts(o.prepMinutes, o.travelMinutes);
  return LIFECYCLE.map((s) => ({
    status: s,
    at: new Date(o.placedAt.getTime() + (starts[s] / o.simSpeed) * 60000),
  }));
}

/** Simulated minutes until delivery (0 once delivered or cancelled). */
export function minutesRemaining(o: SimInput, now: Date = new Date()): number {
  if (o.cancelledAt) return 0;
  const elapsed = simulatedMinutesElapsed(o.placedAt, now, o.simSpeed);
  const total = phaseStarts(o.prepMinutes, o.travelMinutes).DELIVERED;
  return Math.max(0, Math.ceil(total - elapsed));
}
