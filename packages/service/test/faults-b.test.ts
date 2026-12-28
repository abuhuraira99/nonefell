import { mkdtempSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { approve, carryOn } from '../src/put-back.ts';
import { serve } from '../src/server.ts';
import { Vault } from '../src/vault.ts';
import { lookFor, startDesk, type Json, type Room } from './faults.ts';
import { NOW } from './town.ts';

/** Each of these once made something twice, sent the wrong thing, or got stuck. */
const PLACES = [
  ['invoices', 'order'],
  ['sheet', 'Order'],
  ['mail', 'order'],
] as const;
const twice = (d: Room): number =>
  PLACES.reduce((sum, [end, field]) => {
    const seen = d.town.week.ends[end].map((r) => (r.row as Json)[field]);
    return sum + (seen.length - new Set(seen).size);
  }, 0);
const wait = async (d: Room): Promise<void> => void (await Promise.all(d.running.jobs));

it('makes nothing twice when two flows lead to the same place', async () => {
  const d = await startDesk('new-form', 2);
  const f = d.store.db.one<{ platform: string; source: string; promise: string; targets: string }>(
    'SELECT * FROM flows',
  )!;
  const other = (
    await d.ask<{ id: string }>('POST', `api/c/${d.client}/flows`, {
      name: 'Orders again',
      platform: f.platform,
      platformFlow: 'wf1',
      source: f.source,
      promise: JSON.parse(f.promise),
      targets: JSON.parse(f.targets),
    })
  ).body.id;
  await d.running.round();
  const paths = [d.flowPath, `api/c/${d.client}/flows/${other}`];
  for (const record of d.town.week.answer.lost.slice(0, 4)) {
    await Promise.all(paths.map((p) => d.ask('POST', `${p}/approve`, { records: [record] })));
    await wait(d);
  }
  expect(twice(d)).toBe(0);
  await d.close();
});

it('sends the data of the order itself, not of one that mentions it', async () => {
  const d = await startDesk('new-form');
  const [lost] = d.town.week.answer.lost;
  const row = d.town.week.orders.find((o) => o.id === lost)!.row;
  d.town.order(NOW - 20 * 60_000, { replaces: row['number'] });
  await lookFor(d, NOW);
  const { body } = await d.ask<{ rehearsals: { steps: { body?: Json }[] }[] }>(
    'POST',
    `${d.flowPath}/rehearse`,
    { records: [lost] },
  );
  expect(body.rehearsals[0]!.steps[0]!.body!['order']).toBe(row['number']);
  await d.close();
});

it('sends nothing when the flow was changed after the approval', async () => {
  const d = await startDesk('new-form');
  await lookFor(d, NOW);
  const record = d.town.week.answer.lost[0]!;
  const id = await approve(d.store, d.flow, null, [record], 'x', d.running.watcher);
  const v = d.store.db.one<{ file: string }>('SELECT file FROM versions ORDER BY at DESC LIMIT 1')!;
  d.town.clock.now += 1_000;
  d.store.db.run(
    'INSERT INTO versions (flow, id, at, file) VALUES (?, ?, ?, ?)',
    d.flow,
    'later',
    d.town.clock.now,
    v.file.replaceAll('json.body.total', 'json.body.quantity'),
  );
  const before = d.town.week.ends.invoices.length;
  await carryOn(d.store, id, d.running.watcher);
  expect(d.town.week.ends.invoices.length).toBe(before);
  await d.close();
});

it('refuses an approval for messages nobody has seen', async () => {
  const d = await startDesk('new-form');
  await lookFor(d, NOW);
  const records = d.town.week.answer.lost.slice(0, 1);
  const seen = { [records[0]!]: 'something else' };
  const r = await d.ask<{ error: string }>('POST', `${d.flowPath}/approve`, { records, seen });
  expect(r.status).toBeGreaterThanOrEqual(400);
  expect(r.body.error).toContain('Something changed');
  await d.close();
});

it('carries an interrupted put-back on in the next round', async () => {
  const d = await startDesk('new-form');
  await lookFor(d, NOW);
  const id = await approve(d.store, d.flow, null, d.town.week.answer.lost, 'x', d.running.watcher);
  const state = (): string =>
    d.store.db.one<{ state: string }>('SELECT state FROM replays WHERE id = ?', id)!.state;
  expect(state()).toBe('first');
  await d.running.round();
  await wait(d);
  expect(state()).toBe('done');
  expect(twice(d)).toBe(0);
  await d.close();
});

it('doesn’t start a second service on the same folder', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'nonefell-'));
  const { writeFileSync } = await import('node:fs');
  // Another process that is certainly alive: the one that started this test.
  writeFileSync(join(folder, 'running'), String(process.ppid));
  await expect(
    serve({ folder, port: 0, vault: new Vault(randomBytes(32)), setupCode: 'x' }),
  ).rejects.toThrow('already runs');
});

it('says that the flow is still broken after everything was put back, until somebody mends it', async () => {
  const d = await startDesk('edited-condition');
  await lookFor(d, NOW);
  const id = d.store.db.one<{ id: string }>("SELECT id FROM incidents WHERE kind = 'loss'")!.id;
  await d.ask('POST', `${d.flowPath}/approve`, {
    records: d.town.week.answer.lost,
    incident: id,
  });
  await wait(d);
  await lookFor(d, d.town.clock.now + 60_000);
  const desk = async (): Promise<{ open: unknown[]; still: { mend: string } | null }> =>
    (
      await d.ask<{ flows: { open: unknown[]; still: { mend: string } | null }[] }>(
        'GET',
        `api/c/${d.client}`,
      )
    ).body.flows[0]!;
  const now = await desk();
  expect(now.open).toHaveLength(0);
  expect(now.still?.mend).toContain('has to be “paid” again');
  // The incident keeps what it found, although it shrank while the records went back.
  const i = d.store.db.one<{ headline: string }>(
    'SELECT headline FROM incidents WHERE id = ?',
    id,
  )!;
  expect(i.headline).toContain(String(d.town.week.answer.lost.length));
  await d.ask('POST', `${d.flowPath}/verdict/${id}`, { verdict: 'mended' });
  expect((await desk()).still).toBeNull();
  await d.close();
});
