# Privacy policy — Glance Trade

_Last updated: 24 November 2026_

Glance Trade shows your Hyperliquid **testnet** positions on Even G2 glasses, lets you place testnet orders by voice, and connects one Telegram chat of your choice for fills, alerts and trade approvals.

## Permissions and what they are used for

| Permission      | Used for                                                                                                           | Data                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `g2-microphone` | Voice commands, only while the voice screen is open (it stops after 6 s at most).                                  | The audio clip is sent to our API, forwarded to a speech-to-text provider, and discarded. We do not store audio or transcripts. |
| `network`       | Talking to our API (Cloudflare Worker) for prices, positions, transcription, testnet orders and the Telegram link. | Requests contain the command text, the selected market and order parameters.                                                    |

## Telegram

Linking Telegram is optional. You link a chat yourself by sending a one-time code (`/start <code>`) to the bot.

- **What the bot reads:** only the chat you linked, and posts of channels you chose with `/watch` where you made the bot an admin. In groups, Telegram's privacy mode (on by default) limits the bot to commands and messages addressed to it; if you turn it off, the bot also reads normal messages of that group so they can show on your glasses.
- **What we keep** (in Cloudflare KV, for this deployment only):
  - the linked chat id and title;
  - your price alerts (coin, direction, price) until they fire or you clear them;
  - pending trade proposals (the parsed order and who proposed it) for up to 15 minutes;
  - a post you forward to the bot, cut to 140 characters, for up to 1 hour so it can be shown on the glasses;
  - messages of the linked chat and posts of watched channels (sender name, chat name, text cut to 140 characters, coins mentioned) for up to 6 hours, for the digest; those shown on the glasses are kept 1 hour;
  - the list of watched channels and your message filter;
  - the id of the last post read in each public channel, for 7 days.
- **What we send to the chat:** fills, alert notifications, stop/target fills, proposal status, `/digest` summaries, replies you send from the glasses (dictated after SEND, or a quick reply you tap), and position pictures you share. A picture is drawn on your phone and contains the market, side, size, PnL, prices and the date.
- **AI only if the chat asks:** Telegram commands, proposals and alerts are parsed by fixed rules and never sent to an AI model. Reply drafts use a model only after someone in the chat sends `/ai on` (`/ai off` stops it): then each new chat message, the sender's first name and your position facts for the coins it names go to the chat model (Groq by default) to write one draft. Nothing is stored there by this app. With AI off, drafts are written by rules on our API. A reply you dictate goes to the speech-to-text provider as audio, like any voice command.
- **Unlink:** remove the bot from the chat, or ask the operator to call `POST /api/telegram/unlink`.

## Sharing with a contact

"Share with a contact" opens Telegram's chat picker. The picture is re-sent from Telegram's own file storage; the bot keeps the file id for 7 days so the button keeps working, and never learns who you sent it to.

## Public channels

For a public channel you watch (`/news`, `/watch @name`), the API reads the channel's public web page (`https://t.me/s/<name>`) at most every 5 minutes, like a browser. Only the latest posts are read.

## What we store

- **On the phone:** two local settings (whether the gesture hints were dismissed, the last market viewed), in the app's `localStorage`.
- **On our API:** the Telegram data listed above, and your paper bets (market, side, amount, price; the last 20). The hosting provider (Cloudflare) may keep standard request logs.

## Third parties

- **Hyperliquid:** the testnet API receives the account address and order requests; the public info API is read for prices and outcome-market odds, with nothing about you.
- **Speech-to-text provider** (Groq or OpenAI, depending on deployment): receives the audio clip for transcription, under its own privacy terms.
- **Telegram:** delivers bot messages to the chat you linked, under Telegram's terms.
- **Polymarket** (public Gamma and CLOB APIs): when it is the odds source, receives the search words you say after "odds" (for example "bitcoin"). No account, no wallet, nothing about you.
- **Arbitrum RPC and TON Center:** receive the public wallet addresses set by the operator, to read balances. These addresses are public by nature; no key is ever sent or stored.

## What this app does not do

- It does not hold user funds, keep keys on the phone, or place orders on mainnet.
- It does not give financial advice. Alerts only repeat price levels you set yourself.
- It does not sell or share data for advertising.

## Contact

Maryem Hadj Wannes — maryem.hadjwannes@gmail.com
