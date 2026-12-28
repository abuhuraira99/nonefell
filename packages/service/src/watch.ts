import { randomUUID } from 'node:crypto';
import {
  arrival,
  because,
  departure,
  explain,
  fits,
  follow,
  groupBy,
  headline,
  IN_THE_FLOW,
  learn,
  overall,
  readiness,
  RunIndex,
  sourceName,
  tooQuiet,
  unchangedSince,
  unsettled,
  type Arrival,
  type Cells,
  type Departure,
  type Destination,
  type FieldPair,
  type Judgement,
  type Leg,
  type LegState,
  type Loss,
  type Promise_,
  type RunTrace,
  type SeenRow,
  type Sight,
  type VersionedMap,
} from '@nonefell/engine';
import { PLATFORMS, Trouble, type Ask, type End, type Settings } from '@nonefell/connectors';
import { readFlow, type FlowMap } from '@nonefell/flowmap';
import type { ClientStore } from './store.ts';
import { digest } from './vault.ts';

const MIN = 60_000;
const DAY = 86_400_000;
/** How many records are judged in one go. */
const BATCH = 4_000;
/** Two clocks differ, and a slow save is dated when it began. So the last ten minutes are read again. */
const OVERLAP = 10 * MIN;
const BAD: ReadonlySet<string> = new Set(['missing', 'late', 'doubled', 'changed']);

export interface FlowRow {
  readonly id: string;
  readonly name: string;
  readonly platform: string | null;
  readonly platform_flow: string | null;
  readonly source: string;
  readonly promise: string;
  readonly keep: string;
  readonly targets: string;
  readonly every_ms: number;
  readonly next_at: number;
  readonly paused: number;
  readonly follow_from: number;
  readonly limits: string | null;
}

interface SightRow {
  end: string;
  cursor: string | null;
  since: number;
  read_through: number;
  holes: string;
  clouded: string | null;
  trouble: string | null;
  trouble_since: number | null;
  retry_at: number | null;
  asked: number | null;
}

export interface Watcher {
  readonly ends: ReadonlyMap<string, End>;
  readonly ask: Ask;
  readonly wait?: (ms: number) => Promise<void>;
}

export interface Looked {
  readonly read: number;
  readonly judged: number;
  readonly opened: readonly string[];
  readonly closed: readonly string[];
  readonly trouble: readonly string[];
}

export const flowOf = (store: ClientStore, id: string): FlowRow => {
  const row = store.db.one<FlowRow>('SELECT * FROM flows WHERE id = ?', id);
  if (!row) throw new Error('Not a flow');
  return row;
};

export function endOf(
  store: ClientStore,
  ends: ReadonlyMap<string, End>,
  id: string,
): { connector: End; settings: Settings; name: string } {
  const row = store.db.one<{ kind: string; settings: string; name: string }>(
    'SELECT kind, settings, name FROM ends WHERE id = ?',
    id,
  );
  const connector = row ? ends.get(row.kind) : undefined;
  if (!row || !connector) throw new Error('Not a connected place');
  return { connector, settings: store.unlock<Settings>(row.settings), name: row.name };
}

/** One look at one flow: read both ends and the runs, judge what is open, and explain what is wrong. */
export async function look(store: ClientStore, flowId: string, w: Watcher): Promise<Looked> {
  const flow = flowOf(store, flowId);
  const promise = JSON.parse(flow.promise) as Promise_;
  const keep = new Set(JSON.parse(flow.keep) as string[]);
  const trouble: string[] = [];
  let read = 0;
  read += await readEnd(store, flow, flow.source, w, trouble, (rows) =>
    saveDepartures(store, flow, promise, rows, keep, w.ask.now()),
  );
  for (const d of promise.to)
    read += await readEnd(store, flow, d.end, w, trouble, (rows, renamed) =>
      saveArrivals(store, flow, promise, d.end, rows, keep, renamed),
    );
  await readRuns(store, flow, w, keep, trouble);
  const now = w.ask.now();
  const judged = judgeOpen(store, flow, promise, now);
  const { opened, closed } = explainLosses(store, flow, promise, now, trouble);
  return { read, judged, opened, closed, trouble };
}

