// Entry point: wires the Even Hub bridge (display, touchpads, R1 ring, microphone)
// and the companion page to the Controller.
import { AudioInputSource, waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { api, devTelegram, useLocalApi } from './api/client'
import { Companion, type PadInput } from './companion/companion'
import { config } from './config'
import { renderShareCard } from './display/share-card'
import { Controller, type Store } from './core/controller'
import { GlassesRenderer } from './display/renderer'
import { BrowserMic } from './platform/browser-mic'
import { decode } from './platform/events'

const store: Store = {
  get: key => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      // Storage can be unavailable in some WebViews; hints then show again next launch.
    }
  },
}

type Bridge = Awaited<ReturnType<typeof waitForEvenAppBridge>>
/** Filled once the bridge is ready; the companion page works before that. */
const device: { bridge?: Bridge; glasses?: GlassesRenderer } = {}

const companion = new Companion(document.querySelector<HTMLElement>('#app')!, {
  onCommand: text => void controller.handleCommand(text),
  onSelect: coin => {
    controller.select(coin)
    if (controller.state) companion.renderState(controller.state, controller.selectedCoin)
  },
  onResetPaper: demo => {
    api
      .resetPaper(demo)
      .then(r => {
        companion.log(r.ok ? 'order' : 'error', r.message)
        return controller.refresh()
      })
      .catch(err => companion.log('error', `Paper account: ${(err as Error).message}`))
  },
  onPair: () => {
    api
      .pair()
      .then(p => companion.showPairCode(p.code, p.botUsername, p.demo))
      .catch(err => companion.log('error', `Telegram: ${(err as Error).message}`))
  },
  onSimulate: body => {
    devTelegram
      .send(body)
      .then(({ messages }) => {
        companion.renderSimulator(messages)
        return controller.refresh() // a proposal or alert shows on the glasses right away
      })
      .catch(err => companion.log('error', `Simulator: ${(err as Error).message}`))
  },
})

/** Demo mode only: the API exposes a simulated Telegram chat. Checked once; a real bot turns it off. */
let simulatorAvailable = true
async function syncSimulator(): Promise<void> {
  if (!simulatorAvailable) return
  try {
    companion.renderSimulator((await devTelegram.messages()).messages)
  } catch {
    simulatorAvailable = false
    companion.renderSimulator(undefined)
  }
}

/** Hosted browser demo (VITE_DEMO=1): the API runs in this page, with demo data and scripted voice. */
const DEMO = import.meta.env.VITE_DEMO === '1'
if (DEMO) {
  const local = await import('./demo/local')
  useLocalApi(local.localApi, local.DEMO_TOKEN)
}

/** No glasses connected (a plain browser, the hosted demo): the page's touchpad and the browser mic. */
let browser = false
const browserMic = new BrowserMic(pcm => controller.onPcm(pcm), DEMO)

let lastScreen = ''
const controller = new Controller({
  api,
  store,
  render: layout => {
    void companion.renderMirror(layout)
    device.glasses?.render(layout)
    // Dev builds: the screen name in the console, so scripts/screens.mjs knows where it is.
    if (import.meta.env.DEV && layout.name !== lastScreen) {
      lastScreen = layout.name
      // eslint-disable-next-line no-console -- dev-only signal read by the screenshot script
      console.info(`[screen] ${lastScreen}`)
    }
  },
  mic: on => {
    if (browser) void (on ? browserMic.start() : browserMic.stop())
    // Glasses capture requires the startup page to exist (it does before any input).
    else
      void (on
        ? device.bridge?.audioControl(true, AudioInputSource.Glasses)
        : device.bridge?.audioControl(false))
    companion.setLink(on ? 'listening' : 'ok', on ? 'Listening' : 'Live')
  },
  log: (kind, text) => companion.log(kind, text),
  onState: state => {
    companion.renderState(state, controller.selectedCoin)
    companion.setLink('ok', 'Live')
  },
  onTelegram: (status, inbox) => companion.renderTelegram(status, inbox),
  shareCard: renderShareCard,
})

