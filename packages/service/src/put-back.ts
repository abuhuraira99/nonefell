import { randomUUID } from 'node:crypto';
import {
  canonical,
  flatten,
  hear,
  leaving,
  nextAct,
  orderOf,
  planReplay,
  prove,
  PROVEN,
  rebuild,
  settled,
  sourceName,
  unchangedSince,
  type Answers,
  type Cells,
  type Example,
  type FieldPair,
  type Judgement,
  type Leg,
  type LegState,
  type PlanStep,
  type Promise_,
  type Protection,
  type Recipe,
  type SeenRow,
  type Send,
  type SendState,
} from '@nonefell/engine';
import {
  PLATFORMS,
  Trouble,
  type End,
  type N8nExecution,
  type Settings,
} from '@nonefell/connectors';
import { Unreadable, type FlowMap } from '@nonefell/flowmap';
import type { ClientStore } from './store.ts';
import { digest } from './vault.ts';
import {
  endOf,
  flowOf,
  versionsOf,
  type DepartureRow,
  type FlowRow,
  type Watcher,
} from './watch.ts';

type Json = Record<string, unknown>;

/** A fault to be shown to the person, with a reason they can act on. */
export class Refused extends Error {}

/** Another process is carrying this replay. It goes on there, and nothing is wrong. */
class Taken extends Error {}

export interface Rehearsal {
  readonly record: string;
  /** Stands for exactly these messages. An approval names it, so that nothing else can be sent. */
  readonly seen: string;
  readonly steps: readonly (PlanStep & {
    readonly noun: string;
    readonly body?: Json;
    readonly protection?: string;
    readonly after?: string;
  })[];
}

export interface Prepared {
  readonly rehearsals: readonly Rehearsal[];
  readonly proof: readonly {
    readonly end: string;
    readonly rebuilt: number;
    readonly tried: number;
    readonly trouble?: string;
    /** Fields that are sent and can't be read back, so nobody could compare them. */
    readonly unseen?: readonly string[];
  }[];
}

interface Work {
  readonly flow: FlowRow;
  readonly promise: Promise_;
  readonly map: FlowMap;
  readonly version: string;
  /** When a step, or anything that feeds it, was last changed. */
  readonly changed: (step: string) => number;
  readonly targets: Readonly<Record<string, string>>;
  readonly recipes: ReadonlyMap<string, Recipe>;
  readonly proof: Prepared['proof'];
  readonly protections: ReadonlyMap<string, Protection>;
  readonly shape: Shape;
}

/** How the trigger wraps a record. Found by trying, and proven on the past like everything else. */
type Shape = 'row' | 'body';
const wrap = (row: Json, shape: Shape): Json => (shape === 'body' ? { body: row } : row);

/** The run as the platform kept it, with readable values. Held in memory for one request only. */
async function runData(
  store: ClientStore,
  flow: FlowRow,
  run: string,
  w: Watcher,
): Promise<N8nExecution | null> {
  const p = store.db.one<{ kind: string; settings: string }>(
    'SELECT kind, settings FROM platforms WHERE id = ?',
    flow.platform,
  );
  if (p?.kind !== 'n8n' || !PLATFORMS.has('n8n')) return null;
  const s = store.unlock<Settings>(p.settings);
  const r = await w.ask
    .fetch(
      `${s['url']!.replace(/\/+$/, '')}/api/v1/executions/${encodeURIComponent(run)}?includeData=true`,
      { headers: { 'X-N8N-API-KEY': s['key']! }, signal: AbortSignal.timeout(30_000) },
    )
    .catch(() => null);
  return r?.ok ? ((await r.json()) as N8nExecution) : null;
}