async function readEnd(
  store: ClientStore,
  flow: FlowRow,
  end: string,
  w: Watcher,
  trouble: string[],
  save: (rows: readonly SeenRow[], renamed: Map<string, string>) => number,
): Promise<number> {
  const { db } = store;
  const now = w.ask.now();
  db.run(
    'INSERT INTO sights (flow, end, since) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    flow.id,
    end,
    flow.follow_from,
  );
  const s = db.one<SightRow>('SELECT * FROM sights WHERE flow = ? AND end = ?', flow.id, end)!;
  if (s.retry_at !== null && s.retry_at > now) return 0;
  const { connector, settings, name } = endOf(store, w.ends, end);
  let read = 0;
  try {
    if (connector.id === 'inbox') {
      const rows = db.all<{ id: string; at: number; got: number; row: string }>(
        'SELECT id, at, got, row FROM inbox WHERE end = ? AND got > ? ORDER BY got LIMIT 20000',
        end,
        Number(s.cursor ?? 0),
      );
      db.write(() => {
        read = save(
          rows.map((r) => ({ id: r.id, at: r.at, row: JSON.parse(r.row) as unknown })),
          new Map(),
        );
        const got = rows.at(-1)?.got ?? Number(s.cursor ?? 0);
        db.run(
          'UPDATE sights SET cursor = ?, read_through = ?, trouble = NULL WHERE flow = ? AND end = ?',
          String(got),
          rows.length === 20_000 ? s.read_through : now,
          flow.id,
          end,
        );
        clearInbox(store, end);
      });
      return read;
    }
    let cursor = s.cursor ?? undefined;
    // A list that was begun earlier only knows what was there when it was begun.
    const asked = cursor ? (s.asked ?? 0) : now;
    const since = Math.max(flow.follow_from, s.since - OVERLAP);
    const everything: string[] = [];
    const renamed = new Map<string, string>();
    // Half a list can't show what is gone.
    let whole = cursor === undefined;
    for (let pages = 0; pages < 60; pages += 1) {
      const page = await connector.list(settings, w.ask, { since, ...(cursor ? { cursor } : {}) });
      whole &&= page.whole === true;
      db.write(() => {
        read += save(page.rows, renamed);
        if (whole) everything.push(...page.rows.map((r) => r.id));
        if (page.cursor)
          db.run(
            'UPDATE sights SET cursor = ?, asked = ? WHERE flow = ? AND end = ?',
            page.cursor,
            asked,
            flow.id,
            end,
          );
        else {
          const through = Math.min(page.readThrough!, asked);
          db.run(
            'UPDATE sights SET cursor = NULL, asked = NULL, since = ?, read_through = ?, retry_at = NULL WHERE flow = ? AND end = ?',
            through,
            through,
            flow.id,
            end,
          );
          if (end !== flow.source) buryLost(store, flow.id, end, renamed, now);
          if (whole && end !== flow.source) markGone(store, flow.id, end, everything, now);
        }
      });
      cursor = page.cursor;
      if (!cursor) break;
    }
    if (s.trouble !== null) {
      // The gap was read afterwards in full, so it isn't a hole. Only say that the view is back.
      db.run(
        'UPDATE sights SET trouble = NULL, trouble_since = NULL WHERE flow = ? AND end = ?',
        flow.id,
        end,
      );
    }
  } catch (error) {
    const known = error instanceof Trouble ? error : null;
    if (!known && !(error instanceof Error && error.name === 'BudgetSpent')) throw error;
    const message = `${name}: ${(error as Error).message}`;
    trouble.push(message);
    db.run(
      'UPDATE sights SET trouble = ?, trouble_since = COALESCE(trouble_since, ?), retry_at = ? WHERE flow = ? AND end = ?',
      message,
      now,
      known?.retryAt ?? now + (known?.kind === 'login' ? 10 * MIN : MIN),
      flow.id,
      end,
    );
  }
  return read;
}

/** An order that is paid later falls under the promise from that moment on, and not from when it came in. */
function edited(
  store: ClientStore,
  flow: string,
  promise: Promise_,
  id: string,
  cells: Cells,
  now: number,
): void {
  const r = store.db.one<{ cells: string; again: string | null; due: number | null }>(
    'SELECT cells, again, due FROM departures WHERE flow = ? AND id = ?',
    flow,
    id,
  )!;
  const before = [JSON.parse(r.cells) as Cells, ...(JSON.parse(r.again ?? '[]') as Cells[])];
  if (r.due !== null || !fits(cells, promise.when) || before.some((c) => fits(c, promise.when)))
    return;
  store.db.run(
    'UPDATE departures SET due = ?, state = NULL, open = 1 WHERE flow = ? AND id = ?',
    now,
    flow,
    id,
  );
}

function saveDepartures(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  rows: readonly SeenRow[],
  keep: ReadonlySet<string>,
  now: number,
): number {
  let fresh = 0;
  const [first, ...rest] = [
    ...new Set(promise.to.flatMap((d) => (d.identity ? [sourceName(d.identity)] : []))),
  ];
  const others = rest.filter((n) => n !== first);
  for (const r of rows) {
    if (r.at < flow.follow_from) continue;
    const d = departure(r, promise, store.print, keep);
    const cells = JSON.stringify(d.cells);
    const known = store.db.one<{ cells: string; again: string | null }>(
      'SELECT cells, again FROM departures WHERE flow = ? AND id = ?',
      flow.id,
      d.id,
    );
    if (known) {
      // The record was edited at its start. Both versions count as true.
      const seen = known.cells === cells || (known.again?.includes(cells) ?? false);
      if (!seen) edited(store, flow.id, promise, d.id, d.cells, now);
      if (!seen)
        store.db.run(
          "UPDATE departures SET again = json_insert(COALESCE(again, '[]'), '$[#]', json(?)) WHERE flow = ? AND id = ? AND COALESCE(json_array_length(again), 0) < 5",
          cells,
          flow.id,
          d.id,
        );
      continue;
    }
    // The same record sent again under a new ID is still one record.
    const twin =
      d.key === null
        ? undefined
        : store.db.one<{ id: string }>(
            'SELECT id FROM departures INDEXED BY departures_key WHERE flow = ? AND key = ?',
            flow.id,
            d.key,
          );
    if (twin) {
      edited(store, flow.id, promise, twin.id, d.cells, now);
      store.db.run(
        "UPDATE departures SET again = json_insert(COALESCE(again, '[]'), '$[#]', json(?)) WHERE flow = ? AND id = ? AND COALESCE(json_array_length(again), 0) < 5",
        cells,
        flow.id,
        twin.id,
      );
      continue;
    }
    store.db.run(
      'INSERT INTO departures (flow, id, key, at, cells, parts) VALUES (?, ?, ?, ?, ?, ?)',
      flow.id,
      d.id,
      d.key,
      d.at,
      cells,
      d.parts ?? null,
    );
    // Some destinations know a record by another field than the first one.
    for (const name of others) {
      const key = d.cells[name]?.p;
      if (key)
        store.db.run(
          'INSERT INTO record_keys (flow, field, key, id) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
          flow.id,
          name,
          key,
          d.id,
        );
    }
    fresh += 1;
  }
  return fresh;
}

