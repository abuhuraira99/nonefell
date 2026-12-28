import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Arrangement, Thread } from '../carry/paths.ts';
import { Strings } from '../carry/strings.ts';
import { count, dayClock, took } from '../lib/words.ts';
import { Good, Machine, machineOf, thingOf } from '../show/Goods.tsx';
import { inksNow, layPlace, startOfDay, type Box } from '../show/lay.ts';
import { Pick } from '../show/Pick.tsx';
import { Long, Days } from '../show/Answers.tsx';
import { call, get, post, type FlowView, type State } from './api.ts';
import { go, since, useLoad, useTask, Waiting, Wrong } from './kit.tsx';
import { PromiseLine } from './PromiseLine.tsx';

const HANGS: ReadonlySet<State> = new Set(['missing', 'late', 'cant-tell']);
const ODD: ReadonlySet<State> = new Set(['doubled', 'changed']);
const WORDS: Record<State, string> = {
  landed: 'landed',
  'on-way': 'is on its way',
  late: 'is late',
  missing: 'never arrived',
  doubled: 'was made twice',
  changed: 'arrived changed',
  'cant-tell': 'can’t be told',
  'not-promised': 'isn’t part of the promise',
};

/** Every one that went wrong is itself. When there are thousands that landed, a few hundred stand for them. */
export function threadsFrom(
  v: FlowView,
  steps: number,
): { threads: Thread[]; ids: (string | null)[]; states: State[]; names: (string | null)[] } {
  const first = startOfDay(v.from);
  const rows: {
    id: string | null;
    at: number;
    state: State;
    reached: number;
    ms: number;
    name: string | null;
  }[] = v.stream.each
    .filter((r) => r[2] !== 'on-way')
    .map(([id, at, state, reached, ms, name]) => ({
      name: name ?? null,
      id,
      at,
      state,
      reached: reached < 0 ? 0 : reached,
      ms,
    }));
  if (v.stream.slices) {
    const landed = v.stream.slices.reduce((a, b) => a + b, 0);
    const width = (v.until - v.from) / v.stream.slices.length;
    const share = Math.min(1, 420 / Math.max(1, landed));
    let owed = 0;
    v.stream.slices.forEach((n, i) => {
      owed += n * share;
      while (owed >= 1) {
        owed -= 1;
        rows.push({
          id: null,
          name: null,
          at: v.from + width * (i + (owed % 1)),
          state: 'landed',
          reached: steps - 1,
          ms: 0,
        });
      }
    });
    rows.sort((a, b) => a.at - b.at);
  }
  return {
    threads: rows.map((r, i): Thread => ({
      id: r.id ?? `x${i}`,
      at: r.at,
      day: Math.round((startOfDay(r.at) - first) / 86_400_000),
      reached: HANGS.has(r.state) ? Math.min(steps - 1, r.reached) : steps - 1,
      lost: HANGS.has(r.state) || ODD.has(r.state),
      took: [],
      total: r.ms,
      worth: r.ms || (i * 37) % 101,
    })),
    ids: rows.map((r) => r.id),
    states: rows.map((r) => r.state),
    names: rows.map((r) => r.name),
  };
}

export function Flow({ client, id }: { client: string; id: string }) {
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const base = `c/${client}/flows/${id}`;
  const {
    data: v,
    error,
    again,
  } = useLoad(
    () => get<FlowView>(`${base}?from=${Date.now() - Number(days) * 86_400_000}`),
    [base, days],
    20_000,
  );
  const task = useTask();
  if (error && !v) return <Wrong words={error} />;
  if (!v) return <Waiting words="Reading the week" />;
  return (
    <Drawn
      v={v}
      base={base}
      client={client}
      days={days}
      setDays={setDays}
      again={again}
      task={task}
    />
  );
}

