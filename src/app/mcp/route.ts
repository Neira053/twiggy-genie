/**
 * The Twiggy MCP server: Streamable HTTP at /mcp, one bearer token per user.
 *   Authorization: Bearer <token from POST /api/eval/token or POST /api/me/tokens>
 */
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { registerTwiggyTools } from "@/lib/mcp/tools";
import { verifyMcpToken } from "@/lib/mcp/auth";
import { SERVER_INSTRUCTIONS } from "@/lib/mcp/instructions";

const mcpHandler = createMcpHandler(registerTwiggyTools, {
  serverInfo: { name: "twiggy", version: "1.0.0" },
  instructions: SERVER_INSTRUCTIONS,
});

// No valid token, no access: every request is rejected with 401 before any tool runs.
const handler = withMcpAuth(mcpHandler, verifyMcpToken, { required: true });

export { handler as GET, handler as POST, handler as DELETE };