/** Judges the record with this ID once more. */
function reopen(
  store: ClientStore,
  flow: string,
  promise: Promise_,
  destination: Destination,
  key: string,
): void {
  if (!destination.identity) return;
  const name = sourceName(destination.identity);
  const primary = promise.to.find((d) => d.identity)!.identity!;
  if (name === sourceName(primary))
    store.db.run(
      'UPDATE departures INDEXED BY departures_key SET state = NULL, open = 1 WHERE flow = ? AND key = ? AND open = 0',
      flow,
      key,
    );
  else
    store.db.run(
      'UPDATE departures SET state = NULL, open = 1 WHERE flow = ? AND id IN (SELECT id FROM record_keys WHERE flow = ? AND field = ? AND key = ?) AND open = 0',
      flow,
      flow,
      name,
      key,
    );
}

/** An ID that was in the list before and is in no row now was removed by someone. That is remembered. */
function buryLost(
  store: ClientStore,
  flow: string,
  end: string,
  renamed: ReadonlyMap<string, string>,
  now: number,
): void {
  const { db } = store;
  for (const [key, row] of renamed) {
    if (
      db.one(
        'SELECT 1 FROM arrivals INDEXED BY arrivals_key WHERE flow = ? AND end = ? AND key = ? AND gone_at IS NULL',
        flow,
        end,
        key,
      )
    )
      continue;
    db.run(
      "INSERT INTO arrivals (flow, end, id, key, at, cells, gone_at) VALUES (?, ?, ?, ?, ?, '{}', ?) ON CONFLICT (flow, end, id) DO UPDATE SET gone_at = excluded.gone_at",
      flow,
      end,
      `${row}|was|${key}`,
      key,
      now,
      now,
    );
  }
}

/** The readable copy goes as soon as every flow that reads this address has seen it. */
function clearInbox(store: ClientStore, end: string): void {
  const { db } = store;
  const readers = db
    .all<{ id: string; source: string; promise: string }>('SELECT id, source, promise FROM flows')
    .filter(
      (f) => f.source === end || (JSON.parse(f.promise) as Promise_).to.some((d) => d.end === end),
    );
  const seen = readers.map((f) =>
    Number(
      db.one<{ cursor: string | null }>(
        'SELECT cursor FROM sights WHERE flow = ? AND end = ?',
        f.id,
        end,
      )?.cursor ?? 0,
    ),
  );
  db.run('DELETE FROM inbox WHERE end = ? AND got <= ?', end, Math.min(...seen));
}

function saveArrivals(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  end: string,
  rows: readonly SeenRow[],
  keep: ReadonlySet<string>,
  /** Rows that carry another ID than before: the old ID, and the row. */
  renamed: Map<string, string>,
): number {
  const { db } = store;
  const destination = promise.to.find((d) => d.end === end)!;
  let fresh = 0;
  for (const r of rows) {
    const a = arrival(r, destination, store.print, keep);
    const cells = JSON.stringify(a.cells);
    const known = db.one<{ cells: string; gone_at: number | null; key: string | null }>(
      'SELECT cells, gone_at, key FROM arrivals WHERE flow = ? AND end = ? AND id = ?',
      flow.id,
      end,
      a.id,
    );
    if (known?.cells === cells && known.gone_at === null) continue;
    if (known && known.key !== null && known.key !== a.key) {
      // In a sheet the rows move up when one is deleted. Whoever owned this row has to be judged again.
      renamed.set(known.key, a.id);
      reopen(store, flow.id, promise, destination, known.key);
      db.run(
        'UPDATE arrivals SET record = NULL WHERE flow = ? AND end = ? AND id = ?',
        flow.id,
        end,
        a.id,
      );
    }
    if (known)
      db.run(
        'UPDATE arrivals SET cells = ?, key = ?, gone_at = NULL WHERE flow = ? AND end = ? AND id = ?',
        cells,
        a.key,
        flow.id,
        end,
        a.id,
      );
    else {
      db.run(
        'INSERT INTO arrivals (flow, end, id, key, at, cells) VALUES (?, ?, ?, ?, ?, ?)',
        flow.id,
        end,
        a.id,
        a.key,
        a.at,
        cells,
      );
      fresh += 1;
    }
    // Something new about a record that was already settled: a second copy, or a corrected value.
    if (a.key !== null) reopen(store, flow.id, promise, destination, a.key);
  }
  return fresh;
}

/** Rows seen before and missing now. A few were removed. Many at once means the view got narrower. */
function markGone(
  store: ClientStore,
  flow: string,
  end: string,
  present: readonly string[],
  now: number,
): void {
  const { db } = store;
  const here = new Set(present);
  const known = db.all<{ id: string }>(
    'SELECT id FROM arrivals WHERE flow = ? AND end = ? AND gone_at IS NULL',
    flow,
    end,
  );
  const gone = known.filter((r) => !here.has(r.id));
  if (gone.length > 5 && gone.length > known.length * 0.2) {
    db.run(
      'UPDATE sights SET clouded = ? WHERE flow = ? AND end = ?',
      `Nonefell saw ${known.length} here before and now sees ${known.length - gone.length}. Its right to read was probably changed`,
      flow,
      end,
    );
    return;
  }
  db.run('UPDATE sights SET clouded = NULL WHERE flow = ? AND end = ?', flow, end);
  for (const r of gone) {
    db.run(
      'UPDATE arrivals SET gone_at = ? WHERE flow = ? AND end = ? AND id = ?',
      now,
      flow,
      end,
      r.id,
    );
    db.run(
      'UPDATE departures SET state = NULL, open = 1 WHERE flow = ? AND id = (SELECT record FROM arrivals WHERE flow = ? AND end = ? AND id = ?)',
      flow,
      flow,
      end,
      r.id,
    );
  }
}