/** What each step really answered for this record, read from the kept run. */
function answersOf(
  run: N8nExecution,
  key: string,
  identity: FieldPair,
  store: ClientStore,
): { trigger: Json; answers: Record<string, Json> } | null {
  const data = run.data?.resultData?.runData ?? {};
  const ran = Object.entries(data).map(([name, list]) => ({
    name,
    run: list[0]!,
    order: list[0]?.executionIndex ?? list[0]?.startTime ?? 0,
  }));
  ran.sort((a, b) => a.order - b.order);
  const first = ran[0]?.run.data?.main?.[0]?.[0]?.json;
  if (!first) return null;
  // A run that handled several records at once can't be split safely here.
  if ((ran[0]!.run.data?.main?.[0]?.length ?? 0) !== 1) return null;
  // The ID has to stand in the field of the ID. An order may name another one, such as the one it replaces.
  const own = Object.entries(flatten(first)).some(
    ([name, v]) =>
      (name === identity.from || name.endsWith(`.${identity.from}`)) &&
      store.print(canonical(v, identity.as)) === key,
  );
  if (!own) return null;
  const answers: Record<string, Json> = {};
  for (const { name, run: r } of ran.slice(1)) {
    const items = r.data?.main?.flat() ?? [];
    if (items.length === 1 && items[0]) answers[name] = items[0].json;
  }
  return { trigger: first, answers };
}

/** Reads single records again at their start. Nothing readable was kept, so this is the only way. */
async function readAgain(
  store: ClientStore,
  flow: FlowRow,
  rows: readonly DepartureRow[],
  w: Watcher,
): Promise<Map<string, Json>> {
  const { connector, settings } = endOf(store, w.ends, flow.source);
  const want = new Set(rows.map((r) => r.id));
  const out = new Map<string, Json>();
  if (connector.id === 'inbox') return out;
  let cursor: string | undefined;
  const since = Math.min(...rows.map((r) => r.at)) - 60_000;
  for (let pages = 0; pages < 100 && out.size < want.size; pages += 1) {
    const page = await connector.list(settings, w.ask, { since, ...(cursor ? { cursor } : {}) });
    for (const r of page.rows) if (want.has(r.id)) out.set(r.id, r.row as Json);
    cursor = page.cursor;
    if (!cursor) break;
  }
  return out;
}

/** The run that handled this very record. The newest one counts, as long as it is really its own. */
async function ownRun(
  store: ClientStore,
  flow: FlowRow,
  promise: Promise_,
  key: string,
  w: Watcher,
): Promise<{ trigger: Json; answers: Record<string, Json> } | null> {
  const identity = promise.to.find((d) => d.identity)?.identity;
  if (!identity) return null;
  const runs = store.db.all<{ run: string }>(
    'SELECT k.run FROM run_keys k JOIN runs r ON r.flow = k.flow AND r.id = k.run WHERE k.flow = ? AND k.key = ? ORDER BY r.started DESC LIMIT 6',
    flow.id,
    key,
  );
  for (const { run } of runs) {
    const data = await runData(store, flow, run, w);
    const own = data ? answersOf(data, key, identity, store) : null;
    if (own) return own;
  }
  return null;
}

const rowsOf = (store: ClientStore, flow: string, ids: readonly string[]): DepartureRow[] =>
  ids.flatMap((id) =>
    store.db.all<DepartureRow>(
      'SELECT id, key, at, cells, parts, again, due, state, legs FROM departures WHERE flow = ? AND id = ?',
      flow,
      id,
    ),
  );

/** Verdicts are remembered for a while. The readable examples behind them are not. */
const verdicts = new Map<
  string,
  { until: number; made: Prepared['proof'][number]; shape: Shape }
>();
const EXAMPLES = 12;

