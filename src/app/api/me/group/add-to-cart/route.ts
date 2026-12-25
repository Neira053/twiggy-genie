/** POST: the host puts friends' waiting picks in their cart (the host's own checks apply). */
import { requireAuth } from "@/lib/auth/context";
import { addPicksToCart } from "@/lib/commerce/groups";
import { handle } from "@/lib/http";

export async function POST(req: Request) {
  return handle(async () => addPicksToCart((await requireAuth(req)).user));
}
