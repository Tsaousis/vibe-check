#!/usr/bin/env bash
# Exposes the local app (default http://localhost:3000) through a cloudflared quick tunnel
# and prints the per-Brand MCP URLs for Claude Desktop (custom connector) and Claude Code.
# Usage: npm run tunnel [-- <port>]   (BRANDS="arbio telli" to choose which URLs to print)
set -euo pipefail

PORT="${1:-${PORT:-3000}}"
BRANDS="${BRANDS:-arbio}"
LOG="$(mktemp -t vibe-tunnel.XXXXXX.log)"

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared not found. Install: brew install cloudflared (macOS) or see" >&2
  echo "https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/" >&2
  exit 1
fi
if ! curl -s -o /dev/null "http://localhost:${PORT}"; then
  echo "Nothing is listening on http://localhost:${PORT}. Start the app first: npm run dev" >&2
  exit 1
fi

cloudflared tunnel --no-autoupdate --url "http://localhost:${PORT}" >"$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; rm -f "$LOG"' EXIT INT TERM

URL=""
for _ in $(seq 1 60); do
  URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | head -1 || true)"
  [ -n "$URL" ] && break
  if ! kill -0 $PID 2>/dev/null; then cat "$LOG" >&2; exit 1; fi
  sleep 1
done
[ -z "$URL" ] && { echo "Tunnel URL not found; cloudflared log:" >&2; cat "$LOG" >&2; exit 1; }

# Wait until the tunnel's DNS name resolves and the MCP endpoint answers (can take ~1-2 min).
# 404 also proves the tunnel is up (the Brand just isn't seeded yet).
FIRST="$(echo "$BRANDS" | awk '{print $1}')"
code=000
for _ in $(seq 1 60); do
  code="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/api/mcp/$FIRST" \
    -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' || true)"
  [ "$code" = "200" ] || [ "$code" = "404" ] && break
  sleep 2
done

echo
if [ "$code" = "200" ]; then
  echo "Tunnel: $URL  (MCP endpoint reachable)"
elif [ "$code" = "404" ]; then
  echo "Tunnel: $URL  (reachable, but Brand $FIRST isn't seeded: npm run seed)"
else
  echo "Tunnel: $URL  (MCP check got HTTP $code; DNS may still be propagating, retry with npm run mcp:smoke)"
fi
echo "Set APP_BASE_URL=$URL in .env.local if the UI should show these URLs."
for b in $BRANDS; do
  echo
  echo "[$b]"
  echo "  Claude Desktop > Settings > Connectors > Add custom connector, URL:"
  echo "    $URL/api/mcp/$b?client=claude-desktop"
  echo "  Claude Code:"
  echo "    claude mcp add --transport http $b \"$URL/api/mcp/$b?client=claude-code\""
  echo "  Smoke test with a real MCP client:"
  echo "    npm run mcp:smoke -- \"$URL/api/mcp/$b\""
done
echo
echo "Quick tunnels get a new URL every run; re-add the connector after restarting. Ctrl-C to stop."
wait $PID
