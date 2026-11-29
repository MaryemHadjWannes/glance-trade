// Public Telegram channels, read through their public web preview (https://t.me/s/<name>).
//
// A bot only receives posts from channels where it is an admin, so news channels
// you merely follow are read from the same public page a browser shows. Read-only,
// at most once every few minutes per channel, latest posts only.

/** Public crypto news channels offered by /news (one tap to watch). /watch checks each one live. */
export const SUGGESTED_CHANNELS = ['WatcherGuru', 'cointelegraph', 'whale_alert_io', 'binance_announcements']

/** Followed automatically when a chat is linked. */
export const DEFAULT_CHANNELS = ['WatcherGuru', 'whale_alert_io']

export type ChannelPost = { id: number; text: string; at: number }
export type ChannelPreview = { title: string; posts: ChannelPost[] }

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  apos: "'",
  nbsp: ' ',
}

function decode(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (ENTITIES[e]) return ENTITIES[e]
      if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16))
      if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)))
      return m
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

/**
 * One readable line for the glasses: no links, no emoji (the G2 font has none),
 * no signature line ("@WatcherGuru"), whitespace collapsed.
 */
export function cleanPost(text: string): string {
  return text
    .split('\n')
    .map(line =>
      line
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
        .trim(),
    )
    .filter(line => line && !/^@\w+$/.test(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Parses the preview page: each post is a `tgme_widget_message` block with
 * `data-post="<channel>/<id>"`, a `tgme_widget_message_text` body and a `<time datetime>`.
 * Posts without text (photos only) are skipped. Oldest first.
 */
export function parseChannelPreview(html: string): ChannelPreview {
  const title = decode(/<meta property="og:title" content="([^"]*)"/.exec(html)?.[1] ?? '')
  const posts: ChannelPost[] = []
  const blocks = html.split(/(?=<div class="tgme_widget_message_wrap)/)
  for (const block of blocks) {
    const id = /data-post="[^"/]+\/(\d+)"/.exec(block)?.[1]
    const body = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1]
    if (!id || !body) continue
    const text = cleanPost(decode(body))
    if (!text) continue
    const at = Date.parse(/<time[^>]*datetime="([^"]+)"/.exec(block)?.[1] ?? '') || 0
    posts.push({ id: Number(id), text, at })
  }
  return { title, posts: posts.sort((a, b) => a.id - b.id) }
}

/** Fetches and parses a public channel. Undefined if the channel has no public preview. */
export async function readChannel(
  name: string,
  fetcher: typeof fetch = fetch,
): Promise<ChannelPreview | undefined> {
  if (!/^[a-z][a-z0-9_]{3,31}$/i.test(name)) return undefined
  try {
    const res = await fetcher(`https://t.me/s/${name}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; HyperliquidGlance/1.0)' },
      redirect: 'manual',
    })
    if (!res.ok) return undefined
    const preview = parseChannelPreview(await res.text())
    return preview.posts.length ? preview : undefined
  } catch {
    return undefined
  }
}
