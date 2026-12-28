import type { FlowMap } from '@nonefell/flowmap';
import { after, graphOf, plainName, rulesOf } from '@nonefell/flowmap';
import { canonical, flatten, kindOf, type Printer } from './cells.ts';
import type { Condition, Destination, FieldPair, Promise_, Transform } from './types.ts';
import { quantile, wilsonLow } from './stats.ts';

/** Raw rows are only held while the first draft is written. */
export interface RawRow {
  readonly at: number;
  readonly row: unknown;
}

export interface DraftEnd {
  readonly end: string;
  readonly noun: { readonly one: string; readonly many: string };
  readonly rows: readonly RawRow[];
}

export type PartName = 'identity' | 'when' | 'count' | 'within' | 'same' | 'filled';

export interface Evidence {
  readonly part: PartName;
  readonly end?: string;
  readonly field?: string;
  readonly words: string;
  /** 0 to 1. */
  readonly confidence: number;
}

export interface Question {
  readonly words: string;
  readonly records: number;
  /** Yes: these are left out of the promise. */
  readonly condition?: Condition;
  /** Yes: this field has to be filled in from now on. */
  readonly fill?: { readonly end: string; readonly field: string };
}

export interface Draft {
  readonly promise: Promise_;
  readonly evidence: readonly Evidence[];
  /** Things only a person can know, such as whether an exception is meant. */
  readonly questions: readonly Question[];
  readonly records: number;
}

export interface DraftInput {
  readonly noun: { readonly one: string; readonly many: string };
  readonly source: readonly RawRow[];
  readonly ends: readonly DraftEnd[];
  readonly map?: FlowMap;
  readonly print: Printer;
}

const MIN = 60_000;
const TRANSFORMS: readonly Transform[] = ['same', 'cents', 'last-part'];
const STEPS_MIN = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440, 2880];
const NOT_ID =
  /(?:^|\.)(?:created|updated|processed|date|time|timestamp|status|state|currency|country|quantity|qty|count|total|amount|price|name|first_?name|last_?name|test|url)(?:_?at)?$/i;

const onRight = (as: Transform | undefined): Transform => (as === 'last-part' ? as : 'same');

type Flat = { at: number; f: Record<string, unknown> };

export function draftPromise(input: DraftInput): Draft {
  const source: Flat[] = input.source.map((r) => ({ at: r.at, f: flatten(r.row) }));
  const evidence: Evidence[] = [];
  const to: Destination[] = [];
  const lags: number[] = [];
  const landedPer: Set<number>[] = [];
  const gaps: Question[] = [];

  const first = Math.min(...source.map((r) => r.at));
  const last = Math.max(...source.map((r) => r.at));
  for (const end of input.ends) {
    const all: Flat[] = end.rows.map((r) => ({ at: r.at, f: flatten(r.row) }));
    // Rows from before or long after the records that were read can't be matched to anything.
    const inside = all.filter((r) => r.at >= first - MIN && r.at <= last + MIN);
    const rows = inside.length >= 3 ? inside : all;
    const id = findIdentity(source, rows);
    if (id) {
      evidence.push({
        part: 'identity',
        end: end.end,
        field: id.pair.from,
        confidence: id.confidence,
        words: `“${id.pair.from}” and “${id.pair.to}” carry the same value in ${id.hits} of ${id.of} ${end.noun.many}`,
      });
    } else {
      evidence.push({
        part: 'identity',
        end: end.end,
        confidence: 0.3,
        words: `The two sides share no ID. ${cap(end.noun.many)} are matched on several fields, and doubtful ones are shown to you`,
      });
    }
    const pairs = id ? pairUp(source, rows, id.pair) : [];
    const landed = new Set(pairs.map((p) => p.source));
    landedPer.push(landed);
    const count = countPer(pairs, source);
    if (pairs.length > 0) {
      const hits = [...countBy(pairs.map((p) => p.source)).values()].filter(
        (n) => n === count,
      ).length;
      evidence.push({
        part: 'count',
        end: end.end,
        confidence: wilsonLow(hits, landed.size),
        words:
          count === 'per-part'
            ? `One ${end.noun.one} for each line of the ${input.noun.one}`
            : `${hits} of ${landed.size} made exactly ${count === 1 ? `one ${end.noun.one}` : `${count} ${end.noun.many}`}`,
      });
      lags.push(...firstArrivals(pairs, source, rows));
    }
    const same = samePairs(source, rows, pairs, id?.pair);
    for (const s of same)
      evidence.push({
        part: 'same',
        end: end.end,
        field: s.pair.to,
        confidence: wilsonLow(s.hits, s.of),
        words: `“${s.pair.to}” was the same as “${s.pair.from}” in ${s.hits} of ${s.of}`,
      });
    const filled = rows.length >= 5 ? alwaysFilled(rows) : [];
    for (const f of filled.slice(0, 6))
      evidence.push({
        part: 'filled',
        end: end.end,
        field: f,
        confidence: wilsonLow(rows.length, rows.length),
        words: `“${f}” was never empty in ${rows.length} ${end.noun.many}`,
      });
    for (const [name, n] of nearlyFilled(rows)) {
      gaps.push({
        records: n,
        words: `“${name}” was empty in ${n} of ${rows.length} ${end.noun.many}. Should it always be filled in?`,
        fill: { end: end.end, field: name },
      });
    }
    to.push({
      end: end.end,
      noun: end.noun,
      count,
      identity: id?.pair ?? null,
      same: id ? same.map((s) => s.pair) : loosePairs(source, rows),
      filled: filled.slice(0, 6),
    });
  }

  lags.sort((a, b) => a - b);
  const worst = quantile(lags, 0.99);
  const minutes =
    STEPS_MIN.find((m) => m * 60_000 >= worst * 1.5 && m * 60_000 >= worst + 45_000) ?? 2880;
  if (lags.length > 0) {
    evidence.push({
      part: 'within',
      confidence: wilsonLow(lags.filter((l) => l <= minutes * 60_000).length, lags.length),
      words: `Half arrived within ${spell(quantile(lags, 0.5))}, and 99 of 100 within ${spell(worst)}`,
    });
  }

  const everywhere = source.map((_, i) => landedPer.length > 0 && landedPer.every((s) => s.has(i)));
  const { when, questions } = findConditions(source, everywhere, input);
  questions.push(...gaps);
  for (const c of when)
    evidence.push({
      part: 'when',
      field: c.field,
      confidence: 0.95,
      words: `The flow itself only lets these through: ${c.words}`,
    });

  return {
    promise: {
      noun: input.noun,
      when,
      withinMs: minutes * 60_000,
      graceMs: Math.max(minutes * 60_000, 5 * 60_000),
      to,
    },
    evidence,
    questions,
    records: source.length,
  };
}

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

