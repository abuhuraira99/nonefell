import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CASES } from '../cases.ts';
import { loadPair, score } from '../score.ts';

/** Run logs of a real n8n 2.49.9, recorded with lab/run.ts and judged here again. */
describe('failures recorded in a real n8n', () => {
  it.each(CASES.map((c) => [c.id, c] as const))('%s', (id, c) => {
    const pair = loadPair(join(import.meta.dirname, '..', 'fixtures'), id);
    expect(pair).not.toBeNull();
    const [troubled, healthy] = pair!;
    // Except for the two cases where the platform itself was off, every run said success.
    expect(troubled.executions.every((e) => e.status === 'success')).toBe(true);
    const s = score(c, troubled, healthy);
    expect({
      found: s.found,
      falseAlarms: s.falseAlarms,
      step: s.stepRight,
      cause: s.causeRight,
    }).toEqual({ found: s.lost, falseAlarms: 0, step: true, cause: true });
  });
});
