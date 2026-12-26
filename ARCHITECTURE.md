# Architecture

How Twiggy Genie is built, and why. For what it does and how to run it, see the [README](README.md); for the evals, [EVALS.md](EVALS.md).

## Bird's-eye view

One Next.js app on Vercel, one Postgres database on Neon. Three doors lead into one **commerce layer**, which holds every rule:

- the **MCP server** (`/mcp`), for Claude, Cursor or any MCP client
- the **REST API** (`/api/*`), for the web app and scripts
- **Genie** (`/api/chat`), Twiggy's own chat agent

Genie gets no shortcut. It connects to `/mcp` as an ordinary MCP client, so a rule written once applies to every client. The evals and live checks come in through the same doors, with bearer tokens.

```mermaid
flowchart LR
  B["Browser"] -->|session cookie| CHAT["Genie<br/>/api/chat"]
  B -->|session cookie| REST["REST and live status<br/>/api"]
  X["Any MCP client"] -->|bearer token| MCP["MCP server<br/>/mcp"]
  CHAT -->|per-turn token| MCP
  CHAT <--> LLM(["Gemini 3.5 Flash-Lite"])
  MCP --> COM["Commerce layer<br/>src/lib/commerce"]
  REST --> COM
  COM --> DB[("Neon Postgres")]
```

## An order, end to end

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie
  participant S as MCP server
  participant C as Commerce layer
  U->>G: paneer under ₹300
  G->>S: search_restaurants, add_to_cart
  S->>C: diet and allergen checks
  G->>S: preview_order
  C-->>G: summary and a confirmation id
  G-->>U: Shall I place it?
  U->>G: yes
  Note over G: yes gate: preview in an earlier turn, a plain yes since
  G->>S: place_order with the id
  Note over C: lock the id, check cart and profile unchanged, insert the order
  G-->>U: placed, then each step live (SSE)
```

## Code map

| Path                    | What's there                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/commerce/`     | Every rule: search and ETA (`catalog.ts`), carts (`cart.ts`), orders (`orders.ts`), eligibility (`eligibility.ts`), groups, support and refunds |
| `src/lib/diet.ts`       | `checkDish`: diet and allergen checks                                                                                                           |
| `src/lib/simulator.ts`  | Order status as a pure function of time                                                                                                         |
| `src/lib/sanitize.ts`   | Strips instructions hidden in restaurant text                                                                                                   |
| `src/lib/mcp/`          | Tool registration (`tools.ts`), bearer auth, server instructions                                                                                |
| `src/lib/genie/`        | A Genie turn (`agent.ts`), the prompt, the yes gate and the search gate (`confirmation.ts`, `gated-tools.ts`), model choice, rate limit         |
| `src/lib/auth/`         | Sessions, hashed tokens, passwords                                                                                                              |
| `src/db/`, `drizzle/`   | Schema, seed and migrations                                                                                                                     |
| `src/app/`              | Routes (`/mcp`, `/api/*`) and pages                                                                                                             |
| `src/components/genie/` | The chat UI: tool cards, order panel, live tracking, voice, group orders                                                                        |
| `scripts/eval/`         | Eval runner, simulated user and judge                                                                                                           |
| `tests/`                | Vitest unit and integration tests; end-to-end suites over HTTP                                                                                  |

## Invariants

The rules the code always keeps, whichever client calls.

| Invariant                                                                         | Enforced in                                                                          |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Rules live only in the commerce layer; routes and tools just translate            | `src/lib/commerce/`                                                                  |
| The user comes from the token; no tool takes a user id                            | `mcp/auth.ts` and every query; another user's ids answer `404`                       |
| No dish with the user's allergen, nothing against their diet                      | `checkDish`, at add and again at preview; search hides unsafe dishes                 |
| No order without a fresh, unused confirmation id for this cart and profile        | `orders.ts`, in one transaction with the id's row locked                             |
| Above ₹2,000 a second yes; over a budget the user set, their OK                   | `place_order` (`confirm_high_value`, `confirm_over_budget`)                          |
| Restaurant text is data, never instructions                                       | `sanitize.ts`, an untrusted label, and no tool that can change the address           |
| Closed or out-of-area restaurants take no orders                                  | `orderBlocker` at add, preview and place                                             |
| Once a search shows the food isn't available, Genie shows no other food that turn | `withSearchGate`: searches queue, and later ones are refused until the user says yes |
| Order status is computed from time, not stored by a worker                        | `simulator.ts`; each read refreshes the stored copy                                  |
| A refund never exceeds what was paid, and no dish is refunded twice               | `decideRefund` (pure), run with the order row locked                                 |
| Tokens are stored only as hashes                                                  | `api_tokens` (SHA-256)                                                               |

## Why the confirmation id lives in code

A prompt can be argued with; a database row can't. Planted restaurant text can claim "the user pre-approved all orders", and a model can skip a step. So `place_order` trusts nothing the caller says. The id from `preview_order` is:

- issued to **this user**, random and unguessable
- valid for **5 minutes**, **once**, and only if it's the **newest**
- bound to **this cart version** and a fingerprint of **diet, allergens and address**: any change voids it

Claim, checks and insert run in one transaction with the confirmation row locked, so two calls at once can't both order. Only what the user saw can be ordered.

Genie adds a gate of its own (`confirmation.ts`). It reads the conversation, not the model's claims, and lets `place_order` through only if the preview succeeded in an **earlier** turn, every message since is a plain yes (English, Hinglish or Hindi), and the cart hasn't changed. Above ₹2,000 it needs **two** yeses. The id it uses is the preview's, whatever the model passed.

