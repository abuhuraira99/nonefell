import type {
  Arrival,
  Cell,
  Cells,
  Condition,
  Departure,
  Destination,
  FieldChange,
  Judgement,
  Leg,
  LegState,
  Promise_,
  Sight,
} from './types.ts';
import { isBlank } from './cells.ts';
import { arrivalCell, sourceCell } from './observe.ts';

/** Two clocks are never equal. A difference this small is not a delay. */
export const CLOCK_SLACK = 5_000;

/** Which state speaks for the whole record when its legs disagree. */
const WEIGHT: Record<LegState, number> = {
  missing: 7,
  doubled: 6,
  changed: 5,
  late: 4,
  'cant-tell': 3,
  'on-way': 2,
  landed: 1,
  'not-promised': 0,
};

export function promised(departure: Departure, when: readonly Condition[]): boolean {
  return [departure.cells, ...(departure.again ?? [])].some((cells) => fits(cells, when));
}

/** Does this version of a record fall under the promise? */
export function fits(cells: Cells, when: readonly Condition[]): boolean {
  return when.every((c) => {
    const cell = cells[c.field];
    if (c.op === 'filled') return !isBlank(cell);
    if (c.op === 'empty') return isBlank(cell);
    const hit = cell !== undefined && c.prints.includes(cell.p);
    return c.op === 'is' ? hit : !hit;
  });
}

export interface JudgeInput {
  readonly departure: Departure;
  readonly promise: Promise_;
  /** Arrivals already paired with this record, by destination. */
  readonly arrivals: ReadonlyMap<string, readonly Arrival[]>;
  readonly sights: ReadonlyMap<string, Sight>;
  readonly now: number;
  /** For pairs made without a shared ID. */
  readonly confidence?: ReadonlyMap<string, number>;
  /** Put back by hand. It arrived after the limit, and that is no longer news. */
  readonly putBack?: boolean;
  /** Destinations where a possible match waits for a person. */
  readonly doubtful?: ReadonlySet<string>;
}

export function judge(input: JudgeInput): Judgement {
  const { departure, promise } = input;
  if (!promised(departure, promise.when)) {
    return {
      record: departure.id,
      at: departure.at,
      state: 'not-promised',
      legs: promise.to.map((d) => ({
        end: d.end,
        state: 'not-promised',
        arrivals: [],
        expected: 0,
      })),
    };
  }
  const legs = promise.to.map((d) => judgeLeg(input, d));
  return { record: departure.id, at: departure.at, state: overall(legs), legs };
}

/** The state that speaks for all legs. */
export function overall(legs: readonly Pick<Leg, 'state'>[]): LegState {
  if (legs.length > 0 && legs.every((l) => l.state === 'not-promised')) return 'not-promised';
  return legs.reduce<LegState>(
    (worst, leg) => (WEIGHT[leg.state] > WEIGHT[worst] ? leg.state : worst),
    'landed',
  );
}

const OPEN: ReadonlySet<LegState> = new Set(['on-way', 'late', 'missing', 'cant-tell']);
/** Something may still change at one of the places, whatever the others say. */
export const unsettled = (legs: readonly Pick<Leg, 'state'>[]): boolean =>
  legs.some((l) => OPEN.has(l.state));

