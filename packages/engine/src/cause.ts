import type { Change, FlowMap, Graph, Step } from '@nonefell/flowmap';
import {
  diff,
  fieldsUsed,
  graphOf,
  plainName,
  rulesOf,
  rulesWords,
  texts,
  upstream,
} from '@nonefell/flowmap';
import type {
  Arrival,
  Departure,
  FieldChange,
  Judgement,
  Leg,
  LegState,
  Promise_,
  RunTrace,
} from './types.ts';
import { isBlank } from './cells.ts';
import { contrast, likeness, whoseValue, type Shared } from './contrast.ts';
import { fisher } from './stats.ts';
import {
  firstSeenWith,
  lastSeenWith,
  RunIndex,
  stopOf,
  trailOf,
  type Stop,
  type Trail,
} from './trace.ts';

export type CauseCode =
  | 'filter-stops-them'
  | 'field-renamed'
  | 'error-in-success'
  | 'empty-ends-flow'
  | 'one-stops-all'
  | 'trigger-silent'
  | 'asleep'
  | 'login-expired'
  | 'wrong-field'
  | 'empty-body'
  | 'typed-expression'
  | 'fields-wiped'
  | 'hidden-error'
  | 'accepted-not-delivered'
  | 'ran-twice'
  | 'made-twice'
  | 'half-made'
  | 'reader-sees-less'
  | 'first-page-only'
  | 'cut-off'
  | 'merge-drops'
  | 'code-drops'
  | 'taken-for-repeat'
  | 'step-failed'
  | 'slow'
  | 'removed-later'
  | 'brought-later'
  | 'mixed-up'
  | 'changed-there'
  | 'lost-zeros'
  | 'rounded'
  | 'cut-short'
  | 'reader-skips'
  | 'unknown';

export type Certainty = 'sure' | 'likely' | 'possible';

export interface Cause {
  readonly code: CauseCode;
  readonly certainty: Certainty;
  readonly step?: string;
  /** The field at the heart of it, and what it is called now. */
  readonly field?: string;
  readonly now?: string;
  /** What the other side said, scrubbed. */
  readonly said?: string;
  readonly evidence: readonly string[];
}

export interface VersionedMap {
  readonly id: string;
  readonly at: number;
  readonly map: FlowMap;
}

export interface Culprit {
  readonly version: string;
  readonly at: number;
  /** From the change to the first loss. */
  readonly gapMs: number;
  readonly changes: readonly Change[];
}

export interface Loss {
  readonly id: string;
  readonly state: LegState;
  readonly ends: readonly string[];
  readonly records: readonly string[];
  readonly step?: string;
  readonly firstAt: number;
  readonly lastAt: number;
  readonly causes: readonly Cause[];
  readonly shared: readonly Shared[];
  readonly culprit?: Culprit;
}

export interface CauseInput {
  readonly promise: Promise_;
  readonly judgements: readonly Judgement[];
  readonly departures: readonly Departure[];
  readonly arrivals: readonly Arrival[];
  readonly traces: readonly RunTrace[];
  readonly map?: FlowMap;
  readonly versions?: readonly VersionedMap[];
  /** Which step writes to which destination. */
  readonly targets?: Readonly<Record<string, string>>;
  readonly keyFields?: ReadonlySet<string>;
}

const BAD: ReadonlySet<LegState> = new Set(['missing', 'late', 'doubled', 'changed']);
const LOGIN =
  /unauthori[sz]ed|forbidden|expired|invalid.{0,12}(?:token|key|credential|grant)|token.{0,20}(?:invalid|revoked|expired)|not logged in|please (?:log|sign) in|sign-in page|\b40[13]\b|authenticat|permission denied/i;

interface Case {
  readonly d: Departure;
  readonly leg: Leg;
  readonly trail: Trail;
  readonly stop: Stop;
}

