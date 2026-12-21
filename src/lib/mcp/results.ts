/**
 * Tool results. Success carries the data twice: structuredContent (typed, checked
 * against the tool's outputSchema) and a JSON text block for clients that only
 * read text. Business-rule failures come back as tool errors (isError: true) with
 * a code, message and hint, so the calling agent can recover instead of crashing.
 */
import { CommerceError } from "@/lib/errors";

export function toolSuccess<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function toolError(err: unknown) {
  const body =
    err instanceof CommerceError
      ? err.toJSON()
      : { error: { code: "INTERNAL", message: "Something went wrong on Twiggy's side. Try again." } };
  if (!(err instanceof CommerceError)) console.error(err);
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(body) }],
  };
}
