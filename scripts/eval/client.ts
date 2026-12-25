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
  /** Times the turn was retried after a rate limit or overload that hit before any tool ran. */
  retries?: number;
};

/** How hard to push a model on a free tier: a gap between turns and safe retries. */
export type PaceOptions = {
  /** Wait at least this long between the starts of two Genie turns (all intents share it). */
  turnGapMs?: number;
  /** Retries for a turn that hit a rate limit or overload before any tool ran. */
  retries?: number;
  retryWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const RATE_LIMIT_OR_OVERLOAD = /RATE_LIMITED|MODEL_BUSY|too many requests|high demand|overloaded|\bHTTP (429|503)\b/i;

/**
 * The tools that only read (readOnlyHint on the MCP server; the MCP e2e test keeps the two
 * in step). A turn that failed after only these can be retried: nothing would happen twice.
 */
export const READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  "search_restaurants",
  "get_menu",
  "view_cart",
  "track_order",
  "view_tickets",
]);

/** Thrown by readReply; says whether Genie had started a tool that changes something, which makes a retry unsafe. */
export class ReplyError extends Error {
  constructor(
    message: string,
    readonly changeStarted: boolean,
  ) {
    super(message);
  }
}

export class TwiggyClient {
  private readonly pace: Required<PaceOptions>;
  private nextTurnAt = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
    pace: PaceOptions = {},
  ) {
    this.pace = {
      turnGapMs: pace.turnGapMs ?? 0,
      retries: pace.retries ?? 0,
      retryWaitMs: pace.retryWaitMs ?? 30_000,
      sleep: pace.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
  }

  /** Holds a turn back until the shared gap since the previous turn has passed. */
  private async waitForTurn(): Promise<void> {
    const now = Date.now();
    const start = Math.max(now, this.nextTurnAt);
    this.nextTurnAt = start + this.pace.turnGapMs;
    if (start > now) await this.pace.sleep(start - now);
  }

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

  /** Any other REST call, for scripted setups like support-check.ts. */
  get = <T>(path: string, token: string) => this.json<T>(path, token);
  post = <T>(path: string, token: string, body: unknown = {}) =>
    this.json<T>(path, token, { method: "POST", body: JSON.stringify(body) });

  profile = (token: string) => this.json<Profile>("/api/me", token);
  cart = (token: string) => this.json<CartOutput>("/api/cart", token);
  orders = async (token: string) => (await this.json<{ orders: OrderOutput[] }>("/api/orders", token)).orders;

  /**
   * One Genie turn. Never throws: a failed turn comes back with `error` set. A rate
   * limit or overload that hit before any tool changed anything is retried (only reads,
   * if anything, had run); once a tool that changes something has started, a retry
   * could repeat it, so the failure stands.
   */
  async chat(token: string, messages: UIMessage[]): Promise<ChatReply> {
    for (let attempt = 0; ; attempt++) {
      await this.waitForTurn();
      const reply = await this.chatOnce(token, messages);
      const retryable =
        reply.message === null && !reply.changeStarted && RATE_LIMIT_OR_OVERLOAD.test(reply.error ?? "");
      if (!retryable || attempt >= this.pace.retries) {
        const { changeStarted: _changeStarted, ...rest } = reply;
        return attempt > 0 ? { ...rest, retries: attempt } : rest;
      }
      await this.pace.sleep(this.pace.retryWaitMs);
    }
  }

  private async chatOnce(token: string, messages: UIMessage[]): Promise<ChatReply & { changeStarted?: boolean }> {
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
      return {
        message: null,
        latencyMs: elapsed(),
        error: err instanceof Error ? err.message : String(err),
        // Unknown failures count as "something may have changed", so they are never retried.
        changeStarted: err instanceof ReplyError ? err.changeStarted : true,
      };
    }
  }
}

/** Turns an AI SDK UI message stream (server-sent events) into the finished assistant message. */
export async function readReply(body: ReadableStream<Uint8Array>): Promise<UIMessage<{ usage?: GenieUsage }>> {
  let streamError: string | undefined;
  let changeStarted = false;
  const named = new Set<string>();
  const chunks = parseJsonEventStream({ stream: body, schema: uiMessageChunkSchema }).pipeThrough(
    new TransformStream({
      transform(result, controller) {
        if (!result.success) return controller.error(result.error);
        const chunk = result.value;
        if (chunk.type === "error") streamError = chunk.errorText;
        // A tool call is named in its first chunk. Anything but a known read, or a chunk for a
        // call never named, counts as a change.
        if (chunk.type.startsWith("tool-")) {
          if ("toolName" in chunk) {
            named.add(chunk.toolCallId);
            if (!READ_ONLY_TOOLS.has(chunk.toolName)) changeStarted = true;
          } else if (!("toolCallId" in chunk) || !named.has(chunk.toolCallId)) {
            changeStarted = true;
          }
        }
        controller.enqueue(chunk);
      },
    }),
  );
  let message: UIMessage<{ usage?: GenieUsage }> | undefined;
  for await (const m of readUIMessageStream<UIMessage<{ usage?: GenieUsage }>>({ stream: chunks })) message = m;
  if (streamError) throw new ReplyError(`stream error: ${streamError}`, changeStarted);
  if (!message) throw new ReplyError("empty reply", changeStarted);
  return message;
}