export function versionsOf(store: ClientStore, flow: string): VersionedMap[] {
  return store.db
    .all<{ id: string; at: number; file: string }>(
      'SELECT id, at, file FROM versions WHERE flow = ? ORDER BY at',
      flow,
    )
    .map((v) => ({ id: v.id, at: v.at, map: mapFor(v.id, v.file) }));
}
const maps = new Map<string, FlowMap>();
function mapFor(id: string, file: string): FlowMap {
  const name = `${id}|${file.length}`;
  let m = maps.get(name);
  if (!m) {
    if (maps.size > 300) maps.clear();
    maps.set(name, (m = readFlow(JSON.parse(file))));
  }
  return m;
}

async function readRuns(
  store: ClientStore,
  flow: FlowRow,
  w: Watcher,
  keep: ReadonlySet<string>,
  trouble: string[],
): Promise<void> {
  if (!flow.platform || !flow.platform_flow) return;
  const { db } = store;
  const now = w.ask.now();
  const p = db.one<{ kind: string; name: string; settings: string }>(
    'SELECT kind, name, settings FROM platforms WHERE id = ?',
    flow.platform,
  );
  const platform = p ? PLATFORMS.get(p.kind) : undefined;
  if (!p || !platform) return;
  const settings = store.unlock<Settings>(p.settings);
  db.run(
    'INSERT INTO sights (flow, end, since) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    flow.id,
    'runs',
    flow.follow_from,
  );
  const s = db.one<SightRow>("SELECT * FROM sights WHERE flow = ? AND end = 'runs'", flow.id)!;
  if (s.retry_at !== null && s.retry_at > now) return;
  const save = (v: { version: string; at: number; file: unknown }): void => {
    // Keep the earliest sighting: it is closest to the moment of the change.
    db.run(
      'INSERT INTO versions (flow, id, at, file) VALUES (?, ?, ?, ?) ON CONFLICT (flow, id) DO UPDATE SET at = MIN(at, excluded.at)',
      flow.id,
      v.version,
      v.at,
      JSON.stringify(v.file),
    );
  };
  try {
    save(await platform.file(settings, w.ask, flow.platform_flow));
    const known = new Map(versionsOf(store, flow.id).map((v) => [v.id, v.map]));
    let cursor: string | undefined;
    let limits: string | undefined;
    for (let pages = 0; pages < 40; pages += 1) {
      const page = await platform.runs(
        settings,
        w.ask,
        flow.platform_flow,
        { since: s.since - OVERLAP, ...(cursor ? { cursor } : {}) },
        store.print,
        keep,
        (v) => (v ? known.get(v) : undefined),
      );
      limits ??= page.limits;
      db.write(() => {
        page.files.forEach(save);
        for (const r of page.runs) saveRun(store, flow.id, r);
      });
      cursor = page.cursor;
      if (!cursor) break;
    }
    db.run(
      "UPDATE sights SET since = ?, read_through = ?, trouble = NULL, trouble_since = NULL, retry_at = NULL WHERE flow = ? AND end = 'runs'",
      now,
      now,
      flow.id,
    );
    db.run('UPDATE flows SET limits = ? WHERE id = ?', limits ?? null, flow.id);
  } catch (error) {
    if (!(error instanceof Trouble) && !(error instanceof Error && error.name === 'BudgetSpent'))
      throw error;
    const message = `${p.name}: ${(error as Error).message}`;
    trouble.push(message);
    db.run(
      "UPDATE sights SET trouble = ?, trouble_since = COALESCE(trouble_since, ?), retry_at = ? WHERE flow = ? AND end = 'runs'",
      message,
      now,
      (error instanceof Trouble ? error.retryAt : undefined) ?? now + 2 * MIN,
      flow.id,
    );
  }
}

function saveRun(store: ClientStore, flow: string, r: RunTrace): void {
  if (r.status === 'running') return;
  store.db.run(
    'INSERT INTO runs (flow, id, version, started, status, trace) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (flow, id) DO UPDATE SET status = excluded.status, trace = excluded.trace',
    flow,
    r.id,
    r.version ?? null,
    r.startedAt,
    r.status,
    JSON.stringify(r),
  );
  const keys = new Set(
    r.steps.slice(0, 4).flatMap((s) =>
      s.outs.flat().flatMap((i) =>
        Object.values(i.cells)
          .filter((c) => c.k !== 'empty' && c.k !== 'flag')
          .map((c) => c.p),
      ),
    ),
  );
  for (const key of keys) {
    if (
      store.db.one(
        'SELECT 1 FROM departures INDEXED BY departures_key WHERE flow = ? AND key = ?',
        flow,
        key,
      )
    )
      store.db.run(
        'INSERT INTO run_keys (flow, key, run) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        flow,
        key,
        r.id,
      );
  }
}

export interface DepartureRow {
  id: string;
  key: string | null;
  at: number;
  cells: string;
  parts: number | null;
  again: string | null;
  due: number | null;
  state: LegState | null;
  legs: string | null;
}
interface ArrivalRow {
  end: string;
  id: string;
  key: string | null;
  at: number;
  cells: string;
  gone_at: number | null;
}
export const toDeparture = (r: DepartureRow): Departure => ({
  id: r.id,
  key: r.key,
  at: r.at,
  cells: JSON.parse(r.cells) as Cells,
  ...(r.parts ? { parts: r.parts } : {}),
  ...(r.due ? { due: r.due } : {}),
  ...(r.again ? { again: JSON.parse(r.again) as Cells[] } : {}),
});
const toArrival = (r: ArrivalRow): Arrival => ({
  end: r.end,
  id: r.id,
  key: r.key,
  at: r.at,
  cells: JSON.parse(r.cells) as Cells,
  ...(r.gone_at === null ? {} : { goneAt: r.gone_at }),
});