function Drawn({
  v,
  base,
  client,
  days,
  setDays,
  again,
  task,
}: {
  v: FlowView;
  base: string;
  client: string;
  days: '1' | '7' | '30';
  setDays: (d: '1' | '7' | '30') => void;
  again: () => void;
  task: ReturnType<typeof useTask>;
}) {
  const [how, setHow] = useState<Arrangement>('carry');
  const [box, setBox] = useState<Box>({ width: 0, height: 0 });
  const [seen, setSeen] = useState<number | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strings = useRef<Strings | null>(null);
  const goods = useRef(new Map<number, HTMLElement>());
  const known = useRef('');
  const way = useMemo(
    () => v.way.map((s) => v.steps.find((x) => x.id === s)!).filter(Boolean),
    [v],
  );
  const steps =
    way.length > 0
      ? way
      : [
          { id: 'in', name: 'Comes in', app: 'Webhook', action: '' },
          ...v.promise.to.map((d) => ({
            id: d.end,
            name: v.ends[d.end]?.name ?? d.noun.one,
            app: '',
            action: '',
          })),
        ];
  const mark = `${v.stream.total}|${v.stream.each
    .filter((r) => r[2] !== 'landed')
    .map((r) => r[0] + r[2])
    .join()}|${v.from}`;
  const { threads, ids, states, names } = useMemo(
    () => threadsFrom(v, steps.length),
    [mark, steps.length],
  );
  const odd = useMemo(
    () => new Set(threads.filter((_, i) => ODD.has(states[i]!)).map((t) => t.id)),
    [threads],
  );
  const hung = useMemo(
    () => threads.flatMap((t, i) => (t.lost && HANGS.has(states[i]!) ? [i] : [])),
    [threads],
  );
  const open = v.incidents.filter((i) => i.closed === null);
  const past = v.incidents.filter((i) => i.closed !== null);
  const still = open.length === 0 ? past.find((i) => i.still) : undefined;
  const wrong = v.stream.each.filter((r) => HANGS.has(r[2]) || ODD.has(r[2])).length;
  const onWay = v.stream.each.filter((r) => r[2] === 'on-way').length;
  const place = useMemo(
    () =>
      box.width > 0 && threads.length > 0
        ? layPlace(
            box,
            { steps: steps.length, from: v.from, until: v.until },
            threads,
            how,
            hung.length === 0,
            box.width < 1000,
          )
        : null,
    [box, threads, how, hung.length],
  );

  useLayoutEffect(() => {
    if (!stage.current) return undefined;
    const watch = new ResizeObserver(([e]) =>
      setBox({
        width: Math.round(e!.contentRect.width),
        height: Math.round(e!.contentRect.height),
      }),
    );
    watch.observe(stage.current);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!canvas.current) return undefined;
    const s = new Strings(canvas.current, {
      touched: (i) => setSeen(i),
      landed: () => undefined,
      settled: () => undefined,
      passed: () => undefined,
      hung: (i, x, y, lean) => {
        const e = goods.current.get(i);
        if (!e) return;
        e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        e.style.setProperty('--lean', `${(-lean * 34).toFixed(2)}deg`);
      },
    });
    strings.current = s;
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const turn = (): void => s.recolour(inksNow());
    dark.addEventListener('change', turn);
    return () => {
      dark.removeEventListener('change', turn);
      s.stop();
    };
  }, []);
  useEffect(() => {
    const s = strings.current;
    if (!s || !place) return;
    s.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const now = `${mark}|${place.width}|${place.height}`;
    // Fresh numbers appear in place. Only a new question moves the threads.
    if (known.current === now) s.arrange(how, place);
    else s.load(threads, place, inksNow(), how, odd);
    known.current = now;
  }, [place, threads]);

  const story =
    seen !== null ? { i: seen, state: states[seen]!, t: threads[seen]!, id: ids[seen] } : null;
  const title = open.find((i) => i.kind === 'loss') ?? open[0];
  const touch = (e: PointerEvent): void => {
    const r = stage.current!.getBoundingClientRect();
    strings.current?.touch(e.clientX - r.left, e.clientY - r.top);
  };
  return (
    <section
      class="show live"
      data-phase="found"
      data-how={how}
      style={{ '--ground': `${place?.ground ?? 300}px` }}
    >
      <div class="say">
        <div>
          <h1>
            {v.paused
              ? 'Paused'
              : title
                ? title.headline
                : v.stream.total === 0
                  ? 'Nothing has come in yet'
                  : still
                    ? 'All are back. The next one will fall too'
                    : 'None fell.'}
          </h1>
          <p>
            {open.length === 0 && `${v.name}. `}
            {v.stream.total > 0 &&
              `${count(v.stream.total - wrong - onWay)} of ${count(v.stream.total)} landed. `}
            {onWay > 0 && `${count(onWay)} on ${onWay === 1 ? 'its' : 'their'} way. `}
            {v.looked && `Looked ${since(v.looked, v.now)}.`}
          </p>
        </div>
      </div>
      <div class="do">
        {title?.kind === 'loss' && (
          <button
            class="press"
            type="button"
            onClick={() => go(`/${base.replace('/flows/', '/f/')}/i/${title.id}`)}
          >
            See why
          </button>
        )}
        <button
          class="quiet"
          type="button"
          disabled={task.busy}
          onClick={() => void task.run(() => post(`${base}/look`)).then(again)}
        >
          {task.busy ? 'Looking' : 'Look now'}
        </button>
      </div>
      <div
        class="stage"
        ref={stage}
        role="group"
        aria-label={`${count(v.stream.total)} ${v.promise.noun.many} as threads`}
        onPointerMove={touch}
        onPointerDown={touch}
        onPointerLeave={() => strings.current?.leave()}
        onClick={() =>
          story?.id && go(`/${base.replace('/flows/', '/f/')}/r/${encodeURIComponent(story.id)}`)
        }
      >
        <div class="earth" data-hard="the sheet goes on below, or out of the screen" />
        {place && (
          <ol class="steps" data-on={how === 'carry'}>
            {steps.map((s, k) => (
              <li
                key={s.id}
                data-trouble={hung.some((i) => threads[i]!.reached === k)}
                style={{ left: `${place.steps[k]}px`, '--k': 0 }}
              >
                <Machine kind={machineOf(s)} />
                <b>{s.name}</b>
                <output>
                  {count(
                    v.stream.total - onWay - hung.filter((i) => threads[i]!.reached < k).length,
                  )}
                </output>
              </li>
            ))}
          </ol>
        )}
        <canvas ref={canvas} />
        <ul
          class="goods plain"
          data-size={how === 'carry' ? 'big' : 'small'}
          inert={how !== 'carry'}
        >
          {hung.slice(0, 7).map((i, j) => (
            <li
              key={threads[i]!.id}
              ref={(e) => void (e ? goods.current.set(i, e) : goods.current.delete(i))}
              data-named={how === 'carry'}
              data-seen={seen === i}
            >
              <a
                href={
                  j === 6 && hung.length > 7 && title
                    ? `#/${base.replace('/flows/', '/f/')}/i/${title.id}`
                    : `#/${base.replace('/flows/', '/f/')}/r/${encodeURIComponent(ids[i]!)}`
                }
                aria-label={`${names[i] ?? ''} ${dayClock(threads[i]!.at)}, ${WORDS[states[i]!]}`}
                onFocus={() => strings.current?.choose(i)}
                onPointerEnter={() => setSeen(i)}
              >
                {j === 6 && hung.length > 7 ? (
                  <strong>+{hung.length - 6}</strong>
                ) : (
                  <Good name={thingOf(v.promise.noun.one)} size={44} />
                )}
              </a>
              <span aria-hidden="true">
                {j === 6 && hung.length > 7 ? (
                  <b>more</b>
                ) : (
                  <>
                    <b>{names[i] ?? dayClock(threads[i]!.at)}</b>
                    {names[i] ? dayClock(threads[i]!.at) : WORDS[states[i]!]}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
        {place && how === 'when' && <Days from={v.from} until={v.until} place={place} />}
        {place && how === 'long' && <Long threads={threads} place={place} lost={hung.length} />}
      </div>
      <aside
        class="story"
        data-on="true"
        data-hard="on a phone it is a part of the sheet around it"
      >
        {story ? (
          <div class="tale">
            <h2>{dayClock(story.t.at)}</h2>
            <p>
              {story.id
                ? `This ${v.promise.noun.one} ${WORDS[story.state]}${story.state === 'landed' && story.t.total > 0 ? ` after ${took(story.t.total)}` : ''}. Press to see its way.`
                : `One of many ${v.promise.noun.many} that landed around then.`}
            </p>
          </div>
        ) : still ? (
          <ul class="open">
            <li>
              <a href={`#/${base.replace('/flows/', '/f/')}/i/${still.id}`}>
                <b>The flow isn’t mended yet</b>
                <span>{still.mend}</span>
              </a>
            </li>
          </ul>
        ) : open.length > 0 ? (
          <ul class="open">
            {open.slice(0, 3).map((i) => (
              <li key={i.id}>
                {i.kind === 'loss' ? (
                  <a href={`#/${base.replace('/flows/', '/f/')}/i/${i.id}`}>
                    <b>
                      {open.length > 1 ? i.headline : i.because.split('. ')[0]!.replace(/\.$/, '')}
                    </b>
                    <span>
                      {open.length > 1 ? i.because : i.because.split('. ').slice(1).join('. ')}
                    </span>
                  </a>
                ) : (
                  <div>
                    <b>{i.headline}</b>
                    <span>{i.because}</span>
                    <button
                      class="quiet in small"
                      type="button"
                      onClick={() =>
                        void task
                          .run(() => post(`${base}/verdict/${i.id}`, { verdict: 'false-alarm' }))
                          .then(again)
                      }
                    >
                      False alarm
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div class="tale">
            <h2>{v.seeing.words}</h2>
            <p>{v.normal.words}</p>
            {v.seeing.improve[0] && <p>{v.seeing.improve[0]}.</p>}
          </div>
        )}
      </aside>
      <div class="shelf" data-on="true" data-hard="on a phone it is a part of the sheet around it">
        <Pick<Arrangement>
          label="Ask the threads"
          value={how}
          onPick={setHow}
          choices={[
            {
              id: 'carry',
              words:
                hung.length === 0
                  ? 'The whole way'
                  : box.width < 720
                    ? 'Where?'
                    : 'Where did they fall?',
            },
            { id: 'when', words: 'When?' },
            { id: 'long', words: box.width < 720 ? 'How long?' : 'How long does it take?' },
          ]}
        />
        <Pick
          label="Period"
          value={days}
          onPick={setDays}
          choices={[
            { id: '1', words: 'Day' },
            { id: '7', words: 'Week' },
            { id: '30', words: 'Month' },
          ]}
        />
      </div>
      <div class="below">
        <div class="slate" data-hard="the lower half of the sheet above">
          <Wrong words={task.error} />
          <PromiseLine v={v} base={base} onSaved={again} />
          <Doubts v={v} base={base} again={again} />
          <section class="sight">
            <div>
              <h2>{v.seeing.words}</h2>
              {v.limits && <p>{v.limits}.</p>}
              {v.seeing.improve.length > 0 ? (
                <ul>
                  {v.seeing.improve.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p>Both ends and every run can be read.</p>
              )}
            </div>
            <nav>
              <a class="quiet in small" href={`#/${base.replace('/flows/', '/f/')}/check`}>
                Weak spots and handover
              </a>
              <button
                class="quiet in small"
                type="button"
                onClick={() =>
                  void task.run(() => call('PATCH', base, { paused: !v.paused })).then(again)
                }
              >
                {v.paused ? 'Go on following' : 'Pause'}
              </button>
              <button
                class="quiet in small"
                type="button"
                onClick={() =>
                  confirm(`Stop following “${v.name}” and remove its records?`) &&
                  void task.run(() => call('DELETE', base, {})).then(() => go('/'))
                }
              >
                Stop following
              </button>
            </nav>
          </section>
          {past.length > 0 && (
            <section class="past">
              <h2>Healed</h2>
              <ul>
                {past.map((i) => (
                  <li key={i.id}>
                    <a href={`#/${base.replace('/flows/', '/f/')}/i/${i.id}`}>
                      <b>{i.headline}</b>
                      <span>{i.because}</span>
                      <em>
                        {i.how_closed}, {since(i.closed!, v.now)}
                      </em>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p class="hush">{client}</p>
        </div>
      </div>
    </section>
  );
}

/** Two records that might be the same one. Only a person can say. */
function Doubts({ v, base, again }: { v: FlowView; base: string; again: () => void }) {
  const task = useTask();
  const [first] = v.ask;
  if (!first) return null;
  const noun = v.promise.to.find((d) => d.end === first.end)?.noun.one ?? 'row';
  const say = (same: boolean): void =>
    void task
      .run(() =>
        post(`${base}/pair`, {
          end: first.end,
          record: first.record,
          arrival: first.arrival,
          same,
        }),
      )
      .then(again);
  return (
    <section class="doubt">
      <div>
        <h2>Is this the same {v.promise.noun.one}?</h2>
        <p>
          {v.promise.noun.one} {first.record} and {noun} {first.arrival} look alike (
          {Math.round(first.confidence * 100)}%), and they share no ID.{' '}
          {v.ask.length > 1 && `${v.ask.length - 1} more to look at.`}
        </p>
        <Wrong words={task.error} />
      </div>
      <button class="press small" type="button" disabled={task.busy} onClick={() => say(true)}>
        The same
      </button>
      <button class="quiet in small" type="button" disabled={task.busy} onClick={() => say(false)}>
        Two different ones
      </button>
    </section>
  );
}