/** Tests the way each thing is made against what really arrived, before anything may be made again. */
async function prepare(store: ClientStore, flowId: string, w: Watcher): Promise<Work> {
  const flow = flowOf(store, flowId);
  const promise = JSON.parse(flow.promise) as Promise_;
  const versions = versionsOf(store, flow.id);
  const map = versions.at(-1)?.map;
  if (!map)
    throw new Refused(
      'Nonefell doesn’t have the workflow of this flow, so it can’t know how these are made',
    );
  const targets = JSON.parse(flow.targets) as Record<string, string>;
  const protections = new Map<string, Protection>();
  const recipes = new Map<string, Recipe>();
  const proof: Prepared['proof'][number][] = [];
  let shape: Shape = 'body';
  const reader = exampleReader(store, flow, w);
  for (const d of promise.to) {
    const { connector, settings } = endOf(store, w.ends, d.end);
    const may =
      connector.send &&
      (settings['writeKey'] || settings['writeAccount'] || settings['writeAddress']);
    protections.set(
      d.end,
      may
        ? connector.protection(settings)
        : {
            kind: 'none',
            words: 'Nonefell may only read here. Give it a separate key for writing first',
          },
    );
    const step = targets[d.end];
    if (!step || !d.identity) continue;
    const since = unchangedSince(versions, step);
    const name = `${flow.id}|${d.end}|${versions.at(-1)!.id}|${flow.promise.length}`;
    const known = verdicts.get(name);
    if (known && known.until > w.ask.now()) {
      shape = known.shape;
      recipes.set(d.end, known.made);
      proof.push(known.made);
      continue;
    }
    const examples = await reader(d.end, promise, since, connector, settings);
    const tried = (['body', 'row'] as const).map((s) => ({
      s,
      made: prove(
        map,
        step,
        d.end,
        examples.map((e) => ({ ...e, trigger: e.trigger ?? wrap(e.source, s) })),
      ),
    }));
    const best = tried.sort((a, b) => b.made.rebuilt - a.made.rebuilt)[0]!;
    shape = best.s;
    if (verdicts.size > 1_000) verdicts.clear();
    // A bad verdict may only mean that the network was down. It is asked again next time.
    if (best.made.tried >= PROVEN.least && best.made.rebuilt === best.made.tried)
      verdicts.set(name, { until: w.ask.now() + 10 * 60_000, made: best.made, shape: best.s });
    recipes.set(d.end, best.made);
    proof.push(best.made);
  }
  return {
    flow,
    promise,
    map,
    version: versions.at(-1)!.id,
    changed: (step) => unchangedSince(versions, step),
    targets,
    recipes,
    proof,
    protections,
    shape,
  };
}

type Past = Omit<Example, 'trigger'> & { trigger?: Json; source: Json };

/** Reads each past run and each record at its start once, for all destinations together. */
function exampleReader(
  store: ClientStore,
  flow: FlowRow,
  w: Watcher,
): (
  end: string,
  promise: Promise_,
  since: number,
  connector: End,
  settings: Settings,
) => Promise<Past[]> {
  const kept = new Map<string, { trigger: Json; answers: Record<string, Json> } | null>();
  let sources: Map<string, Json> | undefined;
  return async (end, promise, since, connector, settings) => {
    const past = store.db.all<DepartureRow>(
      "SELECT id, key, at, cells, parts, again, due, state, legs FROM departures WHERE flow = ? AND state = 'landed' AND at >= ? ORDER BY at DESC LIMIT ?",
      flow.id,
      since,
      EXAMPLES,
    );
    if (past.length === 0) return [];
    if (!sources || past.some((p) => !sources!.has(p.id)))
      sources = await readAgain(store, flow, past, w);
    const arrived = await listSince(
      connector,
      settings,
      Math.min(...past.map((p) => p.at)) - 60_000,
      w,
    );
    const out: Past[] = [];
    for (const p of past) {
      const leg = (JSON.parse(p.legs ?? '[]') as Leg[])[promise.to.findIndex((d) => d.end === end)];
      const row = arrived.get(leg?.arrivals[0] ?? '');
      if (p.key && !kept.has(p.id)) kept.set(p.id, await ownRun(store, flow, promise, p.key, w));
      const own = kept.get(p.id) ?? null;
      const source = sources.get(p.id);
      if (!row || (!own && !source)) continue;
      out.push({
        source: source ?? {},
        ...(own ? { trigger: own.trigger } : {}),
        answers: own?.answers ?? {},
        arrived: row,
      });
    }
    return out;
  };
}

async function listSince(
  connector: End,
  settings: Settings,
  since: number,
  w: Watcher,
): Promise<Map<string, Json>> {
  const out = new Map<string, Json>();
  let cursor: string | undefined;
  for (let pages = 0; pages < 60; pages += 1) {
    const page = await connector.list(settings, w.ask, { since, ...(cursor ? { cursor } : {}) });
    for (const r of page.rows) out.set(r.id, r.row as Json);
    cursor = page.cursor;
    if (!cursor) break;
  }
  return out;
}

const judgementOf = (r: DepartureRow): Judgement => ({
  record: r.id,
  at: r.at,
  state: (r.state ?? 'on-way') as LegState,
  legs: JSON.parse(r.legs ?? '[]') as Leg[],
});

