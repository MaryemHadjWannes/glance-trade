import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    // Dev only: the API runs locally on :8787 (npm run dev:api).
    proxy: { '/api': 'http://localhost:8787' },
  },
  build: { target: 'es2022' },
})
