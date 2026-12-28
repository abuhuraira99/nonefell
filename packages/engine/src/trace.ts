import type { FlowMap, Graph } from '@nonefell/flowmap';
import { after } from '@nonefell/flowmap';
import type { Cells, Departure, RunTrace, StepRun, TraceItem } from './types.ts';

/** How far one record got on its way to one destination. */
export type Stop =
  | { readonly how: 'no-run' }
  | { readonly how: 'no-detail' }
  /** It went into this step and never came out on the side that leads on. */
  | { readonly how: 'stopped'; readonly step: string; readonly out?: number }
  /** The run ended before this record's turn. */
  | { readonly how: 'not-reached'; readonly step: string; readonly text?: string }
  | { readonly how: 'failed'; readonly step: string; readonly text: string }
  | { readonly how: 'hidden'; readonly step: string; readonly text: string }
  | { readonly how: 'refused'; readonly step: string; readonly text: string }
  /** The last step did its work and reported no problem. */
  | { readonly how: 'passed'; readonly step: string; readonly times: number };

export interface Visit {
  readonly step: string;
  readonly at: number;
  readonly ms: number;
  readonly items: readonly TraceItem[];
  /** Outputs this record left by. Empty when it went no further. */
  readonly outs: readonly number[];
}

export interface Trail {
  readonly run?: string;
  readonly version?: string;
  readonly runs: number;
  readonly visits: readonly Visit[];
}

export interface Entry {
  readonly trace: RunTrace;
  readonly step: number;
  readonly item: number;
}

/** Finds the runs that handled a record, by the print of its ID. */
export class RunIndex {
  private readonly entries = new Map<string, Entry[]>();
  readonly traces: readonly RunTrace[];

  constructor(traces: readonly RunTrace[], keyFields?: ReadonlySet<string>) {
    this.traces = [...traces].sort((a, b) => a.startedAt - b.startedAt);
    for (const trace of this.traces) {
      const first = trace.steps.slice(0, 4);
      first.forEach((run, step) => {
        run.outs.forEach((items) =>
          items.forEach((t, item) => {
            const prints = new Set<string>();
            for (const [name, cell] of Object.entries(t.cells)) {
              if (cell.k === 'empty' || cell.k === 'flag') continue;
              if (
                keyFields &&
                !keyFields.has(name) &&
                !keyFields.has(name.replace(/^(?:body|data|payload)\./, ''))
              )
                continue;
              prints.add(cell.p);
            }
            for (const p of prints) {
              const list = this.entries.get(p) ?? [];
              if (!list.some((e) => e.trace.id === trace.id))
                this.entries.set(p, [...list, { trace, step, item }]);
            }
          }),
        );
      });
    }
  }

  find(d: Departure): readonly Entry[] {
    return d.key === null ? [] : (this.entries.get(d.key) ?? []);
  }
}

const slot = (step: string, turn: number, out: number): string =>
  `${step}\u0000${turn}\u0000${out}`;

/** Follows one record through one run, item by item. */
export function trailOf(entries: readonly Entry[], key: string | null): Trail {
  const entry = entries.at(-1);
  if (!entry) return { runs: 0, visits: [] };
  const { trace } = entry;
  const held = new Map<string, Set<number>>();
  const visits: Visit[] = [];
  trace.steps.forEach((run, index) => {
    if (index < entry.step) return;
    if (index === entry.step) {
      const outs = run.outs.flatMap((items, out) => (out === 0 && items[entry.item] ? [out] : []));
      for (const out of outs) held.set(slot(run.step, run.turn, out), new Set([entry.item]));
      visits.push({
        step: run.step,
        at: run.at,
        ms: run.ms,
        items: run.outs[0]?.[entry.item] ? [run.outs[0][entry.item]!] : [],
        outs,
      });
      return;
    }
    const mine = run.from.map((f) => held.get(slot(f.step, f.turn, f.out)));
    if (!mine.some((s) => s && s.size > 0)) return;
    const items: TraceItem[] = [];
    const outs: number[] = [];
    run.outs.forEach((list, out) => {
      const kept = heirs(run, list, out, mine, key);
      if (kept.size === 0) return;
      held.set(slot(run.step, run.turn, out), kept);
      outs.push(out);
      for (const i of kept) items.push(list[i]!);
    });
    visits.push({ step: run.step, at: run.at, ms: run.ms, items, outs });
  });
  return {
    run: trace.id,
    ...(trace.version ? { version: trace.version } : {}),
    runs: entries.length,
    visits,
  };
}

