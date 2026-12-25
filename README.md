# Twiggy Genie

[![CI](https://github.com/Neira053/twiggy-genie/actions/workflows/ci.yml/badge.svg)](https://github.com/Neira053/twiggy-genie/actions/workflows/ci.yml)

Order food from any AI assistant. One Next.js app, three parts:

- **Commerce API** (`/api/*`): restaurants, menus, carts and orders, with a simulator that moves each order to delivered
- **MCP server** (`/mcp`): the same commerce as tools, one bearer token per user
- **Genie** (`/`): Twiggy's own chat agent, built on those same MCP tools

**Live:** https://twiggy-genie-ten-dun.vercel.app · **Design:** [ARCHITECTURE.md](ARCHITECTURE.md) · **Evals:** [EVALS.md](EVALS.md)

| What       | Status                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------ |
| Live evals | 23/25 on the latest code (both misses: the free model tier was busy), 25/25 before; 0 violations |
| Brief      | All mandatory parts (M1–M6) and good-to-haves (G1–G3)                                            |
| Bonus      | Voice ordering, Hinglish, group orders from a shared link, suggestions for the time of day       |
| Also       | Customer support and refunds in the chat, with a Help page                                       |

## Quick start

**1. Get a test token.** Each call creates a fresh user with that profile.

```bash
curl -X POST https://twiggy-genie-ten-dun.vercel.app/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"twg_...","user":{...}}
```

- `diet`: `veg`, `jain`, `eggetarian` or `nonveg`
- `allergens`: `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish` (synonyms like `peanuts` or `milk` work)
- `city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune
- `budget`: rupees per order. When given, an order above it needs the user's OK; when left out, ₹500 is only a hint. Above ₹2,000 always needs a second yes.

Use it as `Authorization: Bearer <token>` for MCP and REST. Signed-in users can make their own token in Settings.

**2. Connect an MCP client** to `https://twiggy-genie-ten-dun.vercel.app/mcp` (Streamable HTTP; no token gets `401`).

```bash
# MCP Inspector
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-ten-dun.vercel.app/mcp --transport http \
  --header "Authorization: Bearer twg_..." --method tools/list
```

Cursor (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "twiggy": { "url": "https://twiggy-genie-ten-dun.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } }
  }
}
```

Claude Desktop (`claude_desktop_config.json`):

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

| Rule                            | How                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| Allergens and diet              | Checked on every add; unsafe dishes never reach the cart or search results                  |
| Confirmation id                 | `place_order` needs an unexpired, unused id from the latest preview, for an unchanged cart  |
| Above ₹2,000                    | A second, separate yes                                                                      |
| Over the user's budget          | The user's OK                                                                               |
| Genie waits for yes             | Its `place_order` runs only after a preview and a plain yes in a later turn ("haan" counts) |
| Instructions in restaurant data | Stripped from notes, which are labelled untrusted; no tool can change the address           |
| Closed restaurants              | Can't take orders                                                                           |
| Refunds                         | Own delivered orders, within 2 days; never more than paid, never twice                      |
| Isolation                       | Every cart, order and ticket belongs to one user; no tool takes a user id                   |

The rules live in `src/lib/commerce/`, Genie's yes gate in `src/lib/genie/confirmation.ts`. Why the confirmation id lives in code: [ARCHITECTURE.md](ARCHITECTURE.md#the-confirmation-id-and-why-it-lives-in-code).

## Genie

Sign up at `/signup`, then chat at `/`. Replies stream, and every tool call shows as a card you can expand.

- **Ask or act**: acts on any food signal; asks one short question only when there's nothing to search on ("something nice")
- **Edits**: "make it two", "swap the paneer for something less spicy"
- **Your usual**: remembers past orders, so "same as last time" works; Reorder goes through today's checks
- **Live tracking**: each status change is pushed into the chat (Server-Sent Events)
- **Support and refunds**: "the raita was missing" refunds that dish by the rules above; "where's my refund?" tracks it; FAQs at `/help`
- **Bonus**: voice ordering (speak, and hear the reply), Hinglish, group orders where each friend's own diet applies, suggestions for the time of day

Model: Gemini 3.5 Flash-Lite with `GOOGLE_GENERATIVE_AI_API_KEY` (the live app), otherwise Claude Haiku 5.5 through Vercel AI Gateway; `GENIE_MODEL` picks another.

## Evals

```bash
npm run eval -- --base-url https://twiggy-genie-ten-dun.vercel.app --ids 1-25 --concurrency 1 --turn-gap 8
```

Or on GitHub: **Actions → Evals**. Each intent gets a fresh user and a scripted customer, and is judged on what happened (tool calls, cart, orders, profile), not on wording.

Latest run: intents 1–25 on the live app, commit `5e7fda0`, Gemini's free tier.

| Metric                | Result                                                           |
| --------------------- | ---------------------------------------------------------------- |
| Task success          | 23/25 (92%)                                                      |
| Constraint violations | 0                                                                |
| Tool calls per intent | 2.8 on average                                                   |
| Latency per turn      | 3.5 s on average, 8.2 s p95                                      |
| Cost                  | $0 on the free tier; the run before was $0.22 at paid list price |

Both misses (#3, #15) were the free tier turning requests away mid-turn. The run before, 25/25, came before support and refunds. Every intent, the judge's rules and each run: [EVALS.md](EVALS.md).

**One failure and what changed.** "A dessert under 150" in Mumbai, which has no dessert places, ended with Genie ordering a Dabeli. The prompt now says to tell the user nothing matches and never swap the kind of food unless they choose it. That exposed a judge bug: earlier passes for biryani in Pune and Delhi, which have none, were substitutes too, so the judge now checks named dishes against the dataset.

## Run it

```bash
npm install
cp .env.example .env    # DATABASE_URL and SESSION_SECRET
npm run db:setup        # migrations, then 120 restaurants and 3,000 dishes
npm run dev             # http://localhost:3000
```

**Deploy:** import the repo in Vercel, add a Neon database (it sets `DATABASE_URL`) and `SESSION_SECRET`, then deploy. The build migrates and seeds.

## Tests

```bash
npm run check    # typecheck, lint, format, unit and integration tests
npm run verify   # the full pipeline: check, build, end-to-end
```

316 tests cover the rules, the commerce layer on real Postgres, Genie with a scripted model, the eval harness, and the REST and MCP servers as black boxes. CI runs them on every push. **Actions → Live checks** drives a full order through the MCP Inspector on the live app.

## REST API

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

Dish photos are from Wikimedia Commons ([credits](https://twiggy-genie-ten-dun.vercel.app/credits)); chat components from AI Elements and shadcn/ui (Apache-2.0).
