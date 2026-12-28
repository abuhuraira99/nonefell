import { readN8n, type FlowMap } from '@nonefell/flowmap';
import {
  refusalOf,
  scrub,
  toCells,
  type Printer,
  type RunTrace,
  type StepRun,
  type TraceItem,
} from '@nonefell/engine';

type Json = Record<string, unknown>;

interface PairedItem {
  item: number;
  input?: number;
}
interface NodeItem {
  json: Json;
  pairedItem?: PairedItem | PairedItem[] | number;
  error?: unknown;
}
interface NodeRun {
  startTime: number;
  executionTime?: number;
  executionStatus?: string;
  executionIndex?: number;
  source?: ({
    previousNode: string;
    previousNodeOutput?: number;
    previousNodeRun?: number;
  } | null)[];
  data?: { main?: (NodeItem[] | null)[] };
  error?: { message?: string; description?: string };
}

export interface N8nExecution {
  id: string | number;
  status?: string;
  finished?: boolean;
  mode?: string;
  startedAt: string;
  stoppedAt?: string | null;
  workflowId?: string;
  workflowVersionId?: string | null;
  workflowData?: Json;
  data?: {
    resultData?: {
      runData?: Record<string, NodeRun[]>;
      error?: { message?: string; description?: string; node?: { name?: string } };
      lastNodeExecuted?: string;
    };
  };
}

const STATUS: Record<string, RunTrace['status']> = {
  success: 'success',
  error: 'error',
  crashed: 'error',
  running: 'running',
  new: 'running',
  waiting: 'waiting',
  canceled: 'stopped',
};

/** Steps whose answers can say no. A record that carries its own "status: failed" is not a refusal. */
const ANSWERS = new Set(['call', 'write', 'send', 'read', 'subflow', 'code', 'model']);

export interface RunOptions {
  readonly print: Printer;
  readonly map?: FlowMap;
  readonly keep?: ReadonlySet<string>;
}

/** One n8n execution, turned into prints. The readable data goes no further than this function. */
export function readRun(e: N8nExecution, options: RunOptions): RunTrace {
  const result = e.data?.resultData;
  const runs = result?.runData;
  const map = options.map ?? (e.workflowData?.['nodes'] ? readN8n(e.workflowData) : undefined);
  const kinds = new Map(map?.steps.map((s) => [s.name, s]));
  const steps: (StepRun & { order: number })[] = [];
  for (const [name, list] of Object.entries(runs ?? {})) {
    list.forEach((run, turn) => {
      const step = kinds.get(name);
      const asks = !step || ANSWERS.has(step.kind) || step.onError === 'hide';
      steps.push({
        step: name,
        turn,
        at: Number(run.startTime),
        ms: Number(run.executionTime ?? 0),
        order: run.executionIndex ?? Number(run.startTime),
        status: run.executionStatus === 'error' || run.error ? 'error' : 'ok',
        ...(run.error ? { error: scrub(say(run.error)) } : {}),
        from: (run.source ?? []).flatMap((s) =>
          s
            ? [
                {
                  step: s.previousNode,
                  out: s.previousNodeOutput ?? 0,
                  turn: s.previousNodeRun ?? 0,
                },
              ]
            : [],
        ),
        outs: (run.data?.main ?? []).map((items) =>
          (items ?? []).map((item) => toItem(item, asks, options)),
        ),
      });
    });
  }
  steps.sort((a, b) => a.order - b.order);
  const failedAt =
    result?.error?.node?.name ?? (result?.error ? result.lastNodeExecuted : undefined);
  const status = STATUS[e.status ?? ''] ?? (e.finished ? 'success' : 'error');
  const version = e.workflowVersionId ?? (e.workflowData?.['versionId'] as string | undefined);
  return {
    id: String(e.id),
    ...(version ? { version } : {}),
    startedAt: Date.parse(e.startedAt),
    ...(e.stoppedAt ? { endedAt: Date.parse(e.stoppedAt) } : {}),
    status,
    detailed: runs !== undefined && Object.keys(runs).length > 0,
    ...(result?.error
      ? { error: { ...(failedAt ? { step: failedAt } : {}), text: scrub(say(result.error)) } }
      : {}),
    steps: steps.map(({ order: _order, ...s }) => s),
  };
}

const say = (e: { message?: string; description?: string }): string =>
  [e.message, e.description].filter(Boolean).join('. ') || 'It failed without a message';

/** What a webhook adds around the record. Its headers can hold passwords, so they are never read. */
const WRAPPING = new Set(['headers', 'params', 'webhookUrl', 'executionMode']);

const bare = (json: Json): Json =>
  json['headers'] !== undefined && json['body'] !== undefined
    ? Object.fromEntries(Object.entries(json).filter(([k]) => !WRAPPING.has(k)))
    : json;

function toItem(item: NodeItem, asks: boolean, { print, keep }: RunOptions): TraceItem {
  const paired = item.pairedItem;
  const list =
    paired === undefined
      ? null
      : (Array.isArray(paired) ? paired : [paired]).map((p) =>
          typeof p === 'number' ? { input: 0, item: p } : { input: p.input ?? 0, item: p.item },
        );
  const refusal = item.error
    ? scrub(say(item.error as { message?: string }))
    : asks
      ? refusalOf(item.json)
      : undefined;
  return {
    cells: toCells(bare(item.json), print, keep),
    from: list,
    ...(refusal ? { refusal } : {}),
  };
}
