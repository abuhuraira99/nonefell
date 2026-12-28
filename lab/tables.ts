import { readFileSync, writeFileSync } from 'node:fs';
import type { Score } from './score.ts';

/** Writes docs/measured/lab.md out of the recorded scores, so that no figure is typed by hand. */
type Row = Omit<Score, 'promise' | 'result'>;
const read = (name: string): Row[] =>
  JSON.parse(readFileSync(`docs/measured/${name}.json`, 'utf8')) as Row[];
const first = read('sealed');
const later = read('sealed-later');
const own = read('own');
const add = (rows: readonly Row[], of: (r: Row) => number): number =>
  rows.reduce((n, r) => n + of(r), 0);
const n = (x: number): string => x.toLocaleString('en-US');
const total = (rows: readonly Row[]) => ({
  cases: rows.length,
  noticed: rows.filter((r) => r.found > 0).length,
  records: `${n(add(rows, (r) => r.found))} of ${n(add(rows, (r) => r.lost))}`,
  wrong: add(rows, (r) => r.wrong),
  falseAlarms: `${n(add(rows, (r) => r.falseAlarms))} in ${n(add(rows, (r) => r.healthyRecords))}`,
  step: rows.filter((r) => r.stepRight).length,
  cause: rows.filter((r) => r.causeRight).length,
  n8n: rows.filter((r) => r.n8nAlarm).length,
  ping: rows.filter((r) => r.pingAlarm).length,
  volume: rows.filter((r) => r.volumeAlarm).length,
});
const [a, b, c] = [total(first), total(later), total(own)];
const line = (name: string, of: (t: typeof a) => string | number): string =>
  `| ${name} | ${of(a)} | ${of(b)} | ${of(c)} |`;
const yes = (x: boolean): string => (x ? 'right' : 'wrong');
const page = `# Real failures in a real n8n

Written by \`node lab/tables.ts\` from the scores beside it. Each case is a workflow in n8n 2.49.9 on one computer. It runs well for a while, then something breaks and every run still says success. The recordings are in \`lab/fixtures\` and \`lab/sealed/fixtures\`, so the scoring can be repeated without n8n.

## The score that counts

The 15 sealed failures were designed separately, by an author who had not seen the engine, and their answers stayed sealed. The engine was finished and committed first (\`9fb21fc\`), then scored once. The first column is that score. The second is the engine after its author had read the answers, and the third is the author's own 26 failures, which the engine was built on. Trust the first.

| | Sealed, first score | Sealed, after learning from it | Own cases |
|---|--:|--:|--:|
${[
  line('Failures', (t) => t.cases),
  line('Noticed', (t) => t.noticed),
  line('Records found', (t) => t.records),
  line('Healthy records reported by mistake, while it was broken', (t) => t.wrong),
  line('False alarms while all was well', (t) => t.falseAlarms),
  line('Named the right step', (t) => t.step),
  line('Named the right cause', (t) => t.cause),
].join('\n')}

Noticing works well. Naming the cause doesn't work well enough on failures it hasn't met: it was right for ${a.cause} of ${a.cases}. In several others it named the right step and a cause that is close, such as "accepted and never delivered" where the service had said in its answer that it left some out. The key counts those as wrong, and so do we.

| | What broke | Found | Step | Cause | It said |
|---|---|--:|---|---|---|
${first.map((r) => `| ${r.id} | ${r.covers} | ${r.found} of ${r.lost} | ${yes(r.stepRight)} | ${yes(r.causeRight)} | ${r.said} |`).join('\n')}

s04 was missed completely. Orders came 15 seconds late, and the promise it had drafted allows a minute. Someone who needs them within five seconds has to say so in the promise.

In the own cases, ${c.wrong} records of one failure were really lost and are counted as mistakes, because the answer key was imprecise there.

## Beside the usual alarms

The same recordings, with three alarms people use today:

| | Sealed | Own |
|---|--:|--:|
| Nonefell noticed | ${a.noticed} of ${a.cases} | ${c.noticed} of ${c.cases} |
| n8n's own error workflow, which runs when an execution fails | ${a.n8n} | ${c.n8n} |
| A "did it run?" ping | ${a.ping} | ${c.ping} |
| A fixed volume limit: fewer than half the usual number of runs | ${a.volume} | ${c.volume} |

This comparison is unfair on purpose. Every case was chosen because the run says success, and an error workflow can't see that. Read it as "these alarms don't cover this kind of failure" and keep using them for the other kind.

## Where the others are better

- **A run that fails.** n8n's error workflow tells you within a second, with the stack trace. Nonefell waits until the promised time is over and looks a second time. Turn the error workflow on as well.
- **The whole server is down.** A ping service outside your network notices sooner, and it notices when Nonefell is down too. Nonefell can call such a service after each round.
- **Set-up.** A ping is one web request. Nonefell needs access to both ends.
- **Flows without a start and an end that can be read.** If nothing knows how many records there should have been, nothing can be compared.
`;
writeFileSync('docs/measured/lab.md', page);