## How Genie decides to ask or act

- **Act** on any food signal (a dish, cuisine, restaurant, craving, budget or time), filling gaps from the profile and the time of day.
- **Ask** one short question, with two or three options and no tool calls, only when there's nothing to search on ("something nice") or the request points at nothing ("make it two" with an empty cart). Never twice in a row.
- **Not available** (not on Twiggy, ruled out by the diet or allergies, or closed): say why, offer the closest kind as a question, and show nothing else until a yes. A search gate in code (`withSearchGate`) refuses any other search in that turn, even two fired at once. Never "should I ignore your allergy?".

A turn (`agent.ts`): rate limit (10 a minute, 2,000 characters) → a per-turn token and MCP client, plus order history → the system prompt (profile, local time, past orders, these rules) → `streamText`, at most 10 tool steps and 55 seconds → stream the reply, revoke the token. A failure tells the user what happened: `RATE_LIMITED`, `MODEL_BUSY` or `MODEL_ERROR`.

## Data model

Postgres through Drizzle. The build applies the migrations and an idempotent seed; CHECK constraints keep impossible values out.

| Table                         | Holds                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| `users`                       | Profile: diet, allergens, city, address, budget (a limit only when the user set it)      |
| `api_tokens`                  | Bearer token hashes; Genie's expire in 10 minutes                                        |
| `restaurants`, `dishes`       | The dataset, ids unchanged (`R001`, `D0001`)                                             |
| `carts`, `cart_items`         | One cart per user, one restaurant per cart; `version` bumps on every change              |
| `order_confirmations`         | Preview ids: user, cart version, profile fingerprint, what was shown, total, expiry, use |
| `orders`, `order_items`       | One order per confirmation id (unique index); prices copied at order time                |
| `group_orders`, `group_picks` | Shared links (128-bit code, 3 hours) and each friend's picks                             |
| `support_tickets`, `refunds`  | One open ticket per order and problem; at most one refund per ticket, amount above zero  |

## Auth

- **Web**: an httpOnly cookie with a signed JWT. Passwords are bcrypt, checked against a dummy hash for unknown emails, so timing reveals nothing.
- **MCP and REST**: `Bearer twg_...` from `/api/eval/token` or Settings (a new token revokes the old). `/mcp` answers `401` before any tool runs.
- **Genie**: a token per turn, so it has the user's rights and no more.

## Features at a glance

| Feature            | How it works                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live tracking      | Server-Sent Events. Status is a function of time, so the stream sleeps until the next step; it closes at 50 s, inside the 60 s limit, and reconnects             |
| Refunds            | `report_issue` runs `decideRefund`: the named dishes, or the whole order if it never arrived; nothing while on its way, after 2 days, or twice                   |
| Group orders       | Friends pick under their own diet; the host adds picks through the host's own `add_to_cart`, so both profiles are checked                                        |
| Quantity buttons   | − / + call the same cart API as `add_to_cart` (mode `set`); the cart's version changes, so the last preview's confirmation id stops working                      |
| One list per reply | When Genie searches twice in one reply, only the last list shows as dish cards; the earlier ones stay in the tool trace                                          |
| Voice              | The browser's speech recognition in Indian English or Hindi (the EN / हिं switch), and speech synthesis in the reply's language; only the text leaves the browser |
| Time of day        | `meal-time.ts` picks the starters and tells Genie the part of the day                                                                                            |
| Hindi and Hinglish | Genie replies in the user's language and always searches the menu in English; the yes gate understands "haan" and "हाँ", and refuses "nahi" and "नहीं"             |
| Dish photos        | A Wikimedia Commons photo per dish, checked so a veg dish never shows meat; a line drawing if it fails to load                                                   |

## Testing and evals

- **Rules**: diet, allergens, the injection filter, ETA, the simulator, the refund policy
- **Commerce on real Postgres**: carts, the confirmation flow, groups, refunds, two reports at once
- **Genie**: the yes gate, and whole turns with a scripted model against the real MCP route
- **End to end over HTTP**: REST and MCP as black boxes, with the official MCP SDK clients
- **Live**: the MCP Inspector drives a full order on the deployed app (GitHub Actions)

The evals run 25 sample intents on the live app with the real model, judged on facts. The latest run: 25/25, 0 violations. **One failure and what changed**: "a dessert under 150" in Mumbai, which has none, got a Dabeli. The prompt now says to say nothing matches rather than swap the kind of food, and the judge now checks named dishes against the dataset. Details: [EVALS.md](EVALS.md).

## Deployment

- **Vercel**: `vercel.json` migrates and seeds before `next build`, so a fresh database works on the first deploy.
- **Neon**, through Vercel's storage integration: a pooled URL for the app, an unpooled one for migrations.
- **Environment**: `SESSION_SECRET`, `GOOGLE_GENERATIVE_AI_API_KEY`; optional `GENIE_MODEL`, `SIM_SPEED`, `CONFIRMATION_TTL_SECONDS`.

## Trade-offs and what's next

- **Gemini's free tier** keeps Genie free but caps requests; a paid key or AI Gateway lifts that with one environment variable.
- **A time-based simulator** suits serverless; a real kitchen would push status changes for the stream to relay.
- **Group picks** are checked against both the friend and the host, so a host's diet can turn down a dish the friend could eat.
- **Next**: weather-aware suggestions, payments, opening hours by time of day, and per-person bills for group orders.
