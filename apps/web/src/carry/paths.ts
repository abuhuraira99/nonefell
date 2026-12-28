/**
 * Where every thread runs, for each way of arranging them.
 *
 * A thread is one record. It always has the same number of points, so any
 * arrangement can turn into any other one while it is being looked at.
 */
export const PER_HOP = 14;

export interface Thread {
  readonly id: string;
  readonly at: number;
  readonly day: number;
  /** Index of the last step it reached. */
  readonly reached: number;
  readonly lost: boolean;
  /** Time at each step, in ms. */
  readonly took: readonly number[];
  readonly total: number;
  /** An amount the record carries, when it carries one. */
  readonly worth: number;
}

export interface Place {
  readonly width: number;
  readonly height: number;
  /** Height of the line things land on. */
  readonly ground: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly steps: readonly number[];
  /** Highest point of the hop that ends at each step, and of the last one. */
  readonly crowns: readonly number[];
  readonly from: number;
  readonly until: number;
  /** How tall the thing is that stands at each step. Threads touch down on top of it. */
  readonly lifts: readonly number[];
  /** Where the lost ones hang, in order. More than these share the last places. */
  readonly hooks: readonly (readonly [number, number])[];
}

export type Arrangement = 'log' | 'carry' | 'share' | 'when' | 'long';

export interface Woven {
  readonly points: Float32Array;
  /** Share of the thread that is on its way. The rest of a lost one hangs. */
  readonly kept: number;
}

export const sizeOf = (steps: number): number => PER_HOP * (steps + 1) + 1;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const bez = (a: number, b: number, c: number, d: number, t: number): number => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/** Rank from 0 to 1. Even spacing keeps the threads apart whatever the times are. */
export function ranks(values: readonly number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = new Array<number>(values.length).fill(0);
  order.forEach(([, i], r) => (out[i] = values.length > 1 ? r / (values.length - 1) : 0.5));
  return out;
}

export interface Loom {
  readonly threads: readonly Thread[];
  readonly place: Place;
  /** Per step, how each thread ranks by the time it took there. */
  readonly pace: readonly (readonly number[])[];
  readonly spread: readonly number[];
  readonly worth: readonly number[];
  readonly longest: number;
  readonly lost: readonly number[];
  /** On the time line, how far down each lost one hangs, so that none covers another. */
  readonly level: ReadonlyMap<number, number>;
}

/** The first row in which there is room. */
function levels(threads: readonly Thread[], place: Place): Map<number, number> {
  const out = new Map<number, number>();
  const last: number[] = [];
  const wide = place.width < 720 ? 40 : 46;
  const x = (t: Thread): number =>
    ((t.at - place.from) / (place.until - place.from)) * (place.right - place.left);
  threads
    .flatMap((t, i) => (t.lost ? [{ i, x: x(t) }] : []))
    .sort((a, b) => a.x - b.x)
    .forEach((t) => {
      let row = last.findIndex((l) => t.x - l >= wide);
      if (row < 0) row = Math.min(last.length, 3);
      last[row] = t.x;
      out.set(t.i, row);
    });
  return out;
}

export function makeLoom(threads: readonly Thread[], place: Place): Loom {
  const steps = place.steps.length;
  const told = Array.from({ length: steps }, (_, k) => {
    const took = threads.map((t) => t.took[k] ?? 0);
    return new Set(took.filter((v) => v > 0)).size < Math.min(12, threads.length / 6)
      ? null
      : ranks(took);
  });
  // A step that always takes the same time has nothing to tell. There a thread keeps the height
  // it has around it, so it runs on smoothly instead of closing up with its neighbours.
  const pace = told.map((own, k) => {
    if (own) return own;
    const before = told.slice(0, k).findLast((t) => t !== null);
    const behind = told.slice(k + 1).find((t) => t !== null);
    const near = [before, behind].filter((t) => t !== undefined && t !== null);
    if (near.length === 0) return ranks(threads.map((t) => t.worth));
    return ranks(
      threads.map((_, i) => near.reduce((n, t) => n + t[i]!, 0) + ((i * 37) % 11) * 0.012),
    );
  });
  const times = threads
    .filter((t) => !t.lost)
    .map((t) => t.total)
    .sort((a, b) => a - b);
  return {
    threads,
    place,
    pace,
    spread: threads.map((_, i) => (threads.length > 1 ? i / (threads.length - 1) : 0.5)),
    worth: ranks(threads.map((t) => t.worth)),
    longest: (times[Math.floor(times.length * 0.98)] ?? 1) * 1.08,
    lost: threads.flatMap((t, i) => (t.lost ? [i] : [])),
    level: levels(threads, place),
  };
}

