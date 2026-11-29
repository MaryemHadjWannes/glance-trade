# Architecture

![Architecture](diagrams/architecture.svg)

![From voice to fill](diagrams/voice-to-fill.svg)

![Safety](diagrams/safety.svg)

## Overview

```mermaid
flowchart LR
  subgraph Glasses["Even G2 glasses"]
    D[576×288 display]
    I[Touchpads · R1 ring]
    M[Microphone 16 kHz PCM]
  end
  subgraph Phone["Phone · Even Realities app"]
    W["WebView: apps/glasses<br/>Controller · Renderer · Companion page"]
  end
  subgraph Cloud["Cloudflare"]
    A["Worker: apps/api<br/>holds every secret"]
  end
  HL[(Hyperliquid<br/>testnet orders · prices · outcome markets)]
  PM[(Polymarket<br/>odds, read-only)]
  W3[(Arbitrum · TON<br/>balances, read-only)]
  STT[(Whisper STT<br/>Groq / OpenAI)]
  TG[(Telegram Bot API<br/>linked chat)]
  KV[(Cloudflare KV<br/>link · inbox · alerts)]

  D <-- BLE --> W
  I -- BLE events --> W
  M -- BLE audio --> W
  W -- HTTPS + x-app-token --> A
  A --> HL
  A --> PM
  A --> W3
  A --> STT
  A <--> TG
  A <--> KV
```

The app runs **on the phone**. The glasses are the screen and the input device. The WebView talks to the glasses through the Even Hub SDK, and to our API over HTTPS. The API is the only component that holds secrets (API wallet key, speech-to-text key, bot token), as Even Hub requires: anything in the app bundle is public.

## Packages

| Path              | Role                                                                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` | API contract: `AccountState`, `OrderPlan`, request/response types.                                                                                                           |
| `apps/api`        | Cloudflare Worker. Routing, validation, intent parsing, order planning, Hyperliquid and mock providers, odds and paper bets, wallet balances, speech-to-text, Telegram desk. |
| `apps/glasses`    | Even Hub plugin (Vite). Controller (state machine), screen layouts, G2 renderer, event decoding, companion page.                                                             |

## Glasses app

```
src/
  main.ts              wiring: bridge ⇄ controller ⇄ companion, timers, lifecycle
  config.ts            build-time config (API URL, app token)
  api/client.ts        typed HTTP client, timeouts, error mapping
  core/controller.ts   screen state machine (pure, tested without the SDK)
  core/screens.ts      one function per screen → Layout
  core/format.ts       number formatting
  display/layout.ts    Layout model + G2 rule validation
  display/renderer.ts  Layout → SDK calls (diffing, serial queue, throttling)
  display/draw.ts      canvas drawing for image containers (dot-matrix digits, chart, icons, wave)
  platform/events.ts   SDK events → app inputs
  companion/           phone page (mirror, positions, quick commands, Telegram panel, activity)
