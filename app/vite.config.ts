import path from 'path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { offline } from './build/offline.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), offline()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  // Always the same port: the browser keeps separate data for each address.
  server: { port: 5180, strictPort: true },
  preview: { port: 5180, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
})
