# Deploy

Two things ship: **the API** (a Cloudflare Worker) and **the glasses app** (an `.ehpk` package for Even Hub). Secrets go to Cloudflare only; the app package contains none.

![What goes where](diagrams/deploy.svg)

Time: about 20 minutes the first time. Everything below runs from the repository root unless a step says `cd apps/api`.

## 0. Before you start

| You need                                         | Where                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| A Cloudflare account (free plan is enough)       | [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) |
| A Groq API key for speech-to-text                | [console.groq.com](https://console.groq.com) → API Keys            |
| A Telegram bot (optional, for the desk features) | @BotFather → `/newbot`                                             |
| An Even Hub developer login (to pack and upload) | Even Realities app account, then `evenhub login`                   |
| The checks pass                                  | `npm run check && npm run secrets:scan`                            |

Pick the mode for the deployed API:

| Mode                                 | Set in `apps/api/wrangler.toml` `[vars]` | Needs                                                  |
| ------------------------------------ | ---------------------------------------- | ------------------------------------------------------ |
| **Paper (recommended for the demo)** | `PAPER = "1"`                            | nothing else: live Hyperliquid prices, simulated fills |
| Hyperliquid testnet                  | `HL_ACCOUNT = "0x…"`                     | `HL_AGENT_KEY` secret (API wallet)                     |

## 1. Log in and create the KV store

```bash
cd apps/api
npx wrangler login
npx wrangler kv namespace create HL_GLANCE
```

Paste the printed `id` into `wrangler.toml` and uncomment the `[[kv_namespaces]]` block. The id is not a secret. KV keeps the Telegram link, the inbox and the paper account between requests.

## 2. Set the secrets

Each command asks for the value at the prompt, so it never lands in your shell history or in git.

```bash
npx wrangler secret put APP_TOKEN          # openssl rand -hex 24 (same value as VITE_APP_TOKEN below)
npx wrangler secret put STT_API_KEY        # gsk_… from console.groq.com (also used for AI reply drafts)
npx wrangler secret put LLM_API_KEY        # optional: another provider for AI drafts (with LLM_BASE_URL, LLM_MODEL)
npx wrangler secret put TG_BOT_TOKEN       # optional: from @BotFather
npx wrangler secret put TG_WEBHOOK_SECRET  # optional: openssl rand -hex 24
npx wrangler secret put WALLET_EVM         # optional: Trust Wallet public address (0x…)
npx wrangler secret put WALLET_TON         # optional: Gram Wallet public address (UQ…)
npx wrangler secret put HL_AGENT_KEY       # testnet mode only
```

The wallet addresses are public, but as secrets they stay out of the public repo. In `wrangler.toml`, uncomment `PAPER`, `WALLET_EVM_NETWORK`, `WALLET_TON_NETWORK` and, for a video, `WALLET_DEMO`.

## 3. Deploy the Worker

```bash
npx wrangler deploy
curl https://hl-glance-api.<your-subdomain>.workers.dev/api/health
# {"ok":true,"network":"paper"}
```

Note the URL: the glasses app and Telegram both point at it.

## 4. Point Telegram at the Worker (optional)

```bash
cd ../..
npm run tg -- webhook https://hl-glance-api.<your-subdomain>.workers.dev
npm run tg -- info          # shows the webhook URL and the last error, if any
```

This also registers the bot's command list. To go back to local polling later: `npm run tg -- delete`.

## 5. Build and pack the glasses app

```bash
# apps/glasses/.env.local
VITE_API_URL=https://hl-glance-api.<your-subdomain>.workers.dev
VITE_APP_TOKEN=<the APP_TOKEN value>
```

Put the same origin in `apps/glasses/app.json` → `permissions` → `network` → `whitelist` (replace the placeholder). Then:

```bash
npm run build && npm run secrets:scan && npm run pack
# → apps/glasses/glance-trade.ehpk
```

Upload the `.ehpk` on [hub.evenrealities.com](https://hub.evenrealities.com) or sideload it from the Even Realities app, and attach it to the DoraHacks submission (optional field).

## 6. Check the deployed app

- [ ] `/api/health` answers with the expected mode
- [ ] Glance shows the account card and the wallets line
- [ ] Odds view lists live markets, `POLYMARKET · LIVE` or `HYPERLIQUID OUTCOMES · LIVE` (if it says "unreachable", see below)
- [ ] "close half" on a demo position fills, and the fill appears in the Telegram chat
- [ ] `npm run tg -- info` shows no `last_error_message`

## 7. Demo site (optional)

One static site, no server and no key: the API runs inside the page with demo data and scripted voice, so every visitor has their own account.

| Path                               | What it is                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| `/`                                | The jury page: G2 lens and a Telegram-style desk chat side by side, guided tour, docs |
| `/phone/`                          | The phone page as it runs in the Even Realities app, with a touchpad under the mirror |
| `/download/glance-trade-demo.ehpk` | The demo package for real glasses                                                     |

```bash
npx wrangler login     # once
npm run deploy:demo    # pack:demo, copy screenshots and the package, build, publish
# → https://hyperliquid-glance-demo.<your-subdomain>.workers.dev
```

`npm run site` builds it without publishing (`apps/glasses/dist-site`); `npm run dev:site -w @hl-glance/glasses` serves it with hot reload. Run `npm run deploy:demo` again after any change.

The same demo runs on real G2 glasses with no server:

```bash
npm run pack:demo
# → apps/glasses/glance-trade-demo.ehpk
```

Upload it on [hub.evenrealities.com](https://hub.evenrealities.com) (My projects → Upload package). It lands in **Private builds**; on the phone, Even Realities app → Even Hub tab (developer mode) → Me → Apps → Private builds → Install. The site serves the same file at `/download/glance-trade-demo.ehpk`; attach it to the GitHub release too.

## Updating

`npx wrangler deploy` in `apps/api` for the API; `npm run pack` and a new upload for the app. Secrets stay in place between deploys.

## Troubleshooting

| Symptom                                             | Cause                                | Fix                                                                                 |
| --------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| `HL_ACCOUNT must be a 0x… address` on every request | Testnet mode without an account      | Set `PAPER = "1"` or `HL_ACCOUNT` in `wrangler.toml`                                |
| Glasses say "Can't reach the server"                | Wrong `VITE_API_URL` or whitelist    | Same origin in `.env.local` and `app.json`, then rebuild and repack                 |
| `401 Unauthorized`                                  | App token mismatch                   | `APP_TOKEN` secret = `VITE_APP_TOKEN`                                               |
| Odds: "Polymarket unreachable"                      | Polymarket did not answer the Worker | Set `ODDS_SOURCE = "hyperliquid"` in `[vars]`. `npx wrangler tail` shows the reason |
| Telegram silent                                     | Webhook not set or wrong secret      | `npm run tg -- webhook <url>` again, then `npm run tg -- info`                      |
