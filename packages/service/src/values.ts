import { PLATFORMS, type N8nExecution, type Settings } from '@nonefell/connectors';
import { flatten } from '@nonefell/engine';
import { Stop } from './http.ts';
import type { ClientStore } from './store.ts';
import { endOf, type FlowRow, type Watcher } from './watch.ts';

type Json = Record<string, unknown>;

/** Fetches the readable values of one record, for one look. Nothing is stored. */
export async function readValues(
  store: ClientStore,
  flow: FlowRow,
  id: string,
  w: Watcher,
): Promise<{ source: Json | null; steps: Record<string, Json> }> {
  const row = store.db.one<{ key: string | null; at: number }>(
    'SELECT key, at FROM departures WHERE flow = ? AND id = ?',
    flow.id,
    id,
  );
  if (!row) throw new Stop(404, 'There is no such record');
  const steps: Record<string, Json> = {};
  const p = store.db.one<{ kind: string; settings: string }>(
    'SELECT kind, settings FROM platforms WHERE id = ?',
    flow.platform,
  );
  const run = row.key
    ? store.db.one<{ run: string }>(
        'SELECT run FROM run_keys WHERE flow = ? AND key = ? ORDER BY run DESC',
        flow.id,
        row.key,
      )?.run
    : undefined;
  if (p?.kind === 'n8n' && PLATFORMS.has('n8n') && run) {
    const s = store.unlock<Settings>(p.settings);
    const r = await w.ask
      .fetch(
        `${s['url']!.replace(/\/+$/, '')}/api/v1/executions/${encodeURIComponent(run)}?includeData=true`,
        { headers: { 'X-N8N-API-KEY': s['key']! }, signal: AbortSignal.timeout(30_000) },
      )
      .catch(() => null);
    if (r?.ok) {
      const data = ((await r.json()) as N8nExecution).data?.resultData?.runData ?? {};
      for (const [name, list] of Object.entries(data)) {
        const items = list[0]?.data?.main?.flat() ?? [];
        // Only this record's own item. A run that carried others doesn't show them.
        const mine =
          items.length === 1
            ? items[0]
            : items.find(
                (i) =>
                  i &&
                  Object.values(flatten(i.json)).some(
                    (v) => store.print(String(v).trim().toLowerCase()) === row.key,
                  ),
              );
        if (mine) steps[name] = without(mine.json);
      }
    }
  }
  const { connector, settings } = endOf(store, w.ends, flow.source);
  let source: Json | null = null;
  if (connector.id !== 'inbox') {
    let cursor: string | undefined;
    for (let i = 0; i < 20 && !source; i += 1) {
      const page = await connector.list(settings, w.ask, {
        since: row.at - 60_000,
        ...(cursor ? { cursor } : {}),
      });
      source = (page.rows.find((r) => r.id === id)?.row as Json | undefined) ?? null;
      cursor = page.cursor;
      if (!cursor) break;
    }
  }
  return { source, steps };
}

/** A webhook's headers can hold passwords. They are never shown. */
const without = (json: Json): Json =>
  json['headers'] !== undefined && json['body'] !== undefined ? (json['body'] as Json) : json;
