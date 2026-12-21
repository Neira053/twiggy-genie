/** Small helpers so every REST route handles auth, validation and errors the same way. */
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { CommerceError } from "./errors";

export function errorResponse(e: unknown): Response {
  if (e instanceof CommerceError) return NextResponse.json(e.toJSON(), { status: e.httpStatus });
  if (e instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid input.",
          details: { issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
        },
      },
      { status: 400 },
    );
  }
  console.error(e);
  return NextResponse.json({ error: { code: "INTERNAL", message: "Something went wrong." } }, { status: 500 });
}

/** Runs a handler; plain objects become JSON, thrown errors become error JSON. */
export async function handle(fn: () => Promise<unknown>, status = 200): Promise<Response> {
  try {
    const out = await fn();
    return out instanceof Response ? out : NextResponse.json(out, { status });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown = {};
  const text = await req.text();
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new CommerceError("VALIDATION_ERROR", "Request body must be valid JSON.");
    }
  }
  return schema.parse(raw);
}

/** Strips optional/default wrappers to find a field's underlying type. */
function baseType(t: z.ZodType): z.ZodType {
  let cur = t;
  while (cur instanceof z.ZodOptional || cur instanceof z.ZodDefault) cur = cur.unwrap() as z.ZodType;
  return cur;
}

/**
 * Query string -> object, converting each value by the type the schema expects for
 * that field: numbers, booleans, and comma-separated lists. Text fields stay text,
 * so `?query=65` is a search for "65", not the number 65.
 */
export function parseQuery<S extends z.ZodObject>(req: Request, schema: S): z.infer<S> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of new URL(req.url).searchParams) {
    const field = schema.shape[key] as z.ZodType | undefined;
    const type = field ? baseType(field) : undefined;
    if (type instanceof z.ZodNumber) out[key] = value.trim() === "" ? undefined : Number(value);
    else if (type instanceof z.ZodBoolean) out[key] = value === "true" ? true : value === "false" ? false : value;
    else if (type instanceof z.ZodArray)
      out[key] = value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    else out[key] = value;
  }
  return schema.parse(out);
}