/** Groups what went wrong by where and how, and names the cause of each group. */
export function explain(input: CauseInput): Loss[] {
  const byId = new Map(input.departures.map((d) => [d.id, d]));
  const index = new RunIndex(input.traces, input.keyFields);
  const traces = new Map(input.traces.map((t) => [t.id, t]));
  const graph = input.map ? graphOf(input.map) : undefined;
  const groups = new Map<string, Case[]>();
  for (const j of input.judgements) {
    const d = byId.get(j.record);
    if (!d) continue;
    for (const leg of j.legs) {
      if (!BAD.has(leg.state)) continue;
      const entries = index.find(d);
      const trail = trailOf(entries, d.key);
      const stop: Stop = graph
        ? stopOf(
            trail,
            trail.run ? traces.get(trail.run) : undefined,
            input.targets?.[leg.end],
            graph,
          )
        : { how: 'no-detail' };
      const where = 'step' in stop ? stop.step : '';
      const side = stop.how === 'stopped' ? (stop.out ?? '') : '';
      const target =
        leg.state === 'late' ||
        (leg.state === 'missing' && stop.how !== 'passed' && stop.how !== 'no-detail')
          ? ''
          : leg.end;
      const id = [leg.state === 'late' ? 'late' : leg.state, stop.how, where, side, target].join(
        '|',
      );
      const list = groups.get(id);
      if (list) list.push({ d, leg, trail, stop });
      else groups.set(id, [{ d, leg, trail, stop }]);
    }
  }
  const landed = input.judgements
    .filter((j) => j.state === 'landed' || j.state === 'on-way')
    .map((j) => byId.get(j.record)!)
    .filter(Boolean);
  return [...groups]
    .map(([id, cases]) => explainGroup(id, cases, landed, input, graph, index))
    .sort((a, b) => b.records.length - a.records.length || a.firstAt - b.firstAt);
}

function explainGroup(
  id: string,
  cases: readonly Case[],
  landed: readonly Departure[],
  input: CauseInput,
  graph: Graph | undefined,
  index: RunIndex,
): Loss {
  const lost = [...new Map(cases.map((c) => [c.d.id, c.d])).values()].sort((a, b) => a.at - b.at);
  const first = cases[0]!;
  const step = 'step' in first.stop ? first.stop.step : undefined;
  const shared = contrast(lost, landed);
  const firstAt = lost[0]!.at;
  const lastAt = lost.at(-1)!.at;
  const culprit = findCulprit(input, lost, landed, step, graph);
  const causes = rank(name(cases, lost, landed, shared, input, graph, index, culprit));
  return {
    id,
    state: first.leg.state,
    ends: [...new Set(cases.map((c) => c.leg.end))],
    records: lost.map((d) => d.id),
    ...((causes[0]?.step ?? step) ? { step: causes[0]?.step ?? step! } : {}),
    firstAt,
    lastAt,
    causes,
    shared: shared.slice(0, 6),
    ...(culprit ? { culprit } : {}),
  };
}

function rank(causes: readonly Cause[]): Cause[] {
  const order = { sure: 0, likely: 1, possible: 2 };
  const seen = new Set<string>();
  const out = [...causes]
    .sort((a, b) => order[a.certainty] - order[b.certainty])
    .filter((c) => !seen.has(`${c.code}|${c.step}`) && seen.add(`${c.code}|${c.step}`));
  return out.length > 0
    ? out.slice(0, 4)
    : [{ code: 'unknown', certainty: 'possible', evidence: [] }];
}

