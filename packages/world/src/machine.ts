import {
  Unreadable,
  evaluate,
  fill,
  parse,
  readN8n,
  rulesOf,
  show,
  type FlowMap,
  type Rule,
} from '@nonefell/flowmap';
import type { N8nExecution } from '@nonefell/connectors/n8n/run';
import { bodyOf } from '@nonefell/engine';

/**
 * A very small stand-in for an automation platform. It runs real n8n workflow
 * files, but only the handful of steps the invented world uses, and it writes
 * run logs in the same shape as n8n does. The tests against a real n8n are in
 * lab/. See docs/measurements.md.
 */

type Json = Record<string, unknown>;
interface Item {
  json: Json;
  pairedItem?: { item: number; input?: number };
}

export interface Reply {
  readonly body: Json;
  readonly status?: number;
  readonly ms?: number;
}

/** What the invented services outside do with a call. Returns null for "no answer". */
export type Outside = (call: {
  readonly step: string;
  readonly app: string;
  readonly body: Json;
  readonly at: number;
  readonly params: Json;
}) => Reply;

export interface RunResult {
  readonly execution: N8nExecution;
  readonly endedAt: number;
}

const ONE_SIDED: Record<string, (v: unknown) => boolean> = {
  exists: (v) => v !== undefined && v !== null,
  notExists: (v) => v === undefined || v === null,
  empty: (v) => show(v) === '',
  notEmpty: (v) => show(v) !== '',
  true: (v) => v === true,
  false: (v) => v === false,
};

function holds(rule: Rule, value: (e: string) => unknown): boolean {
  const left = value(rule.left);
  const single = ONE_SIDED[rule.op];
  if (single) return single(left);
  const right = value(rule.right);
  switch (rule.op) {
    case 'equals':
      return show(left) === show(right);
    case 'notEquals':
      return show(left) !== show(right);
    case 'contains':
      return show(left).includes(show(right));
    case 'gt':
      return Number(left) > Number(right);
    case 'lt':
      return Number(left) < Number(right);
    default:
      return false;
  }
}

