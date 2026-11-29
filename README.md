<p align="center">
  <img src="docs/logo.svg" alt="Glance Trade" width="96">
</p>

<h1 align="center">Glance Trade</h1>

<p align="center">
  <a href="https://github.com/MaryemHadjWannes/glance-trade/actions/workflows/ci.yml"><img src="https://github.com/MaryemHadjWannes/glance-trade/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/license-MIT-black" alt="License: MIT">
  <img src="https://img.shields.io/badge/mode-testnet%20%C2%B7%20paper%20%C2%B7%20read--only-success" alt="Mode: testnet · paper · read-only">
</p>

**Your crypto session on Even Realities G2 glasses: one thing that matters on screen, and you act on it in seconds.**

See your position, your wallets or the live odds at a glance. Say _"close half"_ or _"bet 10 dollars on yes"_, read what will happen, and tap YES on the glasses or the R1 ring. The fill comes back on the glasses and in your Telegram desk chat. When your desk asks a question in Telegram, **AI drafts your answer** from your position: tap, tap, sent.

<p align="center">
  <a href="https://www.youtube.com/watch?v=KOj9yySLYOY"><img src="https://img.youtube.com/vi/KOj9yySLYOY/hqdefault.jpg" alt="Glance Trade demo video on YouTube" width="560"></a>
  <br>
  <b><a href="https://www.youtube.com/watch?v=KOj9yySLYOY">▶ Watch the demo video on YouTube</a></b>
</p>

