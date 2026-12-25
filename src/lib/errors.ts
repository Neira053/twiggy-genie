/**
 * Every business-rule failure is a CommerceError with a stable code.
 * REST routes turn it into JSON with an HTTP status; MCP tools return it as a
 * tool error (isError: true) with the same code, message and hint, so an agent
 * can recover ("pick another dish", "call preview_order again").
 */

export type ErrorCode =
  | "UNAUTHORIZED"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "OUT_OF_DELIVERY_AREA"
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "CART_EMPTY"
  | "CART_RESTAURANT_CONFLICT"
  | "INVALID_QUANTITY"
  | "ORDER_LIMIT_EXCEEDED"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CART_CHANGED"
  | "PREVIEW_OUTDATED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "OVER_BUDGET_CONFIRMATION_REQUIRED"
  | "CANCEL_NOT_ALLOWED"
  | "EMAIL_TAKEN"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "SERVICE_UNAVAILABLE"
  | "RATE_LIMITED"
  | "GROUP_CLOSED";

const HTTP_STATUS: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  VALIDATION_ERROR: 400,
  INVALID_QUANTITY: 400,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  RESTAURANT_CLOSED: 409,
  OUT_OF_DELIVERY_AREA: 409,
  CART_EMPTY: 409,
  CART_RESTAURANT_CONFLICT: 409,
  CART_CHANGED: 409,
  PREVIEW_OUTDATED: 409,
  CANCEL_NOT_ALLOWED: 409,
  CONFIRMATION_USED: 409,
  DIET_VIOLATION: 422,
  ALLERGEN_VIOLATION: 422,
  ORDER_LIMIT_EXCEEDED: 422,
  CONFIRMATION_REQUIRED: 422,
  CONFIRMATION_INVALID: 422,
  CONFIRMATION_EXPIRED: 422,
  HIGH_VALUE_CONFIRMATION_REQUIRED: 422,
  OVER_BUDGET_CONFIRMATION_REQUIRED: 422,
  SERVICE_UNAVAILABLE: 503,
  RATE_LIMITED: 429,
  GROUP_CLOSED: 410,
};

export class CommerceError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    /** What the caller (often an AI agent) should do next. */
    public hint?: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
  }

  get httpStatus(): number {
    return HTTP_STATUS[this.code];
  }

  toJSON() {
    return { error: { code: this.code, message: this.message, hint: this.hint, details: this.details } };
  }
}
