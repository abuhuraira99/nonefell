import type { Shared } from '@nonefell/engine';
import { count } from '../lib/words.ts';

const MOST = 210;

/** One dot for each record. The dark ones have what the lost ones have in common. */
export function Dots({ s, many }: { s: Shared & { readonly words: string }; many: string }) {
  const share = Math.min(1, MOST / Math.max(1, s.landedOf));
  const row = (has: number, of: number, fell: boolean) => (
    <span class="dots" data-fell={fell} aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <i key={i} data-has={i < has} />
      ))}
    </span>
  );
  const lost = Math.min(s.lostOf, 60);
  return (
    <figure class="shared">
      <figcaption>{s.words}</figcaption>
      <div>
        <b>
          {count(s.lost)} of {count(s.lostOf)}
        </b>{' '}
        that fell
        {row(Math.round((s.lost / s.lostOf) * lost), lost, true)}
      </div>
      <div>
        <b>
          {count(s.landed)} of {count(s.landedOf)}
        </b>{' '}
        {many} that landed around then
        {row(Math.round(s.landed * share), Math.round(s.landedOf * share), false)}
      </div>
    </figure>
  );
}
