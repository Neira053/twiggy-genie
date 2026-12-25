"use client";

/**
 * A friend's view of a group order: the restaurant's menu, filtered for the
 * friend's own diet and allergens, and the picks so far. The host adds the picks
 * to their order and pays; this page never places anything.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GroupOutput, GroupPickOutput } from "@/lib/commerce/groups";
import type { GetMenuOutput } from "@/lib/commerce/schemas";
import type { Profile } from "@/lib/commerce/users";
import { DietMark } from "./diet-mark";
import { DishCard } from "./dish-card";
import { plural, rupees } from "./format";
import { Wordmark } from "./genie-mark";
import { Note } from "./note";

const REFRESH_MS = 5_000;
/** Dishes shown before "Show all", as in the chat's menus. */
const MENU_PREVIEW = 8;

/**
 * What a pick's status means, from the friend's side. A refusal note is written for
 * the host ("breaks your veg diet"), so the friend gets it in the host's terms.
 */
export function pickStatusText(pick: GroupPickOutput, host: string): string {
  if (pick.status === "added") return `In ${host}'s order`;
  if (pick.status === "refused") {
    return /diet|contains|allerg/i.test(pick.note ?? "")
      ? `Not added to ${host}'s order: it doesn't fit ${host}'s diet or allergies`
      : `Not added to ${host}'s order`;
  }
  return `Waiting for ${host}`;
}

async function readError(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return body?.error?.message ?? "That didn't work. Please try again.";
}

export function GroupPicker({
  initial,
  menu,
  profile,
}: {
  initial: GroupOutput;
  menu: GetMenuOutput;
  profile: Profile;
}) {
  const [group, setGroup] = useState(initial);
  const [ended, setEnded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyDish, setBusyDish] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const host = group.host_name;

  // The host adds picks from their own screen; follow along.
  useEffect(() => {
    if (ended) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/groups/${initial.code}`);
      if (res.ok) setGroup(await res.json());
      else if (res.status === 410 || res.status === 404) setEnded(await readError(res));
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [initial.code, ended]);

  async function pick(dishId: string, quantity: number, mode: "add" | "set") {
    setBusyDish(dishId);
    setError(null);
    const res = await fetch(`/api/groups/${initial.code}/picks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dish_id: dishId, quantity, mode }),
    });
    if (res.ok) setGroup(await res.json());
    else if (res.status === 410) setEnded(await readError(res));
    else setError(await readError(res));
    setBusyDish(null);
  }

  const allowed = menu.dishes.filter((d) => d.allowed_for_user);
  const shown = showAll ? allowed : allowed.slice(0, MENU_PREVIEW);
  const hidden = menu.dishes.length - allowed.length;
  const allergens = profile.allergens.map((a) => a.replace("_", " ")).join(", ");
  const open = !ended && group.restaurant.is_open;

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 sm:p-8">
      <header className="flex items-center justify-between gap-4">
        <Wordmark />
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <ArrowLeftIcon className="size-4" /> Your own order
          </Link>
        </Button>
      </header>

      <section className="space-y-2">
        <h1 className="text-3xl leading-tight font-bold">
          Ordering with {host} from {group.restaurant.name}
        </h1>
        <p className="max-w-[60ch] text-pencil">
          Pick what you&apos;d like; {host} adds it to the order and pays. You only see dishes that fit your{" "}
          {profile.diet} diet{allergens && ` without ${allergens}`}.
        </p>
      </section>

      {ended && (
        <Note role="alert" className="text-sm">
          {ended} Your picks are kept below for reference.
        </Note>
      )}
      {!ended && !group.restaurant.is_open && (
        <Note role="alert" className="text-sm">
          {group.restaurant.name} is closed right now, so picks can&apos;t be added.
        </Note>
      )}
      {error && (
        <Note role="alert" className="text-sm">
          {error}
        </Note>
      )}

      {group.picks.length > 0 && (
        <section aria-labelledby="picks" className="rounded-xl border border-line bg-card px-4 py-3 shadow-sm">
          <h2 id="picks" className="font-display text-[15px] font-semibold">
            Picks so far
          </h2>
          <ul className="mt-1 divide-y divide-dashed divide-line text-sm">
            {group.picks.map((p) => (
              <li key={p.pick_id} className="flex items-center justify-between gap-3 py-2">
                <span className="flex min-w-0 items-baseline gap-2">
                  <DietMark type={p.veg_type} className="translate-y-0.5" />
                  <span>
                    <span className="font-medium">{p.yours ? "You" : p.by}</span>: {p.quantity} × {p.name}{" "}
                    <span className="text-pencil tabular-nums">{rupees(p.price * p.quantity)}</span>
                    <span className="block text-xs text-pencil">{pickStatusText(p, host)}</span>
                  </span>
                </span>
                {p.yours && p.status === "pending" && open && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busyDish === p.dish_id}
                    onClick={() => pick(p.dish_id, 0, "set")}
                    aria-label={`Remove ${p.name}`}
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="menu" className="rounded-xl border border-line bg-card px-4 py-3 shadow-sm">
        <header className="flex items-baseline justify-between gap-2">
          <h2 id="menu" className="font-display text-[15px] font-semibold">
            {group.restaurant.name}
          </h2>
          <span className="text-xs text-pencil">
            {allowed.length} of {menu.dishes.length} dishes suit you
          </span>
        </header>
        <ul className="divide-y divide-dashed divide-line">
          {shown.map((d) => (
            <DishCard
              key={d.dish_id}
              restaurant={group.restaurant.name}
              canOrder={open}
              adding={busyDish === d.dish_id}
              onAdd={() => pick(d.dish_id, 1, "add")}
              dish={{
                name: d.name,
                vegType: d.veg_type,
                price: d.price,
                rating: d.rating,
                spice: d.spice_level,
                jainFriendly: d.jain_friendly,
                allergens: d.allergens,
              }}
            />
          ))}
        </ul>
        {allowed.length > shown.length && (
          <Button variant="ghost" className="my-1 w-full" onClick={() => setShowAll(true)}>
            Show all {allowed.length} dishes
          </Button>
        )}
        {hidden > 0 && (
          <p className="py-2 text-xs text-pencil">
            {plural(hidden, "dish")} hidden: not safe for your diet or allergies.
          </p>
        )}
      </section>
    </main>
  );
}
