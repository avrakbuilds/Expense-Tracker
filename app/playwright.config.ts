import { defineConfig, devices } from '@playwright/test'

// PW_CHANNEL=msedge uses an installed browser instead of Playwright's own download.
const channel = process.env.PW_CHANNEL

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: 4,
  use: { baseURL: 'http://localhost:5174', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel } },
  ],
  webServer: {
    // The built app, because offline use and the security policy exist only there.
    command: 'npm run build && npx vite preview --port 5174',
    url: 'http://localhost:5174',
    reuseExistingServer: false,
  },
})
