import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { cancelOrder } from "@/lib/commerce/orders";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    const body = await parseBody(req, z.object({ reason: z.string().max(200).optional() }));
    return cancelOrder(user, { order_id: (await params).id, reason: body.reason });
  });
}
