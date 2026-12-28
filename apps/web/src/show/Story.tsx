import { clock, money, took } from '../lib/words.ts';
import type { Made } from './ask.ts';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekday = (t: number): string => DAY[new Date(t).getDay()]!;
export const ago = (ms: number): string => {
  const h = Math.round(ms / 3_600_000);
  if (h < 2) return 'an hour';
  return h < 36 ? `${h} hours` : `${Math.round(h / 24)} days`;
};
/** "Hanging planter, large" becomes "hanging planter". */
export const plain = (item: string): string => item.replace(/,.*$/, '').toLowerCase();
export const first = (name: string): string => name.split(' ')[0]!;

/** What the step wanted and what it got, side by side. */
export function Clash({ week }: { week: Made }) {
  const { clash } = week.loss;
  const change = week.loss.change;
  return (
    <div class="clash">
      <h2>Why they fell</h2>
      <dl>
        <div>
          <dt>{clash.wants}</dt>
          <dd class="want">{clash.want}</dd>
        </div>
        <div>
          <dt>{clash.gets}</dt>
          <dd class="got">{clash.got}</dd>
        </div>
      </dl>
      <p>
        {change
          ? `Someone changed it, and the first order fell ${change.gap}.`
          : week.loss.inCommon
            ? 'All of the lost ones have this. None of the others do.'
            : 'The run ended there and was marked a success.'}
      </p>
    </div>
  );
}

/** One order, told in two sentences. */
export function Tale({ week, i, back }: { week: Made; i: number; back: boolean }) {
  const r = week.records[i]!;
  const lost = r.state !== 'landed' && !back;
  const stop = week.steps[r.reached]!;
  const times = new Map(r.visits.map((v) => [v.step, v.at + v.ms - r.at]));
  return (
    <div class="tale">
      <h2>{r.name}</h2>
      <p>
        {r.item} for {money(r.total)}, {weekday(r.at)} at {clock(r.at)}.{' '}
        {lost
          ? `It got as far as “${stop.name}”. ${first(r.name)} has been waiting for ${ago(week.now - r.at)}.`
          : back
            ? 'Put back just now.'
            : `All done ${took(r.visits.at(-1)!.at + r.visits.at(-1)!.ms - r.at)} later.`}
      </p>
      <ul>
        {week.steps
          .filter((s) => s.end)
          .map((s) => (
            <li key={s.id} data-made={!lost}>
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                <circle cx="12" cy="12" r="10.500" />
                {!lost && <path d="m7.600 12.400 3 3 5.800-6.400" />}
              </svg>
              {NOUN[s.end!] ?? s.end}
              <span>{lost ? 'never made' : back ? 'made' : took(times.get(s.id) ?? 0)}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}
const NOUN: Record<string, string> = {
  invoices: 'Invoice',
  sheet: 'Row in the sheet',
  mail: 'Email',
};
