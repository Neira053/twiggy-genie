#!/usr/bin/env bash
# Full pre-push verification, repeated RUNS times (default 3) to catch flaky tests:
#   typecheck + lint + format + unit/integration tests, production build,
#   then REST + MCP end-to-end tests against the built app.
# Stops at the first failure. Needs DATABASE_URL (migrated + seeded) and a test DB.
set -euo pipefail

RUNS="${1:-3}"
PORT="${PORT:-3100}"
LOG="${TMPDIR:-/tmp}/twiggy-verify-server.log"

server_pid=""

# Stopping the server is expected to end it with SIGTERM (exit 143): that's not a failure.
stop_server() {
  if [ -n "$server_pid" ]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
    server_pid=""
  fi
}
trap stop_server EXIT

if curl -s -o /dev/null "http://localhost:$PORT"; then
  echo "Port $PORT is already in use; stop that server or set PORT." >&2
  exit 1
fi

for run in $(seq 1 "$RUNS"); do
  echo "=== verify run $run/$RUNS ==="
  npm run check
  npm run build
  ./node_modules/.bin/next start -p "$PORT" > "$LOG" 2>&1 &
  server_pid=$!
  npx wait-on -t 60000 "http://localhost:$PORT"
  E2E_BASE_URL="http://localhost:$PORT" npm run test:e2e
  stop_server
done

echo "=== all $RUNS verify runs passed ==="