/** The trigger data for a lost record: from its own run when there is one, else read again at the start. */
async function triggerFor(
  store: ClientStore,
  work: Work,
  r: DepartureRow,
  w: Watcher,
): Promise<{ trigger: Json; answers: Answers }> {
  const kept = r.key ? await ownRun(store, work.flow, work.promise, r.key, w) : null;
  if (kept) {
    // Only answers of steps that really did their work may be used again.
    const landed = new Set(
      (JSON.parse(r.legs ?? '[]') as Leg[])
        .filter((l) => l.arrivals.length > 0)
        .map((l) => work.targets[l.end]),
    );
    return {
      trigger: kept.trigger,
      answers: Object.fromEntries(
        Object.entries(kept.answers).filter(([name]) => landed.has(name)),
      ),
    };
  }
  const source = (await readAgain(store, work.flow, [r], w)).get(r.id);
  if (!source) throw new Refused('The record can’t be read at its start any more');
  return { trigger: wrap(source, work.shape), answers: {} };
}

/** What a message says, in one short print. */
const sealOfBody = (body: Json): string =>
  digest(JSON.stringify(Object.entries(flatten(body)).sort(([a], [b]) => (a < b ? -1 : 1))));
const sealOf = (work: Work, steps: Rehearsal['steps']): string =>
  digest(
    JSON.stringify([
      work.version,
      steps.map((s) => [s.end, s.do, s.body ? sealOfBody(s.body) : (s.after ?? '')]),
    ]),
  );

/** Shows exactly what would be sent. Nothing leaves. */
export async function rehearse(
  store: ClientStore,
  flowId: string,
  records: readonly string[],
  w: Watcher,
): Promise<Prepared> {
  const work = await prepare(store, flowId, w);
  const rehearsals: Rehearsal[] = [];
  for (const r of rowsOf(store, flowId, records)) {
    const plan = planReplay(judgementOf(r), work.protections, work.recipes);
    const wants = plan.steps.some((s) => s.do === 'send');
    const base = wants
      ? await triggerFor(store, work, r, w).catch((e: unknown) =>
          e instanceof Refused ? e : Promise.reject(e),
        )
      : null;
    const steps = plan.steps.map((s) => {
      const d = work.promise.to.find((x) => x.end === s.end)!;
      const common = { ...s, noun: d.noun.one, protection: work.protections.get(s.end)!.words };
      if (s.do !== 'send') return common;
      if (base instanceof Refused || !base)
        return { ...common, do: 'refuse' as const, why: base?.message ?? 'It can’t be read' };
      try {
        return {
          ...common,
          body: rebuild(work.map, work.targets[s.end]!, base.trigger, base.answers).body,
        };
      } catch (error) {
        if (!(error instanceof Unreadable)) throw error;
        // It may need the answer of something that is put back just before it.
        const waits = plan.steps.find(
          (x) =>
            x.do === 'send' &&
            x.end !== s.end &&
            error.message.includes(`“${work.targets[x.end]}”`),
        );
        if (waits)
          return { ...common, after: work.promise.to.find((x) => x.end === waits.end)!.noun.one };
        return { ...common, do: 'refuse' as const, why: error.message };
      }
    });
    rehearsals.push({ record: r.id, steps, seen: sealOf(work, steps) });
  }
  return { rehearsals, proof: work.proof };
}

/** Two connections to the same address are one place. Keys and names don't matter for that. */
function placeOf(store: ClientStore, end: string): string {
  const e = store.db.one<{ kind: string; settings: string }>(
    'SELECT kind, settings FROM ends WHERE id = ?',
    end,
  )!;
  const s = store.unlock<Settings>(e.settings);
  const open = Object.entries(s)
    .filter(([k]) => ['url', 'sheet', 'tab', 'type', 'base', 'table', 'shop'].includes(k))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return open.length > 0 ? digest(JSON.stringify([e.kind, open])) : end;
}

interface SendRow {
  seen: string | null;
  id: string;
  replay: string;
  record: string;
  end: string;
  step: string;
  place: number;
  way: 'native' | 'look';
  key: string;
  state: SendState;
  left_at: number | null;
  attempts: number;
  note: string | null;
  answer: string | null;
}

