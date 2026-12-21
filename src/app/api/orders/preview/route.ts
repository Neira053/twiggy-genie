import { handle } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { previewOrder } from "@/lib/commerce/orders";

export async function POST(req: Request) {
  return handle(async () => previewOrder((await requireAuth(req)).user));
}
