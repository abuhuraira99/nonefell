import { makeShow, type Show, type PutBackEvent, type RunLog } from '@nonefell/world';

/** Runs the engine away from the page, so nothing stutters while it works. */
let show: Show | undefined;

export type Ask =
  | { n: number; job: 'make'; seed: number; now: number }
  | { n: number; job: 'back'; id: string }
  | { n: number; job: 'preview'; id: string };
export type Made = Omit<Show, 'putBack' | 'recount'>;
export interface Back {
  readonly events: PutBackEvent[];
  readonly count: { landed: number; missing: number; doubled: number };
}

let args: [number, number] = [0, 0];
onmessage = ({ data }: MessageEvent<Ask>) => {
  if (data.job === 'make') {
    args = [data.seed, data.now];
    show = makeShow(data.seed, data.now, undefined, (early: RunLog) =>
      postMessage({ n: data.n, early }),
    );
    const { putBack: _p, recount: _r, ...made } = show;
    postMessage({ n: data.n, out: JSON.parse(JSON.stringify(made)) as Made });
  } else if (data.job === 'back') {
    postMessage({
      n: data.n,
      out: { events: [...show!.putBack(data.id)], count: show!.recount() } satisfies Back,
    });
  } else {
    // Looking must never send anything, so a second copy of the week is used.
    postMessage({
      n: data.n,
      out: {
        events: [...makeShow(...args).putBack(data.id)],
        count: show!.recount(),
      } satisfies Back,
    });
  }
};
