/**
 * Live order tracking as Server-Sent Events. An order's status is a pure function
 * of time (see simulator.ts), so the stream knows when the next step starts: it
 * sleeps until then, reads the order again and sends the change. It also checks
 * every few seconds, so a cancellation shows up quickly.
 *
 * One connection stays open for less than a serverless function may run; then the
 * browser's EventSource reconnects by itself (after `retry`), and the stream
 * starts again with the current status. It ends with an `end` event once the order
 * is delivered or cancelled, and the client closes it.
 */
import type { OrderOutput } from "./schemas";

export const SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  connection: "keep-alive",
  "x-accel-buffering": "no",
} as const;

/** How long one connection stays open (the route may run for 60 s). */
export const STREAM_MS = 50_000;
/** The longest wait between reads. */
export const CHECK_EVERY_MS = 5_000;
/** How soon the browser reconnects after a connection closes. */
export const RECONNECT_MS = 2_000;

export const isSettled = (status: OrderOutput["status"]) => status === "DELIVERED" || status === "CANCELLED";

/** Milliseconds until the order's next step starts, or null when none is left. */
export function msUntilNextStep(order: OrderOutput, now: number): number | null {
  if (isSettled(order.status)) return null;
  const next = order.timeline.find((step) => !step.reached);
  return next ? Math.max(0, Date.parse(next.at) - now) : null;
}

/** Waits `ms`, or less if the request is aborted (the user left the page). */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export type OrderEventOptions = {
  /** Reads the order again (it belongs to the signed-in user). */
  load: () => Promise<OrderOutput>;
  signal?: AbortSignal;
  streamMs?: number;
  checkEveryMs?: number;
  now?: () => number;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

/** The SSE body: the current status first, then each change, then `end` when it's settled. */
export function orderEventStream(first: OrderOutput, options: OrderEventOptions): ReadableStream<Uint8Array> {
  const { load, signal, streamMs = STREAM_MS, checkEveryMs = CHECK_EVERY_MS, now = Date.now, wait = sleep } = options;
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      const write = (text: string) => controller.enqueue(encoder.encode(text));
      const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      const closeAt = now() + streamMs;
      let order = first;
      try {
        write(`retry: ${RECONNECT_MS}\n\n`);
        send("status", order);
        while (!isSettled(order.status) && !signal?.aborted && now() < closeAt) {
          const untilNext = msUntilNextStep(order, now()) ?? checkEveryMs;
          // A little past the step's start, so the read lands on the new status.
          await wait(Math.max(250, Math.min(untilNext + 250, checkEveryMs, closeAt - now())), signal);
          if (signal?.aborted) break;
          const fresh = await load();
          if (fresh.status !== order.status) send("status", fresh);
          else write(": still here\n\n"); // keeps proxies from closing a quiet connection
          order = fresh;
        }
        if (isSettled(order.status)) send("end", { status: order.status });
      } catch (err) {
        // A read failed or the browser went away; the browser reconnects if it's still there.
        if (!signal?.aborted) console.error("Order event stream stopped:", err);
      } finally {
        try {
          controller.close();
        } catch {
          // already closed because the client left
        }
      }
    },
  });
}
