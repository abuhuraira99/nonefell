import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { allEnds, polite, type Database, type Manners } from '@nonefell/connectors';
import { api, type Service } from './api.ts';
import { answer, readCall, serveFile, Stop } from './http.ts';
import { carryOn, interrupted } from './put-back.ts';
import { Stores } from './store.ts';
import { tell } from './tell.ts';
import { forget, look, type Watcher } from './watch.ts';
import type { Vault } from './vault.ts';

export interface Options {
  readonly folder: string;
  readonly port: number;
  readonly host?: string;
  readonly base?: string;
  readonly pages?: string;
  readonly trustProxy?: boolean;
  readonly keepDays?: number;
  readonly vault?: Vault;
  readonly now?: () => number;
  readonly fetch?: typeof fetch;
  readonly setupCode?: string;
  /** Tests have their own clock and don't really wait. */
  readonly wait?: (ms: number) => Promise<void>;
  /** How fast one host may be asked. The demo has no one to be polite to. */
  readonly manners?: Manners;
}

export interface Running extends Service {
  readonly server: Server;
  /** One round over every flow that is due. */
  round(): Promise<{ flows: number; trouble: number }>;
  stop(): Promise<void>;
}

const openPostgres = async (address: string): Promise<Database> => {
  const client = new pg.Client({
    connectionString: address,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 25_000,
  });
  // An idle connection that drops must not take the service down.
  client.on('error', () => undefined);
  await client.connect();
  return client as unknown as Database;
};

/** Two services on one folder would send the same things. The second one doesn't start. */
function claimFolder(folder: string): () => void {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'running');
  const other = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
  if (other && other !== process.pid && isAlive(other))
    throw new Error(
      `Nonefell already runs on ${folder} (process ${other}). If it doesn't, delete the file “running” in there`,
    );
  writeFileSync(file, String(process.pid));
  return () => rmSync(file, { force: true });
}
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: string }).code === 'EPERM';
  }
}

export async function serve(o: Options): Promise<Running> {
  const unlock = claimFolder(o.folder);
  const stores = new Stores(o.folder, o.vault);
  const now = o.now ?? Date.now;
  const watcher: Watcher = {
    ends: allEnds(openPostgres),
    ask: { fetch: polite(o.fetch ?? fetch, now, o.wait, undefined, o.manners), now },
    ...(o.wait ? { wait: o.wait } : {}),
  };
  const base = o.base ?? `http://localhost:${o.port}`;
  const service: Service = {
    stores,
    watcher,
    base,
    setupCode: o.setupCode ?? randomBytes(5).toString('hex'),
    jobs: new Set(),
  };
  const handle = api(service);
  const secure = base.startsWith('https://');

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://x');
        const first = url.pathname.split('/')[1] ?? '';
        if (first === 'alive') return alive(service, res);
        if (first !== 'api' && first !== 'in') {
          if (
            (req.method === 'GET' || req.method === 'HEAD') &&
            o.pages &&
            serveFile(res, o.pages, decodeURIComponent(url.pathname))
          )
            return;
          return answer(res, 404, { error: 'There is nothing at this address' });
        }
        // A page on another site must not be able to act with this person's cookie.
        const origin = req.headers.origin;
        if (
          first === 'api' &&
          req.method !== 'GET' &&
          origin !== undefined &&
          new URL(origin).host !== req.headers.host
        )
          throw new Stop(403, 'This request came from another site');
        const result = await handle(await readCall(req, o.trustProxy === true));
        const cookie: Record<string, string> =
          result.cookie === undefined
            ? {}
            : {
                'set-cookie': `nf=${result.cookie}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}; Max-Age=${result.cookie ? 14 * 86_400 : 0}`,
              };
        answer(res, result.status ?? 200, result.body, cookie);
      } catch (error) {
        if (error instanceof Stop) return answer(res, error.status, { error: error.message });
        // The message of an unknown error may quote a record. Only its kind is written down.
        console.error(
          `unexpected ${(error as Error).name} at ${
            ((error as Error).stack ?? '')
              .split('\n')
              .find((l) => l.includes('/src/'))
              ?.trim() ?? 'unknown place'
          }`,
        );
        answer(res, 500, {
          error: 'Something went wrong inside Nonefell. It has been written down',
        });
      }
    })();
  });
  await new Promise<void>((ok, no) => {
    server.once('error', no);
    server.listen(o.port, o.host ?? '127.0.0.1', ok);
  });

  let turning: Promise<{ flows: number; trouble: number }> | null = null;
  const round = (): Promise<{ flows: number; trouble: number }> =>
    (turning ??= turn(service, base, o.keepDays ?? 60).finally(() => (turning = null)));
  await resume(service);
  return {
    ...service,
    server,
    round,
    stop: async () => {
      await Promise.allSettled([...service.jobs, ...(turning ? [turning] : [])]);
      await new Promise((r) => {
        server.close(r);
        server.closeAllConnections();
      });
      stores.close();
      unlock();
    },
  };
}

