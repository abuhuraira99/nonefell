import { join } from 'node:path';
import { capture } from '../capture.ts';
import { SEALED } from './cases.ts';

await capture(
  SEALED,
  join(import.meta.dirname, '..', '..', 'local', 'lab-sealed'),
  process.argv[2],
);
