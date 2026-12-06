import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests of the production build, served the way GitHub Pages serves it: under /ldc-practice-lab/, with
 * 404.html answering deep links (scripts/serve-pages.mjs). No server-side code is involved.
 *
 *   npx playwright install chromium     (once; or set PW_CHANNEL=msedge / chrome to use an installed browser)
 *   npm run e2e
 */
const PORT = 4199
export const BASE_PATH = '/ldc-practice-lab/'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}${BASE_PATH}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 950 },
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 950 }, channel: process.env.PW_CHANNEL || undefined } }],
  webServer: {
    command: `npx vite build --logLevel warn && node scripts/serve-pages.mjs dist ${PORT} ${BASE_PATH}`,
    url: `http://localhost:${PORT}${BASE_PATH}`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: { VITE_BASE: BASE_PATH, MSYS_NO_PATHCONV: '1' },
  },
})
