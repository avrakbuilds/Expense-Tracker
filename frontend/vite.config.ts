import path from 'path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: {
    port: 5173,
    strictPort: true,
    // secure: false accepts the local development certificate.
    proxy: {
      '/api': {
        target: process.env.API_URL ?? 'https://localhost:7282',
        secure: false,
      },
    },
  },
  test: { include: ['src/**/*.test.ts'] },
})
