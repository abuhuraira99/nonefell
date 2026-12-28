import { join } from 'node:path';
import { capture } from './capture.ts';
import { CASES } from './cases.ts';

await capture(CASES, join(import.meta.dirname, '..', 'local', 'lab'), process.argv[2]);
