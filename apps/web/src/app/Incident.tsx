import { useEffect, useMemo, useState } from 'preact/hooks';
import { because } from '@nonefell/engine';
import { clock, count, day, dayClock } from '../lib/words.ts';
import { Arrow } from '../show/Order.tsx';
import { get, post, type IncidentView, type Rehearsed, type ReplayView } from './api.ts';
import { Good, thingOf } from '../show/Goods.tsx';
import { Dots } from './Dots.tsx';
import { Homeward } from './Homeward.tsx';
import { Arrived, go, since, useLoad, useTask, Waiting, Wrong } from './kit.tsx';

const SURE = { sure: '', likely: 'Probably. ', possible: 'Perhaps. ' } as const;

/** One incident: what fell, why, and the way back. */
export function Incident({
  client,
  flow,
  id,
  name,
  maySend,
}: {
  client: string;
  flow: string;
  id: string;
  name: string;
  maySend: boolean;
}) {
  const base = `c/${client}/flows/${flow}`;
  const here = `/c/${client}/f/${flow}`;
  const {
    data: v,
    error,
    again,
  } = useLoad(() => get<IncidentView>(`${base}/incident/${id}`), [base, id]);
  const task = useTask();
  const [plan, setPlan] = useState<Rehearsed | null>(null);
  const [replay, setReplay] = useState<string | null>(null);
  // Somebody may come back while it is still being sent. Then this page shows that, and no button to send again.
  const running = v?.replays.find((r) => r.state === 'first' || r.state === 'rest')?.id ?? null;
  useEffect(() => {
    if (running) setReplay(running);
  }, [running]);
  if (error && !v) return <Wrong words={error} />;
  if (!v) return <Waiting />;
  const names = {
    promise: v.promise,
    step: (x: string) => v.steps.find((s) => s.id === x)?.name ?? x,
  };
  const [first, ...others] = v.causes;
  const [trait, ...traits] = v.inCommon;
  // The drawing says it already.
  const proof = first?.evidence.filter((e) => !trait || !/^\d+ of \d+/.test(e)) ?? [];
  // A second guess that says the same in other words is no second guess.
  const second = others.filter((c) => c.step !== first?.step);
  const states = new Set(v.records.map((r) => (r.state === 'missing' ? missingOf(r.legs, v) : '')));
  // When all of them lack the same things it is said once.
  const alike = states.size === 1 ? [...states][0]! : '';
  const lost = v.records.filter((r) => r.state === 'missing');
  const step = v.step ? names.step(v.step) : null;
  const change = v.culprit?.changes[0];
  const rehearse = (): void =>
    void task.run(async () =>
      setPlan(
        await post<Rehearsed>(`${base}/rehearse`, { records: lost.map((r) => r.id).slice(0, 200) }),
      ),
    );
  return (
    <section class="order incident">
      <header class="order-head">
        <a class="ring" href={`#${here}`} aria-label="Back to the flow">
          <Arrow />
        </a>
        <div class="words">
          <h1>{v.headline}</h1>
          <p>
            {name}. The first on {dayClock(v.first_at)}.{' '}
            {v.closed ? `Closed, ${v.how_closed}.` : `Found ${since(v.opened, Date.now())}.`}
          </p>
        </div>
      </header>
      {replay ? (
        <Going
          key={replay}
          base={base}
          id={replay}
          v={v}
          onDone={() => {
            setReplay(null);
            setPlan(null);
            again();
          }}
        />
      ) : plan ? (
        <Rehearsal
          plan={plan}
          v={v}
          busy={task.busy}
          error={task.error}
          onBack={() => setPlan(null)}
          onGo={(records) =>
            void task.run(async () =>
              setReplay(
                (
                  await post<{ replay: string }>(`${base}/approve`, {
                    records,
                    incident: v.id,
                    seen: Object.fromEntries(plan.rehearsals.map((r) => [r.record, r.seen])),
                  })
                ).replay,
              ),
            )
          }
        />
      ) : (
        <div class="slab">
          <div class="reasons">
            <div class="main">
              <h2>{step ? `They stopped at “${step}”` : 'Why'}</h2>
              <p class="big">
                {first
                  ? `${SURE[first.certainty]}${because(first, names).replace(/^They stopped at “[^”]*”\. /, '')}`
                  : v.because}
              </p>
              {first && proof.length > 0 && (
                <ul>
                  {proof.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
              {trait && <Dots s={trait} many={v.promise.noun.many} />}
            </div>
            {traits.length > 0 && (
              <div class="well">
                <h3>They also share this</h3>
                <ul>
                  {traits.slice(0, 3).map((s) => (
                    <li key={s.words}>{s.words}</li>
                  ))}
                </ul>
              </div>
            )}
            {change && (
              <div class="well">
                <h3>What was changed</h3>
                <p>
                  {change.words}, on {day(v.culprit!.at)} at {clock(v.culprit!.at)}. The first one
                  fell {v.culprit!.gap}.
                </p>
                {change.before !== undefined && (
                  <p class="turned">
                    <span>
                      <small>Before</small> {change.before}
                    </span>
                    <span>
                      <small>Now</small> {change.after}
                    </span>
                  </p>
                )}
              </div>
            )}
            {v.mend && (!v.closed || v.still) && (
              <div class="well">
                <h3>
                  {v.still ? 'The next one will fall too' : 'So that the next one doesn’t fall'}
                </h3>
                <p>{v.mend}</p>
                {v.still && (
                  <button
                    class="quiet in small"
                    type="button"
                    disabled={task.busy}
                    onClick={() =>
                      void task
                        .run(() => post(`${base}/verdict/${v.id}`, { verdict: 'mended' }))
                        .then(again)
                    }
                  >
                    It is mended
                  </button>
                )}
              </div>
            )}
            {second.length > 0 && (
              <div class="well">
                <h3>If it isn’t that</h3>
                <ul>
                  {second.map((c) => (
                    <li key={c.code}>{because(c, names)}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <h3 class="list-head">
            {count(v.records.length)}{' '}
            {v.records.length === 1 ? v.promise.noun.one : v.promise.noun.many}
            {alike && `, ${alike}`}
          </h3>
          <ul class="fell">
            {v.records.slice(0, 120).map((r) => (
              <li key={r.id} data-state={r.state}>
                <a href={`#${here}/r/${encodeURIComponent(r.id)}`}>
                  <Good name={thingOf(v.promise.noun.one)} size={26} />
                  <b>{r.label ?? dayClock(r.at)}</b>
                  <span>
                    {r.state === 'landed'
                      ? 'landed'
                      : r.state === 'missing'
                        ? alike
                          ? r.label
                            ? dayClock(r.at)
                            : ''
                          : missingOf(r.legs, v)
                        : r.state}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <Wrong words={task.error} />
          <div class="deed">
            <p>
              {v.closed
                ? v.how_closed === 'put back'
                  ? `All ${v.records.length} were put back, each of them once.`
                  : 'This has healed.'
                : lost.length === 0
                  ? 'Nothing here is missing, so there is nothing to put back.'
                  : maySend
                    ? 'You see exactly what would be sent before anything leaves.'
                    : 'You can look at this. Putting records back needs another permission.'}
            </p>
            {!v.closed && (
              <span class="acts">
                <button
                  class="quiet in"
                  type="button"
                  disabled={task.busy}
                  onClick={() =>
                    void task
                      .run(() => post(`${base}/verdict/${v.id}`, { verdict: 'accepted' }))
                      .then(() => go(here))
                  }
                >
                  Leave it as it is
                </button>
                {lost.length > 0 && maySend && (
                  <button class="press" type="button" disabled={task.busy} onClick={rehearse}>
                    {task.busy
                      ? 'Working out what is missing'
                      : `Put ${lost.length === 1 ? 'it' : `the ${lost.length}`} back`}
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const missingOf = (legs: IncidentView['records'][number]['legs'], v: IncidentView): string =>
  `without ${legs
    .filter((l) => l.state === 'missing')
    .map((l) => v.promise.to.find((d) => d.end === l.end)?.noun.one)

    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1')}`;

/** Shows every message, field by field, before one leaves. */
function Rehearsal({
  plan,
  v,
  busy,
  error,
  onBack,
  onGo,
}: {
  plan: Rehearsed;
  v: IncidentView;
  busy: boolean;
  error: string;
  onBack: () => void;
  onGo: (records: string[]) => void;
}) {
  const [at, setAt] = useState(0);
  const ready = plan.rehearsals.filter(
    (r) => r.steps.some((s) => s.do === 'send') && r.steps.every((s) => s.do !== 'refuse'),
  );
  const refused = plan.rehearsals.filter((r) => !ready.includes(r));
  const reasons = [
    ...new Set(
      refused.flatMap((r) =>
        r.steps.flatMap((s) => (s.do === 'refuse' ? [`${s.noun}: ${s.why}`] : [])),
      ),
    ),
  ];
  const r = ready[Math.min(at, ready.length - 1)] ?? refused[0]!;
  const label = v.records.find((x) => x.id === r.record)?.label ?? r.record;
  const sends = ready.reduce((n, x) => n + x.steps.filter((s) => s.do === 'send').length, 0);
  return (
    <div class="slab rehearsal">
      <div class="main">
        <Arrived>
          {ready.length === 0
            ? 'None of these can be put back safely'
            : `This is what would be sent, ${count(sends)} ${sends === 1 ? 'thing' : 'things'} in all`}
        </Arrived>
        {plan.proof.length > 0 && (
          <p>
            The way each is made was tested on{' '}
            {plan.proof
              .map((p) => `${p.tried} past ${v.promise.to.find((d) => d.end === p.end)?.noun.many}`)
              .join(', ')}
            .{' '}
            {plan.proof.every((p) => p.rebuilt === p.tried && p.tried > 0)
              ? 'All came out exactly the same.'
              : plan.proof
                  .filter((p) => p.trouble)
                  .map((p) => p.trouble)
                  .join('. ')}
          </p>
        )}
        {plan.proof.some((p) => p.unseen?.length) && (
          <p>
            {[...new Set(plan.proof.flatMap((p) => p.unseen ?? []))]
              .slice(0, 5)
              .map((f) => `“${f}”`)
              .join(', ')}{' '}
            can’t be read back at the far end, so nobody could compare that. Look at it yourself.
          </p>
        )}
        {reasons.length > 0 && (
          <ul class="reasons-not">
            {reasons.slice(0, 6).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
      </div>
      {ready.length > 0 && (
        <>
          <div class="which">
            <button
              class="ring in"
              type="button"
              disabled={at === 0}
              onClick={() => setAt(at - 1)}
              aria-label="Previous"
            >
              <Arrow />
            </button>
            <b>{label}</b>
            <span>
              {at + 1} of {ready.length}
            </span>
            <button
              class="ring in"
              type="button"
              disabled={at >= ready.length - 1}
              onClick={() => setAt(at + 1)}
              aria-label="Next"
            >
              <Arrow right />
            </button>
          </div>
          <ul class="messages">
            {r.steps.map((s) => (
              <li key={s.end} data-do={s.do}>
                <h3>{s.do === 'send' ? `One ${s.noun}` : s.noun}</h3>
                <p>{s.do === 'send' ? s.protection : s.why}</p>
                {s.body && (
                  <dl class="values">
                    {Object.entries(s.body).map(([k, x]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd data-value>{typeof x === 'object' ? JSON.stringify(x) : String(x)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {s.after && <p>Made right after the {s.after}, because it needs its number.</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      <Wrong words={error} />
      <div class="deed">
        <p>
          {ready.length === 0
            ? 'Nothing was sent.'
            : ready.length === 1
              ? 'It is read back at the far end.'
              : 'The first one goes alone and is read back. Then the rest go.'}
        </p>
        <span class="acts">
          <button class="quiet in" type="button" onClick={onBack}>
            Not now
          </button>
          {ready.length > 0 && (
            <button
              class="press"
              type="button"
              disabled={busy}
              onClick={() => onGo(ready.map((x) => x.record))}
            >
              {ready.length === 1 ? 'Send it' : `Send all ${ready.length}`}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

const HOME = new Set(['confirmed', 'was-there']);
const BAD = new Set(['failed', 'refused', 'unsure']);

/** Watches the replay while it happens. */
function Going({
  base,
  id,
  v,
  onDone,
}: {
  base: string;
  id: string;
  v: IncidentView;
  onDone: () => void;
}) {
  const [r, setR] = useState<ReplayView | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let old = false;
    const look = async (): Promise<void> => {
      try {
        const now = await get<ReplayView>(`${base}/replay/${id}`);
        if (old) return;
        setR(now);
        setError('');
        if (now.state === 'first' || now.state === 'rest') setTimeout(() => void look(), 450);
      } catch (e) {
        if (old) return;
        setError((e as Error).message);
        setTimeout(() => void look(), 2_000);
      }
    };
    void look();
    return () => {
      old = true;
    };
  }, [id]);
  const rows = useMemo(() => {
    const m = new Map<string, ReplayView['sends'][number][]>();
    for (const s of r?.sends ?? []) m.set(s.record, [...(m.get(s.record) ?? []), s]);
    return [...m];
  }, [r]);
  if (!r) return <Waiting words="Writing down what is about to happen" />;
  const done = rows.filter(([, s]) => s.every((x) => HOME.has(x.state))).length;
  const over = r.state === 'done' || r.state === 'stopped' || r.state === 'nothing';
  const unsure = r.sends.filter((s) => s.state === 'unsure').length;
  const labelOf = (id: string): string => v.records.find((x) => x.id === id)?.label ?? id;
  const noun = (n: number): string => (n === 1 ? v.promise.noun.one : v.promise.noun.many);
  return (
    <div class="slab going" data-over={over}>
      <div class="main" aria-live="polite">
        <Arrived>
          {r.state === 'nothing'
            ? 'Everything is there already'
            : over
              ? done === rows.length
                ? done === 1
                  ? 'It landed'
                  : `All ${done} landed`
                : `${done} of ${rows.length} landed`
              : r.state === 'first'
                ? 'The first one goes alone'
                : `${done} of ${rows.length} are back`}
        </Arrived>
        <p>
          {r.note ??
            (over
              ? `Each ${v.promise.noun.one} was read back at the far end. None was made twice.`
              : 'You can leave this page. It goes on by itself.')}
          {unsure > 0 &&
            ` For ${unsure} ${unsure === 1 ? 'thing' : 'things'} nobody can say whether it was made, so nothing was sent again.`}
        </p>
        <Wrong words={error} />
      </div>
      <Homeward
        way={v.way}
        step={v.step}
        noun={v.promise.noun.one}
        list={rows.map(([record, sends]) => ({
          id: record,
          label: labelOf(record),
          far: sends.filter((x) => HOME.has(x.state)).length / sends.length,
          trouble: sends.some((x) => BAD.has(x.state)),
        }))}
      />
      <ul class="fell">
        {rows.map(([record, sends]) => {
          const n = sends.filter((x) => HOME.has(x.state)).length;
          const bad = sends.find((x) => BAD.has(x.state));
          return (
            <li key={record} data-state={n === sends.length ? 'landed' : 'missing'}>
              <a
                href={`#${base.replace(/^c/, '/c').replace('/flows/', '/f/')}/r/${encodeURIComponent(record)}`}
              >
                <Good name={thingOf(v.promise.noun.one)} size={26} />
                <b>{labelOf(record)}</b>
                <span>
                  {n === sends.length
                    ? 'landed'
                    : bad
                      ? (bad.note ?? bad.state)
                      : n > 0
                        ? `${n} of ${sends.length} made`
                        : 'waiting'}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {over && (
        <div class="deed">
          <p>
            {v.mend
              ? `The next ${v.promise.noun.one} falls too, until the flow is mended. ${v.mend}`
              : `${count(done)} ${noun(done)} put back.`}
          </p>
          <button class="press" type="button" onClick={onDone}>
            Good
          </button>
        </div>
      )}
    </div>
  );
}
