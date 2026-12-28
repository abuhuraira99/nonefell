import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import type { Printer } from '@nonefell/engine';
import { Vault } from './vault.ts';

export type Row = Record<string, SQLInputValue>;

/** A thin layer over node:sqlite that keeps prepared statements. */
export class Db {
  readonly raw: DatabaseSync;
  private readonly known = new Map<string, StatementSync>();
  constructor(file: string, schema: readonly string[]) {
    this.raw = new DatabaseSync(file);
    this.raw.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON; PRAGMA cache_size = -32000;',
    );
    const at = Number(
      (this.raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    );
    schema.slice(at).forEach((step, i) => {
      this.write(() => {
        this.raw.exec(step);
        this.raw.exec(`PRAGMA user_version = ${at + i + 1}`);
      });
    });
  }
  private statement(sql: string): StatementSync {
    let s = this.known.get(sql);
    if (!s) this.known.set(sql, (s = this.raw.prepare(sql)));
    return s;
  }
  all<T = Row>(sql: string, ...values: SQLInputValue[]): T[] {
    return this.statement(sql).all(...values) as T[];
  }
  one<T = Row>(sql: string, ...values: SQLInputValue[]): T | undefined {
    return this.statement(sql).get(...values) as T | undefined;
  }
  run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.statement(sql).run(...values).changes);
  }
  /** All or nothing. Safe to nest. */
  private depth = 0;
  write<T>(work: () => T): T {
    if (this.depth > 0) return work();
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth += 1;
    try {
      const result = work();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    } finally {
      this.depth -= 1;
    }
  }
  close(): void {
    this.raw.close();
  }
}

/** People, sessions and the list of clients. No record of any client is in here. */
const DESK: readonly string[] = [
  `CREATE TABLE people (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT, role TEXT NOT NULL CHECK (role IN ('owner', 'member', 'reader')), created INTEGER NOT NULL);
   CREATE TABLE sessions (token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, until INTEGER NOT NULL);
   CREATE TABLE invites (token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, until INTEGER NOT NULL);
   CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, zone TEXT NOT NULL, created INTEGER NOT NULL);
   CREATE TABLE access (person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, client TEXT NOT NULL REFERENCES clients ON DELETE CASCADE, may_send INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (person, client));
   CREATE TABLE care (client TEXT PRIMARY KEY REFERENCES clients ON DELETE CASCADE, muted INTEGER NOT NULL DEFAULT 0, ways TEXT);
   CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE beats (at INTEGER PRIMARY KEY, ms INTEGER NOT NULL, flows INTEGER NOT NULL, trouble INTEGER NOT NULL);`,
];