function name(
  cases: readonly Case[],
  lost: readonly Departure[],
  landed: readonly Departure[],
  shared: readonly Shared[],
  input: CauseInput,
  graph: Graph | undefined,
  index: RunIndex,
  culprit: Culprit | undefined,
): Cause[] {
  const { stop, leg } = cases[0]!;
  const n = lost.length;
  const all = (words: string): string => `${n} of ${n} ${words}`;
  if (leg.state === 'doubled') return doubled(cases);
  if (leg.state === 'changed') return changed(cases, shared, input);
  if (leg.why?.startsWith('It arrived, and was removed')) {
    return [
      { code: 'removed-later', certainty: 'sure', evidence: ['The row was there and is gone now'] },
    ];
  }
  if (leg.state === 'late' && leg.arrivals.length > 0)
    return cases[0]!.stop.how === 'stopped' ? [broughtLater(cases[0]!)] : [slowest(cases)];
  if (leg.arrivals.length > 0 && leg.expected > 1) {
    const inner =
      stop.how === 'passed' || stop.how === 'no-detail' || stop.how === 'no-run'
        ? []
        : fromStop(stop, lost, shared, graph, culprit, all);
    return [
      ...inner.filter((c) => c.certainty === 'sure'),
      {
        code: 'half-made',
        certainty: 'likely',
        ...('step' in stop ? { step: stop.step } : {}),
        evidence: [leg.why ?? 'Only part of it arrived'],
      },
    ];
  }
  if (stop.how === 'no-run') return noRun(lost, landed, shared, input, graph, index);
  if (stop.how === 'no-detail') return blind(shared, graph, culprit);
  return fromStop(stop, lost, shared, graph, culprit, all);
}

function fromStop(
  stop: Exclude<Stop, { how: 'no-run' | 'no-detail' }>,
  lost: readonly Departure[],
  shared: readonly Shared[],
  graph: Graph | undefined,
  culprit: Culprit | undefined,
  all: (w: string) => string,
): Cause[] {
  const step = graph?.step.get(stop.step);
  const base = { step: stop.step };
  switch (stop.how) {
    case 'failed':
    case 'refused':
    case 'hidden': {
      if (LOGIN.test(stop.text))
        return [
          {
            ...base,
            code: 'login-expired',
            certainty: 'sure',
            said: stop.text,
            evidence: [all('got the same answer from this step')],
          },
        ];
      const code =
        stop.how === 'failed'
          ? 'step-failed'
          : stop.how === 'refused'
            ? 'error-in-success'
            : 'hidden-error';
      const cause: Cause = {
        ...base,
        code,
        certainty: 'sure',
        said: stop.text,
        evidence: [
          stop.how === 'refused'
            ? 'The call succeeded and the answer said no'
            : stop.how === 'hidden'
              ? 'The step failed and the flow was told to carry on'
              : 'The step failed',
        ],
      };
      return [cause, ...renamed(step, shared, 'possible')];
    }
    case 'not-reached':
      return [
        {
          ...base,
          code: 'one-stops-all',
          certainty: 'sure',
          ...(stop.text ? { said: stop.text } : {}),
          evidence: ['An earlier record in the same run failed here, and the run ended'],
        },
      ];
    case 'passed':
      return passed(stop.step, lost, shared, culprit);
    case 'stopped':
      return stopped(stop, step, shared, culprit, all);
  }
}

