#!/usr/bin/env bash
# Checks a deployed Twiggy over HTTP with fresh test users (no model needed):
# the sign-in pages, a group order end to end, and live order tracking (SSE).
# Usage: scripts/live-check.sh https://<your-deployment>
set -euo pipefail
BASE="${1:?usage: $0 https://<your-deployment>}"
BASE="${BASE%/}"
pass() { printf '  ok   %s\n' "$*"; }
fail() {
  printf '  FAIL %s\n' "$*"
  exit 1
}
step() { printf '\n=== %s\n' "$*"; }
json() { node -e "const r=JSON.parse(require('fs').readFileSync(0)); console.log($1)"; }
token() { curl -sf -X POST "$BASE/api/eval/token" -H 'content-type: application/json' -d "$1" | json 'r.token'; }
# call METHOD PATH TOKEN [JSON BODY] -> prints "<status> <body>"
call() {
  local args=(-s -o /tmp/body -w '%{http_code}' -X "$1" "$BASE$2" -H "Authorization: Bearer $3")
  [ $# -ge 4 ] && args+=(-H 'content-type: application/json' -d "$4")
  local code
  code=$(curl "${args[@]}")
  echo "$code $(cat /tmp/body)"
}
status_of() { echo "${1%% *}"; }
body_of() { echo "${1#* }"; }

step "Pages"
code=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$BASE/")
[[ "$code" == 307* && "$code" == *"/login"* ]] && pass "signed out, / goes to sign-in" || fail "/ -> $code"
page=$(curl -s "$BASE/login")
[[ "$page" == *'theme-color" content="#fedb71"'* ]] && pass "new palette is live (yellow browser bar)" || fail "theme colour"
[[ "$page" == *"bg-honey"* ]] && pass "yellow panel on sign-in" || fail "panel colour"
HELP=$(curl -s "$BASE/help")
[[ "$HELP" == *"How do I order?"* ]] && pass "the Help page answers questions" || fail "help page"
[[ "$HELP" == *"How can Genie help me get a refund?"* && "$HELP" == *"My order never arrived"* ]] &&
  pass "and explains how refunds work" || fail "help page: refunds"
code=$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/group/some-code")
[[ "$code" == *"/login?next=%2Fgroup%2Fsome-code" ]] && pass "a group link sends you to sign in and back" || fail "group redirect: $code"

step "Group order"
HOST=$(token '{"diet":"veg","allergens":[],"city":"Bengaluru","budget":2000}')
FRIEND=$(token '{"diet":"nonveg","allergens":["peanut"],"city":"Bengaluru"}')
r=$(call POST /api/me/group "$HOST")
[ "$(status_of "$r")" = 409 ] && pass "an empty cart can't start a group" || fail "empty cart: $r"
call POST /api/cart/items "$HOST" '{"dish_id":"D0001","quantity":1}' >/dev/null
r=$(call POST /api/me/group "$HOST")
[ "$(status_of "$r")" = 201 ] || fail "start: $r"
CODE=$(body_of "$r" | json 'r.code')
pass "host shares a link (/group/${CODE:0:6}...)"
r=$(call POST "/api/groups/$CODE/picks" "$FRIEND" '{"dish_id":"D0010"}')
[ "$(status_of "$r")" = 422 ] && pass "friend can't pick a dish with their allergen" || fail "peanut pick: $r"
r=$(call POST "/api/groups/$CODE/picks" "$FRIEND" '{"dish_id":"D0002"}')
[ "$(status_of "$r")" = 200 ] && pass "non-veg friend picks chicken" || fail "chicken pick: $r"
r=$(call POST "/api/groups/$CODE/picks" "$FRIEND" '{"dish_id":"D0001","quantity":2}')
[ "$(status_of "$r")" = 200 ] && pass "friend picks 2 dosas" || fail "dosa pick: $r"
r=$(call POST /api/me/group/add-to-cart "$HOST")
[ "$(status_of "$r")" = 200 ] || fail "add picks: $r"
summary=$(body_of "$r" | json 'r.cart.items.map((i) => i.quantity + "x" + i.dish_id).join(",") + " | " + r.group.picks.map((p) => p.dish_id + ":" + p.status).join(",")')
[ "$summary" = "3xD0001 | D0002:refused,D0001:added" ] && pass "picks go through the veg host's checks: dosas in, chicken refused" || fail "add picks: $summary"

step "Live order tracking (SSE)"
PREVIEW=$(call POST /api/orders/preview "$HOST")
CNF=$(body_of "$PREVIEW" | json 'r.confirmation_id')
r=$(call POST /api/orders "$HOST" "{\"confirmation_id\":\"$CNF\"}")
[ "$(status_of "$r")" = 201 ] || fail "place: $r"
ORDER=$(body_of "$r" | json 'r.order_id')
pass "order placed ($ORDER)"
r=$(call GET "/api/groups/$CODE" "$FRIEND")
[ "$(status_of "$r")" = 410 ] && pass "placing the order ended the group link" || fail "group after order: $r"
stream=$(curl -s -N --max-time 8 -H "Authorization: Bearer $HOST" "$BASE/api/orders/$ORDER/events" || true)
[[ "$stream" == retry:* && "$stream" == *'event: status'* && "$stream" == *'"status":"PLACED"'* ]] &&
  pass "the stream opens with the current status" || fail "stream: ${stream:0:200}"
r=$(call GET "/api/orders/$ORDER/events" "$FRIEND")
[ "$(status_of "$r")" = 404 ] && pass "nobody else can follow the order" || fail "stranger: $r"
call POST "/api/orders/$ORDER/cancel" "$HOST" '{"reason":"live check"}' >/dev/null
stream=$(curl -s -N --max-time 15 -H "Authorization: Bearer $HOST" "$BASE/api/orders/$ORDER/events" || true)
[[ "$stream" == *'"status":"CANCELLED"'* && "$stream" == *'event: end'* ]] &&
  pass "after a cancellation the stream says so and ends" || fail "cancelled stream: ${stream:0:200}"

printf '\nAll checks passed.\n'
