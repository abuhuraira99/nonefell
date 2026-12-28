import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** Packs captures of real n8n runs, so that the tests can judge them without n8n. */
const [from = join('local', 'lab'), to = join('lab', 'fixtures')] = process.argv.slice(2);
mkdirSync(to, { recursive: true });
let bytes = 0;
for (const f of readdirSync(from).filter((x) => x.endsWith('.json'))) {
  // Tokens for resuming a run and request headers are of no use here.
  const text = readFileSync(join(from, f), 'utf8').replace(
    /"resumeToken":"[^"]*"/g,
    '"resumeToken":""',
  );
  const packed = gzipSync(text, { level: 9 });
  bytes += packed.length;
  writeFileSync(join(to, `${f}.gz`), packed);
}
console.log(Math.round(bytes / 1000), 'KB');
