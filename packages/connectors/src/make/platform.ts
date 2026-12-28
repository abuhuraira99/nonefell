import type { RunTrace } from '@nonefell/engine';
import {
  need,
  readJson,
  timeOf,
  Trouble,
  type Ask,
  type Json,
  type Settings,
} from '../contract.ts';
import type { Platform } from '../platform.ts';

const ZONES = [
  'eu1.make.com',
  'eu2.make.com',
  'us1.make.com',
  'us2.make.com',
  'eu1.make.celonis.com',
  'us1.make.celonis.com',
];

/**
 * Make tells how many bundles each module handled in a green run, and not
 * which records they were. So a loss is found at the two ends, and these runs
 * only help to say when. Written from the documentation, not yet tried on a
 * live account.
 */
export const make: Platform = {
  id: 'make',
  name: 'Make',
  tried: 'stand-in',
  readOnly: 'scenarios:read and dlqs:read',
  settings: [
    {
      name: 'zone',
      label: 'Zone',
      example: 'eu1.make.com',
      help: 'The first part of the address when you are signed in',
    },
    { name: 'team', label: 'Team ID', example: '1234' },
    {
      name: 'key',
      label: 'API token',
      secret: true,
      help: 'Needs a paid plan. It lasts a year at most',
    },
  ],

  async flows(s, ask) {
    const body = await call(
      s,
      ask,
      `/scenarios?teamId=${encodeURIComponent(need(s, 'team'))}&pg[limit]=1000`,
    );
    return (body['scenarios'] as Json[]).map((x) => ({
      id: String(x['id']),
      name: String(x['name']),
      active: x['isActive'] === true && x['isPaused'] !== true,
      changedAt: timeOf(x['lastEdit']),
    }));
  },

  async file(s, ask, id) {
    const versions = (await call(s, ask, `/scenarios/${encodeURIComponent(id)}/blueprints`))[
      'scenariosBlueprints'
    ] as { version?: number; created?: string; draft?: boolean }[] | undefined;
    const now = versions
      ?.filter((v) => !v.draft)
      .sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
    const body = await call(s, ask, `/scenarios/${encodeURIComponent(id)}/blueprint`);
    const blueprint = (body['response'] as Json | undefined)?.['blueprint'] ?? body['blueprint'];
    return {
      version: String(now?.version ?? 'current'),
      at: now?.created ? timeOf(now.created) : ask.now(),
      file: blueprint,
    };
  },

  async runs(s, ask, id, { since, cursor }) {
    const offset = Number(cursor ?? 0);
    const body = await call(
      s,
      ask,
      `/scenarios/${encodeURIComponent(id)}/logs?from=${since}&showCheckRuns=true&pg[limit]=100&pg[offset]=${offset}`,
    );
    const logs = (body['scenarioLogs'] ?? []) as Json[];
    const runs = logs
      .filter((l) => l['type'] !== 'modify')
      .map((l): RunTrace => {
        const at = timeOf(l['timestamp']);
        const code = Number(l['status']);
        return {
          id: String(l['id'] ?? l['imtId']),
          startedAt: at,
          endedAt: at + Number(l['duration'] ?? 0),
          status: code === 3 ? 'error' : 'success',
          steps: [],
          detailed: false,
        };
      });
    return {
      runs,
      files: [],
      ...(logs.length === 100 ? { cursor: String(offset + 100) } : {}),
      limits: 'Make doesn’t say which records a green run handled. Losses are found at both ends',
    };
  },
};

async function call(s: Settings, ask: Ask, path: string): Promise<Json> {
  const zone = need(s, 'zone')
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  // The token must never travel to an address someone typed by mistake.
  if (!ZONES.includes(zone))
    throw new Trouble('answer', `“${zone}” isn't a Make zone. It looks like eu1.make.com`);
  const { body } = await readJson(ask, `https://${zone}/api/v2${path}`, {
    headers: { authorization: `Token ${need(s, 'key')}`, accept: 'application/json' },
  });
  return body as Json;
}