const CLIENT: readonly string[] = [
  `CREATE TABLE ends (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, settings TEXT NOT NULL, created INTEGER NOT NULL);
   CREATE TABLE platforms (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, settings TEXT NOT NULL, created INTEGER NOT NULL);
   CREATE TABLE flows (id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT REFERENCES platforms, platform_flow TEXT, source TEXT NOT NULL REFERENCES ends, promise TEXT NOT NULL, draft TEXT, keep TEXT NOT NULL DEFAULT '[]', targets TEXT NOT NULL DEFAULT '{}', every_ms INTEGER NOT NULL DEFAULT 60000, next_at INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0, follow_from INTEGER NOT NULL, limits TEXT, created INTEGER NOT NULL);
   CREATE TABLE sights (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, end TEXT NOT NULL, cursor TEXT, since INTEGER NOT NULL DEFAULT 0, read_through INTEGER NOT NULL DEFAULT 0, holes TEXT NOT NULL DEFAULT '[]', clouded TEXT, trouble TEXT, trouble_since INTEGER, retry_at INTEGER, asked INTEGER, PRIMARY KEY (flow, end));
   CREATE TABLE departures (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, id TEXT NOT NULL, key TEXT, at INTEGER NOT NULL, cells TEXT NOT NULL, parts INTEGER, again TEXT, due INTEGER, state TEXT, legs TEXT, judged INTEGER, open INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (flow, id)) WITHOUT ROWID;
   CREATE INDEX departures_key ON departures (flow, key);
   CREATE INDEX departures_at ON departures (flow, at, state);
   CREATE INDEX departures_open ON departures (flow, at) WHERE open = 1;
   CREATE INDEX departures_bad ON departures (flow, state, at) WHERE state IN ('late', 'missing', 'doubled', 'changed', 'cant-tell');
   CREATE TABLE record_keys (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, field TEXT NOT NULL, key TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (flow, field, key, id)) WITHOUT ROWID;
   CREATE TABLE arrivals (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, end TEXT NOT NULL, id TEXT NOT NULL, key TEXT, at INTEGER NOT NULL, cells TEXT NOT NULL, gone_at INTEGER, record TEXT, PRIMARY KEY (flow, end, id)) WITHOUT ROWID;
   CREATE INDEX arrivals_key ON arrivals (flow, end, key);
   CREATE INDEX arrivals_free ON arrivals (flow, end, at) WHERE record IS NULL;
   CREATE INDEX arrivals_owner ON arrivals (flow, end, record) WHERE record IS NOT NULL;
   CREATE TABLE runs (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, id TEXT NOT NULL, version TEXT, started INTEGER NOT NULL, status TEXT NOT NULL, trace TEXT NOT NULL, PRIMARY KEY (flow, id)) WITHOUT ROWID;
   CREATE INDEX runs_started ON runs (flow, started);
   CREATE TABLE run_keys (flow TEXT NOT NULL, key TEXT NOT NULL, run TEXT NOT NULL, PRIMARY KEY (flow, key, run)) WITHOUT ROWID;
   CREATE TABLE versions (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, id TEXT NOT NULL, at INTEGER NOT NULL, file TEXT NOT NULL, PRIMARY KEY (flow, id));
   CREATE TABLE incidents (id TEXT PRIMARY KEY, flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, kind TEXT NOT NULL, signature TEXT NOT NULL, headline TEXT NOT NULL, because TEXT NOT NULL, loss TEXT NOT NULL, opened INTEGER NOT NULL, first_at INTEGER NOT NULL, looks INTEGER NOT NULL DEFAULT 1, told_at INTEGER, closed INTEGER, how_closed TEXT, verdict TEXT);
   CREATE INDEX incidents_open ON incidents (flow) WHERE closed IS NULL;
   CREATE TABLE incident_records (incident TEXT NOT NULL REFERENCES incidents ON DELETE CASCADE, record TEXT NOT NULL, PRIMARY KEY (incident, record)) WITHOUT ROWID;
   CREATE TABLE replays (id TEXT PRIMARY KEY, flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, incident TEXT, asked_by TEXT NOT NULL, asked INTEGER NOT NULL, state TEXT NOT NULL, note TEXT, ended INTEGER);
   CREATE TABLE sends (seen TEXT, id TEXT PRIMARY KEY, replay TEXT NOT NULL REFERENCES replays ON DELETE CASCADE, record TEXT NOT NULL, end TEXT NOT NULL, step TEXT NOT NULL, place INTEGER NOT NULL, way TEXT NOT NULL, key TEXT NOT NULL, state TEXT NOT NULL, left_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0, note TEXT, answer TEXT, done_at INTEGER);
   CREATE UNIQUE INDEX sends_once ON sends (key) WHERE state NOT IN ('failed', 'refused');
   CREATE TABLE pairs (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, record TEXT NOT NULL, end TEXT NOT NULL, arrival TEXT NOT NULL, verdict TEXT NOT NULL CHECK (verdict IN ('ask', 'same', 'different')), confidence REAL NOT NULL, PRIMARY KEY (flow, end, record, arrival));
   CREATE TABLE inbox (end TEXT NOT NULL REFERENCES ends ON DELETE CASCADE, id TEXT NOT NULL, at INTEGER NOT NULL, got INTEGER NOT NULL, row TEXT NOT NULL, PRIMARY KEY (end, id)) WITHOUT ROWID;
   CREATE INDEX inbox_got ON inbox (end, got);
   CREATE TABLE made (key TEXT PRIMARY KEY, state TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
   CREATE TABLE days (flow TEXT NOT NULL REFERENCES flows ON DELETE CASCADE, day TEXT NOT NULL, followed INTEGER NOT NULL DEFAULT 0, landed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (flow, day)) WITHOUT ROWID;
   CREATE TABLE shares (token TEXT PRIMARY KEY, month TEXT NOT NULL, created INTEGER NOT NULL, until INTEGER NOT NULL);
   CREATE TABLE journal (n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who TEXT NOT NULL, did TEXT NOT NULL, flow TEXT);
   CREATE TRIGGER journal_kept BEFORE UPDATE ON journal BEGIN SELECT RAISE(ABORT, 'The journal is not changed'); END;`,
];