export function sightsOf(store: ClientStore, flow: string, promise: Promise_): Sight[] {
  return promise.to.flatMap((d) => {
    const s = store.db.one<SightRow>(
      'SELECT * FROM sights WHERE flow = ? AND end = ?',
      flow,
      d.end,
    );
    if (!s || s.read_through === 0) return [];
    return [
      {
        end: d.end,
        readThrough: s.read_through,
        holes: JSON.parse(s.holes) as [number, number][],
        ...(s.clouded ? { clouded: s.clouded } : {}),
      },
    ];
  });
}

/** Judges everything that isn't settled, a batch at a time. */
export function judgeOpen(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  now: number,
): number {
  const { db } = store;
  const sights = sightsOf(store, flow.id, promise);
  const putBack = new Set(
    db
      .all<{ record: string }>(
        "SELECT DISTINCT s.record FROM sends s JOIN replays r ON r.id = s.replay WHERE r.flow = ? AND s.state = 'confirmed'",
        flow.id,
      )
      .map((r) => r.record),
  );
  let after = -1;
  let judged = 0;
  for (;;) {
    const rows = db.all<DepartureRow>(
      'SELECT id, key, at, cells, parts, again, due, state, legs FROM departures WHERE flow = ? AND at > ? AND open = 1 ORDER BY at LIMIT ?',
      flow.id,
      after,
      BATCH,
    );
    if (rows.length === 0) return judged;
    const last = rows.at(-1)!.at;
    // Everything sharing the last moment has to be in the same batch, or it would be skipped.
    if (rows.length === BATCH)
      rows.push(
        ...db
          .all<DepartureRow>(
            'SELECT id, key, at, cells, parts, again, due, state, legs FROM departures WHERE flow = ? AND at = ? AND open = 1',
            flow.id,
            last,
          )
          .filter((r) => !rows.some((x) => x.id === r.id)),
      );
    after = last;
    const departures = rows.map(toDeparture);
    const arrivals = arrivalsFor(store, flow.id, promise, departures);
    const pairs = db.all<{
      end: string;
      record: string;
      arrival: string;
      verdict: string;
      confidence: number;
    }>(
      "SELECT end, record, arrival, verdict, confidence FROM pairs WHERE flow = ? AND verdict != 'ask'",
      flow.id,
    );
    const result = follow({
      promise,
      departures,
      arrivals,
      sights,
      now,
      putBack,
      confirmed: pairs.filter((p) => p.verdict === 'same'),
      refused: pairs.filter((p) => p.verdict === 'different'),
    });
    const was = new Map(rows.map((r) => [r.id, r]));
    db.write(() => {
      for (const j of result.judgements) {
        const before = was.get(j.record)!;
        const legs = JSON.stringify(j.legs);
        if (before.state === j.state && before.legs === legs) continue;
        db.run(
          'UPDATE departures SET state = ?, legs = ?, judged = ?, open = ? WHERE flow = ? AND id = ?',
          j.state,
          legs,
          now,
          unsettled(j.legs) ? 1 : 0,
          flow.id,
          j.record,
        );
        for (const leg of j.legs)
          for (const id of leg.arrivals)
            db.run(
              'UPDATE arrivals SET record = ? WHERE flow = ? AND end = ? AND id = ?',
              j.record,
              flow.id,
              leg.end,
              id,
            );
        count(store, flow.id, before, j);
      }
      for (const p of result.doubtful)
        db.run(
          "INSERT INTO pairs (flow, record, end, arrival, verdict, confidence) VALUES (?, ?, ?, ?, 'ask', ?) ON CONFLICT DO NOTHING",
          flow.id,
          p.record,
          p.end,
          p.arrival,
          p.confidence,
        );
    });
    judged += rows.length;
    if (rows.length < BATCH) return judged;
  }
}

/** Daily totals outlive the records, which are forgotten after a while. */
function count(store: ClientStore, flow: string, before: DepartureRow, j: Judgement): void {
  const day = new Date(before.at).toISOString().slice(0, 10);
  const followed = (s: LegState | null): number => (s === null || s === 'not-promised' ? 0 : 1);
  const landed = (s: LegState | null): number => (s === 'landed' ? 1 : 0);
  // A record that is judged again was counted before. Its legs still say as what.
  const was = before.state ?? (before.legs ? overall(JSON.parse(before.legs) as Leg[]) : null);
  const [f, l] = [followed(j.state) - followed(was), landed(j.state) - landed(was)];
  if (f !== 0 || l !== 0)
    store.db.run(
      'INSERT INTO days (flow, day, followed, landed) VALUES (?, ?, ?, ?) ON CONFLICT (flow, day) DO UPDATE SET followed = followed + excluded.followed, landed = landed + excluded.landed',
      flow,
      day,
      f,
      l,
    );
}

/** A row whose ID belongs to a record that is known is that record's row, and nobody else's. */
function ownedElsewhere(store: ClientStore, flow: string, d: Destination, key: string): boolean {
  return (
    store.db.one(
      'SELECT 1 FROM departures INDEXED BY departures_key WHERE flow = ? AND key = ?',
      flow,
      key,
    ) !== undefined ||
    (d.identity !== null &&
      store.db.one(
        'SELECT 1 FROM record_keys WHERE flow = ? AND field = ? AND key = ?',
        flow,
        sourceName(d.identity),
        key,
      ) !== undefined)
  );
}

