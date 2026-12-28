import type { FlowMap } from '@nonefell/flowmap';
import { graphOf, isEffect, upstream } from '@nonefell/flowmap';
import type { Promise_, RunTrace, Sight } from './types.ts';

export type View = 'every-record' | 'some-doubt' | 'counts-only' | 'blind-after' | 'not-yet';

export interface Seeing {
  readonly view: View;
  readonly words: string;
  /** What would make the view better. */
  readonly improve: readonly string[];
}

export interface SeeingInput {
  readonly promise: Promise_;
  readonly sights: readonly Sight[];
  readonly sourceRead: boolean;
  readonly traces: readonly RunTrace[];
  readonly map?: FlowMap;
  readonly targets?: Readonly<Record<string, string>>;
  readonly now: number;
}

/** How well a flow can be seen, said plainly. A partial view must never look complete. */
export function seeing(input: SeeingInput): Seeing {
  const { promise, sights } = input;
  const improve: string[] = [];
  const known = new Map(sights.map((s) => [s.end, s]));
  const unread = promise.to.filter((d) => !known.has(d.end));
  const clouded = promise.to.filter((d) => known.get(d.end)?.clouded);
  const loose = promise.to.filter((d) => d.identity === null);

  if (!input.sourceRead)
    return {
      view: 'not-yet',
      words: 'The place where records start has not been read yet',
      improve: ['Connect the place where records start'],
    };
  if (input.map && input.targets) {
    const g = graphOf(input.map);
    const watched = new Set(Object.values(input.targets));
    const open = input.map.steps.filter(
      (s) => isEffect(s) && !watched.has(s.id) && !upstream(g, s.id).some((u) => u.disabled),
    );
    for (const s of open.slice(0, 3))
      improve.push(
        `Nobody looks at what “${s.name}” makes in ${s.app}. Connect it to follow records there too`,
      );
  }
  const detail = input.traces.filter((t) => t.detailed).length;
  if (input.traces.length === 0)
    improve.push('Connect the run log, so that a loss can be traced to its step');
  else if (detail < input.traces.length * 0.5)
    improve.push(
      'Let the platform keep the data of successful runs, so that a loss can be traced to its step',
    );

  if (unread.length > 0) {
    const first = unread[0]!;
    improve.unshift(`Connect the place where the ${first.noun.many} arrive`);
    const step = input.map?.steps.find((s) => s.id === input.targets?.[first.end])?.name;
    return {
      view: 'blind-after',
      words: step ? `Blind after “${step}”` : `Blind where the ${first.noun.many} arrive`,
      improve,
    };
  }
  if (clouded.length > 0) {
    improve.unshift(clouded.map((d) => known.get(d.end)!.clouded!)[0]!);
    return {
      view: 'blind-after',
      words: `Can't be sure about the ${clouded[0]!.noun.many} right now`,
      improve,
    };
  }
  if (loose.length > 0) {
    if (loose.some((d) => d.same.length === 0)) {
      improve.unshift(
        `Write the ${promise.noun.one} number into every ${loose[0]!.noun.one}, so that each one can be followed`,
      );
      return { view: 'counts-only', words: 'Counts only', improve };
    }
    improve.unshift(
      `Write the ${promise.noun.one} number into every ${loose[0]!.noun.one}. Matching is then certain`,
    );
    return {
      view: 'some-doubt',
      words: `Followed by several fields, because the ${loose[0]!.noun.many} carry no ID`,
      improve,
    };
  }
  return { view: 'every-record', words: `Every ${promise.noun.one} followed`, improve };
}
