import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Good, Machine, machineOf, thingOf } from '../show/Goods.tsx';
import type { StepLine } from './api.ts';

export interface Traveller {
  readonly id: string;
  readonly label: string;
  /** 0 while it waits, 1 when it has landed. */
  readonly far: number;
  readonly trouble: boolean;
}

const MOST = 21;

/** The ones that fell rise from where they hang, follow the line and land beside the last step. */
export function Homeward({
  way,
  step,
  noun,
  list,
}: {
  way: readonly StepLine[];
  step: string | null;
  noun: string;
  list: readonly Traveller[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(0);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => setWide(Math.round(e!.contentRect.width)));
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const GROUND = wide < 640 ? 132 : 196;
  const shown = list.slice(0, MOST);
  const lay = useMemo(() => {
    if (wide === 0) return null;
    const small = wide < 640;
    const piles = Math.ceil(shown.length / 3);
    const size = small ? 30 : 44;
    const land = Math.min(wide * 0.3, piles * (size + 4) + 24);
    const n = Math.max(1, way.length);
    const xs = Array.from({ length: n }, (_, k) => ((wide - land) / n) * (k + 0.5));
    const top = GROUND - (small ? 34 : 60);
    const crown = (k: number): number => top - (small ? 66 : 112) + ((k * 37) % 30);
    const hop = (a: number, b: number, k: number): string =>
      `C${a + (b - a) * 0.28} ${crown(k)} ${b - (b - a) * 0.28} ${crown(k)} ${b} `;
    const last = xs[n - 1]!;
    let line = `M${xs[0]} ${top}`;
    for (let k = 1; k < n; k += 1) line += `${hop(xs[k - 1]!, xs[k]!, k)}${top}`;
    line += `${hop(last, wide - land / 2, n)}${GROUND - 6}`;
    const at = Math.max(
      0,
      way.findIndex((w) => w.id === step),
    );
    const gap = Math.min(size + 16, (wide - 20) / Math.max(1, shown.length));
    const middle = Math.min(
      wide - 10 - (shown.length * gap) / 2,
      Math.max(10 + (shown.length * gap) / 2, xs[at]! + 60),
    );
    const roads = shown.map((_, i) => {
      const x = middle + (i - (shown.length - 1) / 2) * gap;
      const y = GROUND + 92 + (i % 2) * 22;
      const home = {
        x: wide - land + 12 + (Math.floor(i / 3) + 0.5) * (size + 4),
        y: GROUND - size / 2 - (i % 3) * (size - 6),
      };
      let d = `M${x} ${y}C${x} ${GROUND} ${xs[at]! + 70} ${GROUND + 30} ${xs[at]} ${top - size / 2}`;
      for (let k = at + 1; k < n; k += 1) d += `${hop(xs[k - 1]!, xs[k]!, k)}${top - size / 2}`;
      return { d: `${d}${hop(last, home.x, n)}${home.y}`, x, y };
    });
    return { xs, line, roads, size, top, from: xs[at]! };
  }, [wide, way, step, shown.length]);
  return (
    <div
      class="homeward"
      data-empty={shown.every((t) => t.far > 0)}
      ref={box}
      aria-hidden="true"
      style={{ '--ground': `${GROUND}px` }}
    >
      {lay && (
        <>
          <svg width={wide} height="340">
            <path class="way" d={lay.line} />
            {shown.map(
              (t, i) =>
                t.far === 0 && (
                  <path
                    key={t.id}
                    class="string"
                    d={`M${lay.from} ${lay.top}C${lay.from + 50} ${lay.top - 8} ${lay.from + (wide < 640 ? 40 : 70)} ${GROUND - 20} ${lay.from + (wide < 640 ? 40 : 70)} ${GROUND + 10}S${lay.roads[i]!.x} ${GROUND + 20} ${lay.roads[i]!.x} ${lay.roads[i]!.y - lay.size / 2}`}
                  />
                ),
            )}
          </svg>
          {way.map((w, k) => (
            <span key={w.id} style={{ left: `${lay.xs[k]}px` }}>
              <Machine kind={machineOf(w)} />
              <b>{w.name}</b>
            </span>
          ))}
          {shown.map((t, i) => (
            <i
              key={t.id}
              data-home={t.far === 1}
              data-trouble={t.trouble}
              style={{
                offsetPath: `path("${lay.roads[i]!.d}")`,
                offsetDistance: `${t.far * 100}%`,
                width: `${lay.size}px`,
                height: `${lay.size}px`,
              }}
            >
              <Good name={thingOf(noun)} size={lay.size * 0.7} />
            </i>
          ))}
        </>
      )}
    </div>
  );
}
