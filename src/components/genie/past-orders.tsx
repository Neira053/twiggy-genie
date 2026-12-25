"use client";

import { RotateCcwIcon } from "lucide-react";
import type { OrderOutput } from "@/lib/commerce/schemas";
import { useChatActions } from "./chat-actions";
import { rupees } from "./format";
import { hasItems, type Ticket } from "./order-ticket";

const STATUS: Record<OrderOutput["status"], string> = {
  PLACED: "On its way",
  ACCEPTED: "On its way",
  PREPARING: "On its way",
  OUT_FOR_DELIVERY: "On its way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

export const itemsLine = (order: OrderOutput) => order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ");

/** What Reorder says to Genie: the same dishes and amounts, from the same place. */
export const reorderText = (order: OrderOutput) => `Reorder from ${order.restaurant.name}: ${itemsLine(order)}`;

/**
 * Orders before the one on the ticket. Reorder asks Genie, so the dishes go through
 * the same diet, allergen, opening-hours and price checks as a new order, and
 * nothing is placed without the usual preview and a yes.
 */
export function PastOrders({ ticket }: { ticket: Ticket }) {
  const chat = useChatActions();
  // The ticket shows the latest order whenever the cart is empty, so start after it.
  const past = hasItems(ticket.cart) ? ticket.orders : ticket.orders.slice(1);
  if (past.length === 0) return null;
  return (
    <section aria-labelledby="past-orders" className="space-y-2">
      <h2 id="past-orders" className="text-sm font-semibold">
        Past orders
      </h2>
      <ul className="space-y-2">
        {past.slice(0, 5).map((order) => (
          <li key={order.order_id} className="rounded-lg bg-paper/70 px-3 py-2.5 text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">{order.restaurant.name}</span>
              <span className="shrink-0 text-xs text-pencil">
                {shortDate(order.placed_at)}, {STATUS[order.status]}
              </span>
            </div>
            <p className="mt-0.5 line-clamp-2 text-pencil">{itemsLine(order)}</p>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="font-medium tabular-nums">{rupees(order.total)}</span>
              {chat && (
                <button
                  type="button"
                  disabled={chat.busy}
                  onClick={() => chat.send(reorderText(order))}
                  aria-label={`Reorder from ${order.restaurant.name}, ${shortDate(order.placed_at)}`}
                  className="inline-flex items-center gap-1 rounded-full bg-paper px-3 py-1 text-xs font-semibold text-sage-ink ring-1 ring-line hover:bg-sage-soft focus-visible:ring-2 focus-visible:ring-sage-ink focus-visible:outline-none disabled:opacity-60"
                >
                  <RotateCcwIcon className="size-3" aria-hidden /> Reorder
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
