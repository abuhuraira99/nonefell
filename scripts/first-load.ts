/**
 * How long until a first visit is usable on a slow line with an empty cache?
 *
 *   npm run build -w @nonefell/web && npx vite preview --config apps/web/vite.config.ts --port 5202
 *   node scripts/first-load.ts
 */
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const HOME = process.argv[2] ?? 'http://localhost:5202';
const TIMES = 5;
const LINE = {
  offline: false,
  latency: 150,
  downloadThroughput: 1e6 / 8,
  uploadThroughput: 1e6 / 8,
};
const PAGES = [
  { path: '/', ready: '.press:not([disabled])', words: 'First page, until the button works' },
  { path: '/check/', ready: 'h1', words: 'Weak spots' },
  { path: '/how/', ready: 'h1', words: 'How it works' },
];

const browser = await chromium.launch();
const rows: string[] = [];
for (const { path, ready, words } of PAGES) {
  const times: number[] = [];
  let bytes = 0;
  for (let i = 0; i < TIMES; i += 1) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const wire = await context.newCDPSession(page);
    await wire.send('Network.enable');
    await wire.send('Network.emulateNetworkConditions', LINE);
    await wire.send('Emulation.setCPUThrottlingRate', { rate: 2 });
    bytes = 0;
    wire.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
    const start = Date.now();
    await page.goto(HOME + path, { waitUntil: 'commit' });
    await page.waitForSelector(ready);
    times.push(Date.now() - start);
    await page.waitForLoadState('networkidle');
    await context.close();
  }
  times.sort((a, b) => a - b);
  const s = (ms: number): string => (ms / 1000).toFixed(1);
  rows.push(
    `| ${words} | ${s(times[TIMES >> 1]!)} s | ${s(times.at(-1)!)} s | ${Math.round(bytes / 1024)} KB |`,
  );
  console.log(rows.at(-1));
}
await browser.close();
writeFileSync(
  'docs/measured/first-load.md',
  `# First load on a slow line

Line of 1 Mbit/s with 150 ms delay, empty cache, processor slowed to half. ${TIMES} visits to each page, served from this computer, so the distance to a real server isn't in it.

| Page | Middle visit | Slowest visit | Sent |
| --- | --- | --- | --- |
${rows.join('\n')}

Repeat it with \`node scripts/first-load.ts\`.
`,
);
