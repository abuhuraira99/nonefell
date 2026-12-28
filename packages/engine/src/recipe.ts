import {
  diff,
  fill,
  graphOf,
  Unreadable,
  upstream,
  type FlowMap,
  type Step,
} from '@nonefell/flowmap';
import { canonical, flatten } from './cells.ts';
import type { Recipe } from './replay.ts';
import type { VersionedMap } from './cause.ts';

type Json = Record<string, unknown>;

/** What each earlier step gave back for this record. Real answers only. */
export type Answers = Readonly<Record<string, Json>>;

export interface Payload {
  readonly step: string;
  /** What the step would send, as fields. */
  readonly body: Json;
  readonly params: Json;
}

/**
 * Works out what a step would send for one record, by reading the flow the way
 * the platform does. It follows the record from the trigger, and gives up with
 * a reason wherever something can't be known without running it.
 */
export function rebuild(map: FlowMap, target: string, trigger: Json, answers: Answers): Payload {
  const g = graphOf(map);
  const step = g.step.get(target);
  if (!step) throw new Unreadable('This step is no longer in the flow');
  const memo = new Map<string, Json>();
  const itemOf = (id: string, depth = 0): Json => {
    const known = memo.get(id);
    if (known) return known;
    if (depth > 60) throw new Unreadable('The path is too long');
    const s = g.step.get(id)!;
    const value = settle(s, id, depth);
    memo.set(id, value);
    return value;
  };
  const arriving = (id: string, depth: number): Json => {
    const from = g.before.get(id)?.[0]?.from;
    if (!from) throw new Unreadable('The start of this path is unknown');
    return itemOf(from, depth + 1);
  };
  const settle = (s: Step, id: string, depth: number): Json => {
    if (s.kind === 'trigger') return trigger;
    if (
      s.disabled ||
      ['filter', 'switch', 'pass', 'wait', 'limit', 'dedupe', 'loop'].includes(s.kind)
    )
      return arriving(id, depth);
    if (answers[id]) return answers[id];
    if (s.kind === 'shape' && /\.set$/.test(s.type)) return shaped(s, arriving(id, depth));
    throw new Unreadable(`“${s.name}” has to run to know what it gives`);
  };
  const shaped = (s: Step, json: Json): Json => {
    const list = (
      s.params['assignments'] as { assignments?: { name: string; value: unknown }[] } | undefined
    )?.assignments;
    if (!list) throw new Unreadable(`“${s.name}” can't be read`);
    const scope = scopeFor(() => json);
    const set = Object.fromEntries(list.map((a) => [a.name, fill(a.value, scope)]));
    return s.params['includeOtherFields'] === true ? { ...json, ...set } : set;
  };
  const byName = new Map(map.steps.map((s) => [s.name, s.id]));
  // The arriving item is only worked out when an expression really reads it.
  const scopeFor = (
    json: () => Json,
  ): { readonly json: Json; step: (name: string) => unknown } => ({
    get json() {
      return json();
    },
    step: (name) => {
      const id = byName.get(name);
      if (!id) throw new Unreadable(`“${name}” isn't in the flow`);
      return itemOf(id);
    },
  });
  const params = fill(
    step.params,
    scopeFor(() => arriving(target, 0)),
  ) as Json;
  return { step: target, body: bodyOf(params), params };
}

/** The fields inside a step's settings that travel to the other side. */
export function bodyOf(params: Json): Json {
  const text = params['jsonBody'];
  if (text !== null && typeof text === 'object') return text as Json;
  if (typeof text === 'string' && text.trim() !== '') {
    try {
      return JSON.parse(text) as Json;
    } catch {
      throw new Unreadable('What it sends is not readable as JSON');
    }
  }
  const pairs = (
    params['bodyParameters'] as { parameters?: { name: string; value: unknown }[] } | undefined
  )?.parameters;
  if (pairs) return Object.fromEntries(pairs.map((p) => [p.name, p.value]));
  const columns = (params['columns'] as { value?: Json } | undefined)?.value;
  if (columns) return columns;
  if (params['toEmail'] !== undefined)
    return {
      to: params['toEmail'],
      subject: params['subject'],
      text: params['text'] ?? params['html'],
    };
  throw new Unreadable('What this step sends is written in a way that can’t be read safely');
}

export interface Example {
  readonly trigger: Json;
  readonly answers: Answers;
  /** What really arrived for this record. */
  readonly arrived: Json;
}

/**
 * Checks a recipe against the past. Every field it would send must match what
 * really arrived, for every example. Fields that the destination adds itself
 * don't count against it, fields that differ do.
 */
export function prove(
  map: FlowMap,
  target: string,
  end: string,
  examples: readonly Example[],
): Recipe & { readonly trouble?: string; readonly unseen?: readonly string[] } {
  let rebuilt = 0;
  let trouble: string | undefined;
  const unseen = new Set<string>();
  for (const e of examples) {
    try {
      const made = flatten(rebuild(map, target, e.trigger, e.answers).body);
      const there = flatten(e.arrived);
      // An empty value where the real one had something is as wrong as another value.
      const known = Object.keys(made).filter((n) => there[n] !== undefined);
      const wrong = known.find((n) => canonical(made[n]) !== canonical(there[n]));
      for (const n of Object.keys(made)) if (there[n] === undefined) unseen.add(n);
      if (wrong) trouble ??= `“${wrong}” came out different`;
      else if (known.length === 0)
        trouble ??= 'Nothing it sends can be recognised at the other end';
      else rebuilt += 1;
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      trouble ??= error.message;
    }
  }
  return {
    end,
    rebuilt,
    tried: examples.length,
    ...(trouble ? { trouble } : {}),
    ...(unseen.size > 0 ? { unseen: [...unseen].slice(0, 8) } : {}),
  };
}

/** Steps whose own answers a later step needs, in the order they have to be done. */
export function orderOf(map: FlowMap, targets: readonly string[]): string[] {
  const g = graphOf(map);
  return [...targets].sort(
    (a, b) =>
      Number(upstream(g, a).some((s) => s.id === b)) -
        Number(upstream(g, b).some((s) => s.id === a)) ||
      (g.depth.get(a) ?? 0) - (g.depth.get(b) ?? 0),
  );
}

/**
 * When this step, or anything that feeds it, was last changed. Older rows were
 * made by a different recipe and prove nothing about this one.
 */
export function unchangedSince(versions: readonly VersionedMap[], target: string): number {
  const sorted = [...versions].sort((a, b) => a.at - b.at);
  for (let i = sorted.length - 1; i > 0; i -= 1) {
    const now = sorted[i]!;
    const feeds = new Set([
      target,
      ...upstream(graphOf(now.map), target)
        .filter((s) => s.kind === 'shape' || s.kind === 'code')
        .map((s) => s.id),
    ]);
    if (diff(sorted[i - 1]!.map, now.map).some((c) => feeds.has(c.step))) return now.at;
  }
  return sorted[0]?.at ?? -Infinity;
}
