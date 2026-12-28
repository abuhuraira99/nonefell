import { describe, expect, it } from 'vitest';
import { makeShow, makeWeek, TROUBLES } from '../src/index.ts';

const NOW = Date.UTC(2026, 11, 28, 9);

describe.each(TROUBLES)('a week with trouble: %s', (trouble) => {
  it('is all green, loses seven, is explained, and is put back without a double', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { answer, executions } = makeWeek(seed, { now: NOW, trouble });
      expect(executions.every((e) => e.status === 'success')).toBe(true);
      const show = makeShow(seed, NOW, trouble);
      expect(show.records).toHaveLength(200);
      expect(new Set(show.loss.records)).toEqual(new Set(answer.lost));
      expect(show.loss.raw.causes[0]!.code).toBe(answer.code);
      expect(show.loss.step).toBe(answer.step);
      const sent = new Map<string, number>();
      for (const id of show.loss.records) {
        for (const e of show.putBack(id))
          if (e.kind === 'sent')
            sent.set(`${e.record}|${e.end}`, (sent.get(`${e.record}|${e.end}`) ?? 0) + 1);
        // A second press must find everything in place.
        expect([...show.putBack(id)].filter((e) => e.kind === 'sent')).toHaveLength(0);
      }
      expect([...sent.values()].every((n) => n === 1)).toBe(true);
      expect(sent.size).toBe(21);
      expect(show.recount()).toEqual({ landed: 200, missing: 0, doubled: 0 });
    }
  });
});
