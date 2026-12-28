import { useState } from 'preact/hooks';
import { count, money } from '../lib/words.ts';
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
  const [want, setWant] = useState('');
  if (error && !data) return <Wrong words={error} />;
  if (!data) return <Waiting />;
  const every = data.flatMap((d) => d.flows.map((f) => ({ d, f })));
  const word = want.trim().toLowerCase();
  const fits = (l: { d: DeskView; f: FlowLine }): boolean =>
    word === '' ||
    `${l.d.client.name} ${l.f.name} ${l.f.open.map((o) => o.headline).join(' ')}`
      .toLowerCase()
      .includes(word);
  const lines = every.filter(fits);
  const crowd = data.length > 6 || every.length > 9;
  // The dearest first. Where no amount is kept, the number of records decides.
  const weight = (f: FlowLine): number =>
    f.open.reduce((n, o) => n + (o.worth ?? 0), 0) * 1_000 + (f.followed - f.landed);
  const fell = lines
    .filter((l) => l.f.open.length > 0)
    .sort((a, b) => weight(b.f) - weight(a.f) || a.f.name.localeCompare(b.f.name));
  const healed = lines
    .flatMap((l) => l.f.healed.filter((h) => h.id !== l.f.still?.id).map((h) => ({ ...l, h })))
    .sort((a, b) => b.h.closed - a.h.closed)
    .slice(0, 12);
  const still = lines.filter((l) => l.f.open.length === 0 && l.f.still !== null);
  const calm = lines.filter((l) => l.f.open.length === 0 && l.f.still === null);
  const need = fell.length + still.length;
  const landed = lines.reduce((n, l) => n + l.f.landed, 0);
  if (every.length === 0) return <First me={me} desks={data} />;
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
        {crowd && (
          <input
            type="search"
            class="find"
            value={want}
            placeholder="Find a client or a flow"
            aria-label="Find a client or a flow"
            onInput={(e) => setWant(e.currentTarget.value)}
          />
        )}
      </header>
      {!me.told && me.person.role === 'owner' && (
        <p class="nudge">
          Nobody is told when something falls. <a href="#/settings">Set up an alert</a>
        </p>
      )}
      {error && <Wrong words={error} />}
      {fell.length > 0 && (
        <ul class="trouble">
          {fell.map(({ d, f }, i) => (
            <li key={f.id} data-small={i > 2}>
              <a href={`#/c/${d.client.id}/f/${f.id}`}>
                {i < 3 && (
                  <Walk
                    way={f.way}
                    step={f.open.find((o) => o.kind === 'loss')?.step ?? null}
                    noun={f.noun.one}
                    fallen={
                      f.open.some((o) => o.kind === 'loss') ? Math.max(1, f.followed - f.landed) : 0
                    }
                  />
                )}
                <div class="tell">
                  <b>{f.open[0]!.headline}</b>
                  <p>{f.open[0]!.because}</p>
                  <span>
                    {d.client.name}, {f.name}
                    {f.paused && ', paused'}
                  </span>
                  {f.open[0]!.byHand && <em>By hand only. {f.open[0]!.byHand}</em>}
                </div>
                <div class="when">
                  {f.open[0]!.worth ? <strong>{money(f.open[0]!.worth)}</strong> : null}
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
        <section class="mends">
          <h2>Back, and not mended yet</h2>
          <p>
            Everything arrived in the end. The next one falls too, until somebody changes the flow.
          </p>
          <ul>
            {still.map(({ d, f }) => (
              <li key={f.id}>
                <a href={`#/c/${d.client.id}/f/${f.id}/i/${f.still!.id}`}>
                  <b>
                    {d.client.name}, {f.name}
                  </b>
                  <span>{f.still!.mend}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div class="slate">
        {crowd ? (
          <Crowd data={data} calm={calm} word={word} />
        ) : (
          data.map((d) => (
            <One key={d.client.id} d={d} own={calm.filter((l) => l.d === d).map((l) => l.f)} />
          ))
        )}
        {healed.length > 0 && (
          <section class="past">
            <h2>Healed in the last seven days</h2>
            <ul>
              {healed.map(({ d, f, h }) => (
                <li key={h.id}>
                  <a href={`#/c/${d.client.id}/f/${f.id}/i/${h.id}`}>
                    <b>
                      {d.client.name}, {f.name}
                    </b>
                    <span>{h.headline}</span>
                    <em>
                      {h.how_closed}, {since(h.closed, d.now)}
                    </em>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}

function One({ d, own }: { d: DeskView; own: readonly FlowLine[] }) {
  return (
    <section class="client">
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
          {d.flows.length === 0 ? 'No flow is followed yet.' : 'All of its flows are listed above.'}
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
}

/** Many clients: one line for each flow that is fine, so that thirty fit on two screens. */
function Crowd({
  data,
  calm,
  word,
}: {
  data: readonly DeskView[];
  calm: readonly { readonly d: DeskView; readonly f: FlowLine }[];
  word: string;
}) {
  const idle = data.filter(
    (d) => d.flows.length === 0 && d.client.name.toLowerCase().includes(word),
  );
  return (
    <section class="crowd">
      <h2>Fine</h2>
      {calm.length === 0 && idle.length === 0 && <p class="none">Nothing here fits that.</p>}
      <ul>
        {calm.map(({ d, f }) => (
          <li key={f.id}>
            <a href={`#/c/${d.client.id}/f/${f.id}`}>
              <Week days={f.days} />
              <b>{d.client.name}</b>
              <span>{f.name}</span>
              <span>{stateOf(f)}</span>
            </a>
            <a class="plain" href={`#/c/${d.client.id}/connect`}>
              Add a flow
            </a>
          </li>
        ))}
        {idle.map((d) => (
          <li key={d.client.id}>
            <a href={`#/c/${d.client.id}/connect`}>
              <span />
              <b>{d.client.name}</b>
              <span>No flow is followed yet</span>
              <span>Follow the first one</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const stateOf = (f: FlowLine): string =>
  f.paused
    ? 'Paused, nobody is watching'
    : f.followed === 0
      ? 'Nothing came in this week'
      : f.landed === f.followed
        ? `All ${count(f.followed)} landed`
        : `${count(f.landed)} of ${count(f.followed)} landed`;

function Calm({ f, client, now }: { f: FlowLine; client: string; now: number }) {
  return (
    <li>
      <a href={`#/c/${client}/f/${f.id}`}>
        <Week days={f.days} />
        <b>{f.name}</b>
        <span>{stateOf(f)}</span>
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
