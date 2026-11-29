// Voice flow: listening, thinking, the YES / NO confirmations, typed answers and results.
import type { AccountState, BetPlan, OrderPlan } from '@hl-glance/shared'
import type { Box, Layout, TextBox } from '../../display/layout'
import {
  card,
  footer,
  glassText,
  header,
  MenuAction,
  mi,
  short,
  VOICE_LANGUAGES,
  type VoiceLanguage,
} from './common'
import { marketHero } from './market'

/** Examples under "Listening" on the Odds view: bets and odds first. */
export const ODDS_EXAMPLES: Record<VoiceLanguage, string[]> = {
  en: ['Bet  "bet 10 dollars on yes"', 'Search  "odds on bitcoin"', 'Ask  "how are my bets?"'],
  fr: ['Pariez  "parie 10 dollars sur oui"', 'Cherchez  "cotes du bitcoin"', 'Demandez  "mes paris"'],
}

/** Examples under "Listening", one at a time: a question, then an order, and so on. */
export const VOICE_EXAMPLES: Record<VoiceLanguage, string[]> = {
  en: [
    'Ask  "how much is in my account?"',
    'Trade  "close half"',
    'Ask  "BTC price?"',
    'Protect  "stop at breakeven"',
    'Learn  "what is funding?"',
    'Trade  "long 0.1 ETH"',
  ],
  fr: [
    'Demandez  "combien sur mon compte ?"',
    'Tradez  "ferme la moitié"',
    'Demandez  "prix du bitcoin ?"',
    'Protégez  "stop au point mort"',
    'Apprenez  "c\'est quoi le funding ?"',
    'Tradez  "achète 0,1 ETH"',
  ],
}

export const REPLY_HINT: Record<VoiceLanguage, string> = {
  en: 'Say your reply',
  fr: 'Dites votre réponse',
}

/** A paper bet waiting for one tap: question, side, price and payout. */
export function betConfirmLayout(plan: BetPlan, yes: boolean, secondsLeft: number, heard?: string): Layout {
  const button = (id: number, name: string, x: number, label: string, selected: boolean): TextBox => ({
    kind: 'text',
    id,
    name,
    x,
    y: 166,
    w: 160,
    h: 56,
    padding: 10,
    border: { width: selected ? 2 : 1, color: selected ? 15 : 6, radius: 10 },
    color: selected ? 4 : 2,
    content: `${selected ? '>  ' : '    '}${label}`,
  })
  return {
    name: 'betConfirm',
    boxes: [
      ...header(heard ? `I heard: "${heard.slice(0, 34)}"` : 'Confirm bet', `${secondsLeft}s`, 4),
      card(`${plan.label}  ·  ${short(glassText(plan.question), 40)}\n${plan.detail}`, { tall: true, y: 54 }),
      button(5, 'yes', 16, 'YES', yes),
      button(6, 'no', 192, 'NO', !yes),
      {
        kind: 'text',
        id: 7,
        name: 'note',
        x: 368,
        y: 166,
        w: 192,
        h: 56,
        padding: 10,
        color: 2,
        content: 'paper bet',
      },
      footer('tap: choose  ·  swipe: switch  ·  double-tap: cancel'),
    ],
    menu: [mi(MenuAction.Cancel, '○', 'Cancel bet')],
  }
}

/** Even AI style: a bordered listening bar over the market the wearer is looking at. */
export function listeningLayout(
  state: AccountState | undefined,
  coin: string | undefined,
  seconds: number,
  reply?: { to: string; text?: string },
  lang: VoiceLanguage = 'en',
  examples: Record<VoiceLanguage, string[]> = VOICE_EXAMPLES,
): Layout {
  const boxes: Box[] = reply
    ? [
        ...header(`REPLY · ${reply.to.slice(0, 30)}`, `${seconds}s`, 4),
        {
          ...card(reply.text ? `"${reply.text.slice(0, 100)}"` : '', { tall: true, y: 50, id: 8 }),
          name: 'quote',
          h: 110,
          color: 2,
        },
      ]
    : [...header(`${coin ? `${coin}-PERP` : 'VOICE'}`, `${VOICE_LANGUAGES[lang]}  ·  ${seconds}s`)]
  if (!reply && state && coin) boxes.push(marketHero(state, coin, { short: true }))
  boxes.push(
    {
      ...card(
        reply
          ? `●  Listening\n${REPLY_HINT[lang]}`
          : `●  Listening\n${examples[lang][Math.floor(Math.max(0, seconds - 1) / 2) % examples[lang].length]}`,
        {
          tall: true,
        },
      ),
      border: { width: 2, color: 15, radius: 10 },
    },
    {
      kind: 'image',
      id: 5,
      name: 'wave',
      x: 392,
      y: 180,
      w: 152,
      h: 28,
      spec: { type: 'wave', seed: seconds },
    },
    footer('tap: send  ·  double-tap: cancel'),
  )
  return { name: 'listening', boxes, menu: [mi(MenuAction.Cancel, '○', 'Cancel')] }
}

