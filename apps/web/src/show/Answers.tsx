import type { Place, Thread } from '../carry/paths.ts';
import { clock, count, day, tail, took } from '../lib/words.ts';
import type { Made } from './ask.ts';
import { startOfDay } from './lay.ts';

const at = (v: number): Record<string, string> => ({ left: `${v}px` });

/** Days along the line, and the moment someone changed the flow. */
export function When({ week, place }: { week: Made; place: Place }) {
  const x = (t: number): number =>
    place.left +
    14 +
    ((t - place.from) / (place.until - place.from)) * (place.right - place.left - 28);
  const days: number[] = [];
  for (let t = startOfDay(week.from) + 86_400_000; t < week.now; t += 86_400_000) days.push(t);
  const { change } = week.loss;
  const moment = week.loss.raw.culprit?.at;
  return (
    <ol class="axis">
      {days
        .filter((_, i) => i % 2 === 0)
        .map((t) => (
          <li
            key={`band${t}`}
            class="band"
            aria-hidden="true"
            style={{
              left: `${x(t)}px`,
              width: `${Math.min(x(t + 86_400_000), place.right) - x(t)}px`,
            }}
          />
        ))}
      {days.map((t) => {
        const noon = x(t + 43_200_000);
        return (
          <li key={t} style={at(Math.min(noon, place.right - 20))}>
            {day(t)}
          </li>
        );
      })}
      {change && moment !== undefined && (
        <li class="flag" style={at(x(moment))} data-flip={x(moment) > place.right - 330}>
          <div>
            <b>{change.words}</b>
            <span>
              from “{change.before}” to “{change.after}”. The first one fell {change.gap}.
            </span>
          </div>
        </li>
      )}
    </ol>
  );
}

/** Only the days, for a flow whose changes are told elsewhere. */
export function Days({ from, until, place }: { from: number; until: number; place: Place }) {
  const x = (t: number): number =>
    place.left + 14 + ((t - from) / (until - from)) * (place.right - place.left - 28);
  const span = until - from;
  const step = span > 14 * 86_400_000 ? 4 : 1;
  const marks: { t: number; words: string }[] = [];
  if (span <= 1.5 * 86_400_000) {
    for (let t = Math.ceil(from / 14_400_000) * 14_400_000; t < until; t += 14_400_000)
      marks.push({ t, words: clock(t) });
  } else {
    for (let t = startOfDay(from) + 86_400_000, i = 0; t < until; t += 86_400_000, i += 1)
      if (i % step === 0)
        marks.push({
          t: t + 43_200_000,
          words: step > 1 ? `${day(t)} ${new Date(t).getDate()}` : day(t),
        });
  }
  return (
    <ol class="axis">
      {marks.map((m) => (
        <li key={m.t} style={at(Math.min(x(m.t), place.right - 20))}>
          {m.words}
        </li>
      ))}
    </ol>
  );
}

export function Long({
  threads,
  place,
  lost,
}: {
  threads: readonly Thread[];
  place: Place;
  lost: number;
}) {
  const times = threads
    .filter((t) => !t.lost)
    .map((t) => t.total)
    .sort((a, b) => a - b);
  const longest = (times[Math.floor(times.length * 0.98)] ?? 1) * 1.08;
  const step =
    [250, 500, 1_000, 2_000, 5_000, 10_000].find(
      (s) => longest / s < (place.width < 720 ? 4 : 7),
    ) ?? 20_000;
  const x = (ms: number): number =>
    place.left + 16 + (ms / longest) * (place.right - 14 - place.left - 16);
  const half = times[times.length >> 1] ?? 0;
  const marks = Array.from({ length: Math.floor(longest / step) }, (_, k) => (k + 1) * step);
  return (
    <ol class="axis">
      {marks.map((ms) => (
        <li key={ms} style={at(x(ms))}>
          {took(ms).replace('.0', '')}
        </li>
      ))}
      <li class="flag" style={at(x(half))}>
        <div>
          <b>Half land within {took(half)}</b>
          {lost > 0 && <span>{lost} never do.</span>}
        </div>
      </li>
    </ol>
  );
}

export function Share({ week, place, fell }: { week: Made; place: Place; fell: number }) {
  const s = week.loss.raw.shared[0];
  if (!s) return null;
  const lost = week.loss.records.length;
  const [many, few] =
    s.kind === 'renamed'
      ? [`carry “${tail(s.field!)}”`, `carry “${tail(s.now!)}”`]
      : s.value !== undefined
        ? [`have another ${tail(s.field!)}`, `have the ${tail(s.field!)} “${s.value}”`]
        : [`have another ${tail(s.field ?? '')}`, `share one ${tail(s.field ?? '')}`];
  const x = place.right - Math.min(270, (place.right - place.left) * 0.3) + 24;
  return (
    <ul class="ropes">
      <li style={{ ...at(x), top: `${place.top + (place.ground - place.top) * 0.38}px` }}>
        <b>{count(fell)}</b> {many}
      </li>
      <li style={{ ...at(x), top: `${place.ground + 62}px` }} data-low="true">
        <b>{count(lost)}</b> {few}
      </li>
    </ul>
  );
}