/** A person said yes. The sends are written down before the first one leaves. */
export async function approve(
  store: ClientStore,
  flowId: string,
  incident: string | null,
  records: readonly string[],
  who: string,
  w: Watcher,
  /** What the person saw, for each record. */
  seen?: Readonly<Record<string, string>>,
): Promise<string> {
  const { rehearsals } = await rehearse(store, flowId, records, w);
  if (seen && rehearsals.some((r) => seen[r.record] !== r.seen))
    throw new Refused(
      'Something changed since you looked: the flow, the record or the far end. Look at the messages again',
    );
  const work = await prepare(store, flowId, w);
  const id = randomUUID();
  const places = orderOf(work.map, Object.values(work.targets));
  const rows = new Map(rowsOf(store, flowId, records).map((x) => [x.id, x]));
  let planned = 0;
  store.db.write(() => {
    store.db.run(
      "INSERT INTO replays (id, flow, incident, asked_by, asked, state) VALUES (?, ?, ?, ?, ?, 'first')",
      id,
      flowId,
      incident,
      who,
      w.ask.now(),
    );
    for (const r of rehearsals) {
      // Half a record is worse than none. If one part can't be made, the others stay with a person too.
      if (r.steps.some((s) => s.do === 'refuse')) continue;
      for (const s of r.steps) {
        if (s.do !== 'send') continue;
        const row = rows.get(r.record)!;
        const d = work.promise.to.find((x) => x.end === s.end)!;
        const id_ = (JSON.parse(row.cells) as Cells)[sourceName(d.identity!)]?.p ?? row.id;
        // The key belongs to the place and the record. Another flow that leads there gets the same one.
        const key = store.sendKey(placeOf(store, s.end), id_);
        const before = store.db.one<{ state: string }>('SELECT state FROM made WHERE key = ?', key);
        if (before && before.state !== 'failed' && before.state !== 'refused') continue;
        const step = work.targets[s.end]!;
        planned += store.db.run(
          'INSERT INTO sends (seen, id, replay, record, end, step, place, way, key, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
          s.body ? sealOfBody(s.body) : null,
          randomUUID(),
          id,
          r.record,
          s.end,
          step,
          places.indexOf(step),
          s.by,
          key,
          'planned',
        );
      }
    }
    if (planned > 0)
      store.note(
        who,
        `approved putting back ${new Set(rehearsals.filter((r) => r.steps.some((s) => s.do === 'send')).map((r) => r.record)).size} ${work.promise.noun.many}`,
        flowId,
      );
  });
  if (planned === 0) {
    store.db.run("UPDATE replays SET state = 'nothing', ended = ? WHERE id = ?", w.ask.now(), id);
  }
  return id;
}

/**
 * Carries a replay on from wherever it stands. Safe to call again after a
 * crash at any point: the journal says what may have left already.
 */
export async function carryOn(store: ClientStore, replay: string, w: Watcher): Promise<void> {
  // Two hands on the same journal would be the one way left to do something twice.
  if (busy.has(replay)) return;
  busy.add(replay);
  try {
    await carry(store, replay, w);
  } catch (error) {
    if (!(error instanceof Taken)) throw error;
  } finally {
    busy.delete(replay);
  }
}
const busy = new Set<string>();

/** Replays that stopped halfway because of the network or a restart. */
export const interrupted = (store: ClientStore): string[] =>
  store.db
    .all<{ id: string }>("SELECT id FROM replays WHERE state IN ('first', 'rest')")
    .map((r) => r.id)
    .filter((id) => !busy.has(id));