```

**Data flow.** Input (bridge event, companion click) → `Controller` method → new `Screen` → `layout()` → `Layout` → `GlassesRenderer` and the companion mirror. The controller never calls the SDK directly. It receives `render`, `mic`, `api` and `store` as dependencies, which is what makes it testable.

**Rendering.** A `Layout` is a list of boxes plus the menu items for that screen. The renderer compares the structure (boxes and menu, without text or pixels) with the previous one:

- **Same structure:** `textContainerUpgrade` for the text that changed, and an image push only if its pixels changed. Images are throttled to one push every 3 s per key.
- **New structure:** `rebuildPageContainer` with the menu re-sent, because omitting `menuObject` clears it. Images are pushed after.

All SDK calls go through one serial queue, so image sends never overlap.

## Screens

Native Even G2 grammar: a dim header line, one dot-matrix number or list, one rounded card, a dim hint line. Every screen shows one thing and one way to act on it.

| Screen           | Content                                                            | Tap                     | Swipe       | Double-tap           |
| ---------------- | ------------------------------------------------------------------ | ----------------------- | ----------- | -------------------- |
| Glance (home)    | Date, clock, account value, PnL, best and worst position, wallets  | Speak                   | Markets     | Exit (system dialog) |
| Markets          | Stocks-widget rows: trend, 24 h line, price, change                | Open the market         | Next row    | Exit (system dialog) |
| Position         | One market, PnL in dot-matrix, details, chart                      | Speak                   | Next market | Back                 |
| Odds             | Yes/no markets: question, 24 h YES line, YES %, change             | Speak (bet on this one) | Next market | Back                 |
| Trading account  | Account value, margin, PnL, fees, open positions                   | Back                    | –           | Back                 |
| On-chain wallets | Trust Wallet and Gram Wallet side by side                          | Trading account         | –           | Back                 |
| Listening        | What you say, live, over the current screen                        | Send                    | –           | Cancel               |
| Confirm          | "I heard" or "Sam proposes", the plan or bet, YES / NO             | Choose                  | Switch      | Cancel               |
| Answer           | Spoken question, answer typed out from live data                   | Ask again               | –           | Back                 |
| Alert · Message  | Price alert, chat message or channel post, with the coins it names | Reply by voice          | Next item   | Dismiss              |
| Result           | Filled or set, voice-to-fill time, "Posted to <chat>"              | Back                    | –           | Back                 |

Tap then hold opens the menu on every screen. New Telegram items open by themselves once, only from a home view (never during voice or a decision), and stay in the inbox until handled.

## API

| Route                        | Description                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /api/health`            | Liveness and mode (`mock` / `testnet`). No auth.                                               |
| `GET /api/state`             | Account value, positions, watchlist.                                                           |
| `GET /api/candles?coin=ETH`  | 96 × 15-min closes (24 h).                                                                     |
| `POST /api/stt`              | Raw PCM (≤ 15 s) → `{ text }`.                                                                 |
| `POST /api/plan`             | `{ text, selectedCoin?, selectedMarket? }` → `{ intent, plan? \| bet? \| answer? \| error? }`. |
| `GET /api/odds?q=bitcoin`    | Live odds (Polymarket or Hyperliquid outcome markets) and paper bets.                          |
| `POST /api/bet`              | `{ bet }` → paper bet at the live price (refused if it moved more than 5 points).              |
| `GET /api/wallets`           | Trust Wallet and Gram Wallet balances from public addresses.                                   |
| `POST /api/order`            | `{ plan }` or `{ proposalId }` → `{ ok, message, postedTo? }`.                                 |
| `GET /api/telegram`          | `{ enabled, linked, chatTitle, botUsername, alerts }`.                                         |
| `POST /api/telegram/pair`    | One-time 6-digit code, valid 10 min.                                                           |
| `GET /api/inbox`             | Alerts, proposals and notes waiting for the glasses.                                           |
| `POST /api/inbox/ack`        | `{ id, action: dismiss \| reject }`.                                                           |
| `POST /tg/webhook`           | Telegram updates. Authenticated by `X-Telegram-Bot-Api-Secret-Token`.                          |
| `GET /api/digest`            | Desk digest: counts per source and coin, latest lines (last 6 h).                              |
| `POST /api/telegram/reply`   | Posts a voice reply to the linked chat, quoting the inbox item it answers.                     |
| `POST /api/telegram/share`   | Posts the position card (PNG drawn on the phone) to the linked chat.                           |
| `GET/POST /api/dev/telegram` | Offline Telegram simulator (mock mode or `DEV_TOOLS=1`, no bot token).                         |
| cron `* * * * *`             | Price alerts, even with the glasses app closed.                                                |

## Odds, bets and wallets

- **Odds** (`predictions/`): two read-only sources behind one interface. Polymarket (Gamma API for markets, CLOB API for the 24 h price history), and Hyperliquid outcome markets (HIP-4: `outcomeMeta` for the markets, `allMids` for the YES price, `candleSnapshot` for the 24 h line). `ODDS_SOURCE=auto` uses Polymarket and moves to Hyperliquid outcome markets when Polymarket does not answer; the glasses show which source is live.
- **Bets** are paper bets: priced on the server at the live YES price, refused if the price moved more than 5 points since the confirm screen, capped by `MAX_BET_USD`, valued live in the Odds view.
- **Wallets** (`wallets.ts`): Trust Wallet through Arbitrum JSON-RPC (`eth_getBalance`, USDC `balanceOf`), Gram Wallet through TON Center. Public addresses only, testnet or mainnet per wallet, cached 30 s.

## Telegram desk (`apps/api/src/desk.ts`)

```
Telegram chat ──/propose, /alert, forwards──▶ Worker ──inbox──▶ glasses
chat messages, watched channels ──▶ feed ──▶ glasses (filtered) + digest
glasses ──YES tap──▶ Worker ──order──▶ Hyperliquid ──fill──▶ Telegram chat
chat message ──▶ draft (rules, or the chat model after /ai on) ──▶ glasses
glasses ──draft or voice reply, SEND──▶ Worker ──▶ Telegram chat (quoting the message)
```

