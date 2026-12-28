import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pagesFolder, serve } from './server.ts';

const port = Number(process.env['PORT'] ?? 5203);
const base = process.env['BASE_URL'];
const running = await serve({
  folder: resolve(process.env['DATA_DIR'] ?? '.data'),
  port,
  host: process.env['HOST'] ?? '127.0.0.1',
  ...(base ? { base } : {}),
  ...(existsSync(pagesFolder) ? { pages: pagesFolder } : {}),
  trustProxy: process.env['TRUST_PROXY'] === '1',
  keepDays: Number(process.env['KEEP_DAYS'] ?? 60),
});

console.log(`Nonefell is open at ${running.base}`);
if (!running.stores.desk.one('SELECT 1 FROM people'))
  console.log(`First visit: ${running.base}/app/  Setup code: ${running.setupCode}`);

let timer: NodeJS.Timeout;
const again = (): void => {
  void running
    .round()
    .catch((e: unknown) => console.error(`a round failed: ${(e as Error).name}`))
    .finally(() => (timer = setTimeout(again, 15_000)));
};
again();

const stop = (): void => {
  clearTimeout(timer);
  void running.stop().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
