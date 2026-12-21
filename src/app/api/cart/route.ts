import { handle } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { clearCart, viewCart } from "@/lib/commerce/cart";

export async function GET(req: Request) {
  return handle(async () => viewCart((await requireAuth(req)).user));
}

export async function DELETE(req: Request) {
  return handle(async () => clearCart((await requireAuth(req)).user));
}
