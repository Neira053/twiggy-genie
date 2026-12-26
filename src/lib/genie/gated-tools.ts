/**
 * Wraps the MCP tools Genie gets from the Twiggy server, for one turn:
 * - place_order passes through the confirmation gate first;
 * - once a search shows that what the user asked for isn't available, no other search
 *   runs in that turn, so Genie says so and asks instead of showing other food.
 * Everything else is untouched: diet, allergen, closed-restaurant and confirmation-id
 * rules already live in the MCP server and apply to Genie as to any other client.
 */
import type { ToolSet } from "ai";
import type { SearchRestaurantsOutput } from "@/lib/commerce/schemas";
import { checkOrderConfirmation } from "./confirmation";

/** Same shape as an MCP tool error, so the model handles it the same way. */
function blocked(code: "USER_CONFIRMATION_REQUIRED" | "ASK_USER_FIRST", reason: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: { code, message: reason } }) }],
  };
}

/**
 * Why a search shows the user's request can't be met, or null if it can (or the search
 * only came back empty because a filter was strict, which Genie may relax and retry).
 */
export function unavailableReason(result: unknown): string | null {
  const data = (result as { structuredContent?: SearchRestaurantsOutput } | null)?.structuredContent;
  if (!data || data.results.length > 0) return null;
  if (data.no_match) return `nothing on Twiggy in ${data.city} matches "${data.ignored_search_terms.join(" ")}"`;
  if (data.blocked_for_safety.dish_count > 0) {
    return `everything matching breaks the user's diet or allergies (${data.blocked_for_safety.reasons.join("; ")})`;
  }
  if (data.closed_restaurants_matching.length > 0) {
    return `the only places with it are closed (${data.closed_restaurants_matching.map((r) => r.name).join(", ")})`;
  }
  return null;
}

/** One search at a time per turn; after one that rules the request out, the rest are refused. */
export function withSearchGate<T extends ToolSet>(tools: T): T {
  const search = tools.search_restaurants;
  if (!search?.execute) return tools;
  const execute = search.execute;
  let ruledOut: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  return {
    ...tools,
    search_restaurants: {
      ...search,
      execute: (input: Record<string, unknown>, options: Parameters<typeof execute>[1]) => {
        const run = queue.then(async () => {
          if (ruledOut) {
            return blocked(
              "ASK_USER_FIRST",
              `What the user asked for isn't available: ${ruledOut}. Tell them so, with the reason, and ask whether to show something else. Don't search again until they say yes.`,
            );
          }
          const result = await execute(input, options);
          ruledOut = unavailableReason(result);
          return result;
        });
        queue = run.catch(() => undefined);
        return run;
      },
    },
  };
}

export function withConfirmationGate<T extends ToolSet>(tools: T): T {
  const placeOrder = tools.place_order;
  if (!placeOrder?.execute) return tools;
  const execute = placeOrder.execute;

  return {
    ...tools,
    place_order: {
      ...placeOrder,
      execute: async (input: Record<string, unknown>, options: Parameters<typeof execute>[1]) => {
        const decision = checkOrderConfirmation(options.messages);
        if (!decision.allowed) return blocked("USER_CONFIRMATION_REQUIRED", decision.reason);
        // Use the confirmation the user actually approved, whatever id the model passed.
        return execute(
          {
            ...input,
            confirmation_id: decision.confirmationId,
            confirm_high_value: decision.highValue,
            confirm_over_budget: decision.overBudget,
          },
          options,
        );
      },
    },
  };
}
