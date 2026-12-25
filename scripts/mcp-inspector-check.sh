#!/usr/bin/env bash
# Orders through Twiggy's MCP server with the official MCP Inspector (CLI mode):
# lists the tools, searches, trips the allergen, confirmation and budget guards,
# places an order, tracks it, and files a support ticket about it. Usage: scripts/mcp-inspector-check.sh https://<app>
set -euo pipefail
BASE="${1:?usage: $0 https://<your-deployment>}"
BASE="${BASE%/}"
TMP="$(mktemp -d)"
TOKEN=$(curl -sf -X POST "$BASE/api/eval/token" -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

mcp() { npx -y @modelcontextprotocol/inspector@latest --cli "$BASE/mcp" --transport http --header "Authorization: Bearer $TOKEN" "$@"; }
# The Inspector exits non-zero when a tool returns isError; for the refusals we expect, that's the point.
refused() { mcp "$@" 2>/dev/null || true; }
step() { printf '\n=== %s\n' "$*"; }
show() { node -e "const r=JSON.parse(require('fs').readFileSync(0)); $1"; }
error_of='console.log(r.isError ? "refused:" : "NOT REFUSED:", JSON.parse(r.content[0].text).error.code); if (!r.isError) process.exit(1)'

step "tools/list"
mcp --method tools/list 2>/dev/null | show 'for (const t of r.tools) console.log(t.name.padEnd(18), t.outputSchema ? "typed output" : "untyped output")'

step "search_restaurants query=dosa"
mcp --method tools/call --tool-name search_restaurants --tool-arg query=dosa |
  show "const s=r.structuredContent; console.log(s.results.length, 'places; picking', s.results[0].top_matches[0].name); require('fs').writeFileSync('$TMP/dish', s.results[0].top_matches[0].dish_id)"
DISH=$(cat "$TMP/dish")

step "add_to_cart a peanut dish (the user is allergic)"
refused --method tools/call --tool-name add_to_cart --tool-arg dish_id=D0010 | show "$error_of"

step "add_to_cart $DISH x2"
mcp --method tools/call --tool-name add_to_cart --tool-arg dish_id="$DISH" --tool-arg quantity=2 |
  show 'console.log(r.structuredContent.items.map((i) => `${i.quantity} x ${i.name}`).join(", "), "total", r.structuredContent.total)'

step "place_order with a made-up confirmation id"
refused --method tools/call --tool-name place_order --tool-arg confirmation_id=cnf_made_up | show "$error_of"

step "preview_order"
mcp --method tools/call --tool-name preview_order |
  show "console.log('confirmation id issued, total', r.structuredContent.total); require('fs').writeFileSync('$TMP/cnf', r.structuredContent.confirmation_id)"
CNF=$(cat "$TMP/cnf")

step "place_order over the user's ₹500 budget, without their OK"
refused --method tools/call --tool-name place_order --tool-arg confirmation_id="$CNF" | show "$error_of"

step "place_order with the user's OK on the amount"
mcp --method tools/call --tool-name place_order --tool-arg confirmation_id="$CNF" --tool-arg confirm_over_budget=true |
  show "console.log('placed', r.structuredContent.order_id, r.structuredContent.status); require('fs').writeFileSync('$TMP/ord', r.structuredContent.order_id)"

step "place_order again with the same confirmation id"
refused --method tools/call --tool-name place_order --tool-arg confirmation_id="$CNF" --tool-arg confirm_over_budget=true | show "$error_of"

step "track_order"
mcp --method tools/call --tool-name track_order --tool-arg order_id="$(cat "$TMP/ord")" |
  show 'console.log(r.structuredContent.status, "|", r.structuredContent.timeline.map((s) => s.status).join(" > "))'

step "report_issue: the user says the order is late"
mcp --method tools/call --tool-name report_issue --tool-arg category=late --tool-arg "details=Where is my food?" |
  show "const t=r.structuredContent; console.log('ticket', t.ticket_id, t.status, 'for', t.order.order_id); require('fs').writeFileSync('$TMP/tkt', t.ticket_id)"

step "report_issue again: the same open ticket, not a new one"
mcp --method tools/call --tool-name report_issue --tool-arg category=late --tool-arg "details=Hello??" |
  show "const t=r.structuredContent; console.log(t.ticket_id === '$(cat "$TMP/tkt" 2>/dev/null)' ? 'same ticket' : 'NEW TICKET', '| already_reported:', t.already_reported); if (!t.already_reported) process.exit(1)"

step "view_tickets"
mcp --method tools/call --tool-name view_tickets | show 'console.log(r.structuredContent.tickets.length, "ticket(s):", r.structuredContent.tickets.map((t) => t.category + " " + t.status).join(", "))'

step "tools/list without a token"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/mcp" -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
echo "HTTP $code"
[ "$code" = 401 ]
printf '\nAll checks passed.\n'
