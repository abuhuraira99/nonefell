import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../packages/service/src/server.ts';
import { Bench, BENCH, type Json } from './bench.ts';
import { chain, post, webhook, when } from './build.ts';
import { startN8n, URL_ } from './n8n.ts';
import { order } from './cases.ts';

/**
 * The whole way with a real n8n: connect, accept the drafted promise, break
 * the flow by hand, see what was lost and why, put it back once, and see it
 * confirmed at the far end.
 */
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const said: string[] = [];
const say = (line: string): void => {
  said.push(line);
  console.log(line);
};
const must = (ok: boolean, what: string): void => {
  if (!ok) throw new Error(`Not so: ${what}`);
  say(`  yes: ${what}`);
};

const bench = new Bench();
await bench.start();
const lab = await startN8n();
const folder = mkdtempSync(join(tmpdir(), 'nonefell-journey-'));
const nf = await serve({ folder, port: 5209, setupCode: 'journey' });
try {
  const path = `journey-${Date.now().toString(36)}`;
  const from = (f: string): string => `={{ $('New order').item.json.body.${f} }}`;
  const file = (gate: string): Json =>
    JSON.parse(
      JSON.stringify({
        name: 'Orders to invoice and email',
        ...chain([
          webhook(),
          when('Has email', gate, 'exists'),
          post('Make invoice', 'invoices', {
            order: from('number'),
            customer: from('name'),
            total: from('total'),
          }),
          post('Send email', 'mails', {
            order: from('number'),
            text: `=Thank you, {{ $('New order').item.json.body.name }}. Invoice {{ $('Make invoice').item.json.id }}.`,
          }),
        ]),
      }).replaceAll('"PATH"', JSON.stringify(path)),
    ) as Json;
  const made = (await lab.api('/workflows', {
    method: 'POST',
    body: file('$json.body.email'),
  })) as { id: string };
  await lab.api(`/workflows/${made.id}/activate`, { method: 'POST', body: {} });
  await pause(3_000);
  let n = 0;
  const buy = async (count: number): Promise<void> => {
    for (let i = 0; i < count; i += 1) {
      const row = order((n += 1));
      bench.store('orders', row);
      const r = await fetch(`${URL_}/webhook/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(row),
      });
      if (!r.ok) throw new Error(`webhook ${r.status}`);
      await pause(40);
    }
    await pause(2_500);
  };
  say('1. Thirty orders go through a healthy flow in a real n8n');
  await buy(30);

  let cookie = '';
  const ask = async <T = Json>(method: string, where: string, body?: unknown): Promise<T> => {
    const r = await fetch(`http://127.0.0.1:5209/api/${where}`, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const answer = (await r.json()) as T & { error?: string };
    if (!r.ok) throw new Error(`${method} ${where}: ${answer.error}`);
    return answer;
  };
  say('2. Nonefell is connected');
  await ask('POST', 'setup', {
    code: 'journey',
    email: 'lab@example.com',
    name: 'Lab',
    password: 'a long enough password',
  });
  const { id: client } = await ask<{ id: string }>('POST', 'clients', {
    name: 'Lab shop',
    zone: 'Europe/London',
  });
  const end = async (name: string, place: string, more: Json): Promise<string> =>
    (
      await ask<{ id: string }>('POST', `c/${client}/ends`, {
        kind: 'json-api',
        name,
        settings: { url: `${BENCH}/${place}`, key: 'any', since: 'since', ...more },
      })
    ).id;
  const orders = await end('Shop', 'orders', { search: 'number' });
  const invoices = await end('Ledger', 'invoices', { search: 'order', writeKey: 'any' });
  const mails = await end('Mail log', 'mails', { search: 'order', writeKey: 'any' });
  const { id: platform, flows } = await ask<{ id: string; flows: { id: string; name: string }[] }>(
    'POST',
    `c/${client}/platforms`,
    { kind: 'n8n', settings: { url: URL_, key: lab.key } },
  );
  must(
    flows.some((f) => f.id === made.id),
    'the flow is listed by its name',
  );
  const base = { platform, platformFlow: made.id, source: orders };
  const draft = await ask<{
    promise: Json & { withinMs: number };
    targets: Json;
    sentence: { text: string }[];
  }>('POST', `c/${client}/draft`, {
    ...base,
    one: 'order',
    many: 'orders',
    to: [
      { end: invoices, one: 'invoice', many: 'invoices' },
      { end: mails, one: 'email', many: 'emails' },
    ],
  });
  say(`3. The drafted promise: ${draft.sentence.map((p) => p.text).join('')}`);
  say(`   Steps found for each destination: ${JSON.stringify(Object.values(draft.targets))}`);
  // The lab can't wait minutes for a record to be overdue.
  const { id: flow } = await ask<{ id: string }>('POST', `c/${client}/flows`, {
    ...base,
    name: 'Orders',
    promise: { ...draft.promise, withinMs: 5_000, graceMs: 3_000 },
    targets: draft.targets,
  });
  await nf.round();
  type View = {
    stream: { each: [string, number, string][] };
    incidents: { id: string; headline: string; because: string; how_closed: string | null }[];
    seeing: { words: string };
  };
  const view = (): Promise<View> => ask<View>('GET', `c/${client}/flows/${flow}`);
  const calm = await view();
  must(
    calm.stream.each.length === 30 &&
      calm.stream.each.every((r) => r[2] === 'landed') &&
      calm.incidents.length === 0,
    'all thirty landed and nothing is reported',
  );

  say('4. Someone edits the condition in n8n: “email” becomes “mail”');
  await lab.api(`/workflows/${made.id}`, { method: 'PUT', body: file('$json.body.mail') });
  await lab.api(`/workflows/${made.id}/activate`, { method: 'POST', body: {} });
  await pause(2_000);
  await buy(6);
  const runs = (await lab.api(`/executions?limit=6&workflowId=${made.id}`)) as {
    data: { status: string }[];
  };
  must(
    runs.data.every((r) => r.status === 'success'),
    'n8n calls all six runs a success',
  );
  const lateFrom = Date.now();
  let hurt = await view();
  const settled = (): boolean => hurt.stream.each.filter((r) => r[2] === 'missing').length === 6;
  while (!settled() && Date.now() - lateFrom < 60_000) {
    await pause(1_000);
    nf.stores.client(client).db.run('UPDATE flows SET next_at = 0');
    await nf.round();
    hurt = await view();
  }
  const [incident] = hurt.incidents;
  say(`5. Found: ${incident!.headline}. ${incident!.because}`);
  const detail = await ask<{
    culprit: { gap: string; changes: { words: string; before: string; after: string }[] } | null;
    records: { id: string }[];
  }>('GET', `c/${client}/flows/${flow}/incident/${incident!.id}`);
  must(detail.records.length === 6, 'exactly the six lost orders are named');
  must(/Has email/.test(incident!.because), 'the step is named');
  must(
    detail.culprit !== null && /Has email/.test(detail.culprit.changes[0]!.words),
    'the change that caused it is named',
  );
  say(
    `   ${detail.culprit!.changes[0]!.words}: ${detail.culprit!.changes[0]!.before} → ${detail.culprit!.changes[0]!.after}`,
  );

  const records = detail.records.map((r) => r.id);
  const rehearsal = await ask<{
    rehearsals: { steps: { do: string; body?: Json; after?: string }[] }[];
    proof: { rebuilt: number; tried: number }[];
  }>('POST', `c/${client}/flows/${flow}/rehearse`, { records });
  say(
    `6. The rehearsal rebuilt ${rehearsal.proof.map((p) => `${p.rebuilt} of ${p.tried}`).join(' and ')} past ones exactly`,
  );
  must(
    rehearsal.rehearsals.every((r) => r.steps.every((s) => s.do === 'send')),
    'both missing things can be made for all six',
  );
  must(bench.rows('invoices').length === 30, 'the rehearsal itself sent nothing');
  await ask('POST', `c/${client}/flows/${flow}/approve`, { records, incident: incident!.id });
  await Promise.all(nf.jobs);
  for (const place of ['invoices', 'mails']) {
    const numbers = bench.rows(place).map((r) => String(r.row['order']));
    must(
      numbers.length === 36 && new Set(numbers).size === 36,
      `36 ${place} for 36 orders, none twice`,
    );
  }
  must(
    bench.rows('mails').every((m) => /Invoice invoices-\d+\.$/.test(String(m.row['text']))),
    'every email carries the number of its own invoice',
  );
  nf.stores.client(client).db.run('UPDATE flows SET next_at = 0');
  await nf.round();
  const healed = await view();
  must(
    healed.stream.each.every((r) => r[2] === 'landed') &&
      healed.incidents[0]!.how_closed === 'put back',
    'everything has landed and the incident closed by itself',
  );
  writeFileSync(
    'docs/measured/journey.md',
    `# The whole way with a real n8n\n\nPrinted by \`node lab/journey.ts\` with n8n 2.49.9 on this computer. The shop, the ledger and the mail log are stand-ins.\n\n\`\`\`text\n${said.join('\n')}\n\`\`\`\n`,
  );
} finally {
  await nf.stop();
  await lab.stop();
  await bench.stop();
  rmSync(folder, { recursive: true, force: true });
}
