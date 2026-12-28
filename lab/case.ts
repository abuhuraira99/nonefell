import type { CauseCode, LegState } from '@nonefell/engine';
import type { Bench, Call, Json, Reply } from './bench.ts';

export interface EndSpec {
  /** The place on the bench that is read as the destination. */
  readonly place: string;
  readonly one: string;
  readonly many: string;
  /** When what is accepted is not what is delivered, read this place instead. */
  readonly read?: string;
}

export interface LabCase {
  readonly id: string;
  /** Which entry of the list in the brief this covers. */
  readonly covers: string;
  readonly noun?: { readonly one: string; readonly many: string };
  readonly ends: readonly EndSpec[];
  /** The healthy workflow. "PATH" becomes the webhook path. */
  readonly workflow: Json;
  /** The workflow after the unlucky edit. Left out when the trouble comes from outside. */
  readonly edited?: Json;
  /** How records enter. "push" calls the webhook, "batch" sends several per call, "pull" lets the flow fetch them. */
  readonly feed: 'push' | 'batch' | 'pull';
  readonly batch?: number;
  /** Smaller groups before the trouble starts, and all the time in the healthy twin. */
  readonly calmBatch?: number;
  /** Makes order number i. `bad` is true for the ones that should be hit. */
  readonly order: (i: number, bad: boolean) => Json;
  /** Which orders of the second half are hit. */
  readonly hit: (i: number) => boolean;
  /** Replaces the behaviour of the services. `troubled` is false for the healthy twin and during the first half. */
  readonly service?: (call: Call, bench: Bench, troubled: boolean) => Reply | undefined;
  /** Something done to n8n or the sender instead. */
  readonly special?: 'deactivate' | 'sleep' | 'send-twice';
  readonly answer: {
    readonly state: LegState;
    readonly codes: readonly CauseCode[];
    readonly steps: readonly string[];
    readonly field?: string;
  };
}
