import type { Cell, CellKind, Cells, Transform } from './types.ts';

/** Turns canonical text into a keyed print. Supplied by the host. */
export type Printer = (canonical: string) => string;

const JUNK = new Set([
  'undefined',
  'null',
  'nan',
  '[object object]',
  'none',
  '#ref!',
  '#n/a',
  '#value!',
  'invalid date',
]);
const LITERAL = /\{\{.*?\}\}|^=\{|\$json\b|\$node\b|\$\(['"]/;
const NUMBER = /^[-+]?[$€£¥]?\s?\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^[-+]?[$€£¥]?\s?\d+(?:\.\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

// eslint-disable-next-line no-control-regex
const FOREIGN = /[^\x00-\x7f]/;
/** Any gap that is more than one ordinary space. */
const WIDE = /[^\S ]|\s\s/;

export function kindOf(raw: unknown): CellKind {
  if (raw === null || raw === undefined) return 'empty';
  if (typeof raw === 'boolean') return 'flag';
  if (typeof raw === 'number' || typeof raw === 'bigint')
    return Number.isNaN(raw) ? 'junk' : 'number';
  if (Array.isArray(raw)) return raw.length === 0 ? 'empty' : 'list';
  if (typeof raw === 'object') return Object.keys(raw).length === 0 ? 'empty' : 'object';
  const text = String(raw).trim();
  if (text === '') return 'empty';
  // Most values are plain words. They are told apart by a look at a letter or two.
  const first = text.charCodeAt(0);
  const digits = first < 58 || first === 163 || first === 165 || first === 8364;
  if (digits && isNumeric(text)) return 'number';
  if (text.length <= 15 && JUNK.has(text.toLowerCase())) return 'junk';
  if ((text.includes('$') || text.includes('{')) && LITERAL.test(text)) return 'literal';
  return 'text';
}

/** "00123" and "1e5" are codes, not numbers. Reading them as numbers would join strangers. */
function isNumeric(text: string): boolean {
  return NUMBER.test(text) && !/^[-+]?0\d/.test(text) && text.replace(/\D/g, '').length <= 15;
}

/** One spelling per value, so that "49.00", 49 and "$49" agree. */
export function canonical(raw: unknown, as: Transform = 'same'): string {
  const kind = kindOf(raw);
  if (kind === 'empty') return '';
  if (kind === 'flag') return raw ? 'true' : 'false';
  if (kind === 'list' || kind === 'object') return stable(raw);
  const plain = String(raw).trim();
  const text = FOREIGN.test(plain) ? plain.normalize('NFKC') : plain;
  if (as === 'digits') return text.replace(/\D/g, '');
  if (as === 'last-part') return canonical(text.split(/[/:#]/).pop() ?? '');
  if (kind === 'number') {
    const n = Number(text.replace(/[$€£¥,\s]/g, ''));
    return String(as === 'cents' ? Math.round(n) / 100 : n);
  }
  if (text.charCodeAt(4) === 45 && ISO_DATE.test(text))
    return text
      .replace(' ', 'T')
      .replace(/\.\d+/, '')
      .replace(/\+00:00$/, 'Z');
  const low = text.toLowerCase();
  return WIDE.test(low) ? low.replace(/\s+/g, ' ') : low;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${k}:${stable(v)}`).join(',')}}`;
  }
  return canonical(value);
}

export function toCell(raw: unknown, print: Printer, keep = false): Cell {
  const k = kindOf(raw);
  const p = k === 'empty' ? '' : print(canonical(raw));
  const cell: Cell = { k, p, ...hints(raw, k, print) };
  return keep && k !== 'empty' ? { ...cell, v: String(raw).slice(0, 200) } : cell;
}

/** Small extra facts that later say how a value was damaged, still without the value. */
function hints(raw: unknown, k: CellKind, print: Printer): { l?: number; z?: string } {
  if (k === 'text') {
    const text = String(raw).trim();
    if (/^0+[1-9]\d*$/.test(text)) return { z: print(text.replace(/^0+/, '')) };
    return text.length > 12 ? { l: text.length } : {};
  }
  if (k === 'number') {
    const n = Number(canonical(raw));
    return Number.isInteger(n) ? {} : { z: print(String(Math.round(n))) };
  }
  return {};
}

/** Flattens nested fields to dotted names. Lists of objects stay whole. */
export function flatten(row: unknown, limit = 120): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let used = 0;
  const walk = (value: unknown, path: string, depth: number): void => {
    if (used >= limit) return;
    if (value !== null && typeof value === 'object' && !Array.isArray(value) && depth < 4) {
      for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k, depth + 1);
      return;
    }
    if (path) {
      out[path] = value;
      used += 1;
    }
  };
  walk(row, '', 0);
  return out;
}

export function toCells(
  row: unknown,
  print: Printer,
  keep: ReadonlySet<string> = new Set(),
): Cells {
  const out: Record<string, Cell> = {};
  for (const [name, raw] of Object.entries(flatten(row)))
    out[name] = toCell(raw, print, keep.has(name));
  return out;
}

export const isBlank = (cell: Cell | undefined): boolean =>
  cell === undefined || cell.k === 'empty';

/**
 * A small keyed hash for the browser demo and the tests, where every value is
 * invented. The service uses HMAC-SHA256 instead. See docs/privacy.md.
 */
export function demoPrinter(seed: string): Printer {
  return (text) => {
    let a = 0xdeadbeef ^ seed.length;
    let b = 0x41c6ce57 ^ seed.length;
    const all = `${seed}\u0000${text}`;
    for (let i = 0; i < all.length; i += 1) {
      const c = all.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
}