async function carry(store: ClientStore, replay: string, w: Watcher): Promise<void> {
  const wait = w.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const { db } = store;
  const head = db.one<{ flow: string; state: string; asked: number }>(
    'SELECT flow, state, asked FROM replays WHERE id = ?',
    replay,
  );
  if (!head || !['first', 'rest'].includes(head.state)) return;
  const work = await prepare(store, head.flow, w);
  const all = db.all<SendRow>('SELECT * FROM sends WHERE replay = ? ORDER BY rowid', replay);
  const records = [...new Set(all.map((s) => s.record))];
  for (const [i, record] of records.entries()) {
    const ok = await putOne(
      store,
      work,
      record,
      all.filter((s) => s.record === record).sort((a, b) => a.place - b.place),
      w,
      wait,
      head.asked,
    );
    if (i === 0) {
      if (!ok) {
        // The first one goes alone for exactly this reason.
        db.run(
          "UPDATE replays SET state = 'stopped', note = ?, ended = ? WHERE id = ?",
          'The first one couldn’t be confirmed, so the others were not sent',
          w.ask.now(),
          replay,
        );
        db.run(
          "UPDATE sends SET state = 'refused', note = 'Not sent, because the first one wasn’t confirmed' WHERE replay = ? AND state = 'planned'",
          replay,
        );
        store.note(
          'Nonefell',
          'stopped after the first one, because it couldn’t be confirmed',
          head.flow,
        );
        return;
      }
      db.run("UPDATE replays SET state = 'rest' WHERE id = ? AND state = 'first'", replay);
    }
  }
  db.run("UPDATE replays SET state = 'done', ended = ? WHERE id = ?", w.ask.now(), replay);
}

const toSend = (r: SendRow): Send => ({
  id: r.id,
  record: r.record,
  end: r.end,
  by: r.way,
  key: r.key,
  state: r.state,
  attempts: r.attempts,
  ...(r.left_at === null ? {} : { leftAt: r.left_at }),
  ...(r.note ? { note: r.note } : {}),
});