function arrivalsFor(
  store: ClientStore,
  flow: string,
  promise: Promise_,
  departures: readonly Departure[],
): Arrival[] {
  const { db } = store;
  const out: ArrivalRow[] = [];
  const from = departures[0]!.at - 2 * MIN;
  for (const d of promise.to) {
    const seen = new Set<string>();
    if (d.identity) {
      const name = sourceName(d.identity);
      for (const x of departures) {
        const key = x.cells[name]?.p;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(
          ...db.all<ArrivalRow>(
            'SELECT end, id, key, at, cells, gone_at FROM arrivals INDEXED BY arrivals_key WHERE flow = ? AND end = ? AND key = ?',
            flow,
            d.end,
            key,
          ),
        );
      }
    }
    // Rows that were given to one of these before keep being offered, or the pair would be forgotten.
    const had = new Set(out.filter((a) => a.end === d.end).map((a) => a.id));
    for (const x of departures)
      out.push(
        ...db
          .all<ArrivalRow>(
            'SELECT end, id, key, at, cells, gone_at FROM arrivals INDEXED BY arrivals_owner WHERE flow = ? AND end = ? AND record = ?',
            flow,
            d.end,
            x.id,
          )
          .filter((a) => !had.has(a.id) && had.add(a.id)),
      );
    const until =
      Math.max(...departures.map((x) => x.due ?? x.at)) +
      (d.withinMs ?? promise.withinMs) +
      promise.graceMs +
      2 * MIN;
    const ids = new Set(out.filter((a) => a.end === d.end).map((a) => a.id));
    // Rows without an owner may belong to a record whose ID was lost on the way.
    out.push(
      ...db
        .all<ArrivalRow>(
          'SELECT end, id, key, at, cells, gone_at FROM arrivals WHERE flow = ? AND end = ? AND record IS NULL AND at BETWEEN ? AND ? LIMIT 5000',
          flow,
          d.end,
          from,
          until,
        )
        .filter(
          (a) => !ids.has(a.id) && !(a.key !== null && ownedElsewhere(store, flow, d, a.key)),
        ),
    );
  }
  return out.map(toArrival);
}

/** Turns bad records into incidents: one per cause, however many records it touches. */
function explainLosses(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  now: number,
  trouble: readonly string[],
): { opened: string[]; closed: string[] } {
  const { db } = store;
  const opened: string[] = [];
  const closed: string[] = [];
  const bad = db
    .all<DepartureRow>(
      "SELECT id, key, at, cells, parts, again, due, state, legs FROM departures WHERE flow = ? AND state IN ('missing', 'late', 'doubled', 'changed') AND NOT EXISTS (SELECT 1 FROM incident_records JOIN incidents ON incidents.id = incident WHERE incidents.flow = departures.flow AND incident_records.record = departures.id AND closed IS NOT NULL AND verdict IS NOT NULL AND signature LIKE departures.state || '|%') ORDER BY at DESC LIMIT 2000",
      flow.id,
    )
    .filter((r) => !oldNews(r, now))
    .reverse();
  const losses = bad.length === 0 ? [] : remembered(store, flow, promise, bad);
  const open = db.all<{ id: string; kind: string; signature: string }>(
    'SELECT id, kind, signature FROM incidents WHERE flow = ? AND closed IS NULL',
    flow.id,
  );
  const claimed = new Set<string>();
  const versions = versionsOf(store, flow.id);
  const stepName = new Map(
    versions.flatMap((v) => v.map.steps.map((s) => [s.id, s.name] as const)),
  );
  const names = { promise, step: (id: string) => stepName.get(id) ?? id };

  db.write(() => {
    for (const loss of losses) {
      const signature = `${loss.state}|${loss.step ?? ''}|${loss.causes[0]?.code ?? ''}`;
      const same = open.find(
        (i) =>
          i.kind === 'loss' &&
          !claimed.has(i.id) &&
          (i.signature === signature || overlap(store, i.id, loss.records)),
      );
      const words = [
        headline(loss, names),
        because(loss.causes[0]!, names),
        JSON.stringify(loss),
      ] as const;
      const id = same?.id ?? randomUUID();
      // While records are being put back there are fewer every minute. The incident stays what it was.
      const known = same
        ? new Set(
            db
              .all<{ record: string }>(
                'SELECT record FROM incident_records WHERE incident = ?',
                same.id,
              )
              .map((r) => r.record),
          )
        : null;
      const shrinks =
        known !== null &&
        loss.records.length < known.size &&
        loss.records.every((r) => known.has(r));
      if (same && shrinks) db.run('UPDATE incidents SET looks = looks + 1 WHERE id = ?', id);
      else if (same)
        db.run(
          'UPDATE incidents SET signature = ?, headline = ?, because = ?, loss = ?, looks = looks + 1 WHERE id = ?',
          signature,
          ...words,
          id,
        );
      else {
        db.run(
          'INSERT INTO incidents (id, flow, kind, signature, headline, because, loss, opened, first_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          id,
          flow.id,
          'loss',
          signature,
          ...words,
          now,
          loss.firstAt,
        );
        opened.push(id);
      }
      claimed.add(id);
      for (const r of loss.records)
        db.run(
          'INSERT INTO incident_records (incident, record) VALUES (?, ?) ON CONFLICT DO NOTHING',
          id,
          r,
        );
    }
    for (const i of open) {
      if (i.kind !== 'loss' || claimed.has(i.id)) continue;
      const left = db.all<DepartureRow>(
        "SELECT id, key, at, cells, parts, again, due, state, legs FROM incident_records JOIN departures ON departures.id = record WHERE incident = ? AND flow = ? AND state IN ('missing', 'late', 'doubled', 'changed', 'cant-tell')",
        i.id,
        flow.id,
      );
      if (left.some((r) => !oldNews(r, now))) continue;
      const put = db.one<{ n: number }>(
        "SELECT count(*) AS n FROM sends JOIN incident_records ON incident_records.record = sends.record WHERE incident = ? AND state = 'confirmed'",
        i.id,
      )!.n;
      db.run(
        'UPDATE incidents SET closed = ?, how_closed = ? WHERE id = ?',
        now,
        put > 0 ? 'put back' : 'arrived by itself',
        i.id,
      );
      closed.push(i.id);
    }
    special(store, flow, promise, now, trouble, open, opened, closed);
  });
  return { opened, closed };
}

