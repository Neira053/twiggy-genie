/**
 * The signed-in user's group order (they're the host).
 * POST starts sharing the restaurant in their cart, GET shows it with friends'
 * picks, DELETE stops sharing.
 */
import { requireAuth } from "@/lib/auth/context";
import { closeGroups, currentGroup, startGroup } from "@/lib/commerce/groups";
import { handle } from "@/lib/http";

export async function GET(req: Request) {
  return handle(async () => ({ group: await currentGroup((await requireAuth(req)).user) }));
}

export async function POST(req: Request) {
  return handle(async () => startGroup((await requireAuth(req)).user), 201);
}

export async function DELETE(req: Request) {
  return handle(async () => {
    await closeGroups((await requireAuth(req)).user);
    return { group: null };
  });
}
