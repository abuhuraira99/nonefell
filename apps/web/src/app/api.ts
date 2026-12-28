import type { Cause, Leg, Phrase, Promise_, Shared } from '@nonefell/engine';
import type { Finding, Handover } from '@nonefell/flowmap';

export class Failed extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Failed(0, 'Nonefell doesn’t answer. Is it still running?');
  }
  const kind = r.headers.get('content-type') ?? '';
  if (!kind.includes('json')) throw new Failed(-1, 'There is no Nonefell service behind this page');
  const answer = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Failed(r.status, answer.error ?? 'Something went wrong');
  return answer;
}
export const get = <T>(path: string): Promise<T> => call<T>('GET', path);
export const post = <T>(path: string, body: unknown = {}): Promise<T> =>
  call<T>('POST', path, body);

export interface SettingField {
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  readonly secret?: boolean;
  readonly optional?: boolean;
  readonly example?: string;
}
export interface Kind {
  readonly id: string;
  readonly name: string;
  readonly settings: readonly SettingField[];
  readonly tried: 'real' | 'stand-in';
  readonly readOnly: string;
  readonly writes?: boolean;
}
export interface Client {
  readonly id: string;
  readonly name: string;
  readonly zone: string;
  readonly may_send: number;
}
export interface Me {
  readonly person: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly role: 'owner' | 'member' | 'reader';
  };
  readonly clients: readonly Client[];
  readonly kinds: { readonly ends: readonly Kind[]; readonly platforms: readonly Kind[] };
  /** Is there anybody who hears when something falls? */
  readonly told: boolean;
  readonly agency: string;
}
export interface Open {
  readonly id: string;
  readonly kind: 'loss' | 'quiet' | 'blind';
  readonly headline: string;
  readonly because: string;
  readonly step: string | null;
  readonly first_at: number;
  /** The sum of a kept amount, when there is one. */
  readonly worth?: number | null;
  /** Why it can't be put back from here. */
  readonly byHand?: string | null;
}
export interface FlowLine {
  readonly id: string;
  readonly name: string;
  readonly noun: { readonly one: string; readonly many: string };
  readonly paused: boolean;
  readonly followed: number;
  readonly landed: number;
  readonly last: number | null;
  /** Seven times 24 hours: how many came in, and how many of them went wrong. */
  readonly days: readonly (readonly [number, number])[];
  readonly way: readonly { readonly id: string; readonly name: string; readonly app: string }[];
  readonly open: readonly Open[];
  /** All were put back, and the step that lost them is still as it was. */
  readonly still: { readonly id: string; readonly mend: string } | null;
  readonly healed: readonly {
    readonly id: string;
    readonly headline: string;
    readonly how_closed: string;
    readonly closed: number;
  }[];
  readonly looked: number | null;
}
export interface DeskView {
  readonly client: { readonly id: string; readonly name: string; readonly maySend: boolean };
  readonly flows: readonly FlowLine[];
  readonly now: number;
}
export interface StepLine {
  readonly id: string;
  readonly name: string;
  readonly app: string;
  readonly action: string;
}
export type State =
  'landed' | 'on-way' | 'late' | 'missing' | 'doubled' | 'changed' | 'cant-tell' | 'not-promised';
