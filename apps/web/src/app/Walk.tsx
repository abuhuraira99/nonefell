import { Good, Machine, machineOf, thingOf } from '../show/Goods.tsx';
import type { FlowLine } from './api.ts';

const WIDE = 460;
const GROUND = 86;

/** The flow in small: its own machines, one line over them, and what fell where it fell. */
export function Walk({
  way: given,
  step,
  fallen,
  noun,
}: {
  way: FlowLine['way'];
  step: string | null;
  fallen: number;
  noun: string;
}) {
  const way = given.length > 0 ? given : [{ id: 'in', name: 'Comes in', app: 'Webhook' }];
  const n = way.length;
  const x = (k: number): number => (WIDE / (n + 0.4)) * (k + 0.7);
  const top = GROUND - 40;
  const at = step ? way.findIndex((w) => w.id === step) : -1;
  const from = fallen > 0 ? (at < 0 ? 0 : at) : -1;
  const hop = (a: number, b: number, high: number): string =>
    `C${a + (b - a) * 0.28} ${top - high} ${b - (b - a) * 0.28} ${top - high} ${b} ${top}`;
  const high = (k: number): number => [40, 50, 36, 52, 42, 46][k % 6]!;
  let line = `M${x(0)} ${top}`;
  for (let k = 1; k < n; k += 1) line += hop(x(k - 1), x(k), high(k));
  const shown = Math.min(fallen, 7);
  const more = fallen > 7 ? fallen - 6 : 0;
  const things = Array.from({ length: shown }, (_, i) => {
    const mid = Math.min(
      WIDE - 20 - (shown - 1) * 19,
      Math.max(20 + (shown - 1) * 19, x(from) + 40),
    );
    return { x: mid + (i - (shown - 1) / 2) * 38, y: GROUND + 36 + (i % 2) * 12 };
  });
  return (
    <div class="walk" aria-hidden="true">
      <svg viewBox={`0 0 ${WIDE} 150`} width={WIDE} height="150">
        <path class="way" d={line} />
        {things.map((t, i) => (
          <path
            key={i}
            class="string"
            d={`M${x(from)} ${top}C${x(from) + 26} ${top - 8} ${x(from) + 34} ${GROUND - 16} ${x(from) + 34} ${GROUND + 2}S${t.x} ${GROUND + 6} ${t.x} ${t.y - 12}`}
          />
        ))}
      </svg>
      {way.map((w, k) => (
        <span key={w.id} style={{ left: `${(x(k) / WIDE) * 100}%` }}>
          <Machine kind={machineOf(w)} />
        </span>
      ))}
      {things.map((t, i) => (
        <i key={i} style={{ left: `${(t.x / WIDE) * 100}%`, top: `${t.y}px` }}>
          {more > 0 && i === shown - 1 ? <b>+{more}</b> : <Good name={thingOf(noun)} size={28} />}
        </i>
      ))}
    </div>
  );
}

/** Seven days, one hop each. A day on which something is missing has a weight under it. */
export function Week({ days }: { days: FlowLine['days'] }) {
  const most = Math.max(1, ...days.map(([came]) => came));
  const w = 26;
  const y = 36;
  return (
    <svg class="week-line" viewBox="0 0 186 52" width="186" height="52" aria-hidden="true">
      {days.map(([came, fell], i) => {
        const x = 2 + i * w;
        const high = 8 + 24 * Math.sqrt(came / most);
        return (
          <g key={i}>
            {came === 0 ? (
              <path class="idle" d={`M${x + 4} ${y}h${w - 8}`} />
            ) : (
              <path
                class="hop"
                d={`M${x + 2} ${y}C${x + 6} ${y - high * 1.33} ${x + w - 6} ${y - high * 1.33} ${x + w - 2} ${y}`}
              />
            )}
            {fell > 0 && <circle cx={x + w / 2} cy={y + 9} r="4.500" />}
          </g>
        );
      })}
    </svg>
  );
}
