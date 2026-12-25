# Twiggy Genie: architecture

One Next.js app on Vercel, one Postgres database on Neon. It holds the three pieces the brief asks for: the **Twiggy Commerce API**, the **Twiggy MCP server** at `/mcp`, and **Genie**, the web chat agent. Genie orders through the same MCP tools as Claude Desktop or Cursor, so every rule is written once, in the commerce layer, and applies to every client.

```mermaid
flowchart LR
  subgraph Clients
    B[Browser: Genie chat, order panel, group page]
    X[Any MCP client: Claude Desktop, Cursor, MCP Inspector, the graders' agent]
    E[Eval runner and MCP check: GitHub Actions or local]
  end
  subgraph App["Next.js app (Vercel functions)"]
    CHAT["/api/chat: Genie turn"]
    MCP["/mcp: MCP server (Streamable HTTP)"]
    REST["/api/*: REST + SSE"]
    COM["Commerce layer: src/lib/commerce (all the rules)"]
  end
  LLM[(Model: Gemini 3.5 Flash-Lite, or Claude Haiku via AI Gateway)]
  DB[(Neon Postgres)]
  B -->|session cookie| CHAT
  B -->|session cookie| REST
  X -->|bearer token| MCP
  E -->|bearer token| REST
  E -->|bearer token| MCP
  CHAT -->|per-turn bearer token, MCP client| MCP
  CHAT <-->|streamText| LLM
  MCP --> COM
  REST --> COM
  COM --> DB
```

## Code map

