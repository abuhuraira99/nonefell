import type {
  Arrival,
  Departure,
  FieldPair,
  Judgement,
  LegState,
  Promise_,
  Sight,
} from './types.ts';
import { isBlank } from './cells.ts';
import { sourceName } from './observe.ts';
import { judge } from './judge.ts';
import { matchLoose, type Pairing } from './match.ts';

export interface FollowInput {
  readonly promise: Promise_;
  readonly departures: readonly Departure[];
  readonly arrivals: readonly Arrival[];
  readonly sights: readonly Sight[];
  readonly now: number;
  /** Pairs a person confirmed, and pairs a person refused. */
  readonly confirmed?: readonly (Pairing & { readonly end: string })[];
  readonly refused?: readonly {
    readonly end: string;
    readonly record: string;
    readonly arrival: string;
  }[];
  readonly putBack?: ReadonlySet<string>;
  /** Departures were read completely from this moment on. Older arrivals are not strangers. */
  readonly departuresFrom?: number;
  readonly departuresThrough?: number;
}

export interface Following {
  readonly judgements: readonly Judgement[];
  readonly strangers: readonly Arrival[];
  readonly doubtful: readonly (Pairing & { readonly end: string })[];
  readonly counts: Readonly<Record<LegState | 'stranger', number>>;
  /** Records that were sent more than once by the source. */
  readonly repeats: number;
}

/** Judges a whole window at once. Order of input makes no difference. */
export function follow(input: FollowInput): Following {
  const { promise, arrivals, now } = input;
  const { unique: departures, repeats } = mergeRepeats(input.departures);
  const byEnd = groupBy(arrivals, (a) => a.end);
  const sights = new Map(input.sights.map((s) => [s.end, s]));
  const paired = new Map<string, Map<string, Arrival[]>>();
  const confidence = new Map<string, number>();
  const unsure = new Map<string, Set<string>>();
  const strangers: Arrival[] = [];
  const doubtful: (Pairing & { end: string })[] = [];
  const refused = new Set((input.refused ?? []).map((r) => `${r.end}|${r.record}|${r.arrival}`));
  const byField = new Map<string, Map<string, Departure>>();
  const ownersBy = (pair: FieldPair): Map<string, Departure> => {
    const name = sourceName(pair);
    const known = byField.get(name);
    if (known) return known;
    const keys = new Map<string, Departure>();
    for (const d of departures) {
      const cell = d.cells[name];
      if (!isBlank(cell) && !keys.has(cell!.p)) keys.set(cell!.p, d);
    }
    byField.set(name, keys);
    return keys;
  };

  const attach = (record: string, a: Arrival): void => {
    const ends = paired.get(record) ?? new Map<string, Arrival[]>();
    paired.set(record, ends);
    const list = ends.get(a.end);
    if (list) list.push(a);
    else ends.set(a.end, [a]);
  };

  for (const destination of promise.to) {
    const rows = byEnd.get(destination.end) ?? [];
    const rest: Arrival[] = [];
    const taken = new Set<string>();
    const rowById = new Map(rows.map((r) => [r.id, r]));
    const keys = destination.identity ? ownersBy(destination.identity) : undefined;
    const no = (p: Pairing): boolean => refused.has(`${destination.end}|${p.record}|${p.arrival}`);
    for (const p of input.confirmed ?? []) {
      if (p.end !== destination.end) continue;
      const row = rowById.get(p.arrival);
      if (!row) continue;
      attach(p.record, row);
      confidence.set(row.id, p.confidence);
      taken.add(row.id);
    }
    for (const row of rows) {
      if (taken.has(row.id)) continue;
      const owner = row.key === null ? undefined : keys?.get(row.key);
      if (owner) attach(owner.id, row);
      else rest.push(row);
    }
    // Rows whose ID was lost on the way can still be recognised by their other fields.
    const waiting = departures.filter((d) => !paired.get(d.id)?.has(destination.end));
    const window = {
      beforeMs: 120_000,
      afterMs:
        (destination.withinMs ?? promise.withinMs) +
        promise.graceMs +
        waiting.reduce((most, d) => Math.max(most, (d.due ?? d.at) - d.at), 0),
    };
    const nameless = rest.filter((r) => r.key === null);
    const loose = matchLoose(waiting, nameless, destination, window);
    const restById = new Map(rest.map((r) => [r.id, r]));
    for (const p of loose.sure) {
      if (no(p) || taken.has(p.arrival)) continue;
      attach(p.record, restById.get(p.arrival)!);
      confidence.set(p.arrival, p.confidence);
      taken.add(p.arrival);
    }
    // A row that carries another ID says that it belongs to somebody else. However much it looks
    // like the lost one, only a person may say that it is the same.
    const still = waiting.filter((d) => !paired.get(d.id)?.has(destination.end));
    const named = matchLoose(
      still,
      rest.filter((r) => r.key !== null),
      destination,
      window,
    );
    for (const p of [...loose.doubtful, ...named.sure, ...named.doubtful]) {
      if (no(p) || taken.has(p.arrival)) continue;
      doubtful.push({ ...p, end: destination.end });
      const set = unsure.get(p.record) ?? new Set<string>();
      unsure.set(p.record, set.add(destination.end));
    }
    const maybe = new Set(doubtful.map((p) => p.arrival));
    const from = input.departuresFrom ?? -Infinity;
    const through = input.departuresThrough ?? now;
    for (const row of rest) {
      if (taken.has(row.id) || maybe.has(row.id) || row.goneAt !== undefined) continue;
      if (row.at >= from + promise.withinMs + promise.graceMs && row.at <= through)
        strangers.push(row);
    }
  }

  const none = new Map<string, Arrival[]>();
  const judgements = departures.map((departure) =>
    judge({
      departure,
      promise,
      arrivals: paired.get(departure.id) ?? none,
      sights,
      now,
      confidence,
      ...(input.putBack?.has(departure.id) ? { putBack: true } : {}),
      ...(unsure.has(departure.id) ? { doubtful: unsure.get(departure.id)! } : {}),
    }),
  );
  return { judgements, strangers, doubtful, counts: count(judgements, strangers.length), repeats };
}

/** Triggers repeat themselves. The first sighting counts, later ones add their values. */
export function mergeRepeats(all: readonly Departure[]): { unique: Departure[]; repeats: number } {
  const byKey = new Map<string, Departure>();
  const unique: Departure[] = [];
  const again = new Map<string, Departure['cells'][]>();
  for (const d of [...all].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
    const first = d.key === null ? undefined : byKey.get(d.key);
    if (first) {
      const list = again.get(first.id);
      if (list) list.push(d.cells);
      else again.set(first.id, [...(first.again ?? []), d.cells]);
      continue;
    }
    if (d.key !== null) byKey.set(d.key, d);
    unique.push(d);
  }
  return {
    unique:
      again.size === 0
        ? unique
        : unique.map((d) => (again.has(d.id) ? { ...d, again: again.get(d.id)! } : d)),
    repeats: all.length - unique.length,
  };
}

export function count(
  judgements: readonly Judgement[],
  strangers = 0,
): Record<LegState | 'stranger', number> {
  const counts: Record<LegState | 'stranger', number> = {
    landed: 0,
    'on-way': 0,
    late: 0,
    missing: 0,
    doubled: 0,
    changed: 0,
    'cant-tell': 0,
    'not-promised': 0,
    stranger: strangers,
  };
  for (const j of judgements) counts[j.state] += 1;
  return counts;
}

export function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}
