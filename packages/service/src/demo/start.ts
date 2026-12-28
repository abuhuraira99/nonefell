import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Trouble } from '@nonefell/world';
import { pagesFolder, serve } from '../server.ts';
import { Vault } from '../vault.ts';
import { Town } from './town.ts';

/**
 * The real service, with invented shops behind a pretend network. Nothing in
 * here reaches the internet, and nothing is kept after it stops.
 *
 *   npm run demo
 */
type Json = Record<string, unknown>;
const port = Number(process.env['PORT'] ?? 5203);
const now = Date.now();
const PEOPLE: {
  client: string;
  flows: readonly {
    name: string;
    tag: string;
    trouble: Trouble;
    seed: number;
    runs: number;
    lost: number;
    mended?: boolean;
    /** Everything is back, and nobody has changed the step yet. */
    still?: boolean;
  }[];
}[] = [
  {
    client: 'Fern & Tallow',
    flows: [
      {
        name: 'Orders to invoice, sheet and email',
        tag: '-a',
        trouble: 'new-form',
        seed: 1,
        runs: 200,
        lost: 7,
      },
      {
        name: 'Trade orders',
        tag: '-b',
        trouble: 'refused',
        seed: 5,
        runs: 90,
        lost: 5,
        mended: true,
        still: true,
      },
    ],
  },
  {
    client: 'Moss Lane Bikes',
    flows: [
      {
        name: 'Web shop orders',
        tag: '-c',
        trouble: 'edited-condition',
        seed: 9,
        runs: 160,
        lost: 12,
      },
    ],
  },
  {
    client: 'Little Oven',
    flows: [
      {
        name: 'Bakery orders',
        tag: '-d',
        trouble: 'nothing-found',
        seed: 14,
        runs: 240,
        lost: 4,
        mended: true,
      },
      {
        name: 'Course bookings',
        tag: '-e',
        trouble: 'new-delivery',
        seed: 21,
        runs: 60,
        lost: 3,
        mended: true,
      },
    ],
  },
];

/** `CLIENTS=30 npm run demo` shows what it is like to look after many. */
const many = Math.max(0, Number(process.env['CLIENTS'] ?? 0) - PEOPLE.length);
const TROUBLES = [
  'new-form',
  'edited-condition',
  'refused',
  'nothing-found',
  'new-delivery',
] as const;
const NAMES = [
  'Alder',
  'Birch',
  'Cedar',
  'Dune',
  'Elm',
  'Flint',
  'Grove',
  'Harbour',
  'Iris',
  'Juniper',
];
const KINDS = ['Supplies', 'Books', 'Coffee', 'Outdoor', 'Ceramics'];
for (let i = 0; i < many; i += 1)
  PEOPLE.push({
    client: `${NAMES[i % NAMES.length]} ${KINDS[Math.floor(i / NAMES.length) % KINDS.length]}`,
    flows: [
      {
        name: 'Shop orders',
        tag: `-m${i}`,
        trouble: TROUBLES[i % TROUBLES.length]!,
        seed: 100 + i,
        runs: 120,
        lost: 3,
        mended: i % 6 !== 0,
        still: i % 6 === 1,
      },
    ],
  });

const towns = PEOPLE.flatMap((p) =>
  p.flows.map((f) => new Town(f.trouble, f.seed, { runs: f.runs, lost: f.lost, now, tag: f.tag })),
);
const net: typeof fetch = async (input, init) => {
  const host = new URL(String(input)).host;
  const town = towns.find((t) => host.endsWith(`${t.tag}.example`));
  if (!town) throw new Error('There is no such place in the demo');
  town.clock.now = Date.now();
  // A little time, so that the page behaves as it would in life.
  await new Promise((r) => setTimeout(r, init?.method === 'POST' ? 380 : 25));
  return town.fetch(input, init);
};
const running = await serve({
  folder: mkdtempSync(join(tmpdir(), 'nonefell-demo-')),
  port,
  vault: new Vault(randomBytes(32)),
  fetch: net,
  setupCode: 'demo',
  manners: { gapMs: 0, perDay: Infinity },
  ...(existsSync(pagesFolder) ? { pages: pagesFolder } : {}),
});

