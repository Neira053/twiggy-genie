/**
 * POST {dish_id, quantity, mode}: a friend picks a dish for the group order, changes
 * how many, or removes it (mode "set", quantity 0). Checked against the friend's own
 * diet and allergens.
 */
import { requireAuth } from "@/lib/auth/context";
import { pickDish, PickInput } from "@/lib/commerce/groups";
import { handle, parseBody } from "@/lib/http";

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    return pickDish(user, (await params).code, await parseBody(req, PickInput));
  });
}
