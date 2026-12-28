import { describe, expect, it } from 'vitest';
import {
  hear,
  leaving,
  nextAct,
  planReplay,
  settled,
  type Judgement,
  type Protection,
  type Send,
} from '../src/index.ts';

const leg = (state: Judgement['state'], more: object = {}) => ({
  end: 'a',
  state,
  arrivals: state === 'landed' ? ['x'] : [],
  expected: 1,
  ...more,
});
const j = (...legs: ReturnType<typeof leg>[]): Judgement => ({
  record: 'r',
  at: 0,
  state: 'missing',
  legs,
});
const native: Protection = { kind: 'native', words: '', keepsKeyMs: 1000 };
const good = new Map([['a', { end: 'a', rebuilt: 20, tried: 20 }]]);
const plan = (l: ReturnType<typeof leg>, p: Protection | null = native, r = good) =>
  planReplay(j(l), p ? new Map([['a', p]]) : new Map(), r).steps[0]!;

describe('the plan', () => {
  it('sends only what is missing', () => {
    expect(plan(leg('missing')).do).toBe('send');
    expect(plan(leg('landed')).do).toBe('leave');
    expect(plan(leg('doubled')).do).toBe('leave');
  });
  it('refuses on every doubt, with a reason', () => {
    const refusals = [
      plan(leg('cant-tell')),
      plan(leg('late')),
      plan(leg('missing', { arrivals: ['one'], expected: 3 })),
      plan(leg('missing', { why: 'It arrived, and was removed afterwards' })),
      plan(leg('missing'), { kind: 'none', words: 'It cannot be searched' }),
      plan(leg('missing'), null),
      plan(leg('missing'), native, new Map()),
      plan(leg('missing'), native, new Map([['a', { end: 'a', rebuilt: 4, tried: 4 }]])),
      plan(leg('missing'), native, new Map([['a', { end: 'a', rebuilt: 19, tried: 20 }]])),
    ];
    for (const r of refusals) {
      expect(r.do).toBe('refuse');
      expect('why' in r && r.why.length > 10).toBe(true);
    }
  });
});

describe('one send', () => {
  const start: Send = {
    id: 's',
    record: 'r',
    end: 'a',
    by: 'look',
    key: 'k',
    state: 'planned',
    attempts: 0,
  };
  const look: Protection = { kind: 'look', words: '', settleMs: 5000 };
  it('looks before it sends', () => {
    expect(nextAct(start, look, 0, false).act).toBe('look');
    expect(settled(hear(start, look, { heard: 'found' }, 0))).toBe(true);
    expect(nextAct(start, look, 0, true).act).toBe('send');
  });
  it('waits and looks again after a silence, and never sends blindly', () => {
    const left = hear(leaving(start, 100), look, { heard: 'no-answer' }, 200);
    expect(nextAct(left, look, 300, false)).toEqual({ act: 'wait', until: 5100 });
    expect(nextAct(left, look, 5200, false).act).toBe('look');
    expect(hear(left, look, { heard: 'cannot-look', why: 'closed' }, 5200).state).toBe('unsure');
    // Not there, and it could still come. This place can't refuse a repeat, so nothing is sent again.
    expect(hear(left, look, { heard: 'not-found' }, 5200).state).toBe('unsure');
    expect(
      hear({ ...left, by: 'native' }, { ...native, keepsKeyMs: 9e9 }, { heard: 'not-found' }, 5200)
        .state,
    ).toBe('planned');
  });
  it('stops trusting a key the other side has forgotten', () => {
    const left = leaving({ ...start, by: 'native' }, 0);
    expect(nextAct(left, native, 500, false).act).toBe('send');
    expect(nextAct(left, native, 5000, false).act).toBe('look');
  });
});
