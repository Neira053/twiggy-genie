"use client";

/**
 * The host's side of a group order, under the ticket: share a link, watch friends'
 * picks come in, and add them to the order. Adding goes through the host's own cart
 * checks; placing still needs Genie's preview and a yes.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GroupOutput } from "@/lib/commerce/groups";
import { readError } from "./cart-edits";
import { useChatActions } from "./chat-actions";
import { hasItems, type Ticket } from "./order-ticket";
import { Note } from "./note";

const REFRESH_MS = 5_000;
const noSubscribe = () => () => {};

/** Anchor for "Order with friends" in the chat: it scrolls the panel here. */
export const GROUP_ORDER_ID = "group-order-share";

/** The host's group order: loaded on mount, followed every few seconds while it's open. */
export function useGroupOrder(onCartChanged: () => void) {
  const [group, setGroup] = useState<GroupOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const [pending, setPending] = useState(false);

  // Pick up a group already shared (e.g. after a reload), then follow friends' picks while it's open.
  const open = group !== null;
  useEffect(() => {
    let stale = false;
    const load = async () => {
      const res = await fetch("/api/me/group");
      if (res.ok && !stale) setGroup((await res.json()).group);
    };
    void load();
    const timer = open ? setInterval(load, REFRESH_MS) : undefined;
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [open]);

  async function call(path: string, method: "POST" | "DELETE") {
    setPending(true);
    setError(null);
    const res = await fetch(path, { method });
    setPending(false);
    if (!res.ok) {
      setError(await readError(res));
      return null;
    }
    return res.json();
  }

  async function start() {
    const next = await call("/api/me/group", "POST");
    if (next) setGroup(next);
  }

  async function stop() {
    if (await call("/api/me/group", "DELETE")) setGroup(null);
  }

  async function addPicks() {
    const result = await call("/api/me/group/add-to-cart", "POST");
    if (!result) return;
    setGroup(result.group);
    setAdded(true);
    onCartChanged();
  }

  return { group, error, added, pending, start, stop, addPicks };
}

export type GroupOrder = ReturnType<typeof useGroupOrder>;

export function GroupShare({ ticket, groupOrder }: { ticket: Ticket; groupOrder: GroupOrder }) {
  const chat = useChatActions();
  const { group, error, added, pending, start, stop, addPicks } = groupOrder;
  const [copied, setCopied] = useState(false);
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );

  async function copy(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (!group) {
    if (ticket.cart === null) return null; // still loading: don't flash "add a dish first"
    // Always shown once the cart is known, so people can find it; it needs a dish, since the restaurant comes from the cart.
    const empty = !hasItems(ticket.cart);
    return (
      <div id={GROUP_ORDER_ID} className="scroll-mt-4 space-y-2">
        <Button variant="outline" size="sm" onClick={start} disabled={pending || empty}>
          <UsersIcon className="size-4" aria-hidden /> Order with friends
        </Button>
        {empty && (
          <p className="text-xs text-pencil">Add a dish first, then share a link so friends can pick theirs.</p>
        )}
        {error && <Note role="alert">{error}</Note>}
      </div>
    );
  }

  const url = `${origin}${group.path}`;
  const waiting = group.picks.filter((p) => p.status === "pending");
  const done = group.picks.filter((p) => p.status !== "pending");
  return (
    <section
      id={GROUP_ORDER_ID}
      aria-labelledby="group-order"
      className="scroll-mt-4 space-y-3 rounded-xl border border-line bg-paper px-3 py-3 text-sm"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="group-order" className="font-semibold">
          Group order
        </h2>
        <Button variant="ghost" size="sm" className="h-7" onClick={stop} disabled={pending}>
          Stop sharing
        </Button>
      </div>
      <p className="text-pencil">
        Friends who open this link pick dishes from {group.restaurant.name}; you add them to your order.
      </p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 text-xs">{url}</code>
        <Button variant="outline" size="sm" onClick={() => copy(url)}>
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>

      {group.picks.length === 0 && <p className="text-xs text-pencil">No picks yet.</p>}
      {waiting.length > 0 && (
        <ul className="space-y-1" aria-label="Friends' picks">
          {waiting.map((p) => (
            <li key={p.pick_id}>
              <span className="font-medium">{p.by}</span>: {p.quantity} × {p.name}
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <ul className="space-y-1 text-xs text-pencil" aria-label="Picks already handled">
          {done.map((p) => (
            <li key={p.pick_id}>
              {p.by}: {p.quantity} × {p.name}, {p.status === "added" ? "in your order" : `not added (${p.note})`}
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <Button size="sm" onClick={addPicks} disabled={pending}>
          Add {waiting.length === 1 ? "1 pick" : `${waiting.length} picks`} to my order
        </Button>
      )}
      {added && waiting.length === 0 && chat && (
        <Note className="flex items-center justify-between gap-2">
          <span>Added. When everyone&apos;s in, ask Genie to show the order.</span>
          <Button size="sm" className="h-7" disabled={chat.busy} onClick={() => chat.send("Show me my order")}>
            Show order
          </Button>
        </Note>
      )}
      {error && <Note role="alert">{error}</Note>}
    </section>
  );
}
