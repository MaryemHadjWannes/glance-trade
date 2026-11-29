// Copies what the demo site serves as files: screenshots, the logo, the icon and the demo package.
// Run after `npm run pack:demo`; the output folder is generated (git-ignored).
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'apps/glasses/site/public')
const ehpk = join(root, 'apps/glasses/glance-trade-demo.ehpk')

if (!existsSync(ehpk)) {
  console.error('Missing apps/glasses/glance-trade-demo.ehpk: run `npm run pack:demo` first.')
  process.exit(1)
}
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'download'), { recursive: true })
cpSync(join(root, 'docs/screens'), join(out, 'screens'), { recursive: true })
cpSync(join(root, 'docs/telegram'), join(out, 'telegram'), { recursive: true })
cpSync(join(root, 'docs/logo.svg'), join(out, 'logo.svg'))
cpSync(join(root, 'docs/simulator.png'), join(out, 'simulator.png'))
cpSync(join(root, 'apps/glasses/public/icon.png'), join(out, 'icon.png'))
cpSync(ehpk, join(out, 'download/glance-trade-demo.ehpk'))
console.log('Site assets ready in apps/glasses/site/public')
