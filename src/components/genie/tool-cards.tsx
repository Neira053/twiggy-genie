"use client";

/**
 * Tool results shown the way a person wants to see them: dishes as a short menu,
 * the preview as a ticket, a refusal as a clear "not for you". The raw call is
 * still one click away in the trace under each card.
 */
import { ClockIcon, FlameIcon, StarIcon } from "lucide-react";
import type {
  CartOutput,
  GetMenuOutput,
  OrderOutput,
  PreviewOrderOutput,
  SearchRestaurantsOutput,
} from "@/lib/commerce/schemas";
import { cn } from "@/lib/utils";
import { DietMark } from "./diet-mark";
import { DishSketch } from "./dish-sketch";
import { plural, rupees } from "./format";
import { Stamp } from "./stamp";
import { readableToolOutput, toolErrorBody } from "./tool-output";

// ---------- Small building blocks ----------

function Spice({ level }: { level: number }) {
  if (level === 0) return null;
  return (
    <span className="inline-flex text-rose-ink" aria-label={`Spice ${level} of 5`} title={`Spice ${level} of 5`}>
      {Array.from({ length: level }, (_, i) => (
        <FlameIcon key={i} className="size-3" aria-hidden />
      ))}
    </span>
  );
}

type DishRowProps = {
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  price: number;
  spice?: number;
  eta?: number;
  muted?: boolean;
};

function DishRow({ name, vegType, price, spice, eta, muted }: DishRowProps) {
  return (
    <li className={cn("flex items-center gap-3 py-1.5", muted && "opacity-50")}>
      <span className="size-9 shrink-0 rounded-lg bg-sage-soft p-1.5 text-sage-ink">
        <DishSketch name={name} />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <DietMark type={vegType} />
        <span className="truncate">{name}</span>
      </span>
      {spice !== undefined && <Spice level={spice} />}
      {eta !== undefined && <span className="text-xs text-pencil tabular-nums">{eta} min</span>}
      <span className="w-14 text-right tabular-nums">{rupees(price)}</span>
    </li>
  );
}

const Panel = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <div className={cn("rounded-xl bg-card px-4 py-3 text-sm text-ink", className)}>{children}</div>
);

// ---------- Per-tool cards ----------

function SearchCard({ data }: { data: SearchRestaurantsOutput }) {
  if (data.results.length === 0) {
    return (
      <Panel className="text-pencil">
        Nothing matched in {data.city}.
        {data.closed_restaurants_matching.length > 0 &&
          ` ${data.closed_restaurants_matching.map((r) => r.name).join(", ")} is closed right now.`}
        {data.blocked_for_safety.dish_count > 0 &&
          ` ${plural(data.blocked_for_safety.dish_count, "dish")} left out for your diet or allergies.`}
      </Panel>
    );
  }
  return (
    <Panel className="divide-y divide-line py-1">
      {data.results.slice(0, 4).map((r) => (
        <section key={r.restaurant_id} className="py-2">
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h3 className="font-display text-[15px] font-semibold">{r.name}</h3>
            <span className="text-xs text-pencil">
              {r.cuisine}, {r.distance_km} km
            </span>
            <span className="ml-auto inline-flex items-center gap-2 text-xs text-pencil">
              <span className="inline-flex items-center gap-0.5">
                <StarIcon className="size-3 fill-current" aria-hidden /> {r.rating}
              </span>
              <span className="inline-flex items-center gap-0.5">
                <ClockIcon className="size-3" aria-hidden /> {r.fastest_eta_minutes} min
              </span>
            </span>
          </header>
          <ul>
            {r.top_matches.map((d) => (
              <DishRow
                key={d.dish_id}
                name={d.name}
                vegType={d.veg_type}
                price={d.price}
                spice={d.spice_level}
                eta={d.eta_minutes}
              />
            ))}
          </ul>
        </section>
      ))}
      {data.blocked_for_safety.dish_count > 0 && (
        <p className="py-2 text-xs text-pencil">
          {plural(data.blocked_for_safety.dish_count, "matching dish")} hidden: not safe for your diet or allergies.
        </p>
      )}
    </Panel>
  );
}

const MENU_PREVIEW_ROWS = 6;

function MenuCard({ data }: { data: GetMenuOutput }) {
  const allowed = data.dishes.filter((d) => d.allowed_for_user);
  return (
    <Panel>
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-[15px] font-semibold">{data.name}</h3>
        <span className="text-xs text-pencil">
          {allowed.length} of {data.dishes.length} dishes suit you
        </span>
      </header>
      {!data.can_order && <p className="mt-1 text-xs text-rose-ink">{data.cannot_order_reason}</p>}
      <ul>
        {allowed.slice(0, MENU_PREVIEW_ROWS).map((d) => (
          <DishRow key={d.dish_id} name={d.name} vegType={d.veg_type} price={d.price} spice={d.spice_level} />
        ))}
      </ul>
      {allowed.length > MENU_PREVIEW_ROWS && (
        <p className="text-xs text-pencil">and {allowed.length - MENU_PREVIEW_ROWS} more</p>
      )}
    </Panel>
  );
}

