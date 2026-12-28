import type { Ask, Back, Made } from './engine.worker.ts';

type Job = Ask extends infer A ? (A extends { n: number } ? Omit<A, 'n'> : never) : never;

const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
const open = new Map<number, (out: never) => void>();
let n = 0;
worker.onmessage = ({ data }: MessageEvent<{ n: number; out: never }>) => {
  open.get(data.n)?.(data.out);
  open.delete(data.n);
};
const ask = <T>(job: Job): Promise<T> =>
  new Promise((ok) => {
    open.set((n += 1), ok as (out: never) => void);
    worker.postMessage({ n, ...job });
  });

export const makeWeek = (seed: number, now: number): Promise<Made> =>
  ask<Made>({ job: 'make', seed, now });
export const putBack = (id: string): Promise<Back> => ask<Back>({ job: 'back', id });
export const preview = (id: string): Promise<Back> => ask<Back>({ job: 'preview', id });
export type { Back, Made };