/** It came late, and it came. After an hour that needs nobody any more. */
function oldNews(r: DepartureRow, now: number): boolean {
  if (r.state !== 'late') return false;
  const legs = JSON.parse(r.legs ?? '[]') as Leg[];
  return legs.every(
    (l) =>
      l.state === 'landed' ||
      l.state === 'not-promised' ||
      (l.state === 'late' && l.arrivals.length > 0 && (l.at ?? now) < now - 60 * MIN),
  );
}

const overlap = (store: ClientStore, incident: string, records: readonly string[]): boolean => {
  const known = new Set(
    store.db
      .all<{ record: string }>(
        'SELECT record FROM incident_records WHERE incident = ? LIMIT 5000',
        incident,
      )
      .map((r) => r.record),
  );
  const hits = records.filter((r) => known.has(r)).length;
  return hits > 0 && hits >= Math.min(records.length, known.size) * 0.5;
};

/** Explaining is the slow part. When nothing changed since the last look, the answer hasn't either. */
const explained = new Map<string, { of: string; losses: Loss[] }>();
function remembered(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  bad: readonly DepartureRow[],
): Loss[] {
  const runs = store.db.one<{ n: number; last: number | null }>(
    'SELECT count(*) AS n, max(started) AS last FROM runs WHERE flow = ?',
    flow.id,
  )!;
  const versions = store.db.one<{ n: number }>(
    'SELECT count(*) AS n FROM versions WHERE flow = ?',
    flow.id,
  )!.n;
  const of = digest(
    [
      runs.n,
      runs.last,
      versions,
      flow.promise,
      ...bad.map((b) => `${b.id}${b.state}${b.legs}`),
    ].join('|'),
  );
  const known = explained.get(flow.id);
  if (known?.of === of) return known.losses;
  const losses = lossesOf(store, flow, promise, bad);
  if (explained.size > 500) explained.clear();
  explained.set(flow.id, { of, losses });
  return losses;
}

function lossesOf(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  bad: readonly DepartureRow[],
): Loss[] {
  const { db } = store;
  const from = bad[0]!.at - DAY;
  const until = bad.at(-1)!.at + DAY;
  const landed = db.all<DepartureRow>(
    "SELECT id, key, at, cells, parts, again, due, state, legs FROM departures WHERE flow = ? AND state = 'landed' AND at BETWEEN ? AND ? ORDER BY at DESC LIMIT 600",
    flow.id,
    from,
    until,
  );
  const all = [...bad, ...landed];
  const keys = [...new Set(all.flatMap((r) => (r.key ? [r.key] : [])))];
  const wanted = new Set<string>();
  for (const k of keys)
    for (const r of db.all<{ run: string }>(
      'SELECT run FROM run_keys WHERE flow = ? AND key = ?',
      flow.id,
      k,
    ))
      wanted.add(r.run);
  // Runs that handled none of them matter as well: they show whether the flow was awake.
  const near = db.all<{ id: string }>(
    'SELECT id FROM runs WHERE flow = ? AND started BETWEEN ? AND ? ORDER BY started DESC LIMIT 800',
    flow.id,
    from,
    until + DAY,
  );
  for (const r of near) wanted.add(r.id);
  const traces = [...wanted]
    .slice(0, 2_500)
    .flatMap((id) =>
      db.all<{ trace: string }>('SELECT trace FROM runs WHERE flow = ? AND id = ?', flow.id, id),
    )
    .map((r) => JSON.parse(r.trace) as RunTrace);
  const versions = versionsOf(store, flow.id);
  const map = versions.at(-1)?.map;
  const judgements = all.map((r): Judgement => ({
    record: r.id,
    at: r.at,
    state: r.state!,
    legs: JSON.parse(r.legs ?? '[]') as Leg[],
  }));
  const ids = groupBy(
    judgements
      .filter((j) => BAD.has(j.state))
      .flatMap((j) => j.legs.flatMap((l) => l.arrivals.map((a) => [l.end, a] as const))),
    ([end]) => end,
  );
  const arrivals = [...ids]
    .flatMap(([end, list]) =>
      list.flatMap(([, id]) =>
        db.all<ArrivalRow>(
          'SELECT end, id, key, at, cells, gone_at FROM arrivals WHERE flow = ? AND end = ? AND id = ?',
          flow.id,
          end,
          id,
        ),
      ),
    )
    .map(toArrival);
  return explain({
    promise,
    judgements,
    departures: all.map(toDeparture),
    arrivals,
    traces,
    ...(map ? { map } : {}),
    versions,
    targets: JSON.parse(flow.targets) as Record<string, string>,
    keyFields: keyFieldsOf(promise),
  });
}

export const keyFieldsOf = (promise: Promise_): Set<string> =>
  new Set(promise.to.flatMap((d) => (d.identity ? names(d.identity) : [])));
const names = (p: FieldPair): string[] => [p.from, sourceName(p)];