function stopped(
  stop: Extract<Stop, { how: 'stopped' }>,
  step: Step | undefined,
  shared: readonly Shared[],
  culprit: Culprit | undefined,
  all: (w: string) => string,
): Cause[] {
  const base = {
    step: stop.step,
    evidence: [all('went in here and none came out on the way on')],
  };
  if (step?.onlyFirst)
    return [
      {
        ...base,
        code: 'cut-off',
        certainty: 'sure',
        evidence: [
          'It is set to run once, so it handles the first record and leaves out the others',
        ],
      },
    ];
  switch (step?.kind) {
    case 'filter':
    case 'switch': {
      const fromRename = renamed(step, shared, 'sure');
      const words = rulesWords(rulesOf(step.params));
      const changedHere = culprit?.changes.some((c) => c.step === step.id);
      const cause: Cause = {
        ...base,
        code: 'filter-stops-them',
        certainty: 'sure',
        evidence: [
          ...base.evidence,
          ...(words ? [`It lets a record through only when ${words}`] : []),
          ...(changedHere ? ['This condition was changed shortly before'] : []),
        ],
      };
      return fromRename.length > 0 ? [...fromRename, { ...cause, certainty: 'likely' }] : [cause];
    }
    case 'loop':
      return [{ ...base, code: 'one-stops-all', certainty: 'likely' }];
    case 'read':
    case 'call':
      return [
        {
          ...base,
          code: 'empty-ends-flow',
          certainty: 'sure',
          evidence: ['The lookup found nothing, so nothing was passed on'],
        },
        ...renamed(step, shared, 'possible'),
      ];
    case 'limit':
      return [{ ...base, code: 'cut-off', certainty: 'sure' }];
    case 'merge':
      return [{ ...base, code: 'merge-drops', certainty: 'sure' }];
    case 'dedupe':
      return [{ ...base, code: 'taken-for-repeat', certainty: 'sure' }];
    case 'code':
      return [
        ...renamed(step, shared, 'likely'),
        { ...base, code: 'code-drops', certainty: 'sure' },
      ];
    default:
      return stop.out === undefined
        ? [
            {
              ...base,
              code: 'empty-ends-flow',
              certainty: 'likely',
              evidence: ['The step passed nothing on'],
            },
          ]
        : [{ ...base, code: 'unknown', certainty: 'possible' }];
  }
}

/** The field this step reads was called something else for the lost ones. */
function renamed(step: Step | undefined, shared: readonly Shared[], certainty: Certainty): Cause[] {
  const reads = step
    ? [
        ...rulesOf(step.params).map((r) => plainName(r.left)),
        ...texts(step.params)
          .flatMap(({ text }) => fieldsUsed(text))
          .map((u) => u.field),
      ]
    : [];
  return shared
    .filter((s) => s.kind === 'renamed')
    .map((s) => {
      const read = reads.some((r) => tail(r) === tail(s.field!));
      return {
        code: 'field-renamed' as const,
        certainty: read ? certainty : ('possible' as const),
        ...(step ? { step: step.id } : {}),
        field: s.field!,
        now: s.now!,
        evidence: [
          `${s.lost} of ${s.lostOf} have “${tail(s.now!)}” where the others have “${tail(s.field!)}”`,
        ],
      };
    })
    .filter((c) => c.certainty !== 'possible' || step === undefined);
}
const tail = (name: string): string => name.split('.').pop()!;

function passed(
  step: string,
  lost: readonly Departure[],
  shared: readonly Shared[],
  culprit: Culprit | undefined,
): Cause[] {
  const touched = culprit?.changes.find((c) => c.step === step && /address|send|“/.test(c.words));
  return [
    ...renamed(undefined, shared, 'possible'),
    {
      step,
      code: 'accepted-not-delivered',
      certainty: touched ? 'likely' : lost.length > 1 ? 'likely' : 'possible',
      evidence: [
        'This step reported success, and nothing arrived',
        ...(touched ? [touched.words] : []),
      ],
    },
  ];
}

function doubled(cases: readonly Case[]): Cause[] {
  const twice = cases.filter((c) => c.trail.runs > 1).length;
  const inside = cases.filter((c) => c.stop.how === 'passed' && c.stop.times > 1);
  const step = cases[0]!.stop.how === 'passed' ? { step: cases[0]!.stop.step } : {};
  const out: Cause[] = [];
  if (twice > cases.length / 2)
    out.push({
      code: 'ran-twice',
      certainty: 'sure',
      ...step,
      evidence: [`${twice} of ${cases.length} were handled by two runs`],
    });
  if (inside.length > cases.length / 2)
    out.push({
      code: 'made-twice',
      certainty: 'sure',
      ...step,
      evidence: ['One run did this step twice for the same record'],
    });
  if (out.length === 0)
    out.push({
      code: 'made-twice',
      certainty: 'possible',
      ...step,
      evidence: ['One run, and more than one result. A retry after a lost answer does this'],
    });
  return out;
}