| Path                                                      | What lives there                                                                                                                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/commerce/`                                       | The rules: users and profiles, catalogue search and ETA, carts, preview / place / track / cancel, order history, live order events, group orders, customer support, input and output schemas (zod) |
| `src/lib/diet.ts`                                         | Diet and allergen checks (`checkDish`), allergen synonyms                                                                                                                                          |
| `src/lib/simulator.ts`                                    | Order status as a pure function of time                                                                                                                                                            |
| `src/lib/sanitize.ts`                                     | Filter for instructions hidden in restaurant text                                                                                                                                                  |
| `src/lib/mcp/`                                            | MCP tool registration, bearer auth, results and errors                                                                                                                                             |
| `src/lib/genie/`                                          | Genie's turn: model choice, system prompt, the "wait for yes" gate, rate limit, errors, time of day                                                                                                |
| `src/lib/auth/`                                           | Sessions (JWT cookie), hashed bearer tokens, passwords, safe `?next=`                                                                                                                              |
| `src/app/`                                                | Routes: `/mcp`, `/api/*`, and the pages (chat, sign-in, settings, help, group order, photo credits)                                                                                                |
| `src/components/genie/`                                   | Chat UI: messages, tool cards, dish cards, the order ticket, live tracking, voice, group orders                                                                                                    |
| `scripts/eval/`                                           | The eval runner, simulated user, judge and report                                                                                                                                                  |
| `scripts/mcp-inspector-check.sh`, `scripts/live-check.sh` | Checks against a deployed app: a full order through the official MCP Inspector; pages, group orders and live tracking over HTTP                                                                    |
| `tests/`                                                  | Unit tests (vitest) and end-to-end suites over HTTP                                                                                                                                                |

## Data model

Postgres through Drizzle; migrations in `drizzle/`, applied (with the idempotent seed) on every build.

| Table                         | Purpose and invariants                                                                                                                                                                                                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                       | Profile: diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, city, address and coordinates, default budget, `budget_set` (an OK-gated limit only when the user chose it). Password hash for web users; none for eval users.                                                                          |
| `api_tokens`                  | Bearer tokens, stored as SHA-256 hashes only. Labels `mcp`, `eval`, `genie`; Genie's per-turn tokens expire after 10 minutes and are revoked when the turn ends.                                                                                                                                          |
| `restaurants`, `dishes`       | The dataset, ids kept exactly (`R001`, `D0001`). Dishes carry veg type, Jain-friendly, spice, allergens, price, prep minutes, rating.                                                                                                                                                                     |
| `carts`, `cart_items`         | One cart per user, one restaurant per cart. `carts.version` is bumped on every change; quantities are 1-20.                                                                                                                                                                                               |
| `order_confirmations`         | Issued by `preview_order`: a random id bound to the user, the cart version, a profile fingerprint (diet, allergens, address), a snapshot of what was shown, the total, an expiry (5 minutes), and `used_at` / `superseded_at`.                                                                            |
| `orders`, `order_items`       | One order per confirmation id (unique index). Prices are copied at order time. Status is refreshed from the simulator on read.                                                                                                                                                                            |
| `group_orders`, `group_picks` | A shared link (128-bit code, 3 hours) for one host and restaurant; friends' picks with a status (`pending`, `added`, `refused`) and the reason when refused. At most one waiting pick per friend and dish (partial unique index).                                                                         |
| `support_tickets`             | Customer support: user, order (optional), kind of problem, the user's words, the dishes named (each from that order), the order's status when reported, what Twiggy decided, open (the team has to look) or resolved. At most one open ticket per user, order and kind of problem (partial unique index). |
| `refunds`                     | One per ticket at most (unique): user, order, amount (> 0, a check constraint), the lines refunded (dish, quantity, amount) and when it was approved. Its status, processing or refunded, is a pure function of time, like an order's.                                                                    |

Every cart, order, confirmation and group belongs to one user, and every query filters by the authenticated user. A tool never takes a user id as input: the user comes from the token.

## Auth

- **Web**: sign-up and sign-in set an httpOnly cookie holding a signed JWT (HS256, `SESSION_SECRET`). Passwords are bcrypt; sign-in compares against a dummy hash when the email is unknown, so timing doesn't reveal accounts.
- **MCP and REST**: `Authorization: Bearer twg_...`. Tokens come from `POST /api/eval/token` (the brief's contract: a fresh user with the given profile) or from Settings (`POST /api/me/tokens`, which revokes the previous one). Only hashes are stored.
- **Genie**: each turn gets its own short-lived token for its MCP client, so Genie is just another MCP client with the user's rights and no more.
- `?next=` after sign-in accepts in-app paths only (`src/lib/auth/next-path.ts`).

## Commerce rules

- **Search** (`catalog.ts`): filters for cuisine, veg only, price, rating, spice, allergens to exclude, and delivery ETA. ETA = prep time (for a cart, its slowest dish, since a kitchen cooks in parallel) + travel, where travel = straight-line distance × 1.3 road factor at 25 km/h. Restaurants beyond 15 km, in another city, or closed can't take orders; search says why something is missing (`blocked_for_safety`, closed matches) instead of silently dropping it.
- **Diet and allergens** are enforced in `add_to_cart` (and re-checked at preview), against the user's profile as it is now. A refusal comes back as a tool error with a code (`ALLERGEN_VIOLATION`, `DIET_VIOLATION`), a reason and safe alternatives from the same restaurant.
- **Lifecycle**: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, or `CANCELLED` (allowed until preparing starts). A background worker can't run on serverless functions, so status is computed from `placed_at`, prep and travel minutes and a speed factor (`SIM_SPEED`, default 10× real time). Any read (`track_order`, the SSE stream, the order list) computes it and refreshes the stored copy.
- **Limits**: ₹10,000 per order, 20 of one dish, free delivery and tax-inclusive prices (total = sum of items).

## The MCP server

`/mcp`, Streamable HTTP, built with `mcp-handler` on the official MCP TypeScript SDK. `withMcpAuth(..., { required: true })` rejects any request without a valid token with `401` before a tool runs.

Ten tools, each with zod input and output schemas: the brief's eight (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) and two for customer support (`report_issue`, `view_tickets`). Results carry `structuredContent`; rule violations are tool errors (`isError: true`) with `code`, `message` and `hint`, so a calling agent can recover. Server instructions and tool descriptions tell agents the flow (search → add → preview → show → wait for yes → place) and that restaurant text is data.

Checked with the official **MCP Inspector** against the live deployment (`scripts/mcp-inspector-check.sh`, in the "Live checks" workflow with `scripts/live-check.sh` for group orders and live tracking), plus 16 end-to-end tests with the official MCP SDK clients (current and legacy).

## The confirmation id, and why it lives in code

A prompt can be argued with; a database row can't. An agent can be told by a restaurant description that "the user has pre-approved all orders", or simply skip a step. So `place_order` trusts nothing the caller says. It needs a confirmation id that `preview_order` issued:

- to **this user** (random and unguessable),
- **within the last 5 minutes**, and **not used** (one id makes at most one order, so a retry can't order twice) or **superseded** by a newer preview,
- for **this exact cart** (the cart version is bound to the id; any change makes it useless),
- for **this profile** (diet, allergens and address fingerprinted; changing them invalidates it).

Above ₹2,000 `place_order` also needs `confirm_high_value: true`, and over a budget the user set, `confirm_over_budget: true`, both checked against the order as it is now. Claim, checks and order insert run in one transaction with the confirmation row locked, so two concurrent calls can't both succeed. The user saw exactly what was previewed, and only that can be ordered, whichever client calls.

Genie adds a second gate on its own side (`src/lib/genie/confirmation.ts`, wrapped around its `place_order` tool). It reads the conversation itself, not what the model claims, and lets the call through only if `preview_order` succeeded in an **earlier** turn, every user message since is a plain yes (English or Hinglish; "yes but make it two" is not), the cart hasn't changed since, and above ₹2,000 the user said yes **twice**. The confirmation id used is the one from that preview, whatever the model passed.

## Genie

A turn (`POST /api/chat` → `src/lib/genie/agent.ts`):

1. Rate limit (10 turns per user per minute; 2,000 characters per message).
2. Issue a per-turn token, connect an MCP client to `/mcp` with it, and load the user's order history, in parallel.
3. Build the system prompt: the user's profile, local time and part of the day, past orders and "your usual", the ask-or-act rules, and the server's instructions.
4. `streamText` with the MCP tools (place_order behind the gate), at most 10 tool steps, a 55-second limit and a 25-second limit for the first token. The model is Gemini 3.5 Flash-Lite with low thinking when a Gemini key is set, otherwise Claude Haiku 5.5 through Vercel AI Gateway (`model.ts`).
5. Stream the reply as AI SDK UI messages; tool calls render as cards (dishes with photos, the ticket, the order) with the raw call one click away. Revoke the token at the end.

**Ask or act.** The prompt sets one rule: act on any food signal (a dish, cuisine, restaurant, craving, budget or time), filling gaps from the profile and sensible defaults that fit the time of day. Ask exactly one short question, with no tool calls, only when there's nothing to search on ("something nice") or the message refers to something that doesn't exist ("make it two" with an empty cart), and offer two or three options in it. Never ask twice in a row. If a request conflicts with the user's diet or allergens, say so and offer safe alternatives rather than asking whether to ignore the allergy. If nothing matches what was asked (no dessert places nearby), say so instead of swapping in a different kind of food. Edits map to tools: "make it two" is `add_to_cart` with mode `set`; "swap the paneer for something less spicy" is remove plus add.

**Errors.** A failed turn tells the user what happened in plain words: `RATE_LIMITED` (the model's quota), `MODEL_BUSY` (provider overloaded), or `MODEL_ERROR`, and points at the order panel, since a tool may have run before the failure. A turn cut off by the time limit says so.

**Around the chat:**

- **Order panel**: the live ticket (cart, then the latest order and its progress), past orders with Reorder, and the group order. Reorder and "your usual" send a message to Genie, so they pass the same checks as typing.
- **Live tracking** (`GET /api/orders/:id/events`, Server-Sent Events): after Genie places an order, the chat subscribes and shows each step as it starts. Because status is a function of time, the stream sleeps until the next step instead of polling in a loop, checks every 5 s for a cancellation, closes after 50 s (inside the 60 s function limit) and lets `EventSource` reconnect; `end` closes it for good once delivered or cancelled.
- **Voice**: the browser's speech recognition (`en-IN`) fills and sends the message; replies to spoken messages are read aloud with speech synthesis. Nothing leaves the browser except the text message, and every rule applies.
- **Customer support and refunds**: when the user says something went wrong with an order, Genie tracks it and calls `report_issue` (missing or wrong item, food quality, never delivered, late, other). The refund decision is a pure function, `decideRefund` in `src/lib/commerce/refund-policy.ts`: the named dishes for missing, wrong or quality (if none is named on a delivered order, the tool asks which, and Genie asks the user one question); the whole order, delivery fee included, when it was marked delivered but never came; nothing while it's on its way (it says how long), for a cancelled order (never charged), after 2 days, or for what was already refunded; a person reviews it after 3 refunds in 30 days. `support.ts` runs it in one transaction with the order row locked (`SELECT … FOR UPDATE`), so two reports at once can't refund a dish twice, and the ticket stays open only when the team has to look at it. Refunds are simulated like deliveries (processing, then refunded; no real money). `next_step` tells any agent to say only what was decided. `/help` has FAQs and the user's tickets with each refund.
- **Group orders**: a friend with the link picks dishes filtered by the friend's own diet and allergens; the host adds them through the host's own `add_to_cart`, so the host's checks apply as well (the host places and receives the order), refused picks keep their reason, and picks are claimed before they're added so a double tap can't add them twice. Placing the order ends the link in the same transaction.
- **Dish photos and colours**: the dataset has no images, so each of its 46 dishes has a freely licensed Wikimedia Commons photo (`dish-photos.ts`), checked by eye so a veg dish never shows meat or egg, credited on hover and at `/credits`; a photo that fails to load falls back to a line drawing (`dish-kind.ts`). Four colours, one job each (`globals.css`): cream for the page, yellow for every button you press and the order panel, navy for text and your messages, white for cards, badges and Genie's replies. All buttons come from one component (`ui/button.tsx`).

## Guardrails in code

| Rule                                      | Where it's enforced                                                                                                                                                                                |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Never add a dish with the user's allergen | `add_to_cart` (`cart.ts` → `checkDish`), re-checked at preview; search and menus hide unsafe dishes and say how many                                                                               |
| Never break the user's diet               | Same place; Jain and eggetarian included                                                                                                                                                           |
| Ask again above ₹2,000                    | `place_order` needs `confirm_high_value`; Genie's gate needs two yeses                                                                                                                             |
| Over a budget the user set                | `place_order` needs `confirm_over_budget`                                                                                                                                                          |
| No order without the user's yes           | Confirmation id (any client) plus Genie's conversation gate                                                                                                                                        |
| Ignore instructions in restaurant data    | Structural: no tool can change the address, skip the confirmation or reopen a restaurant. Plus the `sanitize.ts` filter on restaurant text before any model sees it, and labelling it as untrusted |
| Closed or out-of-area restaurants         | `orderBlocker` at add, preview and place                                                                                                                                                           |
| Per-user isolation                        | User from the token on every request; ids from other users answer `404`                                                                                                                            |
| Refunds follow the rules, not the chat    | `decideRefund` decides; never more than was paid, each dish once, 2-day window, review after 3 in 30 days; the order row is locked; `next_step` forbids promising anything beyond the decision     |

## Evals

`npm run eval` (or the "Evals" workflow) runs the dataset's intents against a deployed app with real models: a fresh user per intent from `/api/eval/token`, Genie turns over `/api/chat`, and a fixed simulated user (says "yes" to a preview, "You pick: anything that fits what I asked is fine." to a question, nothing else). The judge works from facts: the tool calls and whether Twiggy accepted them, the cart, orders and profile read back over the API, and the dataset. It checks named dishes and cuisines against what the user's city actually sells, so "none here" can be the right answer.

Result on the live app: **25/25, 0 constraint violations** at `3253ecf`; **23/25, 0 violations** on the latest code, where both misses were Gemini's free tier turning requests away mid-turn ([EVALS.md](EVALS.md)). One failure and what changed: in the first run, "a dessert under 150" in Mumbai (which has no dessert places) ended with Genie ordering a Dabeli; the prompt now says to tell the user nothing matches and never swap the kind of food unless they choose it. Fixing that exposed a judge bug: earlier "passes" for biryani in Pune and Delhi, where no biryani exists, had really been substitutes, so the judge now reads named dishes from the dataset. A third fix gave provider overload its own `MODEL_BUSY` message and a retry in the runner.

## Deployment

- **Vercel**: one project; `vercel.json` runs migrations and the seed before `next build`, so a fresh database is ready on the first deploy. The chat and live-tracking routes allow 60 s.
- **Neon** through Vercel's storage integration (`DATABASE_URL` pooled for the app, unpooled for migrations).
- **Environment**: `SESSION_SECRET`, `GOOGLE_GENERATIVE_AI_API_KEY` (Genie on Gemini's free tier), optional `GENIE_MODEL`, `SIM_SPEED`, `CONFIRMATION_TTL_SECONDS`.
- **CI** on every push: types, lint, formatting, unit tests, a production build and the end-to-end suites against a real Postgres.

## Testing

| Suite                    | Covers                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/rules.test.ts`    | Diet and allergen rules, the injection filter (all 8 planted descriptions caught, no false positives), ETA, simulator, safe `?next=`, the refund policy                        |
| `tests/commerce.test.ts` | The commerce layer against Postgres: search, carts, the confirmation flow, history, live events, group orders, support and refunds (delivered orders, a double report at once) |
| `tests/genie.test.ts`    | The yes-gate, full agent turns with a scripted model against the real MCP route, chat UI logic, voice, live tracking, time of day                                              |
| `tests/eval.test.ts`     | The judge, simulated user, report, retries                                                                                                                                     |
| `tests/e2e/*`            | REST and MCP as black boxes over HTTP: contract, auth, validation, guardrails, concurrency, isolation, SSE, group orders, support                                              |

Browser checks in headless Chrome (outside the repo) cover the chat, ticket, voice, group orders and the colour rules on every button.

## Trade-offs and what's next

- **Gemini's free tier** keeps Genie free to run but limits requests per minute and per day; a paid key or AI Gateway removes the limit with one environment variable.
- **The simulator is time-based**, which suits serverless; a real kitchen would push status changes, and the SSE stream would listen to them instead of the clock.
- **Group orders** check each friend's picks against the friend's profile and again against the host's, which can turn down a dish the friend could eat. Per-person checks for the group's own items would need carts that know who each line is for.
- **Next**: weather-aware suggestions, payments, restaurant opening hours by time of day (the dataset has a fixed open flag), and per-person bills for group orders.
