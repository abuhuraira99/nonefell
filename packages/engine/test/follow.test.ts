import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  arrival,
  demoPrinter,
  departure,
  follow,
  type Arrival,
  type Departure,
  type Promise_,
  type Sight,
} from '../src/index.ts';

const print = demoPrinter('test');
const MIN = 60_000;
const promise: Promise_ = {
  noun: { one: 'order', many: 'orders' },
  when: [],
  withinMs: 10 * MIN,
  graceMs: 10 * MIN,
  to: [
    {
      end: 'sheet',
      noun: { one: 'row', many: 'rows' },
      count: 1,
      identity: { from: 'number', to: 'Order' },
      same: [{ from: 'total', to: 'Total' }],
      filled: ['Email'],
    },
  ],
};
const order = (n: number, at: number, more: Record<string, unknown> = {}): Departure =>
  departure(
    {
      id: `o${n}`,
      at,
      row: { number: `#${n}`, total: n * 3, email: `p${n}@example.com`, ...more },
    },
    promise,
    print,
  );
const row = (n: number, at: number, more: Record<string, unknown> = {}, id = `r${n}`): Arrival =>
  arrival(
    {
      id,
      at,
      row: { Order: `#${n}`, Total: `${(n * 3).toFixed(2)}`, Email: `p${n}@example.com`, ...more },
    },
    promise.to[0]!,
    print,
  );
const seen = (readThrough: number, more: Partial<Sight> = {}): Sight[] => [
  { end: 'sheet', readThrough, ...more },
];
const NOW = 100 * MIN;
const run = (
  departures: Departure[],
  arrivals: Arrival[],
  now = NOW,
  sights = seen(now),
  p = promise,
) => follow({ promise: p, departures, arrivals, sights, now });

describe('states', () => {
  it('lands when the row is there, on time, with the same total', () => {
    expect(run([order(1, 0)], [row(1, 2 * MIN)]).judgements[0]!.state).toBe('landed');
  });
  it('waits, then calls it late, then missing', () => {
    expect(run([order(1, 0)], [], 5 * MIN).judgements[0]!.state).toBe('on-way');
    expect(run([order(1, 0)], [], 15 * MIN).judgements[0]!.state).toBe('late');
    expect(run([order(1, 0)], [], 21 * MIN).judgements[0]!.state).toBe('missing');
  });
  it('never calls something missing that it could not see', () => {
    for (const sights of [
      [],
      seen(5 * MIN),
      seen(NOW, { clouded: 'The reader sees fewer rows than before' }),
      seen(NOW, { holes: [[1 * MIN, 9 * MIN]] }),
    ]) {
      const [j] = run([order(1, 0)], [], NOW, sights).judgements;
      expect(j!.state).toBe('cant-tell');
      expect(j!.legs[0]!.why).toBeTruthy();
    }
  });
  it('finds doubles, late ones and changed values', () => {
    const r = run(
      [order(1, 0), order(2, 0), order(3, 0), order(4, 0)],
      [
        row(1, MIN),
        row(1, 2 * MIN, {}, 'r1b'),
        row(2, 40 * MIN),
        row(3, MIN, { Total: 1 }),
        row(4, MIN, { Email: '' }),
      ],
    );
    expect(r.judgements.map((j) => j.state)).toEqual(['doubled', 'late', 'changed', 'changed']);
    expect(r.judgements[2]!.legs[0]!.changes).toEqual([
      { from: 'total', to: 'Total', how: 'different' },
    ]);
    expect(r.judgements[3]!.legs[0]!.emptyFields).toEqual(['Email']);
  });
  it('recognises the expression itself and junk values', () => {
    const r = run(
      [order(1, 0), order(2, 0)],
      [row(1, MIN, { Total: '{{ $json.total }}' }), row(2, MIN, { Total: 'undefined' })],
    );
    expect(r.judgements.map((j) => j.legs[0]!.changes![0]!.how)).toEqual(['literal', 'junk']);
  });
  it('reports arrivals that nobody sent, but not old ones', () => {
    const r = follow({
      promise,
      departures: [order(1, 50 * MIN)],
      arrivals: [row(1, 51 * MIN), row(9, 80 * MIN), row(8, 2 * MIN)],
      sights: seen(NOW),
      now: NOW,
      departuresFrom: 40 * MIN,
    });
    expect(r.strangers.map((s) => s.id)).toEqual(['r9']);
  });
  it('counts a repeated trigger as one record and accepts its newer values', () => {
    const r = run(
      [order(1, 0), { ...order(1, MIN, { total: 77 }), id: 'again' }],
      [row(1, 2 * MIN, { Total: 77 })],
    );
    expect(r.judgements).toHaveLength(1);
    expect(r.repeats).toBe(1);
    expect(r.judgements[0]!.state).toBe('landed');
  });
  it('says so when a row arrived and was removed', () => {
    const [j] = run([order(1, 0)], [{ ...row(1, MIN), goneAt: 30 * MIN }]).judgements;
    expect(j!.state).toBe('missing');
    expect(j!.legs[0]!.why).toMatch(/removed/);
  });
  it('allows for a clock that runs ahead or behind', () => {
    const ahead = run([order(1, 0)], [row(1, 14 * MIN)], NOW, seen(NOW, { skewMs: 5 * MIN }));
    expect(ahead.judgements[0]!.state).toBe('landed');
  });
  it('leaves out records the promise does not cover', () => {
    const paid: Promise_ = {
      ...promise,
      when: [{ field: 'status', op: 'is', prints: [print('paid')], words: 'paid' }],
    };
    const r = run(
      [order(1, 0, { status: 'Paid' }), order(2, 0, { status: 'draft' })],
      [row(1, MIN)],
      NOW,
      seen(NOW),
      paid,
    );
    expect(r.judgements.map((j) => j.state)).toEqual(['landed', 'not-promised']);
  });
  it('expects one row per line when promised', () => {
    const per: Promise_ = {
      ...promise,
      to: [{ ...promise.to[0]!, count: 'per-part', same: [], filled: [] }],
    };
    const three = departure(
      { id: 'x', at: 0, row: { number: '#1', line_items: [{ a: 1 }, { a: 2 }, { a: 3 }] } },
      per,
      print,
    );
    const two = run([three], [row(1, MIN), row(1, MIN, {}, 'b')], NOW, seen(NOW), per)
      .judgements[0]!;
    expect(two.state).toBe('missing');
    expect(two.legs[0]!.why).toBe('2 of 3 arrived');
  });
});

