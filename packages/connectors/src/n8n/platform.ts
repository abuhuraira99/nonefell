import {
  need,
  readJson,
  timeOf,
  Trouble,
  type Ask,
  type Json,
  type Settings,
} from '../contract.ts';
import type { FlowFile, Platform } from '../platform.ts';
import { readFlow } from '@nonefell/flowmap';
import { readRun, type N8nExecution } from './run.ts';

export const n8n: Platform = {
  id: 'n8n',
  name: 'n8n',
  tried: 'real',
  readOnly: 'workflow:list, workflow:read, execution:list and execution:read',
  settings: [
    { name: 'url', label: 'Address of your n8n', example: 'https://n8n.example.com' },
    {
      name: 'key',
      label: 'API key',
      secret: true,
      help: 'Settings, n8n API. Tick only the four reading scopes',
    },
  ],

  async flows(s, ask) {
    const out: Json[] = [];
    let cursor = '';
    do {
      const page = await call(s, ask, `/workflows?limit=250&excludePinnedData=true${cursor}`);
      out.push(...(page['data'] as Json[]));
      cursor = page['nextCursor']
        ? `&cursor=${encodeURIComponent(String(page['nextCursor']))}`
        : '';
    } while (cursor && out.length < 5_000);
    return out
      .filter((w) => w['isArchived'] !== true)
      .map((w) => ({
        id: String(w['id']),
        name: String(w['name']),
        active: w['active'] === true || Boolean(w['activeVersionId']),
        changedAt: timeOf(w['updatedAt']),
      }));
  },

  async file(s, ask, id) {
    const w = await call(s, ask, `/workflows/${encodeURIComponent(id)}`);
    return live(w);
  },

  /** Newest first, page by page, until runs older than `since` appear. */
  async runs(s, ask, id, { since, cursor }, print, keep, mapOf) {
    const page = await call(
      s,
      ask,
      `/executions?includeData=true&limit=50&workflowId=${encodeURIComponent(id)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    const all = page['data'] as (N8nExecution & { dataTooLargeToDisplay?: boolean })[];
    const fresh = all.filter((e) => timeOf(e.startedAt) >= since);
    const files: FlowFile[] = [];
    const maps = new Map<string, ReturnType<typeof readFlow>>();
    const runs = fresh.map((e) => {
      const version = e.workflowVersionId ?? undefined;
      const known = mapOf(version) ?? (version ? maps.get(version) : undefined);
      if (!known && e.workflowData && version) {
        maps.set(version, readFlow(e.workflowData));
        files.push({ version, at: timeOf(e.startedAt), file: strip(e.workflowData) });
      }
      const map = known ?? (version ? maps.get(version) : undefined);
      return readRun(e, { print, keep, ...(map ? { map } : {}) });
    });
    const more = page['nextCursor'] && fresh.length === all.length && all.length > 0;
    const hidden = fresh.length > 0 && runs.every((r) => !r.detailed);
    return {
      runs,
      files,
      ...(more ? { cursor: String(page['nextCursor']) } : {}),
      ...(hidden
        ? {
            limits:
              'n8n doesn’t keep the data of these runs. Turn on “Save successful production executions”',
          }
        : {}),
    };
  },
};

function live(w: Json): FlowFile {
  const active = w['activeVersion'] as Json | null | undefined;
  // The published version is what runs. A draft on top of it does nothing yet.
  const file =
    active && Array.isArray(active['nodes'])
      ? { ...w, nodes: active['nodes'], connections: active['connections'] }
      : w;
  const version = String(w['activeVersionId'] ?? w['versionId']);
  return {
    version,
    at: timeOf(active?.['createdAt'] ?? w['updatedAt']),
    file: strip({ ...file, versionId: version }),
  };
}

/** Pinned test data and static data can hold customers. They are dropped before anything is saved. */
function strip(w: Json): Json {
  const {
    pinData: _pin,
    staticData: _static,
    shared: _shared,
    activeVersion: _active,
    meta: _meta,
    ...rest
  } = w;
  return rest;
}

async function call(s: Settings, ask: Ask, path: string): Promise<Json> {
  const base = need(s, 'url')
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/, '');
  if (!/^https?:\/\//.test(base))
    throw new Trouble('answer', 'The address has to start with http:// or https://');
  const { body } = await readJson(ask, `${base}/api/v1${path}`, {
    headers: { 'X-N8N-API-KEY': need(s, 'key'), accept: 'application/json' },
  });
  return body as Json;
}
