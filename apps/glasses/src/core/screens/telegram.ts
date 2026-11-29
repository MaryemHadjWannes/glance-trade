// Telegram: inbox items, replies, the news digest and pairing.
import type { AccountState, DigestResponse, InboxItem } from '@hl-glance/shared'
import type { Layout, MenuItem, TextBox } from '../../display/layout'
import { fmtPrice } from '../format'
import { ago, card, footer, glassText, header, HERO_SHORT, MenuAction, mi, pager, short } from './common'

/** Notes (forwards) and chat messages can be answered by voice; channel posts cannot. */
export const canReply = (item: InboxItem): boolean =>
  item.kind === 'note' || (item.kind === 'message' && item.replyable)

/** A Telegram item that does not need a trade decision: price alert, forwarded post or chat message. */
export function inboxLayout(
  item: Exclude<InboxItem, { kind: 'proposal' }>,
  state: AccountState | undefined,
  index: number,
  count: number,
  now: number,
  chat?: string,
  fresh = true,
): Layout {
  // ● new on arrival, ○ when you come back to it.
  const right = `${fresh ? '●' : '○'} ${ago(now - item.at)}${count > 1 ? `  ${pager(index, count)}` : ''}`
  const menu: MenuItem[] = [
    ...(canReply(item) ? [mi(MenuAction.Reply, '♪', 'Reply by voice')] : []),
    mi(MenuAction.Markets, '←', 'Back to markets'),
    mi(MenuAction.Cancel, '○', 'Dismiss'),
  ]
  const hint = canReply(item)
    ? 'tap: speak reply  ·  menu: quick reply  ·  swipe: next'
    : 'tap: speak  ·  swipe: next  ·  double-tap: dismiss'
  if (item.kind === 'alert') {
    const quote = state?.market.find(m => m.coin === item.coin)
    const pos = state?.positions.find(p => p.coin === item.coin)
    const price = pos?.mark ?? quote?.price
    return {
      name: 'alert',
      boxes: [
        ...header(`ALERT · ${(chat ?? 'Telegram').slice(0, 26)}`, right, 4),
        {
          kind: 'image',
          id: 4,
          name: 'hero',
          ...HERO_SHORT,
          throttleKey: `alert:${item.coin}`,
          spec: { type: 'dots', label: `${item.coin} NOW`, value: price ? fmtPrice(price) : '-' },
        },
        card(`${item.title}\n${item.body}`, { tall: true }),
        footer(hint),
      ],
      menu,
    }
  }
  if (item.kind === 'message') {
    const title = item.chat === item.from ? item.chat : `${item.from} · ${item.chat}`
    const tags = item.coins.length ? `Mentions ${item.coins.join(' ')}` : ''
    if (item.draft) {
      // Read, then write: the message, and under it a reply ready to go with one tap.
      return {
        name: 'message',
        boxes: [
          ...header(title.slice(0, 34), right, 4),
          { ...card(short(glassText(item.text), 90), { tall: true, y: 44 }), h: 74 },
          {
            kind: 'text',
            id: 5,
            name: 'draft',
            x: 16,
            y: 126,
            w: 544,
            h: 118,
            padding: 10,
            border: { width: 2, color: 15, radius: 10 },
            color: 4,
            content: `${item.draft.ai ? 'AI DRAFT' : 'DRAFT'}${tags ? `  ·  ${tags}` : ''}\n${short(glassText(item.draft.text), 100)}`,
          },
          footer('tap: send draft  ·  menu: speak or quick reply  ·  swipe: next'),
        ],
        menu,
      }
    }
    return {
      name: 'message',
      boxes: [
        ...header(title.slice(0, 34), right, 4),
        { ...card(short(glassText(item.text), 120), { tall: true, y: 50 }), h: 150 },
        {
          kind: 'text',
          id: 5,
          name: 'tags',
          x: 16,
          y: 206,
          w: 544,
          h: 38,
          padding: 5,
          color: 3,
          content: tags || (item.replyable ? '' : 'Channel post'),
        },
        footer(hint),
      ],
      menu,
    }
  }
  return {
    name: 'note',
    boxes: [
      ...header(`FROM · ${item.from.slice(0, 30)}`, right, 4),
      { ...card(short(glassText(item.text), 140), { tall: true, y: 50 }), h: 186 },
      footer(hint),
    ],
    menu,
  }
}

