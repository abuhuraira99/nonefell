/**
 * The words used everywhere in Nonefell.
 *
 * record  one thing that entered an automation: an order, a lead, a ticket.
 * end     a place where records start or should arrive.
 * promise what should happen to each record, in one sentence.
 * leg     one record's way to one destination.
 */

/** What a value looks like. Known before the value itself is thrown away. */
export type CellKind =
  'empty' | 'text' | 'number' | 'flag' | 'list' | 'object' | 'literal' | 'junk';

/**
 * One value, seen once. `p` is a keyed print: equal prints mean equal values,
 * and nothing else can be learned from it. `v` is only present for fields a
 * person chose to keep readable.
 */
export interface Cell {
  readonly k: CellKind;
  readonly p: string;
  readonly v?: string;
  /** Length of a longer text. Tells a value that was cut short from another value. */
  readonly l?: number;
  /** Print of the same code without the zeros in front, or of a number without its decimals. */
  readonly z?: string;
}

export type Cells = Readonly<Record<string, Cell>>;

/** A record as seen where it starts. */
export interface Departure {
  readonly id: string;
  /** Print of the field that identifies it, or null when that field is empty. */
  readonly key: string | null;
  readonly at: number;
  /** When it began to fall under the promise, if that was later than it came in. */
  readonly due?: number;
  readonly cells: Cells;
  /** How many rows it should make when a destination expects one per line item. */
  readonly parts?: number;
  /** The same record sent again later, perhaps with newer values. One record, not two. */
  readonly again?: readonly Cells[];
}

/** A record as seen at a destination. */
export interface Arrival {
  readonly id: string;
  readonly end: string;
  readonly key: string | null;
  /** When it appeared, by the destination's own clock. */
  readonly at: number;
  readonly cells: Cells;
  /** Set when the row was seen once and is no longer there. */
  readonly goneAt?: number;
}

export type Transform = 'same' | 'cents' | 'digits' | 'last-part';

export interface FieldPair {
  readonly from: string;
  readonly to: string;
  readonly as?: Transform;
}

export interface Destination {
  readonly end: string;
  /** "invoice", "row", "email". */
  readonly noun: { readonly one: string; readonly many: string };
  readonly count: number | 'per-part';
  /** Fields that identify the same record at both ends. Null: matched on several fields. */
  readonly identity: FieldPair | null;
  readonly same: readonly FieldPair[];
  readonly filled: readonly string[];
  /** Overrides the promise's own limit for this destination. */
  readonly withinMs?: number;
}

export interface Condition {
  readonly field: string;
  readonly op: 'is' | 'is-not' | 'filled' | 'empty';
  /** Prints of the values. Never the values. */
  readonly prints: readonly string[];
  /** The readable words for the sentence, chosen or confirmed by a person. */
  readonly words: string;
}

export interface Promise_ {
  readonly noun: { readonly one: string; readonly many: string };
  readonly when: readonly Condition[];
  readonly withinMs: number;
  /** How long after the limit a record counts as late before it counts as missing. */
  readonly graceMs: number;
  readonly to: readonly Destination[];
  readonly acceptedAt?: number;
}

/** What Nonefell can honestly say about its view of one destination. */
export interface Sight {
  readonly end: string;
  /** Everything that appeared up to this moment has been read. */
  readonly readThrough: number;
  /** Destination clock minus ours. */
  readonly skewMs?: number;
  /** Periods that could not be read. */
  readonly holes?: readonly (readonly [number, number])[];
  /** A reason why absence proves nothing right now, in plain words. */
  readonly clouded?: string;
}

export type LegState =
  'landed' | 'on-way' | 'late' | 'missing' | 'doubled' | 'changed' | 'cant-tell' | 'not-promised';

export interface FieldChange {
  readonly from: string;
  readonly to: string;
  readonly how: 'emptied' | 'literal' | 'junk' | 'shorter' | 'zeros' | 'rounded' | 'different';
}

export interface Leg {
  readonly end: string;
  readonly state: LegState;
  readonly arrivals: readonly string[];
  readonly expected: number;
  readonly at?: number;
  readonly tookMs?: number;
  readonly changes?: readonly FieldChange[];
  readonly emptyFields?: readonly string[];
  /** 0 to 1. Present when the match did not come from a shared ID. */
  readonly confidence?: number;
  readonly why?: string;
}

export interface Judgement {
  readonly record: string;
  readonly at: number;
  readonly state: LegState;
  readonly legs: readonly Leg[];
}

/** One run of a flow, in a shape every platform can fill. */
export interface RunTrace {
  readonly id: string;
  readonly version?: string;
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly status: 'success' | 'error' | 'running' | 'waiting' | 'stopped';
  readonly steps: readonly StepRun[];
  readonly error?: { readonly step?: string; readonly text: string };
  /** False when the platform gave no item data for this run. */
  readonly detailed: boolean;
}

export interface StepRun {
  readonly step: string;
  readonly at: number;
  readonly ms: number;
  readonly turn: number;
  readonly status: 'ok' | 'error';
  readonly error?: string;
  readonly from: readonly { readonly step: string; readonly out: number; readonly turn: number }[];
  readonly outs: readonly (readonly TraceItem[])[];
}

export interface TraceItem {
  readonly cells: Cells;
  /** Where this item came from: output item indexes of the previous steps. */
  readonly from: readonly { readonly input: number; readonly item: number }[] | null;
  /** The answer said something went wrong although the call succeeded. */
  readonly refusal?: string;
}

export interface FlowVersion {
  readonly id: string;
  readonly at: number;
}
