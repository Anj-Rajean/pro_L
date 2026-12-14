import { defineConfig, devices } from '@playwright/test'

/**
 * E2E contre l'application réelle : API FastAPI + PostgreSQL + Mailpit (docker compose).
 * Les serveurs sont démarrés par Playwright s'ils ne tournent pas déjà.
 * Ne jamais pointer ces tests vers un environnement de production.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173'
const browsers = (process.env.E2E_BROWSERS ?? 'chromium').split(',')

export default defineConfig({
  testDir: './e2e',
  // Banc d'essai sans API : voir playwright.illustrations.config.ts.
  testIgnore: 'illustrations/**',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    locale: 'fr-FR',
    timezoneId: 'Indian/Antananarivo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ].filter((p) => browsers.includes(p.name)),
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          // La limitation de débit est couverte par les tests backend ; elle gênerait ici les inscriptions répétées.
          command: '.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000',
          cwd: '../backend',
          // L'API de test ne doit pas utiliser les identifiants SMTP du développeur.
          env: {
            RATE_LIMIT_ENABLED: 'false',
            EMAIL_BACKEND: 'smtp',
            SMTP_HOST: '127.0.0.1',
            SMTP_PORT: process.env.MAILPIT_SMTP_PORT ?? '1025',
            SMTP_USERNAME: '',
            SMTP_PASSWORD: '',
            SMTP_STARTTLS: 'false',
            SMTP_USE_SSL: 'false',
          },
          url: 'http://127.0.0.1:8000/api/v1/health',
          reuseExistingServer: true,
          timeout: 60_000,
        },
        {
          command: 'npm run dev -- --port 5173 --strictPort',
          url: baseURL,
          reuseExistingServer: true,
          timeout: 60_000,
        },
      ],
})