/** The kinds of damage in a group, most frequent first. */
function tally(cases: readonly Case[]): { change: FieldChange; of: Case[] }[] {
  const kinds = new Map<string, { change: FieldChange; of: Case[] }>();
  for (const c of cases) {
    for (const change of c.leg.changes ?? []) {
      const id = `${change.from}>${change.to}|${change.how}`;
      const known = kinds.get(id);
      if (known) known.of.push(c);
      else kinds.set(id, { change, of: [c] });
    }
  }
  return [...kinds.values()].sort((a, b) => b.of.length - a.of.length);
}

function ownersOf(departures: readonly Departure[], field: string): Set<string> {
  return new Set(departures.flatMap((d) => (isBlank(d.cells[field]) ? [] : [d.cells[field]!.p])));
}

function changed(cases: readonly Case[], shared: readonly Shared[], input: CauseInput): Cause[] {
  const out: Cause[] = [];
  const arrivals = new Map(input.arrivals.map((a) => [a.id, a]));
  const { leg, d } = cases[0]!;
  const target = input.targets?.[leg.end];
  const base = target ? { step: target } : {};
  const destination = input.promise.to.find((t) => t.end === leg.end);
  const row = arrivals.get(leg.arrivals[0] ?? '');
  const watched = new Set([
    ...(destination?.same ?? []).map((p) => p.to),
    ...(destination?.filled ?? []),
  ]);
  const blank = row ? [...watched].filter((f) => isBlank(row.cells[f])).length : 0;
  if (watched.size >= 2 && blank === watched.size)
    out.push({
      ...base,
      code: 'empty-body',
      certainty: 'sure',
      evidence: ['Something arrived with every field empty'],
    });
  for (const { change: c, of } of tally(cases)) {
    const one = of[0]!;
    const cells = arrivals.get(one.leg.arrivals[0] ?? '')?.cells;
    const count = `${of.length} of ${cases.length}`;
    const common = of.length >= cases.length * 0.5;
    const say = (
      code: CauseCode,
      certainty: Certainty,
      evidence: string,
      more: Partial<Cause> = {},
    ): void => {
      out.push({
        ...base,
        code,
        certainty: common ? certainty : 'possible',
        field: c.to,
        evidence: [evidence],
        ...more,
      });
    };
    switch (c.how) {
      case 'literal':
        say('typed-expression', 'sure', `“${c.to}” holds the expression itself`);
        break;
      case 'zeros':
        say(
          'lost-zeros',
          'sure',
          `In ${count}, “${c.to}” is the same number without the zeros in front`,
        );
        break;
      case 'rounded':
        say('rounded', 'sure', `In ${count}, “${c.to}” is “${c.from}” without its decimals`);
        break;
      case 'shorter':
        say('cut-short', 'likely', `In ${count}, “${c.to}” arrived shorter than “${c.from}” was`);
        break;
      case 'different': {
        const right = of.filter((x) => {
          const cell = arrivals.get(x.leg.arrivals[0] ?? '')?.cells[c.to];
          return cell && whoseValue(x.d.cells, cell.p, c.from);
        }).length;
        const print = cells?.[c.to]?.p ?? '';
        const other = whoseValue(one.d.cells, print, c.from);
        if (other && right > of.length * 0.6) {
          say('wrong-field', 'sure', `In ${count}, “${c.to}” holds the value of “${other}”`, {
            now: other,
          });
          break;
        }
        const owners = ownersOf(input.departures, c.from);
        const strangers = of.filter((x) => {
          const cell = arrivals.get(x.leg.arrivals[0] ?? '')?.cells[c.to];
          return cell && owners.has(cell.p);
        });
        if (strangers.length > of.length * 0.6) {
          const where = firstSeenWith(one.trail, print);
          say(
            'mixed-up',
            'sure',
            `In ${strangers.length} of ${cases.length}, “${c.to}” belongs to another ${input.promise.noun.one}`,
            where ? { step: where } : {},
          );
          break;
        }
        // The flow still carried the right value into its last step.
        const kept =
          target !== undefined && lastSeenWith(one.trail, one.d.cells[c.from]!.p).lost === null;
        if (kept)
          say(
            'changed-there',
            'possible',
            `“${c.from}” was right until this step, and the other side holds something else`,
          );
        else say('wrong-field', 'possible', `“${c.to}” holds something else than “${c.from}”`);
        break;
      }
      case 'emptied':
      case 'junk': {
        const seen = lastSeenWith(one.trail, one.d.cells[c.from]!.p);
        if (seen.lost)
          say(
            'fields-wiped',
            'sure',
            `“${c.from}” was still there before this step and gone after it`,
            { step: seen.lost, field: c.from },
          );
        else
          say(
            'fields-wiped',
            'possible',
            `“${c.from}” was filled in at the start and empty at the end`,
            { field: c.from },
          );
      }
    }
  }
  if ((leg.emptyFields ?? []).length > 0) {
    const names = leg.emptyFields!;
    const rename = shared
      .filter((s) => s.kind === 'renamed')
      .sort(
        (a, b) =>
          Math.max(...names.map((f) => likeness(f, b.field!))) -
          Math.max(...names.map((f) => likeness(f, a.field!))),
      )[0];
    if (rename)
      out.push({
        ...base,
        code: 'field-renamed',
        certainty: 'sure',
        field: rename.field!,
        now: rename.now!,
        evidence: [
          `${rename.lost} of ${rename.lostOf} have “${tail(rename.now!)}” where the others have “${tail(rename.field!)}”`,
        ],
      });
    else {
      const pair = destination?.same.find((p) => p.to === names[0]);
      const atStart = pair && !isBlank(d.cells[pair.from]);
      if (!atStart)
        out.push({
          ...base,
          code: 'field-renamed',
          certainty: 'possible',
          field: names[0]!,
          evidence: [`“${names[0]}” arrived empty`],
        });
    }
  }
  const order: CauseCode[] = ['empty-body', 'typed-expression'];
  return out.sort(
    (a, b) => (order.indexOf(b.code) > -1 ? 1 : 0) - (order.indexOf(a.code) > -1 ? 1 : 0),
  );
}

