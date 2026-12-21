# Twiggy Genie

Order food from any AI assistant, over MCP. Three pieces in one Next.js app:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders, order-status simulator (`/api/*`)
2. **Twiggy MCP server**: `/mcp`, Streamable HTTP, bearer token per user _(Module 2, in progress)_
3. **Genie**: Twiggy's own chat agent on the same MCP tools _(Module 3, in progress)_

> Status: Module 1 (data model, commerce API, auth, eval token) is done and tested. This README grows with each module.

## Get a test token

```bash
curl -X POST https://<your-deployment>/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"twg_...","user":{...}}
```

Each call creates a fresh, isolated user with that profile. Use the token as `Authorization: Bearer <token>`, both for the REST API and as the MCP bearer token.

- `diet`: `veg` | `jain` | `eggetarian` | `nonveg` (also accepts `vegetarian`, `non-veg`)
- `allergens`: any of `dairy, gluten, soy, peanut, tree_nut, egg, shellfish` (synonyms like `peanuts`, `milk`, `prawns`, `nuts` are mapped)
- `city`: `Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune` (also `Bangalore`, `Bombay`)
- `budget`: default per-order budget in rupees (orders above it are flagged; orders above ₹2,000 always need a second confirmation)

Signed-in website users can also create an MCP token with `POST /api/me/tokens`.

## Run locally

```bash
npm install
cp .env.example .env          # set DATABASE_URL and SESSION_SECRET
npm run db:setup              # create tables + seed 120 restaurants / 3,000 dishes (ids unchanged)
npm run dev                   # http://localhost:3000
npm test                      # unit + integration tests (needs a Postgres test DB, see vitest.config.ts)
```

## REST API (Module 1)

All endpoints except auth and eval need `Authorization: Bearer <token>` or a session cookie.

| Method       | Path                                                                                                                                   | What it does                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| POST         | `/api/eval/token`                                                                                                                      | Fresh user from a profile, returns `{token}`                                  |
| POST         | `/api/auth/signup`, `/api/auth/login`, `/api/auth/logout`                                                                              | Web sessions (httpOnly cookie)                                                |
| GET / PATCH  | `/api/me`                                                                                                                              | Profile. PATCH needs the web session (bearer tokens can't change the address) |
| GET          | `/api/restaurants?query=&cuisine=&max_price=&min_rating=&max_eta_minutes=&min_spice=&max_spice=&exclude_allergens=&veg_only=&sort_by=` | Search in the user's city. Diet and allergens are always applied              |
| GET          | `/api/restaurants/:id/menu`                                                                                                            | Menu with `allowed_for_user` and reasons per dish                             |
| GET / DELETE | `/api/cart`                                                                                                                            | View or empty the cart                                                        |
| POST         | `/api/cart/items`                                                                                                                      | `{dish_id, quantity?, mode?: "add"\|"set", replace_cart?}`                    |
| POST         | `/api/orders/preview`                                                                                                                  | Returns a `confirmation_id` (expires in 5 min)                                |
| POST         | `/api/orders`                                                                                                                          | `{confirmation_id, confirm_high_value?}` places the order                     |
| GET          | `/api/orders`, `/api/orders/:id`                                                                                                       | List / track (status from the simulator)                                      |
| POST         | `/api/orders/:id/cancel`                                                                                                               | Allowed while PLACED or ACCEPTED                                              |

## Key rules (enforced in code)

- **Diet**: veg = veg dishes; jain = veg and Jain-friendly; eggetarian = veg or egg; nonveg = anything.
- **Allergens**: a dish with any of the user's allergens can't be added; the error lists safe alternatives.
- **ETA** = slowest dish's prep time + travel (haversine × 1.3 road factor at 25 km/h).
- **Lifecycle**: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, worked out from timestamps (`SIM_SPEED` sets how fast). Closed restaurants (`is_open: false`) can't take orders.
- **Confirmation id**: `place_order` only works with an unexpired, unused id from the user's latest `preview_order`, and only if the cart hasn't changed since. Above ₹2,000 it also needs `confirm_high_value: true`.
- **Pricing**: free delivery and tax-inclusive prices, so total = sum of items (keeps budget checks unambiguous).
