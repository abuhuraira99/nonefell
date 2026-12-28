import { useState } from 'preact/hooks';
import { count } from '../lib/words.ts';
import { Arrow } from '../show/Order.tsx';
import { get, post } from './api.ts';
import { useLoad, useTask, Waiting, Wrong } from './kit.tsx';

export interface ReportView {
  readonly client: string;
  readonly month: string;
  readonly until: number;
  /** The agency that looks after this client. */
  readonly agency?: string;
  readonly running: boolean;
  readonly flows: readonly {
    readonly id: string;
    readonly name: string;
    readonly promise: string;
    readonly since: number;
    readonly noun: { readonly one: string; readonly many: string };
    readonly followed: number;
    readonly landed: number;
    readonly days: readonly {
      readonly day: string;
      readonly followed: number;
      readonly landed: number;
    }[];
  }[];
  readonly losses: readonly {
    readonly flow: string;
    readonly headline: string;
    readonly because: string;
    readonly still?: boolean;
    readonly records: number;
    readonly firstAt: number;
    readonly foundAt: number;
    readonly closed: number | null;
    readonly how: string | null;
    readonly putBack: number;
    readonly open: number;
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

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const monthName = (m: string): string =>
  `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export const move = (m: string, by: number): string => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};
const date = (t: number): string =>
  new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const span = (ms: number): string => {
  const m = Math.round(ms / 60_000);
  if (m < 2) return 'a minute';
  if (m < 90) return `${m} minutes`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} hours` : `${Math.round(h / 24)} days`;
};

/** A month a client can read who has never heard of the platform behind it. */
export function Sheet({ r }: { r: ReportView }) {
  const t = r.totals;
  const [first] = r.flows;
  const many = r.flows.length === 1 && first ? first.noun.many : 'records';
  return (
    <article class="month">
      <h2>
        {t.followed === 0
          ? r.flows.every((f) => f.since >= r.until)
            ? 'Not followed yet'
            : 'A quiet month'
          : t.lost === 0
            ? 'None fell.'
            : t.putBack === t.lost
              ? 'All of them arrived in the end'
              : `${count(t.lost - t.putBack)} still missing`}
      </h2>
      <p class="story-line">
        {monthName(r.month)}
        {r.running && ', so far'}.{' '}
        {t.followed === 0 &&
          (r.flows.every((f) => f.since >= r.until)
            ? 'Following began later.'
            : 'Nothing came in.')}
      </p>
      {t.followed > 0 && (
        <dl class="three">
          <div>
            <dt>{many} came in</dt>
            <dd>{count(t.followed)}</dd>
          </div>
          <div>
            <dt>went wrong on the way</dt>
            <dd>{count(t.lost)}</dd>
          </div>
          <div>
            <dt>put back</dt>
            <dd>{count(t.putBack)}</dd>
          </div>
        </dl>
      )}
      {r.flows.map((f, i) => (
        <section key={f.id} class="flow-month">
          <h3>{f.name}</h3>
          {(i === 0 || r.flows[i - 1]!.promise !== f.promise) && <p>{f.promise}</p>}
          <Month days={f.days} month={r.month} />
          <p class="count">
            <b>{count(f.landed)}</b> of {count(f.followed)} landed
          </p>
        </section>
      ))}
      {r.losses.length > 0 && (
        <section>
          <h3>What went wrong, and what was done</h3>
          <ul class="told">
            {r.losses.map((l, i) => (
              <li key={i}>
                <b>{l.headline}</b>
                <p>
                  {l.because} It began on {date(l.firstAt)} and was found{' '}
                  {span(l.foundAt - l.firstAt)} later.
                  {l.value &&
                    ` Together they were worth ${l.value.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`}
                </p>
                <span>
                  {l.closed
                    ? `${l.putBack > 0 ? `${l.putBack} put back` : (l.how ?? 'closed')}, ${span(l.closed - l.foundAt)} after it was found`
                    : `${l.open} still open`}
                  {l.still && '. The automation itself still has to be corrected'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p class="how">
        Every figure is counted from single records. None is an estimate.
        {r.agency && ` Your automations are looked after by ${r.agency}.`}
      </p>
    </article>
  );
}

/** One hop per day. A day on which something is still missing dips under the line. */
function Month({ days, month }: { days: ReportView['flows'][number]['days']; month: string }) {
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const busy = days.filter((d) => d.followed > 0).map((d) => Number(d.day.slice(8)));
  // Days before the flow was followed have nothing to say. Ten are the least that still look like a line.
  const last = month === new Date().toISOString().slice(0, 7) ? Math.max(...busy, 1) : end;
  const start = Math.max(1, Math.min(Math.min(...busy, last), last - 9));
  const n = Math.max(10, last - start + 1);
  const by = new Map(days.map((d) => [Number(d.day.slice(8)), d]));
  const most = Math.max(1, ...days.map((d) => d.followed));
  const w = 1000 / n;
  const y = 104;
  return (
    <svg
      class="days"
      viewBox="0 0 1000 164"
      role="img"
      aria-label={`Records per day in ${monthName(month)}`}
    >
      {Array.from({ length: n }, (_, i) => {
        const d = by.get(start + i);
        const x = i * w;
        if (!d || d.followed === 0)
          return <path key={i} class="idle" d={`M${x + 5} ${y}H${x + w - 5}`} />;
        const high = 14 + 78 * Math.sqrt(d.followed / most);
        const gone = d.followed - d.landed;
        return (
          <g key={i}>
            <path
              class="hop"
              d={`M${x + 3} ${y}C${x + w * 0.24} ${y - high * 1.33} ${x + w * 0.76} ${y - high * 1.33} ${x + w - 3} ${y}`}
            >
              <title>{`${start + i}: ${d.landed} of ${d.followed} landed`}</title>
            </path>
            {gone > 0 && (
              <>
                <path class="drop" d={`M${x + w / 2} ${y + 3}V${y + 26}`} />
                <circle cx={x + w / 2} cy={y + 34} r="8" />
              </>
            )}
          </g>
        );
      })}
      {Array.from({ length: n }, (_, i) => i)
        .filter((i) => i % Math.ceil(n / 10) === 0)
        .map((i) => (
          <text key={i} x={(i + 0.5) * w} y="160">
            {start + i}
          </text>
        ))}
    </svg>
  );
}

export function Report({ client, reader = false }: { client: string; reader?: boolean }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const { data, error } = useLoad(
    () => get<ReportView>(`c/${client}/report/${month}`),
    [client, month],
  );
  const [link, setLink] = useState('');
  const task = useTask();
  return (
    <section class="report">
      <header>
        <h1>{data?.client ?? 'Report'}</h1>
        <div class="turn">
          <button
            class="ring"
            type="button"
            onClick={() => (setLink(''), setMonth(move(month, -1)))}
            aria-label="Month before"
          >
            <Arrow />
          </button>
          <span>{monthName(month)}</span>
          <button
            class="ring"
            type="button"
            disabled={month >= new Date().toISOString().slice(0, 7)}
            onClick={() => (setLink(''), setMonth(move(month, 1)))}
            aria-label="Month after"
          >
            <Arrow right />
          </button>
        </div>
        <button class="quiet" type="button" onClick={() => print()}>
          Print or save as PDF
        </button>
        <button
          hidden={reader}
          class="press"
          type="button"
          disabled={task.busy}
          onClick={() =>
            void task.run(async () => {
              const r = await post<{ link: string }>(`c/${client}/report/${month}`);
              setLink(r.link);
              await navigator.clipboard?.writeText(r.link).catch(() => undefined);
            })
          }
        >
          Make a link for the client
        </button>
      </header>
      {link && (
        <p class="address on-page">
          Copied. It opens this month only, for 60 days: <code>{link}</code>
        </p>
      )}
      <Wrong words={task.error || error} />
      <div class="slate">{data ? <Sheet r={data} /> : <Waiting />}</div>
    </section>
  );
}
