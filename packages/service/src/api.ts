import { randomUUID, timingSafeEqual } from 'node:crypto';
import {
  draftPromise,
  flatten,
  guessTargets,
  inCommon,
  mend,
  readiness,
  RunIndex,
  seeing,
  sentence,
  stopOf,
  unchangedSince,
  trailOf,
  gapWords,
  type DraftEnd,
  type Loss,
  type Promise_,
  type RunTrace,
  type VersionedMap,
} from '@nonefell/engine';
import {
  hostOf,
  PLATFORMS,
  readCsv,
  Trouble,
  type Setting,
  type Settings,
} from '@nonefell/connectors';
import { graphOf, handover, readFlow, upstream, xray, type FlowMap } from '@nonefell/flowmap';
import { CHANNELS } from './alerts.ts';
import { Stop, type Call, Limit } from './http.ts';
import { approve, carryOn, Refused, rehearse } from './put-back.ts';
import { monthly, valueOf } from './report.ts';
import type { ClientStore, Stores } from './store.ts';
import { careOf, channelsOf, saveCare, saveChannels } from './tell.ts';
import { checkPassword, digest, hashPassword, newToken } from './vault.ts';
import {
  endOf,
  flowOf,
  keyFieldsOf,
  look,
  stillBroken,
  normalOf,
  sightsOf,
  toDeparture,
  versionsOf,
  type DepartureRow,
  type Watcher,
} from './watch.ts';

const DAY = 86_400_000;
const WEEK = 7 * DAY;

export interface Service {
  readonly stores: Stores;
  readonly watcher: Watcher;
  readonly base: string;
  /** Printed once in the terminal. Needed to make the first account. */
  readonly setupCode: string;
  /** Replays run in the background. Tests wait for them. */
  readonly jobs: Set<Promise<void>>;
}

interface Person {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'member' | 'reader';
}

export interface Outcome {
  readonly status?: number;
  readonly body: unknown;
  readonly cookie?: string;
}

const text = (v: unknown, name: string, max = 300): string => {
  if (typeof v !== 'string' || v.trim() === '') throw new Stop(400, `“${name}” is missing`);
  if (v.length > max) throw new Stop(400, `“${name}” is too long`);
  return v.trim();
};
const list = (v: unknown, name: string, max = 5_000): string[] => {
  if (!Array.isArray(v) || v.length === 0 || v.length > max || v.some((x) => typeof x !== 'string'))
    throw new Stop(400, `“${name}” is missing`);
  return v as string[];
};

