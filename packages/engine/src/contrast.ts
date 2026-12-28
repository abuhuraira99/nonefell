import type { Cells, Departure } from './types.ts';
import { isBlank } from './cells.ts';
import { fisher } from './stats.ts';

/** Something the lost records have in common and the landed ones don't. */
export interface Shared {
  readonly kind:
    | 'renamed'
    | 'has-field'
    | 'lacks-field'
    | 'value'
    | 'other-value'
    | 'after'
    | 'between'
    | 'beyond';
  readonly field?: string;
  /** For a rename: the new name. */
  readonly now?: string;
  /** The readable value, only when the field may be kept. */
  readonly value?: string;
  readonly print?: string;
  readonly at?: number;
  readonly until?: number;
  readonly lost: number;
  readonly lostOf: number;
  readonly landed: number;
  readonly landedOf: number;
  /** Chance of seeing this by accident, after counting every trait that was tried. */
  readonly chance: number;
}

const MAX_VALUES = 24;

export function contrast(lost: readonly Departure[], landed: readonly Departure[]): Shared[] {
  if (lost.length < 2 || landed.length < 3) return [];
  const found: Shared[] = [];
  const fields = new Set([...lost, ...landed.slice(0, 500)].flatMap((d) => Object.keys(d.cells)));
  let tried = 0;
  const test = (
    trait: Omit<Shared, 'lost' | 'lostOf' | 'landed' | 'landedOf' | 'chance'>,
    has: (d: Departure) => boolean,
  ): void => {
    tried += 1;
    const a = lost.filter(has).length;
    if (a < Math.max(2, lost.length * 0.6)) return;
    const b = landed.filter(has).length;
    if (b / landed.length > 0.5) return;
    found.push({
      ...trait,
      lost: a,
      lostOf: lost.length,
      landed: b,
      landedOf: landed.length,
      chance: fisher(a, lost.length, b, landed.length),
    });
  };

  for (const field of fields) {
    test({ kind: 'has-field', field }, (d) => !isBlank(d.cells[field]));
    test({ kind: 'lacks-field', field }, (d) => isBlank(d.cells[field]));
    const values = new Map<string, number>();
    for (const d of lost) {
      const cell = d.cells[field];
      if (!isBlank(cell)) values.set(cell!.p, (values.get(cell!.p) ?? 0) + 1);
    }
    if (values.size === 0 || values.size > MAX_VALUES) continue;
    for (const [print, n] of values) {
      if (n < 2) continue;
      const value = lost.find((d) => d.cells[field]?.p === print)?.cells[field]?.v;
      test(
        { kind: 'value', field, print, ...(value === undefined ? {} : { value }) },
        (d) => d.cells[field]?.p === print,
      );
    }
  }

  const real = found
    .map((s) => ({ ...s, chance: Math.min(1, s.chance * tried) }))
    .filter((s) => s.chance < 0.05)
    .sort((a, b) => a.chance - b.chance || b.lost - a.lost);
  return joinRenames(real, lost, landed);
}

/** "email is missing" and "contact_email is new" are one fact, not two. */
function joinRenames(
  shared: readonly Shared[],
  lost: readonly Departure[],
  landed: readonly Departure[],
): Shared[] {
  const gone = shared.filter((s) => s.kind === 'lacks-field');
  const fresh = shared.filter((s) => s.kind === 'has-field');
  const used = new Set<Shared>();
  const renames: Shared[] = [];
  for (const g of gone) {
    const options = fresh
      .filter((f) => !used.has(f) && kindsAgree(g.field!, f.field!, lost, landed))
      .map((f) => ({ f, alike: likeness(g.field!, f.field!) }))
      .filter((o) => o.alike >= 0.34)
      .sort((a, b) => b.alike - a.alike);
    const best = options[0];
    if (!best) continue;
    used.add(best.f);
    used.add(g);
    renames.push({
      ...g,
      kind: 'renamed',
      now: best.f.field!,
      lost: Math.min(g.lost, best.f.lost),
      landed: Math.max(g.landed, best.f.landed),
    });
  }
  return [...renames, ...shared.filter((s) => !used.has(s))];
}

function kindsAgree(
  a: string,
  b: string,
  lost: readonly Departure[],
  landed: readonly Departure[],
): boolean {
  const x = landed.find((d) => !isBlank(d.cells[a]))?.cells[a]?.k;
  const y = lost.find((d) => !isBlank(d.cells[b]))?.cells[b]?.k;
  return x !== undefined && x === y;
}

const parts = (name: string): string[] =>
  name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** 0 to 1: how much two field names look like the same field. */
export function likeness(a: string, b: string): number {
  const x = parts(a);
  const y = parts(b);
  const both = x.filter((p) =>
    y.some(
      (q) => p === q || (p.length > 3 && q.length > 3 && (p.startsWith(q) || q.startsWith(p))),
    ),
  );
  const squash = (p: string[]): string => p.join('');
  if (squash(x) === squash(y)) return 1;
  return both.length / Math.max(x.length, y.length);
}

/** The source field whose value ended up in the wrong place. */
export function whoseValue(cells: Cells, print: string, except: string): string | undefined {
  return Object.entries(cells).find(
    ([name, c]) => name !== except && c.p === print && c.k !== 'empty' && c.k !== 'flag',
  )?.[0];
}