export function thinkingLayout(
  state: AccountState | undefined,
  coin: string | undefined,
  heard?: string,
  note?: string,
): Layout {
  const line = note
    ? `○  ${note}…`
    : heard
      ? `I heard: "${heard.slice(0, 44)}"\nWorking out the order…`
      : '○  Transcribing…'
  const boxes: Box[] = [...header(`${coin ? `${coin}-PERP` : 'VOICE'}`)]
  if (state && coin) boxes.push(marketHero(state, coin, { short: true }))
  boxes.push({ ...card(line, { tall: true }), border: { width: 2, color: 15, radius: 10 } })
  return { name: 'thinking', boxes, menu: [mi(MenuAction.Markets, '←', 'Home')] }
}

export type ConfirmSource = {
  heard?: string
  from?: string
  chat?: string
  network?: AccountState['network']
}

/** One decision, two bordered choices. Text only: no image transfer, instant on BLE. */
export function confirmLayout(
  plan: OrderPlan,
  yes: boolean,
  secondsLeft: number,
  src: ConfirmSource = {},
): Layout {
  const title = src.from
    ? `${src.from} proposes${src.chat ? ` · ${src.chat}` : ''}`
    : src.heard
      ? `I heard: "${src.heard.slice(0, 34)}"`
      : 'Confirm order'
  const verb = plan.protect ? 'PROTECT' : plan.reduceOnly ? 'CLOSE' : plan.isBuy ? 'BUY' : 'SELL'
  const button = (id: number, name: string, x: number, label: string, selected: boolean): TextBox => ({
    kind: 'text',
    id,
    name,
    x,
    y: 166,
    w: 160,
    h: 56,
    padding: 10,
    border: { width: selected ? 2 : 1, color: selected ? 15 : 6, radius: 10 },
    color: selected ? 4 : 2,
    content: `${selected ? '>  ' : '    '}${label}`,
  })
  return {
    name: 'confirm',
    boxes: [
      ...header(title, `${secondsLeft}s`, 4),
      card(`${verb}  ·  ${plan.label.replace(/ @ market\?$/, '')}\n${plan.detail}`, { tall: true, y: 54 }),
      button(5, 'yes', 16, 'YES', yes),
      button(6, 'no', 192, 'NO', !yes),
      {
        kind: 'text',
        id: 7,
        name: 'note',
        x: 368,
        y: 166,
        w: 192,
        h: 56,
        padding: 10,
        color: 2,
        content: `${{ mock: 'demo', paper: 'paper', testnet: 'testnet' }[src.network ?? 'testnet']} order`,
      },
      footer('tap: choose  ·  swipe: switch  ·  double-tap: cancel'),
    ],
    menu: [mi(MenuAction.Cancel, '○', 'Cancel order')],
  }
}

/** Answer to a spoken question, typed out as it arrives. `shown` = characters revealed so far. */
export function answerLayout(
  heard: string,
  answer: string,
  shown: number,
  coin?: string,
  clock?: string,
): Layout {
  const typing = shown < answer.length
  return {
    name: 'answer',
    boxes: [
      ...header(`◆  ASK${coin ? ` · ${coin}` : ''}`, typing ? '● live' : (clock ?? ''), 4),
      {
        kind: 'text',
        id: 4,
        name: 'question',
        x: 16,
        y: 40,
        w: 544,
        h: 38,
        padding: 4,
        color: 2,
        content: `"${glassText(heard).slice(0, 60)}"`,
      },
      {
        kind: 'text',
        id: 3,
        name: 'answer',
        x: 16,
        y: 82,
        w: 544,
        h: 162,
        padding: 12,
        color: 4,
        border: { width: 2, color: 15, radius: 10 },
        content: `${answer.slice(0, shown)}${typing ? ' _' : ''}`,
      },
      footer(typing ? 'tap: show all' : 'tap: ask again  ·  double-tap: back'),
    ],
    menu: [
      mi(MenuAction.Ask, '▶', 'Ask again'),
      mi(MenuAction.Words, '≡', 'Words explained'),
      mi(MenuAction.Account, '◆', 'Trading account'),
      mi(MenuAction.Markets, '←', 'Back to markets'),
    ],
  }
}

export function resultLayout(ok: boolean, text: string, postedTo?: string, stat?: string): Layout {
  return {
    name: 'result',
    boxes: [
      ...header(ok ? '●  Done' : '○  Not done', '', 4),
      // A small mark beside the message, so the text has the room.
      {
        kind: 'image',
        id: 4,
        name: 'icon',
        x: 16,
        y: 56,
        w: 104,
        h: 104,
        spec: { type: 'icon', icon: ok ? 'ok' : 'error', label: '' },
      },
      {
        kind: 'text',
        id: 3,
        name: 'message',
        x: 132,
        y: 62,
        w: 428,
        h: 76,
        padding: 6,
        color: 4,
        content: short(text.replace(/\n/g, ' '), 140),
      },
      {
        kind: 'text',
        id: 5,
        name: 'stat',
        x: 132,
        y: 140,
        w: 428,
        h: 40,
        padding: 6,
        color: 2,
        content: stat ?? '',
      },
      footer(postedTo ? `Posted to ${postedTo.slice(0, 40)}` : 'tap: home'),
    ],
    menu: [mi(MenuAction.Markets, '←', 'Home'), mi(MenuAction.Ask, '▶', 'Ask or trade again')],
  }
}
