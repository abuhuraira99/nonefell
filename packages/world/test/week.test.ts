import { expect, it } from 'vitest';
import { makeWeek } from '../src/week.ts';

/** Two orders can arrive seconds apart. The week must still lose exactly the ones it says it loses. */
it('loses the seven it names and no others, however close together the orders are', () => {
  const now = Date.UTC(2026, 11, 28, 14, 35);
  for (let seed = 1; seed <= 160; seed += 1) {
    const week = makeWeek(seed, { now, trouble: 'edited-condition' });
    const thanked = new Set(week.ends.mail.map((m) => String(m.row['order'])));
    const without = week.orders
      .filter((o) => !thanked.has(String(o.row['number'])))
      .map((o) => o.id);
    expect(without.sort(), `seed ${seed}`).toEqual([...week.answer.lost].sort());
  }
}, 60_000);
