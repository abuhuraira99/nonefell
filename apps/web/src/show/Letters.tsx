import { useEffect, useState } from 'preact/hooks';
import type { Made } from './ask.ts';
import { Good } from './Goods.tsx';
import { ago, first, plain, weekday } from './Story.tsx';

const ASK: readonly ((item: string, day: string, since: string) => string)[] = [
  (item, day) => `Hi! I ordered the ${item} on ${day} and never got an email. Did it go through?`,
  (item) => `The ${item} was meant to be a present. Any news?`,
  (_item, _day, since) =>
    `Hello? It has been ${since}. My card was charged, and I have no invoice.`,
  (item) => `Just checking on my ${item}. Your site said “thank you”, and then nothing.`,
];
const THANK: readonly ((item: string) => string)[] = [
  () => 'There it is. Thank you!',
  (item) => `The ${item}! I had given up.`,
  () => 'Got the email. All good now.',
  () => 'Invoice received, thanks!',
  () => 'Oh, lovely. That was quick.',
  (item) => `Hooray, my ${item}.`,
  () => 'Perfect, thanks for finding it.',
];

/** The people behind the missing orders. The log doesn't know about them. */
export function Letters({ week, on }: { week: Made | null; on: boolean }) {
  const [shown, setShown] = useState(0);
  const lost = week ? week.records.filter((r) => week.loss.records.includes(r.id)) : [];
  const three = [lost[0], lost[Math.floor(lost.length / 2)], lost.at(-1)].filter(
    (r) => r !== undefined,
  );
  useEffect(() => {
    setShown(0);
    if (!week || !on) return undefined;
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers = [400, 1_100, 1_900].map((ms, i) =>
      setTimeout(() => setShown(i + 1), quick ? 0 : ms),
    );
    return () => timers.forEach(clearTimeout);
  }, [week, on]);
  if (!week) return null;
  const seed = week.seed;
  return (
    <ul class="letters" aria-label="What customers write">
      {three.slice(0, shown).map((r, i) => (
        <li key={r.id}>
          <span class="disc">
            <Good name={r.item} size={40} />
          </span>
          <p>
            <b>{first(r.name)}</b>
            {ASK[(seed + i) % ASK.length]!(plain(r.item), weekday(r.at), ago(week.now - r.at))}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** One line from each customer as their order lands. */
export function Thanks({ week, ids }: { week: Made; ids: readonly string[] }) {
  return (
    <ul class="thanks" aria-label="Answers from customers">
      {ids.slice(-3).map((id) => {
        const r = week.records.find((x) => x.id === id)!;
        const k = week.loss.records.indexOf(id);
        return (
          <li key={id}>
            <b>{first(r.name)}</b> {THANK[(week.seed + k) % THANK.length]!(plain(r.item))}
          </li>
        );
      })}
    </ul>
  );
}