export interface Incident {
  readonly id: string;
  readonly kind: Open['kind'];
  readonly headline: string;
  readonly because: string;
  readonly opened: number;
  readonly first_at: number;
  readonly closed: number | null;
  readonly how_closed: string | null;
  readonly verdict: string | null;
  readonly records: number;
  readonly step: string | null;
  readonly state: State | null;
  readonly still?: boolean;
  readonly mend?: string | null;
}
export interface FlowView {
  readonly id: string;
  readonly name: string;
  readonly promise: Promise_;
  readonly sentence: readonly Phrase[];
  readonly steps: readonly StepLine[];
  readonly targets: Readonly<Record<string, string>>;
  readonly ends: Readonly<Record<string, { readonly name: string; readonly kind: string }>>;
  readonly paused: boolean;
  readonly limits: string | null;
  readonly looked: number | null;
  readonly now: number;
  readonly from: number;
  readonly until: number;
  readonly incidents: readonly Incident[];
  readonly seeing: {
    readonly view: string;
    readonly words: string;
    readonly improve: readonly string[];
  };
  readonly normal: { readonly ready: boolean; readonly words: string };
  readonly ask: readonly {
    readonly record: string;
    readonly end: string;
    readonly arrival: string;
    readonly confidence: number;
  }[];
  readonly way: readonly string[];
  readonly stream: {
    readonly total: number;
    /** ID, time, state, last step reached, how long it took, and its name if it may be read. */
    readonly each: readonly (readonly [string, number, State, number, number, (string | null)?])[];
    readonly slices: readonly number[] | null;
  };
}
export interface RecordLine {
  readonly id: string;
  readonly at: number;
  readonly state: State | null;
  readonly label: string | null;
}
export interface IncidentView extends Omit<Incident, 'records'> {
  readonly causes: readonly Cause[];
  readonly mend: string | null;
  readonly still: boolean;
  readonly ends: readonly string[];
  readonly inCommon: readonly (Shared & { readonly words: string })[];
  readonly culprit: {
    readonly at: number;
    readonly gap: string;
    readonly changes: readonly {
      readonly step: string;
      readonly words: string;
      readonly before?: string;
      readonly after?: string;
    }[];
  } | null;
  readonly records: readonly (RecordLine & { readonly legs: readonly Leg[] })[];
  readonly replays: readonly {
    readonly id: string;
    readonly asked_by: string;
    readonly asked: number;
    readonly state: string;
    readonly note: string | null;
    readonly ended: number | null;
  }[];
  readonly steps: readonly StepLine[];
  readonly way: readonly StepLine[];
  readonly promise: Promise_;
}
export interface RecordView extends RecordLine {
  readonly promise: Promise_;
  readonly steps: readonly StepLine[];
  readonly fields: readonly {
    readonly name: string;
    readonly kind: string;
    readonly value: string | null;
  }[];
  readonly legs: readonly (Leg & {
    readonly noun: string;
    readonly stop: { readonly how: string; readonly step?: string; readonly text?: string };
  })[];
  readonly run: { readonly id: string; readonly at: number; readonly status: string } | null;
  readonly runs: number;
  readonly cause: {
    readonly step: string | null;
    readonly field: string | null;
    readonly now: string | null;
    readonly words: string;
  } | null;
  readonly visits: readonly {
    readonly step: string;
    readonly at: number;
    readonly ms: number;
    readonly outs: readonly number[];
    readonly refusal: string | null;
    readonly fields: readonly {
      readonly name: string;
      readonly kind: string;
      readonly value: string | null;
      readonly same: string | null;
    }[];
  }[];
  readonly sends: readonly {
    readonly end: string;
    readonly state: string;
    readonly note: string | null;
  }[];
  readonly incident: string | null;
  readonly before: string | null;
  readonly after: string | null;
}
export interface Rehearsed {
  readonly rehearsals: readonly {
    readonly record: string;
    /** Goes back with the approval, so that only these messages can be sent. */
    readonly seen: string;
    readonly steps: readonly {
      readonly end: string;
      readonly do: 'send' | 'leave' | 'refuse';
      readonly why?: string;
      readonly noun: string;
      readonly body?: Record<string, unknown>;
      readonly after?: string;
      readonly protection?: string;
    }[];
  }[];
  readonly proof: readonly {
    readonly end: string;
    readonly rebuilt: number;
    readonly tried: number;
    readonly trouble?: string;
    readonly unseen?: readonly string[];
  }[];
}
export interface ReplayView {
  readonly id: string;
  readonly state: 'first' | 'rest' | 'done' | 'stopped' | 'nothing';
  readonly note: string | null;
  readonly sends: readonly {
    readonly record: string;
    readonly end: string;
    readonly state: string;
    readonly note: string | null;
  }[];
}
export interface HandoverView {
  readonly findings: readonly Finding[];
  readonly page: Handover;
}
