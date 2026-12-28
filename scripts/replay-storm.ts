import { fork } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Trouble } from '@nonefell/connectors';
import { Rng } from '../packages/world/src/index.ts';
import { approve, carryOn } from '../packages/service/src/put-back.ts';
import { look } from '../packages/service/src/watch.ts';
import { connectAll, openDesk, OWNER, Town } from '../packages/service/test/town.ts';

/**
 * Puts thousands of records back while the power fails at random moments.
 *
 *   node scripts/replay-storm.ts [records]
 *
 * A cut can hit before a message leaves, after the other side has done the
 * work but before its answer arrives, while waiting, and while looking. After
 * each cut the service starts again and only has its journal to go by. At the
 * end every row at every destination is counted.
 */
class PowerCut extends Error {}

const wanted = Number(process.argv[2] ?? 10_000);
const PER_TOWN = 250;
const PARTS = 4;
type Network = 'usual' | 'hostile';

interface Tally {
  records: number;
  sends: number;
  cuts: number;
  doubles: number;
  missing: number;
  confirmed: number;
  wasThere: number;
  unsure: number;
  refused: number;
  failed: number;
  /** Refused before anything was planned, such as too few past examples. */
  notPlanned: number;
}

async function town(seed: number, network: Network, tally: Tally): Promise<void> {
  const rng = new Rng(seed * 31 + 7);
  const t = new Town('edited-condition', seed, { runs: PER_TOWN + 300, lost: PER_TOWN });
  const desk = await openDesk(t);
  const quiet = console.error;
  console.error = () => undefined;
  try {
    desk.cookie = (await desk.ask('POST', 'api/setup', { code: 'letmein', ...OWNER })).cookie!;
    const at = await connectAll(desk, { write: true });
    await desk.running.round();
    const store = desk.running.stores.client(at.client);
    // Rows that were written, and that the other side doesn't show yet.
    const later: { at: number; add: () => void }[] = [];
    let live = true;
    const settle = (): void => {
      for (const x of later.filter((l) => l.at <= t.clock.now)) x.add();
      for (let i = later.length - 1; i >= 0; i -= 1)
        if (later[i]!.at <= t.clock.now) later.splice(i, 1);
    };
    t.mood = (url, init) => {
      settle();
      if (!live) return undefined;
      const sending = init.method === 'POST';
      if (rng.chance(sending ? 0.12 : 0.01)) {
        tally.cuts += 1;
        throw new PowerCut();
      }
      if (sending && rng.chance(0.12)) {
        tally.cuts += 1;
        return 'cut-after';
      }
      if (rng.chance(0.03)) return new Response('{}', { status: 503 });
      if (sending && rng.chance(0.04)) return 'drop-after';
      if (sending && rng.chance(0.03)) return 'drop-before';
      if (sending && rng.chance(0.06)) {
        // The answer is lost, and the work is done a moment later.
        const wait = network === 'usual' ? rng.int(100, 4_500) : rng.int(100, 60_000);
        const again = { url: String(url), init };
        later.push({ at: t.clock.now + wait, add: () => t.apply(new URL(again.url), again.init) });
        return 'swallow';
      }
      return undefined;
    };
    t.onCut = () => new PowerCut();
    // When a replay stops by itself, a person looks at it and presses again for what is still missing.
    for (let press = 0; press < 60; press += 1) {
      live = false;
      await look(store, at.flow, desk.running.watcher);
      const open = store.db
        .all<{ id: string }>(
          "SELECT id FROM departures WHERE flow = ? AND state = 'missing'",
          at.flow,
        )
        .map((r) => r.id);
      if (open.length === 0) break;
      const replay = await approve(store, at.flow, null, open, 'A person', desk.running.watcher);
      live = true;
      let state = 'first';
      while (state === 'first' || state === 'rest') {
        await carryOn(store, replay, desk.running.watcher).catch((e: unknown) => {
          // The service treats an unreachable place the same way, and goes on in its next round.
          if (!(e instanceof PowerCut) && !(e instanceof Trouble)) throw e;
        });
        state = store.db.one<{ state: string }>(
          'SELECT state FROM replays WHERE id = ?',
          replay,
        )!.state;
      }
      if (state === 'nothing') break;
    }
    live = false;
    t.clock.now += 120_000;
    settle();

    const lost = new Set(
      t.week.answer.lost.map((id) => String(t.week.orders.find((o) => o.id === id)!.row['number'])),
    );
    const states = new Map(
      store.db
        .all<{ record: string; end: string; state: string }>(
          'SELECT record, end, state FROM sends ORDER BY rowid',
        )
        .map((s) => [`${s.record}|${s.end}`, s.state]),
    );
    tally.records += lost.size;
    for (const [end, field] of [
      ['invoices', 'order'],
      ['sheet', 'Order'],
      ['mail', 'order'],
    ] as const) {
      const count = new Map<string, number>();
      for (const r of t.week.ends[end])
        count.set(String(r.row[field]), (count.get(String(r.row[field])) ?? 0) + 1);
      for (const id of t.week.answer.lost) {
        const number = String(t.week.orders.find((o) => o.id === id)!.row['number']);
        const state = states.get(`${id}|${at.ends[end]}`);
        const n = count.get(number) ?? 0;
        tally.sends += 1;
        if (n > 1) tally.doubles += 1;
        if (state === 'confirmed') tally.confirmed += 1;
        if (state === 'was-there') tally.wasThere += 1;
        if (state === 'unsure') tally.unsure += 1;
        if (state === 'refused') tally.refused += 1;
        if (state === 'failed') tally.failed += 1;
        if (state === undefined) tally.notPlanned += 1;
        // It said "done" and nothing is there: the worst kind of wrong.
        if ((state === 'confirmed' || state === 'was-there') && n === 0) tally.missing += 1;
      }
    }
  } finally {
    console.error = quiet;
    await desk.close();
  }
}