function spell(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} seconds`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} minutes` : `${Math.round(m / 60)} hours`;
}

function columns(rows: readonly Flat[]): string[] {
  return [...new Set(rows.slice(0, 400).flatMap((r) => Object.keys(r.f)))];
}

function findIdentity(
  source: readonly Flat[],
  rows: readonly Flat[],
): { pair: FieldPair; hits: number; of: number; confidence: number } | null {
  let best: {
    pair: FieldPair;
    hits: number;
    of: number;
    confidence: number;
    score: number;
  } | null = null;
  const sources = columns(source).map((name) => ({ name, values: source.map((r) => r.f[name]) }));
  for (const to of columns(rows)) {
    const right = rows.map((r) => r.f[to]).filter((v) => usable(v));
    if (right.length < Math.max(3, rows.length * 0.7)) continue;
    for (const from of sources) {
      const left = from.values.filter((v) => usable(v));
      if (left.length < source.length * 0.7) continue;
      for (const as of TRANSFORMS) {
        if (as === 'cents') continue;
        const known = countBy(left.map((v) => canonical(v, as)));
        const unique = known.size / left.length;
        if (unique < 0.9) continue;
        const hits = right.filter((v) => known.has(canonical(v, onRight(as)))).length;
        if (hits < 3 || hits / right.length < 0.6) continue;
        const repeated = 1 - new Set(right.map((v) => canonical(v))).size / right.length;
        const penalty =
          repeated * 0.15 +
          (NOT_ID.test(from.name) || NOT_ID.test(to) ? 0.6 : 0) +
          (as === 'same' ? 0 : 0.05) +
          (/mail|phone/i.test(from.name) ? 0.15 : 0);
        const bonus =
          (/(?:^|[._])(?:id|number|no|ref|reference|key|code)$/i.test(from.name) ? 0.08 : 0) +
          (tail(from.name) === tail(to) ? 0.03 : 0);
        const score = (hits / right.length) * unique - penalty + bonus;
        if (!best || score > best.score)
          best = {
            pair: { from: from.name, to, ...(as === 'same' ? {} : { as }) },
            hits,
            of: right.length,
            confidence: wilsonLow(hits, right.length),
            score,
          };
      }
    }
  }
  return best && best.score > 0.45 ? best : null;
}
const tail = (name: string): string => name.split('.').pop()!.toLowerCase();

