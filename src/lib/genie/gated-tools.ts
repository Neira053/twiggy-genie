/**
 * Wraps the MCP tools Genie gets from the Twiggy server so that place_order
 * passes through the confirmation gate first. Everything else is untouched:
 * diet, allergen, closed-restaurant and confirmation-id rules already live in the
 * MCP server and apply to Genie exactly as they do to any other client.
 */
import type { ToolSet } from "ai";
import { checkOrderConfirmation } from "./confirmation";

/** Same shape as an MCP tool error, so the model handles it the same way. */
function blocked(reason: string) {
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: { code: "USER_CONFIRMATION_REQUIRED", message: reason } }),
      },
    ],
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
        if (!decision.allowed) return blocked(decision.reason);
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
