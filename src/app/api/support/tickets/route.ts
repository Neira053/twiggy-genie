/**
 * Customer support over REST, the same as the report_issue and view_tickets MCP tools.
 * GET lists your tickets; POST {category, details, order_id?, dish_ids?} files one.
 */
import { requireAuth } from "@/lib/auth/context";
import { ReportIssueInput } from "@/lib/commerce/schemas";
import { reportIssue, viewTickets } from "@/lib/commerce/support";
import { handle, parseBody } from "@/lib/http";

export async function GET(req: Request) {
  return handle(async () => viewTickets((await requireAuth(req)).user));
}

export async function POST(req: Request) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    const ticket = await reportIssue(user, await parseBody(req, ReportIssueInput));
    return Response.json(ticket, { status: ticket.already_reported ? 200 : 201 });
  });
}
