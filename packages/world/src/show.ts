import {
  arrival,
  because,
  bodyOf,
  demoPrinter,
  departure,
  draftPromise,
  follow,
  gapWords,
  guessTargets,
  headline,
  hear,
  inCommon,
  mend,
  investigate,
  leaving,
  nextAct,
  orderOf,
  planReplay,
  prove,
  rebuild,
  RunIndex,
  sentence,
  trailOf,
  unchangedSince,
  type Evidence,
  type Example,
  type Judgement,
  type LegState,
  type Loss,
  type Phrase,
  type Promise_,
  type ReplayPlan,
  type Send,
} from '@nonefell/engine';
import { readRun } from '@nonefell/connectors/n8n/run';
import { readFlow, type FlowMap } from '@nonefell/flowmap';
import { Rng } from './rng.ts';
import { makeWeek, outside, PROTECTIONS, type Row, type Week } from './week.ts';
import type { Trouble } from './flows.ts';

type Json = Record<string, unknown>;
type End = 'invoices' | 'sheet' | 'mail';

export const NOUNS: Readonly<Record<End, { one: string; many: string }>> = {
  invoices: { one: 'invoice', many: 'invoices' },
  sheet: { one: 'row', many: 'rows' },
  mail: { one: 'email', many: 'emails' },
};
const ENDS: readonly End[] = ['invoices', 'sheet', 'mail'];
const KEEP = new Set(['status', 'sku', 'item', 'delivery', 'country']);

export interface ShowStep {
  readonly id: string;
  readonly name: string;
  readonly app: string;
  readonly action: string;
  /** The destination this step fills, if any. */
  readonly end?: string;
}

export interface ShowVisit {
  readonly step: string;
  readonly at: number;
  readonly ms: number;
  /** Readable values at this step. Everyone here is invented. */
  readonly values: Json;
  readonly went: 'on' | 'nowhere';
}

export interface ShowRecord {
  readonly id: string;
  readonly number: string;
  readonly at: number;
  readonly name: string;
  readonly item: string;
  readonly total: number;
  readonly state: LegState;
  /** Index of the last step it reached. */
  readonly reached: number;
  readonly runId: string;
  readonly runMs: number;
  readonly visits: readonly ShowVisit[];
  readonly source: Json;
}

export interface ShowLoss {
  readonly step: string;
  readonly records: readonly string[];
  readonly headline: string;
  readonly because: string;
  /** What has to change in the flow, or the next one falls as well. */
  readonly mend: string;
  readonly inCommon: string | null;
  readonly change: {
    readonly words: string;
    readonly before: string;
    readonly after: string;
    readonly gap: string;
  } | null;
  readonly raw: Loss;
  /** The two sides that didn't meet: what the step wanted and what it got. */
  readonly clash: {
    readonly wants: string;
    readonly want: string;
    readonly gets: string;
    readonly got: string;
  };
}

export type PutBackEvent =
  | { readonly kind: 'plan'; readonly record: string; readonly plan: ReplayPlan }
  | {
      readonly kind: 'looked';
      readonly record: string;
      readonly end: string;
      readonly found: boolean;
    }
  | { readonly kind: 'sent'; readonly record: string; readonly end: string; readonly body: Json }
  | { readonly kind: 'confirmed'; readonly record: string; readonly end: string }
  | { readonly kind: 'landed'; readonly record: string };

export interface Show {
  readonly seed: number;
  readonly trouble: Trouble;
  readonly shop: string;
  readonly from: number;
  readonly now: number;
  readonly steps: readonly ShowStep[];
  readonly records: readonly ShowRecord[];
  readonly promise: Promise_;
  readonly promiseWords: readonly Phrase[];
  readonly evidence: readonly Evidence[];
  readonly loss: ShowLoss;
  /** How many past records each repair recipe rebuilt exactly. */
  readonly proof: readonly {
    readonly end: string;
    readonly rebuilt: number;
    readonly tried: number;
  }[];
  /** Puts one record back with the real replay rules. Yields every act. */
  putBack(id: string): Generator<PutBackEvent>;
  /** Judges everything again. Doubles would show up here. */
  recount(): { landed: number; missing: number; doubled: number };
}

/** The bare run log of the week. It is ready long before anything has been followed. */
export interface RunLog {
  readonly shop: string;
  readonly runs: readonly { readonly runId: string; readonly at: number; readonly runMs: number }[];
}

