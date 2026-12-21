/** POST /api/cart/items {dish_id, quantity?, mode?: "add"|"set", replace_cart?} */
import { handle, parseBody } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { AddToCartInput } from "@/lib/commerce/schemas";
import { addToCart } from "@/lib/commerce/cart";

export async function POST(req: Request) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    return addToCart(user, await parseBody(req, AddToCartInput));
  });
}