export function runFlow(
  workflow: Json,
  input: readonly Json[],
  at: number,
  id: string,
  outside: Outside,
  map: FlowMap = readN8n(workflow),
): RunResult {
  type RunData = NonNullable<
    NonNullable<NonNullable<N8nExecution['data']>['resultData']>['runData']
  >;
  const runData: RunData = {};
  const start = map.steps.find((s) => s.kind === 'trigger')!;
  let clock = at;
  let index = 0;
  const failure = { error: undefined } as {
    error: { message: string; node: { name: string } } | undefined;
  };
  const record = (
    step: string,
    ms: number,
    outs: Item[][],
    source: { previousNode: string; previousNodeOutput: number; previousNodeRun: number } | null,
    failed?: string,
  ): void => {
    (runData[step] ??= []).push({
      startTime: clock,
      executionTime: ms,
      executionIndex: index++,
      executionStatus: failed ? 'error' : 'success',
      source: source ? [source] : [],
      ...(failed ? { error: { message: failed } } : {}),
      data: { main: outs as never },
    });
    clock += ms;
  };
  // The item each step had for one record, so that expressions can look back.
  type Carried = Item & { past: ReadonlyMap<string, Json> };
  const queue: {
    step: string;
    items: Carried[];
    from: { previousNode: string; previousNodeOutput: number; previousNodeRun: number };
  }[] = [];
  const pass = (step: string, outs: Carried[][]): void => {
    outs.forEach((items, out) => {
      if (items.length === 0) return;
      for (const l of map.links)
        if (l.from === step && l.out === out)
          queue.push({
            step: l.to,
            items,
            from: {
              previousNode: step,
              previousNodeOutput: out,
              previousNodeRun: runData[step]!.length - 1,
            },
          });
    });
  };
  const strip = (outs: Carried[][]): Item[][] =>
    outs.map((o) => o.map(({ past: _past, ...i }) => i));

  const first: Carried[] = input.map((json) => ({ json, past: new Map([[start.name, json]]) }));
  record(start.name, 1, strip([first]), null);
  pass(start.name, [first]);
  const broke = (): { message: string } | undefined => failure.error;
  let budget = 5_000;
  while (queue.length > 0 && !failure.error && budget-- > 0) {
    const { step: name, items, from } = queue.shift()!;
    const step = map.steps.find((s) => s.name === name)!;
    if (step.disabled) {
      const same = items.map((i, item) => ({ ...i, pairedItem: { item } }));
      record(name, 0, strip([same]), from);
      pass(name, [same]);
      continue;
    }
    const outs: Carried[][] = step.outs.map(() => []);
    let ms = 2;
    const give = (out: number, json: Json, item: number): void => {
      const past = new Map(items[item]!.past);
      past.set(name, json);
      outs[out]?.push({ json, pairedItem: { item }, past });
    };
    items.forEach((it, item) => {
      if (failure.error) return;
      const scope = { json: it.json, step: (n: string): unknown => it.past.get(n) };
      const value = (e: string): unknown =>
        e.startsWith('=')
          ? evaluate(parse(e.slice(1).replace(/^\s*\{\{|\}\}\s*$/g, '')), scope)
          : e;
      if (step.kind === 'filter') {
        const rules = rulesOf(step.params);
        const yes = rules.every((r) => holds(r, value));
        if (yes) give(0, it.json, item);
        else if (step.outs.length > 1) give(1, it.json, item);
        return;
      }
      if (step.kind === 'switch') {
        const values = (step.params['rules'] as { values?: Json[] } | undefined)?.values ?? [];
        const out = values.findIndex((v) => rulesOf(v).every((r) => holds(r, value)));
        if (out >= 0) give(out, it.json, item);
        else if (step.outs.includes('anything else')) give(values.length, it.json, item);
        return;
      }
      if (step.kind === 'shape') {
        const named = (
          (step.params['assignments'] as { assignments?: { name: string; value: string }[] })
            ?.assignments ?? []
        ).map((a) => [a.name, value(String(a.value))] as const);
        give(
          0,
          { ...(step.params['includeOtherFields'] ? it.json : {}), ...Object.fromEntries(named) },
          item,
        );
        return;
      }
      if (step.kind === 'limit') {
        if (item < Number(step.params['maxItems'] ?? 1)) give(0, it.json, item);
        return;
      }
      const params = fill(step.params, scope) as Json;
      const reply = outside({
        step: name,
        app: step.app,
        body: readable(params),
        at: clock + ms,
        params,
      });
      ms += reply.ms ?? 120;
      const code = reply.status ?? 200;
      if (code >= 400) {
        const message = String(reply.body['message'] ?? `Request failed with status code ${code}`);
        if (step.onError === 'hide') give(0, { error: message }, item);
        else if (step.onError === 'branch')
          give(step.outs.length - 1, { ...it.json, error: message }, item);
        else failure.error = { message, node: { name } };
        return;
      }
      const lists = reply.body['__items'];
      if (Array.isArray(lists)) lists.forEach((json) => give(0, json as Json, item));
      else give(0, reply.body, item);
    });
    record(name, ms, strip(outs), from, broke()?.message);
    if (!broke()) pass(name, outs);
  }
  const error = failure.error as { message: string; node: { name: string } } | undefined;
  return {
    endedAt: clock,
    execution: {
      id,
      status: error ? 'error' : 'success',
      finished: !error,
      mode: 'webhook',
      startedAt: new Date(at).toISOString(),
      stoppedAt: new Date(clock).toISOString(),
      workflowData: workflow,
      ...(workflow['versionId'] ? { workflowVersionId: String(workflow['versionId']) } : {}),
      data: {
        resultData: {
          runData,
          lastNodeExecuted: Object.keys(runData).at(-1)!,
          ...(error ? { error } : {}),
        },
      },
    },
  };
}

/** A call without a body, such as a lookup, sends nothing. */
function readable(params: Json): Json {
  try {
    return bodyOf(params);
  } catch (error) {
    if (error instanceof Unreadable) return {};
    throw error;
  }
}
