import type { RunLog } from '@nonefell/world';
import type { Ask, Back, Made } from './engine.worker.ts';

type Job = Ask extends infer A ? (A extends { n: number } ? Omit<A, 'n'> : never) : never;

const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
const open = new Map<number, (out: never) => void>();
let n = 0;
let early: (log: RunLog) => void = () => undefined;
worker.onmessage = ({ data }: MessageEvent<{ n: number; out: never; early?: RunLog }>) => {
  if (data.early) {
    early(data.early);
    return;
  }
  open.get(data.n)?.(data.out);
  open.delete(data.n);
};
const ask = <T>(job: Job): Promise<T> =>
  new Promise((ok) => {
    open.set((n += 1), ok as (out: never) => void);
    worker.postMessage({ n, ...job });
  });

/** The run log comes first, and the followed week half a second later. */
export const makeWeek = (
  seed: number,
  now: number,
  onLog: (log: RunLog) => void,
): Promise<Made> => {
  early = onLog;
  return ask<Made>({ job: 'make', seed, now });
};
export const putBack = (id: string): Promise<Back> => ask<Back>({ job: 'back', id });
export const preview = (id: string): Promise<Back> => ask<Back>({ job: 'preview', id });
export type { Back, Made, RunLog };
