/**
 * POST /api/me/tokens: a signed-in user creates a bearer token for an MCP client
 * (Claude Desktop, Cursor, MCP Inspector). Older MCP tokens are revoked.
 * The token is shown once; only its hash is stored.
 */
import { handle } from "@/lib/http";
import { requireAuth } from "@/lib/auth/context";
import { CommerceError } from "@/lib/errors";
import { issueToken, revokeTokens } from "@/lib/auth/tokens";

export async function POST(req: Request) {
  return handle(async () => {
    const ctx = await requireAuth(req);
    if (ctx.via !== "session") throw new CommerceError("FORBIDDEN", "Create MCP tokens from the signed-in website.");
    await revokeTokens(ctx.user.id, "mcp");
    return { token: await issueToken(ctx.user.id, "mcp") };
  }, 201);
}
