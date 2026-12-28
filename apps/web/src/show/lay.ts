import type { Arrangement, Place, Thread } from '../carry/paths.ts';
import type { Inks } from '../carry/strings.ts';
import type { Made } from './ask.ts';

export const MACHINE = { width: 80, height: 74 } as const;

export function inksNow(): Inks {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string): string => s.getPropertyValue(n).trim();
  return {
    thread: v('--thread'),
    other: v('--thread-2'),
    fallen: v('--fallen'),
    falling: v('--falling'),
    strong: v('--strong'),
  };
}

export const startOfDay = (t: number): number => new Date(t).setHours(0, 0, 0, 0);

export function threadsOf(week: Made): Thread[] {
  const first = startOfDay(week.from);
  const place = new Map(week.steps.map((s, i) => [s.id, i]));
  return week.records.map((r) => {
    const times = new Array<number>(week.steps.length).fill(0);
    for (const v of r.visits) times[place.get(v.step)!] = v.ms;
    const last = r.visits.at(-1)!;
    return {
      id: r.id,
      at: r.at,
      day: Math.round((startOfDay(r.at) - first) / 86_400_000),
      reached: r.reached,
      lost: r.state !== 'landed',
      took: times,
      total: last.at + last.ms - r.at,
      worth: r.total,
    };
  });
}

export interface Box {
  readonly width: number;
  readonly height: number;
}

/** Measures the room there is, stands the machines on the line and hands out the hooks below it. */
export interface Ground {
  readonly steps: number;
  readonly from: number;
  readonly until: number;
}

export function layPlace(
  box: Box,
  field: Ground,
  threads: readonly Thread[],
  how: Arrangement,
  empty: boolean,
  /** Nothing stands beside the ones that hang, so they may use the whole width. */
  free = false,
): Place {
  const { width, height } = box;
  const narrow = width < 720;
  // Where nothing hangs, the ground sinks and leaves the room to the threads.
  const share =
    empty && how === 'carry'
      ? narrow
        ? 0.55
        : 0.62
      : empty || how === 'when' || how === 'long'
        ? 0.7
        : how === 'share'
          ? narrow
            ? 0.5
            : 0.58
          : narrow
            ? 0.42
            : free
              ? 0.4
              : 0.5;
  // The names under the ones that hang, and the row of views below them, come first.
  const hangs = how === 'carry' && !empty && !free;
  const below = narrow ? 404 : isShort(height) ? 298 : 360;
  const ground = Math.round(hangs ? Math.min(height * share, height - below) : height * share);
  const { steps } = field;
  const typical = Array.from({ length: steps }, (_, k) => {
    const list = threads
      .filter((t) => t.took[k]! > 0)
      .map((t) => t.took[k]!)
      .sort((a, b) => a - b);
    return Math.log2(2 + (list[list.length >> 1] ?? 1));
  });
  const most = Math.max(...typical);
  const left = narrow ? 14 : Math.max(28, width * 0.034);
  const right = width - left;
  // A slow step gets a long hop.
  const weights = Array.from({ length: steps + 1 }, (_, k) =>
    k === 0 ? 0.95 : k === steps ? 0.95 : 0.8 + 0.3 * (typical[k]! / most),
  );
  const all = weights.reduce((a, b) => a + b, 0);
  let x = left;
  const at = weights.slice(0, -1).map((w) => (x += (w / all) * (right - left)));
  const scale = narrow ? 0.5 : 0.86;
  const lift = MACHINE.height * scale - 5;
  // The sentence above takes two lines below 1180 and three below 1000.
  const top = narrow ? 20 : width < 1000 ? 66 : hangs && isShort(height) && width >= 1180 ? 26 : 44;
  const room = ground - top - lift;
  const crowns = weights.map((_, k) =>
    k === 0 || k === steps ? room + lift * 0.6 : room * (0.5 + 0.5 * (typical[k]! / most)),
  );
  return {
    width,
    height,
    ground,
    left,
    right,
    top,
    steps: at,
    crowns,
    lifts: at.map(() => lift),
    hooks: hooksFor(width, height, ground, narrow, free),
    from: field.from,
    until: field.until,
  };
}

const isShort = (height: number): boolean => height < 700;

/** Seven to nine places to hang, a little up and down, beside the story. */
function hooksFor(
  width: number,
  height: number,
  ground: number,
  narrow: boolean,
  free: boolean,
): [number, number][] {
  if (narrow) {
    const room = height - ground;
    // The second row hangs between the first, so no thread runs through a name.
    return Array.from({ length: 7 }, (_, j) => [
      width * (j < 4 ? 0.14 + 0.24 * j : 0.26 + 0.24 * (j - 4)),
      ground + (j < 4 ? 70 : 70 + Math.min(104, room * 0.28)),
    ]);
  }
  const right = free ? width - 40 : width - Math.max(400, width * 0.3);
  const left = Math.max(28, width * 0.034) + 52;
  const count = 7;
  const short = isShort(height) || free;
  const deep = short ? (free ? 92 : 80) : Math.min(150, (height - ground) * 0.36);
  return Array.from({ length: count }, (_, j) => [
    left + ((right - left - 40) / (count - 1)) * j,
    ground + deep + (j % 2 ? (free ? 18 : short ? 10 : 26) : 0) - (j % 3 === 2 ? 10 : 0),
  ]);
}
