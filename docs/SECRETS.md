# Secrets and accounts

Every key this project needs, where to get it, where it goes, and what to do if it leaks.

**The rule:** secrets live only in two places: `apps/api/.dev.vars` on your laptop (git-ignored), and Cloudflare Worker secrets in production. They never go in git, in `wrangler.toml`, in `app.json`, in `apps/glasses/.env*` or in the `.ehpk`. The glasses bundle is public: anyone can unzip it.

Run `npm run secrets:scan` before every push. It fails if something that looks like a key is tracked by git or sits in the built app.

## Overview

| Name                | What it is                                              | Secret?                                         | Local file                                                  | Production                                  |
| ------------------- | ------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------- |
| `APP_TOKEN`         | Shared token between the glasses app and the API        | Low (it ships in the app bundle)                | `.dev.vars` + `apps/glasses/.env.local` as `VITE_APP_TOKEN` | `wrangler secret put APP_TOKEN` + build env |
| `HL_ACCOUNT`        | Your main Hyperliquid testnet wallet **address**        | No (public address)                             | `.dev.vars`                                                 | `[vars]` in `wrangler.toml` or `--var`      |
| `HL_AGENT_KEY`      | Private key of the Hyperliquid **API wallet**           | **Yes**                                         | `.dev.vars`                                                 | `wrangler secret put HL_AGENT_KEY`          |
| `STT_API_KEY`       | Groq (or OpenAI) key for Whisper speech-to-text         | **Yes**                                         | `.dev.vars`                                                 | `wrangler secret put STT_API_KEY`           |
| `TG_BOT_TOKEN`      | Telegram bot token from @BotFather                      | **Yes**                                         | `.dev.vars`                                                 | `wrangler secret put TG_BOT_TOKEN`          |
| `TG_WEBHOOK_SECRET` | Random string Telegram sends back on every webhook call | **Yes**                                         | `.dev.vars`                                                 | `wrangler secret put TG_WEBHOOK_SECRET`     |
| `WALLET_EVM`        | Trust Wallet **public** address (0x…), read-only        | No (kept out of the public repo)                | `.dev.vars`                                                 | `wrangler secret put WALLET_EVM`            |
| `WALLET_TON`        | Gram Wallet **public** address (UQ…), read-only         | No (kept out of the public repo)                | `.dev.vars`                                                 | `wrangler secret put WALLET_TON`            |
| `TON_API_KEY`       | Optional TON Center key (higher rate limit)             | Yes                                             | `.dev.vars`                                                 | `wrangler secret put TON_API_KEY`           |
| KV namespace id     | Storage for the Telegram link, inbox and alerts         | No                                              | not needed                                                  | `wrangler.toml` `[[kv_namespaces]]`         |
| Cloudflare login    | Lets `wrangler` deploy                                  | Yes (stored by wrangler in your home folder)    | `npx wrangler login`                                        | same                                        |
| Even Hub login      | Lets `evenhub` pack and upload                          | Yes (stored by the CLI in `~/.config/evenhub/`) | `evenhub login`                                             | same                                        |

Without any of these, `MOCK=1` runs the whole app offline, including a simulated Telegram chat.

**Free option with real market data:** `MOCK=0` and `PAPER=1`. Prices, 24 h change and charts come live from Hyperliquid's public API (mainnet); orders fill instantly at the live price in a simulated $10,000 account. No wallet, no deposit, no key. Section 2 is only needed for real testnet orders.

## 1. App token (`APP_TOKEN`)

Generate one:

```bash
openssl rand -hex 24
```

Put the same value in both files:

```bash
# apps/api/.dev.vars
APP_TOKEN=<value>
# apps/glasses/.env.local
VITE_APP_TOKEN=<value>
```

This token is bundled into the glasses app, so treat it as an app identifier, not a password. What protects your money is that the account is testnet, the API wallet cannot withdraw, and the Worker caps every order (`MAX_ORDER_USD`).

## 2. Hyperliquid testnet (`HL_ACCOUNT`, `HL_AGENT_KEY`)

