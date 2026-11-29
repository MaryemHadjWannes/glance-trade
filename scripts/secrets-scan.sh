#!/usr/bin/env bash
# Fails if something that looks like a secret is tracked by git or sits in the built bundle.
# Run before every push to the public repo: npm run secrets:scan
set -uo pipefail
cd "$(dirname "$0")/.."

patterns=(
  '0x[0-9a-fA-F]{64}'            # Ethereum private key (Hyperliquid API wallet)
  'gsk_[A-Za-z0-9]{20,}'         # Groq API key
  'sk-[A-Za-z0-9_-]{20,}'        # OpenAI-style API key
  '[0-9]{8,10}:[A-Za-z0-9_-]{35}' # Telegram bot token
)
found=0
for p in "${patterns[@]}"; do
  if git grep -nIE "$p" -- . ':!package-lock.json' ':!scripts/secrets-scan.sh'; then found=1; fi
  if [ -d apps/glasses/dist ] && grep -rnIE "$p" apps/glasses/dist; then found=1; fi
done
for f in apps/api/.dev.vars apps/glasses/.env.local .env; do
  if git ls-files --error-unmatch "$f" >/dev/null 2>&1; then echo "Tracked secret file: $f"; found=1; fi
done
if [ "$found" -eq 1 ]; then echo "Possible secret found. Remove it and rotate the key."; exit 1; fi
echo "No secrets found."
