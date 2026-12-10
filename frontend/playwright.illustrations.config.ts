import { defineConfig, devices } from '@playwright/test'

/**
 * Illustrations de maisons : banc d'essai statique servi par Vite, sans API ni base de données.
 * npx playwright test -c playwright.illustrations.config.ts
 */
export default defineConfig({
  testDir: './e2e/illustrations',
  testMatch: '*.spec.ts',
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:5181', locale: 'fr-FR' },
  projects: [
    { name: 'ordinateur', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'tablette', use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npx vite --port 5181 --strictPort',
    url: 'http://localhost:5181/src/test/illustrations/index.html',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