export function api(s: Service): (call: Call) => Promise<Outcome> {
  const { desk } = s.stores;
  const tries = new Limit(10, 15 * 60_000);
  const inboxTries = new Limit(1_200, 60_000);
  const now = (): number => s.watcher.ask.now();

  const personOf = (call: Call): Person | undefined =>
    call.cookie
      ? desk.one<Person & Record<string, never>>(
          'SELECT p.id, p.email, p.name, p.role FROM sessions s JOIN people p ON p.id = s.person WHERE s.token = ? AND s.until > ?',
          digest(call.cookie),
          now(),
        )
      : undefined;
  const session = (person: string): string => {
    const token = newToken();
    desk.run(
      'INSERT INTO sessions (token, person, until) VALUES (?, ?, ?)',
      digest(token),
      person,
      now() + 14 * DAY,
    );
    return token;
  };
  const mine = (p: Person): { id: string; name: string; zone: string; may_send: number }[] =>
    p.role === 'owner'
      ? s.stores.clients().map((c) => ({ ...c, may_send: 1 }))
      : desk.all(
          'SELECT c.id, c.name, c.zone, a.may_send FROM access a JOIN clients c ON c.id = a.client WHERE a.person = ? ORDER BY c.name',
          p.id,
        );

  const open: Record<string, (call: Call) => Promise<Outcome>> = {
    'GET state': async () => ({ body: { ready: desk.one('SELECT 1 FROM people') !== undefined } }),
    'POST setup': async ({ body, from }) => {
      if (desk.one('SELECT 1 FROM people')) throw new Stop(409, 'Nonefell is already set up');
      if (!tries.hit(`setup ${from}`, now()))
        throw new Stop(429, 'Too many tries. Wait a quarter of an hour');
      const code = Buffer.from(String(body['code'] ?? '').trim());
      const want = Buffer.from(s.setupCode);
      if (code.length !== want.length || !timingSafeEqual(code, want))
        throw new Stop(403, 'This isn’t the code from the terminal');
      const id = randomUUID();
      desk.run(
        'INSERT INTO people (id, email, name, password, role, created) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        email(body['email']),
        text(body['name'], 'name'),
        await hashPassword(password(body['password'])),
        'owner',
        now(),
      );
      return { body: { ok: true }, cookie: session(id) };
    },
    'POST login': async ({ body, from }) => {
      const who = email(body['email']);
      if (!tries.hit(`login ${from}`, now()) || !tries.hit(`login ${who}`, now()))
        throw new Stop(429, 'Too many tries. Wait a quarter of an hour');
      const p = desk.one<{ id: string; password: string | null }>(
        'SELECT id, password FROM people WHERE email = ?',
        who,
      );
      if (!(await checkPassword(String(body['password'] ?? ''), p?.password ?? undefined)))
        throw new Stop(401, 'The email or the password is wrong');
      return { body: { ok: true }, cookie: session(p!.id) };
    },
    'POST join': async ({ body, from }) => {
      if (!tries.hit(`join ${from}`, now()))
        throw new Stop(429, 'Too many tries. Wait a quarter of an hour');
      const invite = desk.one<{ person: string }>(
        'SELECT person FROM invites WHERE token = ? AND until > ?',
        digest(text(body['token'], 'token')),
        now(),
      );
      if (!invite)
        throw new Stop(404, 'This invitation has been used or is too old. Ask for a new one');
      const hash = await hashPassword(password(body['password']));
      desk.write(() => {
        desk.run('UPDATE people SET password = ? WHERE id = ?', hash, invite.person);
        desk.run('DELETE FROM invites WHERE person = ?', invite.person);
        desk.run('DELETE FROM sessions WHERE person = ?', invite.person);
      });
      return { body: { ok: true }, cookie: session(invite.person) };
    },
  };

  return async (call) => {
    const [area, ...rest] = call.path;
    if (area === 'in' && call.method === 'POST') return inbox(rest, call);
    if (area !== 'api') throw new Stop(404, 'There is nothing at this address');
    const name = `${call.method} ${rest.join('/')}`;
    const free = open[name];
    if (free) return free(call);
    if (rest[0] === 'shared' && call.method === 'GET') return shared(rest);
    const p = personOf(call);
    if (!p) throw new Stop(401, 'Sign in first');
    if (name === 'POST logout') {
      desk.run('DELETE FROM sessions WHERE token = ?', digest(call.cookie!));
      return { body: { ok: true }, cookie: '' };
    }
    if (name === 'GET me')
      return {
        body: {
          person: p,
          clients: mine(p),
          kinds: kinds(s),
          // Without a channel nobody hears that something fell. The first page says so.
          told: channelsOf(s.stores).length > 0,
          agency: agencyOf(s),
        },
      };
    if (rest[0] === 'c' && rest[1]) {
      const client = mine(p).find((c) => c.id === rest[1]);
      // The same answer for "not yours" and "doesn't exist".
      if (!client) throw new Stop(404, 'There is no such client');
      return forClient(s, p, client, rest.slice(2), call);
    }
    if (p.role !== 'owner') throw new Stop(403, 'Only the owner can do this');
    return owner(rest, call);
  };

  /** Which of these clients may the person put records back for? */
  function sendsOf(body: Record<string, unknown>, clients: readonly string[]): Set<string> {
    if (Array.isArray(body['sends']))
      return new Set(clients.filter((c) => (body['sends'] as unknown[]).includes(c)));
    return new Set(body['maySend'] === true ? clients : []);
  }
  function allow(
    person: string,
    role: string,
    clients: readonly string[],
    sends: ReadonlySet<string>,
  ): void {
    const known = new Set(s.stores.clients().map((c) => c.id));
    for (const c of clients) {
      if (!known.has(c)) throw new Stop(404, 'There is no such client');
      desk.run(
        'INSERT INTO access (person, client, may_send) VALUES (?, ?, ?)',
        person,
        c,
        role === 'member' && sends.has(c) ? 1 : 0,
      );
    }
  }

  async function owner(rest: string[], { method, body }: Call): Promise<Outcome> {
    const name = `${method} ${rest[0] ?? ''}`;
    switch (name) {
      case 'POST clients': {
        const zone = text(body['zone'] ?? 'UTC', 'time zone');
        try {
          new Intl.DateTimeFormat('en', { timeZone: zone });
        } catch {
          throw new Stop(400, 'This isn’t a known time zone');
        }
        return { body: { id: s.stores.addClient(text(body['name'], 'name', 80), zone) } };
      }
      case 'DELETE clients': {
        const c = s.stores.clients().find((x) => x.id === rest[1]);
        if (!c) throw new Stop(404, 'There is no such client');
        if (body['name'] !== c.name)
          throw new Stop(400, 'Type the name of the client to remove it for good');
        s.stores.removeClient(c.id);
        return { body: { ok: true } };
      }
      case 'GET people':
        return {
          body: desk
            .all(
              'SELECT id, email, name, role, password IS NOT NULL AS joined FROM people ORDER BY name',
            )
            .map((x) => ({
              ...x,
              clients: desk.all(
                'SELECT client, may_send FROM access WHERE person = ?',
                String(x['id']),
              ),
            })),
        };
      case 'POST people': {
        const role = body['role'] === 'reader' ? 'reader' : 'member';
        const clients = list(body['clients'], 'clients');
        const who = email(body['email']);
        if (desk.one('SELECT 1 FROM people WHERE email = ?', who))
          throw new Stop(409, 'This person is already here');
        const id = randomUUID();
        const token = newToken();
        desk.write(() => {
          desk.run(
            'INSERT INTO people (id, email, name, role, created) VALUES (?, ?, ?, ?, ?)',
            id,
            who,
            text(body['name'], 'name'),
            role,
            now(),
          );
          allow(id, role, clients, sendsOf(body, clients));
          desk.run(
            'INSERT INTO invites (token, person, until) VALUES (?, ?, ?)',
            digest(token),
            id,
            now() + WEEK,
          );
        });
        return { body: { link: `${s.base}/app/#/join/${token}` } };
      }
      case 'PATCH people': {
        const who = desk.one<{ id: string; role: string }>(
          'SELECT id, role FROM people WHERE id = ?',
          rest[1] ?? '',
        );
        if (!who) throw new Stop(404, 'There is no such person');
        if (who.role === 'owner') throw new Stop(409, 'The owner can see everything');
        const clients = list(body['clients'], 'clients');
        desk.write(() => {
          desk.run('DELETE FROM access WHERE person = ?', who.id);
          allow(who.id, who.role, clients, sendsOf(body, clients));
        });
        return { body: { ok: true } };
      }
      case 'GET care':
        return {
          body: s.stores.clients().map((c) => {
            const care = careOf(s.stores, c.id);
            // An address of a chat room is a key as well. Only that there is one is said.
            return {
              client: c.id,
              muted: care.muted,
              ways: Object.fromEntries(
                Object.entries(care.ways).map(([k, v]) => [k, k === 'slack' ? 'set' : v]),
              ),
            };
          }),
        };
      case 'PUT care': {
        const client = text(body['client'], 'client');
        if (!s.stores.clients().some((c) => c.id === client))
          throw new Stop(404, 'There is no such client');
        const before = careOf(s.stores, client);
        const given = (body['ways'] ?? {}) as Record<string, unknown>;
        const ways: Record<string, string> = { ...before.ways };
        for (const c of CHANNELS) {
          const v = given[c.id];
          if (v === undefined || v === 'set') continue;
          if (typeof v === 'string' && v.trim() !== '') ways[c.id] = text(v, c.name, 500);
          else delete ways[c.id];
        }
        saveCare(s.stores, client, { muted: body['muted'] === true, ways });
        return { body: { ok: true } };
      }
      case 'PUT agency': {
        const name = String(body['name'] ?? '')
          .trim()
          .slice(0, 80);
        desk.run(
          "INSERT INTO settings (name, value) VALUES ('agency', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
          name,
        );
        return { body: { ok: true } };
      }
      case 'DELETE people': {
        const who = desk.one<{ role: string }>(
          'SELECT role FROM people WHERE id = ?',
          rest[1] ?? '',
        );
        if (!who) throw new Stop(404, 'There is no such person');
        if (who.role === 'owner') throw new Stop(409, 'The owner can’t be removed');
        desk.run('DELETE FROM people WHERE id = ?', rest[1]!);
        return { body: { ok: true } };
      }
      case 'GET channels':
        return {
          body: {
            set: channelsOf(s.stores).map((c) => ({
              kind: c.kind,
              settings: hide(CHANNELS.find((x) => x.id === c.kind)?.settings ?? [], c.settings),
            })),
            kinds: CHANNELS.map(({ send: _send, ...c }) => c),
            beat: desk.one<{ value: string }>("SELECT value FROM settings WHERE name = 'beat'")
              ? 'set'
              : null,
          },
        };
      case 'PUT channels': {
        const kind = text(body['kind'], 'kind');
        const channel = CHANNELS.find((c) => c.id === kind);
        if (!channel) throw new Stop(400, 'This way isn’t known');
        const others = channelsOf(s.stores).filter((c) => c.kind !== kind);
        const settings = body['settings'] as Record<string, string> | null;
        saveChannels(
          s.stores,
          settings ? [...others, { kind, settings: pick(channel.settings, settings) }] : others,
        );
        return { body: { ok: true } };
      }
      case 'POST channels': {
        const c = channelsOf(s.stores).find((x) => x.kind === rest[1]);
        const channel = CHANNELS.find((x) => x.id === c?.kind);
        if (!c || !channel) throw new Stop(404, 'Save it first');
        await channel
          .send(c.settings, {
            subject: 'Nonefell: a test',
            text: 'If you can read this, alerts reach you here.',
            link: `${s.base}/app/`,
          })
          .catch((e: unknown) => {
            throw new Stop(502, `The test didn’t go out. ${(e as Error).message}`);
          });
        return { body: { ok: true } };
      }
      case 'PUT beat': {
        const url = body['url'] ? text(body['url'], 'address', 500) : '';
        if (url && !/^https:\/\//.test(url))
          throw new Stop(400, 'The address has to start with https://');
        if (url)
          desk.run(
            "INSERT INTO settings (name, value) VALUES ('beat', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
            s.stores.vault.lock('desk', 'beat', url),
          );
        else desk.run("DELETE FROM settings WHERE name = 'beat'");
        return { body: { ok: true } };
      }
      default:
        throw new Stop(404, 'There is nothing at this address');
    }
  }

  /** Records sent to Nonefell by a trigger, a receipt step at the end of a Zap, or a file. */
  function inbox([client, end, secret]: string[], call: Call): Promise<Outcome> {
    if (!client || !end || !secret) throw new Stop(404, 'There is nothing at this address');
    if (!inboxTries.hit(`${call.from}`, now())) throw new Stop(429, 'Too fast. Wait a minute');
    let store: ClientStore;
    let settings: Settings;
    try {
      store = s.stores.client(client);
      settings = endOf(store, s.watcher.ends, end).settings;
    } catch {
      throw new Stop(404, 'There is nothing at this address');
    }
    const want = Buffer.from(digest(settings['secret'] ?? ''));
    if (!settings['secret'] || !timingSafeEqual(want, Buffer.from(digest(secret))))
      throw new Stop(404, 'There is nothing at this address');
    const rows = Array.isArray(call.body['list']) ? (call.body['list'] as unknown[]) : [call.body];
    return Promise.resolve({
      body: { ok: true, taken: takeIn(store, end, settings, rows, now()) },
    });
  }

  async function shared([, client, token, month]: string[]): Promise<Outcome> {
    const gone = new Stop(404, 'This link has ended. Ask for a new one');
    if (!client || !token || !month) throw gone;
    let store: ClientStore;
    try {
      store = s.stores.client(client);
    } catch {
      throw gone;
    }
    if (
      !store.db.one(
        'SELECT 1 FROM shares WHERE token = ? AND month = ? AND until > ?',
        digest(token),
        month,
        now(),
      )
    )
      throw gone;
    const name = s.stores.clients().find((c) => c.id === client)!.name;
    return { body: { ...monthly(store, name, month, now()), agency: agencyOf(s) } };
  }
}

function takeIn(
  store: ClientStore,
  end: string,
  settings: Settings,
  rows: readonly unknown[],
  now: number,
): number {
  let n = 0;
  store.db.write(() => {
    // Each row gets a place in line. Every flow remembers how far it has read.
    let got = Math.max(
      now,
      store.db.one<{ m: number | null }>('SELECT max(got) AS m FROM inbox WHERE end = ?', end)?.m ??
        0,
      store.db.one<{ m: number | null }>(
        'SELECT max(CAST(cursor AS INTEGER)) AS m FROM sights WHERE end = ?',
        end,
      )?.m ?? 0,
    );
    for (const row of rows.slice(0, 50_000)) {
      if (row === null || typeof row !== 'object') continue;
      const f = flatten(row);
      const given = settings['time'] ? Date.parse(String(f[settings['time']] ?? '')) : NaN;
      store.db.run(
        'INSERT INTO inbox (end, id, at, got, row) VALUES (?, ?, ?, ?, ?)',
        end,
        randomUUID(),
        Number.isNaN(given) ? now : given,
        (got += 1),
        JSON.stringify(row),
      );
      n += 1;
    }
  });
  return n;
}

const email = (v: unknown): string => {
  const e = text(v, 'email', 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    throw new Stop(400, 'This doesn’t look like an email address');
  return e;
};
const password = (v: unknown): string => {
  if (typeof v !== 'string' || v.length < 12)
    throw new Stop(400, 'The password needs at least 12 characters');
  if (v.length > 200) throw new Stop(400, 'The password is too long');
  return v;
};

const kinds = (s: Service): unknown => ({
  ends: [...s.watcher.ends.values()].map((e) => ({
    id: e.id,
    name: e.name,
    settings: e.settings,
    tried: e.tried,
    readOnly: e.readOnly,
    writes: e.send !== undefined,
  })),
  platforms: [...PLATFORMS.values()].map((p) => ({
    id: p.id,
    name: p.name,
    settings: p.settings,
    tried: p.tried,
    readOnly: p.readOnly,
  })),
});

/** Secrets go in and never come out. */
const hide = (
  fields: readonly { name: string; secret?: boolean }[],
  values: Settings,
): Record<string, string | boolean> =>
  Object.fromEntries(
    fields.filter((f) => values[f.name]).map((f) => [f.name, f.secret ? true : values[f.name]!]),
  );
const pick = (
  fields: readonly { name: string }[],
  values: Record<string, unknown>,
): Record<string, string> =>
  Object.fromEntries(
    fields.flatMap((f) =>
      typeof values[f.name] === 'string' && values[f.name] !== ''
        ? [[f.name, String(values[f.name]).slice(0, 8_000)]]
        : [],
    ),
  );

const checked = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (e) {
    if (e instanceof Trouble) throw new Stop(502, e.message);
    if (e instanceof Refused) throw new Stop(409, e.message);
    throw e;
  }
};

async function forClient(
  s: Service,
  p: Person,
  client: { id: string; name: string; zone: string; may_send: number },
  path: string[],
  call: Call,
): Promise<Outcome> {
  const store = s.stores.client(client.id);
  const { db } = store;
  const now = s.watcher.ask.now();
  const { method, body, query } = call;
  const at = `${method} ${path[0] ?? ''}`;

  if (at === 'GET report')
    return {
      body: {
        ...monthly(store, client.name, path[1] ?? new Date(now).toISOString().slice(0, 7), now),
        agency: agencyOf(s),
      },
    };
  if (p.role === 'reader') throw new Stop(403, 'You can read the monthly report');
  if (at === 'POST report') {
    const token = newToken();
    const month = text(path[1], 'month');
    monthly(store, client.name, month, now);
    db.run(
      'INSERT INTO shares (token, month, created, until) VALUES (?, ?, ?, ?)',
      digest(token),
      month,
      now,
      now + 60 * DAY,
    );
    store.note(p.name, `shared the report for ${month}`);
    return { body: { link: `${s.base}/report/#${client.id}/${token}/${month}` } };
  }

  switch (at) {
    case 'GET ':
      return { body: deskOf(store, client, now) };
    case 'GET journal':
      return {
        body: db.all('SELECT n, at, who, did, flow FROM journal ORDER BY n DESC LIMIT 300'),
      };
    case 'GET ends':
      return {
        body: db
          .all<{ id: string; kind: string; name: string; settings: string }>(
            'SELECT id, kind, name, settings FROM ends ORDER BY created',
          )
          .map((e) => ({
            id: e.id,
            kind: e.kind,
            name: e.name,
            settings: hide(
              s.watcher.ends.get(e.kind)?.settings ?? [],
              store.unlock<Settings>(e.settings),
            ),
          })),
      };
    case 'POST ends': {
      const connector = s.watcher.ends.get(text(body['kind'], 'kind'));
      if (!connector) throw new Stop(400, 'This kind of place isn’t known');
      const settings = pick(
        connector.settings,
        (body['settings'] ?? {}) as Record<string, unknown>,
      );
      missing(connector.settings, settings);
      const id = randomUUID();
      const name = text(body['name'], 'name', 80);
      if (connector.id === 'inbox') {
        const secret = newToken();
        db.run(
          'INSERT INTO ends (id, kind, name, settings, created) VALUES (?, ?, ?, ?, ?)',
          id,
          connector.id,
          name,
          store.lock({ ...settings, secret }),
          now,
        );
        store.note(p.name, `opened an inbox address called ${name}`);
        return { body: { id, address: `${s.base}/in/${client.id}/${id}/${secret}`, fields: [] } };
      }
      const page = await checked(() =>
        connector.list(settings, s.watcher.ask, { since: now - 30 * DAY }),
      );
      db.run(
        'INSERT INTO ends (id, kind, name, settings, created) VALUES (?, ?, ?, ?, ?)',
        id,
        connector.id,
        name,
        store.lock(settings),
        now,
      );
      store.note(p.name, `connected ${name} (${connector.name}), for reading`);
      const fields = [
        ...new Set(page.rows.slice(0, 50).flatMap((r) => Object.keys(flatten(r.row)))),
      ];
      return { body: { id, rows: page.rows.length, fields } };
    }
    case 'PATCH ends': {
      const row = db.one<{ kind: string; name: string; settings: string }>(
        'SELECT kind, name, settings FROM ends WHERE id = ?',
        path[1] ?? '',
      );
      const connector = row ? s.watcher.ends.get(row.kind) : undefined;
      if (!row || !connector) throw new Stop(404, 'There is no such place');
      const given = pick(connector.settings, (body['settings'] ?? {}) as Record<string, unknown>);
      const giving = Object.keys(given).some((k) => k.startsWith('write'));
      if (giving && client.may_send !== 1)
        throw new Stop(403, 'You may read here. Permission to put records back is separate');
      const settings = { ...store.unlock<Settings>(row.settings), ...given };
      await checked(() => connector.list(settings, s.watcher.ask, { since: now - DAY }));
      db.run('UPDATE ends SET settings = ? WHERE id = ?', store.lock(settings), path[1]!);
      db.run('UPDATE sights SET retry_at = NULL WHERE end = ?', path[1]!);
      store.note(
        p.name,
        giving
          ? `gave permission to put records back into ${row.name}`
          : `changed the connection to ${row.name}`,
      );
      return { body: { ok: true } };
    }
    case 'POST rows': {
      const settings = endOf(store, s.watcher.ends, text(path[1], 'place')).settings;
      if (!settings['secret']) throw new Stop(400, 'Files can only be added to an inbox');
      const rows =
        typeof body['csv'] === 'string'
          ? await checked(async () => readCsv(body['csv'] as string))
          : ((body['rows'] ?? []) as unknown[]);
      return { body: { taken: takeIn(store, path[1]!, settings, rows, now) } };
    }
    case 'GET platforms': {
      if (path[1]) {
        const row = db.one<{ kind: string; settings: string }>(
          'SELECT kind, settings FROM platforms WHERE id = ?',
          path[1],
        );
        if (!row) throw new Stop(404, 'There is no such platform');
        return {
          body: await checked(() =>
            PLATFORMS.get(row.kind)!.flows(store.unlock<Settings>(row.settings), s.watcher.ask),
          ),
        };
      }
      return { body: db.all('SELECT id, kind, name FROM platforms ORDER BY created') };
    }
    case 'POST platforms': {
      const platform = PLATFORMS.get(text(body['kind'], 'kind'));
      if (!platform) throw new Stop(400, 'This platform isn’t known');
      const settings = pick(platform.settings, (body['settings'] ?? {}) as Record<string, unknown>);
      missing(platform.settings, settings);
      const flows = await checked(() => platform.flows(settings, s.watcher.ask));
      const id = randomUUID();
      db.run(
        'INSERT INTO platforms (id, kind, name, settings, created) VALUES (?, ?, ?, ?, ?)',
        id,
        platform.id,
        String(body['name'] ?? '').trim() ||
          `${platform.name} at ${hostOf(settings['url'] ?? `https://${settings['zone'] ?? ''}`)}`,
        store.lock(settings),
        now,
      );
      store.note(p.name, `connected ${platform.name}, for reading`);
      return { body: { id, flows } };
    }
    case 'POST draft':
      return { body: await checked(() => draft(s, store, body)) };
    case 'POST flows':
      if (!path[1]) return { body: { id: addFlow(store, p, body, now) } };
      return flowAction(s, store, p, client, path.slice(1), call);
    case 'GET flows':
      return flowRead(s, store, client, path.slice(1), query);
    case 'PATCH flows':
    case 'DELETE flows':
      return flowAction(s, store, p, client, path.slice(1), call);
    default:
      throw new Stop(404, 'There is nothing at this address');
  }
}

function missing(fields: readonly Setting[], values: Settings): void {
  const gap = fields.find((f) => !f.optional && !values[f.name]);
  if (gap) throw new Stop(400, `“${gap.label}” is missing`);
}

/** The field the trouble of one record turns on, for the drawing. */
function causeFor(
  db: ClientStore['db'],
  flow: string,
  record: string,
): { step: string | null; field: string | null; now: string | null; words: string } | null {
  const r = db.one<{ loss: string; because: string }>(
    "SELECT i.loss, i.because FROM incidents i JOIN incident_records r ON r.incident = i.id WHERE i.flow = ? AND r.record = ? AND i.kind = 'loss' ORDER BY i.opened DESC LIMIT 1",
    flow,
    record,
  );
  if (!r) return null;
  const [c] = (JSON.parse(r.loss) as Loss).causes;
  return {
    step: c?.step ?? null,
    field: c?.field ?? null,
    now: c?.now ?? null,
    words: r.because,
  };
}

/** What has to change, out of a stored incident. */
function mendOf(loss: string, promise: Promise_, map: FlowMap | undefined): string {
  const l = JSON.parse(loss) as Loss;
  return mend(
    l.causes[0]!,
    { promise, step: (id) => map?.steps.find((s) => s.id === id)?.name ?? id },
    l.culprit?.changes[0],
  );
}

/** The step an incident points at, when it points at one. */
function stepOf(loss: string): string | null {
  return (JSON.parse(loss) as Partial<Loss>).step ?? null;
}

const agencyOf = (s: Pick<Service, 'stores'>): string =>
  s.stores.desk.one<{ value: string }>("SELECT value FROM settings WHERE name = 'agency'")?.value ??
  '';

/** Why Nonefell can't put these back by itself, if that can be known without trying. */
function byHand(
  store: ClientStore,
  flow: string,
  loss: Partial<Loss>,
  versions: readonly VersionedMap[],
  targets: Readonly<Record<string, string>>,
): string | null {
  if (loss.state !== 'missing')
    return 'Nothing is missing here. A value has to be corrected by hand';
  for (const end of loss.ends ?? []) {
    const step = targets[end];
    if (!step) return 'Nonefell doesn’t know how these are made';
    const e = store.db.one<{ settings: string }>('SELECT settings FROM ends WHERE id = ?', end);
    const s = e ? store.unlock<Settings>(e.settings) : {};
    if (!s['writeKey'] && !s['writeAccount'] && !s['writeAddress'])
      return 'Nonefell has no key for writing there';
    const enough = store.db.one<{ n: number }>(
      "SELECT count(*) AS n FROM (SELECT 1 FROM departures WHERE flow = ? AND state = 'landed' AND at >= ? LIMIT 5)",
      flow,
      unchangedSince(versions, step),
    )!.n;
    if (enough < 5)
      return 'The step was changed not long ago, so there is nothing to test it against';
  }
  return null;
}

function deskOf(
  store: ClientStore,
  client: { id: string; name: string; zone: string; may_send: number },
  now: number,
): unknown {
  const { db } = store;
  const flows = db
    .all<{ id: string; name: string; promise: string; targets: string; paused: number }>(
      'SELECT id, name, promise, targets, paused FROM flows ORDER BY name',
    )
    .map((f) => {
      const week = db.one<{ followed: number; landed: number; last: number | null }>(
        "SELECT count(*) AS followed, coalesce(sum(state = 'landed'), 0) AS landed, max(at) AS last FROM departures WHERE flow = ? AND at > ? AND COALESCE(state, '') != 'not-promised'",
        f.id,
        now - WEEK,
      )!;
      const open = db.all<{
        id: string;
        kind: string;
        headline: string;
        because: string;
        loss: string;
        first_at: number;
      }>(
        'SELECT id, kind, headline, because, loss, first_at FROM incidents WHERE flow = ? AND closed IS NULL ORDER BY first_at',
        f.id,
      );
      const looked =
        db.one<{ at: number | null }>(
          'SELECT min(read_through) AS at FROM sights WHERE flow = ?',
          f.id,
        )?.at ?? null;
      const versions = versionsOf(store, f.id);
      const map = versions.at(-1)?.map;
      const past = db
        .all<{
          id: string;
          kind: string;
          headline: string;
          loss: string;
          first_at: number;
          closed: number;
          verdict: string | null;
        }>(
          "SELECT id, kind, headline, loss, first_at, closed, verdict FROM incidents WHERE flow = ? AND kind = 'loss' AND closed > ? ORDER BY closed DESC LIMIT 5",
          f.id,
          now - 30 * DAY,
        )
        .find((i) => stillBroken(versions, i));
      const way = wayOf(map, JSON.parse(f.targets) as Record<string, string>).slice(0, 7);
      const days = Array.from({ length: 7 }, () => [0, 0]);
      for (const r of db.all<{ slot: number; came: number; fell: number }>(
        "SELECT CAST((at - ?) / 86400000 AS INTEGER) AS slot, count(*) AS came, sum(state IN ('missing', 'late', 'changed', 'doubled')) AS fell FROM departures WHERE flow = ? AND at > ? AND at <= ? AND COALESCE(state, '') != 'not-promised' GROUP BY slot",
        now - WEEK,
        f.id,
        now - WEEK,
        now,
      ))
        days[Math.min(6, r.slot)] = [r.came, r.fell ?? 0];
      return {
        id: f.id,
        name: f.name,
        noun: (JSON.parse(f.promise) as Promise_).noun,
        paused: f.paused === 1,
        ...week,
        days,
        way: way.map((id) => {
          const x = map!.steps.find((one) => one.id === id)!;
          return { id, name: x.name, app: x.app };
        }),
        still: past
          ? { id: past.id, mend: mendOf(past.loss, JSON.parse(f.promise) as Promise_, map) }
          : null,
        open: open.map(({ loss, ...o }) => ({
          ...o,
          step: stepOf(loss),
          worth: valueOf(store, f.id, o.id)?.amount ?? null,
          byHand:
            o.kind === 'loss'
              ? byHand(
                  store,
                  f.id,
                  JSON.parse(loss) as Partial<Loss>,
                  versions,
                  JSON.parse(f.targets) as Record<string, string>,
                )
              : null,
        })),
        healed: db.all(
          "SELECT id, headline, how_closed, closed FROM incidents WHERE flow = ? AND kind = 'loss' AND closed > ? ORDER BY closed DESC LIMIT 5",
          f.id,
          now - WEEK,
        ),
        looked,
      };
    });
  return {
    client: { id: client.id, name: client.name, zone: client.zone, maySend: client.may_send === 1 },
    flows,
    now,
  };
}

async function draft(
  s: Service,
  store: ClientStore,
  body: Record<string, unknown>,
): Promise<unknown> {
  const now = s.watcher.ask.now();
  const from = now - 21 * DAY;
  const source = endOf(store, s.watcher.ends, text(body['source'], 'start'));
  const wanted = body['to'] as { end: string; one: string; many: string }[] | undefined;
  if (!Array.isArray(wanted) || wanted.length === 0 || wanted.length > 6)
    throw new Stop(400, 'Choose at least one place where records arrive');
  const noun = {
    one: text(body['one'], 'name for one record', 40),
    many: text(body['many'], 'name for several', 40),
  };
  const all = async (end: typeof source, id: string): Promise<{ at: number; row: unknown }[]> => {
    if (end.connector.id === 'inbox')
      return store.db
        .all<{ at: number; row: string }>(
          'SELECT at, row FROM inbox WHERE end = ? ORDER BY at DESC LIMIT 3000',
          id,
        )
        .map((r) => ({ at: r.at, row: JSON.parse(r.row) as unknown }));
    const rows: { at: number; row: unknown }[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 20 && rows.length < 3_000; i += 1) {
      const page = await end.connector.list(end.settings, s.watcher.ask, {
        since: from,
        ...(cursor ? { cursor } : {}),
      });
      rows.push(...page.rows);
      cursor = page.cursor;
      if (!cursor) break;
    }
    return rows;
  };
  const rows = await all(source, String(body['source']));
  const ends: DraftEnd[] = [];
  for (const w of wanted)
    ends.push({
      end: text(w.end, 'place'),
      noun: { one: text(w.one, 'name', 40), many: text(w.many, 'name', 40) },
      rows: await all(endOf(store, s.watcher.ends, w.end), w.end),
    });
  const map =
    body['platform'] && body['platformFlow']
      ? await fileOf(s, store, String(body['platform']), String(body['platformFlow']))
      : undefined;
  const made = draftPromise({
    noun,
    source: rows,
    ends,
    ...(map ? { map } : {}),
    print: store.print,
  });
  const targets = map
    ? guessTargets(
        map,
        ends.map((e) => ({ ...e, app: endOf(store, s.watcher.ends, e.end).connector.name })),
      )
    : {};
  // Fields with few different values help to say what the lost ones share. A person decides whether they may be kept readable.
  const flat = rows.slice(0, 600).map((r) => flatten(r.row));
  const few = [...new Set(flat.flatMap((f) => Object.keys(f)))].filter((k) => {
    if (
      /mail|phone|name|address|street|city|zip|postal|token|secret|password|note|comment|url|ip$/i.test(
        k,
      )
    )
      return false;
    const values = new Set(flat.map((f) => String(f[k] ?? '')));
    return (
      flat.length >= 10 &&
      values.size > 1 &&
      values.size <= 15 &&
      [...values].every((v) => v.length <= 30)
    );
  });
  const amounts = [...new Set(flat.flatMap((f) => Object.keys(f)))].filter((k) =>
    /(?:^|[._])(?:total|amount)$/i.test(k),
  );
  return {
    ...made,
    sentence: sentence(made.promise),
    targets,
    steps: map?.steps.map((x) => ({ id: x.id, name: x.name, app: x.app, action: x.action })) ?? [],
    keepable: [...few, ...amounts].slice(0, 12),
    fields: {
      source: [...new Set(flat.flatMap((f) => Object.keys(f)))].slice(0, 80),
      ends: Object.fromEntries(
        ends.map((e) => [
          e.end,
          [...new Set(e.rows.slice(0, 200).flatMap((r) => Object.keys(flatten(r.row))))].slice(
            0,
            80,
          ),
        ]),
      ),
    },
  };
}

async function fileOf(
  s: Service,
  store: ClientStore,
  platform: string,
  flow: string,
): Promise<ReturnType<typeof readFlow>> {
  const row = store.db.one<{ kind: string; settings: string }>(
    'SELECT kind, settings FROM platforms WHERE id = ?',
    platform,
  );
  if (!row) throw new Stop(404, 'There is no such platform');
  return readFlow(
    (await PLATFORMS.get(row.kind)!.file(store.unlock<Settings>(row.settings), s.watcher.ask, flow))
      .file,
  );
}

function goodPromise(raw: unknown): Promise_ {
  const p = raw as Promise_;
  const fine =
    p !== null &&
    typeof p === 'object' &&
    typeof p.noun?.one === 'string' &&
    typeof p.noun.many === 'string' &&
    Array.isArray(p.when) &&
    Array.isArray(p.to) &&
    p.to.length > 0 &&
    p.to.length <= 6 &&
    Number.isFinite(p.withinMs) &&
    p.withinMs >= 1_000 &&
    p.withinMs <= 30 * DAY &&
    Number.isFinite(p.graceMs) &&
    p.graceMs >= 0 &&
    p.graceMs <= 30 * DAY &&
    p.to.every(
      (d) =>
        typeof d.end === 'string' &&
        (d.count === 'per-part' || (Number.isInteger(d.count) && d.count >= 1 && d.count <= 50)) &&
        Array.isArray(d.same) &&
        Array.isArray(d.filled) &&
        typeof d.noun?.one === 'string',
    ) &&
    p.when.every(
      (w) =>
        typeof w.field === 'string' &&
        ['is', 'is-not', 'filled', 'empty'].includes(w.op) &&
        Array.isArray(w.prints),
    );
  if (!fine) throw new Stop(400, 'This promise can’t be read');
  return p;
}

function addFlow(
  store: ClientStore,
  p: Person,
  body: Record<string, unknown>,
  now: number,
): string {
  const promise = goodPromise(body['promise']);
  const { db } = store;
  const source = text(body['source'], 'start');
  for (const end of [source, ...promise.to.map((d) => d.end)])
    if (!db.one('SELECT 1 FROM ends WHERE id = ?', end))
      throw new Stop(404, 'There is no such place');
  const id = randomUUID();
  const platform = body['platform'] ? text(body['platform'], 'platform') : null;
  const airtable = db.one(
    "SELECT 1 FROM ends WHERE kind = 'airtable' AND id IN (SELECT value FROM json_each(?))",
    JSON.stringify([source, ...promise.to.map((d) => d.end)]),
  );
  db.run(
    'INSERT INTO flows (id, name, platform, platform_flow, source, promise, keep, targets, every_ms, follow_from, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    text(body['name'], 'name', 120),
    platform,
    platform ? text(body['platformFlow'], 'flow') : null,
    source,
    JSON.stringify({ ...promise, acceptedAt: now }),
    JSON.stringify(
      Array.isArray(body['keep'])
        ? body['keep'].filter((k) => typeof k === 'string').slice(0, 20)
        : [],
    ),
    JSON.stringify(body['targets'] ?? {}),
    airtable ? 60 * 60_000 : 60_000,
    now - Math.min(Number(body['backDays'] ?? 14), 30) * DAY,
    now,
  );
  store.note(p.name, 'accepted the promise and started following', id);
  return id;
}

async function flowRead(
  s: Service,
  store: ClientStore,
  client: { zone: string },
  [id, what, item]: string[],
  query: URLSearchParams,
): Promise<Outcome> {
  const { db } = store;
  const now = s.watcher.ask.now();
  const flow = found(() => flowOf(store, id ?? ''));
  const promise = JSON.parse(flow.promise) as Promise_;
  const versions = versionsOf(store, flow.id);
  const map = versions.at(-1)?.map;
  const targets = JSON.parse(flow.targets) as Record<string, string>;
  const steps =
    map?.steps.map((x) => ({
      id: x.id,
      name: x.name,
      app: x.app,
      action: x.action,
      off: x.disabled,
    })) ?? [];

  const way = wayOf(map, targets);
  if (!what) {
    const until = Number(query.get('until') ?? now);
    const from = Number(query.get('from') ?? until - WEEK);
    const incidents = db.all<{
      id: string;
      kind: string;
      headline: string;
      because: string;
      loss: string;
      opened: number;
      first_at: number;
      closed: number | null;
      how_closed: string | null;
      verdict: string | null;
      records: number;
    }>(
      'SELECT id, kind, headline, because, loss, opened, first_at, closed, how_closed, verdict, (SELECT count(*) FROM incident_records WHERE incident = incidents.id) AS records FROM incidents WHERE flow = ? AND (closed IS NULL OR closed > ?) ORDER BY closed IS NOT NULL, first_at DESC LIMIT 60',
      flow.id,
      from,
    );
    const sight = db.one<{ through: number | null }>(
      'SELECT min(read_through) AS through FROM sights WHERE flow = ?',
      flow.id,
    );
    const traces = db
      .all<{ trace: string }>(
        'SELECT trace FROM runs WHERE flow = ? ORDER BY started DESC LIMIT 20',
        flow.id,
      )
      .map((r) => JSON.parse(r.trace) as RunTrace);
    const view = seeing({
      promise,
      sights: sightsOf(store, flow.id, promise),
      sourceRead:
        (db.one<{ r: number }>(
          'SELECT read_through AS r FROM sights WHERE flow = ? AND end = ?',
          flow.id,
          flow.source,
        )?.r ?? 0) > 0,
      traces,
      ...(map ? { map } : {}),
      targets,
      now,
    });
    return {
      body: {
        id: flow.id,
        name: flow.name,
        promise,
        sentence: sentence(promise),
        steps,
        targets,
        paused: flow.paused === 1,
        limits: flow.limits,
        looked: sight?.through ?? null,
        now,
        from,
        until,
        ends: Object.fromEntries(
          [flow.source, ...promise.to.map((d) => d.end)].map((e) => [
            e,
            db.one<{ name: string; kind: string }>('SELECT name, kind FROM ends WHERE id = ?', e)!,
          ]),
        ),
        incidents: incidents.map((i) => ({
          ...i,
          loss: undefined,
          step: (JSON.parse(i.loss) as Partial<Loss>).step ?? null,
          state: (JSON.parse(i.loss) as Partial<Loss>).state ?? null,
          still: stillBroken(versions, i),
          mend: i.kind === 'loss' ? mendOf(i.loss, promise, map) : null,
        })),
        seeing: view,
        normal: readiness(normalOf(store, flow.id, now)),
        ask: db.all(
          "SELECT p.record, p.end, p.arrival, p.confidence FROM pairs p JOIN departures d ON d.flow = p.flow AND d.id = p.record WHERE p.flow = ? AND p.verdict = ? AND d.state = 'cant-tell' LIMIT 50",
          flow.id,
          'ask',
        ),
        stream: stream(
          store,
          flow.id,
          from,
          until,
          way.length > 0 ? way : steps.map((x) => x.id),
          promise,
        ),
        way,
      },
    };
  }
  if (what === 'records') {
    const state = query.get('state');
    const rows = db.all<DepartureRow>(
      `SELECT id, key, at, cells, parts, again, state, legs FROM departures WHERE flow = ? AND at BETWEEN ? AND ? ${state ? 'AND state = ?' : ''} ORDER BY at DESC LIMIT 200`,
      ...[
        flow.id,
        Number(query.get('from') ?? 0),
        Number(query.get('until') ?? now),
        ...(state ? [state] : []),
      ],
    );
    return {
      body: rows.map((r) => ({ id: r.id, at: r.at, state: r.state, label: labelOf(r, promise) })),
    };
  }
  if (what === 'record' && item) {
    const row = db.one<DepartureRow>(
      'SELECT id, key, at, cells, parts, again, state, legs FROM departures WHERE flow = ? AND id = ?',
      flow.id,
      item,
    );
    if (!row) throw new Stop(404, 'There is no such record');
    const runs = row.key
      ? db
          .all<{ trace: string }>(
            'SELECT r.trace FROM run_keys k JOIN runs r ON r.flow = k.flow AND r.id = k.run WHERE k.flow = ? AND k.key = ? ORDER BY r.started',
            flow.id,
            row.key,
          )
          .map((r) => JSON.parse(r.trace) as RunTrace)
      : [];
    const index = new RunIndex(runs, keyFieldsOf(promise));
    const d = toDeparture(row);
    const trail = trailOf(index.find(d), d.key);
    const trace = runs.find((r) => r.id === trail.run);
    const g = map ? graphOf(map) : undefined;
    const legs = JSON.parse(row.legs ?? '[]') as { end: string; state: string }[];
    const sends = db.all(
      'SELECT end, state, left_at, done_at, note FROM sends WHERE record = ? ORDER BY rowid',
      row.id,
    );
    const beside = (sign: '<' | '>', order: 'DESC' | 'ASC'): string | null =>
      db.one<{ id: string }>(
        `SELECT id FROM departures WHERE flow = ? AND state IN ('missing', 'late', 'doubled', 'changed', 'cant-tell') AND at ${sign} ? ORDER BY at ${order} LIMIT 1`,
        flow.id,
        row.at,
      )?.id ?? null;
    return {
      body: {
        id: row.id,
        at: row.at,
        state: row.state,
        label: labelOf(row, promise),
        promise,
        steps,
        sends,
        fields: Object.entries(d.cells)
          .filter(([k]) => !k.includes('~'))
          .map(([name, c]) => ({ name, kind: c.k, value: c.v ?? null })),
        legs: legs.map((l) => ({
          ...l,
          noun: promise.to.find((t) => t.end === l.end)?.noun.one,
          stop: g ? stopOf(trail, trace, targets[l.end], g) : { how: 'no-detail' },
        })),
        run: trace
          ? {
              id: trace.id,
              at: trace.startedAt,
              status: trace.status,
              version: trace.version ?? null,
            }
          : null,
        runs: trail.runs,
        cause: causeFor(db, flow.id, row.id),
        visits: trail.visits.map((v) => ({
          step: v.step,
          at: v.at,
          ms: v.ms,
          outs: v.outs,
          fields: Object.entries(v.items[0]?.cells ?? {})
            .slice(0, 40)
            .map(([name, c]) => ({
              name,
              kind: c.k,
              value: c.v ?? null,
              same:
                Object.entries(d.cells).find(([, x]) => x.p === c.p && c.k !== 'empty')?.[0] ??
                null,
            })),
          refusal: v.items.find((i) => i.refusal)?.refusal ?? null,
        })),
        incident:
          db.one<{ incident: string }>(
            'SELECT incident FROM incident_records JOIN incidents ON incidents.id = incident WHERE record = ? AND flow = ? ORDER BY closed IS NOT NULL LIMIT 1',
            row.id,
            flow.id,
          )?.incident ?? null,
        before: beside('<', 'DESC'),
        after: beside('>', 'ASC'),
      },
    };
  }
  if (what === 'incident' && item) {
    const i = db.one<{
      id: string;
      kind: string;
      headline: string;
      because: string;
      loss: string;
      opened: number;
      first_at: number;
      told_at: number | null;
      closed: number | null;
      how_closed: string | null;
      verdict: string | null;
    }>('SELECT * FROM incidents WHERE id = ? AND flow = ?', item, flow.id);
    if (!i) throw new Stop(404, 'There is no such incident');
    const loss = JSON.parse(i.loss) as Partial<Loss>;
    const names = { promise, step: (x: string) => steps.find((y) => y.id === x)?.name ?? x };
    const records = db.all<DepartureRow>(
      'SELECT d.id, d.key, d.at, d.cells, d.parts, d.again, d.state, d.legs FROM incident_records r JOIN departures d ON d.id = r.record AND d.flow = ? WHERE r.incident = ? ORDER BY d.at LIMIT 2000',
      flow.id,
      i.id,
    );
    return {
      body: {
        ...i,
        loss: undefined,
        state: loss.state ?? null,
        step: loss.step ?? null,
        causes: loss.causes ?? [],
        mend: loss.causes?.[0] ? mend(loss.causes[0], names, loss.culprit?.changes[0]) : null,
        still: stillBroken(versions, i),
        ends: loss.ends ?? [],
        inCommon: (loss.shared ?? []).slice(0, 4).map((x) => ({ ...x, words: inCommon(x, names) })),
        culprit: loss.culprit
          ? {
              at: loss.culprit.at,
              gap: gapWords(loss.culprit.gapMs),
              changes: loss.culprit.changes.slice(0, 6),
            }
          : null,
        records: records.map((r) => ({
          id: r.id,
          at: r.at,
          state: r.state,
          label: labelOf(r, promise),
          legs: JSON.parse(r.legs ?? '[]') as unknown,
        })),
        replays: db.all(
          'SELECT id, asked_by, asked, state, note, ended FROM replays WHERE incident = ? ORDER BY asked DESC',
          i.id,
        ),
        steps,
        way: way.slice(0, 7).map((id) => steps.find((x) => x.id === id)!),
        promise,
        zone: client.zone,
      },
    };
  }
  if (what === 'replay' && item) {
    const r = db.one<{ id: string }>(
      'SELECT id, asked_by, asked, state, note, ended FROM replays WHERE id = ? AND flow = ?',
      item,
      flow.id,
    );
    if (!r) throw new Stop(404, 'There is no such thing');
    return {
      body: {
        ...r,
        sends: db.all(
          'SELECT record, end, state, attempts, note, left_at, done_at FROM sends WHERE replay = ? ORDER BY rowid',
          item,
        ),
      },
    };
  }
  if (what === 'map') {
    if (!map) throw new Stop(404, 'The workflow of this flow isn’t known');
    return { body: { map } };
  }
  if (what === 'handover') {
    if (!map) throw new Stop(404, 'The workflow of this flow isn’t known');
    const findings = xray(map);
    return {
      body: {
        findings,
        page: handover(map, findings),
        versions: versions.map((v) => ({ id: v.id, at: v.at })),
      },
    };
  }
  throw new Stop(404, 'There is nothing at this address');
}

const found = <T>(work: () => T): T => {
  try {
    return work();
  } catch {
    throw new Stop(404, 'There is no such flow');
  }
};

/** A readable name for a record, when a kept field allows it. Otherwise its time has to do. */
function labelOf(r: Pick<DepartureRow, 'cells'>, promise: Promise_): string | null {
  const cells = JSON.parse(r.cells) as Record<string, { v?: string }>;
  const id = promise.to.find((d) => d.identity)?.identity?.from;
  return (id && cells[id]?.v) || null;
}

interface StreamRow {
  readonly id: string;
  readonly at: number;
  readonly state: string | null;
  readonly legs: string | null;
}

/** The steps between the start and the promised ends, in order. Side branches are left out. */
function wayOf(map: FlowMap | undefined, targets: Readonly<Record<string, string>>): string[] {
  if (!map) return [];
  const g = graphOf(map);
  const on = new Set(
    Object.values(targets).flatMap((t) => [t, ...upstream(g, t).map((x) => x.id)]),
  );
  return map.steps
    .filter((x) => on.has(x.id) && !x.disabled)
    .sort((a, b) => (g.depth.get(a.id) ?? 0) - (g.depth.get(b.id) ?? 0))
    .map((x) => x.id);
}

/**
 * What the drawing needs. Up to 3,000 records one by one. Beyond that the
 * landed ones are counted per slice of time, and every other one stays itself.
 */
function stream(
  store: ClientStore,
  flow: string,
  from: number,
  until: number,
  steps: readonly string[],
  promise: Promise_,
): unknown {
  const { db } = store;
  const place = new Map(steps.map((x, i) => [x, i]));
  const where = new Map<string, number>();
  for (const i of db.all<{ loss: string; record: string }>(
    "SELECT i.loss, r.record FROM incidents i JOIN incident_records r ON r.incident = i.id WHERE i.flow = ? AND i.kind = 'loss' AND (i.closed IS NULL OR i.closed > ?)",
    flow,
    from,
  )) {
    const step = /"step":"((?:[^"\\]|\\.)*)"/.exec(i.loss)?.[1];
    if (step !== undefined) where.set(i.record, place.get(JSON.parse(`"${step}"`) as string) ?? -1);
  }
  const total = db.one<{ n: number }>(
    "SELECT count(*) AS n FROM departures WHERE flow = ? AND at BETWEEN ? AND ? AND COALESCE(state, '') != 'not-promised'",
    flow,
    from,
    until,
  )!.n;
  const row = (r: StreamRow): unknown[] => [
    r.id,
    r.at,
    r.state ?? 'on-way',
    where.get(r.id) ?? -1,
    Math.max(0, ...[...(r.legs ?? '').matchAll(/"tookMs":(\d+)/g)].map((m) => Number(m[1]))),
    ...(r.state === 'landed' ? [] : [nameFor(r.id)]),
  ];
  const nameFor = (id: string): string | null =>
    labelOf(
      db.one<{ cells: string }>(
        'SELECT cells FROM departures WHERE flow = ? AND id = ?',
        flow,
        id,
      )!,
      promise,
    );
  if (total <= 3_000) {
    return {
      total,
      each: db
        .all<StreamRow>(
          "SELECT id, at, state, legs FROM departures WHERE flow = ? AND at BETWEEN ? AND ? AND COALESCE(state, '') != 'not-promised' ORDER BY at",
          flow,
          from,
          until,
        )
        .map(row),
      slices: null,
    };
  }
  const width = (until - from) / 400;
  const slices = new Array<number>(400).fill(0);
  for (const s of db.all<{ slot: number; n: number }>(
    "SELECT CAST((at - ?) / ? AS INTEGER) AS slot, count(*) AS n FROM departures WHERE flow = ? AND at BETWEEN ? AND ? AND state = 'landed' GROUP BY slot",
    from,
    width,
    flow,
    from,
    until,
  ))
    slices[Math.min(399, s.slot)]! += s.n;
  // The index alone tells which ones are odd. Only their rows are then read, one by one.
  const odd = db
    .all<{ id: string }>(
      "SELECT id FROM departures INDEXED BY departures_at WHERE flow = ? AND at BETWEEN ? AND ? AND (state IS NULL OR state NOT IN ('landed', 'not-promised')) ORDER BY at LIMIT 3000",
      flow,
      from,
      until,
    )
    .map(({ id }) =>
      db.one<StreamRow>(
        'SELECT id, at, state, legs FROM departures WHERE flow = ? AND id = ?',
        flow,
        id,
      )!,
    );
  return { total, each: odd.map(row), slices };
}

