import { describe, expect, it } from 'vitest';
import { demoPrinter, draftPromise, sentenceText, type DraftEnd } from '../src/index.ts';

const T = Date.UTC(2026, 11, 1);
const MIN = 60_000;
const noun = { one: 'order', many: 'orders' };
const print = demoPrinter('d');
const source = Array.from({ length: 60 }, (_, i) => ({
  at: T + i * 5 * MIN,
  row: {
    id: 5000 + i,
    number: `#${i}`,
    total_cents: 1000 + i * 37,
    email: `p${i}@example.com`,
    status: i % 6 === 5 ? 'pending' : 'paid',
    note: '',
  },
}));
const made = (
  change: (i: number, row: Record<string, unknown>) => Record<string, unknown> | null = (_, r) => r,
): DraftEnd => ({
  end: 'inv',
  noun: { one: 'invoice', many: 'invoices' },
  rows: source.flatMap((s, i) => {
    if (s.row.status === 'pending') return [];
    const row = change(i, {
      uid: `x${i}`,
      reference: `order/${s.row.id}`,
      amount: (s.row.total_cents / 100).toFixed(2),
      mail: s.row.email,
    });
    return row ? [{ at: s.at + 20_000 + i * 900, row }] : [];
  }),
});
const draft = (end: DraftEnd) => draftPromise({ noun, source, ends: [end], print });

describe('the first draft of a promise', () => {
  it('finds the ID inside a longer text, cents against euros, and a fair limit', () => {
    const { promise, evidence } = draft(made());
    const [d] = promise.to;
    expect(d!.identity).toEqual({ from: 'id', to: 'reference', as: 'last-part' });
    expect(d!.same).toEqual(
      expect.arrayContaining([
        { from: 'total_cents', to: 'amount', as: 'cents' },
        { from: 'email', to: 'mail' },
      ]),
    );
    expect(promise.withinMs).toBe(2 * MIN);
    expect(sentenceText(promise)).toMatch(
      /^Every order makes one invoice within 2 minutes, with the same /,
    );
    for (const e of evidence) expect(e.confidence).toBeGreaterThan(0.2);
  });
  it('asks about a group that never arrives, and does not decide', () => {
    const { promise, questions } = draft(made());
    expect(promise.when).toEqual([]);
    expect(questions[0]!.words).toBe(
      '10 orders with “status” pending never arrived. Is that on purpose?',
    );
  });
  it('asks about a field that is empty now and then', () => {
    const { questions, promise } = draft(made((i, r) => (i % 20 === 0 ? { ...r, mail: '' } : r)));
    expect(questions.some((q) => q.fill?.field === 'mail')).toBe(true);
    expect(promise.to[0]!.filled).not.toContain('mail');
  });
  it('does not promise that two clocks agree', () => {
    const quick: DraftEnd = {
      ...made(),
      rows: source.map((x) => ({
        at: x.at + 300,
        row: {
          ref: x.row.number,
          total: x.row.total_cents,
          created_at: new Date(x.at + 300).toISOString(),
        },
      })),
    };
    const timed = source.map((x) => ({
      at: x.at,
      row: { ...x.row, created_at: new Date(x.at).toISOString() },
    }));
    const { promise } = draftPromise({ noun, source: timed, ends: [quick], print });
    expect(promise.to[0]!.same.map((p) => p.to)).toEqual(['total']);
  });
  it('never takes an amount or a name for an ID', () => {
    const { promise } = draft(made((_, r) => ({ amount: r['amount'], mail: 'same@example.com' })));
    expect(promise.to[0]!.identity).toBeNull();
    expect(promise.to[0]!.same.map((s) => s.to)).toContain('amount');
  });
});