**▶ Try it in your browser: [hyperliquid-glance-demo.maryem-hadjwannes.workers.dev](https://hyperliquid-glance-demo.maryem-hadjwannes.workers.dev)**: the real app code drives a G2 lens and a Telegram desk chat side by side, with a 9-step guided tour that enables only the right button, the bot's command menu and demo data. Nothing to install. **Real glasses:** [download the demo package](https://hyperliquid-glance-demo.maryem-hadjwannes.workers.dev/download/glance-trade-demo.ehpk) ([how to install](#4-on-real-g2-glasses)).

![Glasses screens](docs/glasses-screens.png)

_Even Realities Heads Up · Track 02 Crypto & DeFi: Hyperliquid, Polymarket, Trust Wallet, Gram Wallet · Best Telegram integration_

---

## Contents

[Demo video](https://www.youtube.com/watch?v=KOj9yySLYOY) · [Read and write](#read-and-write) · [Install and run](#install-and-run) · [Track 02 apps](#track-02-apps) · [What you can say](#what-you-can-say) · [Telegram desk](#telegram-desk) · [Voice and AI](#voice-and-ai) · [Who it's for](#who-its-for) · [Architecture](#architecture) · [Configuration](#configuration) · [Deploy](#deploy) · [Project structure](#project-structure) · [Development](#development) · [Troubleshooting](#troubleshooting) · [Security and privacy](#security-and-privacy)

## Read and write

<table>
  <tr>
    <th>1 · Read</th>
    <th>2 · Say it</th>
    <th>3 · Tap YES</th>
  </tr>
  <tr>
    <td><img src="docs/screens/read-glance.png" alt="Glance: account, PnL, positions, wallets" width="280"></td>
    <td><img src="docs/screens/write-close-confirm.png" alt="What was heard and the order" width="280"></td>
    <td><img src="docs/screens/write-close-done.png" alt="Filled and posted to Telegram" width="280"></td>
  </tr>
  <tr>
    <td>One screen, one thing: account value, PnL, your best and worst position, your wallets.</td>
    <td>Tap and speak. The selected market is the default, so <i>"close half"</i> is enough.</td>
    <td>Size, price and result are on screen before the tap. Nothing happens without YES.</td>
  </tr>
</table>

### Read: one thing per screen

<table>
  <tr>
    <td width="50%"><img src="docs/screens/read-glance.png" alt="Glance, the home screen" width="400"></td>
    <td width="50%"><img src="docs/screens/read-markets.png" alt="Markets" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Glance, the home screen</b><br>Account value, PnL, best and worst position and the wallets total on one card. <code>DEMO</code>, <code>PAPER</code> or <code>TESTNET</code> in the corner: you always know whether money is real.</td>
    <td valign="top"><b>Markets</b><br>The G2 stocks-widget layout. ↗ → ↘ read faster than numbers, the 24 h line shows the shape of the day, your side and PnL sit under each coin. A tap opens the market.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/read-position.png" alt="Position" width="400"></td>
    <td width="50%"><img src="docs/screens/read-details.png" alt="Details" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Position</b><br>One market per screen and one number: the PnL, in large dot-matrix type. ◆◇◇◇ shows which of your markets you are on; swipe for the next.</td>
    <td valign="top"><b>Details</b><br>Entry, mark, margin and the liquidation price before you act, with funding, open interest and the 24 h change underneath.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/read-chart.png" alt="Chart with your stop" width="400"></td>
    <td width="50%"><img src="docs/screens/read-odds.png" alt="Live odds" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Chart with your stop</b><br>The stop set by voice appears as an <code>SL</code> line on the 24 h chart and on the card, next to the liquidation price.</td>
    <td valign="top"><b>Live odds</b><br>Question, 24 h YES line, YES % and the change in points. The selected row ▶ is the market a bet goes to; the header names the source.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/read-account.png" alt="Trading account" width="400"></td>
    <td width="50%"><img src="docs/screens/read-wallets.png" alt="On-chain wallets" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Trading account</b><br>Account value in dot-matrix, then available margin, margin used, realized PnL and fees.</td>
    <td valign="top"><b>On-chain wallets</b><br>Trust Wallet and Gram Wallet side by side, with the network and a short address to check it is the right wallet. "Read-only" is written on the screen.</td>
  </tr>
</table>

### Write: say it, check it, tap

<table>
  <tr>
    <td width="50%"><img src="docs/screens/write-listening.png" alt="1 · Tap and speak" width="400"></td>
    <td width="50%"><img src="docs/screens/write-close-confirm.png" alt="2 · Check what will happen" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>1 · Tap and speak</b><br>The microphone opens only after a tap, with a live level and an example phrase. A double-tap cancels.</td>
    <td valign="top"><b>2 · Check what will happen</b><br><i>I heard</i> repeats your words, so a mishearing is caught before money moves. Size, value and PnL are on the card; the countdown cancels on its own.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/write-close-done.png" alt="3 · Filled" width="400"></td>
    <td width="50%"><img src="docs/screens/write-answer.png" alt="Ask a question" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>3 · Filled</b><br>The fill price, the time from your voice to the fill, and where the fill was posted.</td>
    <td valign="top"><b>Ask a question</b><br>Answers come from live data and type out one sentence per line: here, both wallets and the total.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/write-stop-confirm.png" alt="Protect a position" width="400"></td>
    <td width="50%"><img src="docs/screens/write-stop-set.png" alt="Set by voice" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Protect a position</b><br>Stops and targets are labelled <code>PROTECT</code> and show the result if hit: +$0.00 at breakeven.</td>
    <td valign="top"><b>Set by voice</b><br>Confirmed in one tap, with the time from voice to set and the chat it was posted to.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/write-bet-confirm.png" alt="Bet on the selected market" width="400"></td>
    <td width="50%"><img src="docs/screens/write-bet-placed.png" alt="The bet in the list" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Bet on the selected market</b><br>Price per share and payout before the tap, and <i>paper bet</i> on the screen.</td>
    <td valign="top"><b>The bet in the list</b><br>The row now shows ● YES with its live PnL, next to the odds it was placed on.</td>
  </tr>
</table>

## Install and run

**Requirements:** Node.js 20+ and Git. `npm run demo` uses the Even Hub simulator from `npm install`; for `npm run simulate`, install it once with `npm i -g @evenrealities/evenhub-simulator`. On Ubuntu it also needs `libwebkit2gtk-4.1-0`.

### 1. In a browser, nothing to install

Open [hyperliquid-glance-demo.maryem-hadjwannes.workers.dev](https://hyperliquid-glance-demo.maryem-hadjwannes.workers.dev) and follow the guided tour. The phone layout is at [`/phone/`](https://hyperliquid-glance-demo.maryem-hadjwannes.workers.dev/phone/).

### 2. In the Even Hub simulator, no keys

```bash
git clone https://github.com/MaryemHadjWannes/glance-trade.git
cd hyperliquid-glance
npm install
npm run demo
```

API, app and simulator start together, with demo data, scripted voice and a simulated Telegram chat. Your own `.dev.vars` is not changed.

**With your real Telegram bot:** put `TG_BOT_TOKEN` in `apps/api/.dev.vars`, then `npm run demo:tg`. Same demo data, but the glasses pair with your bot (Menu → Link Telegram, `/start <code>`), and `/ai on` writes real AI drafts with your Groq key.

![The Even Hub simulator running Glance Trade: the phone page and the G2 display](docs/simulator.png)

In the simulator use **Click**, **Up/Down**, **Menu** and **Double Click**; on the phone page, the touchpad under the mirror or <kbd>Space</kbd> <kbd>↑</kbd> <kbd>↓</kbd> <kbd>M</kbd> <kbd>Esc</kbd>. Each voice turn "says" the next phrase.

| #   | Do                                                                            | You see                                                     |
| --- | ----------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | **Swipe ↓**, then **Tap** on ETH                                              | Markets, then the ETH position                              |
| 2   | **Tap**, **Tap**: _"close half"_, then **Tap** on YES                         | "I heard", the order, then the fill and its time from voice |
| 3   | **Tap**, **Tap**: _"stop at breakeven"_, YES; **Menu** → Show chart           | The stop as an `SL` line on the chart                       |
| 4   | **Tap**, **Tap**: _"what's in my wallets?"_                                   | Trust Wallet and Gram Wallet, typed out                     |
| 5   | **Menu** → View, until Odds; **Tap**, **Tap**: _"bet 10 dollars on yes"_, YES | A paper bet on the selected market                          |
| 6   | Phone page, **Simulated chat** → `/propose close half ETH`; **Tap** YES       | The teammate's order, filled from the glasses               |
| 7   | Simulated chat → _Chat: "ETH looks weak, still long?"_; **Tap**, **Tap** SEND | The drafted reply posted in the chat, quoting the message   |
| 8   | On a message: **Menu** → Share ETH card                                       | The position picture posted in the chat                     |

### 3. With your own keys

```bash
cp apps/api/.dev.vars.example apps/api/.dev.vars    # then pick a mode below
cp apps/glasses/.env.example apps/glasses/.env.local
npm run dev                # API :8787 · app :5173
npm run simulate:linux     # second terminal (npm run simulate on macOS)
npm run tg -- poll         # third terminal, if you set TG_BOT_TOKEN
```

| Mode    | `.dev.vars`                              | What you get                                                                                 |
| ------- | ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| Demo    | `MOCK=1`                                 | Offline: demo positions, odds, wallets, simulated Telegram                                   |
| Paper   | `MOCK=0` + `PAPER=1`                     | Live Hyperliquid prices and live odds, simulated fills in a $10,000 account. Free, no wallet |
| Testnet | `MOCK=0` + `HL_ACCOUNT` + `HL_AGENT_KEY` | Real orders on Hyperliquid testnet through an API wallet that cannot withdraw                |

Where each key comes from: [Configuration](#configuration).

### 4. On real G2 glasses

1. Download [`glance-trade-demo.ehpk`](https://hyperliquid-glance-demo.maryem-hadjwannes.workers.dev/download/glance-trade-demo.ehpk), or build it with `npm run pack:demo`.
2. On [hub.evenrealities.com](https://hub.evenrealities.com), create a project and upload the file as a build.
3. In the Even Realities app: **Even Hub** → turn on developer mode → **Me** → **Apps** → **Private builds** → install.
4. Open Glance Trade on the glasses. The demo package needs no server and no key: demo data and scripted voice, nothing leaves the phone. For live data, deploy the API ([Deploy](#deploy)) and use `npm run pack`.

## Track 02 apps

| Check or act                    | App                                                  | On the glasses                                                                        | Mode                        |
| ------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------- |
| **Wallet balance**              | Trust Wallet, Gram Wallet                            | Total on Glance · On-chain wallets · _"what's in my wallets?"_                        | Read-only, public addresses |
| **Open position**               | Hyperliquid                                          | Glance card · Markets · Position · Details                                            | Testnet or paper            |
| **Live odds**                   | Polymarket, Hyperliquid outcome markets (HIP-4)      | Odds view · _"odds on bitcoin"_                                                       | Read-only                   |
| **Order or bet by voice**       | Hyperliquid, Polymarket, Hyperliquid outcome markets | _"close half"_ · _"long 0.1 ETH"_ · _"stop at breakeven"_ · _"bet 10 dollars on yes"_ | Testnet order · paper bet   |
| **Confirm with one tap**        | All                                                  | YES / NO with size, price and payout; 15 s timeout                                    | —                           |
| **Testnet, paper or read-only** | All                                                  | DEMO · PAPER · TESTNET on every screen; "paper bet" on the bet card                   | —                           |

## What you can say

| Say                                                               | Result                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------- |
| `close half` · `close ETH` · `flat`                               | Close part or all of the selected market                  |
| `long 0.1 ETH` · `short $200 of SOL`                              | Open a position (size or dollars)                         |
| `stop at breakeven` · `stop 3,300 target 3,600` · `remove stop`   | Stop-loss and take-profit triggers                        |
| `bet 10 dollars on yes` · `odds on bitcoin`                       | Paper bet on the selected market · search odds            |
| `how much is in my account?` · `what's my PnL?` · `BTC price?`    | Answer from live data, typed out on the glasses           |
| `what's in my wallets?` · `how are my bets?` · `what is funding?` | Wallets · paper bets · 16 trading words explained         |
| `share ETH` · `ETH news`                                          | Post the position card to Telegram · open the news digest |

English by default; French is one menu item away (_"ferme la moitié"_, _"parie 10 dollars sur oui"_).

**Gestures** (touchpads or R1 ring)

| Gesture        | Home views                            | Confirmation    | Elsewhere        |
| -------------- | ------------------------------------- | --------------- | ---------------- |
| Tap            | Speak (Markets list: open the market) | Choose YES / NO | Back, send, next |
| Swipe          | Glance → Markets; market by market    | Switch YES / NO | Next item        |
| Tap, then hold | Menu                                  | Menu (cancel)   | Menu             |
| Double-tap     | Close the app                         | Cancel          | Back             |

## Telegram desk

Link a chat with the code shown on the glasses. Your desk reaches you without the phone, and you answer from the glasses.

### Every command

The bot's `/help`, plus the commands set with `setMyCommands`:

| Command                                                         | What it does                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `/start 123456`                                                 | Links this chat to your glasses with the code they show                       |
| `/propose close half ETH`                                       | Asks the glasses wearer to approve a trade (Confirm / Cancel in the chat too) |
| `/alert ETH > 3400` · `/alert BTC below 90k`                    | Price alert to this chat and the glasses                                      |
| `/alerts` · `/clear`                                            | Lists alerts · removes them all                                               |
| `/status`                                                       | Positions and account value                                                   |
| `/digest`                                                       | What this chat and your channels said in the last 6 hours                     |
| `/news` · `/watch @channel` · `/unwatch @channel` · `/channels` | News channels in the digest                                                   |
| `/filter coins` · `/filter all`                                 | Only messages naming your coins reach the glasses, or all of them             |
| `/ai on` · `/ai off`                                            | AI-written reply drafts for this chat                                         |
| `/help`                                                         | The list above                                                                |
| A forwarded post                                                | Shown on the glasses as a note you can answer                                 |
| Any other message                                               | Shown on the glasses with a reply draft                                       |

### On the glasses

<table>
  <tr>
    <td width="50%"><img src="docs/screens/tg-pair.png" alt="Link a chat" width="400"></td>
    <td width="50%"><img src="docs/screens/tg-linked.png" alt="Linked" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Link a chat</b><br>A one-time 6-digit code on the glasses; send <code>/start &lt;code&gt;</code> to the bot. No account or sign-in on the glasses.</td>
    <td valign="top"><b>Linked</b><br>From now on fills, alerts and proposals go to that chat.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/tg-proposal.png" alt="A teammate proposes" width="400"></td>
    <td width="50%"><img src="docs/screens/tg-proposal-filled.png" alt="Approved from the glasses" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>A teammate proposes</b><br><code>/propose close half SOL</code> arrives as YES / NO, with who proposed it and the full order.</td>
    <td valign="top"><b>Approved from the glasses</b><br>One tap fills it; the chat sees the result.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/tg-alert.png" alt="Price alert" width="400"></td>
    <td width="50%"><img src="docs/screens/tg-message.png" alt="A message" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Price alert</b><br>Set with <code>/alert ETH &gt; 3000</code>. The live price is the big number, your position is underneath, so the next step is one phrase away.</td>
    <td valign="top"><b>A message, with a reply drafted</b><br>The coins it mentions, and a <b>DRAFT</b> from your position. With <code>/ai on</code> it becomes an <b>AI DRAFT</b> (see <a href="#reply-drafts-groq-chat-model">Voice and AI</a>). Tap to review it.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/tg-reply-confirm.png" alt="Reply by voice" width="400"></td>
    <td width="50%"><img src="docs/screens/tg-reply-sent.png" alt="Sent" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>SEND or NO</b><br>The draft, or your own words spoken instead, is read back before it goes.</td>
    <td valign="top"><b>Sent</b><br>Posted in the chat as a reply to the message.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/tg-quick-replies.png" alt="Quick replies" width="400"></td>
    <td width="50%"><img src="docs/screens/tg-shared.png" alt="Shared" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Quick replies</b><br>No words needed: <b>Share ETH card</b> comes first because the message names a coin you hold.</td>
    <td valign="top"><b>Shared</b><br>The phone draws the position card and the bot posts it to the chat.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/tg-channel-post.png" alt="A post from a watched Telegram channel" width="400"></td>
    <td width="50%"><img src="docs/screens/tg-news.png" alt="News about ETH from the chat and Telegram channels" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>A post from a Telegram channel</b><br>Channels you follow with <code>/news</code> or <code>/watch @channel</code>: a post naming one of your coins reaches the glasses, tagged with the coin. Other posts wait in the digest.</td>
    <td valign="top"><b>News about one coin</b><br>Say <i>"ETH news"</i>: the chat and your Telegram channels about ETH, newest first. Swipe to read each one in full.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screens/tg-digest.png" alt="News digest" width="400"></td>
    <td></td>
  </tr>
  <tr>
    <td valign="top"><b>News digest</b><br>Say <i>"news"</i> on the glasses or send <code>/digest</code> in the chat: six hours of chat messages and Telegram channel posts, counted per coin, then the latest lines.</td>
    <td></td>
  </tr>
</table>

### In the chat

<table>
  <tr>
    <td width="50%"><img src="docs/telegram/tg-link.png" alt="Linked in one message" width="400"></td>
    <td width="50%"><img src="docs/telegram/tg-fill.png" alt="Orders from the glasses are posted" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Linked in one message</b><br><code>/start</code> with the code shown on the glasses. The bot confirms the link and lists what the chat can do.</td>
    <td valign="top"><b>Orders from the glasses are posted</b><br>A voice order confirmed on the glasses lands in the chat, so the desk sees every fill.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telegram/tg-proposal.png" alt="Proposed in the chat, approved on the glasses" width="400"></td>
    <td width="50%"><img src="docs/telegram/tg-alert.png" alt="Alerts set from the chat" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>Proposed in the chat, approved on the glasses</b><br><code>/propose close half SOL</code> shows the order and waits up to 15 minutes; one tap on the glasses fills it and the chat gets the result.</td>
    <td valign="top"><b>Alerts set from the chat</b><br><code>/alert ETH &gt; 3000</code> is confirmed with the current price. When it fires, it shows on the glasses and here.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telegram/tg-share.png" alt="A message answered with a picture" width="400"></td>
    <td width="50%"><img src="docs/telegram/tg-reply.png" alt="A voice reply from the glasses" width="400"></td>
  </tr>
  <tr>
    <td valign="top"><b>A message answered with a picture</b><br>"ETH looks weak, still long." Menu → Share ETH card on the glasses: the position picture arrives with a button to forward it.</td>
    <td valign="top"><b>A voice reply from the glasses</b><br>Spoken on the glasses, posted as a reply that quotes the message it answers.</td>
  </tr>
</table>

### How the bot works

```
  Telegram chat
   │  message · channel post · button · inline query
   ▼
  Worker /tg/webhook  (secret header checked)
   │  KV: link · inbox · alerts · feed · cards
   ▼
  glasses (poll every 3 s) ── YES / SEND tap ──▶ Worker
   │
   ▼
  chat: fills · alerts · quoted replies · cards · results
```

| Piece                        | How it works                                                                                                                                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Webhook**                  | `npm run tg -- webhook <url>` calls `setWebhook` with a secret and `setMyCommands`. Every update is checked against the `X-Telegram-Bot-Api-Secret-Token` header (constant-time compare) before anything is read.                                                                                                         |
| **Pairing**                  | The glasses show a one-time 6-digit code, valid 10 minutes, deleted on use. `/start <code>` links that chat. No sign-in on the glasses (Google sign-in does not work in the WebView). Other chats get "This bot is private".                                                                                              |
| **Proposals**                | `/propose <phrase>` is parsed and priced **on the server** with live positions and stored with its client order id. The glasses send back only the proposal id, so nobody can change the order on the way. Valid 15 minutes.                                                                                              |
| **Two places to approve**    | The glasses (YES) or the inline **Confirm / Cancel** buttons (`callback_query`). Whoever acts first takes it; the other side sees "Already handled". The proposal message is **edited** in place with the result.                                                                                                         |
| **Fills and alerts**         | Every order from the glasses, every stop or target hit and every alert is posted to the chat. Alerts and triggers are checked by a cron every minute and on inbox polls (every 15 s).                                                                                                                                     |
| **Messages**                 | Chat messages reach the glasses with the coins they name (whole words, against your positions, alerts and BTC/ETH/SOL) and a reply draft. `/filter coins` keeps only messages that name a coin.                                                                                                                           |
| **Quoted replies**           | A reply sent from the glasses is posted with `reply_parameters`, so it quotes the exact message it answers.                                                                                                                                                                                                               |
| **Cards and inline sharing** | _"share ETH"_: the phone draws a PNG (dot-matrix PnL, 24 h chart, entry / stop / target), the Worker checks it (PNG, ≤ 1.5 MB) and calls `sendPhoto`. **Share with a contact** opens Telegram's chat picker; the bot answers the `inline_query` with the cached photo, so the card goes to any chat without re-uploading. |
| **News channels**            | `/news` suggests channels with one-tap buttons; `/watch @channel` adds any public channel. Posts are read from `t.me/s/<name>` at most every 5 minutes, only posts naming your coins reach the glasses, all feed the 6-hour `/digest`.                                                                                    |
| **Plain text, safe input**   | Messages are sent without `parse_mode`, so user text can never break formatting. Text is cut to 140 characters and kept 6 hours at most.                                                                                                                                                                                  |

## Voice and AI

Two models help, each on a short leash. Neither can send a message or place an order: that always takes your tap.

### Voice: G2 microphone → Groq Whisper

```
  tap on the glasses
   │  G2 microphone: PCM 16 kHz, 16-bit, mono
   ▼
  phone app ── POST /api/stt?lang=en ──▶ Worker
   │  WAV header, size checks (0.1 s – 15 s)
   ▼
  Groq whisper-large-v3-turbo + trading words
   │  "close half my ETH"
   ▼
  rules ─▶ order plan ─▶ YES / NO on the glasses
```

| Step                       | Detail                                                                                                                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capture                    | Tap to start, tap to stop (6 s maximum). The Even Hub SDK streams the glasses microphone as raw PCM; nothing is recorded on the phone.                                                                                                             |
| Limits                     | Under 0.1 s counts as silence; over 15 s is refused (`413`). Commands are 1–3 s, which keeps cost and latency low.                                                                                                                                 |
| Transcription              | The Worker wraps the PCM in a WAV header and calls Groq's OpenAI-compatible `/audio/transcriptions` with `whisper-large-v3-turbo`, the language, and a prompt of trading phrases and coin names (_"close half my ETH, stop at breakeven, HYPE…"_). |
| Languages                  | English and French (menu → Language). French gets its own prompt (_"ferme la moitié de mon ETH"_) and answers.                                                                                                                                     |
| Mishearings                | The parser maps what Whisper often hears: _"soul"_ → SOL, _"e t h"_ → ETH, _"ether"_, _"bitcoin"_, _"ripple"_…                                                                                                                                     |
| Rules, not a model, decide | `domain/intent.ts` turns the words into close / open / stop / target / share / bet / question. The server prices it, applies the limits, and the glasses show it with YES / NO.                                                                    |
| Speed shown                | The result shows the time from the end of speech: _"filled in 0.6 s · voice → fill 2.9 s"_.                                                                                                                                                        |
| Privacy                    | Audio goes to Groq for transcription and is not stored by this app. The key lives only in the Worker.                                                                                                                                              |

### Reply drafts: Groq chat model

<table>
  <tr>
    <td width="33%"><img src="docs/screens/tg-ai-draft.png" alt="A Telegram message on the glasses with an AI DRAFT" width="300"></td>
    <td width="33%"><img src="docs/screens/tg-ai-reply.png" alt="The AI draft on SEND or NO" width="300"></td>
    <td width="33%"><img src="docs/screens/tg-ai-draft-fr.png" alt="An AI DRAFT in French" width="300"></td>
  </tr>
  <tr>
    <td valign="top"><b>1 · The message and its AI DRAFT</b><br>Sam asks in the chat. The draft answers from your ETH position: side, PnL, stop.</td>
    <td valign="top"><b>2 · Tap: SEND or NO</b><br>Read once more, tap SEND. It is posted in the chat as a reply quoting Sam.</td>
    <td valign="top"><b>In the message's language</b><br>Asked in French, answered in French. The numbers come from your position, never from the model.</td>
  </tr>
</table>

<sub>Captured in the simulator with the offline stand-in model (`LLM_MODEL=demo`), which gets the same prompt; with a Groq key, gpt-oss writes the draft.</sub>

| Step     | Detail                                                                                                                                                                                                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input    | The new chat message, the sender's first name, and your position facts for the coins it names (_"ETH: long 0.1 from 3,374, now 3,413, +1.2%, stop 3,374"_). Nothing else.                                                                                                                                      |
| Model    | `openai/gpt-oss-20b` on Groq (same key as speech-to-text), low reasoning, 4 s timeout. Any OpenAI-compatible API with `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`.                                                                                                                                              |
| Rules    | One sentence, at most 100 characters, in the message's language, first person, only the facts given, no advice or predictions.                                                                                                                                                                                 |
| Fallback | AI off (the default), or no answer in 4 s: a draft from your position (_"Still long ETH from 3,374 (+1.2%). Stop at 3,374."_). The glasses show **AI DRAFT** or **DRAFT**, so you know which.                                                                                                                  |
| Sending  | Tap shows it on SEND / NO; a second tap posts it, quoting the message. Or speak your own reply instead.                                                                                                                                                                                                        |
| Consent  | Off until the chat sends `/ai on`; `/ai off` stops it. Commands, proposals and alerts never reach a model. In the demos (browser, `npm run demo`, the demo package), an offline stand-in plays the model (`LLM_MODEL=demo`, `ai/demo-model.ts`): same prompt, no key, no network. `npm run demo:tg` uses Groq. |

## Who it's for

- **Active traders** with positions open while they are in meetings, driving or away from a screen: the glasses show what changed and let them act in one phrase and one tap.
- **Small trading desks and crypto teams**: one shared Telegram chat where anyone proposes and the person holding the risk approves from the glasses, with every fill posted back.

**Model:** free for one account and one chat; a desk plan per seat for several members, shared alerts and approval rules; Hyperliquid builder fees on orders placed through the app. Each step stays inside testnet, paper or read-only until the user moves to mainnet with their own limits.

## Architecture

![Architecture](docs/diagrams/architecture.svg)

The glasses are the display and the microphone. The app runs in the Even Realities app on the phone and holds only an app token. One Cloudflare Worker holds every key, re-reads every price, applies the limits and talks to the apps in scope.

![From voice to fill](docs/diagrams/voice-to-fill.svg)

![Safety](docs/diagrams/safety.svg)

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Configuration

Locally, everything goes in `apps/api/.dev.vars` (git-ignored; [the example file](apps/api/.dev.vars.example) explains each line) and the app's two values in `apps/glasses/.env.local`. Online, private values go in with `npx wrangler secret put`, the rest in `wrangler.toml`.

**Private?** **Yes**: it unlocks an account or a paid service; never commit it, never paste it in a chat or a screenshot. **No**: a public value (an address, a setting), safe to share. **Low**: ships inside the app, so it is not a real secret; it only keeps strangers off your API.

| Value                                        | What it is                                      | How to get it                                                                                     | Private? |
| -------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------- |
| `MOCK` · `PAPER`                             | Mode: demo, paper or testnet                    | See the modes in [Install and run](#3-with-your-own-keys)                                         | No       |
| `APP_TOKEN` · `VITE_APP_TOKEN`               | Token shared by the app and the API             | `openssl rand -hex 24`, same value in both files                                                  | Low      |
| `VITE_API_URL`                               | Where the app finds the API                     | Empty in development; the Worker URL when you pack for G2                                         | No       |
| `STT_API_KEY`                                | Groq key: speech-to-text and AI drafts          | [console.groq.com](https://console.groq.com) → API Keys → Create (`gsk_…`)                        | **Yes**  |
| `LLM_API_KEY` · `LLM_BASE_URL` · `LLM_MODEL` | Another provider for AI drafts (optional)       | Not needed with Groq. Any OpenAI-compatible API                                                   | **Yes**  |
| `TG_BOT_TOKEN`                               | Telegram bot                                    | Telegram → @BotFather → `/newbot`                                                                 | **Yes**  |
| `TG_WEBHOOK_SECRET`                          | Proves webhook calls come from Telegram         | `openssl rand -hex 24`                                                                            | **Yes**  |
| `HL_ACCOUNT`                                 | Main Hyperliquid testnet wallet address         | [app.hyperliquid-testnet.xyz](https://app.hyperliquid-testnet.xyz)                                | No       |
| `HL_AGENT_KEY`                               | API wallet key (trades, cannot withdraw)        | [app.hyperliquid-testnet.xyz/API](https://app.hyperliquid-testnet.xyz/API) → Generate → Authorize | **Yes**  |
| `MAX_ORDER_USD` · `MAX_BET_USD`              | Largest new order ($1,000) and bet ($100)       | Defaults; closes and stops are never capped                                                       | No       |
| `WALLET_EVM`                                 | Trust Wallet address, read-only                 | Trust Wallet → Ethereum → Receive (`0x…`)                                                         | No       |
| `WALLET_TON`                                 | Gram Wallet address, read-only                  | Telegram → Gram Wallet → Receive (`UQ…`)                                                          | No       |
| `WALLET_EVM_NETWORK` · `WALLET_TON_NETWORK`  | `testnet` or `mainnet` per wallet               | Trust Wallet on Arbitrum Sepolia is `testnet`; Gram Wallet addresses are `mainnet`                | No       |
| `WALLET_DEMO`                                | `1` shows sample balances, labelled "demo"      | For a presentation                                                                                | No       |
| `TON_API_KEY`                                | Higher TON Center rate limit (optional)         | @tonapibot on Telegram                                                                            | **Yes**  |
| `ODDS_SOURCE`                                | `auto` (default), `polymarket` or `hyperliquid` | `auto` uses Polymarket, and Hyperliquid outcome markets when Polymarket is not available          | No       |
| `ODDS_DEMO`                                  | `1` shows sample markets, labelled DEMO         | No network needed                                                                                 | No       |

Step-by-step guide for each account, and what to do if a key leaks: [docs/SECRETS.md](docs/SECRETS.md). **Never** put a private key or a recovery phrase in this project; the wallets need only their public address.

## Deploy

![What goes where](docs/diagrams/deploy.svg)

1. **API → Cloudflare:** `npx wrangler login`, create the KV store, `wrangler secret put` each secret, set `PAPER = "1"` in `wrangler.toml`, `npx wrangler deploy`.
2. **Telegram → the Worker:** `npm run tg -- webhook https://hl-glance-api.<you>.workers.dev`.
3. **Glasses app → Even Hub:** `VITE_API_URL` = the Worker URL, same origin in the `app.json` whitelist, `npm run pack`, upload the `.ehpk`.
4. **Demo site → Cloudflare (optional):** `npm run deploy:demo` publishes the jury page (G2 lens, Telegram desk chat, guided tour, docs), the phone page at `/phone/` and the demo package at `/download/glance-trade-demo.ehpk`. Anyone can open it, nothing to install.
5. **Demo package for the glasses (optional):** `npm run pack:demo` builds `glance-trade-demo.ehpk`, the same demo for real G2 glasses: no server, no key, nothing leaves the phone.

Every command, the checks after deploying and a troubleshooting table: **[docs/DEPLOY.md](docs/DEPLOY.md)**.

## Project structure

```
apps/
  glasses/                 Even Hub app (Vite + TypeScript), phone WebView
    src/core/controller.ts   state machine: gesture → screen → layout
    src/core/screens/        home, market, account, voice, telegram, help
    src/display/             renderer, G2 limits, canvas drawing
    src/companion/           phone page: mirror, demo controls, chat
    src/showcase/            demo site: G2 lens, desk chat, guided tour
    site/                    demo site pages (/ and /phone/)
  api/                     Cloudflare Worker
    src/index.ts             routes
    src/services.ts          provider, store, desk, odds, wallets
    src/requests.ts          validation of what the app sends
    src/domain/              intents, order plans, answers, French
    src/providers/           mock, paper (live prices), testnet
    src/predictions/         Polymarket and Hyperliquid odds, bets
    src/wallets.ts           Trust Wallet and Gram Wallet balances
    src/desk.ts              Telegram desk: pairing, inbox, alerts
    src/ai/drafts.ts         reply drafts: LLM if allowed, else rules
    src/stt/whisper.ts       Groq Whisper speech-to-text
packages/shared/           API types and the trading glossary
scripts/                   demo, screens, Telegram helper, secrets scan
docs/                      architecture, deploy, secrets, screenshots
```

## Development

| Command                                                    | What it does                                                               |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| `npm run check`                                            | Format, lint, type check, tests and build (same as CI)                     |
| `npm test`                                                 | Unit and HTTP tests, both workspaces                                       |
| `npm run doctor`                                           | Checks tools, mode, keys, servers and public APIs without printing secrets |
| `npm run screens`                                          | Retakes the README screenshots with your setup (paper mode, live data)     |
| `npm run e2e`                                              | Drives a running simulator and saves screenshots                           |
| `npm run tg -- poll` · `webhook <url>` · `info` · `delete` | Telegram bot helper                                                        |
| `npm run pack`                                             | Build and package the `.ehpk`                                              |
| `npm run secrets:scan`                                     | Fails if a key is tracked by git or sits in the built app                  |

The controller is a pure state machine with injected dependencies, so the tests run every screen without the glasses. One test opens the menu on every screen and runs every item; every layout is checked against the G2 limits (canvas, container counts, menu never empty).

## Troubleshooting

| Symptom                                               | Fix                                                                                                                                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `Can't reach the server` on the glasses               | `npm run dev` is not running, or `VITE_APP_TOKEN` differs from `APP_TOKEN`                                                         |
| `/start <code>` does nothing in Telegram              | `npm run demo` has no bot (the glasses say "Demo mode, no bot"). Use `npm run demo:tg`, or `npm run dev` with `npm run tg -- poll` |
| `npm run tg -- poll` prints `ECONNREFUSED`            | The API is not running: start `npm run dev` first                                                                                  |
| The glasses go black after a double-tap               | A double-tap on a home view closes the app (G2 rule). Use **Reopen** on the phone page                                             |
| Simulator closes with `GLib-GIO-ERROR … antialiasing` | `npm run simulate:linux`                                                                                                           |
| Anything else                                         | `npm run doctor`                                                                                                                   |

## Security and privacy

- **Testnet, paper or read-only.** Hyperliquid orders go to testnet or a paper book; bets on prediction markets are paper bets; wallets are read from public addresses.
- **Keys stay in the Worker.** The app bundle and the phone hold only the app token; `npm run secrets:scan` checks the repository and the built app.
- **No silent action.** Every order and bet waits for YES; a timeout, a double-tap or the menu cancels.
- **The server owns the price.** Orders are re-priced on the server, capped (`MAX_ORDER_USD`, `MAX_BET_USD`; closes and stops are never blocked) and sent with a client order id, so a retry never doubles an order. A bet is refused if the odds moved more than 5 points before the tap.
- **Telegram is scoped.** One linked chat plus the channels you watch; message text is cut to 140 characters and kept 6 hours at most. It reaches a model only for reply drafts, and only after the chat sends `/ai on`.
- Details: [PRIVACY.md](PRIVACY.md). Not financial advice.

## Built with

[Even Hub SDK](https://www.npmjs.com/package/@evenrealities/even_hub_sdk), [@nktkas/hyperliquid](https://github.com/nktkas/hyperliquid), [viem](https://viem.sh), Cloudflare Workers, Vite, the Polymarket Gamma and CLOB APIs, the Hyperliquid info API, TON Center, Whisper (speech-to-text), gpt-oss on Groq (reply drafts) and the Telegram Bot API.

## License

[MIT](LICENSE) © 2026 Maryem Hadj Wannes