/** After a crash or a dead line, replays go on from their journal. */
async function resume(s: Service): Promise<void> {
  for (const c of s.stores.clients()) {
    const store = s.stores.client(c.id);
    for (const id of interrupted(store)) {
      const job = carryOn(store, id, s.watcher).catch((e: unknown) =>
        console.error(`replay ${id} couldn't go on yet: ${(e as Error).name}`),
      );
      s.jobs.add(job);
      void job.finally(() => s.jobs.delete(job));
    }
  }
}

async function turn(
  s: Service,
  base: string,
  keepDays: number,
): Promise<{ flows: number; trouble: number }> {
  const started = Date.now();
  await resume(s);
  let flows = 0;
  let trouble = 0;
  for (const c of s.stores.clients()) {
    const store = s.stores.client(c.id);
    const now = s.watcher.ask.now();
    for (const f of store.db.all<{ id: string; every_ms: number }>(
      'SELECT id, every_ms FROM flows WHERE paused = 0 AND next_at <= ?',
      now,
    )) {
      flows += 1;
      try {
        trouble += (await look(store, f.id, s.watcher)).trouble.length;
      } catch (error) {
        trouble += 1;
        console.error(`flow ${f.id} couldn't be looked at: ${(error as Error).name}`);
      }
      store.db.run('UPDATE flows SET next_at = ? WHERE id = ?', now + f.every_ms, f.id);
    }
    await tell(s.stores, store, c, base, now);
    if (
      store.db.one(
        "SELECT 1 FROM journal WHERE who = 'Nonefell' AND did LIKE 'forgot%' AND at > ?",
        now - 86_400_000,
      ) === undefined
    ) {
      const n = forget(store, now, keepDays);
      store.note('Nonefell', `forgot ${n} records older than ${keepDays} days`);
    }
  }
  const { desk } = s.stores;
  desk.run(
    'INSERT OR REPLACE INTO beats (at, ms, flows, trouble) VALUES (?, ?, ?, ?)',
    Date.now(),
    Date.now() - started,
    flows,
    trouble,
  );
  desk.run('DELETE FROM beats WHERE at < ?', Date.now() - 7 * 86_400_000);
  await beat(s);
  return { flows, trouble };
}

/** Tells a watcher outside that this round was finished. Silence there means that Nonefell stopped. */
async function beat(s: Service): Promise<void> {
  const row = s.stores.desk.one<{ value: string }>(
    "SELECT value FROM settings WHERE name = 'beat'",
  );
  if (!row) return;
  await fetch(s.stores.vault.unlock<string>('desk', 'beat', row.value), {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

function alive(s: Service, res: Parameters<typeof answer>[0]): void {
  const last = s.stores.desk.one<{ at: number }>(
    'SELECT at FROM beats ORDER BY at DESC LIMIT 1',
  )?.at;
  const age = last === undefined ? null : Math.round((Date.now() - last) / 1000);
  const well = age !== null && age < 300;
  answer(res, well ? 200 : 503, { well, secondsSinceLastRound: age });
}

export const pagesFolder = join(import.meta.dirname, '..', '..', '..', 'apps', 'web', 'dist');
