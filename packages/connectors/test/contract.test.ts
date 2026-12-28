import { beforeEach, describe, expect, it } from 'vitest';
import {
  allEnds,
  polite,
  readCsv,
  Trouble,
  type Ask,
  type End,
  type SendAnswer,
} from '../src/index.ts';
import type { Open } from '../src/ends/postgres.ts';
import {
  airtableService,
  hubspotService,
  jsonService,
  postgresService,
  sheetsService,
  shopifyService,
  type StandIn,
} from './stand-ins.ts';

const T0 = Date.UTC(2026, 11, 1);
const MIN = 60_000;
const never: Open = () => Promise.reject(new Error('no database'));

const services: [string, () => StandIn | Promise<StandIn>][] = [
  ['json-api', jsonService],
  ['google-sheets', sheetsService],
  ['hubspot', hubspotService],
  ['airtable', airtableService],
  ['shopify', shopifyService],
  ['postgres', postgresService],
];

async function readAll(end: End, s: StandIn, ask: Ask, since: number) {
  const rows = [];
  let cursor: string | undefined;
  let pages = 0;
  for (;;) {
    const page = await end.list(s.settings, ask, { since, ...(cursor ? { cursor } : {}) });
    rows.push(...page.rows);
    pages += 1;
    if (!page.cursor) {
      expect(page.readThrough).toBeGreaterThan(0);
      return { rows, pages, whole: page.whole === true };
    }
    // An unfinished reading must never claim to have seen everything.
    expect(page.readThrough).toBeUndefined();
    cursor = page.cursor;
    if (pages > 50) throw new Error('it never ends');
  }
}