function usable(v: unknown): boolean {
  const k = kindOf(v);
  return (k === 'text' || k === 'number') && String(v).trim().length >= 2;
}

type Pair = { source: number; row: number };

function pairUp(source: readonly Flat[], rows: readonly Flat[], id: FieldPair): Pair[] {
  const where = new Map<string, number>();
  source.forEach((r, i) => {
    const key = canonical(r.f[id.from], id.as);
    if (key && !where.has(key)) where.set(key, i);
  });
  return rows.flatMap((r, row) => {
    const i = where.get(canonical(r.f[id.to], onRight(id.as)));
    return i === undefined ? [] : [{ source: i, row }];
  });
}

function countBy<T>(items: readonly T[]): Map<T, number> {
  const m = new Map<T, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return m;
}

function countPer(pairs: readonly Pair[], source: readonly Flat[]): number | 'per-part' {
  const per = countBy(pairs.map((p) => p.source));
  if (per.size === 0) return 1;
  const lists = [...per].filter(([i, n]) => partsOf(source[i]!.f) === n).length;
  const mode = [...countBy([...per.values()])].sort((a, b) => b[1] - a[1])[0]!;
  return lists > mode[1] ? 'per-part' : mode[0];
}

/** How many lines a record has, when it carries exactly one list of objects. */
export function partsOf(f: Record<string, unknown>): number {
  const found = Object.entries(f).filter(
    ([name, v]) =>
      Array.isArray(v) &&
      v.length > 0 &&
      typeof v[0] === 'object' &&
      /line|item|product|position/i.test(name),
  );
  return found.length === 1 ? (found[0]![1] as unknown[]).length : 1;
}

function firstArrivals(
  pairs: readonly Pair[],
  source: readonly Flat[],
  rows: readonly Flat[],
): number[] {
  const last = new Map<number, number>();
  for (const p of pairs) {
    const lag = Math.max(0, rows[p.row]!.at - source[p.source]!.at);
    last.set(p.source, Math.max(last.get(p.source) ?? 0, lag));
  }
  return [...last.values()];
}

function samePairs(
  source: readonly Flat[],
  rows: readonly Flat[],
  pairs: readonly Pair[],
  id: FieldPair | undefined,
): { pair: FieldPair; hits: number; of: number }[] {
  if (pairs.length < 5) return [];
  const out: { pair: FieldPair; hits: number; of: number; score: number }[] = [];
  for (const to of columns(rows)) {
    if (to === id?.to || isOwnTime(rows, to)) continue;
    const options: typeof out = [];
    for (const from of columns(source)) {
      for (const as of TRANSFORMS) {
        let hits = 0;
        let of = 0;
        const values = new Set<string>();
        for (const p of pairs) {
          const x = source[p.source]!.f[from];
          const y = rows[p.row]!.f[to];
          if (kindOf(x) === 'empty') continue;
          of += 1;
          const c = canonical(x, as);
          values.add(c);
          if (c !== '' && c === canonical(y, onRight(as))) hits += 1;
          // Most pairs of fields have nothing to do with each other. A few rows show it.
          else if (of - hits > pairs.length * 0.1) break;
        }
        if (of - hits > pairs.length * 0.1) continue;
        if (of < Math.max(5, pairs.length * 0.5) || hits / of < 0.9) continue;
        // A constant agrees with every other constant. That proves nothing.
        if (values.size < Math.min(4, of * 0.2)) continue;
        const score =
          hits / of +
          (tail(from) === tail(to) ? 0.1 : 0) -
          (as === 'same' ? 0 : 0.03) -
          from.split('.').length * 0.005;
        options.push({ pair: { from, to, ...(as === 'same' ? {} : { as }) }, hits, of, score });
      }
    }
    options.sort((a, b) => b.score - a.score);
    if (options[0]) out.push(options[0]);
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 8);
}

/** The moment a row was made. It can match the start to the second, and means nothing. */
function isOwnTime(rows: readonly Flat[], name: string): boolean {
  // Reading a date out of text needs no clock.
  // eslint-disable-next-line no-restricted-globals
  const read = (v: unknown): number => Date.parse(String(v ?? ''));
  const near = rows.filter((r) => Math.abs(read(r.f[name]) - r.at) < 2_000).length;
  return near > rows.length * 0.8;
}

