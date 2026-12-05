import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests against the real API and a fresh SQLite database.
 *
 *   npx playwright install chromium     (once; or set PW_CHANNEL=msedge / chrome to use an installed browser)
 *   npm run e2e
 *
 * The API is started with `dotnet run` on :5299 and Vite on :5199 (proxying /api to it). Set E2E_DOTNET_ARGS
 * (e.g. "--artifacts-path C:/temp/ldc-e2e") when another API process locks the default build output.
 */
const API_PORT = 5299
const WEB_PORT = 5199
const db = join(tmpdir(), 'ldc-practice-lab-e2e.db')


export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 950 },
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 950 }, channel: process.env.PW_CHANNEL || undefined } }],
  webServer: [
    {
      command: `dotnet run --project ../backend/src/LdcApp.Api --no-launch-profile ${process.env.E2E_DOTNET_ARGS ?? ''} -- --urls http://localhost:${API_PORT}`,
      url: `http://localhost:${API_PORT}/api/auth/csrf`,
      timeout: 240_000,
      reuseExistingServer: false,
      env: {
        ASPNETCORE_ENVIRONMENT: 'Development',
        Database__Provider: 'Sqlite',
        ConnectionStrings__Sqlite: `Data Source=${db}`,
        Database__MigrateOnStartup: 'true',
        // Must match E2E_ADMIN in e2e/helpers.ts.
        Admin__Email: 'admin@e2e.test',
        Admin__Password: 'e2e-admin-pass1',
        RateLimits__AuthPerMinute: '1000',
      },
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort --bypass-lock`, // a developer may have their own dev server running
      url: `http://localhost:${WEB_PORT}/`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: { LDC_API_URL: `http://localhost:${API_PORT}` },
    },
  ],
})
