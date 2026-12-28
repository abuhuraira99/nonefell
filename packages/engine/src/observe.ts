import type { Arrival, Cell, Cells, Departure, Destination, FieldPair, Promise_ } from './types.ts';
import { canonical, flatten, kindOf, toCells, type Printer } from './cells.ts';
import { partsOf } from './draft.ts';

/** Some pairs compare a rewritten value, such as cents with euros. It gets its own cell. */
export const sourceName = (pair: FieldPair): string =>
  pair.as && pair.as !== 'same' ? `${pair.from}~${pair.as}` : pair.from;

export const sourceCell = (cells: Cells, pair: FieldPair): Cell | undefined =>
  cells[sourceName(pair)];

export interface SeenRow {
  readonly id: string;
  readonly at: number;
  readonly row: unknown;
}

/** Turns a row from the start into prints. After this the readable row can be forgotten. */
export function departure(
  seen: SeenRow,
  promise: Promise_,
  print: Printer,
  keep?: ReadonlySet<string>,
  keyField?: string,
): Departure {
  const flat = flatten(seen.row);
  const cells: Record<string, Cell> = { ...toCells(seen.row, print, keep) };
  for (const d of promise.to) {
    for (const pair of d.identity ? [d.identity, ...d.same] : d.same) {
      const name = sourceName(pair);
      if (name === pair.from) continue;
      const raw = flat[pair.from];
      const text = canonical(raw, pair.as);
      cells[name] = { k: kindOf(raw), p: text === '' ? '' : print(text) };
    }
  }
  const identity = promise.to.find((d) => d.identity)?.identity;
  const key = keyField ? cells[keyField]?.p : identity ? cells[sourceName(identity)]?.p : undefined;
  const parts = partsOf(flat);
  return { id: seen.id, key: key || null, at: seen.at, cells, ...(parts > 1 ? { parts } : {}) };
}

export function arrival(
  seen: SeenRow,
  destination: Destination,
  print: Printer,
  keep?: ReadonlySet<string>,
): Arrival {
  const cells = toCells(seen.row, print, keep);
  const key = destination.identity ? cells[destination.identity.to]?.p : undefined;
  return { id: seen.id, end: destination.end, key: key || null, at: seen.at, cells };
}
