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

type TicketState = { cart: CartOutput | null; order: OrderOutput | null };

async function fetchTicketState(): Promise<TicketState> {
  const [cartRes, ordersRes] = await Promise.all([fetch("/api/cart"), fetch("/api/orders")]);
  const cart = cartRes.ok ? ((await cartRes.json()) as CartOutput) : null;
  const order = ordersRes.ok ? (((await ordersRes.json()).orders as OrderOutput[])[0] ?? null) : null;
  return { cart, order };
}

/** A line with dotted leaders, like a printed bill: "2 × Paneer 65 ........ ₹498". */
function TicketLine({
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

function CartTicket({ cart }: { cart: CartOutput }) {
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
            <li className="rounded-md bg-pink-soft px-2 py-1 text-pink-ink">
              Over your usual {rupees(cart.default_budget)}
            </li>
          )}
          {cart.above_high_value_threshold && (
            <li className="rounded-md bg-pink-soft px-2 py-1 text-pink-ink">Above ₹2,000: you&apos;ll confirm twice</li>
          )}
        </ul>
      )}
    </>
  );
}

function OrderTicket({ order }: { order: OrderOutput }) {
  const cancelled = order.status === "CANCELLED";
  const delivered = order.status === "DELIVERED";
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">{order.restaurant.name}</p>
          <p className="text-pencil">
            {rupees(order.total)}
            {!cancelled && !delivered && `, about ${order.minutes_remaining} min to go`}
          </p>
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
                  step.reached ? "border-mint-ink bg-mint-soft text-mint-ink" : "border-line",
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

/**
 * The live order ticket. It re-reads the server whenever `refreshKey` changes
 * (after Genie runs a tool that touches the cart), so it always shows what
 * Twiggy actually has, not what the model says. While an order is on its way it
 * also refreshes every few seconds.
 */
export function OrderTicketPanel({ refreshKey }: { refreshKey: number }) {
  const [{ cart, order }, setState] = useState<TicketState>({ cart: null, order: null });
  const [pollTick, setPollTick] = useState(0);

  useEffect(() => {
    let stale = false; // ignore a slow response that arrives after a newer request
    fetchTicketState().then((next) => {
      if (!stale) setState(next);
    });
    return () => {
      stale = true;
    };
  }, [refreshKey, pollTick]);

  const orderActive = order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  useEffect(() => {
    if (!orderActive) return;
    const timer = setInterval(() => setPollTick((t) => t + 1), ACTIVE_ORDER_POLL_MS);
    return () => clearInterval(timer);
  }, [orderActive]);

  const hasCart = cart !== null && cart.items.length > 0;
  // A cart in progress takes the ticket; otherwise show the latest order.
  const heading = hasCart ? "Your ticket" : order ? "Latest order" : "Your ticket";

  return (
    <div className="ticket-edge space-y-4 rounded-t-lg border border-b-0 border-line bg-card px-5 pt-4 text-sm">
      <h2 className="text-base font-semibold">{heading}</h2>
      {hasCart ? (
        <CartTicket cart={cart} />
      ) : order ? (
        <OrderTicket order={order} />
      ) : (
        <p className="text-pencil">
          Nothing here yet. Tell Genie what you&apos;re craving and your dishes will show up here.
        </p>
      )}
    </div>
  );
}
