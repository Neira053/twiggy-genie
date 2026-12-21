/**
 * POST /api/eval/token  (required contract)
 * Body: {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Creates a fresh user with that profile and returns {"token": "..."}, usable as
 * the MCP bearer token. Each call makes a new, isolated user.
 */
import { handle, parseBody } from "@/lib/http";
import { CommerceError } from "@/lib/errors";
import { EvalProfileInput, createEvalUser, profileView } from "@/lib/commerce/users";

export async function POST(req: Request) {
  return handle(async () => {
    if (process.env.EVAL_TOKEN_ENABLED === "false") {
      throw new CommerceError("FORBIDDEN", "Eval tokens are disabled on this deployment.");
    }
    const { user, token, warnings } = await createEvalUser(await parseBody(req, EvalProfileInput));
    return { token, user: profileView(user), ...(warnings.length ? { warnings } : {}) };
  });
}