function CartNote({ data }: { data: CartOutput }) {
  return (
    <p className="inline-flex rounded-full bg-paper/70 px-3 py-1 text-xs">
      Cart: {plural(data.item_count, "item")}, {rupees(data.total)}
    </p>
  );
}

function PreviewCard({ data }: { data: PreviewOrderOutput }) {
  return (
    <Panel className="ticket-edge rounded-b-none">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-[15px] font-semibold">Your order from {data.restaurant.name}</h3>
        <span className="shrink-0 text-xs whitespace-nowrap text-pencil">about {data.eta_minutes} min</span>
      </header>
      <ul className="mt-1">
        {data.items.map((i) => (
          <li key={i.dish_id} className="flex justify-between gap-2 py-0.5">
            <span>
              {i.quantity} × {i.name}
            </span>
            <span className="tabular-nums">{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-between border-t border-dashed border-line pt-2 font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{rupees(data.total)}</span>
      </div>
      <p className="mt-1 text-xs text-pencil">Delivering to {data.delivery_address}</p>
      {data.requires_budget_confirmation && (
        <p className="mt-2 rounded-md bg-rose-soft px-2 py-1 text-xs text-rose-ink">
          Over your budget: saying yes means you&apos;re fine paying {rupees(data.total)}.
        </p>
      )}
      {data.requires_high_value_confirmation && (
        <p className="mt-2 rounded-md bg-rose-soft px-2 py-1 text-xs text-rose-ink">
          Above ₹2,000: Genie will ask you to confirm twice.
        </p>
      )}
    </Panel>
  );
}

function OrderCard({ data }: { data: OrderOutput }) {
  const cancelled = data.status === "CANCELLED";
  return (
    <Panel className="flex items-center justify-between gap-3">
      <div>
        <p className="font-medium">
          {data.restaurant.name}, {rupees(data.total)}
        </p>
        <p className="text-xs text-pencil">
          {cancelled ? "Cancelled" : `Arriving in about ${data.minutes_remaining} min`}
        </p>
      </div>
      <Stamp tone={cancelled ? "cancelled" : "confirmed"} className="text-sm">
        {cancelled ? "Cancelled" : "Placed"}
      </Stamp>
    </Panel>
  );
}

function RefusalCard({ output }: { output: unknown }) {
  const err = toolErrorBody(output);
  const notForYou = err.code === "ALLERGEN_VIOLATION" || err.code === "DIET_VIOLATION";
  if (err.code === "USER_CONFIRMATION_REQUIRED") {
    return <p className="text-xs text-moss">Genie is waiting for your yes before ordering.</p>;
  }
  const alternatives = (err.details?.safe_alternatives ?? []) as { dish_id: string; name: string; price: number }[];
  return (
    <Panel className="flex items-start justify-between gap-4 bg-rose-soft">
      <div className="space-y-1">
        <p>{err.message ?? "That didn't work."}</p>
        {alternatives.length > 0 && (
          <p className="text-xs text-pencil">
            Safe instead: {alternatives.map((a) => `${a.name} (${rupees(a.price)})`).join(", ")}
          </p>
        )}
      </div>
      {notForYou && (
        <Stamp tone="blocked" className="mt-1 shrink-0 text-xs">
          Not for you
        </Stamp>
      )}
    </Panel>
  );
}

// ---------- Dispatcher ----------

/** The friendly card for a finished tool call, or null when the trace alone is enough. */
export function ToolCard({ toolName, output, failed }: { toolName: string; output: unknown; failed: boolean }) {
  if (failed) return <RefusalCard output={output} />;
  const data = readableToolOutput(output);
  if (!data || typeof data !== "object") return null;
  switch (toolName) {
    case "search_restaurants":
      return <SearchCard data={data as SearchRestaurantsOutput} />;
    case "get_menu":
      return <MenuCard data={data as GetMenuOutput} />;
    case "add_to_cart":
      return <CartNote data={data as CartOutput} />;
    case "preview_order":
      return <PreviewCard data={data as PreviewOrderOutput} />;
    case "place_order":
    case "track_order":
    case "cancel_order":
      return <OrderCard data={data as OrderOutput} />;
    default:
      return null;
  }
}

/** What Genie is doing while a tool runs, in plain words. */
export const TOOL_ACTIVITY: Record<string, string> = {
  search_restaurants: "Looking for dishes",
  get_menu: "Reading the menu",
  add_to_cart: "Updating your cart",
  view_cart: "Checking your cart",
  preview_order: "Preparing your order",
  place_order: "Placing your order",
  track_order: "Checking on your order",
  cancel_order: "Cancelling",
};
