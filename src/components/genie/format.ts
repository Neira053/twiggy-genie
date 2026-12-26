/** Display helpers shared by the chat cards and the ticket. */

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** "1 dish", "14 dishes", "2 items". */
export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : /(s|sh|ch|x|z)$/.test(word) ? "es" : "s"}`;

/** "2:41 pm", in India time. */
export const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

/** How a support ticket's kind of problem reads to the customer. */
export const TICKET_LABEL: Record<string, string> = {
  late: "Late order",
  missing_item: "Missing item",
  wrong_item: "Wrong item",
  quality: "Problem with the food",
  not_delivered: "Order never arrived",
  refund: "Refund request",
  other: "Other problem",
};

/** "25 Dec", in India time. */
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

/** Where a refund is, in one line, the same in the chat and on Help. */
export function refundText(refund: { amount: number; status: "processing" | "refunded"; refunded_at: string }): string {
  return refund.status === "refunded"
    ? `${rupees(refund.amount)} refunded on ${shortDate(refund.refunded_at)}`
    : `${rupees(refund.amount)} refund processing, back by ${clockTime(refund.refunded_at)}`;
}

/** A ticket in one line: "Missing item: Idli Sambar, Chaat Hub 1 order". */
export function ticketSubject(t: {
  category: keyof typeof TICKET_LABEL;
  dishes: { name: string }[];
  order: { restaurant_name: string } | null;
}): string {
  const dishes = t.dishes.map((d) => d.name).join(", ");
  const order = t.order ? `${t.order.restaurant_name} order` : "";
  return [TICKET_LABEL[t.category], [dishes, order].filter(Boolean).join(", ")].filter(Boolean).join(": ");
}

type OrderStatus = "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";

/** An order's stamp and one line under it, for whatever step it's at. */
export function orderStatusText(order: {
  status: OrderStatus;
  minutes_remaining: number;
  timeline: { status: string; at: string; reached: boolean }[];
}): { stamp: string; line: string } {
  if (order.status === "CANCELLED") return { stamp: "Cancelled", line: "Cancelled" };
  if (order.status === "DELIVERED") {
    const at = order.timeline.find((s) => s.status === "DELIVERED")?.at;
    return { stamp: "Delivered", line: at ? `Delivered at ${clockTime(at)}` : "Delivered" };
  }
  const stamp = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On its way" }[
    order.status
  ];
  return { stamp, line: `Arriving in about ${order.minutes_remaining} min` };
}
