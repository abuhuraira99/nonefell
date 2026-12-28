import { defineConfig } from '@playwright/test';

/** The main ways through the product, in a real browser, against the demo. */
export default defineConfig({
  testDir: 'apps/web/browser',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5207', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'npm run demo',
    env: { PORT: '5207' },
    url: 'http://localhost:5207/api/state',
    timeout: 240_000,
    reuseExistingServer: false,
  },
});