/** Without a shared ID, fields whose values overlap are what matching can use. */
function loosePairs(source: readonly Flat[], rows: readonly Flat[]): FieldPair[] {
  const out: { pair: FieldPair; score: number }[] = [];
  for (const to of columns(rows)) {
    const right = rows.map((r) => canonical(r.f[to])).filter(Boolean);
    if (right.length < rows.length * 0.5 || new Set(right).size < 3) continue;
    let best: { pair: FieldPair; score: number } | null = null;
    for (const from of columns(source)) {
      for (const as of TRANSFORMS) {
        const left = new Set(source.map((r) => canonical(r.f[from], as)).filter(Boolean));
        const share = right.filter((v) => left.has(v)).length / right.length;
        const score = share + (tail(from) === tail(to) ? 0.05 : 0) - (as === 'same' ? 0 : 0.03);
        if (share > 0.6 && (!best || score > best.score))
          best = { pair: { from, to, ...(as === 'same' ? {} : { as }) }, score };
      }
    }
    if (best) out.push(best);
  }
  return out
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((o) => o.pair);
}

function alwaysFilled(rows: readonly Flat[]): string[] {
  return columns(rows).filter((name) => {
    if (/^(?:id|row_number|_id|created_?at|createdTime)$/i.test(name)) return false;
    return rows.every((r) => !['empty', 'junk', 'literal'].includes(kindOf(r.f[name])));
  });
}

/** Fields that are empty now and then: an optional field, or a fault that is already there. */
function nearlyFilled(rows: readonly Flat[]): [string, number][] {
  if (rows.length < 20) return [];
  return columns(rows)
    .map((name): [string, number] => [
      name,
      rows.filter((r) => kindOf(r.f[name]) === 'empty').length,
    ])
    .filter(([, n]) => n > 0 && n <= rows.length * 0.15)
    .slice(0, 3);
}

/**
 * Records that never arrive are either not meant to, or lost. The past can't
 * tell the two apart, so a rule is only drafted when the flow itself has a
 * condition on that field. Everything else becomes a question.
 */
function findConditions(
  source: readonly Flat[],
  landed: readonly boolean[],
  input: DraftInput,
): { when: Condition[]; questions: Question[] } {
  const when: Condition[] = [];
  const questions: Question[] = [];
  const missed = source.filter((_, i) => !landed[i]).length;
  if (missed === 0 || missed === source.length) return { when, questions };
  const inFlow = new Map<string, { op: string; right: string }>();
  if (input.map) {
    const g = graphOf(input.map);
    for (const s of input.map.steps) {
      if (s.kind !== 'filter' || after(g, s.id).length === 0) continue;
      for (const r of rulesOf(s.params))
        inFlow.set(tail(plainName(r.left)), { op: r.op, right: r.right });
    }
  }
  for (const name of columns(source)) {
    const values = new Map<string, { raw: unknown; yes: number; no: number }>();
    source.forEach((r, i) => {
      const c = canonical(r.f[name]);
      const v = values.get(c) ?? { raw: r.f[name], yes: 0, no: 0 };
      if (landed[i]) v.yes += 1;
      else v.no += 1;
      values.set(c, v);
    });
    if (values.size < 2 || values.size > 8) continue;
    const never = [...values].filter(([, v]) => v.yes === 0 && v.no >= 2);
    const always = [...values].filter(([, v]) => v.yes > 0);
    const explained = never.reduce((n, [, v]) => n + v.no, 0);
    if (never.length === 0 || always.length === 0 || explained < missed * 0.6) continue;
    const rule = inFlow.get(tail(name));
    const one = always.length === 1 ? always[0]! : undefined;
    if (
      rule &&
      one &&
      one[0] !== '' &&
      /^equals?$/.test(rule.op) &&
      canonical(rule.right) === one[0]
    ) {
      when.push({
        field: name,
        op: 'is',
        prints: [input.print(one[0])],
        words: String(one[1].raw),
      });
      return { when, questions: [] };
    }
    for (const [c, v] of never) {
      const blank = c === '';
      questions.push({
        records: v.no,
        words: blank
          ? `${v.no} ${input.noun.many} had no “${tail(name)}” and never arrived. Is that on purpose?`
          : `${v.no} ${input.noun.many} with “${tail(name)}” ${String(v.raw)} never arrived. Is that on purpose?`,
        condition: {
          field: name,
          op: blank ? 'filled' : 'is-not',
          prints: blank ? [] : [input.print(c)],
          words: blank ? '' : String(v.raw),
        },
      });
    }
  }
  return { when, questions: questions.sort((a, b) => b.records - a.records).slice(0, 3) };
}