- **One trader per deployment.** The Worker serves one Hyperliquid account and one linked chat. Linking needs a one-time code shown on the glasses, because Google sign-in does not work in the WebView.
- **Proposals:** `/propose <phrase>` is parsed and planned on the server with live positions. The plan (with its `cloid`) is stored with the proposal; the glasses send only the proposal id, so the client cannot change what was proposed. Whoever acts first (glasses or Telegram button) takes the proposal; the other side sees "already handled".
- **Chat messages and channels:** plain messages of the linked chat, and posts of channels added with `/watch` (the bot must be an admin there), go to a feed (140 characters, 6 hours) for the digest. Coin mentions are matched as whole words against open positions, alert coins and BTC/ETH/SOL. Chat messages reach the glasses unless `/filter coins` is set; channel posts only when they name a coin.
- **Reply drafts:** each new chat message is stored with a draft (`ai/drafts.ts`). The facts are the positions on the coins the message names. With `/ai on` and a model configured (`LLM_*`, or `STT_API_KEY` on Groq), the chat model (`openai/gpt-oss-20b` by default, low reasoning, 4 s timeout) writes one line of at most 100 characters; otherwise rules write it. On the glasses, tap shows the draft on SEND / NO, a second tap posts it.
- **Voice replies:** the glasses send the transcript and the inbox item id; the Worker posts `🕶 <text>` to the linked chat, quoting the original message (`reply_parameters`). Channel posts cannot be answered.
- **Public news channels:** for a watched public channel the cron reads `https://t.me/s/<name>` at most every 5 minutes (`telegram/news.ts`), keeps the last post id, and feeds new posts through the same path as chat messages.
- **Share:** the phone draws the position picture on a canvas (`display/share-card.ts`: dot-matrix PnL, 24 h chart with levels, stats, date) and posts it to `POST /api/telegram/share`; the Worker checks it is a PNG under 1.5 MB and calls `sendPhoto`.
- **Stops and targets:** a plan with `protect` calls `setProtection` instead of trading. Testnet: Hyperliquid trigger orders (`Stop Market` / `Take Profit Market`, reduce-only), replacing existing ones; read back from `frontendOpenOrders`. Paper and demo: kept on the simulated book and checked by the cron (`checkTriggers`), which closes at the mark and posts the fill.
- **Digest:** counts per source and per coin plus the latest lines, computed from the feed by fixed rules (`GET /api/digest`, `/digest`).
- **Alerts:** checked by the cron and, throttled to every 15 s, on inbox polls (so local dev works without cron). An alert fires once.
- **Storage:** Cloudflare KV (`HL_GLANCE`), small JSON documents with TTLs; an in-memory store when no binding is set. KV is eventually consistent and has no transactions; for many users a Durable Object per account is the next step.
- **AI on Telegram data only by opt-in:** commands are parsed by fixed rules (`telegram/commands.ts`). Reply drafts (`ai/drafts.ts`) send a message to the chat model only after the chat sends `/ai on`; otherwise, or if the model fails or takes over 4 s, the draft is built by rules from the positions.

**Order safety:**

- The server re-reads the market price and never trusts the client's.
- New orders above `MAX_ORDER_USD` (default $1,000) are rejected. Reduce-only orders (closes) and stops/targets are not capped: getting out is never blocked.
- Every plan carries a client order id (`cloid`, sent to Hyperliquid as `c`). The Worker records it for 10 minutes and never sends the same id twice.
- Orders are IOC limits with at most 5 % slippage, priced with Hyperliquid's tick rules: 5 significant figures, `6 − szDecimals` decimals.
- The transport is hard-wired to testnet.

**Voice parsing** is rule-based (`domain/intent.ts`). Commands are short and the parsing is predictable; only the transcription uses an outside service.

## Even Hub rules applied

- Root-page double-tap calls `shutDownPageContainer(1)` (system exit dialog). Other screens go back.
- No secrets in the bundle. Network access goes through one whitelisted origin, and the Worker answers CORS preflight.
- A readable message is shown on first run and when offline (never a black screen).
- The gesture-hint setting and the last market persist in `localStorage`; all Telegram state is server-side, so an Android WebView suspension loses nothing.
- The microphone uses the glasses source, starts only after the page exists, and stops when listening ends or the WebView is hidden.
- Exactly one capture container per page. Every layout is validated against G2 limits before it is sent, and the tests check every screen.
