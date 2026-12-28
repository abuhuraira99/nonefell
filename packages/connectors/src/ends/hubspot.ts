import { bearer, need, readJson, timeOf, type End, type Json, type Settings } from '../contract.ts';
import { post } from './json-api.ts';

const API = 'https://api.hubapi.com/crm/objects/2026-09';

export const hubspot: End = {
  id: 'hubspot',
  name: 'HubSpot',
  tried: 'real',
  readOnly: 'crm.objects.<type>.read',
  settleMs: 15_000,
  settings: [
    { name: 'type', label: 'What to read', example: 'contacts' },
    { name: 'key', label: 'Service key for reading', secret: true },
    { name: 'properties', label: 'Fields to compare', example: 'email, firstname, order_number' },
    {
      name: 'unique',
      label: 'Unique field',
      optional: true,
      example: 'email',
      help: 'HubSpot uses it to avoid a second copy',
    },
    {
      name: 'writeKey',
      label: 'Service key for writing',
      secret: true,
      optional: true,
      help: 'Only needed to put records back',
    },
  ],
  protection: (s) =>
    s['unique']
      ? {
          kind: 'native',
          words: `Can’t be made twice. A second one with the same ${s['unique']} only updates the first`,
          keepsKeyMs: Infinity,
        }
      : {
          kind: 'look',
          words: 'Is looked for first. If it is there, nothing is sent',
          settleMs: 20_000,
        },

  async list(s, ask, { since, cursor }) {
    const asked = ask.now();
    const [from, after] = (cursor ?? `${since}|`).split('|') as [string, string];
    const field = type(s) === 'contacts' ? 'lastmodifieddate' : 'hs_lastmodifieddate';
    const body = await search(s, ask, {
      filterGroups: [{ filters: [{ propertyName: field, operator: 'GTE', value: from }] }],
      sorts: [{ propertyName: field, direction: 'ASCENDING' }],
      ...(after ? { after } : {}),
    });
    const rows = body.results.map(toRow);
    const next = body.paging?.next?.after;
    // An edit between two pages moves everything by one place. So each page starts at the last
    // time seen, and counting places is only used while many share the same moment.
    const last = body.results.length > 0 ? timeOf(body.results.at(-1)!.updatedAt) : 0;
    if (next && last > Number(from)) return { rows, cursor: `${last}|` };
    if (next) return { rows, cursor: `${from}|${next}` };
    return { rows, readThrough: asked - this.settleMs };
  },

  async find(s, ask, field, value) {
    const body = await search(s, ask, {
      filterGroups: [{ filters: [{ propertyName: field, operator: 'EQ', value }] }],
      limit: 1,
    });
    return body.results[0] ? toRow(body.results[0]) : null;
  },

  async send(s, ask, { body }) {
    const headers = bearer(need(s, 'writeKey'));
    const properties = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)]));
    const unique = s['unique'];
    if (!unique) return post(ask, `${API}/${type(s)}`, headers, { properties });
    if (!properties[unique]) return { ok: false, why: `The record has no ${unique}` };
    return post(ask, `${API}/${type(s)}/batch/upsert`, headers, {
      inputs: [{ idProperty: unique, id: properties[unique], properties }],
    });
  },
};

interface Found {
  id: string;
  createdAt: string;
  updatedAt: string;
  properties: Json;
}
const type = (s: Settings): string => encodeURIComponent(need(s, 'type'));
const toRow = (r: Found): { id: string; at: number; row: Json } => ({
  id: r.id,
  at: timeOf(r.createdAt),
  row: r.properties,
});

async function search(
  s: Settings,
  ask: Parameters<End['list']>[1],
  query: Json,
): Promise<{ results: Found[]; paging?: { next?: { after?: string } } }> {
  const properties = (s['properties'] ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const { body } = await readJson(ask, `${API}/${type(s)}/search`, {
    method: 'POST',
    headers: bearer(need(s, 'key')),
    body: JSON.stringify({ limit: 200, properties, ...query }),
  });
  return body as { results: Found[] };
}
