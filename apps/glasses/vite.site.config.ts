// The hosted demo site: the jury page at / and the phone companion at /phone/.
// Both run the API in the page (VITE_DEMO=1 from .env.demo). Assets come from scripts/site-assets.mjs.
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const here = import.meta.dirname

export default defineConfig({
  root: resolve(here, 'site'),
  envDir: here,
  mode: 'demo',
  publicDir: resolve(here, 'site/public'),
  server: { fs: { allow: [resolve(here, '../..')] } },
  build: {
    target: 'es2022',
    outDir: resolve(here, 'dist-site'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(here, 'site/index.html'),
        phone: resolve(here, 'site/phone/index.html'),
      },
    },
  },
})
