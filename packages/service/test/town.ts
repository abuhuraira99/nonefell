import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Town } from '../src/demo/town.ts';
import { serve, type Running } from '../src/server.ts';
import { Vault } from '../src/vault.ts';

export { NOW, Town } from '../src/demo/town.ts';
type Json = Record<string, unknown>;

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
  const start = async (tries: number): Promise<Running> => {
    port += 1;
    try {
      return await serve({
        folder,
        port,
        vault,
        now: () => town.clock.now,
        fetch: town.fetch,
        setupCode: 'letmein',
        wait: async (ms) => void (town.clock.now += ms),
      });
    } catch (e) {
      // Another test may sit on this port.
      if (tries === 0 || (e as { code?: string }).code !== 'EADDRINUSE') throw e;
      return start(tries - 1);
    }
  };
  const running = await start(20);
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
