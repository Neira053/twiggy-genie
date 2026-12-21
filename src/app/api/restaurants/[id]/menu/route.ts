import { handle } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { getMenu } from "@/lib/commerce/catalog";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { user } = await requireAuth(req);
    const { id } = await params;
    const onlyAllowed = new URL(req.url).searchParams.get("only_allowed") === "true";
    return getMenu(user, { restaurant_id: id, only_allowed: onlyAllowed });
  });
}