async function flowAction(
  s: Service,
  store: ClientStore,
  p: Person,
  client: { may_send: number },
  [id, what, item]: string[],
  { method, body }: Call,
): Promise<Outcome> {
  const { db } = store;
  const now = s.watcher.ask.now();
  const flow = found(() => flowOf(store, id ?? ''));
  const name = `${method} ${what ?? ''}`;
  const maySend = (): void => {
    if (client.may_send !== 1)
      throw new Stop(
        403,
        'You can look at this flow. Putting records back needs another permission',
      );
  };
  switch (name) {
    case 'DELETE ':
      db.run('DELETE FROM run_keys WHERE flow = ?', flow.id);
      db.run('DELETE FROM flows WHERE id = ?', flow.id);
      store.note(p.name, `stopped following “${flow.name}” and removed its records`);
      return { body: { ok: true } };
    case 'PATCH ': {
      if (body['promise']) {
        const promise = goodPromise(body['promise']);
        const before = JSON.parse(flow.promise) as Promise_;
        if (promise.to.map((d) => d.end).join() !== before.to.map((d) => d.end).join())
          throw new Stop(400, 'The places can’t be changed here. Add a new flow for that');
        db.write(() => {
          db.run(
            'UPDATE flows SET promise = ? WHERE id = ?',
            JSON.stringify({ ...promise, acceptedAt: now }),
            flow.id,
          );
          db.run('UPDATE departures SET state = NULL, open = 1 WHERE flow = ?', flow.id);
        });
        store.note(p.name, 'changed the promise', flow.id);
      }
      if (typeof body['paused'] === 'boolean') {
        db.run('UPDATE flows SET paused = ? WHERE id = ?', body['paused'] ? 1 : 0, flow.id);
        store.note(p.name, body['paused'] ? 'paused following' : 'went on following', flow.id);
      }
      return { body: { ok: true } };
    }
    case 'POST look':
      return { body: await checked(() => look(store, flow.id, s.watcher)) };
    case 'POST verdict': {
      const asked = body['verdict'];
      const verdict = asked === 'false-alarm' || asked === 'mended' ? asked : 'accepted';
      const n = db.run(
        'UPDATE incidents SET verdict = ?, closed = COALESCE(closed, ?), how_closed = COALESCE(how_closed, ?) WHERE id = ? AND flow = ?',
        verdict,
        now,
        verdict === 'false-alarm' ? 'false alarm' : 'left as it is',
        item ?? '',
        flow.id,
      );
      if (n === 0) throw new Stop(404, 'There is no such incident');
      store.note(
        p.name,
        verdict === 'false-alarm'
          ? 'marked an incident as a false alarm'
          : verdict === 'mended'
            ? 'said that the flow is mended'
            : 'decided to leave an incident as it is',
        flow.id,
      );
      return { body: { ok: true } };
    }
    case 'POST pair': {
      const same = body['same'] === true;
      const n = db.run(
        'UPDATE pairs SET verdict = ? WHERE flow = ? AND end = ? AND record = ? AND arrival = ?',
        same ? 'same' : 'different',
        flow.id,
        text(body['end'], 'place'),
        text(body['record'], 'record'),
        text(body['arrival'], 'arrival'),
      );
      if (n === 0) throw new Stop(404, 'There is no such pair');
      if (same)
        db.run(
          "UPDATE pairs SET verdict = 'different' WHERE flow = ? AND end = ? AND arrival = ? AND record != ?",
          flow.id,
          String(body['end']),
          String(body['arrival']),
          String(body['record']),
        );
      db.run(
        'UPDATE departures SET state = NULL, open = 1 WHERE flow = ? AND id = ?',
        flow.id,
        String(body['record']),
      );
      return { body: { ok: true } };
    }
    case 'POST values': {
      // Readable values are fetched for this one look, and the look is on record.
      const { readValues } = await import('./values.ts');
      store.note(p.name, 'read the values of one record', flow.id);
      return {
        body: await checked(() => readValues(store, flow, text(item, 'record'), s.watcher)),
      };
    }
    case 'POST settle': {
      // A person looked at the far end and says whether it is there.
      maySend();
      const there = body['there'] === true;
      db.run(
        "UPDATE made SET state = ? WHERE key IN (SELECT key FROM sends WHERE state = 'unsure' AND record = ? AND end = ?)",
        there ? 'was-there' : 'failed',
        text(body['record'], 'record'),
        text(body['end'], 'place'),
      );
      const n = db.run(
        "UPDATE sends SET state = ?, note = ? WHERE state = 'unsure' AND record = ? AND end = ? AND replay IN (SELECT id FROM replays WHERE flow = ?)",
        there ? 'was-there' : 'failed',
        `${p.name} looked: ${there ? 'it is there' : 'it isn’t there'}`,
        text(body['record'], 'record'),
        text(body['end'], 'place'),
        flow.id,
      );
      if (n === 0) throw new Stop(404, 'There is nothing to settle');
      store.note(
        p.name,
        there
          ? 'found one that nobody was sure about'
          : 'said that one isn’t there, so it may be made again',
        flow.id,
      );
      return { body: { ok: true } };
    }
    case 'POST rehearse':
      maySend();
      return {
        body: await checked(() =>
          rehearse(store, flow.id, list(body['records'], 'records', 200), s.watcher),
        ),
      };
    case 'POST approve': {
      maySend();
      const incident = typeof body['incident'] === 'string' ? body['incident'] : null;
      const replay = await checked(() =>
        approve(
          store,
          flow.id,
          incident,
          list(body['records'], 'records', 2_000),
          p.name,
          s.watcher,
          (body['seen'] ?? undefined) as Record<string, string> | undefined,
        ),
      );
      const job = carryOn(store, replay, s.watcher)
        .then(() => look(store, flow.id, s.watcher))
        .then(() => undefined)
        .catch((e: unknown) => {
          db.run(
            "UPDATE replays SET note = ? WHERE id = ? AND state IN ('first', 'rest')",
            'It was interrupted and will carry on by itself',
            replay,
          );
          console.error(
            `replay ${replay} was interrupted: ${e instanceof Trouble ? e.message : (e as Error).name}`,
          );
        });
      s.jobs.add(job);
      void job.finally(() => s.jobs.delete(job));
      return { body: { replay } };
    }
    default:
      throw new Stop(404, 'There is nothing at this address');
  }
}
