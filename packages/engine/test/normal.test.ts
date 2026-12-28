import { describe, expect, it } from 'vitest';
import {
  fisher,
  hourOfWeek,
  learn,
  readiness,
  silence,
  tooQuiet,
  wilsonLow,
} from '../src/index.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Monday 5 October 2026, 00:00 UTC. */
const MONDAY = Date.UTC(2026, 9, 5);

/** Ten records an hour from nine to five on weekdays, one a day at weekends. */
function shop(days: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < days; d += 1) {
    if (d % 7 > 4) out.push(MONDAY + d * DAY + 13 * HOUR);
    else
      for (let h = 9; h < 17; h += 1)
        for (let i = 0; i < 10; i += 1) out.push(MONDAY + d * DAY + h * HOUR + i * 360_000);
  }
  return out;
}

describe('what is normal', () => {
  const n = learn(shop(28), MONDAY, MONDAY + 28 * DAY, 'UTC');
  it('hears silence on a busy Tuesday', () => {
    const tuesday = MONDAY + 29 * DAY;
    expect(tooQuiet(n, tuesday + 10 * HOUR, tuesday + 12 * HOUR).alarm).toBe(true);
  });
  it('is not worried by a quiet Sunday or a night', () => {
    const sunday = MONDAY + 34 * DAY;
    expect(tooQuiet(n, sunday + 1 * HOUR, sunday + 11 * HOUR).alarm).toBe(false);
    expect(tooQuiet(n, MONDAY + 28 * DAY + 17 * HOUR, MONDAY + 29 * DAY + 8.8 * HOUR).alarm).toBe(
      false,
    );
  });
  it('stays quiet while it has too little history, and says so', () => {
    const young = learn(shop(9), MONDAY, MONDAY + 9 * DAY, 'UTC');
    expect(readiness(young).ready).toBe(false);
    expect(readiness(young).words).toMatch(/9 of 14 days/);
    expect(tooQuiet(young, MONDAY + 9 * DAY + 9 * HOUR, MONDAY + 9 * DAY + 16 * HOUR).alarm).toBe(
      false,
    );
  });
  it('raises few false alarms in months of healthy random traffic', () => {
    let alarms = 0;
    let looks = 0;
    let s = 42;
    const rnd = (): number => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const times: number[] = [];
    for (let t = MONDAY; t < MONDAY + 120 * DAY; t += 60_000) {
      const h = Math.floor((t % DAY) / HOUR);
      const weekend = Math.floor((t - MONDAY) / DAY) % 7 > 4;
      if (rnd() < ((h >= 8 && h < 20 ? 6 : 0.3) * (weekend ? 0.3 : 1)) / 60) times.push(t);
    }
    const base = learn(times, MONDAY, MONDAY + 28 * DAY, 'UTC');
    let last = 0;
    let i = 0;
    let ringing = false;
    for (let t = MONDAY + 28 * DAY; t < MONDAY + 120 * DAY; t += 300_000) {
      while (i < times.length && times[i]! <= t) last = times[i++]!;
      const { alarm } = tooQuiet(base, last, t);
      if (alarm && !ringing) alarms += 1;
      ringing = alarm;
      looks += 1;
    }
    expect(looks).toBeGreaterThan(26_000);
    expect(alarms).toBeLessThanOrEqual(2);
  });
  it('uses the local hour, also across the change to winter time', () => {
    expect(hourOfWeek(Date.UTC(2026, 9, 24, 8), 'Europe/London')).toBe(5 * 24 + 9);
    expect(hourOfWeek(Date.UTC(2026, 9, 26, 9), 'Europe/London')).toBe(9);
  });
});

describe('statistics', () => {
  it('matches known values', () => {
    expect(fisher(3, 4, 1, 4)).toBeCloseTo(0.2429, 3);
    expect(wilsonLow(10, 10)).toBeCloseTo(0.7225, 3);
    expect(silence(0, 100)).toBe(1);
    expect(silence(10, 1e6)).toBeCloseTo(Math.exp(-10), 6);
  });
});
