/**
 * Customer support: a user reports a problem with an order and gets a ticket, and
 * where Twiggy's refund policy allows it (refund-policy.ts), a refund they can track.
 * Genie files these from the chat; any MCP client can too.
 *
 * The rules are in code: a ticket can only be about the user's own order, the
 * dishes it names must have been in that order, reporting the same problem again
 * returns the open ticket instead of a duplicate, and there's a daily limit. The
 * refund decision runs in the same transaction as the ticket, with the order row
 * locked, so two reports at once can't refund a dish twice.
 */
import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { dishes, orders, refunds, restaurants, supportTickets, type SupportTicket, type User } from "@/db/schema";
import { simSpeed } from "@/lib/config";
import { CommerceError } from "@/lib/errors";
import { normalizeDishId } from "./ids";
import { trackOrder } from "./orders";
import { decideRefund, DELIVERY_FEE_LINE, refundStatus, type RefundDecision } from "./refund-policy";
import type { OrderOutput, ReportIssueInput, ReportIssueOutput, TicketOutput, ViewTicketsOutput } from "./schemas";

/** Tickets one user can file in 24 hours. */
export const TICKETS_PER_DAY = 10;

const LABEL: Record<SupportTicket["category"], string> = {
  late: "a late order",
  missing_item: "a missing item",
  wrong_item: "a wrong item",
  quality: "a problem with the food",
  not_delivered: "an order that never arrived",
  refund: "a refund request",
  other: "a problem",
};

/** Problems about particular dishes: the refund is for those dishes. */
const PER_DISH = new Set<SupportTicket["category"]>(["missing_item", "wrong_item", "quality"]);

const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString("base64url")}`;
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** What the calling agent should tell the user, so it never over-promises. */
function nextStep(ticket: TicketOutput): string {
  const id = `Give the user the ticket id (${ticket.ticket_id}).`;
  if (ticket.refund) {
    return `Tell the user a refund of ${rupees(ticket.refund.amount)} is approved and processing; it shows as refunded in a few minutes, and they can ask "where's my refund?" (view_tickets). ${id}`;
  }
  return `Tell the user: ${ticket.resolution} ${id} Don't promise any money or a time beyond this.`;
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
  const [refund] = await db.select().from(refunds).where(eq(refunds.ticketId, ticket.id));
  const tracked = refund ? refundStatus(refund.approvedAt, refund.simSpeed) : null;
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
    resolution: ticket.resolution ?? "Logged for the Twiggy team.",
    refund:
      refund && tracked
        ? {
            refund_id: refund.id,
            amount: refund.amount,
            lines: refund.lines.map((l) => ({
              dish_id: l.dishId,
              name: l.name,
              quantity: l.quantity,
              amount: l.amount,
            })),
            status: tracked.status,
            approved_at: refund.approvedAt.toISOString(),
            refunded_at: tracked.refundedAt.toISOString(),
          }
        : null,
    created_at: ticket.createdAt.toISOString(),
  };
}

async function withNextStep(ticket: SupportTicket, alreadyReported: boolean): Promise<ReportIssueOutput> {
  const shown = await present(ticket);
  return { ...shown, already_reported: alreadyReported, next_step: nextStep(shown) };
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

/** Refunds already made on the order and by the user, read inside the transaction. */
async function refundHistory(tx: Tx, user: User, orderId: string) {
  const earlier = await tx.select({ lines: refunds.lines }).from(refunds).where(eq(refunds.orderId, orderId));
  const refundedQuantity = new Map<string, number>();
  for (const line of earlier.flatMap((r) => r.lines)) {
    refundedQuantity.set(line.dishId, (refundedQuantity.get(line.dishId) ?? 0) + line.quantity);
  }
  const [{ recent }] = await tx
    .select({ recent: sql<number>`count(*)::int` })
    .from(refunds)
    .where(and(eq(refunds.userId, user.id), gt(refunds.approvedAt, new Date(Date.now() - 30 * 86_400_000))));
  return { refundedQuantity, refundsLast30Days: recent };
}

export async function reportIssue(user: User, input: ReportIssueInput): Promise<ReportIssueOutput> {
  const order = await orderFor(user, input);
  const items = order?.items.map((i) => ({ dish_id: i.dish_id, name: i.name, quantity: i.quantity })) ?? [];
  const dishIds = [...new Set((input.dish_ids ?? []).map(normalizeDishId))];
  if (dishIds.length && !order) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      "Dishes can only be named for a problem with an order.",
      "Pass order_id.",
    );
  }
  const notInOrder = dishIds.filter((id) => !items.some((i) => i.dish_id === id));
  if (notInOrder.length) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      `${notInOrder.join(", ")} ${notInOrder.length === 1 ? "wasn't" : "weren't"} in order ${order?.order_id}.`,
      "Use dish ids from the order's items.",
      { order_items: items },
    );
  }
  // A refund for a delivered order is per dish, so ask which one rather than guess.
  if (PER_DISH.has(input.category) && order?.status === "DELIVERED" && dishIds.length === 0) {
    const what =
      input.category === "missing_item" ? "missing" : input.category === "wrong_item" ? "wrong" : "the problem";
    throw new CommerceError(
      "VALIDATION_ERROR",
      `Which dish was ${what}?`,
      "Ask the user which dish (one short question), then call report_issue again with dish_ids. For the whole order, pass every dish.",
      { order_items: items },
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
  if (sameProblem) {
    const [open] = await db.select().from(supportTickets).where(sameProblem).limit(1);
    if (open) return withNextStep(open, true);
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

  const created = await db.transaction(async (tx) => {
    let history = { refundedQuantity: new Map<string, number>(), refundsLast30Days: 0 };
    if (order) {
      // Lock the order, so refunds for it are decided one at a time.
      await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, order.order_id)).for("update");
      history = await refundHistory(tx, user, order.order_id);
    }
    const decision: RefundDecision = decideRefund({
      category: input.category,
      order,
      dishIds,
      ...history,
      now: new Date(),
    });

    const [ticket] = await tx
      .insert(supportTickets)
      .values({
        id: newId("tkt"),
        userId: user.id,
        orderId: order?.order_id ?? null,
        category: input.category,
        details: input.details.replace(/\s+/g, " ").trim(),
        dishIds: decision.refund
          ? decision.lines.map((l) => l.dishId).filter((id) => id !== DELIVERY_FEE_LINE)
          : dishIds,
        orderStatus: order?.status ?? null,
        // Open only while the Twiggy team has to look at it; a refund or a final answer settles it.
        status: !decision.refund && decision.review ? "open" : "resolved",
        resolution: decision.resolution,
      })
      .onConflictDoNothing() // two reports at once: the unique index keeps one open ticket
      .returning();
    if (ticket && decision.refund && order) {
      await tx.insert(refunds).values({
        id: newId("rfd"),
        ticketId: ticket.id,
        userId: user.id,
        orderId: order.order_id,
        amount: decision.amount,
        lines: decision.lines,
        simSpeed: simSpeed(),
      });
    }
    return ticket ?? null;
  });

  if (!created && sameProblem) {
    const [open] = await db.select().from(supportTickets).where(sameProblem).limit(1);
    return withNextStep(open, true);
  }
  return withNextStep(created!, false);
}

/** The user's tickets, newest first, each with its refund (if any) and where that refund is. */
export async function viewTickets(user: User): Promise<ViewTicketsOutput> {
  const rows = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.userId, user.id))
    .orderBy(desc(supportTickets.createdAt))
    .limit(20);
  return { tickets: await Promise.all(rows.map(present)) };
}