/** Everything belonging to one client: its own file, its own keys. */
export class ClientStore {
  readonly id: string;
  readonly db: Db;
  readonly print: Printer;
  readonly zone: string;
  private readonly vault: Vault;
  private readonly salt: string;
  constructor(id: string, salt: string, zone: string, file: string, vault: Vault) {
    this.id = id;
    this.zone = zone;
    this.salt = salt;
    this.vault = vault;
    this.db = new Db(file, CLIENT);
    this.print = vault.printer(id, salt);
  }
  lock(value: unknown): string {
    return this.vault.lock(this.id, this.salt, value);
  }
  unlock<T>(text: string): T {
    return this.vault.unlock<T>(this.id, this.salt, text);
  }
  sendKey(...parts: string[]): string {
    return this.vault.sendKey(this.id, this.salt, parts);
  }
  note(who: string, did: string, flow?: string): void {
    this.db.run(
      'INSERT INTO journal (at, who, did, flow) VALUES (?, ?, ?, ?)',
      Date.now(),
      who,
      did,
      flow ?? null,
    );
  }
}

export class Stores {
  readonly desk: Db;
  readonly vault: Vault;
  private readonly folder: string;
  private readonly open = new Map<string, ClientStore>();
  constructor(folder: string, vault?: Vault) {
    this.folder = folder;
    mkdirSync(join(folder, 'clients'), { recursive: true });
    this.vault = vault ?? Vault.open(join(folder, 'master.key'));
    this.desk = new Db(join(folder, 'desk.db'), DESK);
  }
  private file(id: string): string {
    if (!/^[\w-]{8,64}$/.test(id)) throw new Error('Not a client');
    return join(this.folder, 'clients', `${id}.db`);
  }
  addClient(name: string, zone: string): string {
    const id = randomUUID();
    this.desk.run(
      'INSERT INTO clients (id, name, salt, zone, created) VALUES (?, ?, ?, ?, ?)',
      id,
      name,
      randomBytes(16).toString('hex'),
      zone,
      Date.now(),
    );
    return id;
  }
  client(id: string): ClientStore {
    const known = this.open.get(id);
    if (known) return known;
    const row = this.desk.one<{ salt: string; zone: string }>(
      'SELECT salt, zone FROM clients WHERE id = ?',
      id,
    );
    if (!row) throw new Error('Not a client');
    const made = new ClientStore(id, row.salt, row.zone, this.file(id), this.vault);
    this.open.set(id, made);
    return made;
  }
  clients(): { id: string; name: string; zone: string; created: number }[] {
    return this.desk.all('SELECT id, name, zone, created FROM clients ORDER BY name');
  }
  /** Deletes the file and the salt. Without the salt, a forgotten copy of the file can't be unlocked. */
  removeClient(id: string): void {
    this.open.get(id)?.db.close();
    this.open.delete(id);
    this.desk.run('DELETE FROM clients WHERE id = ?', id);
    for (const end of ['', '-wal', '-shm']) {
      const file = `${this.file(id)}${end}`;
      if (existsSync(file)) rmSync(file);
    }
  }
  close(): void {
    for (const c of this.open.values()) c.db.close();
    this.open.clear();
    this.desk.close();
  }
}
