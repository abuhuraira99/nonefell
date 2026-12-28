import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFlow, xray } from '../packages/flowmap/src/index.ts';

/** Compares the checker with the labels, runs it over all workflows, and writes docs/study.md's figures. */
const FROM = join('local', 'study');
const LABELS = [
  'hidden-error',
  'error-in-success',
  'first-page-only',
  'empty-ends-flow',
  'filter-without-else',
  'switch-without-rest',
  'one-stops-all',
  'code-swallows',
  'typed-expression',
  'no-error-path',
] as const;
type Label = (typeof LABELS)[number];
const load = <T>(name: string): T => JSON.parse(readFileSync(join(FROM, name), 'utf8')) as T;
const rulesOf = (file: string): Set<string> =>
  new Set(
    xray(readFlow(JSON.parse(readFileSync(join(FROM, 'files', file), 'utf8')))).map((f) => f.rule),
  );
const wilson = (k: number, n: number): [number, number] => {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = k / n;
  const mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
};

/** `second` scores the 60 workflows drawn after the rules were improved. */
const name = process.argv[2] ?? 'after-learning';
const second = name === 'second';
if (name === 'first') throw new Error('The first score is kept as it was');
const sample = load<string[]>(second ? 'sample2.json' : 'sample.json');
const a = load<Record<string, Label[]>>(second ? 'labels/c.json' : 'labels/a.json');
const b = second ? {} : load<Record<string, Label[]>>('labels/b.json');
const settled =
  !second && existsSync(join(FROM, 'labels', 'settled.json'))
    ? load<Record<string, Label[]>>('labels/settled.json')
    : {};
const both = Object.keys(a).filter((k) => k in b);
const truth = new Map(
  sample.map((file, i) => {
    const id = String(i + 1).padStart(3, '0');
    const list = settled[id] ?? a[id] ?? b[id];
    if (!list) throw new Error(`Card ${id} has no labels`);
    return [file, new Set<string>(list)] as const;
  }),
);
const agreement = LABELS.map((l) => {
  const same = both.filter((k) => a[k]!.includes(l) === b[k]!.includes(l)).length;
  return { label: l, same, of: both.length };
});
const scores = LABELS.map((label) => {
  let [hit, over, missed] = [0, 0, 0];
  const wrong: string[] = [];
  for (const [file, yes] of truth) {
    const said = rulesOf(file).has(label);
    if (said && yes.has(label)) hit += 1;
    else if (said) {
      over += 1;
      wrong.push(`+${sample.indexOf(file) + 1}`);
    } else if (yes.has(label)) {
      missed += 1;
      wrong.push(`-${sample.indexOf(file) + 1}`);
    }
  }
  return {
    label,
    labelled: hit + missed,
    said: hit + over,
    hit,
    precision: hit + over === 0 ? null : hit / (hit + over),
    precisionRange: wilson(hit, hit + over),
    recall: hit + missed === 0 ? null : hit / (hit + missed),
    recallRange: wilson(hit, hit + missed),
    wrong,
  };
});
const all = readdirSync(join(FROM, 'files'));
const count = new Map<string, number>();
let steps = 0;
let silent = 0;
const SILENT = new Set<string>(LABELS.filter((l) => l !== 'no-error-path'));
for (const f of all) {
  const rules = rulesOf(f);
  steps += readFlow(JSON.parse(readFileSync(join(FROM, 'files', f), 'utf8'))).steps.length;
  for (const r of rules) count.set(r, (count.get(r) ?? 0) + 1);
  if ([...rules].some((r) => SILENT.has(r))) silent += 1;
}
const out = {
  summary: load('summary.json'),
  flows: all.length,
  steps: steps / all.length,
  silent,
  silentInSample: [...truth.values()].filter((y) => [...y].some((l) => SILENT.has(l))).length,
  sample: sample.length,
  agreement,
  scores: scores.map(({ wrong: _w, ...s }) => s),
  counts: Object.fromEntries([...count].sort((x, y) => y[1] - x[1])),
};
writeFileSync(join('docs', 'study', `${name}.json`), `${JSON.stringify(out, null, 1)}\n`);
for (const s of scores)
  console.log(
    s.label.padEnd(20),
    `labelled ${s.labelled}`.padEnd(14),
    `said ${s.said}`.padEnd(10),
    `right ${s.precision === null ? '-' : (s.precision * 100).toFixed(0)}%`.padEnd(12),
    `found ${s.recall === null ? '-' : (s.recall * 100).toFixed(0)}%`.padEnd(12),
    s.wrong.join(' '),
  );
console.log('agreement', agreement.map((x) => `${x.label} ${x.same}/${x.of}`).join(', '));
