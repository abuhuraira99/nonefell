import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { N8nExecution } from '@nonefell/connectors/n8n/run';
import { Bench, type Json } from './bench.ts';
import type { LabCase } from './case.ts';
import { startN8n, URL_, type Lab } from './n8n.ts';

/**
 * Runs each case twice in a real n8n: once with the trouble, once healthy.
 * Everything seen is saved, so that it can be judged later without n8n.
 */
export interface Capture {
  readonly id: string;
  readonly twin: 'troubled' | 'healthy';
  readonly orders: readonly {
    readonly id: string;
    readonly at: number;
    readonly row: Json;
    readonly hit: boolean;
    readonly early: boolean;
  }[];
  readonly ends: Readonly<
    Record<string, readonly { readonly id: string; readonly at: number; readonly row: Json }[]>
  >;
  readonly executions: readonly N8nExecution[];
  readonly versions: readonly { readonly id: string; readonly at: number; readonly file: Json }[];
  readonly endedAt: number;
}

export const EARLY = 40;
export const LATER = 60;
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function capture(
  cases: readonly LabCase[],
  folder: string,
  only?: string,
): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const bench = new Bench();
  await bench.start();
  let lab = await startN8n();
  try {
    for (const c of cases) {
      if (only && !only.split(',').includes(c.id)) continue;
      for (const twin of ['troubled', 'healthy'] as const) {
        const started = Date.now();
        const restart = async (): Promise<Lab> => (lab = await startN8n());
        const result = await runCase(c, twin, bench, () => lab, restart);
        writeFileSync(join(folder, `${c.id}.${twin}.json`), JSON.stringify(result));
        console.log(
          `${c.id.padEnd(22)} ${twin.padEnd(8)} ${String(result.executions.length).padStart(3)} runs, ${Math.round((Date.now() - started) / 1000)} s`,
        );
      }
    }
  } finally {
    await lab.stop();
    await bench.stop();
  }
}

async function runCase(
  c: LabCase,
  twin: Capture['twin'],
  bench: Bench,
  lab: () => Lab,
  restart: () => Promise<Lab>,
): Promise<Capture> {
  const troubled = twin === 'troubled';
  bench.reset();
  let late = false;
  if (c.service) bench.handler = (call, b) => c.service!(call, b, troubled && late);
  const path = `${c.id}-${twin}-${Date.now().toString(36)}`;
  const file = (w: Json): Json =>
    JSON.parse(
      JSON.stringify({ name: `${c.id} ${twin}`, ...w }).replaceAll('"PATH"', JSON.stringify(path)),
    ) as Json;
  const made = (await lab().api('/workflows', { method: 'POST', body: file(c.workflow) })) as Json;
  const id = String(made['id']);
  const versions: { id: string; at: number; file: Json }[] = [];
  const publish = async (): Promise<void> => {
    await lab().api(`/workflows/${id}/activate`, { method: 'POST', body: {} });
    const now = (await lab().api(`/workflows/${id}`)) as Json;
    versions.push({
      id: String(now['activeVersionId'] ?? now['versionId']),
      at: Date.now(),
      file: now,
    });
  };
  await publish();
  if (c.feed !== 'pull') await reachable(path);

  const orders: { id: string; at: number; row: Json; hit: boolean; early: boolean }[] = [];
  const send = async (from: number, to: number, down: boolean): Promise<void> => {
    const size =
      c.feed === 'push' ? 1 : c.calmBatch && !(troubled && late) ? c.calmBatch : c.batch!;
    const groups: number[][] = [];
    for (let i = from; i < to; i += size)
      groups.push(Array.from({ length: Math.min(size, to - i) }, (_, k) => i + k));
    const width = c.feed === 'push' ? 3 : 1;
    for (let g = 0; g < groups.length; g += width) {
      await Promise.all(
        groups.slice(g, g + width).map(async (group) => {
          const rows = group.map((i) => {
            const hit = troubled && i >= middle && c.hit(i);
            const made_ = {
              id: `o${i}`,
              at: Date.now(),
              row: c.order(i, hit),
              hit,
              early: i < middle,
            };
            orders.push(made_);
            return made_;
          });
          if (down) return;
          if (c.feed === 'pull') {
            rows.forEach((r, slot) => bench.store('queue', { slot, order: r.row }));
            return;
          }
          const body = c.feed === 'push' ? rows[0]!.row : { orders: rows.map((r) => r.row) };
          const times = c.special === 'send-twice' && rows[0]!.hit ? 2 : 1;
          for (let t = 0; t < times; t += 1) {
            await fetch(`${URL_}/webhook/${path}`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }).catch(() => undefined);
          }
        }),
      );
      await pause(c.feed === 'pull' ? 2_600 : 60);
    }
  };

  // Whole groups only, so that the place inside a group can be told from the number.
  const middle = c.feed === 'push' ? EARLY : c.batch! * 7;
  const total = middle + (c.feed === 'push' ? LATER : c.batch! * 8);
  await send(0, middle, false);
  await pause(2_500);
  late = true;
  if (troubled && c.edited) {
    await lab().api(`/workflows/${id}`, { method: 'PUT', body: file(c.edited) });
    await publish();
    await pause(1_200);
  }
  if (troubled && c.special === 'deactivate') {
    await lab().api(`/workflows/${id}/deactivate`, { method: 'POST', body: {} });
    await pause(500);
  }
  if (troubled && c.special === 'sleep') {
    await lab().stop();
    await send(middle, middle + 20, true);
    await restart();
    await reachable(path);
    await send(middle + 20, total, false);
  } else {
    await send(middle, total, false);
  }
  await pause(4_000);
  const executions = await runsOf(lab(), id);
  await lab()
    .api(`/workflows/${id}/deactivate`, { method: 'POST', body: {} })
    .catch(() => null);
  // n8n takes a moment to unpublish. Leaving one behind in the lab harms nothing.
  await lab()
    .api(`/workflows/${id}`, { method: 'DELETE' })
    .catch(() => null);

  return {
    id: c.id,
    twin,
    orders,
    ends: Object.fromEntries(c.ends.map((e) => [e.place, bench.rows(e.read ?? e.place)])),
    executions,
    versions,
    endedAt: Date.now(),
  };
}

/** n8n registers a webhook a moment after it says the workflow is active. */
async function reachable(path: string): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    const r = await fetch(`${URL_}/webhook/${path}`, { method: 'GET' }).catch(() => null);
    const text = r ? await r.text() : '';
    // A known path answers a wrong method with a hint about POST. Nothing is started by this.
    if (/POST/.test(text) && /not registered for GET/i.test(text)) return;
    await pause(500);
  }
  throw new Error(`The webhook ${path} never came up`);
}

async function runsOf(lab: Lab, id: string): Promise<N8nExecution[]> {
  const out: N8nExecution[] = [];
  let cursor = '';
  do {
    const page = (await lab.api(
      `/executions?includeData=true&limit=100&workflowId=${id}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    )) as { data: N8nExecution[]; nextCursor: string | null };
    out.push(...page.data);
    cursor = page.nextCursor ?? '';
  } while (cursor);
  // One copy of the workflow per version is enough.
  const seen = new Set<string>();
  return out.map((e) => {
    const v = String(e.workflowVersionId);
    if (!seen.has(v)) {
      seen.add(v);
      return e;
    }
    const { workflowData: _same, ...rest } = e;
    return rest;
  });
}
