import { generateKeyPairSync } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import type { Database, Open } from '../src/ends/postgres.ts';
import type { Json, Settings } from '../src/index.ts';

/** Small copies of each service, written from its documentation. */
export interface StandIn {
  readonly settings: Settings;
  readonly secrets: readonly string[];
  readonly idField: string;
  readonly open?: Open;
  readonly fetch: typeof fetch;
  put(rows: readonly { at: number; row: Json }[]): Promise<void>;
  count(field: string, value: string): Promise<number>;
  readonly make: (n: number) => Json;
  /** Reads the row the connector would send. Null for ends that are never written. */
  readonly writes: boolean;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
type Handler = (url: URL, init: RequestInit, body: Json) => Response | Promise<Response>;
const serve =
  (handler: Handler): typeof fetch =>
  async (input, init = {}) => {
    const url = new URL(String(input));
    const text =
      typeof init.body === 'string'
        ? init.body
        : init.body instanceof URLSearchParams
          ? JSON.stringify(Object.fromEntries(init.body))
          : '{}';
    return handler(url, init, JSON.parse(text) as Json);
  };
const auth = (init: RequestInit): string => new Headers(init.headers).get('authorization') ?? '';

export function jsonService(): StandIn {
  const rows: { id: string; at: number; row: Json }[] = [];
  const keys = new Map<string, Json>();
  return {
    settings: {
      url: 'https://api.shop.example/invoices',
      key: 'read-secret-1',
      list: 'data',
      next: 'next',
      since: 'since',
      search: 'order',
      time: 'made',
      writeKey: 'write-secret-1',
      repeatHeader: 'Idempotency-Key',
    },
    secrets: ['read-secret-1', 'write-secret-1'],
    idField: 'order',
    writes: true,
    make: (n) => ({ order: `#${n}`, total: n }),
    async put(list) {
      for (const r of list) rows.push({ id: `i${rows.length + 1}`, ...r });
    },
    async count(field, value) {
      return rows.filter((r) => String(r.row[field]) === value).length;
    },
    fetch: serve((url, init, body) => {
      if (init.method === 'POST') {
        const key = new Headers(init.headers).get('idempotency-key')!;
        const known = keys.get(key);
        if (known) return json(known);
        rows.push({ id: `i${rows.length + 1}`, at: Date.now(), row: body });
        keys.set(key, { id: `i${rows.length}` });
        return json(keys.get(key));
      }
      if (auth(init) !== 'Bearer read-secret-1') return json({}, 401);
      const since = Date.parse(url.searchParams.get('since') ?? '1970-01-01');
      const order = url.searchParams.get('order');
      const from = Number(url.searchParams.get('page') ?? 0);
      const all = rows
        .filter((r) => r.at >= since && (order === null || r.row['order'] === order))
        .map((r) => ({ id: r.id, made: new Date(r.at).toISOString(), ...r.row }));
      return json({
        data: all.slice(from, from + 40),
        next:
          from + 40 < all.length
            ? `/invoices?since=${encodeURIComponent(new Date(since).toISOString())}&page=${from + 40}`
            : null,
      });
    }),
  };
}

export function sheetsService(): StandIn {
  const head = ['Order', 'Total', 'Date'];
  const table: unknown[][] = [head];
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const account = JSON.stringify({
    client_email: `reader-${Math.random()}@example.iam.gserviceaccount.com`,
    private_key: privateKey,
  });
  return {
    settings: {
      sheet: 'https://docs.google.com/spreadsheets/d/abc_123/edit#gid=0',
      tab: "Client's orders",
      account,
      writeAccount: account,
      time: 'Date',
    },
    secrets: [privateKey.slice(40, 90), 'token-for-sheets'],
    idField: 'Order',
    writes: true,
    make: (n) => ({ Order: `#${n}`, Total: n }),
    async put(list) {
      for (const r of list)
        table.push([r.row['Order'], r.row['Total'], r.at / 86_400_000 + 25_569]);
    },
    async count(field, value) {
      return table.filter((r) => String(r[head.indexOf(field)]) === value).length;
    },
    fetch: serve((url, init, body) => {
      if (url.host === 'oauth2.googleapis.com')
        return String(body['assertion']).split('.').length === 3
          ? json({ access_token: 'token-for-sheets' })
          : json({}, 400);
      if (auth(init) !== 'Bearer token-for-sheets') return json({}, 401);
      const range = decodeURIComponent(url.pathname.split('/values/')[1]!);
      if (!range.startsWith("'Client''s orders'")) return json({}, 400);
      if (range.endsWith(':append')) {
        table.push(...(body['values'] as unknown[][]));
        return json({ updates: { updatedRows: 1 } });
      }
      return json({ values: table });
    }),
  };
}

export function hubspotService(): StandIn {
  const rows: { id: string; at: number; row: Json }[] = [];
  const shape = (r: (typeof rows)[number]): Json => ({
    id: r.id,
    createdAt: new Date(r.at).toISOString(),
    updatedAt: new Date(r.at).toISOString(),
    properties: r.row,
  });
  return {
    settings: {
      type: 'contacts',
      key: 'pat-read-2',
      properties: 'email, firstname',
      unique: 'email',
      writeKey: 'pat-write-2',
    },
    secrets: ['pat-read-2', 'pat-write-2'],
    idField: 'email',
    writes: true,
    make: (n) => ({ email: `p${n}@example.com`, firstname: `P${n}` }),
    async put(list) {
      for (const r of list) rows.push({ id: String(rows.length + 1), ...r });
    },
    async count(field, value) {
      return rows.filter((r) => String(r.row[field]) === value).length;
    },
    fetch: serve((url, init, body) => {
      if (url.pathname.endsWith('/search')) {
        if (auth(init) !== 'Bearer pat-read-2') return json({}, 401);
        const [f] = (
          body['filterGroups'] as {
            filters: { propertyName: string; operator: string; value: string }[];
          }[]
        )[0]!.filters;
        const all = rows.filter((r) =>
          f!.operator === 'EQ' ? r.row[f!.propertyName] === f!.value : r.at >= Number(f!.value),
        );
        const after = Number(body['after'] ?? 0);
        const limit = Math.min(Number(body['limit']), 30);
        return json({
          results: all.slice(after, after + limit).map(shape),
          ...(after + limit < all.length
            ? { paging: { next: { after: String(after + limit) } } }
            : {}),
        });
      }
      if (auth(init) !== 'Bearer pat-write-2') return json({}, 403);
      const [input] = body['inputs'] as { id: string; idProperty: string; properties: Json }[];
      const known = rows.find((r) => r.row[input!.idProperty] === input!.id);
      if (known) Object.assign(known.row, input!.properties);
      else rows.push({ id: String(rows.length + 1), at: Date.now(), row: input!.properties });
      return json({ results: [] });
    }),
  };
}

export function airtableService(): StandIn {
  const rows: { id: string; at: number; row: Json }[] = [];
  return {
    settings: {
      base: 'app1',
      table: 'All orders',
      key: 'pat-air-read',
      unique: 'Order',
      writeKey: 'pat-air-write',
    },
    secrets: ['pat-air-read', 'pat-air-write'],
    idField: 'Order',
    writes: true,
    make: (n) => ({ Order: `#${n} "x"`, Total: n }),
    async put(list) {
      for (const r of list) rows.push({ id: `rec${rows.length + 1}`, ...r });
    },
    async count(field, value) {
      return rows.filter((r) => String(r.row[field]) === value).length;
    },
    fetch: serve((url, init, body) => {
      if (url.pathname !== '/v0/app1/All%20orders') return json({}, 404);
      if (init.method === 'PATCH') {
        const field = (body['performUpsert'] as { fieldsToMergeOn: string[] }).fieldsToMergeOn[0]!;
        const { fields } = (body['records'] as { fields: Json }[])[0]!;
        const known = rows.find((r) => r.row[field] === fields[field]);
        if (known) Object.assign(known.row, fields);
        else rows.push({ id: `rec${rows.length + 1}`, at: Date.now(), row: fields });
        return json({ records: [] });
      }
      if (auth(init) !== 'Bearer pat-air-read') return json({}, 401);
      const formula = url.searchParams.get('filterByFormula') ?? '';
      const since = /IS_AFTER\(LAST_MODIFIED_TIME\(\), "([^"]+)"\)/.exec(formula);
      const equal = /^\{(.+?)\} & "" = "((?:[^"\\]|\\.)*)"$/.exec(formula);
      if (formula && !since && !equal) return json({}, 422);
      const value = equal?.[2]!.replace(/\\(.)/g, '$1');
      const all = rows.filter((r) =>
        since ? r.at > Date.parse(since[1]!) : equal ? String(r.row[equal[1]!]) === value : true,
      );
      const from = Number(url.searchParams.get('offset') ?? 0);
      const size = Math.min(25, Number(url.searchParams.get('maxRecords') ?? 100));
      return json({
        records: all
          .slice(from, from + size)
          .map((r) => ({ id: r.id, createdTime: new Date(r.at).toISOString(), fields: r.row })),
        ...(from + size < all.length && !equal ? { offset: String(from + size) } : {}),
      });
    }),
  };
}

