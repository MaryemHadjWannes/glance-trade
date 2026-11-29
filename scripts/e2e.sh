#!/usr/bin/env bash
# Drives a running simulator through every screen and saves glasses screenshots.
# Covers voice orders and the Telegram loop (pairing, proposal, alert, forwarded post,
# chat message with a voice reply, desk digest)
# through the API's offline Telegram simulator.
#
# Prerequisites (demo mode, MOCK=1):
#   npm run dev
#   evenhub-simulator http://localhost:5173 --automation-port 9898
set -euo pipefail

SIM=${SIM:-127.0.0.1:9898}
API=${API:-http://localhost:8787}
TOKEN=${TOKEN:-dev-token}
OUT=${OUT:-e2e-shots}
mkdir -p "$OUT"

input() {
  curl -sf -X POST "$SIM/api/input" -H 'Content-Type: application/json' -d "{\"action\":\"$1\"}" >/dev/null
  sleep "${2:-1.5}"
}
shot() {
  curl -sf "$SIM/api/screenshot/glasses" -o "$OUT/$1.png"
  echo "saved $OUT/$1.png"
}
telegram() { # simulated message in the linked chat
  curl -sf -X POST "$API/api/dev/telegram" -H "x-app-token: $TOKEN" -H 'Content-Type: application/json' -d "$1" >/dev/null
}

curl -sf "$SIM/api/ping" >/dev/null || { echo "Simulator automation port not reachable on $SIM" >&2; exit 1; }
curl -sf -X POST "$API/api/telegram/unlink" -H "x-app-token: $TOKEN" >/dev/null

shot 01-home
input down 3;           shot 02-next-market
input up 3
input context_menu 2;   shot 03-menu
input click 3;          shot 04-chart                          # Show chart
input context_menu 2;   input click 3                          # Hide chart
input context_menu 2;   input down 1; input click 3; shot 05-pair   # Link Telegram
telegram '{"text":"/status"}'; sleep 4; shot 06-linked          # the simulator links its chat
sleep 3
input context_menu 2;   input down 1; input down 1; input click 3; shot 07-account
input context_menu 2;   input click 3                          # Markets
input click 2;          shot 08-listening
input click 3;          shot 09-confirm
input click 3;          shot 10-result-posted
sleep 3
telegram '{"text":"/propose close half SOL","from":"Sam"}'; sleep 4; shot 11-proposal
input click 3;          shot 12-proposal-approved
sleep 3
telegram '{"text":"/alert ETH > 3000"}'
for _ in 1 2 3 4 5 6 7; do sleep 3; done;                      shot 13-alert
input double_click 2
telegram '{"text":"ETH ETFs see record inflows this week","forwarded":true}'; sleep 4; shot 14-note
curl -sf -m 20 "$SIM/api/screenshot/webview" -o "$OUT/companion.png" && echo "saved $OUT/companion.png"
input double_click 2;   shot 15-home-after
sleep 3
telegram '{"text":"SOL looks heavy, should we trim?","from":"Sam"}'; sleep 4; shot 16-message
input click 2;          shot 17-reply-listening
input click 3;          shot 18-reply-confirm
input click 3;          shot 19-reply-sent
sleep 3
input context_menu 2;   input down 1; input down 1; input click 3; shot 20-digest
input click 2

echo "Console errors:"
curl -sf "$SIM/api/console?since_id=0" | grep -o '"level":"error","message":"[^"]*' || echo "none"
