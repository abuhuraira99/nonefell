import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Promise_ } from '../packages/engine/src/index.ts';
import type { End } from '../packages/connectors/src/index.ts';
import { Rng } from '../packages/world/src/index.ts';
import { Stores } from '../packages/service/src/store.ts';
import { Vault } from '../packages/service/src/vault.ts';
import { look, type Watcher } from '../packages/service/src/watch.ts';
import { serve } from '../packages/service/src/server.ts';

/**
 * How long does one flow with 100,000 records a day take?
 *
 *   node scripts/speed.ts [records per day]
 *
 * One day is played in rounds of one minute. Reading over a network is left
 * out: this measures what Nonefell itself needs.
 */
const PER_DAY = Number(process.argv[2] ?? 100_000);
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1);
const rng = new Rng(11);
const orders = Array.from({ length: PER_DAY }, (_, i) => ({
  id: `o${i}`,
  at: T0 + Math.floor((i / PER_DAY) * DAY),
  lost: rng.chance(0.0005),
  lag: rng.int(1_000, 40_000),
}));
const clock = { now: T0 };
const rowOf = (i: number): Record<string, unknown> => ({
  number: `#${i}`,
  email: `p${i}@example.com`,
  total: (i % 900) + 0.5,
  channel: i % 3 ? 'web' : 'app',
  status: 'paid',
  country: 'GB',
  customer: { first: 'A', last: `B${i}` },
  item: `Item ${i % 40}`,
  quantity: 1 + (i % 3),
});

function endFor(kind: 'start' | 'far'): End {
  const list =
    kind === 'start'
      ? orders.map((o) => ({ id: o.id, at: o.at, i: Number(o.id.slice(1)) }))
      : orders
          .filter((o) => !o.lost)
          .map((o) => ({ id: `r${o.id}`, at: o.at + o.lag, i: Number(o.id.slice(1)) }))
          .sort((a, b) => a.at - b.at);
  const first = (t: number): number => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.at < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return {
    id: kind,
    name: kind,
    settings: [],
    tried: 'stand-in',
    readOnly: '',
    settleMs: 0,
    protection: () => ({ kind: 'none', words: '' }),
    list: (_s, ask, { since, cursor }) => {
      const from = cursor ? Number(cursor) : first(since);
      const to = Math.min(from + 1_000, first(ask.now()));
      const rows = list.slice(from, to).map((x) => ({
        id: x.id,
        at: x.at,
        row:
          kind === 'start'
            ? rowOf(x.i)
            : { Order: `#${x.i}`, Email: `p${x.i}@example.com`, Total: (x.i % 900) + 0.5 },
      }));
      return Promise.resolve(
        to < first(ask.now()) ? { rows, cursor: String(to) } : { rows, readThrough: ask.now() },
      );
    },
  };
}

const folder = mkdtempSync(join(tmpdir(), 'nonefell-speed-'));
const vault = new Vault(randomBytes(32));
const stores = new Stores(folder, vault);
const client = stores.addClient('Speed', 'UTC');
const store = stores.client(client);
const promise: Promise_ = {
  noun: { one: 'order', many: 'orders' },
  when: [],
  withinMs: 60_000,
  graceMs: 300_000,
  to: [
    {
      end: 'far',
      noun: { one: 'row', many: 'rows' },
      count: 1,
      identity: { from: 'number', to: 'Order' },
      same: [
        { from: 'total', to: 'Total' },
        { from: 'email', to: 'Email' },
      ],
      filled: ['Email'],
    },
  ],
};
for (const id of ['start', 'far'])
  store.db.run(
    'INSERT INTO ends (id, kind, name, settings, created) VALUES (?, ?, ?, ?, ?)',
    id,
    id,
    id,
    store.lock({}),
    T0,
  );
store.db.run(
  "INSERT INTO flows (id, name, source, promise, follow_from, created) VALUES ('f', 'Fast', 'start', ?, ?, ?)",
  JSON.stringify(promise),
  T0,
  T0,
);
const watcher: Watcher = {
  ends: new Map([
    ['start', endFor('start')],
    ['far', endFor('far')],
  ]),
  ask: { fetch, now: () => clock.now },
};

const rounds: number[] = [];
// The first 23 hours are read in steps of an hour. The last one is played minute by minute and timed,
// because the day is fullest then and every round is at its slowest.
const FILLED = 23 * 60;
for (let m = 60; m <= FILLED; m += 60) {
  clock.now = T0 + m * 60_000;
  await look(store, 'f', watcher);
}
for (let m = FILLED + 1; m <= 1_446; m += 1) {
  clock.now = T0 + m * 60_000;
  const t = performance.now();
  await look(store, 'f', watcher);
  rounds.push(performance.now() - t);
}
const states = store.db.all<{ state: string; n: number }>(
  'SELECT state, count(*) AS n FROM departures GROUP BY state',
);
store.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
const size = statSync(join(folder, 'clients', `${client}.db`)).size;
stores.close();

// The page for that day, asked over HTTP as the browser does.
const running = await serve({ folder, port: 5209, vault, now: () => clock.now, setupCode: 'x' });
const setup = await fetch('http://127.0.0.1:5209/api/setup', {
  method: 'POST',
  body: JSON.stringify({
    code: 'x',
    email: 'a@example.com',
    name: 'A',
    password: 'a long enough password',
  }),
});
const cookie = setup.headers.get('set-cookie')!.split(';')[0]!;
const page: number[] = [];
let bytes = 0;
for (let i = 0; i < 9; i += 1) {
  const t = performance.now();
  const r = await fetch(
    `http://127.0.0.1:5209/api/c/${client}/flows/f?from=${T0}&until=${clock.now}`,
    { headers: { cookie } },
  );
  bytes = (await r.arrayBuffer()).byteLength;
  page.push(performance.now() - t);
}
await running.stop();
rmSync(folder, { recursive: true, force: true });

const at = (list: number[], q: number): number =>
  [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)]!;
const lost = orders.filter((o) => o.lost).length;
const found = states.find((s) => s.state === 'missing')?.n ?? 0;
const text = `# Speed

Measured with \`node scripts/speed.ts ${PER_DAY}\` on ${cpus()[0]!.model.trim()}, ${Math.round(totalmem() / 1e9)} GB of memory, Windows, Node ${process.versions.node}. Other programs were running.

One flow, ${PER_DAY.toLocaleString('en-US')} records in one day, one destination, two compared fields. The first 23 hours are filled in quickly. The last hour is played in rounds of one minute and timed, because the day is fullest then. Time spent waiting for a network isn't included.

| | |
| --- | ---: |
| One round of a minute, typical | ${Math.round(at(rounds, 0.5))} ms |
| One round, slowest of ${rounds.length.toLocaleString('en-US')} | ${Math.round(at(rounds, 1))} ms |
| Share of one processor core | ${((at(rounds, 0.5) / 60_000) * 100).toFixed(2)}% |
| Database after the day | ${(size / 1e6).toFixed(0)} MB |
| Answer for the page of that day, typical | ${Math.round(at(page, 0.5))} ms, ${Math.round(bytes / 1000)} KB |
| Records planted as lost, and found | ${lost}, ${found} |
| Healthy records called lost | ${Math.max(0, found - lost)} |
`;
writeFileSync('docs/measured/speed.md', text);
console.log(text, states);
