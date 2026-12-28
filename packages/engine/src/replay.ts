import type { Judgement, Leg } from './types.ts';

/**
 * How a destination protects against doing the same thing twice.
 *
 * native  the destination itself drops a repeat that carries the same key
 * look    it can be searched by ID, and shows a new row within `settleMs`
 * none    it can do neither. Nothing is ever sent there twice, so nothing is
 *         sent there again at all.
 */
export type Protection =
  | { readonly kind: 'native'; readonly words: string; readonly keepsKeyMs: number }
  | { readonly kind: 'look'; readonly words: string; readonly settleMs: number }
  | { readonly kind: 'none'; readonly words: string };

export type PlanStep =
  | { readonly end: string; readonly do: 'send'; readonly by: 'native' | 'look' }
  | { readonly end: string; readonly do: 'leave'; readonly why: string }
  | { readonly end: string; readonly do: 'refuse'; readonly why: string };

export interface ReplayPlan {
  readonly record: string;
  readonly steps: readonly PlanStep[];
}

export interface Recipe {
  readonly end: string;
  /** How many past rows this recipe rebuilt exactly, of how many tried. */
  readonly rebuilt: number;
  readonly tried: number;
}

const DONE: Record<Leg['state'], string> = {
  landed: 'Already there',
  late: 'Already there, a little late',
  'on-way': 'Still on its way',
  missing: '',
  doubled: 'Already there more than once',
  changed: 'Already there, with a different value. Correct it by hand',
  'cant-tell': 'Nobody can say whether it arrived',
  'not-promised': 'Not part of the promise',
};

/** A recipe has to rebuild the past before it may write the present. */
export const PROVEN = { least: 5, share: 1 } as const;

export function planReplay(
  j: Judgement,
  protections: ReadonlyMap<string, Protection>,
  recipes: ReadonlyMap<string, Recipe>,
): ReplayPlan {
  return {
    record: j.record,
    steps: j.legs.map((leg): PlanStep => {
      const { end } = leg;
      if (leg.state === 'cant-tell') return { end, do: 'refuse', why: DONE['cant-tell'] };
      if (leg.state === 'late' && leg.arrivals.length === 0)
        return { end, do: 'refuse', why: 'It is late and may still arrive by itself' };
      if (leg.state !== 'missing') return { end, do: 'leave', why: DONE[leg.state] };
      if (leg.arrivals.length > 0)
        return {
          end,
          do: 'refuse',
          why: 'Only part of it arrived. Sending the whole again would repeat that part',
        };
      if (leg.expected > 1)
        return {
          end,
          do: 'refuse',
          why: `${leg.expected} are missing here, one for each line. Nonefell can only make one for a whole record`,
        };
      if (leg.why?.includes('removed afterwards'))
        return { end, do: 'refuse', why: 'It was there and someone removed it' };
      const protection = protections.get(end);
      if (!protection || protection.kind === 'none')
        return {
          end,
          do: 'refuse',
          why: protection?.words ?? 'Nonefell has no permission to write here',
        };
      const recipe = recipes.get(end);
      if (!recipe)
        return {
          end,
          do: 'refuse',
          why: "How this is made isn't known, so it can't be made again",
        };
      if (recipe.tried < PROVEN.least)
        return {
          end,
          do: 'refuse',
          why: `Only ${recipe.tried} past examples to check against. It needs ${PROVEN.least}`,
        };
      if (recipe.rebuilt / recipe.tried < PROVEN.share)
        return {
          end,
          do: 'refuse',
          why: `The way it is made was tested on ${recipe.tried} that arrived, and ${recipe.tried - recipe.rebuilt} came out different`,
        };
      return { end, do: 'send', by: protection.kind };
    }),
  };
}

/**
 * The journal of one send. It is written down before anything leaves, so that
 * a computer that stops halfway knows on return what may have happened.
 */
export type SendState =
  'planned' | 'sending' | 'sent' | 'confirmed' | 'was-there' | 'refused' | 'unsure' | 'failed';

