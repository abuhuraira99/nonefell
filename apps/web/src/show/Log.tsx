import { useMemo, useState } from 'preact/hooks';
import { count, day, dayClock, took } from '../lib/words.ts';
import type { RunLog } from './ask.ts';

/** The run log as everyone knows it. Everything in it is true, and it doesn't help. */
export function Log({ log: week }: { log: RunLog | null }) {
  const [only, setOnly] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  // Enough for the first look. The rest is added while somebody scrolls.
  const [many, setMany] = useState(28);
  const runs = useMemo(() => (week ? [...week.runs].reverse() : []), [week]);
  const days = useMemo(() => [...new Set(runs.map((r) => day(r.at)))].reverse(), [runs]);
  const slow = useMemo(() => Math.max(1, ...runs.map((r) => r.runMs)), [runs]);
  const shown = only === null ? runs : runs.filter((r) => day(r.at) === only);
  return (
    <div class="log">
      <div class="log-head">
        <h2>
          Run log
          <small>{week ? `${week.shop}, an invented shop` : ' '}</small>
        </h2>
        <ul class="week" aria-label="Runs per day">
          {(week ? days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']).map((d) => {
            const list = runs.filter((r) => day(r.at) === d).reverse();
            return (
              <li key={d}>
                <button
                  type="button"
                  aria-pressed={only === d}
                  onClick={() => setOnly(only === d ? null : d)}
                >
                  <span class="ticks" aria-hidden="true">
                    {list.map((r) => (
                      <i
                        key={r.runId}
                        style={{ height: `${26 + 74 * Math.sqrt(r.runMs / slow)}%` }}
                      />
                    ))}
                  </span>
                  <span>
                    {d} <small>{list.length || ''}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p class="tally">
          <b>{week ? count(shown.length) : '200'}</b> success
          <b>0</b> failed
        </p>
      </div>
      <ol
        class="runs"
        tabIndex={0}
        aria-label="Runs"
        onScroll={(e) => {
          const o = e.currentTarget;
          if (many < shown.length && o.scrollTop + o.clientHeight * 2 > o.scrollHeight)
            setMany(many + 40);
        }}
      >
        {week
          ? shown.slice(0, many).map((r) => (
              <li key={r.runId}>
                <button
                  type="button"
                  aria-expanded={open === r.runId}
                  onClick={() => setOpen(open === r.runId ? null : r.runId)}
                >
                  <Tick />
                  <b>Run {r.runId}</b>
                  <span>{dayClock(r.at)}</span>
                  <span class="ok">Success</span>
                  <span class="long">
                    <i style={{ width: `${8 + 92 * Math.sqrt(r.runMs / slow)}%` }} />
                    <em>{took(r.runMs)}</em>
                  </span>
                </button>
                {open === r.runId && (
                  <p>Started by a webhook call. Finished without errors. Status: success.</p>
                )}
              </li>
            ))
          : Array.from({ length: 12 }, (_, i) => (
              <li key={i} class="blank">
                <span />
              </li>
            ))}
      </ol>
    </div>
  );
}

const Tick = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="var(--line)" />
    <path
      d="m7.4 12.4 3.2 3.2 6-6.6"
      fill="none"
      stroke="var(--sheet)"
      stroke-width="2.6"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
);