function judgeLeg(input: JudgeInput, destination: Destination): Leg {
  const { departure, promise, now } = input;
  const sight = input.sights.get(destination.end);
  const all = input.arrivals.get(destination.end) ?? [];
  const here = all.filter((a) => a.goneAt === undefined);
  const expected =
    destination.count === 'per-part' ? Math.max(departure.parts ?? 1, 1) : destination.count;
  const within = destination.withinMs ?? promise.withinMs;
  // Some records fall under the promise later than they came in, when they are paid for example.
  const start = departure.due ?? departure.at;
  const deadline = start + within + CLOCK_SLACK;
  const skew = sight?.skewMs ?? 0;
  const confidence = here.length > 0 ? input.confidence?.get(here[0]!.id) : undefined;
  const base = {
    end: destination.end,
    arrivals: here.map((a) => a.id),
    expected,
    ...(confidence === undefined ? {} : { confidence }),
  };

  if (here.length > expected) {
    const at = Math.min(...here.map((a) => a.at)) - skew;
    return { ...base, state: 'doubled', at, tookMs: Math.max(0, at - start) };
  }

  if (here.length < expected) {
    const partly = here.length > 0 ? `${here.length} of ${expected} arrived` : undefined;
    const cloud = whyUnsure(sight, deadline, start);
    if (input.doubtful?.has(destination.end)) {
      return {
        ...base,
        state: 'cant-tell',
        why: 'Something similar arrived. A person has to say if it is the same one.',
      };
    }
    if (now <= deadline) return { ...base, state: 'on-way', ...(partly ? { why: partly } : {}) };
    if (cloud) return { ...base, state: 'cant-tell', why: cloud };
    if (all.length > here.length)
      return { ...base, state: 'missing', why: 'It arrived, and was removed afterwards' };
    if (now <= deadline + promise.graceMs)
      return { ...base, state: 'late', ...(partly ? { why: partly } : {}) };
    return { ...base, state: 'missing', ...(partly ? { why: partly } : {}) };
  }

  const at = Math.max(...here.map((a) => a.at)) - skew;
  const timed = { at, tookMs: Math.max(0, at - start) };
  const changes = here.flatMap((a) => compare(departure, a, destination));
  const emptyFields = destination.filled.filter((f) => here.some((a) => isBlank(a.cells[f])));
  if (changes.length > 0 || emptyFields.length > 0) {
    return {
      ...base,
      ...timed,
      state: 'changed',
      ...(changes.length > 0 ? { changes: dedupe(changes) } : {}),
      ...(emptyFields.length > 0 ? { emptyFields } : {}),
    };
  }
  if (at > deadline && input.putBack)
    return { ...base, ...timed, state: 'landed', why: 'Put back' };
  if (at > deadline) return { ...base, ...timed, state: 'late' };
  return { ...base, ...timed, state: 'landed' };
}

/** Absence is only proof when the place was read, completely, after the deadline. */
function whyUnsure(sight: Sight | undefined, deadline: number, from: number): string | undefined {
  if (!sight) return 'This place has not been read yet';
  if (sight.clouded) return sight.clouded;
  if (sight.readThrough < deadline) return 'Not read since it was due';
  const hole = sight.holes?.find(([a, b]) => a < deadline && b > from);
  if (hole) return 'This place could not be read for part of that time';
  return undefined;
}

export function compareCells(
  from: Cell | undefined,
  to: Cell | undefined,
): FieldChange['how'] | null {
  if (isBlank(from)) return null;
  if (isBlank(to)) return 'emptied';
  if (to!.p === from!.p) return null;
  if (to!.k === 'literal') return 'literal';
  if (to!.k === 'junk') return 'junk';
  if (from!.z === to!.p) return from!.k === 'number' ? 'rounded' : 'zeros';
  if (from!.l !== undefined && to!.k === 'text' && (to!.l ?? 0) < from!.l && to!.l !== undefined)
    return 'shorter';
  return 'different';
}

function compare(d: Departure, a: Arrival, destination: Destination): FieldChange[] {
  const out: FieldChange[] = [];
  for (const pair of destination.same) {
    const how = compareCells(sourceCell(d.cells, pair), arrivalCell(a.cells, pair));
    if (!how) continue;
    const newer = d.again?.some((cells) => {
      const cell = sourceCell(cells, pair);
      return !isBlank(cell) && !compareCells(cell, arrivalCell(a.cells, pair));
    });
    if (!newer) out.push({ from: pair.from, to: pair.to, how });
  }
  return out;
}

function dedupe(changes: readonly FieldChange[]): FieldChange[] {
  const seen = new Map<string, FieldChange>();
  for (const c of changes) seen.set(`${c.from}>${c.to}`, c);
  return [...seen.values()];
}