/** The showpiece: one invented week, followed by the real engine. */
export function makeShow(
  seed: number,
  now: number,
  trouble?: Trouble,
  first?: (log: RunLog) => void,
): Show {
  const week = makeWeek(seed, { now, ...(trouble ? { trouble } : {}) });
  first?.({
    shop: week.shop,
    runs: week.executions.map((e) => ({
      runId: String(e.id),
      at: Date.parse(e.startedAt),
      runMs: Date.parse(e.stoppedAt!) - Date.parse(e.startedAt),
    })),
  });
  const print = demoPrinter(`show-${seed}`);
  const map = readFlow(week.versions.at(-1)!.file);
  const ends = ENDS.map((end) => ({ end, noun: NOUNS[end], rows: week.ends[end] }));
  const draft = draftPromise({
    noun: { one: 'order', many: 'orders' },
    source: week.orders,
    ends,
    map,
    print,
  });
  const { promise } = draft;
  const targets = guessTargets(map, ends);
  const departures = week.orders.map((o) => departure(o, promise, print, KEEP));
  const arrivals = () =>
    ENDS.flatMap((end) =>
      week.ends[end].map((r) =>
        arrival(
          r,
          promise.to.find((d) => d.end === end)!,
          print,
        ),
      ),
    );
  const traces = week.executions.map((e) => readRun(e, { print, map }));
  const versions = week.versions.map((v) => ({ id: v.id, at: v.at, map: readFlow(v.file) }));
  const found = investigate({
    promise,
    now,
    departures,
    arrivals: arrivals(),
    sights: ENDS.map((end) => ({ end, readThrough: now })),
    traces,
    map,
    versions,
    targets,
  });
  const steps: ShowStep[] = map.steps.map((s) => {
    const end = Object.entries(targets).find(([, id]) => id === s.id)?.[0];
    return { id: s.id, name: s.name, app: s.app, action: s.action, ...(end ? { end } : {}) };
  });
  const place = new Map(steps.map((s, i) => [s.id, i]));
  const index = new RunIndex(traces, new Set(['number']));
  const judged = new Map(found.judgements.map((j) => [j.record, j]));
  const runs = new Map(week.executions.map((e) => [String(e.id), e]));
  const records = week.orders.map((o, i): ShowRecord => {
    const trail = trailOf(index.find(departures[i]!), departures[i]!.key);
    const data = runs.get(trail.run!)!;
    const all = data.data!.resultData!.runData!;
    const row = o.row as {
      number: string;
      customer: { name: string };
      item: string;
      total: number;
    };
    return {
      id: o.id,
      number: row.number,
      at: o.at,
      name: row.customer.name,
      item: row.item,
      total: row.total,
      state: judged.get(o.id)!.state,
      reached: Math.max(...trail.visits.map((v) => place.get(v.step) ?? 0)),
      runId: trail.run!,
      runMs: Date.parse(data.stoppedAt!) - Date.parse(data.startedAt),
      visits: trail.visits.map((v) => ({
        step: v.step,
        at: v.at,
        ms: v.ms,
        went: v.outs.length > 0 ? 'on' : 'nowhere',
        values: (all[v.step]![0]!.data!.main!.flat()[0]?.json ?? {}) as Json,
      })),
      source: o.row,
    };
  });

  const names = { step: (id: string) => map.steps.find((s) => s.id === id)?.name ?? id, promise };
  const top = found.losses[0]!;
  const change = top.culprit?.changes[0];
  const since = Object.fromEntries(
    ENDS.map((end) => [end, unchangedSince(versions, targets[end]!)]),
  );
  const examples = provenExamples(week, promise, found.judgements, since);
  const proof = ENDS.map((end) => prove(map, targets[end]!, end, examples[end]));
  const recipes = new Map(proof.map((p) => [p.end, p]));

  return {
    seed,
    trouble: week.answer.trouble,
    shop: week.shop,
    from: week.from,
    now,
    steps,
    records,
    promise,
    promiseWords: sentence(promise),
    evidence: draft.evidence,
    loss: {
      step: top.step!,
      records: top.records,
      headline: headline(top, names),
      because: because(top.causes[0]!, names),
      mend: mend(top.causes[0]!, names),
      inCommon: top.shared[0] ? inCommon(top.shared[0], names) : null,
      change: change
        ? {
            words: change.words,
            before: change.before ?? '',
            after: change.after ?? '',
            gap: gapWords(top.culprit!.gapMs),
          }
        : null,
      raw: top,
      clash: clashOf(top, map, names.step(top.step!)),
    },
    proof: proof.map(({ end, rebuilt, tried }) => ({ end, rebuilt, tried })),
    putBack: (id) => putBack(id, week, map, promise, targets, recipes, now, seed),
    recount: () => {
      const { counts } = follow({
        promise,
        now: now + 3_600_000,
        departures,
        arrivals: arrivals(),
        sights: ENDS.map((end) => ({ end, readThrough: now + 3_600_000 })),
      });
      return {
        landed: counts.landed + counts.late,
        missing: counts.missing,
        doubled: counts.doubled,
      };
    },
  };
}

function provenExamples(
  week: Week,
  promise: Promise_,
  judgements: readonly Judgement[],
  since: Readonly<Record<string, number>>,
): Record<End, Example[]> {
  const out: Record<End, Example[]> = { invoices: [], sheet: [], mail: [] };
  const rows = new Map(ENDS.flatMap((end) => week.ends[end].map((r) => [r.id, r.row] as const)));
  for (const j of judgements) {
    if (j.state !== 'landed') continue;
    const order = week.orders.find((o) => o.id === j.record)!;
    const at = (end: End): Json =>
      rows.get(j.legs[promise.to.findIndex((d) => d.end === end)]!.arrivals[0]!)!;
    for (const end of ENDS)
      if (order.at >= since[end]!)
        out[end].push({
          trigger: { body: order.row },
          answers: { 'Make invoice': at('invoices') },
          arrived: at(end),
        });
  }
  return out;
}

