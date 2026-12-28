import {
  bearer,
  need,
  readJson,
  timeOf,
  Trouble,
  type Ask,
  type End,
  type Json,
  type Settings,
} from '../contract.ts';
import { post } from './json-api.ts';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

/** A sheet has no "changed since" and no IDs, so it is read whole and rows are known by their content. */
export const googleSheets: End = {
  id: 'google-sheets',
  name: 'Google Sheets',
  tried: 'stand-in',
  readOnly: 'https://www.googleapis.com/auth/spreadsheets.readonly',
  settleMs: 3_000,
  settings: [
    {
      name: 'sheet',
      label: 'Address of the spreadsheet',
      example: 'https://docs.google.com/spreadsheets/d/…',
    },
    { name: 'tab', label: 'Name of the tab', example: 'Orders' },
    {
      name: 'account',
      label: 'Service account key',
      secret: true,
      help: 'The JSON file from Google Cloud. Share the sheet with its address as a viewer',
    },
    { name: 'time', label: 'Column with the time', optional: true, example: 'Date' },
    {
      name: 'writeAccount',
      label: 'Service account key for writing',
      secret: true,
      optional: true,
      help: 'Only needed to put rows back. Share the sheet with it as an editor',
    },
  ],
  protection: () => ({
    kind: 'look',
    words: 'Has no protection of its own, so it is searched first',
    settleMs: 4_000,
  }),

  async list(s, ask) {
    const asked = ask.now();
    const { headers, rows } = await table(s, ask);
    return {
      readThrough: asked,
      whole: true,
      rows: rows.map((cells, i) => {
        const row = Object.fromEntries(headers.map((h, c) => [h, cells[c] ?? '']));
        const at = s['time'] ? sheetTime(row[s['time']]) : NaN;
        return { id: `row-${i + 2}`, at: Number.isNaN(at) ? asked : at, row };
      }),
    };
  },

  async find(s, ask, field, value) {
    const { headers, rows } = await table(s, ask);
    const c = headers.indexOf(field);
    if (c < 0) throw new Trouble('answer', `The tab has no column called “${field}”`);
    const i = rows.findIndex((r) => String(r[c] ?? '').trim() === value.trim());
    return i < 0
      ? null
      : {
          id: `row-${i + 2}`,
          at: ask.now(),
          row: Object.fromEntries(headers.map((h, k) => [h, rows[i]![k] ?? ''])),
        };
  },

  async send(s, ask, { body }) {
    const token = await tokenFor(
      need(s, 'writeAccount'),
      'https://www.googleapis.com/auth/spreadsheets',
      ask,
    );
    const { headers } = await table(s, ask);
    const strange = Object.keys(body).find((k) => !headers.includes(k));
    if (strange) return { ok: false, why: `The tab has no column called “${strange}”` };
    // RAW keeps a value that starts with "=" as text. A customer's name must never run as a formula.
    const url = `${API}/${idOf(s)}/values/${range(s)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
    return post(ask, url, bearer(token), { values: [headers.map((h) => body[h] ?? '')] });
  },
};

const idOf = (s: Settings): string =>
  /\/d\/([\w-]+)/.exec(need(s, 'sheet'))?.[1] ?? need(s, 'sheet');
const range = (s: Settings): string =>
  encodeURIComponent(`'${need(s, 'tab').replaceAll("'", "''")}'`);

async function table(s: Settings, ask: Ask): Promise<{ headers: string[]; rows: unknown[][] }> {
  const token = await tokenFor(need(s, 'account'), googleSheets.readOnly, ask);
  const { body } = await readJson(
    ask,
    `${API}/${idOf(s)}/values/${range(s)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
    { headers: bearer(token) },
  );
  const [headers = [], ...rows] = ((body as Json)['values'] ?? []) as unknown[][];
  if (headers.length === 0)
    throw new Trouble(
      'answer',
      'The first row of the tab is empty. It has to hold the column names',
    );
  return {
    headers: headers.map((h) => String(h).trim()),
    rows: rows.filter((r) => r.some((v) => v !== '')),
  };
}

/** Sheets counts days from 30 December 1899. */
function sheetTime(raw: unknown): number {
  return typeof raw === 'number' && raw > 20_000 && raw < 80_000
    ? Math.round((raw - 25_569) * 86_400_000)
    : timeOf(raw);
}

const tokens = new Map<string, { token: string; until: number }>();

/** Signs in as the service account. The key stays in memory for this call only. */
export async function tokenFor(file: string, scope: string, ask: Ask): Promise<string> {
  let key: { client_email?: string; private_key?: string; token_uri?: string };
  try {
    key = JSON.parse(file) as typeof key;
  } catch {
    throw new Trouble('login', 'The service account key isn’t complete. Paste the whole JSON file');
  }
  if (!key.client_email || !key.private_key)
    throw new Trouble('login', 'The service account key isn’t complete. Paste the whole JSON file');
  const name = `${key.client_email}|${scope}`;
  const known = tokens.get(name);
  if (known && known.until > ask.now() + 60_000) return known.token;
  const now = Math.floor(ask.now() / 1000);
  const where = 'https://oauth2.googleapis.com/token';
  const part = (v: unknown): string => base64url(new TextEncoder().encode(JSON.stringify(v)));
  const text = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: key.client_email, scope, aud: where, iat: now, exp: now + 3600 })}`;
  const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) =>
    c.charCodeAt(0),
  );
  const signer = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer, new TextEncoder().encode(text)),
  );
  const { body } = await readJson(ask, where, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${text}.${base64url(signature)}`,
    }),
  });
  const token = String((body as Json)['access_token'] ?? '');
  if (!token) throw new Trouble('login', 'Google didn’t accept the service account key');
  tokens.set(name, { token, until: ask.now() + 3_500_000 });
  return token;
}

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