/** Which items that came out belong to the ones that went in. */
function heirs(
  run: StepRun,
  list: readonly TraceItem[],
  out: number,
  mine: readonly (Set<number> | undefined)[],
  key: string | null,
): Set<number> {
  const kept = new Set<number>();
  const incoming = mine.reduce((n, s) => n + (s?.size ?? 0), 0);
  const total = run.outs.reduce((n, items) => n + items.length, 0);
  list.forEach((item, i) => {
    if (item.from !== null) {
      if (item.from.some((f) => mine[f.input]?.has(f.item))) kept.add(i);
      return;
    }
    // No lineage given. The ID itself is the next best proof, then the order.
    if (key !== null && Object.values(item.cells).some((c) => c.p === key)) kept.add(i);
    else if (
      run.outs.length === 1 &&
      total === incomingSize(run, list) &&
      mine[0]?.has(i) &&
      out === 0
    )
      kept.add(i);
    else if (incoming === 1 && total === 1) kept.add(i);
  });
  return kept;
}

const incomingSize = (run: StepRun, list: readonly TraceItem[]): number =>
  run.from.length === 1 ? list.length : -1;

/** Where the record left the way to `target`. */
export function stopOf(
  trail: Trail,
  trace: RunTrace | undefined,
  target: string | undefined,
  graph: Graph,
): Stop {
  if (trail.runs === 0) return { how: 'no-run' };
  if (!trace?.detailed || trail.visits.length === 0) return { how: 'no-detail' };
  const step = (id: string): FlowMap['steps'][number] | undefined => graph.step.get(id);
  const leads = (id: string): boolean =>
    target !== undefined && (id === target || after(graph, id).some((s) => s.id === target));
  const spoken = trail.visits.flatMap((v) =>
    v.items.filter((i) => i.refusal).map((i) => ({ step: v.step, text: i.refusal! })),
  );

  const reached = trail.visits.filter((v) => v.step === target);
  // The step ran, gave results for others, and none for this one.
  const left =
    reached.length > 0 &&
    reached.every((v) => v.items.length === 0) &&
    trace.steps.some(
      (s) =>
        s.step === target && s.outs.some((o) => o.length > 0 && o.every((i) => i.from !== null)),
    );
  if (left) return { how: 'stopped', step: target! };
  if (reached.length > 0) {
    const bad = spoken.find((s) => s.step === target);
    if (bad) return { how: step(bad.step)?.onError === 'hide' ? 'hidden' : 'refused', ...bad };
    if (trace.error && trace.error.step === target)
      return { how: 'failed', step: target!, text: trace.error.text };
    if (step(target!)?.onError === 'branch') {
      const errorOut = step(target!)!.outs.length - 1;
      if (reached.some((v) => v.outs.includes(errorOut)))
        return { how: 'hidden', step: target!, text: 'It left by the error path' };
    }
    return {
      how: 'passed',
      step: target!,
      times: reached.reduce((n, v) => n + Math.max(1, v.items.length), 0),
    };
  }

  const onPath = trail.visits.filter((v) => leads(v.step));
  const last = onPath.at(-1);
  if (!last) return { how: 'no-detail' };
  const bad = spoken.filter((s) => onPath.some((v) => v.step === s.step)).at(-1);
  if (bad) return { how: step(bad.step)?.onError === 'hide' ? 'hidden' : 'refused', ...bad };
  if (trace.error && trace.error.step !== undefined) {
    if (trace.error.step === last.step && last.outs.length === 0)
      return { how: 'failed', step: last.step, text: trace.error.text };
    if (last.outs.length > 0)
      return { how: 'not-reached', step: trace.error.step, text: trace.error.text };
  }
  return {
    how: 'stopped',
    step: last.step,
    ...(last.outs[0] === undefined ? {} : { out: last.outs[0] }),
  };
}

