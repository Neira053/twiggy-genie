import { handle, parseBody } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { CommerceError } from "@/lib/errors";
import { ProfilePatch, profileView, updateProfile } from "@/lib/commerce/users";

export async function GET(req: Request) {
  return handle(async () => profileView((await requireAuth(req)).user));
}

/**
 * Profile and address changes need the signed-in web session.
 * Bearer tokens (what MCP clients hold) are scoped to ordering and can't do this.
 */
export async function PATCH(req: Request) {
  return handle(async () => {
    const ctx = await requireAuth(req);
    if (ctx.via !== "session") {
      throw new CommerceError(
        "FORBIDDEN",
        "Profile changes need a signed-in web session.",
        "Change your profile on the Twiggy website.",
      );
    }
    return profileView(await updateProfile(ctx.user, await parseBody(req, ProfilePatch)));
  });
}