describe('matching without a shared ID', () => {
  const loose: Promise_ = {
    ...promise,
    to: [
      {
        ...promise.to[0]!,
        identity: null,
        same: [
          { from: 'email', to: 'Email' },
          { from: 'total', to: 'Total' },
        ],
        filled: [],
      },
    ],
  };
  it('uses several fields', () => {
    const orders = Array.from({ length: 40 }, (_, i) => order(i + 1, i * MIN));
    const rows = orders.slice(0, 38).map((_, i) => row(i + 1, i * MIN + 20_000, { Order: '' }));
    const r = run(orders, rows, 200 * MIN, seen(200 * MIN), loose);
    expect(r.counts.landed).toBe(38);
    expect(r.counts.missing).toBe(2);
  });
  it('asks a person when two orders look the same', () => {
    const same = { total: 9, email: 'same@example.com' };
    const orders = [
      order(1, 0, same),
      order(2, 1000, same),
      ...Array.from({ length: 20 }, (_, i) => order(i + 10, i * MIN)),
    ];
    const rows = [
      row(1, MIN, { Order: '', Total: 9, Email: 'same@example.com' }),
      ...Array.from({ length: 20 }, (_, i) => row(i + 10, i * MIN + 5000, { Order: '' })),
    ];
    const r = run(orders, rows, 200 * MIN, seen(200 * MIN), loose);
    expect(['o1', 'o2'].map((id) => r.judgements.find((j) => j.record === id)!.state)).toEqual([
      'cant-tell',
      'cant-tell',
    ]);
    expect(r.counts.landed).toBe(20);
  });
});

describe('properties', () => {
  const world = fc.array(
    fc.record({
      gap: fc.integer({ min: 0, max: 5 * MIN }),
      lag: fc.integer({ min: 0, max: 9 * MIN }),
      copies: fc.integer({ min: 0, max: 3 }),
    }),
    { minLength: 1, maxLength: 60 },
  );
  it('gives the right state to every record, in any order of input', () => {
    fc.assert(
      fc.property(world, fc.integer(), (list, seed) => {
        let mixer = seed;
        let at = 0;
        const departures: Departure[] = [];
        const arrivals: Arrival[] = [];
        list.forEach((x, i) => {
          at += x.gap;
          departures.push(order(i + 1, at));
          for (let c = 0; c < x.copies; c += 1)
            arrivals.push(row(i + 1, at + x.lag, {}, `r${i}-${c}`));
        });
        const now = at + 60 * MIN;
        const mix = <T>(items: T[]): T[] =>
          items
            .map((v) => [(mixer = (Math.imul(mixer, 1103515245) + 12345) | 0), v] as const)
            .sort((a, b) => a[0] - b[0])
            .map(([, v]) => v);
        const r = run(mix(departures), mix(arrivals), now);
        const states = new Map(r.judgements.map((j) => [j.record, j.state]));
        list.forEach((x, i) =>
          expect(states.get(`o${i + 1}`)).toBe(
            x.copies === 0 ? 'missing' : x.copies === 1 ? 'landed' : 'doubled',
          ),
        );
        expect(Object.values(r.counts).reduce((a, b) => a + b, 0)).toBe(list.length);
      }),
      { numRuns: 60 },
    );
  });
});
