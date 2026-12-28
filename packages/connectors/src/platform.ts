import type { FlowMap } from '@nonefell/flowmap';
import type { Printer, RunTrace } from '@nonefell/engine';
import type { Ask, Setting, Settings } from './contract.ts';

export interface FlowInfo {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
  readonly changedAt: number;
}

export interface FlowFile {
  readonly version: string;
  readonly at: number;
  readonly file: unknown;
}

export interface RunPage {
  readonly runs: readonly RunTrace[];
  /** Versions seen inside the runs. They fill gaps in the history. */
  readonly files: readonly FlowFile[];
  readonly cursor?: string;
  /** Said to the user when the platform holds something back. */
  readonly limits?: string;
}

/** An automation platform: the middle, between the two ends. */
export interface Platform {
  readonly id: string;
  readonly name: string;
  readonly tried: 'real' | 'stand-in';
  readonly settings: readonly Setting[];
  readonly readOnly: string;
  flows(settings: Settings, ask: Ask): Promise<FlowInfo[]>;
  file(settings: Settings, ask: Ask, id: string): Promise<FlowFile>;
  runs(
    settings: Settings,
    ask: Ask,
    id: string,
    from: { readonly since: number; readonly cursor?: string },
    print: Printer,
    keep: ReadonlySet<string>,
    mapOf: (version: string | undefined) => FlowMap | undefined,
  ): Promise<RunPage>;
}
