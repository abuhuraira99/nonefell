import type { FlowMap } from '@nonefell/flowmap';
import { isEffect } from '@nonefell/flowmap';
import { follow, type FollowInput, type Following } from './follow.ts';
import { explain, type Loss, type VersionedMap } from './cause.ts';
import { sourceName } from './observe.ts';
import type { RunTrace } from './types.ts';

export interface InvestigateInput extends FollowInput {
  readonly traces: readonly RunTrace[];
  readonly map?: FlowMap;
  readonly versions?: readonly VersionedMap[];
  readonly targets?: Readonly<Record<string, string>>;
}

export interface Investigation extends Following {
  readonly losses: readonly Loss[];
}

/** Follow every record, then explain every loss. */
export function investigate(input: InvestigateInput): Investigation {
  const following = follow(input);
  const keyFields = new Set(
    input.promise.to.flatMap((d) => (d.identity ? [d.identity.from, sourceName(d.identity)] : [])),
  );
  const losses = explain({
    promise: input.promise,
    judgements: following.judgements,
    departures: input.departures,
    arrivals: input.arrivals,
    traces: input.traces,
    ...(input.map ? { map: input.map } : {}),
    ...(input.versions ? { versions: input.versions } : {}),
    ...(input.targets ? { targets: input.targets } : {}),
    ...(keyFields.size > 0 ? { keyFields } : {}),
  });
  return { ...following, losses };
}

/** Guesses which step fills which destination, from the names on both sides. */
export function guessTargets(
  map: FlowMap,
  ends: readonly {
    readonly end: string;
    readonly noun: { readonly one: string };
    readonly app?: string;
  }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  const free = map.steps.filter(isEffect);
  for (const e of ends) {
    const want = `${e.noun.one} ${e.app ?? ''}`.toLowerCase();
    const scored = free
      .filter((s) => !Object.values(out).includes(s.id))
      .map((s) => {
        const text =
          `${s.name} ${s.app} ${s.action} ${String(s.params['url'] ?? '')}`.toLowerCase();
        const words = want.split(/\W+/).filter((w) => w.length > 2);
        return {
          s,
          n:
            words.filter((w) => text.includes(w)).length +
            (e.app && s.app.toLowerCase() === e.app.toLowerCase() ? 2 : 0) +
            (s.kind === 'send' && /mail|message/.test(want) ? 1 : 0),
        };
      })
      .sort((a, b) => b.n - a.n);
    if (scored[0] && scored[0].n > 0) out[e.end] = scored[0].s.id;
  }
  return out;
}
