# Builds the README diagrams (docs/diagrams/*.svg): python3 scripts/diagrams/build.py
import sys; import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from svg import SVG, PAL
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'docs', 'diagrams', '')

# ---------------- 1. architecture ----------------
s = SVG(1280, 760, 'Glance Trade architecture')
s.text(40, 52, 'Glance Trade · architecture', 24, weight=800)
s.text(40, 76, 'One Cloudflare Worker holds every key. The glasses and the phone only hold an app token.', 13.5, PAL['sub'])

s.group(40, 120, 260, 230, 'On your head', 'green')
s.node(58, 146, 224, 150, 'Even G2 glasses', ['576 × 288 green display', 'Microphone · touch · ring', 'One thing per glance', 'Nothing stored here'], 'green', 'G2')

s.group(40, 410, 260, 300, 'Your phone · Even App', 'blue')
s.node(58, 436, 224, 112, 'Glasses app', ['WebView · Even Hub SDK', 'Screens, gestures, voice', 'App token only'], 'blue', '▣')
s.node(58, 568, 224, 112, 'Companion page', ['Live mirror · positions', 'Demo / paper controls', 'Simulated Telegram chat'], 'blue', '▤')
s.arrow([(262, 296), (262, 436)], 'Bluetooth', 'green', both=True, lx=262, ly=368)

