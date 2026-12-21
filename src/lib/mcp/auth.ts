/**
 * Per-user auth for the MCP endpoint.
 * withMcpAuth calls verifyMcpToken on every request; the verified user travels
 * to each tool in ctx.http.authInfo. Tools never take a user id as input.
 */
import type { AuthInfo, ServerContext } from "@modelcontextprotocol/server";
import type { User } from "@/db/schema";
import { userFromToken } from "@/lib/auth/tokens";
import { CommerceError } from "@/lib/errors";

export async function verifyMcpToken(_req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  if (!bearerToken) return undefined;
  const user = await userFromToken(bearerToken);
  if (!user) return undefined;
  return { token: bearerToken, clientId: "twiggy-bearer", scopes: ["orders"], extra: { user } };
}

export function userFromContext(ctx: ServerContext): User {
  const user = ctx.http?.authInfo?.extra?.user as User | undefined;
  if (!user) throw new CommerceError("UNAUTHORIZED", "This MCP session is not authenticated.");
  return user;
}