You need two different wallets: your **main wallet** (holds the testnet funds, its address is `HL_ACCOUNT`) and an **API wallet** (signs orders, its private key is `HL_AGENT_KEY`). An approved API wallet can place and cancel orders but cannot withdraw funds ([Chainstack reference](https://docs.chainstack.com/reference/hyperliquid-exchange-approve-agent)).

1. **Create a fresh wallet in Trust Wallet**, used only for this project. Never use a wallet that holds real savings. On Linux, install the Trust Wallet browser extension (Chrome or Brave) and connect it on the Hyperliquid site; the mobile app also works through WalletConnect.
2. **Make one mainnet deposit.** The official faucet only pays out to an address that has deposited on mainnet ([Hyperliquid docs](https://hyperliquid.gitbook.io/hyperliquid-docs/onboarding/testnet-faucet.md)). Deposit at least 5 USDC from Arbitrum on [app.hyperliquid.xyz](https://app.hyperliquid.xyz) with that wallet; smaller deposits are not credited and cannot be recovered ([Magic docs](https://docs.magic.link/recipes/embedded-wallets/hyperliquid-trading)). You can withdraw it later.
3. **Claim test USDC** at [app.hyperliquid-testnet.xyz/drip](https://app.hyperliquid-testnet.xyz/drip) with the same wallet (1,000 mock USDC).
4. **Create the API wallet** on [app.hyperliquid-testnet.xyz/API](https://app.hyperliquid-testnet.xyz/API): give it a name (`hl-glance`), click Generate, then Authorize and sign with your main wallet. Copy the private key now; it is shown only once.
5. Fill `.dev.vars`:

   ```bash
   MOCK=0
   HL_ACCOUNT=0x<main wallet address>      # not the API wallet address
   HL_AGENT_KEY=0x<API wallet private key>
   MAX_ORDER_USD=1000
   ```

6. Check: `npm run dev`, then `curl -H "x-app-token: <token>" localhost:8787/api/state` shows your testnet account value.

Common mistake: putting the API wallet address in `HL_ACCOUNT`. Positions are read from the main account; the API wallet holds nothing.

## 3. Speech-to-text (`STT_API_KEY`)

1. Sign in at [console.groq.com](https://console.groq.com) and open **API Keys**, then **Create API Key**.
2. Copy the key (starts with `gsk_`) into `.dev.vars` as `STT_API_KEY`.
3. Keep `STT_BASE_URL=https://api.groq.com/openai/v1` and `STT_MODEL=whisper-large-v3-turbo`. Any OpenAI-compatible endpoint works (for OpenAI: `https://api.openai.com/v1` and `whisper-1`).

Remove `STT_FAKE_TEXT` when you want real transcription.

The same Groq key writes the AI reply drafts (`openai/gpt-oss-20b`), once a linked chat sends `/ai on`. For another provider, set `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL` (any OpenAI-compatible `/chat/completions`).

## 4. Telegram (`TG_BOT_TOKEN`, `TG_WEBHOOK_SECRET`)

1. In Telegram, open **@BotFather**, send `/newbot`, choose a name (`Glance Trade`) and a username ending in `bot` (`GlanceTradeDeskBot`). BotFather replies with the token: `1234567890:AA...`.
2. Keep privacy mode **on** (the default). In groups the bot then only receives commands and replies to it, which is all the app needs.
3. Generate the webhook secret (Telegram allows 1 to 256 characters of `A-Z a-z 0-9 _ -`; the app requires at least 16):

   ```bash
   openssl rand -hex 24
   ```

4. Fill `.dev.vars`:

   ```bash
   TG_BOT_TOKEN=1234567890:AA...
   TG_WEBHOOK_SECRET=<value>
   ```

5. **Local test** (Telegram cannot reach `localhost`, so the script polls and forwards):

   ```bash
   npm run dev                 # terminal 1
   npm run tg -- poll          # terminal 2, forwards bot messages to localhost:8787
   ```

6. **Link the chat:** in the glasses app open the menu, choose **Link Telegram**, then send `/start <code>` to your bot (or to a group where you added the bot). The code is valid 10 minutes.
7. **Production:** after deploying (section 6), point Telegram at the Worker. This also registers the command list:

   ```bash
   npm run tg -- webhook https://hl-glance-api.<your-subdomain>.workers.dev
   npm run tg -- info
   ```

   To go back to local polling later: `npm run tg -- delete`.

## 5. Cloudflare storage (KV)

The Telegram link, inbox and alerts must survive between requests. Locally an in-memory store is enough. In production create a KV namespace once:

```bash
cd apps/api
npx wrangler login
npx wrangler kv namespace create HL_GLANCE
```

Paste the printed `id` into `apps/api/wrangler.toml` and uncomment the `[[kv_namespaces]]` block. The id is not a secret.

## 6. Deploy the Worker with its secrets

```bash
cd apps/api
npx wrangler secret put APP_TOKEN
npx wrangler secret put HL_AGENT_KEY
npx wrangler secret put STT_API_KEY
npx wrangler secret put TG_BOT_TOKEN
npx wrangler secret put TG_WEBHOOK_SECRET
npx wrangler deploy --var HL_ACCOUNT:0x<main wallet address>
```

Each `secret put` asks for the value on the prompt, so it never lands in your shell history. Then:

1. Put the Worker URL in `apps/glasses/.env.local` as `VITE_API_URL`.
2. Replace the placeholder origin in `apps/glasses/app.json` (`permissions` → `network` → `whitelist`) with the same URL.
3. `npm run build && npm run pack`.

## 7. Wallets, read-only (`WALLET_EVM`, `WALLET_TON`)

The app reads balances from **public addresses**. It never needs, and must never be given, a private key or a recovery phrase.

1. **Trust Wallet:** open the app → Ethereum → **Receive** → copy the `0x…` address. Set `WALLET_EVM=0x…` and `WALLET_EVM_NETWORK=testnet` (ETH and USDC on Arbitrum Sepolia; `mainnet` reads Arbitrum One). Test ETH: [alchemy.com/faucets/arbitrum-sepolia](https://www.alchemy.com/faucets/arbitrum-sepolia) (asks for a small mainnet balance).
2. **Gram Wallet** (Telegram's wallet, being rolled out account by account): open it in Telegram, or the standalone Gram Wallet app → TON → **Receive** → copy the `UQ…` address. Set `WALLET_TON=UQ…` and `WALLET_TON_NETWORK=mainnet`.
3. Optional: `TON_API_KEY` from @tonapibot (without it TON Center allows one request a second; the API caches balances for 30 s).
4. For a presentation: `WALLET_DEMO=1` shows sample balances, labelled "demo" on every screen.

## 8. Even Hub developer account

1. Install the Even Realities app on your phone and create the account there (the web hub has no sign-up).
2. Sign in at [hub.evenrealities.com/login](https://hub.evenrealities.com/login) with the same account.
3. In a terminal: `evenhub login`. Credentials are saved in `~/.config/evenhub/credentials.yaml`, outside the repo.

## If a key leaks

| Key                 | Revoke                                                   | Then                                                                                   |
| ------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `HL_AGENT_KEY`      | Remove the API wallet on app.hyperliquid-testnet.xyz/API | Create a new one, `wrangler secret put HL_AGENT_KEY`                                   |
| `STT_API_KEY`       | Delete it in the Groq console                            | New key, `wrangler secret put STT_API_KEY`                                             |
| `TG_BOT_TOKEN`      | @BotFather → `/revoke` → choose the bot                  | New token, `wrangler secret put TG_BOT_TOKEN`, run `npm run tg -- webhook <url>` again |
| `TG_WEBHOOK_SECRET` | Generate a new one                                       | `wrangler secret put`, then `npm run tg -- webhook <url>`                              |
| `APP_TOKEN`         | Generate a new one                                       | Update the Worker secret and `.env.local`, rebuild and repack the app                  |

A key pushed to GitHub is compromised even if you delete the commit: revoke it first, then clean the history.

## Before the repo goes public

- [ ] `npm run secrets:scan` passes
- [ ] `git ls-files | grep -E "\.dev\.vars$|\.env\.local$"` prints nothing
- [ ] `app.json` whitelist holds only the Worker origin
- [ ] The `.ehpk` was built after the scan (`npm run build && npm run secrets:scan && npm run pack`)
