export type Platform = 'n8n' | 'make';

export type StepKind =
  | 'trigger'
  | 'filter'
  | 'switch'
  | 'merge'
  | 'loop'
  | 'split'
  | 'gather'
  | 'code'
  | 'shape'
  | 'read'
  | 'write'
  | 'send'
  | 'call'
  | 'wait'
  | 'respond'
  | 'stop'
  | 'subflow'
  | 'dedupe'
  | 'limit'
  | 'model'
  | 'handler'
  | 'pass';

/** What happens to the flow when this step fails. */
export type OnError = 'stop' | 'hide' | 'branch' | 'retry-later';

export interface Step {
  readonly id: string;
  readonly name: string;
  /** The platform's own type name. */
  readonly type: string;
  readonly kind: StepKind;
  /** "Google Sheets", "HTTP", "Shopify". */
  readonly app: string;
  /** In words: "add a row", "look up a contact". */
  readonly action: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly disabled: boolean;
  readonly onError: OnError;
  readonly retries: boolean;
  readonly keepsGoingWhenEmpty: boolean;
  readonly onlyFirst: boolean;
  readonly notes?: string;
  readonly login?: string;
  readonly at: readonly [number, number];
  /** Names of the outputs, in order. "true", "false", "error". */
  readonly outs: readonly string[];
}

export interface Link {
  readonly from: string;
  readonly out: number;
  readonly to: string;
  readonly into: number;
  /** A condition written on the link itself, as Make does. */
  readonly gate?: string;
  readonly gateRules?: readonly Rule[];
}

/** One comparison inside a condition. */
export interface Rule {
  readonly left: string;
  readonly op: string;
  readonly right: string;
}

export interface FlowMap {
  readonly platform: Platform;
  readonly id?: string;
  readonly version?: string;
  readonly name: string;
  readonly active?: boolean;
  readonly steps: readonly Step[];
  readonly links: readonly Link[];
  readonly settings: {
    readonly errorFlow: boolean;
    readonly savesSuccess: boolean;
    readonly timeZone?: string;
    readonly timeoutS?: number;
    readonly keepsFailed?: boolean;
    readonly inOrder?: boolean;
    readonly mayLoseData?: boolean;
  };
  /** Sticky notes and descriptions the author left behind. */
  readonly notes: readonly string[];
}

export type Likelihood = 'likely' | 'possible' | 'worth-knowing';

export interface Finding {
  readonly rule: string;
  readonly step: string;
  /** For a gap on one output. */
  readonly out?: number;
  readonly title: string;
  readonly what: string;
  readonly fix: string;
  readonly likelihood: Likelihood;
  /** The setting or text in the file that led to this. */
  readonly evidence: string;
}
