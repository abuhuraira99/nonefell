import { defineConfig } from '@playwright/test';

/** The main ways through the product, in a real browser, against the demo. PORT lets two halves run side by side. */
const port = process.env['PORT'] ?? '5207';
const base = `http://localhost:${port}`;

export default defineConfig({
  testDir: 'apps/web/browser',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: base, viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'node packages/service/src/demo/start.ts',
    env: { PORT: port },
    url: `${base}/api/state`,
    timeout: 240_000,
    reuseExistingServer: false,
  },
});