const empty = (): Tally => ({
  records: 0,
  sends: 0,
  cuts: 0,
  doubles: 0,
  missing: 0,
  confirmed: 0,
  wasThere: 0,
  unsure: 0,
  refused: 0,
  failed: 0,
  notPlanned: 0,
});
/** Every town has its own seed, so the work can be shared out and still be the same work. */
const jobs = (['usual', 'hostile'] as const).flatMap((network) =>
  Array.from(
    { length: Math.ceil((network === 'usual' ? wanted : wanted / 5) / PER_TOWN) },
    (_, i) => ({
      network,
      seed: i + 1 + (network === 'hostile' ? 5_000 : 0),
    }),
  ),
);
type Results = Record<Network, Tally>;
const part = process.argv[3];
if (part !== undefined) {
  const mine: Results = { usual: empty(), hostile: empty() };
  for (const [i, j] of jobs.entries())
    if (i % PARTS === Number(part)) await town(j.seed, j.network, mine[j.network]);
  process.send?.(mine);
  process.disconnect?.();
  await new Promise(() => undefined);
}
const results: Results = { usual: empty(), hostile: empty() };
await Promise.all(
  Array.from(
    { length: PARTS },
    (_, i) =>
      new Promise<void>((ok, no) => {
        let got = false;
        const child = fork(import.meta.filename, [String(wanted), String(i)]);
        child.on('message', (m) => {
          got = true;
          for (const network of ['usual', 'hostile'] as const)
            for (const [k, v] of Object.entries((m as Results)[network]))
              results[network][k as keyof Tally] += v;
          child.kill();
          ok();
        });
        child.on('exit', () => got || no(new Error(`Part ${i} stopped early`)));
      }),
  ),
);
const n = (x: number): string => x.toLocaleString('en-US');
const row = (name: string, f: (t: Tally) => number): string =>
  `| ${name} | ${n(f(results.usual))} | ${n(f(results.hostile))} |`;
writeFileSync(
  'docs/measured/replay.md',
  `# Putting records back while the power fails

Measured with \`node scripts/replay-storm.ts ${wanted}\`. Every service in it is invented. The code that does the sending is the one the service uses.

Each lost order needs an invoice, a row and an email. The run is cut at random: before a message leaves, after the other side has done the work and before its answer arrives, while looking and while waiting. Then it starts again with nothing but its journal.

**Usual network:** a new row can be read back within the time the connector states. **Hostile network:** work can be done up to a minute after the line went dead, which is longer than the connector states.

| | Usual | Hostile |
| --- | ---: | ---: |
${row('Lost orders', (t) => t.records)}
${row('Things to make (three per order)', (t) => t.sends)}
${row('Power cuts', (t) => t.cuts)}
${row('**Made twice**', (t) => t.doubles)}
${row('Reported done, and not there', (t) => t.missing)}
${row('Made and confirmed at the far end', (t) => t.confirmed)}
${row('Found already there, so not sent', (t) => t.wasThere)}
${row('Handed to a person, because nobody can say', (t) => t.unsure)}
${row('Not sent, because something before it failed or stopped', (t) => t.refused)}
${row('Gave up after several tries', (t) => t.failed)}
${row('Refused before planning, with a reason', (t) => t.notPlanned)}

The sheet can't refuse a repeat. So when the line goes dead while a row is being sent, and the row isn't there afterwards, Nonefell doesn't try again. A person looks and decides. That costs some work, and it is why nothing is made twice even when the other side is slower than it says. The invoice and mail services accept a repeat key, so there a second try is harmless.
`,
);
console.log(results);
