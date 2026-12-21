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

/** Query string -> object: numbers and booleans are converted, list fields split on commas. */
export function parseQuery<S extends z.ZodType>(req: Request, schema: S, listFields: string[] = []): z.infer<S> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of new URL(req.url).searchParams) {
    if (listFields.includes(k)) out[k] = v.split(",").map((s) => s.trim()).filter(Boolean);
    else if (v === "true" || v === "false") out[k] = v === "true";
    else if (/^-?\d+(\.\d+)?$/.test(v)) out[k] = Number(v);
    else out[k] = v;
  }
  return schema.parse(out);
}
