// Microphone for the browser (no glasses connected): 16 kHz mono PCM16, the format the glasses send.
// With scriptedVoice (browser demo) or without permission it sends silence: the demo voice turns
// are scripted on the API side, so the flow still runs end to end.

const RATE = 16_000
const FRAME_MS = 100

export class BrowserMic {
  private ctx?: AudioContext
  private stream?: MediaStream
  private node?: ScriptProcessorNode
  private silence?: ReturnType<typeof setInterval>

  constructor(
    private readonly onPcm: (pcm: Uint8Array) => void,
    private readonly scriptedVoice: boolean,
  ) {}

  async start(): Promise<void> {
    this.stop()
    if (!this.scriptedVoice && navigator.mediaDevices?.getUserMedia) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
        this.ctx = new AudioContext({ sampleRate: RATE })
        const source = this.ctx.createMediaStreamSource(this.stream)
        this.node = this.ctx.createScriptProcessor(2048, 1, 1)
        this.node.onaudioprocess = e => this.onPcm(toPcm16(e.inputBuffer.getChannelData(0)))
        source.connect(this.node)
        this.node.connect(this.ctx.destination)
        return
      } catch {
        this.stop() // no permission: silence below
      }
    }
    const frame = new Uint8Array((RATE * 2 * FRAME_MS) / 1000)
    this.silence = setInterval(() => this.onPcm(frame), FRAME_MS)
  }

  stop(): void {
    if (this.silence) clearInterval(this.silence)
    this.silence = undefined
    this.node?.disconnect()
    this.node = undefined
    this.stream?.getTracks().forEach(t => t.stop())
    this.stream = undefined
    void this.ctx?.close()
    this.ctx = undefined
  }
}

function toPcm16(samples: Float32Array): Uint8Array {
  const out = new DataView(new ArrayBuffer(samples.length * 2))
  samples.forEach((s, i) => out.setInt16(i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true))
  return new Uint8Array(out.buffer)
}