function* putBack(
  id: string,
  week: Week,
  map: FlowMap,
  promise: Promise_,
  targets: Readonly<Record<string, string>>,
  recipes: ReadonlyMap<string, { end: string; rebuilt: number; tried: number }>,
  now: number,
  seed: number,
): Generator<PutBackEvent> {
  const order = week.orders.find((o) => o.id === id)!;
  const print = demoPrinter(`show-${seed}`);
  const judgeNow = (): Judgement =>
    follow({
      promise,
      now,
      departures: [departure(order, promise, print)],
      arrivals: ENDS.flatMap((end) =>
        week.ends[end].map((r: Row) =>
          arrival(
            r,
            promise.to.find((d) => d.end === end)!,
            print,
          ),
        ),
      ),
      sights: ENDS.map((end) => ({ end, readThrough: now })),
    }).judgements[0]!;
  const plan = planReplay(judgeNow(), new Map(Object.entries(PROTECTIONS)), recipes);
  yield { kind: 'plan', record: id, plan };
  const answers: Record<string, Json> = {};
  const call = outside(week.ends, new Rng(seed + Number(id)));
  let clock = now;
  for (const step of orderOf(map, Object.values(targets))) {
    const end = Object.entries(targets).find(([, s]) => s === step)![0] as End;
    const todo = plan.steps.find((s) => s.end === end);
    if (todo?.do !== 'send') continue;
    const guard = PROTECTIONS[end]!;
    const field = promise.to.find((d) => d.end === end)!.identity!.to;
    const number = String((order.row as { number: string }).number);
    let send: Send = {
      id: `${id}-${end}`,
      record: id,
      end,
      by: todo.by,
      key: `${id}-${end}`,
      state: 'planned',
      attempts: 0,
    };
    let looked = false;
    for (let i = 0; i < 12; i += 1) {
      const act = nextAct(send, guard, clock, looked);
      if (act.act === 'done') break;
      if (act.act === 'wait') {
        clock = act.until;
      } else if (act.act === 'look' || act.act === 'confirm') {
        const row = week.ends.find(end, field, number);
        looked = true;
        if (act.act === 'look') yield { kind: 'looked', record: id, end, found: row !== undefined };
        send = hear(send, guard, { heard: row ? 'found' : 'not-found' }, clock);
        if (act.act === 'confirm' && row) yield { kind: 'confirmed', record: id, end };
      } else {
        const { body, params } = rebuild(map, step, { body: order.row }, answers);
        send = leaving(send, clock);
        yield { kind: 'sent', record: id, end, body };
        const reply = call({ step, app: '', body: bodyOf(params), at: clock, params });
        answers[step] = reply.body;
        clock += reply.ms ?? 100;
        send = hear(send, guard, { heard: 'accepted' }, clock);
      }
    }
  }
  if (judgeNow().legs.every((l) => l.arrivals.length === 1)) yield { kind: 'landed', record: id };
}

const bare = (field: string): string => field.split('.').pop()!;

/** Puts the cause into two short sides that can be drawn. */
function clashOf(loss: Loss, map: FlowMap, step: string): ShowLoss['clash'] {
  const cause = loss.causes[0]!;
  const rename = loss.shared.find((s) => s.kind === 'renamed');
  const value = loss.shared.find((s) => s.kind === 'value' && s.value !== undefined);
  const change = loss.culprit?.changes[0];
  const at = map.steps.find((s) => s.id === loss.step);
  if (cause.code === 'field-renamed' && rename) {
    return {
      wants: `“${step}” looks for`,
      want: bare(rename.field!),
      gets: 'These orders bring',
      got: bare(rename.now!),
    };
  }
  if (cause.code === 'error-in-success') {
    return {
      wants: `“${step}” asked for`,
      want: 'an invoice',
      gets: 'The answer was',
      got: cause.said ?? 'no',
    };
  }
  if (cause.code === 'empty-ends-flow') {
    return {
      wants: `“${step}” searched for`,
      want: value?.value ?? 'a match',
      gets: 'It found',
      got: 'nothing',
    };
  }
  if (change?.before && change.after) {
    return {
      wants: `“${step}” wants`,
      want: change.after,
      gets: 'These orders say',
      got: change.before,
    };
  }
  const ways = at?.kind === 'switch' ? at.outs.filter((o) => o !== 'error') : [];
  return {
    wants: `“${step}” knows`,
    want: ways.length > 0 ? ways.join(' and ') : 'something else',
    gets: 'These orders say',
    got: value?.value ?? 'something new',
  };
}