/** The run ended without making it, and it is there. So it came another way. */
function broughtLater(c: Case): Cause {
  return {
    code: 'brought-later',
    certainty: 'likely',
    ...('step' in c.stop ? { step: c.stop.step } : {}),
    evidence: ['The run ended before it made them'],
  };
}

function slowest(cases: readonly Case[]): Cause {
  const longest = cases[0]!.trail.visits.reduce<{ step: string; ms: number } | null>(
    (m, v) => (!m || v.ms > m.ms ? v : m),
    null,
  );
  const started = cases[0]!.trail.visits[0]?.at;
  const wait = started === undefined ? 0 : started - cases[0]!.d.at;
  if (longest && longest.ms > Math.max(wait, 30_000))
    return {
      code: 'slow',
      certainty: 'likely',
      step: longest.step,
      evidence: ['This step took the most time'],
    };
  return {
    code: 'slow',
    certainty: wait > 60_000 ? 'likely' : 'possible',
    evidence: wait > 60_000 ? ['The run itself started late'] : [],
  };
}

/** No run ever saw them. Either the flow didn't start, or it never read them. */
function noRun(
  lost: readonly Departure[],
  landed: readonly Departure[],
  shared: readonly Shared[],
  input: CauseInput,
  graph: Graph | undefined,
  index: RunIndex,
): Cause[] {
  const start = graph?.starts[0]?.id;
  const base = start ? { step: start } : {};
  const runs = index.traces;
  if (runs.length === 0)
    return [
      {
        ...base,
        code: 'trigger-silent',
        certainty: 'possible',
        evidence: ['No runs were found for that time'],
      },
    ];
  const first = lost[0]!.at;
  const last = lost.at(-1)!.at;
  const slack = input.promise.withinMs;

  const reader = readerStep(graph);
  const reads = reader
    ? runs.flatMap((t) =>
        t.steps
          .filter((s) => s.step === reader.id)
          .map((s) => ({
            at: s.at,
            n: s.outs[0]?.length ?? 0,
            text:
              s.outs[0]?.find((i) => i.refusal)?.refusal ??
              (s.status === 'error' ? s.error : undefined),
          })),
      )
    : [];
  if (reader && reads.length > 0) {
    const during = reads.filter((r) => r.at >= first);
    const before = reads.filter((r) => r.at < first && r.n > 0);
    const spoke = during.find((r) => r.text && LOGIN.test(r.text));
    if (spoke)
      return [
        {
          step: reader.id,
          code: 'login-expired',
          certainty: 'sure',
          said: spoke.text!,
          evidence: ['The step that reads the records was turned away'],
        },
      ];
    const full = during.filter((r) => r.n > 0).map((r) => r.n);
    const most = Math.max(0, ...full);
    const often = full.filter((n) => n === most).length;
    const declared = pageSize(reader);
    const round = most >= 5 && most % 5 === 0;
    if (most > 1 && (most === declared || (round && often >= 2 && often >= full.length * 0.5))) {
      return [
        {
          step: reader.id,
          code: 'first-page-only',
          certainty: most === declared || often > 2 ? 'sure' : 'likely',
          evidence: [
            `It read exactly ${most} records ${often === 1 ? 'once' : `${often} times`} and stopped there`,
          ],
        },
      ];
    }
    const typical = median(before.map((r) => r.n));
    const nowTypical = median(during.map((r) => r.n));
    if (before.length >= 3 && typical >= 3 && during.length > 0 && nowTypical < typical * 0.6) {
      const evidence = [
        `It used to read about ${typical} records at a time and now reads ${nowTypical}`,
      ];
      return [
        {
          step: reader.id,
          code: 'reader-sees-less',
          certainty: nowTypical > 0 ? 'likely' : 'possible',
          evidence,
        },
        ...(nowTypical === 0
          ? [
              {
                step: reader.id,
                code: 'login-expired' as const,
                certainty: 'possible' as const,
                evidence,
              },
            ]
          : []),
      ];
    }
  }

  const between = landed.filter((d) => d.at > first && d.at < last).length;
  const inside = runs.filter(
    (r) => r.startedAt >= first && r.startedAt <= last + slack && !lost.some((d) => d.id === r.id),
  ).length;
  const later = runs.filter((r) => r.startedAt > last + slack).length;
  const quiet = between <= lost.length * 0.1;
  if (quiet && later === 0 && inside <= lost.length * 0.1) {
    return [
      {
        ...base,
        code: 'trigger-silent',
        certainty: lost.length >= 2 ? 'sure' : 'likely',
        evidence: [
          `${lost.length === 1 ? 'It' : `All ${lost.length}`} came in after the last run, and the flow never started again`,
        ],
      },
      {
        ...base,
        code: 'asleep',
        certainty: 'possible',
        evidence: ['The machine may still be off'],
      },
    ];
  }
  if (quiet && later > 0) {
    return [
      {
        ...base,
        code: 'asleep',
        certainty: 'sure',
        evidence: ['Nothing ran in that period, and it worked before and after'],
      },
    ];
  }
  // The flow was reading, and gave out others from the same time.
  if (reader && between > 0 && reads.some((r) => r.at >= first && r.n > 0)) {
    return [
      {
        step: reader.id,
        code: 'reader-skips',
        certainty: 'likely',
        evidence: [
          `It returned ${between} others from the same period and never these. Its position, its filter or its order moves past them`,
        ],
      },
    ];
  }
  const trait = shared.find(
    (s) => s.kind === 'value' || s.kind === 'has-field' || s.kind === 'renamed',
  );
  if (trait)
    return [
      {
        ...base,
        code: 'trigger-silent',
        certainty: 'likely',
        evidence: ['Other records did start the flow in the same period, and these never did'],
      },
    ];
  return [
    {
      ...base,
      code: 'unknown',
      certainty: 'possible',
      evidence: ['No run ever saw these records'],
    },
  ];
}