controller.draw() // companion mirror shows "Connecting…" immediately

const bridge = await waitForEvenAppBridge()
device.bridge = bridge
device.glasses = new GlassesRenderer(bridge, message => {
  console.error(message)
  // Opened in a plain browser: no glasses to start. The page becomes the glasses, with a touchpad.
  if (message.startsWith('createStartUpPageContainer')) useBrowserControls()
  else companion.log('error', message)
})

function useBrowserControls(): void {
  if (browser) return
  browser = true
  // Nothing to start on: the mirror and the touchpad are the glasses now.
  device.glasses?.suspend()
  device.glasses = undefined
  companion.enableControls(onPad)
  companion.log(
    'info',
    DEMO
      ? 'Browser demo: use the touchpad under the glasses. Each voice turn says the next demo phrase.'
      : 'No glasses connected: use the touchpad under the glasses',
  )
}

function onPad(input: PadInput): void {
  companion.setClosed(false)
  switch (input.type) {
    case 'tap':
      controller.onTap()
      break
    case 'swipe':
      controller.onSwipe(input.dir)
      break
    case 'menuOpen':
      controller.onMenuOpen()
      break
    case 'menu':
      controller.onMenu(input.id)
      break
    case 'menuClose':
      controller.draw()
      break
    case 'double':
      if (controller.onDoubleTap() === 'exit') companion.setClosed(true)
      break
  }
  if (controller.state) companion.renderState(controller.state, controller.selectedCoin)
}
controller.draw() // first page on the glasses: never a black screen

await controller.refresh()
if (controller.error) companion.setLink('error', 'Offline')
await syncSimulator()

// ---- timers ----
const poll = setInterval(async () => {
  if (!controller.pollable) return
  await controller.refresh()
  void syncSimulator()
  companion.setLink(controller.error ? 'error' : 'ok', controller.error ? 'Offline' : 'Live')
}, config.pollMs)
const clock = setInterval(() => controller.tick(), 1_000)

// ---- lifecycle ----
let stopped = false
function stop(): void {
  if (stopped) return
  stopped = true
  device.glasses?.suspend()
  clearInterval(poll)
  clearInterval(clock)
  void device.bridge?.audioControl(false)
  unsubscribe()
}

// Phone locked / app backgrounded: mic capture stops with the WebView; refresh on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) controller.onHidden()
  else void controller.refresh()
})
window.addEventListener('beforeunload', stop)

// ---- input ----
const unsubscribe = bridge.onEvenHubEvent(event => {
  for (const input of decode(event)) {
    // Any interaction after an exit prompt means the user stayed: show the page again.
    if (input.type !== 'audio' && input.type !== 'exit' && input.type !== 'doubleTap') {
      device.glasses?.resume()
      companion.setClosed(false)
    }

    switch (input.type) {
      case 'audio':
        controller.onPcm(input.pcm)
        break
      case 'menu':
        controller.onMenu(input.id)
        break
      case 'tap':
        controller.onTap()
        break
      case 'swipe':
        controller.onSwipe(input.dir)
        break
      case 'longPress':
        controller.onLongPress()
        break
      case 'longPressRelease':
        controller.onLongPressRelease()
        break
      case 'overlayOpened':
        controller.onMenuOpen()
        break
      case 'overlayClosed':
        controller.draw()
        break
      case 'doubleTap':
        // Root page: the OS shows its exit confirmation (exitMode 1, required by Even Hub).
        if (controller.onDoubleTap() === 'exit') {
          device.glasses?.suspend()
          companion.setClosed(true)
          void device.bridge?.shutDownPageContainer(1)
        }
        break
      case 'exit':
        stop()
        break
    }
  }
  if (controller.state) companion.renderState(controller.state, controller.selectedCoin)
})
