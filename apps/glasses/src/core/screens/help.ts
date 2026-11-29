// Help: the gesture guide and the trading words.
import { GLOSSARY } from '@hl-glance/shared'
import type { Layout } from '../../display/layout'
import { card, footer, header, MenuAction, mi, pager } from './common'

/** One step of the gesture guide: a drawing of the touchpad and what the gesture does. */
export const GUIDE = [
  { gesture: 'tap', title: 'Tap  ·  speak', sub: 'In the market list: open it' },
  { gesture: 'swipe', title: 'Swipe  ·  browse', sub: 'Views and markets' },
  { gesture: 'menu', title: 'Tap, then hold  ·  menu', sub: 'Everything else' },
  { gesture: 'double', title: 'Double-tap  ·  back', sub: 'Closes the app from home' },
] as const

export function guideLayout(step: number): Layout {
  const g = GUIDE[Math.min(step, GUIDE.length - 1)]
  const last = step >= GUIDE.length - 1
  return {
    name: 'guide',
    boxes: [
      ...header('GESTURES', pager(step, GUIDE.length), 4),
      {
        kind: 'image',
        id: 4,
        name: 'gesture',
        x: 144,
        y: 44,
        w: 288,
        h: 100,
        spec: { type: 'gesture', gesture: g.gesture },
      },
      {
        kind: 'text',
        id: 3,
        name: 'title',
        x: 150,
        y: 152,
        w: 410,
        h: 40,
        padding: 4,
        color: 4,
        content: g.title,
      },
      {
        kind: 'text',
        id: 5,
        name: 'sub',
        x: 150,
        y: 192,
        w: 410,
        h: 40,
        padding: 4,
        color: 2,
        content: g.sub,
      },
      footer(last ? 'tap: start' : 'tap: next  ·  double-tap: skip'),
    ],
    menu: [mi(MenuAction.Words, '≡', 'Words explained'), mi(MenuAction.Markets, '←', 'Skip')],
  }
}

/** One trading word per page, in plain English. */
export function wordsLayout(i: number): Layout {
  const t = GLOSSARY[Math.min(Math.max(0, i), GLOSSARY.length - 1)]
  return {
    name: 'words',
    boxes: [
      ...header('WORDS', pager(i, GLOSSARY.length), 4),
      {
        kind: 'text',
        id: 3,
        name: 'term',
        x: 16,
        y: 46,
        w: 544,
        h: 40,
        padding: 4,
        color: 4,
        content: `◆  ${t.title}`,
      },
      { ...card(t.text, { tall: true, y: 92 }), id: 5, name: 'meaning', h: 120, padding: 12 },
      footer('swipe: next word  ·  double-tap: back'),
    ],
    menu: [mi(MenuAction.Markets, '←', 'Back to markets')],
  }
}
