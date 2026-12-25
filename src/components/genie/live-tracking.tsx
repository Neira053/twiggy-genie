"use client";

/**
 * Live order tracking in the chat: once Genie places an order, the server pushes
 * each status change over Server-Sent Events (/api/orders/:id/events) and it lands
 * here as a new line, the way a delivery app pings you. The ticket refreshes too.
 */
import { useEffect, useState } from "react";
import type { OrderOutput } from "@/lib/commerce/schemas";
import { clockTime } from "./format";

export type OrderUpdate = { status: OrderOutput["status"]; at: string; order: OrderOutput };

/** Adds the order's status as a new line, unless it's the status already shown (a reconnect repeats it). */
export function appendUpdate(updates: OrderUpdate[], order: OrderOutput, receivedAt: string): OrderUpdate[] {
  if (updates.at(-1)?.status === order.status) return updates;
  const step = order.timeline.find((s) => s.status === order.status);
  return [...updates, { status: order.status, at: step?.at ?? receivedAt, order }];
}

/** What each step says in the chat. */
export function updateText({ status, order }: OrderUpdate): string {
  const place = order.restaurant.name;
  switch (status) {
    case "PLACED":
      return `Order placed. Waiting for ${place} to accept it.`;
    case "ACCEPTED":
      return `${place} accepted your order.`;
    case "PREPARING":
      return "Your food is being prepared.";
    case "OUT_FOR_DELIVERY":
      return `On its way to you, about ${order.minutes_remaining} min.`;
    case "DELIVERED":
      return "Delivered. Enjoy your meal!";
    case "CANCELLED":
      return order.cancel_reason ? `Cancelled: ${order.cancel_reason}.` : "Your order was cancelled.";
  }
}

/** Listens to one order's live updates while it's on its way. */
export function useOrderUpdates(orderId: string | null): OrderUpdate[] {
  const [byOrder, setByOrder] = useState<Record<string, OrderUpdate[]>>({});
  useEffect(() => {
    if (!orderId || typeof EventSource === "undefined") return;
    const source = new EventSource(`/api/orders/${encodeURIComponent(orderId)}/events`);
    source.addEventListener("status", (event) => {
      const order = JSON.parse((event as MessageEvent<string>).data) as OrderOutput;
      setByOrder((prev) => ({
        ...prev,
        [orderId]: appendUpdate(prev[orderId] ?? [], order, new Date().toISOString()),
      }));
    });
    source.addEventListener("end", () => source.close()); // delivered or cancelled: nothing more to hear
    return () => source.close();
  }, [orderId]);
  return orderId ? (byOrder[orderId] ?? []) : [];
}

/** The live card under Genie's messages: one line per step, newest last. */
export function LiveTracking({ updates }: { updates: OrderUpdate[] }) {
  const latest = updates.at(-1);
  if (!latest) return null;
  const live = latest.status !== "DELIVERED" && latest.status !== "CANCELLED";
  return (
    <section
      aria-label="Live order tracking"
      className="ml-10 rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink shadow-sm"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-[15px] font-semibold">Your order from {latest.order.restaurant.name}</h3>
        {live && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-pencil">
            <span className="size-2 animate-pulse rounded-full bg-honey ring-2 ring-honey-soft" aria-hidden /> Live
          </span>
        )}
      </header>
      <ol className="mt-2 space-y-1.5" aria-live="polite">
        {updates.map((u) => (
          <li key={u.status} className="flex items-baseline justify-between gap-3">
            <span className={u === latest ? "font-medium" : "text-pencil"}>{updateText(u)}</span>
            <time dateTime={u.at} className="shrink-0 text-xs text-pencil tabular-nums">
              {clockTime(u.at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
