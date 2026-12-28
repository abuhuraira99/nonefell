import { expect, it } from 'vitest';
import type { Leg, Promise_ } from '@nonefell/engine';
import { legsOf, lookFor, promiseOf, shopOnly, startDesk, type Json } from './faults.ts';
import { NOW } from './town.ts';

/** Each of these was a real fault once, found by a review. */
const MIN = 60_000;

it('follows an order that is paid after it came in', async () => {
  const d = await startDesk('new-form');
  const p = promiseOf(d);
  const when = [
    { field: 'status', op: 'is', prints: [d.store.print('paid')], words: 'status is paid' },
  ];
  await d.ask('PATCH', d.flowPath, { promise: { ...p, when } });
  const o = shopOnly(d.town, NOW + 1_000, { status: 'pending' });
  await lookFor(d, NOW + MIN);
  expect(legsOf(d, o.id).state).toBe('not-promised');
  o.row['status'] = 'paid';
  for (let i = 2; i < 16; i += 1) await lookFor(d, NOW + i * MIN);
  expect(legsOf(d, o.id).state).toBe('missing');
  await d.close();
});

it('goes on watching the other places when one has a wrong value', async () => {
  const d = await startDesk('new-form');
  await lookFor(d, NOW);
  const o = shopOnly(d.town, NOW + 1_000);
  d.town.week.ends.add(
    'sheet',
    { Order: o.row['number'], Customer: 'x', Total: 1, Invoice: '' },
    NOW + 2_000,
  );
  for (let i = 1; i < 14; i += 1) await lookFor(d, NOW + i * MIN);
  const { state, legs } = legsOf(d, o.id);
  expect(state).toBe('missing');
  expect(legs.map((l: Leg) => l.state)).toEqual(['missing', 'changed', 'missing']);
  await d.close();
});

it('doesn’t call an order landed because the same customer bought the same again', async () => {
  const d = await startDesk('new-form');
  await lookFor(d, NOW);
  const a = shopOnly(d.town, NOW + 1_000);
  d.town.week.ends.add(
    'invoices',
    {
      invoice: 'WEB2-1',
      order: 'WEB2-501',
      customer: (a.row['customer'] as Json)['name'],
      country: 'GB',
      total: a.row['total'],
    },
    NOW + 20_000,
  );
  for (let i = 1; i < 14; i += 1) await lookFor(d, NOW + i * MIN);
  expect(legsOf(d, a.id).legs[0]!.state).not.toBe('landed');
  expect(legsOf(d, a.id).state).toBe('missing');
  await d.close();
});

it('counts a record once in the report, however often the promise is saved', async () => {
  const d = await startDesk('new-form');
  await lookFor(d, NOW);
  const totals = async (): Promise<Json> =>
    (await d.ask<{ totals: Json }>('GET', `api/c/${d.client}/report/2026-12`)).body.totals;
  const before = await totals();
  for (let i = 0; i < 3; i += 1) {
    await d.ask('PATCH', d.flowPath, { promise: promiseOf(d) });
    await lookFor(d, NOW);
  }
  expect(await totals()).toEqual(before);
  await d.close();
});

it('hears about an order again when “only late” turns into missing', async () => {
  const d = await startDesk('new-form');
  await lookFor(d, NOW);
  const o = shopOnly(d.town, NOW + 1_000);
  await lookFor(d, NOW + 3 * MIN);
  const open = (): { id: string }[] =>
    d.store.db.all<{ id: string }>(
      'SELECT id FROM incidents JOIN incident_records ON incident = id WHERE record = ? AND closed IS NULL',
      o.id,
    );
  expect(legsOf(d, o.id).state).toBe('late');
  await d.ask('POST', `${d.flowPath}/verdict/${open()[0]!.id}`, { verdict: 'false-alarm' });
  await lookFor(d, NOW + 4 * MIN);
  expect(open()).toHaveLength(0);
  for (let i = 5; i < 14; i += 1) await lookFor(d, NOW + i * MIN);
  expect(open()).toHaveLength(1);
  await d.close();
});

it('gives a shared inbox address to every flow that reads it', async () => {
  const d = await startDesk('new-form');
  const inbox = (
    await d.ask<{ id: string; address: string }>('POST', `api/c/${d.client}/ends`, {
      kind: 'inbox',
      name: 'Orders by trigger',
      settings: {},
    })
  ).body;
  const p = promiseOf(d);
  const add = async (name: string, i: number): Promise<string> => {
    const promise: Promise_ = { ...p, to: [{ ...p.to[i]!, same: [], filled: [] }] };
    return (
      await d.ask<{ id: string }>('POST', `api/c/${d.client}/flows`, {
        name,
        source: inbox.id,
        promise,
      })
    ).body.id;
  };
  const flows = [await add('To the ledger', 0), await add('To the sheet', 1)];
  await d.running.round();
  await d.ask('POST', new URL(inbox.address).pathname.slice(1), { number: '#77001', total: 5 });
  for (let i = 1; i < 6; i += 1) {
    d.town.clock.now = NOW + i * MIN;
    await d.running.round();
  }
  for (const f of flows)
    expect(
      d.store.db.one<{ n: number }>('SELECT count(*) AS n FROM departures WHERE flow = ?', f)!.n,
    ).toBe(1);
  // Both have read it, so the readable copy is gone.
  expect(d.store.db.one<{ n: number }>('SELECT count(*) AS n FROM inbox')!.n).toBe(0);
  await d.close();
});