/** Where a lost one comes to rest under the line. */
export function hang(loom: Loom, i: number): readonly [number, number] {
  const { hooks } = loom.place;
  return hooks[Math.max(0, loom.lost.indexOf(i)) % hooks.length] ?? [0, 0];
}

export function weave(loom: Loom, i: number, how: Arrangement, whole = false): Woven {
  const { place, threads } = loom;
  const steps = place.steps.length;
  const n = sizeOf(steps);
  const points = new Float32Array(n * 2);
  const t = threads[i]!;
  const falls = t.lost && !whole;
  const cut = falls ? (t.reached + 1) * PER_HOP : n - 1;
  const q = loom.spread[i]!;
  const put = (s: number, x: number, y: number): void => {
    points[s * 2] = x;
    points[s * 2 + 1] = y;
  };
  /** Over the edge of the step, straight down, and out to its own place. */
  const drop = (x0: number, y0: number, x1: number, y1: number): void => {
    const edge = x0 + (place.width < 720 ? 34 : 70);
    const knee = ground + 40;
    for (let s = cut; s < n; s += 1) {
      const u = (s - cut) / Math.max(1, n - 1 - cut);
      if (u <= 0.4) {
        const v = u / 0.4;
        put(s, bez(x0, x0 + (edge - x0) * 0.68, edge, edge, v), bez(y0, y0 - 12, y0 + 6, knee, v));
      } else {
        const v = (u - 0.4) / 0.6;
        put(s, bez(edge, edge, x1, x1, v), bez(knee, knee + 34, knee + 8, y1, v));
      }
    }
  };
  const { left, right, ground, top } = place;

  if (how === 'carry') {
    const startX = left + (q * 0.92 + 0.04) * Math.min(130, (place.steps[0]! - left) * 0.7);
    const endX = right - (q * 0.92 + 0.04) * Math.min(150, (right - place.steps.at(-1)!) * 0.72);
    for (let k = 0; k <= steps; k += 1) {
      const a = k === 0 ? startX : place.steps[k - 1]! + (q - 0.5) * 7;
      const b = k === steps ? endX : place.steps[k]! + (q - 0.5) * 7;
      const near = loom.pace[Math.min(steps - 1, k)]![i]!;
      const nest = k === 0 || k === steps ? (1 - q) * 0.62 + near * 0.38 : near;
      const high = place.crowns[k]! * (0.16 + 0.84 * nest);
      // From the top of one step to the top of the next.
      const up = k === 0 ? 0 : place.lifts[k - 1]!;
      const down = k === steps ? 0 : place.lifts[k]!;
      for (let s = 0; s <= PER_HOP; s += 1) {
        const at = k * PER_HOP + s;
        if (at > cut) break;
        const u = s / PER_HOP;
        const side = u < 0.5 ? (k === 0 ? 0.62 : 1.25) : k === steps ? 0.62 : 1.25;
        // The points crowd towards both feet, where the thread turns.
        const x = lerp(
          a,
          b,
          k === 0 && u < 0.5 ? u * u * 2 : k === steps && u > 0.5 ? 1 - (1 - u) * (1 - u) * 2 : u,
        );
        put(
          at,
          x,
          ground -
            2 -
            lerp(up, down, u * u * (3 - 2 * u)) -
            (1 - q) * 4 * (k > 0 || u > 0.5 ? 1 : 0) -
            high * Math.sin(Math.PI * u) ** side,
        );
      }
    }
    if (falls) {
      const [x, y] = hang(loom, i);
      drop(place.steps[t.reached]! + (q - 0.5) * 7, ground - 2 - place.lifts[t.reached]!, x, y);
    }
    return { points, kept: cut / (n - 1) };
  }

  if (how === 'when') {
    const x = lerp(
      left + 14,
      right - 14,
      clamp((t.at - place.from) / (place.until - place.from), 0, 1),
    );
    const high = (ground - top) * (0.2 + 0.8 * loom.worth[i]!) * 0.94;
    const lean = (loom.pace[0]?.[i] ?? 0.5) - 0.5;
    for (let s = 0; s <= cut; s += 1) {
      const u = s / (n - 1);
      put(s, x + lean * 26 * u * u, ground - 2 - high * u);
    }
    if (falls) {
      const x1 = x + lean * 4;
      const top_ = ground - 2 - high * (cut / (n - 1));
      for (let s = cut; s < n; s += 1) {
        const u = (s - cut) / (n - 1 - cut);
        // It bends over and hangs down through the line.
        put(
          s,
          bez(points[cut * 2]!, x1 + 10, x1 + 15, x1 + 15, u),
          bez(top_, top_ - 16, top_ - 4, ground + 40 + (loom.level.get(i) ?? 0) * 44, u),
        );
      }
    }
    return { points, kept: cut / (n - 1) };
  }

  if (how === 'long') {
    const x0 = left + 16;
    if (falls) {
      const j = loom.lost.indexOf(i);
      const x1 = x0 + 46 + (j % 9) * 19;
      const high = 50 + (j % 9) * 9;
      for (let s = 0; s < n; s += 1) {
        const u = s / (n - 1);
        put(
          s,
          bez(x0, x0 + 6, x1, x1, u),
          bez(ground - 2, ground - high * 2, ground - high, ground + 34 + (j % 2) * 12, u),
        );
      }
      return { points, kept: cut / (n - 1) };
    }
    const x1 = lerp(x0, right - 14, clamp(t.total / loom.longest, 0.01, 1));
    const high = Math.min(ground - top, (x1 - x0) * 0.62) * (0.82 + 0.18 * q);
    for (let s = 0; s < n; s += 1) {
      const u = s / (n - 1);
      const a = Math.PI * (1 - u);
      put(s, lerp(x0, x1, 0.5 + 0.5 * Math.cos(a)), ground - 2 - high * Math.sin(a) ** 0.85);
    }
    return { points, kept: 1 };
  }

  if (how === 'share') {
    const x1 = right - Math.min(270, (right - left) * 0.3);
    const y0 = lerp(top, ground, 0.62);
    const y1 = t.lost ? ground + 62 : lerp(top, ground, 0.38);
    const j = t.lost ? (loom.lost.indexOf(i) + 0.5) / loom.lost.length : q;
    const thick = t.lost ? 13 : Math.min(74, (ground - top) * 0.26);
    const turn = j * Math.PI * 2;
    for (let s = 0; s < n; s += 1) {
      const u = s / (n - 1);
      const part = clamp((u - 0.12) / 0.4, 0, 1);
      const bend = part * part * (3 - 2 * part);
      // Threads of one kind wind around each other like a rope.
      const wind = Math.cos(u * 9 + turn) * thick * (0.32 + 0.68 * (1 - bend) + bend * 0.12);
      put(s, lerp(left, x1, u), lerp(y0, y1, bend) + wind);
    }
    return { points, kept: 1 };
  }

  // The log: one level line per run, one under the other.
  const y = top + i * 0.9;
  for (let s = 0; s < n; s += 1)
    put(s, lerp(left, right, s / (n - 1)), Math.min(y, place.height + 40));
  return { points, kept: cut / (n - 1) };
}
