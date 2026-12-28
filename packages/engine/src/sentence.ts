import type { Promise_ } from './types.ts';

export type Touch =
  | { readonly part: 'when'; readonly index: number }
  | { readonly part: 'count'; readonly end: string }
  | { readonly part: 'within' }
  | { readonly part: 'same' }
  | { readonly part: 'filled' };

export interface Phrase {
  readonly text: string;
  /** Present on the words a person can touch to change them. */
  readonly touch?: Touch;
}

const COUNT_WORDS = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
];

export function span(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 1) return `${Math.round(ms / 1000)} seconds`;
  if (m === 1) return 'a minute';
  if (m < 60) return `${m} minutes`;
  if (m === 60) return 'an hour';
  if (m < 1440)
    return m % 60 === 0
      ? `${m / 60} hours`
      : `${Math.floor(m / 60)} ${m < 120 ? 'hour' : 'hours'} ${m % 60} ${m % 60 === 1 ? 'minute' : 'minutes'}`;
  return m === 1440 ? 'a day' : `${Math.round(m / 1440)} days`;
}

/** The promise as one sentence, cut where it can be touched. */
export function sentence(p: Promise_): Phrase[] {
  const out: Phrase[] = [{ text: 'Every ' }];
  const words = p.when.filter(
    (w) =>
      w.op === 'is' && w.words !== '' && /^[a-z][a-z ]*$/i.test(w.words) && w.words.length < 20,
  );
  words.forEach((w) =>
    out.push(
      { text: w.words.toLowerCase(), touch: { part: 'when', index: p.when.indexOf(w) } },
      { text: ' ' },
    ),
  );
  out.push({ text: p.noun.one });
  const rest = p.when.filter((w) => !words.includes(w));
  rest.forEach((w, i) => {
    out.push({ text: i === 0 ? ' ' : ' and ' });
    const name = w.field.split('.').pop()!.replace(/_/g, ' ');
    const text =
      w.op === 'filled'
        ? `with ${name}`
        : w.op === 'empty'
          ? `without ${name}`
          : `${w.op === 'is' ? 'with' : 'without'} ${name} ${w.words}`;
    out.push({ text, touch: { part: 'when', index: p.when.indexOf(w) } });
  });
  out.push({ text: ' makes ' });
  p.to.forEach((d, i) => {
    if (i > 0) out.push({ text: i === p.to.length - 1 ? ' and ' : ', ' });
    const text =
      d.count === 'per-part'
        ? `one ${d.noun.one} per line`
        : `${COUNT_WORDS[d.count] ?? d.count} ${d.count === 1 ? d.noun.one : d.noun.many}`;
    out.push({ text, touch: { part: 'count', end: d.end } });
  });
  out.push({ text: ' within ' }, { text: span(p.withinMs), touch: { part: 'within' } });
  const same = [...new Set(p.to.flatMap((d) => d.same.map((s) => label(s.from))))];
  if (same.length > 0) {
    const shown = same.slice(0, 3);
    out.push(
      { text: ', with the same ' },
      {
        text:
          same.length > 3 ? `${shown.join(', ')} and ${same.length - 3} more` : joinWords(shown),
        touch: { part: 'same' },
      },
    );
  }
  out.push({ text: '.' });
  return out;
}

export const sentenceText = (p: Promise_): string =>
  sentence(p)
    .map((x) => x.text)
    .join('');

const label = (field: string): string =>
  field
    .split('.')
    .pop()!
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();

export function joinWords(items: readonly string[], join = 'and'): string {
  return items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${join} ${items.at(-1)}`;
}
