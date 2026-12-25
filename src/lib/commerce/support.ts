/**
 * Customer support: a user reports a problem with an order (late, a missing or
 * wrong item, quality, a refund request) and gets a ticket id. Genie files these
 * from the chat; any MCP client can too.
 *
 * The rules are in code: a ticket can only be about the user's own order, the
 * dishes it names must have been in that order, reporting the same problem again
 * returns the open ticket instead of a duplicate, and there's a daily limit. The
 * tool never promises a refund: Twiggy has no payments to reverse in this build,
 * so a refund request is logged for the support team like any other ticket.
 */
import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { dishes, orders, restaurants, supportTickets, type SupportTicket, type User } from "@/db/schema";
import { CommerceError } from "@/lib/errors";
import { normalizeDishId } from "./ids";
import { trackOrder } from "./orders";
import type { OrderOutput, ReportIssueInput, ReportIssueOutput, TicketOutput, ViewTicketsOutput } from "./schemas";

/** Tickets one user can file in 24 hours. */
export const TICKETS_PER_DAY = 10;

const LABEL: Record<SupportTicket["category"], string> = {
  late: "a late order",
  missing_item: "a missing item",
  wrong_item: "a wrong item",
  quality: "a problem with the food",
  refund: "a refund request",
  other: "a problem",
};

/** What the calling agent should tell the user, so it never over-promises. */
function nextStep(category: SupportTicket["category"], order: OrderOutput | null): string {
  const base =
    "Tell the user the ticket id and that the Twiggy team reviews every ticket. Don't promise a refund, credit or a time.";
  if (category === "late" && order && order.status !== "DELIVERED" && order.status !== "CANCELLED") {
    return `The order is ${order.status.toLowerCase().replace(/_/g, " ")}, about ${order.minutes_remaining} min away; say so. ${base}`;
  }
  if (category === "refund") return `Refunds can't be issued from chat; say the request is logged for review. ${base}`;
  return base;
}

async function present(ticket: SupportTicket): Promise<TicketOutput> {
  const [order] = ticket.orderId
    ? await db
        .select({ id: orders.id, placedAt: orders.placedAt, restaurant: restaurants.name })
        .from(orders)
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .where(eq(orders.id, ticket.orderId))
    : [];
  const named = ticket.dishIds.length
    ? await db.select({ id: dishes.id, name: dishes.name }).from(dishes).where(inArray(dishes.id, ticket.dishIds))
    : [];
  return {
    ticket_id: ticket.id,
    status: ticket.status,
    category: ticket.category,
    details: ticket.details,
    order: order
      ? {
          order_id: order.id,
          restaurant_name: order.restaurant,
          placed_at: order.placedAt.toISOString(),
          status_when_reported: ticket.orderStatus ?? "unknown",
        }
      : null,
    dishes: ticket.dishIds.map((id) => ({ dish_id: id, name: named.find((d) => d.id === id)?.name ?? id })),
    created_at: ticket.createdAt.toISOString(),
  };
}

/** The order the problem is about: the one named, else the latest, else none (only for "other"). */
async function orderFor(user: User, input: ReportIssueInput): Promise<OrderOutput | null> {
  if (input.order_id) return trackOrder(user, { order_id: input.order_id }); // 404 unless it's theirs
  try {
    return await trackOrder(user, {});
  } catch (err) {
    if (err instanceof CommerceError && err.code === "NOT_FOUND" && input.category === "other") return null;
    if (err instanceof CommerceError && err.code === "NOT_FOUND") {
      throw new CommerceError(
        "NOT_FOUND",
        `This user has no orders, so there's nothing to report ${LABEL[input.category]} about.`,
        "Ask what the problem is about; use category 'other' for something that isn't an order.",
      );
    }
    throw err;
  }
}

export async function reportIssue(user: User, input: ReportIssueInput): Promise<ReportIssueOutput> {
  const order = await orderFor(user, input);
  const dishIds = [...new Set((input.dish_ids ?? []).map(normalizeDishId))];
  if (dishIds.length && !order) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      "Dishes can only be named for a problem with an order.",
      "Pass order_id.",
    );
  }
  const notInOrder = dishIds.filter((id) => !order?.items.some((i) => i.dish_id === id));
  if (notInOrder.length) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      `${notInOrder.join(", ")} ${notInOrder.length === 1 ? "wasn't" : "weren't"} in order ${order?.order_id}.`,
      "Use dish ids from the order's items (track_order shows them).",
      { order_items: order?.items.map((i) => ({ dish_id: i.dish_id, name: i.name })) },
    );
  }

  // Reporting the same problem with the same order again returns the ticket already open for it.
  const sameProblem = order
    ? and(
        eq(supportTickets.userId, user.id),
        eq(supportTickets.orderId, order.order_id),
        eq(supportTickets.category, input.category),
        eq(supportTickets.status, "open"),
      )
    : undefined;
  const reportedAgain = (ticket: SupportTicket) =>
    present(ticket).then((t) => ({ ...t, already_reported: true, next_step: nextStep(ticket.category, order) }));
  if (sameProblem) {
    const [open] = await db.select().from(supportTickets).where(sameProblem).limit(1);
    if (open) return reportedAgain(open);
  }

  const [{ today }] = await db
    .select({ today: sql<number>`count(*)::int` })
    .from(supportTickets)
    .where(and(eq(supportTickets.userId, user.id), gt(supportTickets.createdAt, new Date(Date.now() - 86_400_000))));
  if (today >= TICKETS_PER_DAY) {
    throw new CommerceError(
      "RATE_LIMITED",
      `That's ${TICKETS_PER_DAY} support tickets in a day, the most one account can file.`,
      "Tell the user their earlier tickets are open, and to try again tomorrow.",
    );
  }

  const [ticket] = await db
    .insert(supportTickets)
    .values({
      id: `tkt_${randomBytes(6).toString("base64url")}`,
      userId: user.id,
      orderId: order?.order_id ?? null,
      category: input.category,
      details: input.details.replace(/\s+/g, " ").trim(),
      dishIds,
      orderStatus: order?.status ?? null,
    })
    .onConflictDoNothing() // two reports at once: the unique index keeps one open ticket
    .returning();
  if (!ticket && sameProblem) {
    const [open] = await db.select().from(supportTickets).where(sameProblem).limit(1);
    return reportedAgain(open);
  }
  return { ...(await present(ticket)), already_reported: false, next_step: nextStep(ticket.category, order) };
}

/** The user's tickets, newest first. */
export async function viewTickets(user: User): Promise<ViewTicketsOutput> {
  const rows = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.userId, user.id))
    .orderBy(desc(supportTickets.createdAt))
    .limit(20);
  return { tickets: await Promise.all(rows.map(present)) };
}