let cookie = '';
const ask = async <T = Json>(method: string, path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  const answer = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(`${path}: ${answer.error}`);
  return answer;
};
await ask('POST', 'setup', {
  code: 'demo',
  email: 'demo@example.com',
  name: 'Demo',
  password: 'demo password 123',
});
const townOf = new Map(PEOPLE.flatMap((p) => p.flows).map((f, i) => [f, towns[i]!]));
async function add(p: (typeof PEOPLE)[number]): Promise<void> {
  const { id } = await ask<{ id: string }>('POST', 'clients', {
    name: p.client,
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  const c = `c/${id}`;
  for (const f of p.flows) {
    const town = townOf.get(f)!;
    const place = async (
      host: string,
      name: string,
      search: string,
      key: string,
      more: Json = {},
    ): Promise<string> =>
      (
        await ask<{ id: string }>('POST', `${c}/ends`, {
          kind: 'json-api',
          name,
          settings: {
            url: `https://${host}${f.tag}.example/list`,
            key: `read-${key}`,
            since: 'since',
            search,
            ...(key === 'orders' ? {} : { writeKey: `write-${key}` }),
            ...more,
          },
        })
      ).id;
    const second = f === p.flows[0] ? '' : `, ${f.name.toLowerCase()}`;
    const orders = await place('shop', `${p.client} shop${second}`, 'number', 'orders');
    const invoices = await place('ledger', `Ledger${second}`, 'order', 'invoices', {
      repeatHeader: 'Idempotency-Key',
    });
    const sheet = await place('sheet', `Orders sheet${second}`, 'Order', 'sheet');
    const mail = await place('mail', `Mail log${second}`, 'order', 'mail', {
      repeatHeader: 'Idempotency-Key',
    });
    const platform = (
      await ask<{ id: string }>('POST', `${c}/platforms`, {
        kind: 'n8n',
        name: 'n8n',
        settings: { url: `https://n8n${f.tag}.example`, key: 'n8n-secret-key' },
      })
    ).id;
    const base = { platform, platformFlow: 'wf1', source: orders };
    const draft = await ask<{ promise: Json; targets: Json; keepable: string[] }>(
      'POST',
      `${c}/draft`,
      {
        ...base,
        one: 'order',
        many: 'orders',
        to: [
          { end: invoices, one: 'invoice', many: 'invoices' },
          { end: sheet, one: 'row', many: 'rows' },
          { end: mail, one: 'email', many: 'emails' },
        ],
      },
    );
    const { id: flow } = await ask<{ id: string }>('POST', `${c}/flows`, {
      ...base,
      name: f.name,
      promise: draft.promise,
      targets: draft.targets,
      keep: ['number', ...draft.keepable],
    });
    await ask('POST', `${c}/flows/${flow}/look`, {});
    if (f.mended) {
      const { incidents } = await ask<{ incidents: { id: string }[] }>('GET', `${c}/flows/${flow}`);
      await ask('POST', `${c}/flows/${flow}/approve`, {
        records: town.week.answer.lost,
        incident: incidents[0]!.id,
      });
      await Promise.all(running.jobs);
      await ask('POST', `${c}/flows/${flow}/look`, {});
      if (!f.still)
        await ask('POST', `${c}/flows/${flow}/verdict/${incidents[0]!.id}`, { verdict: 'mended' });
    }
  }
}
const line = [...PEOPLE];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let p = line.shift(); p; p = line.shift()) await add(p);
  }),
);
console.log(
  `The demo is open at ${running.base}/app/  Sign in with demo@example.com and "demo password 123".`,
);
const again = (): void => void running.round().finally(() => setTimeout(again, 15_000));
again();
process.on('SIGINT', () => void running.stop().then(() => process.exit(0)));
process.on('SIGTERM', () => void running.stop().then(() => process.exit(0)));
