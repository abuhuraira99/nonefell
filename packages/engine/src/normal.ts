import { silence } from './stats.ts';

/** Learned counts for each hour of the week in the flow’s own time zone. */
export interface Normal {
  readonly zone: string;
  /** 168 buckets, Monday 00:00 first. */
  readonly counts: readonly number[];
  /** How many times each bucket was observed. */
  readonly seen: readonly number[];
  readonly from: number;
  readonly through: number;
  readonly events: number;
}

const HOUR = 3_600_000;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const formats = new Map<string, Intl.DateTimeFormat>();

/** Clocks only change on a quarter of an hour, so one answer per quarter is enough. */
const QUARTER = 900_000;
const known = new Map<string, Map<number, number>>();

export function hourOfWeek(at: number, zone: string): number {
  let quarters = known.get(zone);
  if (!quarters) known.set(zone, (quarters = new Map()));
  const q = Math.floor(at / QUARTER);
  const hit = quarters.get(q);
  if (hit !== undefined) return hit;
  if (quarters.size > 40_000) quarters.clear();
  const value = askCalendar(q * QUARTER, zone);
  quarters.set(q, value);
  return value;
}

function askCalendar(at: number, zone: string): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formats.set(zone, format);
  }
  let day = 0;
  let hour = 0;
  for (const part of format.formatToParts(at)) {
    if (part.type === 'weekday') day = DAYS.indexOf(part.value);
    if (part.type === 'hour') hour = Number(part.value) % 24;
  }
  return day * 24 + hour;
}

export function learn(
  times: readonly number[],
  from: number,
  through: number,
  zone: string,
): Normal {
  const counts = new Array<number>(168).fill(0);
  const seen = new Array<number>(168).fill(0);
  for (let t = from; t + HOUR <= through; t += HOUR) seen[hourOfWeek(t, zone)]! += 1;
  let events = 0;
  for (const t of times) {
    if (t < from || t > through) continue;
    counts[hourOfWeek(t, zone)]! += 1;
    events += 1;
  }
  return { zone, counts, seen, from, through, events };
}

export interface Readiness {
  readonly ready: boolean;
  readonly days: number;
  readonly words: string;
}

/** Below two full weeks there is no weekly pattern to speak of, so it stays quiet. */
export function readiness(n: Normal): Readiness {
  const days = Math.floor((n.through - n.from) / (24 * HOUR));
  if (days < 14)
    return { ready: false, days, words: `Learning what is normal. ${days} of 14 days so far.` };
  if (n.events < 30) {
    return {
      ready: false,
      days,
      words: `Only ${n.events} records in ${days} days. Too few to call silence unusual.`,
    };
  }
  return {
    ready: true,
    days,
    words: `Knows what is normal from ${days} days and ${n.events} records.`,
  };
}

/** Hourly rate, pulled towards the overall rate while a bucket has little history. */
export function rate(n: Normal, bucket: number): number {
  const hours = n.seen.reduce((a, b) => a + b, 0);
  if (hours === 0) return 0;
  const overall = n.events / hours;
  const around = [-1, 0, 1].reduce((sum, d) => sum + n.counts[(bucket + d + 168) % 168]!, 0);
  const aroundSeen = [-1, 0, 1].reduce((sum, d) => sum + n.seen[(bucket + d + 168) % 168]!, 0);
  const near = aroundSeen === 0 ? overall : around / aroundSeen;
  return (n.counts[bucket]! + near * 1.5 + overall * 0.1) / (n.seen[bucket]! + 1.6);
}

export function expectedBetween(n: Normal, from: number, to: number): number {
  let total = 0;
  for (let t = from; t < to;) {
    const next = Math.min(to, (Math.floor(t / HOUR) + 1) * HOUR);
    total += (rate(n, hourOfWeek(t, n.zone)) * (next - t)) / HOUR;
    t = next;
  }
  return total;
}

export interface Quiet {
  readonly alarm: boolean;
  readonly expected: number;
  readonly chance: number;
  readonly since: number;
}

/**
 * Is it too quiet? One check runs every few minutes for months, so the bar is
 * high: a silence this deep should happen less than once in ten thousand looks.
 */
export function tooQuiet(n: Normal, lastSeen: number, now: number, limit = 1e-4): Quiet {
  const expected = expectedBetween(n, lastSeen, now);
  const chance = silence(expected, n.events);
  return { alarm: readiness(n).ready && chance < limit, expected, chance, since: lastSeen };
}
