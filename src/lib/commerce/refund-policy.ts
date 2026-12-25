/**
 * Twiggy's refund policy, as code. Pure: given the order, what the user says went
 * wrong and the refunds already made, it decides what to refund, or says why not.
 *
 *   missing_item, wrong_item, quality  the named dishes, at the price paid
 *   not_delivered                      everything still unrefunded, the delivery fee included
 *   late, refund, other                no automatic money: the ticket goes to the team
 *
 * And always:
 *   - only a delivered order (one on its way isn't late or lost yet; a cancelled
 *     one was never charged),
 *   - reported within 2 days of delivery,
 *   - never more than was paid: each dish at most as many times as it was ordered,
 *   - at most 3 automatic refunds per account in 30 days; after that a person reviews it.
 * A decision either refunds, answers for good (cancelled, already refunded, still on its
 * way), or hands the ticket to the Twiggy team (review: true), which keeps it open.
 * Refunds are simulated like the deliveries: "processing", then "refunded".
 */
import type { RefundLine } from "@/db/schema";
import type { OrderOutput } from "./schemas";

export const REFUND_WINDOW_HOURS = 48;
export const MAX_REFUNDS_PER_30_DAYS = 3;
/** Simulated minutes from approval to the money being back (30 → 3 real minutes at 10×). */
export const REFUND_PROCESSING_MINUTES = 30;
/** The refund line for the delivery fee, which only an order that never arrived gets back. */
export const DELIVERY_FEE_LINE = "delivery_fee";

export type RefundCategory = "late" | "missing_item" | "wrong_item" | "quality" | "refund" | "other" | "not_delivered";

export type RefundDecision =
  | { refund: true; lines: RefundLine[]; amount: number; resolution: string }
  | { refund: false; resolution: string; review: boolean };

export type RefundContext = {
  category: RefundCategory;
  order: OrderOutput | null;
  dishIds: string[];
  /** Quantities of each dish already refunded on this order. */
  refundedQuantity: Map<string, number>;
  refundsLast30Days: number;
  now: Date;
};

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const listLines = (lines: RefundLine[]) =>
  lines.map((l) => (l.dishId === DELIVERY_FEE_LINE ? "the delivery fee" : `${l.quantity} × ${l.name}`)).join(", ");

export function decideRefund(ctx: RefundContext): RefundDecision {
  const { category, order } = ctx;
  if (category === "late") {
    const late = "Late orders aren't refunded automatically; the Twiggy team will look at it.";
    const onItsWay = order && order.status !== "DELIVERED" && order.status !== "CANCELLED";
    return {
      refund: false,
      review: true,
      resolution: onItsWay ? `The order is on its way, about ${order.minutes_remaining} min. ${late}` : late,
    };
  }
  if (category === "refund") {
    return {
      refund: false,
      review: true,
      resolution:
        "Say what went wrong (a missing or wrong item, a problem with the food, or the order never came) so Twiggy can check for a refund.",
    };
  }
  if (category === "other") return { refund: false, review: true, resolution: "Logged for the Twiggy team." };
  if (!order) return { refund: false, review: true, resolution: "A refund needs the order it's for." };

  if (order.status === "CANCELLED") {
    return {
      refund: false,
      review: false,
      resolution: "This order was cancelled, and cancelled orders aren't charged, so there's nothing to refund.",
    };
  }
  if (order.status !== "DELIVERED") {
    return {
      refund: false,
      review: false,
      resolution: `The order is still on its way, about ${order.minutes_remaining} min. If it doesn't arrive, report it after that.`,
    };
  }
  const deliveredAt = Date.parse(
    order.timeline.find((s) => s.status === "DELIVERED")?.at ?? order.estimated_delivery_at,
  );
  if (ctx.now.getTime() - deliveredAt > REFUND_WINDOW_HOURS * 3_600_000) {
    return {
      refund: false,
      review: false,
      resolution: `Refunds are for problems reported within ${REFUND_WINDOW_HOURS / 24} days of delivery.`,
    };
  }

  // Which dishes: the ones named, or for an order that never came, all of it.
  const named = category === "not_delivered" ? order.items.map((i) => i.dish_id) : ctx.dishIds;
  if (named.length === 0) {
    return { refund: false, review: false, resolution: "Which dish was it? Twiggy refunds the dishes affected." };
  }
  const lines: RefundLine[] = [];
  for (const item of order.items.filter((i) => named.includes(i.dish_id))) {
    const left = item.quantity - (ctx.refundedQuantity.get(item.dish_id) ?? 0);
    if (left > 0) lines.push({ dishId: item.dish_id, name: item.name, quantity: left, amount: left * item.unit_price });
  }
  const fee = order.total - order.items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
  if (category === "not_delivered" && fee > 0 && !ctx.refundedQuantity.has(DELIVERY_FEE_LINE)) {
    lines.push({ dishId: DELIVERY_FEE_LINE, name: "Delivery fee", quantity: 1, amount: fee });
  }
  if (lines.length === 0) return { refund: false, review: false, resolution: "Those dishes were already refunded." };

  if (ctx.refundsLast30Days >= MAX_REFUNDS_PER_30_DAYS) {
    return {
      refund: false,
      review: true,
      resolution: `This account has had ${MAX_REFUNDS_PER_30_DAYS} refunds in 30 days, so a person from the Twiggy team will review this one.`,
    };
  }
  const amount = lines.reduce((sum, l) => sum + l.amount, 0);
  return { refund: true, lines, amount, resolution: `Refund of ${rupees(amount)} approved for ${listLines(lines)}.` };
}

/** Where a refund is now: still processing, or back with the customer. Pure, like the order simulator. */
export function refundStatus(approvedAt: Date, simSpeed: number, now: Date = new Date()) {
  const refundedAt = new Date(approvedAt.getTime() + (REFUND_PROCESSING_MINUTES / simSpeed) * 60_000);
  return { status: now >= refundedAt ? ("refunded" as const) : ("processing" as const), refundedAt };
}