/** Two kinds of trouble that aren't about single records: it is too quiet, or Nonefell can't see. */
function special(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  now: number,
  trouble: readonly string[],
  open: readonly { id: string; kind: string }[],
  opened: string[],
  closed: string[],
): void {
  const { db } = store;
  const tell = (kind: string, headline_: string, because_: string, at: number): void => {
    const known = open.find((i) => i.kind === kind);
    if (known) {
      db.run(
        'UPDATE incidents SET headline = ?, because = ?, looks = looks + 1 WHERE id = ?',
        headline_,
        because_,
        known.id,
      );
      return;
    }
    const id = randomUUID();
    db.run(
      'INSERT INTO incidents (id, flow, kind, signature, headline, because, loss, opened, first_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id,
      flow.id,
      kind,
      kind,
      headline_,
      because_,
      '{}',
      now,
      at,
    );
    opened.push(id);
  };
  const end = (kind: string, how: string): void => {
    for (const i of open.filter((x) => x.kind === kind)) {
      db.run('UPDATE incidents SET closed = ?, how_closed = ? WHERE id = ?', now, how, i.id);
      closed.push(i.id);
    }
  };

  const blind = db.one<{ trouble: string; trouble_since: number }>(
    'SELECT trouble, trouble_since FROM sights WHERE flow = ? AND trouble IS NOT NULL ORDER BY trouble_since LIMIT 1',
    flow.id,
  );
  const clouded = db.one<{ clouded: string }>(
    'SELECT clouded FROM sights WHERE flow = ? AND clouded IS NOT NULL',
    flow.id,
  );
  // A short hiccup is not worth a message.
  if (blind && now - blind.trouble_since > 15 * MIN)
    tell('blind', `Nonefell can't see all of this flow`, blind.trouble, blind.trouble_since);
  else if (clouded) tell('blind', `Nonefell can't see all of this flow`, clouded.clouded, now);
  else if (trouble.length === 0) end('blind', 'can see again');

  const source = db.one<{ read_through: number }>(
    'SELECT read_through FROM sights WHERE flow = ? AND end = ?',
    flow.id,
    flow.source,
  );
  if (!source || blind) return;
  const last = db.one<{ at: number | null }>(
    'SELECT max(at) AS at FROM departures WHERE flow = ?',
    flow.id,
  )?.at;
  if (!last) return;
  const normal = normalOf(store, flow.id, now);
  const quiet = tooQuiet(normal, last, Math.min(now, source.read_through));
  if (quiet.alarm)
    tell(
      'quiet',
      `No new ${promise.noun.many} for a while`,
      `By now there are usually about ${Math.max(2, Math.round(quiet.expected))}. Nothing has come in since the last one.`,
      last,
    );
  else end('quiet', 'it moves again');
}

export function normalOf(store: ClientStore, flow: string, now: number): ReturnType<typeof learn> {
  const from = Math.max(
    now - 56 * DAY,
    store.db.one<{ at: number | null }>('SELECT min(at) AS at FROM departures WHERE flow = ?', flow)
      ?.at ?? now,
  );
  const times = store.db
    .all<{ at: number }>(
      'SELECT at FROM departures WHERE flow = ? AND at >= ? ORDER BY at DESC LIMIT 60000',
      flow,
      from,
    )
    .map((r) => r.at);
  // Learn from the time before today, so that a silence can't teach itself to be normal.
  return learn(times, from, Math.max(from, now - DAY / 2), store.zone);
}

export { readiness, RunIndex };

/**
 * Everything was put back, and the step that lost it is still as it was. Then the next one falls too.
 * It ends when the step is changed, or when somebody says that it is mended.
 */
export function stillBroken(
  versions: readonly VersionedMap[],
  i: {
    kind: string;
    loss: string;
    first_at: number;
    closed: number | null;
    verdict: string | null;
  },
): boolean {
  if (i.kind !== 'loss' || i.closed === null || i.verdict !== null) return false;
  const loss = JSON.parse(i.loss) as Partial<Loss>;
  const cause = loss.causes?.[0];
  if (!cause || !loss.step || !IN_THE_FLOW.has(cause.code) || versions.length === 0) return false;
  const changed = unchangedSince(versions, loss.step);
  // Never changed since it is known, or not since the loss began.
  const known = Math.min(...versions.map((v) => v.at));
  return changed <= known || changed <= Math.max(loss.culprit?.at ?? 0, i.first_at);
}

/** Old records are forgotten. Totals, incidents and the journal stay. */
export function forget(store: ClientStore, now: number, days: number): number {
  const before = now - days * DAY;
  const { db } = store;
  return db.write(() => {
    const open =
      'id NOT IN (SELECT record FROM incident_records JOIN incidents ON incidents.id = incident WHERE closed IS NULL)';
    const n = db.run(`DELETE FROM departures WHERE at < ? AND ${open}`, before);
    // A list that is read whole still has the old ones. They must not come back as new.
    db.run('UPDATE flows SET follow_from = ? WHERE follow_from < ?', before, before);
    db.run('DELETE FROM arrivals WHERE at < ?', before);
    db.run('DELETE FROM runs WHERE started < ?', before);
    db.run(
      'DELETE FROM record_keys WHERE NOT EXISTS (SELECT 1 FROM departures WHERE departures.flow = record_keys.flow AND departures.id = record_keys.id)',
    );
    db.run(
      'DELETE FROM run_keys WHERE NOT EXISTS (SELECT 1 FROM runs WHERE runs.flow = run_keys.flow AND runs.id = run)',
    );
    db.run('DELETE FROM shares WHERE until < ?', now);
    return n;
  });
}