export function shopifyService(): StandIn {
  const rows: { id: string; at: number; row: Json }[] = [];
  return {
    settings: { shop: 'invented.myshopify.com', clientId: 'id-1', clientSecret: 'shp-secret-9' },
    secrets: ['shp-secret-9', 'shpat-token-9'],
    idField: 'number',
    writes: false,
    make: (n) => ({ number: `#${n}`, total: n }),
    async put(list) {
      for (const r of list) rows.push({ id: `gid://shopify/Order/${rows.length + 1}`, ...r });
    },
    async count() {
      return 0;
    },
    fetch: serve((url, init, body) => {
      if (url.pathname === '/admin/oauth/access_token')
        return body['client_secret'] === 'shp-secret-9'
          ? json({ access_token: 'shpat-token-9' })
          : json({}, 401);
      if (new Headers(init.headers).get('x-shopify-access-token') !== 'shpat-token-9')
        return json({}, 401);
      const { after, q } = body['variables'] as { after: string | null; q: string | null };
      const since = q ? Date.parse(/'(.+)'/.exec(q)![1]!) : 0;
      const all = rows.filter((r) => r.at >= since);
      const from = Number(after ?? 0);
      const nodes = all.slice(from, from + 35).map((r) => ({
        id: r.id,
        name: r.row['number'],
        email: null,
        createdAt: new Date(r.at).toISOString(),
        displayFinancialStatus: 'PAID',
        cancelledAt: null,
        billingAddress: null,
        totalPriceSet: { shopMoney: { amount: String(r.row['total']), currencyCode: 'GBP' } },
        lineItems: { nodes: [] },
      }));
      return json({
        data: {
          orders: {
            nodes,
            pageInfo: { hasNextPage: from + 35 < all.length, endCursor: String(from + 35) },
          },
        },
      });
    }),
  };
}

