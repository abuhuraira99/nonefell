import { count } from '../lib/words.ts';
import { Machine } from '../show/Goods.tsx';
import { get, type DeskView, type FlowLine, type Me } from './api.ts';
import { Walk, Week } from './Walk.tsx';
import { go, since, useLoad, Waiting, Wrong } from './kit.tsx';

/** Every flow of every client. The ones that need somebody come first. */
export function Desk({ me }: { me: Me }) {
  const { data, error } = useLoad(
    () => Promise.all(me.clients.map((c) => get<DeskView>(`c/${c.id}`))),
    [me],
    15_000,
  );
  if (error && !data) return <Wrong words={error} />;
  if (!data) return <Waiting />;
  const lines = data.flatMap((d) => d.flows.map((f) => ({ d, f })));
  const fell = lines.filter((l) => l.f.open.length > 0);
  const still = lines.filter((l) => l.f.open.length === 0 && l.f.still !== null);
  const calm = lines.filter((l) => l.f.open.length === 0 && l.f.still === null);
  const need = fell.length + still.length;
  const landed = lines.reduce((n, l) => n + l.f.landed, 0);
  if (lines.length === 0) return <First me={me} desks={data} />;
  return (
    <section class="desk">
      <header>
        <h1>
          {need === 0 ? 'None fell.' : need === 1 ? 'One flow needs you' : `${need} flows need you`}
        </h1>
        <p>
          {count(landed)} records landed in the last seven days, in {lines.length}{' '}
          {lines.length === 1 ? 'flow' : 'flows'}.
        </p>
      </header>
      {!me.told && me.person.role === 'owner' && (
        <p class="nudge">
          Nobody is told when something falls. <a href="#/settings">Set up an alert</a>
        </p>
      )}
      {error && <Wrong words={error} />}
      {fell.length > 0 && (
        <ul class="trouble">
          {fell.map(({ d, f }) => (
            <li key={f.id}>
              <a href={`#/c/${d.client.id}/f/${f.id}`}>
                <Walk
                  way={f.way}
                  step={f.open.find((o) => o.kind === 'loss')?.step ?? null}
                  noun={f.noun.one}
                  fallen={
                    f.open.some((o) => o.kind === 'loss') ? Math.max(1, f.followed - f.landed) : 0
                  }
                />
                <div class="tell">
                  <b>{f.open[0]!.headline}</b>
                  <p>{f.open[0]!.because}</p>
                  <span>
                    {d.client.name}, {f.name}
                  </span>
                </div>
                <div class="when">
                  <Week days={f.days} />
                  <span>
                    {count(f.landed)} of {count(f.followed)} landed
                    {f.open.length > 1 && `, ${f.open.length - 1} more to look at`}
                  </span>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
      {still.length > 0 && (
        <ul class="mends">
          {still.map(({ d, f }) => (
            <li key={f.id}>
              <a href={`#/c/${d.client.id}/f/${f.id}/i/${f.still!.id}`}>
                <b>All {f.noun.many} are back. The flow isn’t mended yet</b>
                <p>{f.still!.mend}</p>
                <span>
                  {d.client.name}, {f.name}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <div class="slate">
        {data.map((d) => {
          const own = calm.filter((l) => l.d === d).map((l) => l.f);
          return (
            <section key={d.client.id} class="client">
              <header>
                <h2>{d.client.name}</h2>
                <nav aria-label={d.client.name}>
                  <a class="quiet in small" href={`#/c/${d.client.id}/report`}>
                    Report
                  </a>
                  <a class="quiet in small" href={`#/c/${d.client.id}/connect`}>
                    Follow another flow
                  </a>
                </nav>
              </header>
              {own.length === 0 ? (
                <p class="none">
                  {d.flows.length === 0
                    ? 'No flow is followed yet.'
                    : 'All of its flows are listed above.'}
                </p>
              ) : (
                <ul>
                  {own.map((f) => (
                    <Calm key={f.id} f={f} client={d.client.id} now={d.now} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}

function Calm({ f, client, now }: { f: FlowLine; client: string; now: number }) {
  return (
    <li>
      <a href={`#/c/${client}/f/${f.id}`}>
        <Week days={f.days} />
        <b>{f.name}</b>
        <span>
          {f.paused
            ? 'Paused'
            : f.followed === 0
              ? 'Nothing came in this week'
              : f.landed === f.followed
                ? `All ${count(f.followed)} landed`
                : `${count(f.landed)} of ${count(f.followed)} landed`}
        </span>
        <span class="when">
          {!f.looked
            ? 'not looked at yet'
            : now - f.looked > 300_000
              ? `looked ${since(f.looked, now)}`
              : ''}
        </span>
      </a>
    </li>
  );
}

function First({ me, desks }: { me: Me; desks: readonly DeskView[] }) {
  const client = desks[0]?.client;
  return (
    <section class="desk">
      <header>
        <h1>Nothing is followed yet</h1>
        <p>Start with one flow that matters: the one a customer would notice first.</p>
      </header>
      <div class="slate first">
        <div class="row-of" aria-hidden="true">
          {(['door', 'gate', 'printer', 'sheet', 'post'] as const).map((k) => (
            <Machine key={k} kind={k} />
          ))}
        </div>
        {client ? (
          <button class="press" type="button" onClick={() => go(`/c/${client.id}/connect`)}>
            Follow the first flow
          </button>
        ) : me.person.role === 'owner' ? (
          <button class="press" type="button" onClick={() => go('/settings')}>
            Add a client first
          </button>
        ) : (
          <p>The owner hasn’t given you a client yet.</p>
        )}
      </div>
    </section>
  );
}
