"use client";

import { useEffect, useState } from "react";
import { ShoppingBagIcon, BikeIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { CartOutput, OrderOutput } from "@/lib/commerce/schemas";

const STATUS_LABEL: Record<OrderOutput["status"], string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

const ACTIVE_ORDER_POLL_MS = 10_000;

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

type PanelState = { cart: CartOutput | null; order: OrderOutput | null };

async function fetchPanelState(): Promise<PanelState> {
  const [cartRes, ordersRes] = await Promise.all([fetch("/api/cart"), fetch("/api/orders")]);
  const cart = cartRes.ok ? ((await cartRes.json()) as CartOutput) : null;
  const order = ordersRes.ok ? (((await ordersRes.json()).orders as OrderOutput[])[0] ?? null) : null;
  return { cart, order };
}

/**
 * The live cart (and the latest order). It re-reads the server whenever `refreshKey`
 * changes, i.e. after Genie runs a tool that touches the cart, so it always shows
 * what Twiggy actually has, not what the model says. While an order is on its way
 * it also re-reads every few seconds.
 */
export function CartPanel({ refreshKey }: { refreshKey: number }) {
  const [{ cart, order }, setPanel] = useState<PanelState>({ cart: null, order: null });
  const [pollTick, setPollTick] = useState(0);

  useEffect(() => {
    let stale = false; // ignore a slow response that arrives after a newer request
    fetchPanelState().then((next) => {
      if (!stale) setPanel(next);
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

  return (
    <div className="space-y-4">
      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShoppingBagIcon className="size-4 text-primary" /> Cart
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-4 text-sm">
          {!cart || cart.items.length === 0 ? (
            <p className="text-muted-foreground">Empty. Tell Genie what you feel like eating.</p>
          ) : (
            <>
              <p className="font-medium">{cart.restaurant?.name}</p>
              <ul className="space-y-1.5">
                {cart.items.map((item) => (
                  <li key={item.dish_id} className="flex justify-between gap-2">
                    <span>
                      {item.quantity} × {item.name}
                    </span>
                    <span className="tabular-nums">{rupees(item.line_total)}</span>
                  </li>
                ))}
              </ul>
              <Separator />
              <div className="flex justify-between font-medium">
                <span>Total</span>
                <span className="tabular-nums">{rupees(cart.total)}</span>
              </div>
              {cart.eta_minutes !== null && (
                <p className="text-muted-foreground">Arrives in about {cart.eta_minutes} min</p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {cart.over_default_budget && (
                  <Badge variant="secondary">Over your {rupees(cart.default_budget)} budget</Badge>
                )}
                {cart.above_high_value_threshold && (
                  <Badge variant="destructive">Above ₹2,000: needs a second yes</Badge>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {order && (
        <Card className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <BikeIcon className="size-4 text-primary" /> Latest order
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 px-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium">{order.restaurant.name}</span>
              <Badge>{STATUS_LABEL[order.status]}</Badge>
            </div>
            <p className="text-muted-foreground">
              {rupees(order.total)}
              {orderActive && ` · about ${order.minutes_remaining} min to go`}
            </p>
            {order.status !== "CANCELLED" && (
              <ol className="flex gap-1" aria-label="Order progress">
                {order.timeline.map((step) => (
                  <li
                    key={step.status}
                    title={STATUS_LABEL[step.status as OrderOutput["status"]]}
                    className={`h-1.5 flex-1 rounded-full ${step.reached ? "bg-primary" : "bg-muted"}`}
                  />
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
