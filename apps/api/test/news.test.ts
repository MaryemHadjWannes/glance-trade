import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cleanPost, parseChannelPreview, readChannel } from '../src/telegram/news'
import { postTime, previewHtml } from './channel-page'

describe('public channel preview', () => {
  test('parses title, ids, text (entities, line breaks, links) and dates; skips photo-only posts', () => {
    const html = previewHtml('Crypto &amp; News', [
      { id: 12, text: '<b>JUST IN:</b> $ETH ETF inflows &gt; $1B<br/>Details <a href="x">here</a>' },
      { id: 11, text: 'BTC at &#8364;90k high &#128640;' },
    ])
    const p = parseChannelPreview(html)
    assert.equal(p.title, 'Crypto & News')
    assert.deepEqual(
      p.posts.map(x => [x.id, x.text]),
      [
        [11, 'BTC at €90k high'],
        [12, 'JUST IN: $ETH ETF inflows > $1B Details here'],
      ],
    )
    assert.equal(p.posts[0].at, Date.parse(postTime(11)))
  })

  test('readChannel: only valid names, undefined on errors or empty pages', async () => {
    const ok = (async () => new Response(previewHtml('N', [{ id: 1, text: 'hi' }]))) as typeof fetch
    assert.equal((await readChannel('validname', ok))?.posts.length, 1)
    assert.equal(await readChannel('bad name', ok), undefined)
    const empty = (async () => new Response('<html></html>')) as typeof fetch
    assert.equal(await readChannel('validname', empty), undefined)
    const down = (async () => {
      throw new Error('offline')
    }) as typeof fetch
    assert.equal(await readChannel('validname', down), undefined)
  })

  test('cleanPost: one line, no links, emoji or signature', () => {
    assert.equal(
      cleanPost(
        'JUST IN: OpenAI Chief Scientist calls to limit AI development.\n\n📰 https://watcherguru.com\n@WatcherGuru',
      ),
      'JUST IN: OpenAI Chief Scientist calls to limit AI development.',
    )
    assert.equal(cleanPost('🚨 🚨 BTC 100k 🚀'), 'BTC 100k')
  })
})
