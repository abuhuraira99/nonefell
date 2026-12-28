import type { Protection, SeenRow } from '@nonefell/engine';

export type Json = Record<string, unknown>;
export type Settings = Readonly<Record<string, string>>;

/** One field on the form where a person connects something. */
export interface Setting {
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  readonly secret?: boolean;
  readonly optional?: boolean;
  readonly example?: string;
}

export interface Page {
  readonly rows: readonly SeenRow[];
  /** Hand this back to go on reading. Absent when the end was reached. */
  readonly cursor?: string;
  /** Everything up to this moment, by the other side's clock, has been read. Only on the last page. */
  readonly readThrough?: number;
  /** All rows are read every time, so a row that is gone was removed. */
  readonly whole?: boolean;
}

export interface Ask {
  readonly fetch: typeof fetch;
  readonly now: () => number;
}

export interface SendRequest {
  readonly body: Json;
  /** The same for every attempt to put this record here. */
  readonly key: string;
  readonly identity: { readonly field: string; readonly value: string } | null;
}

export type SendAnswer =
  | { readonly ok: true; readonly id?: string; readonly answer: Json }
  /** A clear no. It was not done. */
  | { readonly ok: false; readonly why: string };

/**
 * A place where records start or arrive. Every connector passes the same
 * contract tests, in test/contract.test.ts.
 */
export interface End {
  readonly id: string;
  readonly name: string;
  readonly settings: readonly Setting[];
  /** Has it been used against the real service? Said in the app wherever the connector appears. */
  readonly tried: 'real' | 'stand-in';
  /** The narrowest permission that is enough to read. */
  readonly readOnly: string;
  /** Usual delay before a new row can be read back. */
  readonly settleMs: number;
  list(
    settings: Settings,
    ask: Ask,
    from: { readonly since: number; readonly cursor?: string },
  ): Promise<Page>;
  readonly protection: (settings: Settings) => Protection;
  /** Null: it isn't there. Throws when it can't be looked up. */
  find?(settings: Settings, ask: Ask, field: string, value: string): Promise<SeenRow | null>;
  /** Uses `writeKey`, a separate permission given later. */
  send?(settings: Settings, ask: Ask, request: SendRequest): Promise<SendAnswer>;
}

/** Something went wrong while talking to the other side. Never holds a secret or a customer. */
export class Trouble extends Error {
  readonly kind: 'login' | 'limit' | 'gone' | 'down' | 'answer';
  readonly retryAt: number | undefined;
  constructor(kind: Trouble['kind'], message: string, retryAt?: number) {
    super(message);
    this.kind = kind;
    this.retryAt = retryAt;
  }
}

export const need = (s: Settings, name: string): string => {
  const v = s[name]?.trim();
  if (!v) throw new Trouble('answer', `“${name}” is missing`);
  return v;
};

/** Reads JSON and turns every kind of failure into a Trouble. */
export async function readJson(
  ask: Ask,
  url: string,
  init: RequestInit = {},
): Promise<{ body: unknown; headers: Headers }> {
  let r: Response;
  try {
    r = await ask.fetch(url, { ...init, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Trouble('down', `No answer from ${hostOf(url)}`);
  }
  if (r.status === 401 || r.status === 403)
    throw new Trouble(
      'login',
      `${hostOf(url)} turned Nonefell away (${r.status}). The key has expired or lacks the right to read`,
    );
  if (r.status === 429) {
    const wait = Number(r.headers.get('retry-after') ?? NaN);
    throw new Trouble(
      'limit',
      `${hostOf(url)} asked to slow down`,
      ask.now() + (Number.isFinite(wait) ? wait * 1000 : 30_000),
    );
  }
  if (r.status === 404 || r.status === 410)
    throw new Trouble('gone', `${hostOf(url)} has nothing at this address (${r.status})`);
  if (!r.ok)
    throw new Trouble(r.status >= 500 ? 'down' : 'answer', `${hostOf(url)} answered ${r.status}`);
  const text = await r.text();
  try {
    return { body: text ? JSON.parse(text) : {}, headers: r.headers };
  } catch {
    const page = /<html/i.test(text);
    throw new Trouble(
      page ? 'login' : 'answer',
      page
        ? `${hostOf(url)} answered with a web page instead of data. This is often a sign-in page`
        : `${hostOf(url)} didn't answer with JSON`,
    );
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'the address';
  }
}

export const bearer = (key: string): Record<string, string> => ({
  authorization: `Bearer ${key}`,
  'content-type': 'application/json',
});

/** Reads "a.b.0.c". */
export function dig(value: unknown, path: string): unknown {
  if (path === '') return value;
  return path
    .split('.')
    .reduce<unknown>(
      (v, k) => (v !== null && typeof v === 'object' ? (v as Json)[k] : undefined),
      value,
    );
}

export function timeOf(raw: unknown): number {
  if (typeof raw === 'number') return raw < 1e11 ? raw * 1000 : raw;
  const t = Date.parse(String(raw ?? ''));
  return Number.isNaN(t) ? NaN : t;
}