function readerStep(graph: Graph | undefined): Step | undefined {
  return graph?.map.steps.find(
    (s) =>
      (s.kind === 'read' || s.kind === 'call') &&
      !s.disabled &&
      upstream(graph, s.id).every((u) => ['trigger', 'shape', 'pass', 'code'].includes(u.kind)) &&
      /schedule|manual|cron|interval/i.test(graph.starts[0]?.type ?? ''),
  );
}

/** The page size a step asks for, in its settings or in its address. */
function pageSize(step: Step): number | undefined {
  const own = Number(step.params['limit'] ?? NaN);
  if (own > 0) return own;
  const asked =
    /[?&"](?:limit|per_page|page_size|pageSize|maxResults|first)"?[=:,]\W*(?:"value":")?(\d+)/.exec(
      JSON.stringify(step.params),
    );
  return asked ? Number(asked[1]) : undefined;
}

function median(list: readonly number[]): number {
  const s = [...list].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]!;
}

/** Without run details, only what the records share and what was changed can speak. */
function blind(
  shared: readonly Shared[],
  graph: Graph | undefined,
  culprit: Culprit | undefined,
): Cause[] {
  const out: Cause[] = [];
  for (const s of shared.filter((x) => x.kind === 'renamed')) {
    const gate = graph?.map.steps.find(
      (x) =>
        ['filter', 'switch', 'code'].includes(x.kind) &&
        texts(x.params).some(({ text }) =>
          fieldsUsed(text).some((u) => tail(u.field) === tail(s.field!)),
        ),
    );
    out.push({
      code: 'field-renamed',
      certainty: 'likely',
      ...(gate ? { step: gate.id } : {}),
      field: s.field!,
      now: s.now!,
      evidence: [
        `${s.lost} of ${s.lostOf} have “${tail(s.now!)}” where the others have “${tail(s.field!)}”`,
      ],
    });
  }
  const change = culprit?.changes[0];
  if (change) {
    const kind = graph?.step.get(change.step)?.kind;
    out.push({
      code: kind === 'filter' || kind === 'switch' ? 'filter-stops-them' : 'unknown',
      certainty: 'possible',
      step: change.step,
      evidence: [change.words],
    });
  }
  return out;
}

