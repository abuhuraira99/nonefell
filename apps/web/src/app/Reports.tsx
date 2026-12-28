import { useState } from 'preact/hooks';
import { count } from '../lib/words.ts';
import { Arrow } from '../show/Order.tsx';
import { get, post, type Me } from './api.ts';
import { useLoad, useTask, Waiting, Wrong } from './kit.tsx';
import { monthName, move, type ReportView } from './Report.tsx';

/** The end of the month for all clients at once. */
export function Reports({ me }: { me: Me }) {
  const now = new Date();
  const [month, setMonth] = useState(
    // In the first days of a month everybody wants the one before.
    now.getUTCDate() < 11 ? move(now.toISOString().slice(0, 7), -1) : now.toISOString().slice(0, 7),
  );
  const { data, error } = useLoad(
    () =>
      Promise.all(
        me.clients.map(async (c) => ({
          c,
          r: await get<ReportView>(`c/${c.id}/report/${month}`),
        })),
      ),
    [me, month],
  );
  const [links, setLinks] = useState<Readonly<Record<string, string>>>({});
  const [copied, setCopied] = useState(false);
  const task = useTask();
  const turn = (by: number): void => {
    setLinks({});
    setCopied(false);
    setMonth(move(month, by));
  };
  const make = (): void =>
    void task.run(async () => {
      const made: Record<string, string> = {};
      for (const { c, r } of data ?? [])
        if (r.totals.followed > 0)
          made[c.id] = (await post<{ link: string }>(`c/${c.id}/report/${month}`)).link;
      setLinks(made);
      const lines = (data ?? [])
        .filter(({ c }) => made[c.id])
        .map(({ c }) => `${c.name}\t${made[c.id]}`);
      await navigator.clipboard
        ?.writeText(lines.join('\n'))
        .then(() => setCopied(true))
        .catch(() => undefined);
    });
  const ready = data?.filter(({ r }) => r.totals.followed > 0).length ?? 0;
  return (
    <section class="report">
      <header>
        <h1>Reports</h1>
        <div class="turn">
          <button class="ring" type="button" onClick={() => turn(-1)} aria-label="Month before">
            <Arrow />
          </button>
          <span>{monthName(month)}</span>
          <button
            class="ring"
            type="button"
            disabled={month >= now.toISOString().slice(0, 7)}
            onClick={() => turn(1)}
            aria-label="Month after"
          >
            <Arrow right />
          </button>
        </div>
        <button class="press" type="button" disabled={task.busy || ready === 0} onClick={make}>
          {task.busy
            ? 'Making the links'
            : `Make ${ready === 1 ? 'the link' : `all ${ready} links`}`}
        </button>
      </header>
      {copied && (
        <p class="address on-page">
          Copied, one line for each client: name and link. Each opens this month only, for 60 days.
        </p>
      )}
      <Wrong words={task.error || error} />
      <div class="slate">
        {!data ? (
          <Waiting />
        ) : (
          <ul class="rows months">
            {data.map(({ c, r }) => (
              <li key={c.id}>
                <b>{c.name}</b>
                <span>
                  {r.totals.followed === 0
                    ? 'Nothing to report'
                    : r.totals.lost === 0
                      ? `All ${count(r.totals.followed)} arrived`
                      : `${count(r.totals.followed)} came in, ${count(r.totals.lost)} went wrong, ${count(r.totals.putBack)} put back`}
                </span>
                <span class="acts">
                  {links[c.id] && (
                    <a class="plain" href={links[c.id]} target="_blank" rel="noreferrer">
                      Open as the client
                    </a>
                  )}
                  <a class="quiet in small" href={`#/c/${c.id}/report`}>
                    Read
                  </a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