export interface Send {
  readonly id: string;
  readonly record: string;
  readonly end: string;
  readonly by: 'native' | 'look';
  readonly key: string;
  readonly state: SendState;
  /** When the last attempt left. */
  readonly leftAt?: number;
  readonly attempts: number;
  readonly note?: string;
}

export type Act =
  | { readonly act: 'look' }
  | { readonly act: 'send' }
  | { readonly act: 'confirm' }
  | { readonly act: 'wait'; readonly until: number }
  | { readonly act: 'done' };

export type Heard =
  | { readonly heard: 'found' }
  | { readonly heard: 'not-found' }
  | { readonly heard: 'cannot-look'; readonly why: string }
  | { readonly heard: 'accepted' }
  | { readonly heard: 'rejected'; readonly why: string }
  /** The line went dead. It may or may not have been done. */
  | { readonly heard: 'no-answer' };

export const MAX_ATTEMPTS = 4;

/** What to do next with this send. Never "send" unless a repeat is impossible or ruled out. */
export function nextAct(s: Send, protection: Protection, now: number, looked: boolean): Act {
  switch (s.state) {
    case 'planned':
      // Even with a key. The key stops our own repeats, and the flow may have done it late by itself.
      return looked ? { act: 'send' } : { act: 'look' };
    case 'sending': {
      // Left without a known answer. A native key makes a second try harmless while it is remembered.
      if (protection.kind === 'native')
        return now - (s.leftAt ?? now) < protection.keepsKeyMs ? { act: 'send' } : { act: 'look' };
      const settle = protection.kind === 'look' ? protection.settleMs : 0;
      const until = (s.leftAt ?? now) + settle;
      return now < until ? { act: 'wait', until } : { act: 'look' };
    }
    case 'sent': {
      const settle = protection.kind === 'look' ? protection.settleMs : 0;
      const until = (s.leftAt ?? now) + Math.min(settle, 2_000);
      return now < until ? { act: 'wait', until } : { act: 'confirm' };
    }
    default:
      return { act: 'done' };
  }
}

/** Moves the journal on after hearing back. */
export function hear(s: Send, protection: Protection, h: Heard, now: number): Send {
  switch (h.heard) {
    case 'found':
      return { ...s, state: s.attempts === 0 ? 'was-there' : 'confirmed' };
    case 'cannot-look':
      return s.attempts === 0
        ? { ...s, state: 'refused', note: h.why }
        : { ...s, state: 'unsure', note: h.why };
    case 'not-found':
      if (s.state === 'planned') return s;
      if (s.state === 'sent')
        return tooLong(s, protection, now)
          ? { ...s, state: 'unsure', note: 'It said yes, and nothing can be found there' }
          : s;
      // An unanswered attempt that hasn't shown up. With a key the other side still remembers,
      // a second try is harmless. Anywhere else it could make two, so a person decides.
      if (protection.kind === 'native' && now - (s.leftAt ?? now) < protection.keepsKeyMs) {
        return s.attempts >= MAX_ATTEMPTS
          ? { ...s, state: 'unsure', note: 'No answer after several tries' }
          : { ...s, state: 'planned' };
      }
      return {
        ...s,
        state: 'unsure',
        note: 'The line went dead while sending. It isn’t there yet and could still appear',
      };
    case 'accepted':
      return { ...s, state: 'sent' };
    case 'rejected':
      return { ...s, state: 'failed', note: h.why };
    case 'no-answer':
      if (protection.kind === 'native' && s.attempts >= MAX_ATTEMPTS)
        return { ...s, state: 'unsure', note: 'No answer after several tries' };
      return s;
  }
}

function tooLong(s: Send, protection: Protection, now: number): boolean {
  const settle = protection.kind === 'look' ? protection.settleMs : 60_000;
  return now - (s.leftAt ?? now) > settle * 2;
}

export const leaving = (s: Send, now: number): Send => ({
  ...s,
  state: 'sending',
  leftAt: now,
  attempts: s.attempts + 1,
});

export const settled = (s: Send): boolean =>
  ['confirmed', 'was-there', 'refused', 'unsure', 'failed'].includes(s.state);
