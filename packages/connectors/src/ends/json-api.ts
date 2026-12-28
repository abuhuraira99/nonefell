import {
  dig,
  need,
  readJson,
  timeOf,
  Trouble,
  type Ask,
  type End,
  type Json,
  type Settings,
} from '../contract.ts';

/** Any address that answers with a list in JSON. */
export const jsonApi: End = {
  id: 'json-api',
  name: 'Any JSON address',
  tried: 'real',
  readOnly: 'A key that can only read. Many services call this “read only” or “GET only”',
  settleMs: 2_000,
  settings: [
    {
      name: 'url',
      label: 'Address that lists the records',
      example: 'https://api.example.com/invoices',
    },
    {
      name: 'key',
      label: 'Key for reading',
      secret: true,
      optional: true,
      help: 'Sent as a bearer token',
    },
    {
      name: 'list',
      label: 'Where the list is inside the answer',
      optional: true,
      example: 'data.items',
    },
    { name: 'id', label: 'Field with the ID', optional: true, example: 'id' },
    {
      name: 'time',
      label: 'Field with the time it was made',
      optional: true,
      example: 'created_at',
    },
    {
      name: 'since',
      label: 'Name of the “changed since” filter',
      optional: true,
      example: 'created_after',
    },
    { name: 'next', label: 'Where the next page is given', optional: true, example: 'meta.next' },
    {
      name: 'search',
      label: 'Name of the search filter',
      optional: true,
      help: 'Lets Nonefell look before it writes',
      example: 'order',
    },
    {
      name: 'writeKey',
      label: 'Key for writing',
      secret: true,
      optional: true,
      help: 'Only needed to put records back',
    },
    {
      name: 'repeatHeader',
      label: 'Header that prevents repeats',
      optional: true,
      example: 'Idempotency-Key',
    },
  ],
  protection: (s) =>
    s['repeatHeader']
      ? {
          kind: 'native',
          words: 'Can’t be made twice. This place drops a repeat by itself',
          keepsKeyMs: 12 * 3_600_000,
        }
      : s['search']
        ? {
            kind: 'look',
            words: 'Is looked for first. If it is there, nothing is sent',
            settleMs: 5_000,
          }
        : { kind: 'none', words: 'It can’t be searched and has no protection against repeats' },

  async list(s, ask, { since, cursor }) {
    const url = new URL(cursor ?? need(s, 'url'));
    if (!cursor && s['since'] && since > 0)
      url.searchParams.set(s['since'], new Date(since).toISOString());
    const asked = ask.now();
    const { body } = await readJson(ask, url.href, { headers: head(s) });
    const rows = listIn(body, s).map((row) => toRow(row, s, asked));
    const next = s['next'] ? dig(body, s['next']) : undefined;
    if (typeof next === 'string' && next) {
      const to = new URL(next, url);
      if (!/^https?:|^\//.test(next)) {
        to.href = url.href;
        to.searchParams.set('cursor', next);
      }
      if (to.host !== url.host)
        throw new Trouble(
          'answer',
          'The next page is on another host. Nonefell won’t send the key there',
        );
      return { rows, cursor: to.href };
    }
    return { rows, readThrough: asked, whole: !s['since'] };
  },

  async find(s, ask, field, value) {
    const url = new URL(need(s, 'url'));
    url.searchParams.set(s['search'] || field, value);
    const { body } = await readJson(ask, url.href, { headers: head(s) });
    // Some services ignore a filter they don't know and return everything. So the value is checked again here.
    const hit = listIn(body, s).find((r) => String(dig(r, field)) === value);
    return hit ? toRow(hit, s, ask.now()) : null;
  },

  async send(s, ask, { body, key }) {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      authorization: `Bearer ${need(s, 'writeKey')}`,
    };
    if (s['repeatHeader']) headers[s['repeatHeader']] = key;
    return post(ask, need(s, 'url'), headers, body);
  },
};

/** A clear no is an answer. Silence and 5xx are not, and are thrown as Trouble. */
export async function post(
  ask: Ask,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  method = 'POST',
): Promise<{ ok: true; id?: string; answer: Json } | { ok: false; why: string }> {
  let r: Response;
  try {
    r = await ask.fetch(url, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Trouble('down', 'The line went dead while sending');
  }
  if (r.status >= 500 || r.status === 408 || r.status === 429)
    throw new Trouble('down', `It answered ${r.status}, so nobody knows if it was done`);
  const text = await r.text().catch(() => {
    throw new Trouble('down', 'The answer was cut off');
  });
  if (!r.ok) return { ok: false, why: `It was refused (${r.status})` };
  let answer: Json = {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed !== null && typeof parsed === 'object') answer = parsed as Json;
  } catch {
    // An empty or plain answer is still a yes.
  }
  const id = answer['id'] ?? answer['messageId'];
  return { ok: true, answer, ...(id === undefined ? {} : { id: String(id) }) };
}

const head = (s: Settings): Record<string, string> => ({
  accept: 'application/json',
  ...(s['key'] ? { authorization: `Bearer ${s['key']}` } : {}),
});

function listIn(body: unknown, s: Settings): Json[] {
  const found = dig(body, s['list'] ?? '');
  if (Array.isArray(found)) return found as Json[];
  if (found !== null && typeof found === 'object') {
    const only = Object.values(found).filter(Array.isArray);
    if (only.length === 1) return only[0] as Json[];
  }
  throw new Trouble(
    'answer',
    'No list was found in the answer. Say where it is, for example “data.items”',
  );
}

function toRow(row: Json, s: Settings, asked: number): { id: string; at: number; row: Json } {
  const id = dig(row, s['id'] || 'id');
  const at = timeOf(dig(row, s['time'] || 'created_at') ?? dig(row, 'createdAt') ?? dig(row, 'at'));
  return {
    id: id === undefined ? JSON.stringify(row) : String(id),
    at: Number.isNaN(at) ? asked : at,
    row,
  };
}