async function putOne(
  store: ClientStore,
  work: Work,
  record: string,
  sends: readonly SendRow[],
  w: Watcher,
  wait: (ms: number) => Promise<void>,
  approved: number,
): Promise<boolean> {
  const { db } = store;
  /** What this process believes the journal says. If it says something else, another one is at work. */
  let held: Pick<Send, 'state' | 'attempts'> = { state: 'planned', attempts: 0 };
  const save = (s: Send, answer?: Json): void => {
    const written = db.run(
      'UPDATE sends SET state = ?, left_at = ?, attempts = ?, note = ?, answer = COALESCE(?, answer), done_at = ? WHERE id = ? AND state = ? AND attempts = ?',
      s.state,
      s.leftAt ?? null,
      s.attempts,
      s.note ?? null,
      answer ? store.lock(answer) : null,
      settled(s) ? w.ask.now() : null,
      s.id,
      held.state,
      held.attempts,
    );
    if (written !== 1) throw new Taken();
    held = s;
    db.run(
      'INSERT INTO made (key, state, at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET state = excluded.state, at = excluded.at',
      s.key,
      s.state,
      w.ask.now(),
    );
  };
  const [row] = rowsOf(store, work.flow.id, [record]);
  if (!row) return false;
  let base: { trigger: Json; answers: Record<string, Json> } | null = null;
  let good = true;
  for (const sendRow of sends) {
    let s = toSend(sendRow);
    held = s;
    const { connector, settings } = endOf(store, w.ends, s.end);
    const protection = work.protections.get(s.end)!;
    const d = work.promise.to.find((x) => x.end === s.end)!;
    let looked = false;
    for (let turn = 0; !settled(s) && turn < 40; turn += 1) {
      const act = nextAct(s, protection, w.ask.now(), looked);
      if (act.act === 'done') break;
      if (act.act === 'wait') {
        await wait(Math.max(0, act.until - w.ask.now()));
        continue;
      }
      try {
        const known: { trigger: Json; answers: Record<string, Json> } =
          base ??
          (await triggerFor(store, work, row, w).then((b) => ({
            trigger: b.trigger,
            answers: { ...b.answers },
          })));
        base = known;
        for (const done of db.all<SendRow>(
          'SELECT * FROM sends WHERE replay = ? AND record = ? AND answer IS NOT NULL',
          sendRow.replay,
          record,
        ))
          known.answers[done.step] ??= store.unlock<Json>(done.answer!);
        const { body } = rebuild(work.map, work.targets[s.end]!, known.trigger, known.answers);
        const value = idOf(known.trigger, body, d.identity!);
        if (act.act === 'send') {
          const changed = work.changed(work.targets[s.end]!) > approved;
          if (changed || (sendRow.seen !== null && sealOfBody(body) !== sendRow.seen))
            throw new Refused(
              changed
                ? 'The flow was changed after this was approved. Look at the message again'
                : 'The message would say something else than the one that was approved',
            );
          // Written down first. If the power goes now, the next start knows that this may have left.
          // The same stroke makes sure that no other process sends it as well.
          s = leaving(s, w.ask.now());
          save(s);
          const reply = await connector.send!(settings, w.ask, {
            body,
            key: s.key,
            identity: { field: d.identity!.to, value },
          }).catch((e: unknown) => {
            if (e instanceof Trouble) return null;
            throw e;
          });
          if (reply === null) s = hear(s, protection, { heard: 'no-answer' }, w.ask.now());
          else if (reply.ok) {
            s = hear(s, protection, { heard: 'accepted' }, w.ask.now());
            save(s, reply.answer);
            continue;
          } else s = hear(s, protection, { heard: 'rejected', why: reply.why }, w.ask.now());
          looked = false;
          save(s);
          if (reply === null) await wait(400 * 2 ** s.attempts);
        } else {
          const found = await findOne(connector, settings, w, d.identity!.to, value, row.at);
          looked = true;
          s = hear(
            s,
            protection,
            found === 'unknown'
              ? { heard: 'cannot-look', why: 'It couldn’t be looked up' }
              : { heard: found ? 'found' : 'not-found' },
            w.ask.now(),
          );
          save(s, found && found !== 'unknown' ? (found.row as Json) : undefined);
          if (s.state === 'sent') await wait(1_000);
        }
      } catch (error) {
        if (error instanceof Trouble) {
          // Reading failed. Nothing was sent in this turn, so it is safe to wait and try again.
          looked = false;
          await wait(500 * 2 ** Math.min(turn, 6));
          continue;
        }
        if (!(error instanceof Unreadable) && !(error instanceof Refused)) throw error;
        s = { ...s, state: s.attempts > 0 ? 'unsure' : 'refused', note: error.message };
        save(s);
      }
    }
    if (!settled(s)) {
      s = { ...s, state: s.attempts > 0 ? 'unsure' : 'refused', note: 'It took too long' };
      save(s);
    }
    if (s.state === 'unsure')
      store.note(
        'Nonefell',
        `can't say whether one ${d.noun.one} was made. A person has to look`,
        work.flow.id,
      );
    // Later things may need this one, and half a record is worse than a clear stop.
    if (!['confirmed', 'was-there'].includes(s.state)) {
      good = false;
      db.run(
        "UPDATE sends SET state = 'refused', note = ?, done_at = ? WHERE replay = ? AND record = ? AND state = 'planned'",
        `Not sent, because the ${d.noun.one} before it didn’t go through`,
        w.ask.now(),
        sendRow.replay,
        record,
      );
      break;
    }
  }
  return good;
}

/** The ID to look for at the far end. If the message names one itself, both have to agree. */
function idOf(trigger: Json, body: Json, pair: FieldPair): string {
  const flat = flatten(trigger);
  const raw = flat[pair.from] ?? flat[`body.${pair.from}`];
  if (raw === undefined || String(raw).trim() === '')
    throw new Refused(`The record has no “${pair.from}”, so nobody could find it afterwards`);
  const inside = flatten(body)[pair.to];
  if (
    inside !== undefined &&
    canonical(inside, pair.as === 'last-part' ? pair.as : 'same') !== canonical(raw, pair.as)
  )
    throw new Refused(`It would be sent with another “${pair.to}”`);
  return inside === undefined ? (pair.as ? canonical(raw, pair.as) : String(raw)) : String(inside);
}

async function findOne(
  connector: End,
  settings: Settings,
  w: Watcher,
  field: string,
  value: string,
  since: number,
): Promise<SeenRow | null | 'unknown'> {
  try {
    if (connector.find) return await connector.find(settings, w.ask, field, value);
    const rows = await listSince(connector, settings, since - 60_000, w);
    for (const [id, row] of rows)
      if (String(flatten(row)[field] ?? '') === value) return { id, at: since, row };
    return null;
  } catch (error) {
    if (error instanceof Trouble) return 'unknown';
    throw error;
  }
}
