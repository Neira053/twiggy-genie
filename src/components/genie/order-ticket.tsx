"use client";

import { useEffect, useState } from "react";
import { CheckIcon } from "lucide-react";
import type { CartOutput, OrderOutput } from "@/lib/commerce/schemas";
import { cn } from "@/lib/utils";
import { DietMark } from "./diet-mark";
import { rupees } from "./format";
import { Stamp } from "./stamp";

const STEP_LABEL: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
};

const ACTIVE_ORDER_POLL_MS = 10_000;

/** `orders` is the user's recent orders, newest first; `order` is the latest of them. */
export type Ticket = { cart: CartOutput | null; order: OrderOutput | null; orders: OrderOutput[] };

async function fetchTicket(): Promise<Ticket> {
  const [cartRes, ordersRes] = await Promise.all([fetch("/api/cart"), fetch("/api/orders")]);
  const cart = cartRes.ok ? ((await cartRes.json()) as CartOutput) : null;
  const orders = ordersRes.ok ? ((await ordersRes.json()).orders as OrderOutput[]) : [];
  return { cart, order: orders[0] ?? null, orders };
}

export const hasItems = (cart: CartOutput | null): cart is CartOutput => cart !== null && cart.items.length > 0;
const isActive = (order: OrderOutput | null) =>
  order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";

/**
 * The live ticket: the cart and the latest order, read from Twiggy (not from what
 * the model says). It re-reads whenever `refreshKey` changes, which happens after
 * Genie runs a tool that touches the cart, and every few seconds while an order
 * is on its way.
 */
export function useTicket(refreshKey: number): Ticket {
  const [ticket, setTicket] = useState<Ticket>({ cart: null, order: null, orders: [] });
  const [pollTick, setPollTick] = useState(0);

  useEffect(() => {
    let stale = false; // ignore a slow response that arrives after a newer request
    fetchTicket().then((next) => {
      if (!stale) setTicket(next);
    });
    return () => {
      stale = true;
    };
  }, [refreshKey, pollTick]);

  const orderActive = isActive(ticket.order);
  useEffect(() => {
    if (!orderActive) return;
    const timer = setInterval(() => setPollTick((t) => t + 1), ACTIVE_ORDER_POLL_MS);
    return () => clearInterval(timer);
  }, [orderActive]);

  return ticket;
}

/** One short line for the phone's top bar, e.g. "Your order, ₹544" or "On its way, 12 min". */
export function ticketSummary({ cart, order }: Ticket): string {
  if (hasItems(cart)) return `Your order, ${rupees(cart.total)}`;
  if (order && isActive(order)) return `On its way, ${order.minutes_remaining} min`;
  if (order) return "Latest order";
  return "Your order";
}

/** A line with dotted leaders, like a printed bill: "2 × Paneer 65 ........ ₹498". */
export function TicketLine({
  children,
  amount,
  className,
}: {
  children: React.ReactNode;
  amount: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline gap-2", className)}>
      <span className="flex min-w-0 items-baseline gap-2">{children}</span>
      <span className="min-w-4 flex-1 translate-y-[-3px] border-b border-dotted border-pencil/50" aria-hidden />
      <span className="tabular-nums">{amount}</span>
    </div>
  );
}

function CartLines({ cart }: { cart: CartOutput }) {
  return (
    <>
      <p className="font-medium">{cart.restaurant?.name}</p>
      <div className="space-y-1.5">
        {cart.items.map((item) => (
          <TicketLine key={item.dish_id} amount={rupees(item.line_total)}>
            <DietMark type={item.veg_type} className="translate-y-0.5" />
            <span>
              {item.quantity} × {item.name}
            </span>
          </TicketLine>
        ))}
      </div>
      <div className="border-t border-dashed border-line pt-3">
        <TicketLine amount={rupees(cart.total)} className="font-display text-xl font-bold">
          Total
        </TicketLine>
        {cart.eta_minutes !== null && <p className="text-pencil">Arrives in about {cart.eta_minutes} min</p>}
      </div>
      {(cart.over_default_budget || cart.above_high_value_threshold) && (
        <ul className="space-y-1 text-xs">
          {cart.over_default_budget && (
            <li className="rounded-md bg-rose-soft px-2 py-1 text-rose-ink">
              Over your {rupees(cart.default_budget)} budget
            </li>
          )}
          {cart.above_high_value_threshold && (
            <li className="rounded-md bg-rose-soft px-2 py-1 text-rose-ink">Above ₹2,000: you&apos;ll confirm twice</li>
          )}
        </ul>
      )}
    </>
  );
}

function OrderLines({ order }: { order: OrderOutput }) {
  const cancelled = order.status === "CANCELLED";
  const delivered = order.status === "DELIVERED";
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">{order.restaurant.name}</p>
          <p className="text-pencil">{rupees(order.total)}</p>
          {!cancelled && !delivered && <p className="text-pencil">About {order.minutes_remaining} min to go</p>}
        </div>
        {/* Keyed by order id: the stamp animates once, when a new order lands. */}
        <Stamp
          key={order.order_id}
          tone={cancelled ? "cancelled" : delivered ? "delivered" : "confirmed"}
          animate
          className="shrink-0 text-sm"
        >
          {cancelled ? "Cancelled" : delivered ? "Delivered" : "Confirmed"}
        </Stamp>
      </div>
      {!cancelled && (
        <ol className="space-y-1.5" aria-label="Delivery progress">
          {order.timeline.map((step) => (
            <li key={step.status} className={cn("flex items-center gap-2", !step.reached && "text-pencil")}>
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full border",
                  step.reached ? "border-sage-ink bg-sage-soft text-sage-ink" : "border-line",
                )}
              >
                {step.reached && <CheckIcon className="size-3" aria-hidden />}
              </span>
              {STEP_LABEL[step.status] ?? step.status}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/** The paper ticket: the cart while you're choosing, then the latest order and its progress. */
export function OrderTicket({ ticket, className }: { ticket: Ticket; className?: string }) {
  const { cart, order } = ticket;
  const heading = hasItems(cart) ? "Your order" : order ? "Latest order" : "Your order";
  return (
    <div className={cn("ticket-edge space-y-4 rounded-t-lg bg-paper px-5 pt-4 text-sm text-ink", className)}>
      <h2 className="text-base font-semibold">{heading}</h2>
      {hasItems(cart) ? (
        <CartLines cart={cart} />
      ) : order ? (
        <OrderLines order={order} />
      ) : (
        <p className="text-pencil">Nothing here yet. Dishes you pick with Genie show up on this ticket.</p>
      )}
    </div>
  );
}
