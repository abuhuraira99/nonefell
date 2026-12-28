import { writeFileSync } from 'node:fs';
import { CASES } from './cases.ts';
import type { LabCase } from './case.ts';
import { loadPair, score, type Score } from './score.ts';

/**
 * Judges the recorded runs and writes the figures down.
 *
 *   node lab/report.ts own     the builder's own 26 failures
 *   node lab/report.ts sealed  the 15 designed apart from the engine, with today's engine
 *
 * docs/measured/sealed.json holds the first score, taken before anybody who
 * works on the engine had read the cases. It is never written again. Later
 * scores go to sealed-later.json, because by then the answers were known.
 */
const set = process.argv[2] === 'sealed' ? 'sealed' : 'own';
const cases: readonly LabCase[] =
  set === 'own'
    ? CASES
    : ((await import('./sealed/cases.ts')) as { SEALED: readonly LabCase[] }).SEALED;
const folder = process.argv[3] ?? (set === 'own' ? 'lab/fixtures' : 'local/lab-sealed');
const scores: Score[] = [];
for (const c of cases) {
  const pair = loadPair(folder, c.id);
  if (!pair) throw new Error(`No recording of ${c.id}`);
  scores.push(score(c, ...pair));
}
const slim = scores.map(({ promise: _p, result: _r, ...s }) => s);
writeFileSync(
  `docs/measured/${set === 'own' ? 'own' : 'sealed-later'}.json`,
  `${JSON.stringify(slim, null, 1)}\n`,
);
for (const s of slim) {
  console.log(
    `${s.id.padEnd(26)} found ${String(s.found).padStart(3)}/${String(s.lost).padEnd(3)} wrong ${String(s.wrong).padStart(2)} false ${s.falseAlarms}/${s.healthyRecords} step ${s.stepRight ? 'right' : `NO (${s.saidStep})`} cause ${s.causeRight ? 'right' : `NO (${s.said}${s.causeListed ? ', right one listed' : ''})`}`,
  );
}
const sum = (f: (s: Score) => number): number => scores.reduce((n, s) => n + f(s), 0);
console.log({
  cases: scores.length,
  noticed: scores.filter((s) => s.found > 0).length,
  found: sum((s) => s.found),
  lost: sum((s) => s.lost),
  wrong: sum((s) => s.wrong),
  falseAlarms: sum((s) => s.falseAlarms),
  healthy: sum((s) => s.healthyRecords),
  step: scores.filter((s) => s.stepRight).length,
  cause: scores.filter((s) => s.causeRight).length,
  listed: scores.filter((s) => s.causeListed).length,
  n8n: scores.filter((s) => s.n8nAlarm).length,
  ping: scores.filter((s) => s.pingAlarm).length,
  volume: scores.filter((s) => s.volumeAlarm).length,
});
