import { existsSync, readFileSync } from 'node:fs';
import { allEnds, type Ask, type End, type Settings } from '@nonefell/connectors';

/**
 * Tries the connectors on test accounts of your own. Reads the keys from a file
 * that git never sees, and prints no key and no customer.
 *
 *   node --env-file=local/live.env lab/live.ts
 *
 * Shopify and Google Sheets are only read. HubSpot gets one invented contact,
 * and only when HubSpot itself says that this is a developer test account.
 */
const env = (name: string): string => process.env[`NF_${name}`]?.trim() ?? '';
const ask: Ask = { fetch, now: Date.now };
const ends = allEnds(() => {
  throw new Error('No database is needed here');
});
const kind = (id: string): End => ends.get(id)!;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const mark = `nonefell-test-${Date.now().toString(36)}`;
let failed = 0;
const say = (ok: boolean, words: string): void => {
  if (!ok) failed += 1;
  console.log(`  ${ok ? 'yes' : 'NO '}: ${words}`);
};
const readAll = async (end: End, s: Settings, since: number) => {
  const rows = [];
  let cursor: string | undefined;
  let through: number | undefined;
  do {
    const page = await end.list(s, ask, { since, ...(cursor ? { cursor } : {}) });
    rows.push(...page.rows);
    ({ cursor, readThrough: through } = page);
  } while (cursor);
  return { rows, through };
};
const round = async (name: string, ready: boolean, work: () => Promise<void>): Promise<void> => {
  console.log(name);
  if (!ready) return console.log('  not tried, no key');
  try {
    await work();
  } catch (e) {
    say(false, (e as Error).message);
  }
};
const DAY = 86_400_000;

await round('Shopify', env('SHOPIFY_SHOP') !== '' && env('SHOPIFY_SECRET') !== '', async () => {
  const end = kind('shopify');
  const s = {
    shop: env('SHOPIFY_SHOP'),
    clientId: env('SHOPIFY_ID'),
    clientSecret: env('SHOPIFY_SECRET'),
  };
  const { rows, through } = await readAll(end, s, Date.now() - 59 * DAY);
  say(through !== undefined, `read to the end, ${rows.length} orders`);
  say(
    rows.every((r) => r.at > 0 && r.id !== ''),
    'every order has an ID and a time',
  );
  if (rows[0]) console.log(`  fields: ${Object.keys(rows[0].row as object).join(', ')}`);
});

await round('HubSpot', env('HUBSPOT_KEY') !== '', async () => {
  const end = kind('hubspot');
  const s: Settings = {
    type: 'contacts',
    key: env('HUBSPOT_KEY'),
    writeKey: env('HUBSPOT_WRITE_KEY'),
    properties: 'email, firstname, lastname',
    unique: 'email',
  };
  const { rows, through } = await readAll(end, s, Date.now() - 30 * DAY);
  say(through !== undefined, `read to the end, ${rows.length} contacts`);
  if (!s['writeKey']) return console.log('  writing not tried, no key');
  // A key from the wrong account must never write anywhere.
  const about = await fetch('https://api.hubapi.com/account-info/v3/details', {
    headers: { authorization: `Bearer ${s['writeKey']}` },
  });
  const account = about.ok ? ((await about.json()) as { accountType?: string }).accountType : '';
  if (account !== 'DEVELOPER_TEST')
    return say(false, `writing not tried, the account says “${account || about.status}”`);
  const email = `${mark}@example.com`;
  const body = { email, firstname: 'Nonefell', lastname: 'Test' };
  const request = { body, key: mark, identity: { field: 'email', value: email } };
  const first = await end.send!(s, ask, request);
  say(first.ok, 'a contact can be made');
  const second = await end.send!(s, ask, request);
  say(second.ok, 'the same one again is accepted');
  await wait(end.settleMs + 5_000);
  const after = await readAll(end, s, Date.now() - DAY);
  const mine = after.rows.filter((r) => (r.row as Record<string, unknown>)['email'] === email);
  say(mine.length === 1, `it is there ${mine.length} time(s)`);
  say((await end.find!(s, ask, 'email', email)) !== null, 'it is found by its email');
});

await round('Google Sheets', env('SHEET') !== '' && existsSync(env('SHEET_FILE')), async () => {
  const end = kind('google-sheets');
  const account = readFileSync(env('SHEET_FILE'), 'utf8');
  // Reading only. No key for writing is handed over, so nothing in a sheet can change.
  const s: Settings = { sheet: env('SHEET'), tab: env('SHEET_TAB') || 'Sheet1', account };
  const { rows, through } = await readAll(end, s, 0);
  say(through !== undefined, `read to the end, ${rows.length} rows`);
});
console.log(failed === 0 ? 'Nothing failed.' : `${failed} failed.`);
process.exitCode = failed === 0 ? 0 : 1;