/** A voice reply ready to go to Telegram: SEND or NO. */
export function replyConfirmLayout(
  to: string,
  chat: string | undefined,
  text: string,
  yes: boolean,
  secondsLeft: number,
): Layout {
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
    name: 'reply',
    boxes: [
      ...header(`Reply to ${to.slice(0, 30)}`, `${secondsLeft}s`, 4),
      card(`"${text.slice(0, 100)}"`, { tall: true, y: 54 }),
      button(5, 'yes', 16, 'SEND', yes),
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
        content: short(chat ?? 'Telegram', 17),
      },
      footer('tap: choose  ·  swipe: switch  ·  double-tap: cancel'),
    ],
    menu: [mi(MenuAction.Cancel, '○', 'Cancel reply')],
  }
}

/** Rule-based summary of the linked chat and watched channels. */
/**
 * Digest as a list with detail (native style): the newest posts of the linked chat and
 * watched channels, swipe to move, the selected one in full below.
 */
/** Identity of a digest entry, for the read marks. */
export const digestKey = (it: { at: number; from: string; text: string }) =>
  `${it.at}:${it.from}:${it.text.slice(0, 24)}`

/** ● unread, ○ read: an entry is read once it was the selected one. */
export function digestLayout(
  d: DigestResponse | undefined,
  now: number,
  selected = 0,
  isRead: (key: string) => boolean = () => false,
): Layout {
  if (!d || !d.latest.length) {
    return {
      name: 'digest',
      boxes: [
        ...header(d?.coin ? `NEWS · ${d.coin}` : 'DIGEST', d ? `last ${d.hours} h` : '', 4),
        card(
          d
            ? d.coin
              ? `Nothing about ${d.coin} in your chats and channels.`
              : 'Quiet. Nothing from your chats or channels.'
            : '○  Reading your chats and channels…',
          { tall: true },
        ),
        footer('tap: back'),
      ],
      menu: [mi(MenuAction.Markets, '←', 'Back to markets')],
    }
  }
  const items = d.latest
  const sel = Math.min(selected, items.length - 1)
  // Three rows, the selected one kept in view.
  const first = Math.min(Math.max(0, sel - 1), Math.max(0, items.length - 3))
  const rows: TextBox[] = items.slice(first, first + 3).map((it, k) => {
    const on = first + k === sel
    const flag = it.coins.length ? `  ${it.coins.join(' ')}` : ''
    return {
      kind: 'text',
      id: 3 + k,
      name: `row${k}`,
      x: 16,
      y: 42 + k * 40,
      w: 544,
      h: 38,
      padding: 2,
      border: on ? { width: 2, color: 15, radius: 8 } : undefined,
      color: on ? 4 : 2,
      content: short(
        `${isRead(digestKey(it)) ? '○' : '●'}  ${ago(now - it.at).padEnd(4)} ${it.from}${flag}  ·  ${glassText(it.text)}`,
        56,
      ),
    }
  })
  const it = items[sel]
  const coins = d.coins.length ? `  ·  ${d.coins.map(c => `${c.coin} ${c.count}`).join(' ')}` : ''
  return {
    name: 'digest',
    boxes: [
      ...header(
        d.coin
          ? `NEWS · ${d.coin} · ${d.total} in ${d.hours} h`
          : `DIGEST · ${d.total} in ${d.hours} h${coins}`,
        pager(sel, items.length),
        4,
      ),
      ...rows,
      {
        ...card(short(`${it.chat}: ${glassText(it.text)}`, 150), { tall: true, id: 7 }),
        name: 'detail',
        y: 166,
        h: 80,
      },
      footer('swipe: next  ·  tap: back'),
    ],
    menu: [mi(MenuAction.Markets, '←', 'Back to markets')],
  }
}

export function pairLayout(
  code: string | undefined,
  bot: string | undefined,
  secondsLeft: number,
  demo = false,
): Layout {
  const mm = Math.floor(secondsLeft / 60)
  const ss = String(secondsLeft % 60).padStart(2, '0')
  return {
    name: 'pair',
    boxes: [
      ...header('LINK TELEGRAM', code ? `${mm}:${ss}` : '', 4),
      {
        kind: 'image',
        id: 4,
        name: 'hero',
        ...HERO_SHORT,
        spec: { type: 'dots', label: 'PAIRING CODE', value: code ?? '------' },
      },
      card(
        !code
          ? 'Getting a code…'
          : demo
            ? `Demo mode, no bot: send /start ${code} in the\nsimulated chat on the phone page.`
            : `Send to ${bot ? `@${bot}` : 'your bot'} in Telegram:\n/start ${code}`,
        { tall: true },
      ),
      footer('double-tap: back'),
    ],
    menu: [mi(MenuAction.Markets, '←', 'Back to markets')],
  }
}
