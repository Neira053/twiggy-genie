/**
 * GET /api/orders/:id/events: live tracking for one of your orders, as Server-Sent
 * Events (status changes, then `end`). Signed-in browsers use their session; scripts
 * can send a bearer token. Genie's chat shows these updates as they arrive.
 */
import { requireAuth } from "@/lib/auth/context";
import { trackOrder } from "@/lib/commerce/orders";
import { orderEventStream, SSE_HEADERS } from "@/lib/commerce/order-events";
import { errorResponse } from "@/lib/http";

export const maxDuration = 60;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(req);
    const order_id = (await params).id;
    const first = await trackOrder(user, { order_id }); // 404 unless it's your order
    const stream = orderEventStream(first, { load: () => trackOrder(user, { order_id }), signal: req.signal });
    return new Response(stream, { headers: SSE_HEADERS });
  } catch (e) {
    return errorResponse(e);
  }
}