/** The first step where a value that doesn't belong to the record turned up on it. */
export function firstSeenWith(trail: Trail, print: string): string | undefined {
  return trail.visits.find((v) => v.items.some((i) => has(i.cells, print)))?.step;
}

/** The last step where a value was still on the record. */
export function lastSeenWith(
  trail: Trail,
  print: string,
): { readonly kept: string | null; readonly lost: string | null } {
  let kept: string | null = null;
  let lost: string | null = null;
  for (const v of trail.visits) {
    if (v.items.length === 0) continue;
    if (v.items.some((i) => has(i.cells, print))) {
      kept = v.step;
      lost = null;
    } else if (kept !== null && lost === null) lost = v.step;
  }
  return { kept, lost };
}

const has = (cells: Cells, print: string): boolean =>
  Object.values(cells).some((c) => c.p === print);

const MAIL = /[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}/gi;
const LONG_NUMBER = /\+?\d[\d\s()-]{6,}\d/g;
const SECRET = /\b(?:sk|pk|key|token|bearer|shpat|pat|xox[bp])[-_\s:=][\w.-]{8,}/gi;

/** Error texts often quote the customer back. Keep the message, lose the person. */
export function scrub(text: string): string {
  return text
    .replace(SECRET, '[secret]')
    .replace(MAIL, '[email]')
    .replace(LONG_NUMBER, '[number]')
    .replace(/"[^"]{25,}"/g, '"…"')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** A 200 answer that says no. Returns the reason, scrubbed. */
const PAGE = /^\s*(?:<!doctype html|<html)/i;
const LEFT_OUT = [
  'skipped',
  'failed',
  'rejected',
  'failures',
  'invalid',
  'not_imported',
  'notImported',
  'unprocessed',
];

export function refusalOf(raw: unknown, depth = 0): string | undefined {
  if (typeof raw === 'string' && PAGE.test(raw)) {
    return /sign[- ]?in|log[- ]?in|password/i.test(raw)
      ? 'It answered with a sign-in page'
      : 'It answered with a web page instead of data';
  }
  if (raw === null || typeof raw !== 'object' || depth > 3) return undefined;
  if (Array.isArray(raw)) return raw.length === 1 ? refusalOf(raw[0], depth + 1) : undefined;
  const o = raw as Record<string, unknown>;
  for (const name of ['error', 'errors', 'userErrors', 'user_errors', 'fault', 'exception']) {
    const v = o[name];
    if (v === undefined || v === null || v === false || v === '' || v === 0) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (typeof v === 'object' && Object.keys(v).length === 0) continue;
    return scrub(messageOf(v));
  }
  for (const name of LEFT_OUT) {
    const v = o[name];
    if (Array.isArray(v) && v.length > 0) return `It reported ${v.length} as “${name}”`;
    if (typeof v === 'number' && v > 0) return `It reported ${v} as “${name}”`;
  }
  const status = String(o['status'] ?? o['result'] ?? '').toLowerCase();
  const code = Number(o['statusCode'] ?? o['status_code'] ?? o['code'] ?? o['status']);
  if (
    o['success'] === false ||
    o['ok'] === false ||
    /^(?:error|failed|failure|rejected|invalid|denied)$/.test(status) ||
    (code >= 400 && code < 600)
  ) {
    return scrub(messageOf(o));
  }
  for (const v of Object.values(o)) {
    if (typeof v !== 'string' && (v === null || typeof v !== 'object' || Array.isArray(v)))
      continue;
    const inner = refusalOf(v, depth + 1);
    if (inner) return inner;
  }
  return undefined;
}

function messageOf(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return messageOf(v[0]);
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    for (const name of [
      'message',
      'description',
      'detail',
      'error_description',
      'reason',
      'title',
      'error',
      'msg',
      'status',
    ]) {
      if (typeof o[name] === 'string' && o[name] !== '') return o[name];
    }
    return 'It answered with an error';
  }
  return String(v);
}