/** PGlite is Postgres itself, compiled to run inside the test. */
export async function postgresService(): Promise<StandIn> {
  const db = new PGlite();
  await db.exec(
    'CREATE TABLE invoices (id serial PRIMARY KEY, order_number text UNIQUE, total numeric, created_at timestamptz NOT NULL DEFAULT now())',
  );
  const open: Open = async (address) => {
    if (!address.includes('right-password'))
      throw Object.assign(new Error('no'), { code: '28P01' });
    const client: Database = {
      query: async (text, values) => ({ rows: (await db.query<Json>(text, values)).rows }),
      end: async () => void (await db.exec('SET default_transaction_read_only = off')),
    };
    return client;
  };
  return {
    settings: {
      address: 'postgres://reader:right-password@db/x',
      table: 'public.invoices',
      id: 'id',
      time: 'created_at',
      unique: 'order_number',
      writeAddress: 'postgres://writer:right-password@db/x',
    },
    secrets: ['right-password'],
    idField: 'order_number',
    writes: true,
    open,
    fetch: serve(() => json({}, 500)),
    make: (n) => ({ order_number: `#${n}`, total: n }),
    async put(list) {
      for (const r of list)
        await db.query(
          'INSERT INTO invoices (order_number, total, created_at) VALUES ($1, $2, $3)',
          [r.row['order_number'], r.row['total'], new Date(r.at).toISOString()],
        );
    },
    async count(field, value) {
      return (await db.query(`SELECT 1 FROM invoices WHERE ${field}::text = $1`, [value])).rows
        .length;
    },
  };
}
