import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { connectAll, NOW, openDesk, OWNER, Town, type Desk } from './town.ts';

type Json = Record<string, unknown>;
let desk: Desk;
afterEach(() => desk?.close());

async function start(town: Town): Promise<Desk> {
  const d = await openDesk(town);
  d.cookie = (await d.ask('POST', 'api/setup', { code: 'letmein', ...OWNER })).cookie!;
  return d;
}
interface FlowView {
  incidents: {
    id: string;
    headline: string;
    because: string;
    records: number;
    closed: number | null;
    how_closed: string | null;
    kind: string;
    step: string;
  }[];
  seeing: { view: string; words: string };
  stream: { total: number; each: [string, number, string, number][] };
}

describe('from connecting to confirmed', () => {
  it('finds the seven, names the cause, and puts each back once', async () => {
    const town = new Town('new-form');
    desk = await start(town);
    const at = await connectAll(desk, { write: true });
    expect(at.sentence).toMatch(/^Every order makes one invoice, one row and one email within/);
    const c = `api/c/${at.client}/flows/${at.flow}`;
    expect((await desk.running.round()).flows).toBe(1);
    const view = (await desk.ask<FlowView>('GET', c)).body;
    expect(view.stream.total).toBe(200);
    expect(view.incidents).toHaveLength(1);
    const [incident] = view.incidents;
    expect(incident!.headline).toBe('7 orders didn’t arrive');
    expect(incident!.because).toContain('contact_email');
    expect(incident!.step).toBe('Has email');
    expect(view.seeing.view).toBe('every-record');

    const lost = view.stream.each.filter((r) => r[2] === 'missing').map((r) => r[0]);
    expect(new Set(lost)).toEqual(new Set(town.week.answer.lost));

    // The rehearsal shows what would leave, and nothing leaves.
    const before = town.calls.filter((x) => x.method === 'POST').length;
    const rehearsal = (
      await desk.ask<{
        rehearsals: { steps: { do: string; body?: Json; after?: string; why?: string }[] }[];
        proof: { rebuilt: number; tried: number }[];
      }>('POST', `${c}/rehearse`, { records: lost.slice(0, 1) })
    ).body;
    expect(rehearsal.rehearsals[0]!.steps.map((s) => s.do)).toEqual(['send', 'send', 'send']);
    expect(rehearsal.rehearsals[0]!.steps[0]!.body).toMatchObject({
      order: expect.stringMatching(/^#\d+$/) as string,
    });
    expect(rehearsal.proof.every((p) => p.rebuilt === p.tried && p.tried >= 5)).toBe(true);
    expect(town.calls.filter((x) => x.method === 'POST')).toHaveLength(before);

    const { replay } = (
      await desk.ask<{ replay: string }>('POST', `${c}/approve`, {
        records: lost,
        incident: incident!.id,
      })
    ).body;
    await Promise.all(desk.running.jobs);
    const done = (
      await desk.ask<{ state: string; sends: { state: string }[] }>('GET', `${c}/replay/${replay}`)
    ).body;
    if (done.state !== 'done') console.log(JSON.stringify(done, null, 1).slice(0, 1500));
    expect(done.state).toBe('done');
    expect(done.sends).toHaveLength(21);
    expect(done.sends.every((s) => s.state === 'confirmed')).toBe(true);
    for (const end of ['invoices', 'sheet', 'mail'] as const) {
      const field = { invoices: 'order', sheet: 'Order', mail: 'order' }[end];
      const numbers = town.week.ends[end].map((r) => String(r.row[field]));
      expect(numbers).toHaveLength(200);
      expect(new Set(numbers).size).toBe(200);
    }
    // Approving the same again sends nothing.
    const again = (
      await desk.ask<{ replay: string }>('POST', `${c}/approve`, {
        records: lost,
        incident: incident!.id,
      })
    ).body;
    await Promise.all(desk.running.jobs);
    expect(
      (await desk.ask<{ state: string }>('GET', `${c}/replay/${again.replay}`)).body.state,
    ).toBe('nothing');
    expect(town.week.ends.mail).toHaveLength(200);

    town.clock.now = NOW + 5 * 60_000;
    await desk.running.round();
    const healed = (await desk.ask<FlowView>('GET', c)).body.incidents[0]!;
    expect(healed.how_closed).toBe('put back');
    const report = (
      await desk.ask<{ totals: Json; losses: { value: unknown }[] }>(
        'GET',
        `api/c/${at.client}/report/2026-12`,
      )
    ).body;
    expect(report.totals).toMatchObject({ lost: 7, putBack: 7, open: 0, followed: 200 });
    expect(report.losses[0]!.value).toBeNull();
  });

  it('refuses without the separate permission to write', async () => {
    desk = await start(new Town('new-form'));
    const at = await connectAll(desk);
    await desk.running.round();
    const c = `api/c/${at.client}/flows/${at.flow}`;
    const lost = desk.town.week.answer.lost;
    const r = (
      await desk.ask<{ rehearsals: { steps: { do: string; why: string }[] }[] }>(
        'POST',
        `${c}/rehearse`,
        { records: lost },
      )
    ).body;
    expect(
      r.rehearsals
        .flatMap((x) => x.steps)
        .every((s) => s.do === 'refuse' && /only read/.test(s.why)),
    ).toBe(true);
    await desk.ask('POST', `${c}/approve`, { records: lost });
    await Promise.all(desk.running.jobs);
    expect(desk.town.calls.filter((x) => x.method === 'POST')).toHaveLength(0);
  });

  it('stops after the first one when it cannot be confirmed', async () => {
    const town = new Town('new-form');
    desk = await start(town);
    const at = await connectAll(desk, { write: true });
    await desk.running.round();
    town.mood = (url, init) =>
      url.host === 'ledger.example' && init.method === 'POST'
        ? new Response('{}', { status: 422 })
        : undefined;
    const c = `api/c/${at.client}/flows/${at.flow}`;
    const { replay } = (
      await desk.ask<{ replay: string }>('POST', `${c}/approve`, { records: town.week.answer.lost })
    ).body;
    await Promise.all(desk.running.jobs);
    const r = (
      await desk.ask<{ state: string; note: string; sends: { state: string }[] }>(
        'GET',
        `${c}/replay/${replay}`,
      )
    ).body;
    expect(r.state).toBe('stopped');
    expect(r.sends.filter((s) => s.state === 'failed')).toHaveLength(1);
    expect(r.sends.filter((s) => s.state === 'refused')).toHaveLength(20);
    expect(town.calls.filter((x) => x.method === 'POST')).toHaveLength(1);
  });
});

describe('what it keeps', () => {
  it('keeps no readable customer anywhere, unless a field was chosen', async () => {
    const town = new Town('new-form');
    desk = await start(town);
    const errors: string[] = [];
    const real = console.error;
    console.error = (...x: unknown[]): void => void errors.push(x.join(' '));
    try {
      const at = await connectAll(desk, { write: true, keep: ['country'] });
      expect(at.keepable).toContain('country');
      expect(at.keepable.join()).not.toMatch(/mail|name/);
      await desk.running.round();
      await desk.ask('POST', `api/c/${at.client}/flows/${at.flow}/approve`, {
        records: town.week.answer.lost,
      });
      await Promise.all(desk.running.jobs);
      town.mood = () => 'drop-before';
      await desk.running.round();
      for (const store of [desk.running.stores.client(at.client).db, desk.running.stores.desk])
        store.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } finally {
      console.error = real;
    }
    const files = readdirSync(desk.folder, { recursive: true })
      .map(String)
      .filter((f) => f.includes('.db'));
    const bytes = `${files.map((f) => readFileSync(join(desk.folder, f)).toString('latin1')).join('\n')}\n${errors.join('\n')}`;
    expect(bytes.length).toBeGreaterThan(100_000);
    const people = town.week.orders.flatMap((o) => {
      const { customer, number } = o.row as {
        customer: { name: string; email: string };
        number: string;
      };
      return [customer.email, customer.name, number];
    });
    // A “#” is also byte 35, which is common in the headers of a database page. So an order number
    // only counts when it stands in text: something printable before it, and no more digits after it.
    const found = people.flatMap((x) => {
      const text = Buffer.from(x).toString('latin1');
      const at = /^#\d+$/.test(x)
        ? bytes.search(new RegExp(`(?<=[\\x20-\\x7e])${text}(?![0-9a-z])`))
        : bytes.indexOf(text);
      return at < 0 ? [] : [JSON.stringify(bytes.slice(at - 24, at + x.length + 24))];
    });
    expect(found).toEqual([]);
    for (const secret of ['read-orders', 'write-mail', 'n8n-secret-key', OWNER.password])
      expect(bytes).not.toContain(secret);
    expect(bytes).toContain('"v":"GB"');
  });

  it('removes a client completely', async () => {
    desk = await start(new Town('new-form'));
    const at = await connectAll(desk);
    await desk.running.round();
    expect((await desk.ask('DELETE', `api/clients/${at.client}`, { name: 'wrong' })).status).toBe(
      400,
    );
    expect(
      (await desk.ask('DELETE', `api/clients/${at.client}`, { name: 'Fern & Tallow' })).status,
    ).toBe(200);
    expect(readdirSync(join(desk.folder, 'clients'))).toEqual([]);
    expect((await desk.ask('GET', `api/c/${at.client}`)).status).toBe(404);
  });
});

describe('not being able to see', () => {
  it('says so instead of calling records lost', async () => {
    const town = new Town('new-form');
    desk = await start(town);
    const at = await connectAll(desk);
    await desk.running.round();
    const c = `api/c/${at.client}/flows/${at.flow}`;
    town.mood = (url) =>
      url.host === 'sheet.example' ? new Response('{}', { status: 401 }) : undefined;
    for (let i = 1; i <= 30; i += 1) {
      town.clock.now = NOW + i * 60_000;
      if (i < 5) town.order(town.clock.now - 1_000);
      await desk.running.round();
    }
    const view = (await desk.ask<FlowView>('GET', c)).body;
    const fresh = view.stream.each.filter((r) => r[1] > NOW);
    expect(fresh).toHaveLength(4);
    expect(fresh.every((r) => r[2] === 'cant-tell')).toBe(true);
    const blind = view.incidents.find((i) => i.kind === 'blind')!;
    expect(blind.because).toMatch(/turned Nonefell away/);
    // It comes back, reads what it missed, and everything is settled.
    town.mood = undefined;
    town.clock.now += 11 * 60_000;
    await desk.running.round();
    const after = (await desk.ask<FlowView>('GET', c)).body;
    expect(after.stream.each.filter((r) => r[1] > NOW).every((r) => r[2] === 'landed')).toBe(true);
    expect(after.incidents.find((i) => i.kind === 'blind')!.closed).not.toBeNull();
  });
});
