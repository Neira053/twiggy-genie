/** GET: a group order as anyone signed in with the link sees it (410 once it has ended). */
import { requireAuth } from "@/lib/auth/context";
import { viewGroup } from "@/lib/commerce/groups";
import { handle } from "@/lib/http";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return handle(async () => viewGroup((await requireAuth(req)).user, (await params).code));
}
