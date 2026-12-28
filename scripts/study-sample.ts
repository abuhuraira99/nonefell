import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Draws workflows with a fixed seed and writes each as a short card to read.
 *
 *   node scripts/study-sample.ts           the first 150
 *   node scripts/study-sample.ts second    the next 60, for the rules after they were improved
 */
const FROM = join('local', 'study');
const second = process.argv[2] === 'second';
const [START, SIZE] = second ? [150, 60] : [0, 150];
const CARDS = second ? 'cards2' : 'cards';
let seed = 20261228;
const next = (): number => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const files = readdirSync(join(FROM, 'files')).sort();
for (let i = files.length - 1; i > 0; i -= 1) {
  const j = Math.floor(next() * (i + 1));
  [files[i], files[j]] = [files[j]!, files[i]!];
}
type Json = Record<string, unknown>;
const cut = (v: unknown, depth = 0): unknown => {
  if (typeof v === 'string') return v.length > 700 ? `${v.slice(0, 700)}…` : v;
  if (Array.isArray(v)) return v.slice(0, 12).map((x) => cut(x, depth + 1));
  if (v && typeof v === 'object')
    return depth > 7
      ? '…'
      : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cut(x, depth + 1)]));
  return v;
};
const KEEP = [
  'disabled',
  'onError',
  'continueOnFail',
  'alwaysOutputData',
  'executeOnce',
  'retryOnFail',
];
mkdirSync(join(FROM, CARDS), { recursive: true });
const sample = files.slice(START, START + SIZE);
sample.forEach((f, i) => {
  const flow = JSON.parse(readFileSync(join(FROM, 'files', f), 'utf8')) as {
    nodes: Json[];
    connections: Json;
    settings?: Json;
  };
  const lines = flow.nodes
    .filter((x) => !/stickyNote/.test(String(x['type'])))
    .map((x) => {
      const marks = KEEP.filter((k) => x[k]).map((k) => `${k}=${String(x[k])}`);
      const type = String(x['type']).replace(/^.*\./, '');
      return `- "${String(x['name'])}" [${type}] ${marks.join(' ')}\n  ${JSON.stringify(cut(x['parameters'] ?? {}))}`;
    });
  const links = Object.entries(flow.connections ?? {}).flatMap(([from, kinds]) =>
    Object.entries((kinds ?? {}) as Record<string, unknown>).flatMap(([kind, outs]) =>
      ((outs as ({ node: string }[] | null)[] | null) ?? []).flatMap((to, out) =>
        (to ?? []).map(
          (t) => `"${from}" ${kind === 'main' ? `output ${out}` : kind} -> "${t.node}"`,
        ),
      ),
    ),
  );
  writeFileSync(
    join(FROM, CARDS, `${String(i + 1).padStart(3, '0')}.txt`),
    `Steps\n${lines.join('\n')}\n\nConnections\n${links.join('\n')}\n\nSettings ${JSON.stringify(flow.settings ?? {})}\n`,
  );
});
writeFileSync(join(FROM, second ? 'sample2.json' : 'sample.json'), JSON.stringify(sample));
console.log(sample.length, 'cards');
