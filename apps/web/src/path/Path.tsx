import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { makeLoom, sizeOf, weave, type Place } from '../carry/paths.ts';
import { Machine, type MachineKind } from '../show/Goods.tsx';

export interface Value {
  readonly name: string;
  readonly value: string;
  /** The field the trouble turns on. */
  readonly telling?: boolean;
  readonly quiet?: boolean;
}

export interface PathStep {
  readonly id: string;
  readonly name: string;
  readonly machine: MachineKind;
  readonly when: string;
  readonly does: string;
  readonly ms: number;
  readonly values: readonly Value[];
  readonly note?: string;
  /** Said on the dark card, at the step where it stopped. */
  readonly why?: { readonly words: string; readonly more: readonly string[] };
  /** What this step makes at the far end. */
  readonly made?: {
    readonly yes: string;
    readonly no: string;
    readonly is: boolean | null;
    readonly hint: string;
    readonly values: readonly Value[];
  };
}

export interface PathProps {
  readonly steps: readonly PathStep[];
  /** Index of the last step it reached. */
  readonly reached: number;
  readonly fell: boolean;
  /** What hangs there: a drawing, or nothing for a plain weight. */
  readonly thing?: ComponentChildren;
  /** Goes up while it is on its way home. */
  readonly homeward: number;
  readonly onHome?: () => void;
}

