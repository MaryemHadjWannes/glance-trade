// Speech-to-text: G2 microphone PCM (s16le, 16 kHz, mono) → WAV → Whisper.
// Works with any OpenAI-compatible /audio/transcriptions endpoint (Groq, OpenAI, self-hosted).

export const SAMPLE_RATE = 16_000
/** 100 ms of 16-bit mono audio: shorter clips are treated as silence. */
export const MIN_PCM_BYTES = 3_200
/** 15 s cap: commands are short, this bounds cost and upload size. */
export const MAX_PCM_BYTES = SAMPLE_RATE * 2 * 15

export type SttConfig = { apiKey: string; baseUrl: string; model: string }

/** Example phrases per language: they steer Whisper toward trading words and coin names. */
const VOCABULARY_PROMPT = {
  en: 'Trading commands: close half my ETH, close BTC, long 0.1 ETH, short 200 dollars of SOL, stop at breakeven, news ETH, share, HYPE.',
  fr: 'Commandes de trading : ferme la moitié de mon ETH, achète 0,1 ETH, vends 200 dollars de SOL, stop au point mort, actus ETH, partage, HYPE.',
} as const

export type VoiceLanguage = keyof typeof VOCABULARY_PROMPT
export const isVoiceLanguage = (v: unknown): v is VoiceLanguage =>
  typeof v === 'string' && v in VOCABULARY_PROMPT

export function pcmToWav(
  pcm: Uint8Array,
  sampleRate = SAMPLE_RATE,
  channels = 1,
  bitsPerSample = 16,
): Uint8Array<ArrayBuffer> {
  const header = new DataView(new ArrayBuffer(44))
  const writeAscii = (offset: number, s: string) =>
    [...s].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)))
  const blockAlign = (channels * bitsPerSample) / 8

  writeAscii(0, 'RIFF')
  header.setUint32(4, 36 + pcm.byteLength, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  header.setUint32(16, 16, true) // fmt chunk size
  header.setUint16(20, 1, true) // PCM
  header.setUint16(22, channels, true)
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * blockAlign, true)
  header.setUint16(32, blockAlign, true)
  header.setUint16(34, bitsPerSample, true)
  writeAscii(36, 'data')
  header.setUint32(40, pcm.byteLength, true)

  const wav = new Uint8Array(new ArrayBuffer(44 + pcm.byteLength))
  wav.set(new Uint8Array(header.buffer), 0)
  wav.set(pcm, 44)
  return wav
}

export async function transcribe(
  pcm: Uint8Array,
  cfg: SttConfig,
  fetchImpl: typeof fetch = fetch,
  language: VoiceLanguage = 'en',
): Promise<string> {
  const form = new FormData()
  form.append('file', new Blob([pcmToWav(pcm)], { type: 'audio/wav' }), 'speech.wav')
  form.append('model', cfg.model)
  form.append('language', language)
  form.append('prompt', VOCABULARY_PROMPT[language])

  const res = await fetchImpl(`${cfg.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    body: form,
  })
  if (!res.ok) throw new Error(`Speech-to-text failed (${res.status})`)
  const body = (await res.json()) as { text?: string }
  return (body.text ?? '').trim()
}
