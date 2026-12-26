"use client";

/**
 * Tool results shown the way a person wants to see them: dishes as a short menu,
 * the preview as a ticket, a refusal as a clear "not for you". The raw call is
 * still one click away in the trace under each card.
 */
import { ClockIcon } from "lucide-react";
import { useState } from "react";
import type {
  CartOutput,
  GetMenuOutput,
  OrderOutput,
  PreviewOrderOutput,
  ReportIssueOutput,
  SearchRestaurantsOutput,
  TicketOutput,
  ViewTicketsOutput,
} from "@/lib/commerce/schemas";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DishCard, Rating } from "./dish-card";
import { orderStatusText, plural, refundText, rupees, shortDate, ticketSubject } from "./format";
import { Note } from "./note";
import { Stamp } from "./stamp";
import { readableToolOutput, toolErrorBody } from "./tool-output";

// ---------- Small building blocks ----------

/** The rest of a long list, one tap away, so a reply never turns into a wall of dishes. */
function ShowMore({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn(buttonVariants({ variant: "ghost" }), "my-1 w-full")}>
      {label}
    </button>
  );
}

const Panel = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <div className={cn("rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink shadow-sm", className)}>
    {children}
  </div>
);

// ---------- Per-tool cards ----------

const SEARCH_PREVIEW_PLACES = 2;
const SEARCH_MAX_PLACES = 4;

function SearchCard({ data }: { data: SearchRestaurantsOutput }) {
  const [showAll, setShowAll] = useState(false);
  if (data.results.length === 0) {
    return (
      <Panel className="text-pencil">
        {data.no_match
          ? `No "${data.ignored_search_terms.join(" ")}" on Twiggy in ${data.city}.`
          : data.blocked_for_safety.dish_count > 0 || data.closed_restaurants_matching.length > 0
            ? `Nothing you can order in ${data.city}.`
            : `Nothing matched in ${data.city}.`}
        {data.closed_restaurants_matching.length > 0 &&
          ` ${data.closed_restaurants_matching.map((r) => r.name).join(", ")} ${data.closed_restaurants_matching.length === 1 ? "is" : "are"} closed right now.`}
        {data.blocked_for_safety.dish_count > 0 &&
          ` ${plural(data.blocked_for_safety.dish_count, "dish")} left out for your diet or allergies.`}
      </Panel>
    );
  }
  const places = data.results.slice(0, SEARCH_MAX_PLACES);
  const shown = showAll ? places : places.slice(0, SEARCH_PREVIEW_PLACES);
  const hidden = places.length - shown.length;
  return (
    <Panel className="divide-y divide-line py-1">
      {shown.map((r) => (
        <section key={r.restaurant_id} className="pt-3">
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h3 className="font-display text-[15px] font-semibold">{r.name}</h3>
            <span className="text-xs text-pencil">
              {r.cuisine}, {r.distance_km} km
            </span>
            <span className="ml-auto inline-flex items-center gap-2 text-xs text-pencil">
              <Rating value={r.rating} />
              <span className="inline-flex items-center gap-0.5">
                <ClockIcon className="size-3" aria-hidden /> {r.fastest_eta_minutes} min
              </span>
            </span>
          </header>
          <ul className="divide-y divide-dashed divide-line">
            {r.top_matches.map((d) => (
              <DishCard
                key={d.dish_id}
                restaurant={r.name}
                canOrder={r.is_open}
                dish={{
                  id: d.dish_id,
                  name: d.name,
                  vegType: d.veg_type,
                  price: d.price,
                  rating: d.rating,
                  spice: d.spice_level,
                  eta: d.eta_minutes,
                }}
              />
            ))}
          </ul>
        </section>
      ))}
      {hidden > 0 && <ShowMore label={`Show ${plural(hidden, "more place")}`} onClick={() => setShowAll(true)} />}
      {data.blocked_for_safety.dish_count > 0 && (
        <p className="py-2 text-xs text-pencil">
          {plural(data.blocked_for_safety.dish_count, "matching dish")} hidden: not safe for your diet or allergies.
        </p>
      )}
    </Panel>
  );
}

const MENU_PREVIEW_DISHES = 4;

function MenuCard({ data }: { data: GetMenuOutput }) {
  const [showAll, setShowAll] = useState(false);
  const allowed = data.dishes.filter((d) => d.allowed_for_user);
  const shown = showAll ? allowed : allowed.slice(0, MENU_PREVIEW_DISHES);
  return (
    <Panel>
      <header className="flex items-baseline justify-between gap-2 pt-1">
        <h3 className="font-display text-[15px] font-semibold">{data.name}</h3>
        <span className="text-xs text-pencil">
          {allowed.length} of {data.dishes.length} dishes suit you
        </span>
      </header>
      {!data.can_order && <Note className="mt-1">{data.cannot_order_reason}</Note>}
      <ul className="divide-y divide-dashed divide-line">
        {shown.map((d) => (
          <DishCard
            key={d.dish_id}
            restaurant={data.name}
            canOrder={data.can_order}
            dish={{
              id: d.dish_id,
              name: d.name,
              vegType: d.veg_type,
              price: d.price,
              rating: d.rating,
              spice: d.spice_level,
              eta: d.eta_minutes,
              jainFriendly: d.jain_friendly,
              allergens: d.allergens,
            }}
          />
        ))}
      </ul>
      {allowed.length > shown.length && (
        <ShowMore label={`Show all ${allowed.length} dishes`} onClick={() => setShowAll(true)} />
      )}
    </Panel>
  );
}

