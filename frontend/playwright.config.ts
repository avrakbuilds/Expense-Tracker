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
  webServer: [
    {
      command:
        'dotnet run --project ../backend/ExpenseTracker.Api --no-launch-profile',
      url: 'https://localhost:7283/health/ready',
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      timeout: 60_000,
      // Own ports and database, so a running app and its data are left alone.
      env: {
        ASPNETCORE_ENVIRONMENT: 'Development',
        ASPNETCORE_URLS: 'https://localhost:7283',
        ConnectionStrings__Default:
          process.env.ET_E2E_SQL ??
          'Server=(localdb)\\MSSQLLocalDB;Database=ExpenseTracker_E2E;Trusted_Connection=True',
        // Every test registers its own user, which would hit the per-address limit.
        RateLimits__AuthPerMinute: '1000',
      },
    },
    {
      command: 'npm run build && npx vite preview --port 5174',
      url: 'http://localhost:5174',
      reuseExistingServer: false,
      env: { API_URL: 'https://localhost:7283' },
    },
  ],
})