s.group(370, 120, 480, 590, 'Cloudflare Worker · holds every key', 'violet', 'apps/api')
W = 212
cols = [392, 616]
rows = [150, 286, 422, 558]
items = [
  ('Routes', ['/api/* · x-app-token', 'Validation · size limits'], '⇄'),
  ('Voice', ['Whisper speech-to-text', 'English · French'], '♪'),
  ('Planner & limits', ['Price read on the server', 'Order and bet caps'], '◆'),
  ('Answers', ['Account, PnL, odds, words', 'From live data, no AI'], '?'),
  ('Telegram desk', ['Pairing · inbox · digest', 'Alerts · proposals · share'], '✈'),
  ('Cron · every minute', ['Price alerts', 'Stops / targets · news'], '⟳'),
  ('Paper book', ['Fees · funding · liquidation', 'Paper bets'], '▤'),
  ('KV store', ['Telegram link · inbox (6 h)', 'Paper account'], '⛁'),
]
for i, (t, l, ic) in enumerate(items):
    s.node(cols[i % 2], rows[i // 2], W, 112, t, l, 'violet', ic)
s.arrow([(282, 492), (392, 492)], 'HTTPS', 'blue', lx=337, ly=470)
s.arrow([(282, 624), (330, 624), (330, 520), (392, 520)], None, 'blue')

s.group(920, 120, 320, 410, 'Apps in scope · Track 02', 'amber')
apps = [
  ('Hyperliquid', ['Testnet orders · paper fills', 'Positions · candles · funding'], 'H'),
  ('Polymarket', ['Gamma + CLOB · read-only', 'Live odds · 24 h line'], 'P'),
  ('Trust Wallet', ['Arbitrum Sepolia RPC', 'ETH · USDC · read-only'], 'T'),
  ('Gram Wallet', ['TON Center API', 'GRAM · read-only'], 'G'),
]
for i, (t, l, ic) in enumerate(apps):
    s.node(938, 146 + i * 94, 284, 80, t, l, 'amber', ic)
s.group(920, 570, 320, 140, 'On top', 'cyan')
s.node(938, 592, 136, 96, 'Groq', ['Whisper · voice', 'gpt-oss · drafts'], 'cyan')
s.node(1086, 592, 136, 96, 'Telegram', ['Bot API', 'webhook'], 'cyan')
s.arrow([(850, 320), (920, 320)], 'HTTPS', 'amber', lx=885, ly=300)
s.arrow([(850, 640), (938, 640)], None, 'cyan')
s.arrow([(1154, 688), (1154, 730), (610, 730), (610, 712)], 'webhook · secret header', 'cyan', dashed=True, lx=880, ly=730)
open(OUT + 'architecture.svg', 'w').write(s.render())

# ---------------- 2. voice → fill ----------------
s = SVG(1280, 820, 'From voice to fill')
s.text(40, 52, 'From voice to fill · "close half"', 24, weight=800)
s.text(40, 76, 'Two taps and one sentence. The order is rebuilt and priced on the server, never on the phone.', 13.5, PAL['sub'])
lanes = [('Glasses', 'green'), ('Glasses app', 'blue'), ('Worker', 'violet'), ('Whisper', 'cyan'), ('Hyperliquid', 'amber'), ('Telegram', 'cyan')]
X = [120, 330, 560, 790, 990, 1180]
for (name, tone), x in zip(lanes, X):
    fill, stroke, ink = PAL[tone]
    s.add(f'<rect x="{x-80}" y="104" width="160" height="40" rx="12" fill="{fill}" stroke="{stroke}" stroke-width="1.6"/>')
    s.text(x, 129, name, 14, ink, 700, 'middle')
    s.add(f'<line x1="{x}" y1="144" x2="{x}" y2="790" stroke="{stroke}" stroke-width="1.5" stroke-dasharray="4 6"/>')
steps = [
  (0, 1, 'tap · microphone on', 'green', False),
  (1, 2, 'PCM 16 kHz → /api/stt', 'blue', False),
  (2, 3, 'WAV + trading vocabulary', 'violet', False),
  (3, 2, '"close half"', 'cyan', True),
  (1, 2, '/api/plan  { text, ETH }', 'blue', False),
  (2, 1, 'CLOSE 0.05 ETH · ~$170', 'violet', True),
  (1, 0, 'YES / NO · 15 s timeout', 'blue', False),
  (0, 1, 'tap YES', 'green', False),
  (1, 2, '/api/order  { plan, cloid }', 'blue', False),
  (2, 4, 'IOC order, re-priced, under the limit', 'violet', False),
  (4, 2, 'filled 0.05 @ 3,409.6', 'amber', True),
  (2, 5, 'fill posted to the desk chat', 'violet', False),
  (2, 0, 'Done · filled in 0.6 s · voice → fill 3.1 s', 'violet', True),
]
y = 182
for n, (a, b, label, tone, ret) in enumerate(steps, 1):
    x1, x2 = X[a], X[b]
    pad = 8 if x2 > x1 else -8
    s.arrow([(x1 + pad, y), (x2 - pad, y)], None, tone, dashed=ret)
    lx = (x1 + x2) / 2
    w = len(label) * 6.6 + 20
    s.add(f'<rect x="{lx - w/2}" y="{y-27}" width="{w}" height="20" rx="10" fill="#ffffff"/>')
    s.text(lx, y - 13, label, 12, PAL['ink'], 600, 'middle')
    s.badge(min(x1, x2) + 18, y - 17, n, tone)
    y += 46
s.add('<rect x="770" y="770" width="470" height="34" rx="10" fill="#f5f3ff" stroke="#8b5cf6"/>')
s.text(1005, 792, 'A double-tap cancels · a retry never sends twice (client order id)', 12.5, '#4c1d95', 600, 'middle')
open(OUT + 'voice-to-fill.svg', 'w').write(s.render())

# ---------------- 3. safety ----------------
s = SVG(1280, 560, 'Where the keys and the money are')
s.text(40, 52, 'Safety · where the keys and the money are', 24, weight=800)
s.text(40, 76, 'Testnet, paper or read-only everywhere. Every action waits for a tap.', 13.5, PAL['sub'])
cards = [
  (40, 'Phone and glasses', 'blue', 'Untrusted', ['✓ App token only (identifies the app)', '✓ No exchange key, no seed phrase', '✓ No wallet: nothing can sign', '✓ YES / NO before every order and bet', '✓ 15 s timeout · double-tap cancels']),
  (450, 'Cloudflare Worker', 'violet', 'Trusted', ['✓ Secrets: Groq key, bot token, API wallet', '✓ Price re-read on the server', '✓ MAX_ORDER_USD · MAX_BET_USD', '✓ Closes and stops never blocked', '✓ Client order ids: no double orders', '✓ Body size and input validation']),
  (860, 'Outside services', 'amber', 'Limited', ['✓ Hyperliquid API wallet cannot withdraw', '✓ Testnet or paper fills', '✓ Polymarket: read-only + paper bets', '✓ Wallets: public addresses only', '✓ Telegram text kept 6 h, never sent to an AI']),
]
for x, title, tone, tag, lines in cards:
    fill, stroke, ink = PAL[tone]
    s.add(f'<rect x="{x}" y="112" width="380" height="380" rx="18" fill="{fill}" stroke="{stroke}" stroke-width="1.6"/>')
    s.text(x + 24, 150, title, 18, ink, 800)
    s.add(f'<rect x="{x+380-24-80}" y="132" width="80" height="24" rx="12" fill="{stroke}"/>')
    s.text(x + 380 - 24 - 40, 148.5, tag, 12, '#ffffff', 700, 'middle')
    for i, l in enumerate(lines):
        s.add(f'<rect x="{x+20}" y="{178+i*50}" width="340" height="40" rx="10" fill="#ffffff" stroke="{stroke}" stroke-opacity="0.5"/>')
        s.text(x + 36, 203 + i * 50, l, 13, PAL['ink'], 500)
s.arrow([(420, 300), (450, 300)], None, 'blue')
s.arrow([(830, 300), (860, 300)], None, 'violet')
s.text(640, 530, 'Secrets never enter git: .dev.vars and .env.local are git-ignored, npm run secrets:scan runs before every push.', 13, PAL['sub'], 500, 'middle')
open(OUT + 'safety.svg', 'w').write(s.render())
print('ok')

# ---------------- 4. deploy ----------------
s = SVG(1280, 600, 'What to deploy, and where')
s.text(40, 52, 'Deploy · what goes where', 24, weight=800)
s.text(40, 76, 'Two things ship: the API to Cloudflare, the glasses app to Even Hub. Secrets go to Cloudflare only.', 13.5, PAL['sub'])
s.group(40, 120, 300, 440, 'Your laptop', 'slate')
s.node(58, 146, 264, 92, 'apps/api', ['Cloudflare Worker source', 'npx wrangler deploy'], 'violet', '1')
s.node(58, 254, 264, 92, 'Secrets', ['wrangler secret put …', 'typed at the prompt, never in git'], 'rose', '2')
s.node(58, 362, 264, 92, 'apps/glasses', ['VITE_API_URL = Worker URL', 'npm run pack → .ehpk'], 'blue', '3')
s.node(58, 470, 264, 74, 'scripts/telegram.mjs', ['npm run tg -- webhook <url>'], 'cyan', '4')
s.group(440, 120, 400, 300, 'Cloudflare', 'violet', 'hl-glance-api.<you>.workers.dev')
s.node(460, 150, 360, 74, 'Worker', ['routes · cron every minute'], 'violet', 'W')
s.node(460, 236, 175, 74, 'Secrets', ['encrypted, per Worker'], 'rose', '✱')
s.node(645, 236, 175, 74, 'KV', ['link · inbox · paper'], 'violet', '⛁')
s.node(460, 322, 360, 74, 'Vars (wrangler.toml)', ['PAPER · MAX_ORDER_USD · networks'], 'slate', '≡')
s.group(440, 460, 400, 100, 'Telegram', 'cyan')
s.node(460, 476, 360, 70, 'Bot webhook', ['→ /tg/webhook + secret header'], 'cyan', '✈')
s.group(920, 120, 320, 440, 'Even Hub → your phone', 'blue')
s.node(938, 150, 284, 92, 'glance-trade.ehpk', ['app.json whitelist = Worker URL', 'no secret inside'], 'blue', '▣')
s.node(938, 262, 284, 92, 'Even App (phone)', ['runs the glasses app', 'talks to the Worker'], 'blue', '▤')
s.node(938, 374, 284, 92, 'Even G2 glasses', ['display + microphone'], 'green', 'G2')
s.arrow([(322, 192), (460, 187)], 'wrangler deploy', 'violet')
s.arrow([(322, 300), (400, 300), (400, 273), (460, 273)], 'secret put', 'rose', lx=380, ly=318)
s.arrow([(322, 438), (900, 438), (900, 196), (938, 196)], 'upload or sideload the .ehpk', 'blue', lx=640, ly=438)
s.arrow([(322, 507), (460, 511)], 'setWebhook', 'cyan')
s.arrow([(1080, 242), (1080, 262)], None, 'blue')
s.arrow([(1080, 354), (1080, 374)], None, 'green')
s.arrow([(938, 308), (850, 308), (850, 187), (820, 187)], 'HTTPS', 'blue', lx=850, ly=250)
open(OUT + 'deploy.svg', 'w').write(s.render())
print('deploy ok')