/** The change that came just before the first loss, if it plausibly explains it. */
function findCulprit(
  input: CauseInput,
  lost: readonly Departure[],
  landed: readonly Departure[],
  step: string | undefined,
  graph: Graph | undefined,
): Culprit | undefined {
  const versions = [...(input.versions ?? [])].sort((a, b) => a.at - b.at);
  if (versions.length < 2) return undefined;
  const first = lost[0]!.at;
  const slack = input.promise.withinMs;
  const i = versions.findLastIndex((v) => v.at <= first + slack);
  if (i < 1) return undefined;
  const now = versions[i]!;
  const next = versions[i + 1]?.at ?? Infinity;
  const lostAfter = lost.filter((d) => d.at + slack >= now.at && d.at < next).length;
  const landedAfter = landed.filter((d) => d.at >= now.at && d.at < next).length;
  if (fisher(lostAfter, lost.length, landedAfter, landed.length) > 0.05) return undefined;
  const changes = diff(versions[i - 1]!.map, now.map);
  const near = new Set(step && graph ? [step, ...upstream(graph, step).map((s) => s.id)] : []);
  const relevant = near.size > 0 ? changes.filter((c) => near.has(c.step)) : changes;
  if (relevant.length === 0) return undefined;
  const sorted = [...relevant].sort((a, b) => Number(b.step === step) - Number(a.step === step));
  return { version: now.id, at: now.at, gapMs: Math.max(0, first - now.at), changes: sorted };
}
