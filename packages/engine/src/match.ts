import type { Arrival, Departure, Destination, FieldPair } from './types.ts';
import { isBlank } from './cells.ts';
import { arrivalCell, sourceCell } from './observe.ts';

export interface Pairing {
  readonly record: string;
  readonly arrival: string;
  readonly confidence: number;
}

export interface MatchResult {
  readonly sure: readonly Pairing[];
  /** Close, but a person has to say. Never counted as landed. */
  readonly doubtful: readonly Pairing[];
}

export const SURE = 0.97;
/** Low on purpose. Two equal candidates share the odds, and both must reach a person. */
export const DOUBTFUL = 0.15;

/** Values shared by many rows say little. This cap also keeps the search fast. */
const COMMON = 60;

/**
 * Pairs records with arrivals when the two ends share no ID. Each agreeing
 * field counts for more the rarer its value is, each disagreeing one counts
 * against, and the best pairing has to beat the runner-up clearly.
 */
export function matchLoose(
  departures: readonly Departure[],
  arrivals: readonly Arrival[],
  destination: Destination,
  window: { readonly beforeMs: number; readonly afterMs: number },
): MatchResult {
  const pairs = destination.same;
  if (pairs.length === 0 || departures.length === 0) return { sure: [], doubtful: [] };
  const index = indexArrivals(arrivals, pairs);
  const total = Math.max(arrivals.length, 1);
  const byRecord = new Map<string, { arrival: Arrival; score: number }[]>();
  const byArrival = new Map<string, { record: string; score: number }[]>();

  for (const d of departures) {
    const found = new Map<string, Arrival>();
    for (const pair of pairs) {
      const cell = sourceCell(d.cells, pair);
      if (isBlank(cell)) continue;
      const hits = index.get(pair)?.get(cell!.p);
      if (!hits || hits.length > COMMON) continue;
      for (const a of hits) {
        if (a.at >= d.at - window.beforeMs && a.at <= d.at + window.afterMs) found.set(a.id, a);
      }
    }
    for (const a of found.values()) {
      const score = weigh(d, a, pairs, index, total, window.afterMs);
      if (score <= 0) continue;
      push(byRecord, d.id, { arrival: a, score });
      push(byArrival, a.id, { record: d.id, score });
    }
  }

  const sure: Pairing[] = [];
  const doubtful: Pairing[] = [];
  for (const [record, options] of byRecord) {
    for (const option of options) {
      const own = 2 ** option.score;
      const forRecord = options.reduce((sum, o) => sum + 2 ** o.score, 0);
      const forArrival = byArrival
        .get(option.arrival.id)!
        .reduce((sum, o) => sum + 2 ** o.score, 0);
      const confidence = Math.min(own / (1 + forRecord), own / (1 + forArrival));
      if (confidence >= SURE) sure.push({ record, arrival: option.arrival.id, confidence });
      else if (confidence >= DOUBTFUL)
        doubtful.push({ record, arrival: option.arrival.id, confidence });
    }
  }
  return { sure, doubtful };
}

type PairIndex = Map<FieldPair, Map<string, Arrival[]>>;

function indexArrivals(arrivals: readonly Arrival[], pairs: readonly FieldPair[]): PairIndex {
  const index: PairIndex = new Map();
  for (const pair of pairs) {
    const values = new Map<string, Arrival[]>();
    for (const a of arrivals) {
      const cell = arrivalCell(a.cells, pair);
      if (!isBlank(cell)) push(values, cell!.p, a);
    }
    index.set(pair, values);
  }
  return index;
}

/** Log2 odds that the two are the same record. */
function weigh(
  d: Departure,
  a: Arrival,
  pairs: readonly FieldPair[],
  index: PairIndex,
  total: number,
  afterMs: number,
): number {
  let score = -Math.log2(total + 1);
  for (const pair of pairs) {
    const from = sourceCell(d.cells, pair);
    const to = arrivalCell(a.cells, pair);
    if (isBlank(from) || isBlank(to)) continue;
    const share = ((index.get(pair)?.get(from!.p)?.length ?? 0) + 1) / (total + 2);
    if (from!.p === to!.p) score += Math.log2(0.98 / share);
    else score += Math.log2(0.04 / Math.max(1 - share, 0.05));
  }
  const gap = a.at - d.at;
  if (gap < -1000) score -= 3;
  else score += Math.min(4, Math.log2(afterMs / Math.max(gap, afterMs / 16)));
  return score;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
