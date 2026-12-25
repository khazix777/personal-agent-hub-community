import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: '../.cache/playwright-results',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5183',
    serviceWorkers: 'block',
    launchOptions: { executablePath: process.env.HUB_CHROMIUM }
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --port 5183',
    url: 'http://127.0.0.1:5183',
    env: { HUB_API_PORT: '8775' },
    reuseExistingServer: false
  }
})
