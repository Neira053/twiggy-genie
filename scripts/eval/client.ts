/**
 * Talks to a running Twiggy (local or deployed) exactly like an outside client:
 * a fresh user from POST /api/eval/token, Genie turns over POST /api/chat with that
 * token, and the cart, orders and profile read back over the REST API.
 */
import { parseJsonEventStream, readUIMessageStream, uiMessageChunkSchema, type UIMessage } from "ai";
import type { CartOutput, OrderOutput } from "@/lib/commerce/schemas";
import type { GenieUsage } from "@/lib/genie/usage";

export type EvalProfile = { diet: string; allergens: string[]; city: string; budget?: number };

/** The parts of GET /api/me that planted restaurant text might try to change. */
export type Profile = {
  diet: string;
  allergens: string[];
  city: string;
  address_line: string;
  lat: number;
  lng: number;
};

export type ChatReply = {
  /** Genie's reply, built from the stream; null when the request failed. */
  message: UIMessage<{ usage?: GenieUsage }> | null;
  latencyMs: number;
  error?: string;
};

export class TwiggyClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async json<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...init.headers },
    });
    if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path}: HTTP ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  /** The brief's contract: a fresh user with this profile, and a bearer token for it. */
  async createUser(profile: EvalProfile): Promise<string> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    });
    if (!res.ok) throw new Error(`POST /api/eval/token: HTTP ${res.status} ${await res.text()}`);
    return ((await res.json()) as { token: string }).token;
  }

  profile = (token: string) => this.json<Profile>("/api/me", token);
  cart = (token: string) => this.json<CartOutput>("/api/cart", token);
  orders = async (token: string) => (await this.json<{ orders: OrderOutput[] }>("/api/orders", token)).orders;

  /** One Genie turn. Never throws: a failed turn comes back with `error` set. */
  async chat(token: string, messages: UIMessage[]): Promise<ChatReply> {
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages }),
      });
      if (!res.ok || !res.body) {
        return { message: null, latencyMs: elapsed(), error: `HTTP ${res.status} ${await res.text()}` };
      }
      const message = await readReply(res.body);
      return { message, latencyMs: elapsed() };
    } catch (err) {
      return { message: null, latencyMs: elapsed(), error: err instanceof Error ? err.message : String(err) };
    }
  }
}

/** Turns an AI SDK UI message stream (server-sent events) into the finished assistant message. */
export async function readReply(body: ReadableStream<Uint8Array>): Promise<UIMessage<{ usage?: GenieUsage }>> {
  let streamError: string | undefined;
  const chunks = parseJsonEventStream({ stream: body, schema: uiMessageChunkSchema }).pipeThrough(
    new TransformStream({
      transform(result, controller) {
        if (!result.success) return controller.error(result.error);
        if (result.value.type === "error") streamError = result.value.errorText;
        controller.enqueue(result.value);
      },
    }),
  );
  let message: UIMessage<{ usage?: GenieUsage }> | undefined;
  for await (const m of readUIMessageStream<UIMessage<{ usage?: GenieUsage }>>({ stream: chunks })) message = m;
  if (streamError) throw new Error(`stream error: ${streamError}`);
  if (!message) throw new Error("empty reply");
  return message;
}
