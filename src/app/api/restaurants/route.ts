/** GET /api/restaurants?query=biryani&max_price=300&max_eta_minutes=30&exclude_allergens=peanut,soy */
import { handle, parseQuery } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { SearchRestaurantsInput } from "@/lib/commerce/schemas";
import { searchRestaurants } from "@/lib/commerce/catalog";

export async function GET(req: Request) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    return searchRestaurants(user, parseQuery(req, SearchRestaurantsInput, ["exclude_allergens"]));
  });
}
