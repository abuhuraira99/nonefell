import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  makeWeek,
  orderFlow,
  outside,
  Rng,
  runFlow,
  type Trouble,
  type Week,
} from '@nonefell/world';
import { serve, type Running } from '../src/server.ts';
import { Vault } from '../src/vault.ts';

type Json = Record<string, unknown>;
export const NOW = Date.UTC(2026, 11, 28, 9);
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/**
 * A small town behind a pretend network: a shop, an invoice service, a sheet,
 * a mail service and an n8n, all holding one invented week.
 */
export class Town {
  readonly week: Week;
  readonly clock = { now: NOW };
  /** Set to make the network misbehave. */
  mood:
    | ((
        url: URL,
        init: RequestInit,
      ) =>
        | Response
        | Promise<Response>
        | 'drop-before'
        | 'drop-after'
        | 'cut-after'
        | 'swallow'
        | undefined)
    | undefined;
  readonly calls: { url: string; method: string }[] = [];
  private readonly keys = new Map<string, string>();
  constructor(trouble: Trouble, seed = 3, size: { runs?: number; lost?: number } = {}) {
    this.week = makeWeek(seed, { now: NOW, trouble, ...size });
  }

  readonly fetch: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    this.calls.push({ url: url.href, method: init.method ?? 'GET' });
    const mood = this.mood?.(url, init);
    if (mood === 'drop-before') throw new Error('ECONNRESET');
    if (mood instanceof Response || mood instanceof Promise) return mood;
    // The message arrived, the line went dead, and the work is done later or never.
    if (mood === 'swallow') throw new Error('ECONNRESET');
    const answer = this.serve(url, init);
    if (mood === 'cut-after') throw this.onCut();
    if (mood === 'drop-after') throw new Error('ECONNRESET');
    return answer;
  };

  onCut: () => Error = () => new Error('cut');

  apply(url: URL, init: RequestInit): void {
    this.serve(url, init);
  }

  private serve(url: URL, init: RequestInit): Response {
    const auth = new Headers(init.headers);
    if (url.host === 'n8n.example') {
      if (auth.get('x-n8n-api-key') !== 'n8n-secret-key') return json({}, 401);
      return this.n8n(url);
    }
    const place = {
      'shop.example': 'orders',
      'ledger.example': 'invoices',
      'sheet.example': 'sheet',
      'mail.example': 'mail',
    }[url.host] as 'orders' | 'invoices' | 'sheet' | 'mail' | undefined;
    if (!place) return json({}, 404);
    const field = { orders: 'number', invoices: 'order', sheet: 'Order', mail: 'order' }[place];
    if (init.method === 'POST') {
      if (auth.get('authorization') !== `Bearer write-${place}`) return json({}, 403);
      const body = JSON.parse(String(init.body)) as Json;
      const key = auth.get('idempotency-key');
      if (key && this.keys.has(key))
        return json({
          id: this.keys.get(key),
          ...(place === 'invoices' ? { invoice: this.keys.get(key) } : {}),
        });
      const row =
        place === 'mail'
          ? { ...body, order: /#\d+/.exec(String(body['subject']))?.[0] }
          : place === 'invoices'
            ? { invoice: `INV-${30_000 + this.week.ends.invoices.length}`, ...body }
            : body;
      const id = this.week.ends.add(place as 'invoices', row, this.clock.now);
      if (key) this.keys.set(key, String((row as Json)['invoice'] ?? id));
      return json({ id, ...(place === 'invoices' ? { invoice: (row as Json)['invoice'] } : {}) });
    }
    if (auth.get('authorization') !== `Bearer read-${place}`) return json({}, 401);
    const rows = place === 'orders' ? this.week.orders : this.week.ends[place];
    const wanted = url.searchParams.get(field);
    const since = Date.parse(url.searchParams.get('since') ?? '1970-01-01');
    return json({
      items: rows
        .filter(
          (r) =>
            r.at >= since && r.at <= this.clock.now && (wanted === null || r.row[field] === wanted),
        )
        .map((r) => ({ id: r.id, created_at: new Date(r.at).toISOString(), ...r.row })),
    });
  }

  private n8n(url: URL): Response {
    const now = this.week.versions.at(-1)!;
    const flow = {
      ...now.file,
      id: 'wf1',
      activeVersionId: now.id,
      updatedAt: new Date(now.at).toISOString(),
      active: true,
    };
    if (url.pathname === '/api/v1/workflows') return json({ data: [flow], nextCursor: null });
    if (url.pathname === '/api/v1/workflows/wf1') return json(flow);
    if (url.pathname === '/api/v1/executions') {
      const from = Number(url.searchParams.get('cursor') ?? 0);
      const all = [...this.week.executions].reverse();
      return json({
        data: all.slice(from, from + 50),
        nextCursor: from + 50 < all.length ? String(from + 50) : null,
      });
    }
    const id = url.pathname.split('/').pop();
    const e = this.week.executions.find((x) => String(x.id) === id);
    return e ? json(e) : json({}, 404);
  }

  /** One more healthy order, for tests that go on after the week. */
  order(at: number, more: Json = {}): void {
    const n = 9_000 + this.week.orders.length;
    const row: Json = {
      number: `#${n}`,
      created_at: new Date(at).toISOString(),
      status: 'paid',
      email: `late${n}@example.com`,
      customer: { name: 'Late One', first: 'Late', email: `late${n}@example.com` },
      country: 'GB',
      sku: 'XX-1',
      item: 'Thing',
      quantity: 1,
      delivery: 'courier',
      total: 12.5,
      ...more,
    };
    (this.week.orders as { id: string; at: number; row: Json }[]).push({ id: String(n), at, row });
    const { execution } = runFlow(
      orderFlow({ trouble: 'new-form', edited: false, shop: 'x', greeting: 'Hi', version: 'v15' }),
      [{ body: row }],
      at + 500,
      String(90_000 + n),
      outside(this.week.ends, new Rng(n)),
    );
    (this.week.executions as unknown[]).push(execution);
  }
}

