/** POST /api/orders {confirmation_id, confirm_high_value?} places an order. GET lists recent orders. */
import { handle, parseBody } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { PlaceOrderInput } from "@/lib/commerce/schemas";
import { listOrders, placeOrder } from "@/lib/commerce/orders";

export async function POST(req: Request) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    return placeOrder(user, await parseBody(req, PlaceOrderInput));
  }, 201);
}

export async function GET(req: Request) {
  return handle(async () => ({ orders: await listOrders((await requireAuth(req)).user) }));
}
