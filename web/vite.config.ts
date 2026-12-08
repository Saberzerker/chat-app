import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Same-origin /api, like the live site, so login cookies behave the same.
const proxy = { '/api': 'http://localhost:8080' }

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { proxy },
  test: { environment: 'jsdom', setupFiles: './src/setupTests.ts' },
})
