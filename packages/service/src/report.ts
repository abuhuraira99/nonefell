import { forOwner, sentenceText, type Loss, type Promise_ } from '@nonefell/engine';
import type { ClientStore } from './store.ts';
import { stillBroken, versionsOf } from './watch.ts';

export interface Report {
  readonly client: string;
  readonly month: string;
  readonly from: number;
  readonly until: number;
  /** The month isn't over yet. */
  readonly running: boolean;
  readonly flows: readonly {
    readonly id: string;
    readonly name: string;
    readonly promise: string;
    readonly noun: { readonly one: string; readonly many: string };
    readonly followed: number;
    readonly landed: number;
    readonly days: readonly {
      readonly day: string;
      readonly followed: number;
      readonly landed: number;
    }[];
    readonly since: number;
  }[];
  readonly losses: readonly {
    readonly flow: string;
    readonly headline: string;
    readonly because: string;
    /** Everything is back, and the flow itself still has to be corrected. */
    readonly still: boolean;
    readonly records: number;
    readonly firstAt: number;
    readonly foundAt: number;
    readonly closed: number | null;
    readonly how: string | null;
    readonly putBack: number;
    readonly open: number;
    /** Only when the records really carry an amount that may be kept. */
    readonly value: { readonly amount: number; readonly field: string } | null;
  }[];
  readonly totals: {
    readonly followed: number;
    readonly landed: number;
    readonly lost: number;
    readonly putBack: number;
    readonly open: number;
    readonly typicalFindMs: number | null;
    readonly typicalFixMs: number | null;
  };
}

/** The month as a client reads it. Every figure is counted from records, none is estimated. */
export function monthly(store: ClientStore, client: string, month: string, now: number): Report {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw new Error('A month looks like 2026-12');
  const [y, m] = month.split('-').map(Number) as [number, number];
  const from = Date.UTC(y, m - 1, 1);
  const until = Date.UTC(y, m, 1);
  const { db } = store;
  const flows = db
    .all<{ id: string; name: string; promise: string; follow_from: number }>(
      'SELECT id, name, promise, follow_from FROM flows WHERE created < ? ORDER BY name',
      until,
    )
    .map((f) => {
      const p = JSON.parse(f.promise) as Promise_;
      const days = db.all<{ day: string; followed: number; landed: number }>(
        'SELECT day, followed, landed FROM days WHERE flow = ? AND day LIKE ? ORDER BY day',
        f.id,
        `${month}-%`,
      );
      return {
        id: f.id,
        name: f.name,
        promise: sentenceText(p),
        noun: p.noun,
        days,
        followed: days.reduce((n, d) => n + d.followed, 0),
        landed: days.reduce((n, d) => n + d.landed, 0),
        since: f.follow_from,
      };
    });
  const losses = db
    .all<{
      id: string;
      flow: string;
      headline: string;
      because: string;
      loss: string;
      opened: number;
      first_at: number;
      closed: number | null;
      how_closed: string | null;
      flow_name: string;
      promise: string;
      verdict: string | null;
    }>(
      "SELECT i.*, f.name AS flow_name, f.promise FROM incidents i JOIN flows f ON f.id = i.flow WHERE i.kind = 'loss' AND COALESCE(i.verdict, '') != 'false-alarm' AND i.first_at >= ? AND i.first_at < ? ORDER BY i.first_at",
      from,
      until,
    )
    .map((i) => {
      const n = (sql: string): number => db.one<{ n: number }>(sql, i.id)!.n;
      const records = n('SELECT count(*) AS n FROM incident_records WHERE incident = ?');
      const putBack = n(
        "SELECT count(DISTINCT s.record) AS n FROM sends s JOIN incident_records r ON r.record = s.record WHERE r.incident = ? AND s.state = 'confirmed'",
      );
      const open =
        i.closed === null
          ? n(
              "SELECT count(*) AS n FROM incident_records r JOIN departures d ON d.id = r.record WHERE r.incident = ? AND d.state NOT IN ('landed', 'not-promised')",
            )
          : 0;
      const promise = JSON.parse(i.promise) as Promise_;
      const cause = (JSON.parse(i.loss) as Loss).causes[0]!;
      return {
        flow: i.flow_name,
        headline: i.headline,
        because: forOwner(cause, { promise, step: (id) => id }),
        still: i.closed !== null && stillBroken(versionsOf(store, i.flow), { kind: 'loss', ...i }),
        records,
        firstAt: i.first_at,
        foundAt: i.opened,
        closed: i.closed,
        how: i.how_closed,
        putBack,
        open,
        value: valueOf(store, i.flow, i.id),
      };
    });
  const middle = (list: number[]): number | null =>
    list.length === 0 ? null : list.sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
  return {
    client,
    month,
    from,
    until,
    running: now < until,
    flows,
    losses,
    totals: {
      followed: flows.reduce((s, f) => s + f.followed, 0),
      landed: flows.reduce((s, f) => s + f.landed, 0),
      // One record can be part of two incidents. It was lost once.
      lost: db.one<{ n: number }>(
        "SELECT count(DISTINCT i.flow || '|' || r.record) AS n FROM incidents i JOIN incident_records r ON r.incident = i.id WHERE i.kind = 'loss' AND COALESCE(i.verdict, '') != 'false-alarm' AND i.first_at >= ? AND i.first_at < ?",
        from,
        until,
      )!.n,
      putBack: losses.reduce((s, l) => s + l.putBack, 0),
      open: losses.reduce((s, l) => s + l.open, 0),
      typicalFindMs: middle(losses.map((l) => Math.max(0, l.foundAt - l.firstAt))),
      typicalFixMs: middle(
        losses.filter((l) => l.closed !== null).map((l) => l.closed! - l.foundAt),
      ),
    },
  };
}

/** Adds up a kept amount field. Without one, there is no figure at all. */
export function valueOf(
  store: ClientStore,
  flow: string,
  incident: string,
): { amount: number; field: string } | null {
  const keep = JSON.parse(
    store.db.one<{ keep: string }>('SELECT keep FROM flows WHERE id = ?', flow)!.keep,
  ) as string[];
  const field = keep.find((k) => /(?:^|[._])(?:total|amount|value|price)$/i.test(k));
  if (!field) return null;
  const rows = store.db.all<{ v: string | null }>(
    'SELECT json_extract(d.cells, ?) AS v FROM incident_records r JOIN departures d ON d.id = r.record AND d.flow = ? WHERE r.incident = ?',
    `$."${field.replaceAll('"', '')}".v`,
    flow,
    incident,
  );
  const amounts = rows.map((r) => Number(String(r.v ?? '').replace(/[^\d.-]/g, '')));
  if (
    amounts.length === 0 ||
    rows.some((r) => r.v === null) ||
    amounts.some((a) => !Number.isFinite(a))
  )
    return null;
  return { amount: Math.round(amounts.reduce((a, b) => a + b, 0) * 100) / 100, field };
}