describe.each(services)('%s keeps the contract', (id, make) => {
  let s: StandIn;
  let end: End;
  let ask: Ask;
  beforeEach(async () => {
    s = await make();
    end = allEnds(s.open ?? never).get(id)!;
    ask = { fetch: s.fetch, now: () => T0 + 500 * MIN };
    await s.put(Array.from({ length: 120 }, (_, i) => ({ at: T0 + i * MIN, row: s.make(i + 1) })));
  });

  it('reads every row, across pages', async () => {
    const { rows } = await readAll(end, s, ask, 0);
    // A row at the border of two pages may come twice. It is stored by its ID. None may be missed.
    expect(rows.length).toBeLessThan(126);
    expect(new Set(rows.map((r) => r.id)).size).toBe(120);
    expect(rows[4]!.at).toBeCloseTo(T0 + 4 * MIN, -2);
  });

  it('reads only what is new when it can', async () => {
    const { rows, whole } = await readAll(end, s, ask, T0 + 100 * MIN);
    if (whole) expect(rows).toHaveLength(120);
    else expect(rows.length).toBeGreaterThanOrEqual(19);
    if (!whole) expect(rows.length).toBeLessThan(25);
  });

  it('names a refused key, a pause, a dead line and a sign-in page, and leaks nothing', async () => {
    if (id === 'postgres') {
      const refused = await end
        .list({ ...s.settings, address: 'postgres://reader:wrong@db/x' }, ask, { since: 0 })
        .catch((e: unknown) => e as Trouble);
      expect(refused).toMatchObject({ kind: 'login' });
      expect((refused as Trouble).message).not.toContain('wrong');
      return;
    }
    const answers: [Trouble['kind'], () => Promise<Response>][] = [
      [
        'login',
        async () => new Response('{"message":"jane@example.com may not"}', { status: 401 }),
      ],
      ['limit', async () => new Response('{}', { status: 429, headers: { 'retry-after': '7' } })],
      ['down', () => Promise.reject(new Error('ECONNRESET'))],
      ['login', async () => new Response('<!doctype html><html>Sign in</html>')],
    ];
    for (const [kind, answer] of answers) {
      const t = await end
        .list(s.settings, { ...ask, fetch: answer }, { since: 0 })
        .catch((e: unknown) => e as Trouble);
      expect(t).toBeInstanceOf(Trouble);
      // The token exchange for Sheets may already be answered from memory.
      expect((t as Trouble).kind).toBe(kind);
      for (const secret of [...s.secrets, 'jane@'])
        expect((t as Trouble).message).not.toContain(secret);
      if (kind === 'limit') expect((t as Trouble).retryAt).toBe(ask.now() + 7_000);
    }
  });

  it('finds one record by its ID, and says when it is not there', async () => {
    if (!end.find) return;
    const wanted = String(s.make(33)[s.idField]);
    const found = await end.find(s.settings, ask, s.idField, wanted);
    expect((found?.row as Record<string, unknown>)[s.idField]).toBe(wanted);
    expect(await end.find(s.settings, ask, s.idField, 'not there')).toBeNull();
  });

  it('puts a record in once, even when it is sent twice', async () => {
    if (!s.writes) {
      expect(end.send).toBeUndefined();
      expect(end.protection(s.settings).kind).toBe('none');
      return;
    }
    const body = s.make(999);
    const value = String(body[s.idField]);
    const request = { body, key: 'same-key', identity: { field: s.idField, value } };
    expect((await end.send!(s.settings, ask, request)).ok).toBe(true);
    if (end.protection(s.settings).kind === 'native')
      expect((await end.send!(s.settings, ask, request)).ok).toBe(true);
    else expect(await end.find!(s.settings, ask, s.idField, value)).not.toBeNull();
    expect(await s.count(s.idField, value)).toBe(1);
  });

  it('tells a clear no from an unknown', async () => {
    if (!s.writes || id === 'postgres') return;
    const request = { body: s.make(998), key: 'k', identity: null };
    const passing =
      (answer: Response): typeof fetch =>
      async (input, init) =>
        init?.method === 'GET' ||
        init?.method === undefined ||
        /oauth2|\/search/.test(String(input))
          ? s.fetch(input, init)
          : answer;
    const no = (await end.send!(
      s.settings,
      { ...ask, fetch: passing(new Response('{}', { status: 422 })) },
      request,
    )) as SendAnswer;
    expect(no.ok).toBe(false);
    await expect(
      end.send!(
        s.settings,
        { ...ask, fetch: passing(new Response('{}', { status: 502 })) },
        request,
      ),
    ).rejects.toBeInstanceOf(Trouble);
  });
});

describe('manners', () => {
  it('spaces calls out, stops when asked, and keeps to a daily budget', async () => {
    let now = 1_000_000_000_000;
    const at: number[] = [];
    let n = 0;
    const real = (async () => {
      at.push(now);
      n += 1;
      return new Response('{}', n === 3 ? { status: 429, headers: { 'retry-after': '20' } } : {});
    }) as unknown as typeof fetch;
    const f = polite(
      real,
      () => now,
      async (ms) => void (now += ms),
      { 'x.example': { gapMs: 500, perDay: 5 } },
    );
    await Promise.all([1, 2, 3, 4, 5].map(() => f('https://x.example/a')));
    expect(at.map((t) => t - at[0]!)).toEqual([0, 500, 1000, 21_000, 21_500]);
    await expect(f('https://x.example/a')).rejects.toThrow(/budget/);
    now += 86_400_000;
    await expect(f('https://x.example/a')).resolves.toBeInstanceOf(Response);
  });
});

describe('tables from files', () => {
  it('reads quotes, line breaks, semicolons and a leading mark', () => {
    expect(
      readCsv('\uFEFFOrder;Name;Note\r\n1;"Anna; B.";"line one\nline ""two"""\r\n\r\n2;Bo;\r\n'),
    ).toEqual([
      { Order: '1', Name: 'Anna; B.', Note: 'line one\nline "two"' },
      { Order: '2', Name: 'Bo', Note: '' },
    ]);
    expect(() => readCsv('hello')).toThrow(/table/);
  });
});
