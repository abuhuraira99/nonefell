import { readFileSync, writeFileSync } from 'node:fs';

/** Puts the measured figures into docs/study.md, so that none is typed by hand. */
interface Scores {
  readonly flows: number;
  readonly silent: number;
  readonly counts: Readonly<Record<string, number>>;
  readonly scores: readonly {
    readonly label: string;
    readonly labelled: number;
    readonly said: number;
    readonly hit: number;
    readonly precisionRange: readonly [number, number];
    readonly recallRange: readonly [number, number];
  }[];
}
const read = (name: string): Scores =>
  JSON.parse(readFileSync(`docs/study/${name}.json`, 'utf8')) as Scores;
const [first, second] = [read('first'), read('second')];
const NAMES: Readonly<Record<string, string>> = {
  'no-error-path': 'Nobody is told when the flow fails',
  'error-in-success': 'An answer with an error inside is never checked',
  'hidden-error': 'A step hides its errors and goes on',
  'one-stops-all': 'One bad record stops the ones behind it',
  'filter-without-else': 'Records that miss a filter end silently',
  'first-page-only': 'Only the first page of a list is read',
  'empty-ends-flow': 'A lookup that finds nothing ends the flow',
  'code-swallows': 'Code catches an error and says nothing',
  'switch-without-rest': 'A switch has no path for the rest',
  'typed-expression': 'An expression was typed as plain text',
};
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const n = (x: number): string => x.toLocaleString('en-US');
const order = Object.keys(NAMES).sort((a, b) => (second.counts[b] ?? 0) - (second.counts[a] ?? 0));
const counts = [
  '| The checker found | Workflows | Share |',
  '| --- | ---: | ---: |',
  ...order.map((k) => {
    const x = second.counts[k] ?? 0;
    return `| ${NAMES[k]} | ${n(x)} | ${pct(x / second.flows)} |`;
  }),
].join('\n');
const range = ([a, b]: readonly [number, number]): string => `${pct(a)} to ${pct(b)}`;
const score = [
  '| | Right, first 150 | Found, first 150 | **Right, fresh 60** | **Found, fresh 60** | Range for right | Range for found |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...order.map((k) => {
    const a = first.scores.find((s) => s.label === k)!;
    const b = second.scores.find((s) => s.label === k)!;
    return `| ${NAMES[k]} | ${a.hit} of ${a.said} | ${a.hit} of ${a.labelled} | ${b.hit} of ${b.said} | ${b.hit} of ${b.labelled} | ${range(b.precisionRange)} | ${range(b.recallRange)} |`;
  }),
].join('\n');
const page = readFileSync('docs/study/template.md', 'utf8')
  .replace('COUNT_TABLE', counts)
  .replace(
    'SILENT_LINE',
    `In ${n(second.silent)} of the ${n(second.flows)} workflows (${pct(second.silent / second.flows)}) it reported at least one place where a record can be lost without an error. "Nobody is told" isn't counted in that figure, because there the run does fail.`,
  )
  .replace('SCORE_TABLE', score);
writeFileSync('docs/study.md', page);
