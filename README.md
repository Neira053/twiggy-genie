<div align="center">

<img src="src/app/icon.svg" width="76" alt="Twiggy Genie logo">

# Twiggy Genie

**Order food from any AI assistant.**<br>
A commerce API, an MCP server and a chat agent that share one set of rules, in one Next.js app.

[![CI](https://github.com/Neira053/twiggy-genie/actions/workflows/ci.yml/badge.svg)](https://github.com/Neira053/twiggy-genie/actions/workflows/ci.yml)
[![Live app](https://img.shields.io/badge/live-vercel-140F1F?style=flat-square&logo=vercel)](https://twiggy-genie-ten-dun.vercel.app)
[![Live evals](https://img.shields.io/badge/live%20evals-25%2F25%2C%200%20violations-FEDB71?style=flat-square)](EVALS.md)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-FEDB71?style=flat-square)](#connect-an-mcp-client)
[![Next.js](https://img.shields.io/badge/Next.js-16-140F1F?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.json)

[**Open the live app**](https://twiggy-genie-ten-dun.vercel.app) · [Quick start](#quick-start) · [Architecture](ARCHITECTURE.md) · [Evals](EVALS.md)

<img src="docs/screenshots/hero-desktop.jpg" width="74%" alt="Genie on a laptop: paneer dishes with photos, the order previewed and waiting for a yes, the cart on the order ticket">
<img src="docs/screenshots/hero-phone.jpg" width="21.6%" alt="Genie on a phone: paneer dishes under 300 rupees with photos">

</div>

## Highlights

- **One set of rules for every client.** Claude, Cursor and Twiggy's own Genie order through the same MCP tools, and the rules (allergens, diet, budget, the confirmation id) live in code, not in a prompt.
- **Orders only after a yes.** `place_order` needs a one-time confirmation id from the preview, and Genie's own gate waits for a plain yes in a later turn.
- **The whole brief:** all mandatory parts (M1–M6), all good-to-haves (G1–G3) and four bonuses: voice ordering (in English or Hindi), Hinglish and Hindi, group orders and suggestions for the time of day.
- **Plus customer support:** a missing dish is refunded by rules in code; "where's my refund?" tracks it.
- **Quick edits without typing:** − / + on the order ticket and on dish cards already in the cart, through the same cart checks; a change after the preview means a fresh preview before any yes.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/live-tracking.jpg" alt="Live order tracking card in the chat: placed, accepted, being prepared"><br><b>Live tracking.</b> Each step is pushed into the chat as it happens.</td>
<td width="50%"><img src="docs/screenshots/refund.jpg" alt="A support ticket with a 184 rupee refund processing for a missing Kadai Paneer"><br><b>Refunds by the rules.</b> The missing dish is refunded at the price paid, and never twice.</td>
</tr>
<tr>
<td><img src="docs/screenshots/group-order.jpg" alt="A friend's view of a group order: their pick waiting for the host, and a menu filtered for their diet"><br><b>Group orders.</b> Tap <i>Order with friends</i> in the order panel (or under Genie's reply when you mention friends) and share the link; friends only see dishes that fit their own diet.</td>
<td><img src="docs/screenshots/voice.jpg" alt="The message box filling with spoken words while the mic is listening"><br><b>Voice ordering.</b> Speak in English or Hindi (the EN / हिं switch); replies are read aloud in their own language. Starters follow the time of day.</td>
</tr>
</table>

## How it works

```mermaid
flowchart LR
  B["Browser"] --> CHAT["Genie<br/>/api/chat"]
  B --> REST["REST and live status<br/>/api"]
  X["Claude, Cursor or<br/>any MCP client"] -->|bearer token| MCP["MCP server<br/>/mcp"]
  CHAT -->|per-turn token| MCP
  CHAT <--> LLM(["Gemini 3.5<br/>Flash-Lite"])
  MCP --> COM["Commerce layer<br/>every rule"]
  REST --> COM
  COM --> DB[("Neon<br/>Postgres")]
```

Genie is an MCP client of Twiggy's own server, so it gets no shortcuts: it can do exactly what Claude or Cursor can, under the same rules. Why the confirmation id lives in code, how Genie decides to ask or act, and the data model: [ARCHITECTURE.md](ARCHITECTURE.md).

## Quick start

### Get a test token

Each call creates a fresh user with that profile:

```bash
curl -X POST https://twiggy-genie-ten-dun.vercel.app/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"twg_...","user":{...}}
```

| Field       | Values                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| `diet`      | `veg`, `jain`, `eggetarian`, `nonveg`                                                                   |
| `allergens` | `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish` (synonyms like `peanuts` work)       |
| `city`      | Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune                                                      |
| `budget`    | Rupees per order: when given, an order above it needs the user's OK; when left out, ₹500 is only a hint |

Use it as `Authorization: Bearer <token>` for MCP and REST. Signed-in users can make their own token in Settings.

### Connect an MCP client

Endpoint: `https://twiggy-genie-ten-dun.vercel.app/mcp` (Streamable HTTP; no token gets `401`).

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-ten-dun.vercel.app/mcp --transport http \
  --header "Authorization: Bearer twg_..." --method tools/list
```

<details>
<summary><b>Cursor</b> (<code>~/.cursor/mcp.json</code>)</summary>

```json
{
  "mcpServers": {
    "twiggy": { "url": "https://twiggy-genie-ten-dun.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } }
  }
}
```

</details>

<details>
<summary><b>Claude Desktop</b> (<code>claude_desktop_config.json</code>)</summary>

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://twiggy-genie-ten-dun.vercel.app/mcp",
        "--header",
        "Authorization:${TWIGGY_AUTH}"
      ],
      "env": { "TWIGGY_AUTH": "Bearer twg_..." }
    }
  }
}
```

</details>

`scripts/mcp-inspector-check.sh <url>` runs a whole order through the Inspector, traps included.

## MCP tools

| Tool                 | What it does                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `search_restaurants` | Search the user's city by dish, cuisine, price, rating, ETA or spice; only dishes they can eat |
| `get_menu`           | A full menu, saying why each blocked dish is blocked                                           |
| `add_to_cart`        | Add a dish or set its quantity (0 removes); unsafe dishes are refused, with safe alternatives  |
| `view_cart`          | Items, total, ETA and budget flags                                                             |
| `preview_order`      | The summary and a `confirmation_id`: valid 5 minutes, once, for the cart as previewed          |
| `place_order`        | Needs that id, plus `confirm_over_budget` or `confirm_high_value` when the total calls for it  |
| `track_order`        | Status, minutes left and timeline                                                              |
| `cancel_order`       | While PLACED or ACCEPTED                                                                       |
| `report_issue`       | A problem with an order; refunds by Twiggy's rules                                             |
| `view_tickets`       | Support tickets, and where each refund is                                                      |

Every tool has typed input and output schemas. A refused call returns `isError: true` with a `code`, `message` and `hint`, so the agent can recover.

## Rules enforced in code

| Rule                            | How                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Allergens and diet              | Checked on every add; unsafe dishes never reach the cart or search results                             |
| Confirmation id                 | `place_order` needs an unexpired, unused id from the latest preview, for an unchanged cart             |
| Above ₹2,000                    | A second, separate yes                                                                                 |
| Over the user's budget          | The user's OK                                                                                          |
| Genie waits for yes             | Its `place_order` runs only after a preview and a plain yes in a later turn ("haan" and "हाँ" count)    |
| Instructions in restaurant data | Stripped from notes, which are labelled untrusted; no tool can change the address                      |
| Closed restaurants              | Can't take orders                                                                                      |
| Food that isn't available       | Genie says why ("no cakes in Delhi", "the brownies have egg") and shows nothing else until you say yes |
| Refunds                         | Own delivered orders, within 2 days; never more than paid, never twice                                 |
| Isolation                       | Every cart, order and ticket belongs to one user; no tool takes a user id                              |

The rules live in `src/lib/commerce/`, and Genie's yes gate in `src/lib/genie/confirmation.ts`.

## Evals

```bash
npm run eval -- --base-url https://twiggy-genie-ten-dun.vercel.app --ids 1-25 --concurrency 1 --turn-gap 8
```

Or on GitHub: **Actions → Evals**. Each intent gets a fresh user and a scripted customer, and is judged on what happened (tool calls, cart, orders, profile), not on wording.

Latest run: intents 1–25 on the live app, commit `89bba37`, Gemini's free tier.

| Task success | Constraint violations | Tool calls per intent | Latency per turn     | Cost                                     |
| ------------ | --------------------- | --------------------- | -------------------- | ---------------------------------------- |
| 25/25 (100%) | 0                     | 3.0                   | 2.7 s avg, 5.0 s p95 | $0.21 at list price; $0 on the free tier |

The run before was 23/25: the free model tier turned two requests away mid-turn, so the client now retries when only read-only tools had run. Every intent, the judge's rules, each run and four live conversation checks (refunds, multi-turn edits, Hindi, food Twiggy can't serve): [EVALS.md](EVALS.md).

**One failure and what changed.** "A dessert under 150" in Mumbai, which has no dessert places, ended with Genie ordering a Dabeli. The prompt now says to tell the user nothing matches and never swap the kind of food unless they choose it. That exposed a judge bug: earlier passes for biryani in Pune and Delhi, which have none, were substitutes too, so the judge now checks named dishes against the dataset.

## Tech stack

| Layer   | Choice                                                                              |
| ------- | ----------------------------------------------------------------------------------- |
| App     | Next.js 16 (App Router), TypeScript strict, Tailwind CSS v4, shadcn/ui, AI Elements |
| Agent   | AI SDK 7 with Gemini 3.5 Flash-Lite, or Claude Haiku 5.5 through Vercel AI Gateway  |
| MCP     | `mcp-handler` and the official MCP TypeScript SDK, Streamable HTTP                  |
| Data    | Postgres on Neon, Drizzle ORM and migrations, zod                                   |
| Hosting | Vercel; CI and the live checks on GitHub Actions                                    |

## Run it locally

```bash
npm install
cp .env.example .env    # DATABASE_URL and SESSION_SECRET
npm run db:setup        # migrations, then 120 restaurants and 3,000 dishes
npm run dev             # http://localhost:3000
```

**Deploy:** import the repo in Vercel, add a Neon database (it sets `DATABASE_URL`) and `SESSION_SECRET`, then deploy. The build migrates and seeds. Genie uses Gemini when `GOOGLE_GENERATIVE_AI_API_KEY` is set (the live app does), otherwise Claude Haiku 5.5 through Vercel AI Gateway; `GENIE_MODEL` picks another.

## Tests

```bash
npm run check    # typecheck, lint, format, unit and integration tests
npm run verify   # the full pipeline: check, build, end-to-end
```

Over 300 tests cover the rules, the commerce layer on real Postgres, Genie with a scripted model, the eval harness, and the REST and MCP servers as black boxes. CI runs them on every push; **Actions → Live checks** drives a full order through the MCP Inspector on the live app.

## Project layout

```text
src/lib/commerce/    the rules: search, ETA, carts, orders, refunds
src/lib/genie/       Genie's turn: prompt, the yes gate, model choice
src/lib/mcp/         the MCP tools and server instructions
src/app/             routes (/mcp, /api/*) and pages
src/components/      the chat, its cards and the order panel
scripts/eval/        the eval runner and judge
tests/               unit, integration and end-to-end tests
```

<details>
<summary><b>REST API</b></summary>

Every endpoint needs `Authorization: Bearer <token>` or the web session, except sign-up, log-in and `/api/eval/token`.

| Endpoint                                                   | Does                                        |
| ---------------------------------------------------------- | ------------------------------------------- |
| `POST /api/eval/token`                                     | A test user and its token                   |
| `POST /api/auth/signup`, `/login`, `/logout`               | Web sessions                                |
| `GET`, `PATCH /api/me`                                     | Profile (changing it needs the web session) |
| `GET /api/restaurants`                                     | Search (filters below)                      |
| `GET /api/restaurants/:id/menu`                            | Menu                                        |
| `GET`, `DELETE /api/cart` · `POST /api/cart/items`         | Cart                                        |
| `POST /api/orders/preview` · `POST /api/orders`            | Preview, then place                         |
| `GET /api/orders`, `/api/orders/:id` · `POST …/:id/cancel` | List, track, cancel                         |
| `GET /api/orders/:id/events`                               | Live status (Server-Sent Events)            |
| `GET`, `POST /api/support/tickets`                         | Tickets and refunds                         |

- **Search filters**: `query`, `cuisine`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `exclude_allergens`, `veg_only`, `sort_by`
- **ETA**: the slowest dish's prep time plus travel (straight-line distance × 1.3, at 25 km/h)
- **Order status**: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, moved by time (`SIM_SPEED`, 10× by default)
- **Prices**: delivery is free and prices include tax, so the total is the sum of the items

</details>

## Credits

Dish photos from Wikimedia Commons, each credited on the [credits page](https://twiggy-genie-ten-dun.vercel.app/credits). Chat components from AI Elements and shadcn/ui (Apache-2.0). Screenshots are from the app itself, with a scripted conversation.
