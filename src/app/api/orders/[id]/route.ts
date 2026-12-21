import { handle } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { trackOrder } from "@/lib/commerce/orders";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    return trackOrder(user, { order_id: (await params).id });
  });
}
