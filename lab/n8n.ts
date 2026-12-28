import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Runs a real n8n on this computer, in a folder of its own, for the lab only.
 * n8n is installed separately (see lab/README.md) and never bundled.
 */
const HOME = process.env['NONEFELL_N8N_DIR'] ?? join(import.meta.dirname, '..', 'local', 'n8n');
export const PORT = 5205;
export const URL_ = `http://127.0.0.1:${PORT}`;
const KEY_FILE = join(HOME, 'home', 'lab-key.json');

export interface Lab {
  readonly key: string;
  api(path: string, init?: { method?: string; body?: unknown }): Promise<unknown>;
  stop(): Promise<void>;
}

export async function startN8n(
  options: { fresh?: boolean; env?: Record<string, string> } = {},
): Promise<Lab> {
  const folder = join(HOME, 'home');
  if (options.fresh && existsSync(folder)) rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const bin = join(HOME, 'node_modules', 'n8n', 'bin', 'n8n');
  if (!existsSync(bin)) throw new Error('n8n is not installed for the lab. See lab/README.md');
  const child = spawn(process.execPath, [bin, 'start'], {
    cwd: HOME,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      N8N_USER_FOLDER: folder,
      N8N_PORT: String(PORT),
      N8N_LISTEN_ADDRESS: '127.0.0.1',
      N8N_DIAGNOSTICS_ENABLED: 'false',
      N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
      N8N_TEMPLATES_ENABLED: 'false',
      N8N_PERSONALIZATION_ENABLED: 'false',
      N8N_SECURE_COOKIE: 'false',
      N8N_RUNNERS_BROKER_PORT: '5206',
      EXECUTIONS_DATA_PRUNE: 'false',
      GENERIC_TIMEZONE: 'Europe/London',
      ...options.env,
    },
  });
  const log: string[] = [];
  child.stdout.on('data', (d: Buffer) => log.push(String(d)));
  child.stderr.on('data', (d: Buffer) => log.push(String(d)));
  try {
    await ready(child, log);
    const key = await apiKey();
    return { key, api: (path, init) => api(key, path, init), stop: () => stop(child) };
  } catch (error) {
    await stop(child);
    throw new Error(`n8n did not start\n${log.join('').slice(-3000)}`, { cause: error });
  }
}

async function ready(child: ChildProcess, log: string[]): Promise<void> {
  const until = Date.now() + 240_000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error('n8n stopped while starting');
    try {
      const r = await fetch(`${URL_}/healthz/readiness`);
      if (r.ok && log.join('').includes('Editor is now accessible')) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('n8n did not become ready in four minutes');
}

const stop = (child: ChildProcess): Promise<void> =>
  new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill();
    setTimeout(() => child.kill('SIGKILL'), 8_000).unref();
  });

/** Creates the lab's own owner and API key once, and keeps them in the ignored folder. */
async function apiKey(): Promise<string> {
  if (existsSync(KEY_FILE))
    return (JSON.parse(readFileSync(KEY_FILE, 'utf8')) as { key: string }).key;
  const password = `Lab-${randomBytes(12).toString('hex')}9A`;
  const owner = { email: 'lab@example.com', firstName: 'Lab', lastName: 'Bench', password };
  const setup = await fetch(`${URL_}/rest/owner/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(owner),
  });
  if (!setup.ok) throw new Error(`owner setup: ${setup.status} ${await setup.text()}`);
  const cookie = setup.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const headers = { 'content-type': 'application/json', cookie, 'browser-id': 'lab' };
  const scopes = (await (await fetch(`${URL_}/rest/api-keys/scopes`, { headers })).json()) as {
    data: string[];
  };
  const made = await fetch(`${URL_}/rest/api-keys`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ label: 'lab', expiresAt: null, scopes: scopes.data }),
  });
  if (!made.ok) throw new Error(`api key: ${made.status} ${await made.text()}`);
  const key = ((await made.json()) as { data: { rawApiKey: string } }).data.rawApiKey;
  writeFileSync(KEY_FILE, JSON.stringify({ key, password }));
  return key;
}

async function api(
  key: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const r = await fetch(`${URL_}/api/v1${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'X-N8N-API-KEY': key,
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${r.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