function CartNote({ data }: { data: CartOutput }) {
  return (
    <Badge>
      Cart: {plural(data.item_count, "item")}, {rupees(data.total)}
    </Badge>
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
        <Note className="mt-2">Over your budget: saying yes means you&apos;re fine paying {rupees(data.total)}.</Note>
      )}
      {data.requires_high_value_confirmation && (
        <Note className="mt-2">Above ₹2,000: Genie will ask you to confirm twice.</Note>
      )}
    </Panel>
  );
}

function OrderCard({ data }: { data: OrderOutput }) {
  const { stamp, line } = orderStatusText(data);
  return (
    <Panel className="flex items-center justify-between gap-3">
      <div>
        <p className="font-medium">
          {data.restaurant.name}, {rupees(data.total)}
        </p>
        <p className="text-xs text-pencil">{line}</p>
      </div>
      <Stamp className="text-sm">{stamp}</Stamp>
    </Panel>
  );
}

function RefusalCard({ output }: { output: unknown }) {
  const err = toolErrorBody(output);
  const notForYou = err.code === "ALLERGEN_VIOLATION" || err.code === "DIET_VIOLATION";
  if (err.code === "USER_CONFIRMATION_REQUIRED") {
    return <p className="text-xs text-pencil">Genie is waiting for your yes before ordering.</p>;
  }
  if (err.code === "ASK_USER_FIRST") {
    return <p className="text-xs text-pencil">Genie asks before showing other food.</p>;
  }
  const alternatives = (err.details?.safe_alternatives ?? []) as { dish_id: string; name: string; price: number }[];
  return (
    <Panel className="flex items-start justify-between gap-4 border-transparent bg-honey-soft">
      <div className="space-y-1">
        <p>{err.message ?? "That didn't work."}</p>
        {alternatives.length > 0 && (
          <p className="text-xs text-pencil">
            Safe instead: {alternatives.map((a) => `${a.name} (${rupees(a.price)})`).join(", ")}
          </p>
        )}
      </div>
      {notForYou && <Stamp className="mt-1 shrink-0 text-xs">Not for you</Stamp>}
    </Panel>
  );
}

/** What a ticket is about, in one line: "Missing item: 1 × Medu Vada, Chaat Hub 1 order". */
/** The outcome under a ticket: the refund and where it is, or what Twiggy decided. */
function TicketOutcome({ ticket }: { ticket: TicketOutput }) {
  return ticket.refund ? (
    <Note className="text-sm">{refundText(ticket.refund)}</Note>
  ) : (
    <p className="text-pencil">{ticket.resolution}</p>
  );
}

function TicketCard({ data }: { data: ReportIssueOutput }) {
  return (
    <Panel className="space-y-2">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h3 className="font-display text-[15px] font-semibold">Support ticket {data.ticket_id}</h3>
          <p>{ticketSubject(data)}</p>
          <p className="text-xs text-pencil">&ldquo;{data.details}&rdquo;</p>
          {data.already_reported && (
            <p className="text-xs text-pencil">You reported this already; it&apos;s the same ticket.</p>
          )}
        </div>
        <Stamp className="mt-1 shrink-0 text-xs">{data.refund ? "Refund" : "Logged"}</Stamp>
      </div>
      <TicketOutcome ticket={data} />
    </Panel>
  );
}

function TicketsCard({ data }: { data: ViewTicketsOutput }) {
  if (data.tickets.length === 0) return <Panel className="text-pencil">No support tickets yet.</Panel>;
  return (
    <Panel className="divide-y divide-dashed divide-line py-1">
      {data.tickets.map((t) => (
        <div key={t.ticket_id} className="space-y-1.5 py-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">{ticketSubject(t)}</p>
              <p className="text-xs text-pencil">
                {t.ticket_id}, {shortDate(t.created_at)}
              </p>
            </div>
            <Badge className="capitalize">{t.status}</Badge>
          </div>
          <TicketOutcome ticket={t} />
        </div>
      ))}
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
    case "report_issue":
      return <TicketCard data={data as ReportIssueOutput} />;
    case "view_tickets":
      return <TicketsCard data={data as ViewTicketsOutput} />;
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
  report_issue: "Checking your order with support",
  view_tickets: "Looking up your tickets and refunds",
};
