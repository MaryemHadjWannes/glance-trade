// A stand-in for the chat model, for the browser demo and offline captures only.
// It reads the same prompt the real model gets (the message and the position facts) and
// answers with one line, in English or French. The deployed app uses Groq instead.

const FR = /\b(toujours|est|faible|tu|vous|encore|position|ferme|quoi|comment)\b|[éèàç]/i

type Fact = { coin: string; side?: string; entry?: string; pct?: string; stop?: string }

/** "ETH: long 0.1 from 3,374, now 3,413, +1.2%, stop 3,374" → its parts. */
function parseFacts(line: string | undefined): Fact[] {
  if (!line?.startsWith('Trader positions:')) return []
  return line
    .replace(/^Trader positions:\s*/, '')
    .split(';')
    .map(part => {
      const [coin, rest = ''] = part.trim().split(/:\s*/, 2)
      if (/no open position/.test(rest)) return { coin }
      return {
        coin,
        side: /\b(long|short)\b/.exec(rest)?.[1],
        entry: /from ([\d,.]+)/.exec(rest)?.[1],
        pct: /([+-][\d.]+%)/.exec(rest)?.[1],
        stop: /stop ([\d,.]+)/.exec(rest)?.[1],
      }
    })
}

/** One reply line for the prompt the drafter sends (system rules are implied). */
export function demoModelReply(user: string): string {
  const [messageLine, factsLine] = user.split('\n')
  const text = messageLine.replace(/^Message from [^:]+:\s*/, '')
  const from = /^Message from ([^:]+):/.exec(messageLine)?.[1]?.split(' ')[0] ?? ''
  const fr = FR.test(text)
  const held = parseFacts(factsLine).find(f => f.side)
  const missing = parseFacts(factsLine).find(f => !f.side)

  if (held) {
    const pct = held.pct ?? ''
    if (fr) {
      const side = held.side === 'long' ? 'long' : 'short'
      return held.stop
        ? `Toujours ${side} sur ${held.coin} (${pct.replace('.', ',')}), mon stop est à ${held.stop.replace(',', ' ')}.`
        : `Toujours ${side} sur ${held.coin} (${pct.replace('.', ',')}), pas encore de stop.`
    }
    return held.stop
      ? `Still ${held.side} ${held.coin}, ${pct} with my stop at ${held.stop}, so the risk is covered.`
      : `Still ${held.side} ${held.coin} and ${pct}, no stop yet. I'll keep an eye on it.`
  }
  if (missing)
    return fr
      ? `Pas de position ${missing.coin} pour l'instant.`
      : `No ${missing.coin} position on my side right now.`
  return fr
    ? `Merci ${from}, je regarde et je reviens vers toi.`
    : `Thanks ${from}, I'll check and get back to you.`
}

/** A fetch that answers OpenAI-style /chat/completions with the stand-in. */
export async function demoModelFetch(req: Request): Promise<Response> {
  const body = (await req.json()) as { messages?: { role: string; content: string }[] }
  const user = body.messages?.find(m => m.role === 'user')?.content ?? ''
  return Response.json({ choices: [{ message: { role: 'assistant', content: demoModelReply(user) } }] })
}
