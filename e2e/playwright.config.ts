import { defineConfig, devices } from '@playwright/test'
import {
  API_PORT,
  API_URL,
  BACKEND_DIR,
  BACKEND_ENV,
  FRONTEND_DIR,
  RULES_CONFIG_CACHE,
  SPA_PORT,
  SPA_URL,
} from './support/env'

/**
 * The end-to-end suite (ASSESSMENTS.md D-51): a real browser against the real SPA, Vite proxy, Laravel
 * API, SQLite database, database queue and laravel.log. Both servers are started here, on their own ports
 * and with their own database, so a developer's running app is never touched.
 *
 * One worker, in file order: every test shares one database, and an order placed by one test changes a
 * customer's order count, and so their loyalty, for the next. Tests that depend on that state reseed first.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: SPA_URL,
    locale: 'en-US',
    // The order page formats placed_at in the browser's time zone (D-48).
    timezoneId: 'UTC',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // A fresh, seeded database on every run, then the API. --no-reload matters: without it, `serve`
      // drops DB_DATABASE from its child process, and the server would use the developer's database.
      // A config cache left by an interrupted run is removed first, so every run starts on config/*.php.
      command: `rm -f '${RULES_CONFIG_CACHE}' && php artisan migrate:fresh --seed --force && php artisan serve --no-reload --host=127.0.0.1 --port=${API_PORT}`,
      cwd: BACKEND_DIR,
      env: { ...BACKEND_ENV, APP_CONFIG_CACHE: RULES_CONFIG_CACHE },
      url: `${API_URL}/up`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      // --bypass-lock: Vite 8 refuses a second dev server for one project, and a developer may already be
      // running theirs on 5173. This one has its own port and its own API, so the two never meet.
      command: `npm run dev -- --port ${SPA_PORT} --strictPort --bypass-lock`,
      cwd: FRONTEND_DIR,
      env: { API_PROXY_TARGET: API_URL },
      url: SPA_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
})