export interface Desk {
  readonly town: Town;
  readonly running: Running;
  readonly folder: string;
  readonly url: string;
  ask<T = Json>(
    method: string,
    path: string,
    body?: unknown,
    as?: string,
  ): Promise<{ status: number; body: T; cookie: string | undefined }>;
  cookie: string;
  close(): Promise<void>;
}

let port = 5230 + Math.floor(Math.random() * 300);

export async function openDesk(
  town: Town,
  folder = mkdtempSync(join(tmpdir(), 'nonefell-')),
  vault = new Vault(randomBytes(32)),
): Promise<Desk> {
  port += 1;
  const running = await serve({
    folder,
    port,
    vault,
    now: () => town.clock.now,
    fetch: town.fetch,
    setupCode: 'letmein',
    wait: async (ms) => void (town.clock.now += ms),
  });
  const url = `http://127.0.0.1:${port}`;
  const desk: Desk = {
    town,
    running,
    folder,
    url,
    cookie: '',
    async ask(method, path, body, as) {
      const cookie = as ?? desk.cookie;
      const r = await fetch(`${url}/${path}`, {
        method,
        headers: {
          ...(cookie ? { cookie: `nf=${cookie}` } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return {
        status: r.status,
        body: (await r.json()) as never,
        cookie: /nf=([\w-]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1],
      };
    },
    async close() {
      await running.stop();
      rmSync(folder, { recursive: true, force: true });
    },
  };
  return desk;
}

export const OWNER = {
  email: 'owner@example.com',
  name: 'Owner',
  password: 'a long enough password',
};
const place = (host: string, search: string, write?: string): Json => ({
  url: `https://${host}/list`,
  key: `read-${{ 'shop.example': 'orders', 'ledger.example': 'invoices', 'sheet.example': 'sheet', 'mail.example': 'mail' }[host]}`,
  since: 'since',
  search,
  ...(write ? { writeKey: write } : {}),
});

/** Connects everything and starts following. Returns the IDs. */
export async function connectAll(
  desk: Desk,
  options: { write?: boolean; name?: string; keep?: string[] } = {},
): Promise<{
  client: string;
  flow: string;
  ends: Record<'orders' | 'invoices' | 'sheet' | 'mail', string>;
  sentence: string;
  keepable: string[];
}> {
  const { body: made } = await desk.ask<{ id: string }>('POST', 'api/clients', {
    name: options.name ?? 'Fern & Tallow',
    zone: 'Europe/London',
  });
  const c = `api/c/${made.id}`;
  const add = async (kind: string, name: string, settings: Json): Promise<string> => {
    const r = await desk.ask<{ id: string; error?: string }>('POST', `${c}/ends`, {
      kind,
      name,
      settings,
    });
    if (r.status !== 200) throw new Error(r.body.error);
    return r.body.id;
  };
  const w = (p: string): string | undefined => (options.write ? `write-${p}` : undefined);
  const ends = {
    orders: await add('json-api', 'Shop orders', place('shop.example', 'number')),
    invoices: await add('json-api', 'Ledger', {
      ...place('ledger.example', 'order', w('invoices')),
      repeatHeader: 'Idempotency-Key',
    }),
    sheet: await add('json-api', 'Orders sheet', place('sheet.example', 'Order', w('sheet'))),
    mail: await add('json-api', 'Mail log', {
      ...place('mail.example', 'order', w('mail')),
      repeatHeader: 'Idempotency-Key',
    }),
  };
  const platform = await desk.ask<{ id: string }>('POST', `${c}/platforms`, {
    kind: 'n8n',
    settings: { url: 'https://n8n.example', key: 'n8n-secret-key' },
  });
  const base = { platform: platform.body.id, platformFlow: 'wf1', source: ends.orders };
  const draft = await desk.ask<{
    promise: Json;
    targets: Json;
    sentence: { text: string }[];
    keepable: string[];
    error?: string;
  }>('POST', `${c}/draft`, {
    ...base,
    one: 'order',
    many: 'orders',
    to: [
      { end: ends.invoices, one: 'invoice', many: 'invoices' },
      { end: ends.sheet, one: 'row', many: 'rows' },
      { end: ends.mail, one: 'email', many: 'emails' },
    ],
  });
  if (draft.status !== 200) throw new Error(draft.body.error);
  const flow = await desk.ask<{ id: string; error?: string }>('POST', `${c}/flows`, {
    ...base,
    name: 'Orders',
    promise: draft.body.promise,
    targets: draft.body.targets,
    keep: options.keep ?? [],
  });
  if (flow.status !== 200) throw new Error(flow.body.error);
  return {
    client: made.id,
    flow: flow.body.id,
    ends,
    sentence: draft.body.sentence.map((p) => p.text).join(''),
    keepable: draft.body.keepable,
  };
}