const smooth = (p: Float32Array, from: number, to: number): string => {
  let d = `M${p[from * 2]!.toFixed(1)} ${p[from * 2 + 1]!.toFixed(1)}`;
  for (let s = from + 1; s < to; s += 1) {
    const mx = (p[s * 2]! + p[s * 2 + 2]!) / 2;
    const my = (p[s * 2 + 1]! + p[s * 2 + 3]!) / 2;
    d += `Q${p[s * 2]!.toFixed(1)} ${p[s * 2 + 1]!.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  return `${d}L${p[to * 2]!.toFixed(1)} ${p[to * 2 + 1]!.toFixed(1)}`;
};

const LIFT = 58;
const HIGH = 194;

/** One thread, and under each step what it held there. */
export function Path({ steps, reached, fell, thing, homeward, onHome }: PathProps) {
  const box = useRef<HTMLDivElement>(null);
  const went = useRef<SVGPathElement>(null);
  const ball = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ width: number; xs: number[]; side: number } | null>(null);
  const [done, setDone] = useState(-1);

  useLayoutEffect(() => {
    const look = (): void => {
      const e = box.current;
      if (!e) return;
      const left = e.getBoundingClientRect().left;
      const xs = [...e.querySelectorAll('.col .machine')].map((m) => {
        const r = m.getBoundingClientRect();
        return Math.round(r.left - left + r.width / 2);
      });
      // It hangs at the right edge of its column, beside the words and not over them.
      const wide = e.querySelector('.col:nth-child(2)')?.clientWidth ?? 220;
      setAt({ width: e.clientWidth, xs, side: Math.max(110, wide - 62) });
    };
    look();
    const watch = new ResizeObserver(look);
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, [steps.length]);

  const lines = useMemo(() => {
    if (!at || at.xs.length === 0 || at.width < 860) return null;
    const x = at.xs[reached]!;
    const { side } = at;
    const place: Place = {
      width: at.width,
      height: 400,
      ground: HIGH,
      left: 10,
      right: at.width - 16,
      top: 14,
      steps: at.xs,
      crowns: [
        ...steps.map(
          (s, k) =>
            (HIGH - LIFT - 16) *
            (k === 0 ? 0.95 : 0.5 + 0.5 * Math.min(1, Math.log10(Math.max(2, s.ms)) / 3.2)),
        ),
        HIGH - 30,
      ],
      lifts: at.xs.map(() => LIFT),
      hooks: [[x + side, HIGH + 30]],
      from: 0,
      until: 1,
    };
    const thread = {
      id: 'x',
      at: 0,
      day: 0,
      reached,
      lost: fell,
      took: steps.map(() => 1),
      total: 1,
      worth: 1,
    };
    const loom = makeLoom([thread], place);
    const n = sizeOf(steps.length) - 1;
    const whole = weave(loom, 0, 'carry', true).points;
    const lost = weave(loom, 0, 'carry').points;
    return { whole: smooth(whole, 0, n), lost: fell ? smooth(lost, 0, n) : null };
  }, [at, steps, reached, fell]);

  // The way home: the thing runs along the whole line, and each place is ticked as it passes.
  useEffect(() => {
    if (homeward === 0) {
      setDone(-1);
      return undefined;
    }
    const line = went.current;
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!line || !at || quick || at.width < 860) {
      setDone(steps.length);
      const t = setTimeout(() => onHome?.(), quick ? 0 : 500);
      return () => clearTimeout(t);
    }
    const long = line.getTotalLength();
    let start = 0;
    while (start < long && line.getPointAtLength(start).x < at.xs[reached]!) start += 4;
    const began = performance.now();
    let frame = 0;
    const tick = (now: number): void => {
      const t = Math.min(1, (now - began) / 2_300);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const p = line.getPointAtLength(start + (long - start) * e);
      line.style.strokeDasharray = `${start + (long - start) * e} ${long}`;
      if (ball.current)
        ball.current.style.transform = `translate(${p.x}px, ${p.y - 30}px) scale(${t > 0.94 ? (1 - t) / 0.06 : 1})`;
      setDone(at.xs.filter((x) => x <= p.x + 6).length - 1);
      if (t < 1) frame = requestAnimationFrame(tick);
      else {
        line.style.strokeDasharray = '';
        onHome?.();
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [homeward]);

  const away = homeward > 0;
  return (
    <div class="path" ref={box} data-fell={fell && !away}>
      {lines && at && (
        <svg class="line" width={at.width} height={HIGH + 90} aria-hidden="true">
          <path class="faint" d={lines.whole} />
          {lines.lost && !away ? (
            <path class="fell" d={lines.lost} />
          ) : (
            <path class="went" d={lines.whole} ref={went} />
          )}
        </svg>
      )}
      <ol class="cols" style={{ '--n': steps.length }}>
        {steps.map((s, k) => {
          const is = s.made ? (away ? done >= k || s.made.is === true : s.made.is) : null;
          return (
            <li class="col" key={s.id} data-reached={k <= reached || (away && done >= k)}>
              <div class="stand">
                <Machine kind={s.machine} />
              </div>
              <h2>{s.name}</h2>
              <p class="when">{s.when}</p>
              <p class="does">{s.does}</p>
              {s.why && (
                <div class="why">
                  <h3>{s.why.words}</h3>
                  {s.why.more.map((m) => (
                    <p key={m}>{m}</p>
                  ))}
                </div>
              )}
              {s.made && (
                <div class="made" data-is={is === null ? 'unknown' : is}>
                  <h3>
                    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                      <circle cx="12" cy="12" r="10.500" />
                      {is === true && <path d="m7.600 12.400 3 3 5.800-6.400" />}
                      {is === null && <path d="M12 7.500v5.500M12 16.600v.1" />}
                    </svg>
                    {is === null ? 'Can’t tell' : is ? s.made.yes : s.made.no}
                  </h3>
                  <p>{is && away ? 'Made once, just now' : s.made.hint}</p>
                  <Values list={s.made.values} />
                </div>
              )}
              {s.values.length > 0 && <Values list={s.values} />}
              {s.note && <p class="note">{s.note}</p>}
            </li>
          );
        })}
      </ol>
      {lines && at && fell && (
        <div
          class="ball"
          ref={ball}
          data-away={away}
          style={
            away
              ? undefined
              : { transform: `translate(${at.xs[reached]! + at.side}px, ${HIGH + 30}px)` }
          }
        >
          {thing ?? <span class="weight" />}
        </div>
      )}
    </div>
  );
}

/** Long values may turn after an @ or a dash, never in the middle of a name. */
const turns = (v: string): ComponentChildren =>
  v.split(/(?<=[@_/-])/).flatMap((p, i) => (i === 0 ? [p] : [<wbr key={i} />, p]));

function Values({ list }: { list: readonly Value[] }) {
  const [all, setAll] = useState(false);
  const shown =
    all || list.length <= 9
      ? list
      : [...list]
          .sort((a, b) => Number(b.telling ?? false) - Number(a.telling ?? false))
          .slice(0, 8);
  return (
    <>
      <dl class="values">
        {shown.map((v) => (
          <div key={v.name} data-telling={v.telling} data-quiet={v.quiet}>
            <dt>{turns(v.name)}</dt>
            <dd data-value>{turns(v.value)}</dd>
          </div>
        ))}
      </dl>
      {list.length > shown.length && (
        <button class="more" type="button" onClick={() => setAll(true)}>
          All {list.length} values
        </button>
      )}
    </>
  );
}
