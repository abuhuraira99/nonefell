import { bearer, need, readJson, timeOf, type End, type Json, type Settings } from '../contract.ts';
import { post } from './json-api.ts';

const API = 'https://api.airtable.com/v0';

export const airtable: End = {
  id: 'airtable',
  name: 'Airtable',
  tried: 'stand-in',
  readOnly: 'data.records:read',
  settleMs: 3_000,
  settings: [
    { name: 'base', label: 'Base ID', example: 'app…' },
    { name: 'table', label: 'Table', example: 'Orders' },
    {
      name: 'key',
      label: 'Token for reading',
      secret: true,
      help: 'A free base allows 1,000 calls a month, so Nonefell reads it once an hour',
    },
    { name: 'unique', label: 'Unique field', optional: true, example: 'Order' },
    {
      name: 'writeKey',
      label: 'Token for writing',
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
          settleMs: 5_000,
        },

  async list(s, ask, { since, cursor }) {
    const asked = ask.now();
    const url = new URL(address(s));
    url.searchParams.set('pageSize', '100');
    if (since > 0)
      url.searchParams.set(
        'filterByFormula',
        `IS_AFTER(LAST_MODIFIED_TIME(), "${new Date(since - 1000).toISOString()}")`,
      );
    if (cursor) url.searchParams.set('offset', cursor);
    const { body } = await readJson(ask, url.href, { headers: bearer(need(s, 'key')) });
    const page = body as { records: Found[]; offset?: string };
    const rows = page.records.map(toRow);
    return page.offset ? { rows, cursor: page.offset } : { rows, readThrough: asked };
  },

  async find(s, ask, field, value) {
    const url = new URL(address(s));
    url.searchParams.set('maxRecords', '1');
    url.searchParams.set(
      'filterByFormula',
      `{${field.replace(/[{}]/g, '')}} & "" = "${value.replace(/(["\\])/g, '\\$1')}"`,
    );
    const { body } = await readJson(ask, url.href, { headers: bearer(need(s, 'key')) });
    const [r] = (body as { records: Found[] }).records;
    return r ? toRow(r) : null;
  },

  async send(s, ask, { body }) {
    const headers = bearer(need(s, 'writeKey'));
    const unique = s['unique'];
    if (!unique)
      return post(ask, address(s), headers, { records: [{ fields: body }], typecast: false });
    if (body[unique] === undefined || body[unique] === '')
      return { ok: false, why: `The record has no ${unique}` };
    return post(
      ask,
      address(s),
      headers,
      { performUpsert: { fieldsToMergeOn: [unique] }, records: [{ fields: body }] },
      'PATCH',
    );
  },
};

interface Found {
  id: string;
  createdTime: string;
  fields: Json;
}
const address = (s: Settings): string =>
  `${API}/${encodeURIComponent(need(s, 'base'))}/${encodeURIComponent(need(s, 'table'))}`;
const toRow = (r: Found): { id: string; at: number; row: Json } => ({
  id: r.id,
  at: timeOf(r.createdTime),
  row: r.fields,
});
