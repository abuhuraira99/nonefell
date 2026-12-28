import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Arrangement } from '../carry/paths.ts';
import { makeHarp } from '../carry/sound.ts';
import { Strings } from '../carry/strings.ts';
import { count, money } from '../lib/words.ts';
import { Long, Share, When } from './Answers.tsx';
import { makeWeek, putBack, type Made, type RunLog } from './ask.ts';
import { Good, Machine, machineOf } from './Goods.tsx';
import { inksNow, layPlace, threadsOf, type Box } from './lay.ts';
import { Letters, Thanks } from './Letters.tsx';
import { Log } from './Log.tsx';
import { Order } from './Order.tsx';
import { Pick } from './Pick.tsx';
import { Clash, first, plain, Tale, weekday } from './Story.tsx';

type Phase = 'log' | 'follow' | 'found' | 'back' | 'landed';
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const seedNow = (): number => {
  const given = Number(new URLSearchParams(location.search).get('seed'));
  return given > 0 ? given : 1 + Math.floor(Math.random() * 9_000);
};
const full = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

export function Show() {
  const [order, setOrder] = useState<string | null>(null);
  const [seed, setSeed] = useState(seedNow);
  const [week, setWeek] = useState<Made | null>(null);
  const [phase, setPhase] = useState<Phase>('log');
  const [log, setLog] = useState<RunLog | null>(null);
  const [asked, setAsked] = useState(false);
  const [how, setHow] = useState<Arrangement>('carry');
  const [back, setBack] = useState<readonly string[]>([]);
  const [seen, setSeen] = useState<number | null>(null);
  const [box, setBox] = useState<Box>({ width: 0, height: 0 });
  const [harp, setHarp] = useState<ReturnType<typeof makeHarp> | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strings = useRef<Strings | null>(null);
  const going = useRef(0);
  const settle = useRef<(() => void) | null>(null);
  const counters = useRef<number[]>([]);
  const most = useRef(200);
  const stamped = useRef<number[]>([]);
  const known = useRef<{ threads: unknown; width: number; height: number }>({
    threads: null,
    width: 0,
    height: 0,
  });
  const goods = useRef(new Map<number, HTMLElement>());

  const threads = useMemo(() => (week ? threadsOf(week) : []), [week]);
  const lost = useMemo(
    () => threads.flatMap((t, i) => (t.lost && !back.includes(t.id) ? [i] : [])),
    [threads, back],
  );
  const all = useMemo(() => threads.flatMap((t, i) => (t.lost ? [i] : [])), [threads]);
  const empty = phase === 'landed';
  const place = useMemo(
    () =>
      week && box.width > 0
        ? layPlace(
            box,
            { steps: week.steps.length, from: week.from, until: week.now },
            threads,
            how,
            empty,
            box.width >= 720 && box.width < 1000,
          )
        : null,
    [week, threads, box, how, empty],
  );
  const total = threads.length || 200;
  most.current = total;
  const shown = phase === 'found' || phase === 'back' || phase === 'landed';

  useEffect(() => {
    let old = false;
    setWeek(null);
    setLog(null);
    void makeWeek(seed, Math.floor(Date.now() / 60_000) * 60_000, (x) => !old && setLog(x)).then(
      (w) => {
        if (!old) setWeek(w);
      },
    );
    return () => {
      old = true;
    };
  }, [seed]);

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

  /** Writes a count under a machine and lets it give a little under the weight. */
  const stamp = (k: number, n: number): void => {
    const li = stage.current?.querySelector<HTMLElement>(`[data-step="${k}"]`);
    if (!li) return;
    li.querySelector('output')!.textContent = count(n);
    const now = performance.now();
    if (calm() || now - (stamped.current[k] ?? 0) < 110) return;
    stamped.current[k] = now;
    li.querySelector('.machine')?.animate(
      [
        { transform: 'scale(1.04, 0.93)' },
        { transform: 'scale(0.99, 1.02)' },
        { transform: 'none' },
      ],
      { duration: 260, easing: 'ease-out' },
    );
  };

  useEffect(() => {
    if (!canvas.current) return undefined;
    const s = new Strings(canvas.current, {
      touched: (i) => setSeen(i),
      landed: () => undefined,
      settled: () => settle.current?.(),
      passed: (k) =>
        stamp(k, (counters.current[k] = Math.min(most.current, (counters.current[k] ?? 0) + 1))),
      hung: (i, x, y, lean) => {
        const e = goods.current.get(i);
        if (!e) return;
        e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        e.style.setProperty('--lean', `${(-lean * 34).toFixed(2)}deg`);
      },
    });
    strings.current = s;
    return () => s.stop();
  }, []);

  useEffect(() => {
    const s = strings.current;
    if (!s || !place) return;
    s.still = calm();
    const same =
      known.current.threads === threads &&
      known.current.width === place.width &&
      known.current.height === place.height;
    known.current = { threads, width: place.width, height: place.height };
    if (same && phase !== 'log') s.arrange(how, place);
    else s.load(threads, place, inksNow(), phase === 'log' ? 'log' : how, new Set(back));
  }, [threads, place, how]);
  useEffect(() => {
    if (strings.current) strings.current.sound = harp ? (i, low) => harp.ring(i, low) : null;
  }, [harp]);
  // After an arrangement or a new size, the counts have to be written again.
  useEffect(() => {
    if (!week || phase === 'log' || phase === 'follow') return;
    const at = threads.find((t) => t.lost)?.reached ?? 0;
    week.steps.forEach((_, k) => {
      counters.current[k] = k <= at ? total : total - lost.length;
      const li = stage.current?.querySelector(`[data-step="${k}"] output`);
      if (li && phase !== 'back') li.textContent = count(counters.current[k]!);
    });
  }, [week, phase, how, box]);

  const follow = (): void => {
    if (phase !== 'log') return;
    // Pressed before the engine was ready. It goes on by itself when it is.
    setAsked(!week);
    if (!week) return;
    const turn = (going.current += 1);
    counters.current = [];
    setPhase('follow');
    settle.current = () => {
      if (going.current === turn) setPhase('found');
    };
    setTimeout(() => going.current === turn && strings.current?.follow(), calm() ? 0 : 420);
  };
  useEffect(() => {
    if (week && place && asked) follow();
  }, [week, place]);
  // The pressed button is gone, so the keyboard goes on with the next one.
  useEffect(() => {
    if (known.current.threads && document.activeElement === document.body)
      document.querySelector<HTMLElement>('.do .press')?.focus({ preventScroll: true });
  }, [phase]);
  const toLog = (): void => {
    going.current += 1;
    settle.current = null;
    setHow('carry');
    setSeen(null);
    setPhase('log');
    strings.current?.gather();
  };
  const arrange = (to: Arrangement): void => {
    setHow(to);
    setSeen(null);
  };
  const putAll = async (): Promise<void> => {
    if (!week || phase !== 'found') return;
    const turn = (going.current += 1);
    settle.current = null;
    setSeen(null);
    if (how !== 'carry') {
      arrange('carry');
      await pause(calm() ? 0 : 1_150);
    }
    setPhase('back');
    for (const [k, id] of week.loss.records.filter((r) => !back.includes(r)).entries()) {
      if (going.current !== turn) return;
      const { events } = await putBack(id);
      if (!events.some((e) => e.kind === 'landed')) continue;
      const i = threads.findIndex((t) => t.id === id);
      strings.current?.carryOn(i);
      harp?.ring(i, false);
      // The first one goes alone, and only then the rest.
      await pause(calm() ? 120 : k === 0 ? 1_750 : 760);
      setBack((b) => [...b, id]);
    }
    await pause(calm() ? 0 : 900);
    if (going.current !== turn) return;
    setPhase('landed');
    setTimeout(() => strings.current?.shine(), 900);
  };
  const another = (): void => {
    going.current += 1;
    settle.current = null;
    setBack([]);
    setHow('carry');
    setSeen(null);
    setPhase('log');
    setSeed(1 + Math.floor(Math.random() * 9_000));
  };
  const walk = (e: KeyboardEvent): void => {
    if (!shown || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const by = e.key === 'ArrowRight' ? 1 : -1;
    const next = Math.min(
      threads.length - 1,
      Math.max(0, (seen ?? (by > 0 ? -1 : threads.length)) + by),
    );
    setSeen(next);
    strings.current?.choose(next);
    harp?.ring(next, lost.includes(next));
  };

  const runLog = useMemo(() => <Log log={log} />, [log]);
  const early = week?.records.find((r) => r.id === week.loss.records[0]);
  const trouble = week?.steps.findIndex((s) => s.id === week.loss.step) ?? -1;

  const close = (): void => {
    setOrder(null);
    setSeen(null);
    // The threads were hidden meanwhile, and some may have been put back.
    known.current = { threads: null, width: 0, height: 0 };
    if (week?.loss.records.every((x) => back.includes(x))) setPhase('landed');
  };

  return (
    <>
      {order !== null && week && (
        <Order
          week={week}
          id={order}
          back={back}
          onTurn={setOrder}
          onBack={(id) => setBack((x) => (x.includes(id) ? x : [...x, id]))}
          onClose={close}
        />
      )}
      <section
        class="show"
        hidden={order !== null}
        data-phase={phase}
        data-how={how}
        style={{ '--ground': `${place?.ground ?? 400}px` }}
      >
        <div class="say" aria-live="polite">
          {phase === 'log' && (
            <div key="log">
              <h1>
                <span>200 orders. 200 successes.</span> <span>7 never arrived.</span>
              </h1>
              <p>
                Nonefell finds what n8n, Make and Zapier flows lose without an error, and puts it
                back. Try it on this invented shop.
              </p>
            </div>
          )}
          {phase === 'follow' && <h1 key="follow">Following every order</h1>}
          {(phase === 'found' || phase === 'back') && week && early && (
            <div key="found">
              <h1>
                {phase === 'found'
                  ? lost.length === week.loss.records.length
                    ? week.loss.headline
                    : `${lost.length} ${lost.length === 1 ? 'order is' : 'orders are'} still missing`
                  : `${back.length} of ${week.loss.records.length} are back`}
              </h1>
              <p>
                {phase === 'found'
                  ? box.width < 720
                    ? full(week.loss.because)
                    : `Worth ${money(week.records.filter((r) => week.loss.records.includes(r.id)).reduce((n, r) => n + r.total, 0))} together. The first one fell on ${weekday(early.at)}, and every run said success.`
                  : 'One at a time. Each place is looked at first, so nothing is made twice.'}
              </p>
            </div>
          )}
          {phase === 'landed' && (
            <div key="landed">
              <h1>All {count(week?.loss.records.length ?? 0)} are back</h1>
              <p>Each got what was missing, once.</p>
            </div>
          )}
        </div>

        <div
          class="stage"
          ref={stage}
          role="group"
          aria-label={
            shown
              ? `${count(total)} orders as threads. Use the left and right arrow keys to go from one to the next.`
              : 'The orders of the week'
          }
          tabIndex={shown ? 0 : -1}
          onKeyDown={walk}
          onPointerMove={(e) => shown && touch(e, strings.current, stage.current)}
          onPointerDown={(e) => shown && touch(e, strings.current, stage.current)}
          onPointerLeave={() => strings.current?.leave()}
          onClick={() => seen !== null && setOrder(threads[seen]!.id)}
          onBlur={() => strings.current?.leave()}
        >
          <div class="earth" data-hard="the sheet goes on below, or out of the screen" />
          {place && week && (
            <ol class="steps" data-on={phase !== 'log' && how === 'carry'}>
              {week.steps.map((s, k) => (
                <li
                  key={s.id}
                  data-step={k}
                  data-trouble={k === trouble && lost.length > 0 && phase !== 'follow'}
                  style={{ left: `${place.steps[k]}px`, '--k': k }}
                >
                  <Machine kind={machineOf(s)} />
                  <b>{s.name}</b>
                  <output>0</output>
                </li>
              ))}
            </ol>
          )}
          <canvas ref={canvas} />
          {week && phase !== 'log' && (
            <ul
              class="goods"
              data-size={how === 'carry' ? 'big' : 'small'}
              // Small ones lie over each other. There the whole stage answers to the pointer.
              inert={how !== 'carry'}
            >
              {all.map((i, j) => {
                const r = week.records[i]!;
                const home = back.includes(r.id);
                return (
                  <li
                    key={r.id}
                    ref={(e) => void (e ? goods.current.set(i, e) : goods.current.delete(i))}
                    data-home={home}
                    data-seen={seen === i}
                    data-named={phase === 'found' && how === 'carry' && !home}
                    style={{ '--j': j }}
                  >
                    <button
                      type="button"
                      tabIndex={home || phase !== 'found' ? -1 : 0}
                      onFocus={() => strings.current?.choose(i)}
                      onPointerEnter={() => setSeen(i)}
                      onClick={(e) => (e.stopPropagation(), setOrder(r.id))}
                      aria-label={`${r.name}, ${r.item}, lost`}
                    >
                      <Good name={r.item} size={48} />
                    </button>
                    <span aria-hidden="true">
                      <b>{first(r.name)}</b>
                      {plain(r.item)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {place && week && phase !== 'log' && (
            <>
              {how === 'when' && <When week={week} place={place} />}
              {how === 'long' && <Long threads={threads} place={place} lost={lost.length} />}
              {how === 'share' && (
                <Share week={week} place={place} fell={total - week.loss.records.length} />
              )}
            </>
          )}
        </div>

        {week && (
          <aside
            class="story"
            data-on={phase === 'found' || (phase === 'landed' && seen !== null)}
            aria-live="polite"
          >
            {seen !== null && shown ? (
              <Tale key={seen} week={week} i={seen} back={back.includes(threads[seen]!.id)} />
            ) : (
              <Clash week={week} />
            )}
          </aside>
        )}
        {week && phase === 'landed' && how === 'carry' && seen === null && (
          <div class="after">
            <ul>
              {week.records
                .filter((r) => week.loss.records.includes(r.id))
                .map((r) => (
                  <li key={r.id}>
                    <span>
                      <Good name={r.item} size={40} />
                      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <circle cx="12" cy="12" r="12" />
                        <path d="m7.400 12.400 3.200 3.200 6-6.600" />
                      </svg>
                    </span>
                    <b>{first(r.name)}</b>
                    {plain(r.item)}
                  </li>
                ))}
            </ul>
            <div>
              <h2>So that the next one doesn’t fall</h2>
              <p>{week.loss.mend}</p>
            </div>
          </div>
        )}
        {week && (phase === 'back' || phase === 'landed') && <Thanks week={week} ids={back} />}

        <div
          class="shelf"
          data-on={phase === 'found' || phase === 'landed'}
          inert={phase !== 'found' && phase !== 'landed'}
        >
          <Pick<Arrangement>
            label="Ask the threads"
            value={how}
            onPick={arrange}
            choices={[
              {
                id: 'carry',
                words:
                  lost.length === 0
                    ? 'The whole way'
                    : box.width < 720
                      ? 'Where?'
                      : 'Where did they fall?',
              },
              ...(week?.loss.raw.shared[0]
                ? [
                    {
                      id: 'share' as const,
                      words: box.width < 720 ? 'Shared?' : 'What do they share?',
                    },
                  ]
                : []),
              { id: 'when', words: 'When?' },
              { id: 'long', words: box.width < 720 ? 'How long?' : 'How long did each take?' },
            ]}
          />
          {(how !== 'carry' || lost.length === 0) && <p class="aside">{ASIDE[how]}</p>}
        </div>

        <div class="do">
          {phase === 'log' && (
            <button class="press" type="button" onClick={follow} disabled={!log}>
              Follow the orders
            </button>
          )}
          {phase === 'found' && (
            <button class="press" type="button" onClick={() => void putAll()}>
              Put the {lost.length} back
            </button>
          )}
          {phase === 'landed' && (
            <button class="press" type="button" onClick={another}>
              Try another shop
            </button>
          )}
          {(phase === 'follow' || phase === 'found') && (
            <button class="plain" type="button" onClick={toLog}>
              Back to the log
            </button>
          )}
          {(phase === 'found' || phase === 'back') && (
            <button
              class="quiet round"
              type="button"
              aria-pressed={harp !== null}
              aria-label="Sound"
              title={harp ? 'Sound is on' : 'Sound is off'}
              onClick={() => setHarp((h) => (h ? (h.close(), null) : makeHarp(threads.length)))}
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                stroke-width="2.400"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M4 10v4h3.500L12 18V6L7.500 10Z" />
                {harp ? (
                  <path d="M15.500 9.200a4 4 0 0 1 0 5.600M18.300 6.600a8 8 0 0 1 0 10.800" />
                ) : (
                  <path d="m16 10 4.500 4.500M20.500 10 16 14.500" />
                )}
              </svg>
            </button>
          )}
        </div>

        <div
          class="paper"
          data-hard="the sheet goes on below, or out of the screen"
          data-up={phase === 'log'}
          inert={phase !== 'log'}
          aria-hidden={phase !== 'log'}
        >
          {runLog}
        </div>
        {phase === 'log' && <Letters week={week} on={phase === 'log'} />}
        <p class="hush">{week ? full(week.loss.because) : ''}</p>
      </section>
    </>
  );
}

/** Measured on the stage itself, because the goods lie on top of it. */
function touch(e: PointerEvent, strings: Strings | null, stage: HTMLElement | null): void {
  if (!strings || !stage) return;
  const r = stage.getBoundingClientRect();
  strings.touch(e.clientX - r.left, e.clientY - r.top);
}

const ASIDE: Record<Arrangement, string> = {
  log: '',
  carry: 'Each thread is one order.',
  share: 'The same threads, sorted by what they have in common.',
  when: 'Each stem is one order. The taller it is, the more it cost.',
  long: 'From coming in to the email going out.',
};
