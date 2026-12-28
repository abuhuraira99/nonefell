import type { FlowMap, Link, Step } from './types.ts';
import { texts } from './expr.ts';
import { list } from './names.ts';

export interface Change {
  readonly step: string;
  readonly kind:
    'added' | 'removed' | 'changed' | 'switched-off' | 'switched-on' | 'rewired' | 'settings';
  readonly words: string;
  readonly before?: string;
  readonly after?: string;
  readonly setting?: string;
}

const QUIET = new Set([
  'conditions.options.version',
  'cachedResultName',
  'cachedResultUrl',
  'webhookId',
]);

/** What changed between two versions, in words. Moving a step around is not a change. */
export function diff(a: FlowMap, b: FlowMap): Change[] {
  const out: Change[] = [];
  const old = new Map(a.steps.map((s) => [s.id, s]));
  const now = new Map(b.steps.map((s) => [s.id, s]));
  for (const s of b.steps) {
    const was = old.get(s.id);
    if (!was) out.push({ step: s.id, kind: 'added', words: `“${s.name}” was added` });
    else out.push(...compareStep(was, s));
  }
  for (const s of a.steps) {
    if (!now.has(s.id)) out.push({ step: s.id, kind: 'removed', words: `“${s.name}” was removed` });
  }
  for (const s of b.steps) {
    if (!old.has(s.id)) continue;
    const before = targets(a.links, s.id);
    const after = targets(b.links, s.id);
    const gone = before.filter(
      (t) => !after.includes(t) && now.has(t.split(' ').slice(1).join(' ')),
    );
    const fresh = after.filter(
      (t) => !before.includes(t) && old.has(t.split(' ').slice(1).join(' ')),
    );
    if (gone.length + fresh.length === 0) continue;
    const name = (t: string): string => t.split(' ').slice(1).join(' ');
    out.push({
      step: s.id,
      kind: 'rewired',
      words: gone.length
        ? `“${s.name}” no longer leads to ${list(gone.map((t) => `“${name(t)}”`))}`
        : `“${s.name}” now leads to ${list(fresh.map((t) => `“${name(t)}”`))}`,
    });
  }
  return out;
}

const targets = (links: readonly Link[], from: string): string[] =>
  links.filter((l) => l.from === from).map((l) => `${l.out} ${l.to}`);

function compareStep(a: Step, b: Step): Change[] {
  const out: Change[] = [];
  if (a.disabled !== b.disabled) {
    out.push({
      step: b.id,
      kind: b.disabled ? 'switched-off' : 'switched-on',
      words: `“${b.name}” was switched ${b.disabled ? 'off' : 'on'}`,
    });
  }
  const left = leaves(a.params);
  const right = leaves(b.params);
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    if (QUIET.has(key) || /(?:^|\.)(?:id|cachedResultName|cachedResultUrl)$/.test(key)) continue;
    const x = left.get(key);
    const y = right.get(key);
    if (x === y) continue;
    out.push({
      step: b.id,
      kind: 'changed',
      setting: key,
      words: `In “${b.name}”, ${settingWords(key)} changed`,
      before: x ?? 'not set',
      after: y ?? 'not set',
    });
  }
  const behaviours: [keyof Step, string][] = [
    ['onError', 'what happens on an error'],
    ['retries', 'trying again after an error'],
    ['keepsGoingWhenEmpty', 'going on with an empty result'],
    ['onlyFirst', 'handling only the first record'],
  ];
  for (const [key, words] of behaviours) {
    if (a[key] === b[key]) continue;
    out.push({
      step: b.id,
      kind: 'changed',
      setting: key,
      words: `In “${b.name}”, ${words} changed`,
      before: say(a[key]),
      after: say(b[key]),
    });
  }
  return out;
}

const ERROR_WORDS: Record<string, string> = {
  stop: 'stop the run',
  hide: 'carry on as if nothing happened',
  branch: 'use the error path',
  'retry-later': 'keep it and try again',
};
const say = (v: unknown): string =>
  typeof v === 'boolean' ? (v ? 'on' : 'off') : (ERROR_WORDS[String(v)] ?? String(v));

function leaves(value: unknown): Map<string, string> {
  const out = new Map(texts(value).map(({ path, text }) => [path, text]));
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'number' || typeof v === 'boolean') out.set(path, String(v));
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v !== null && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(value, '');
  return out;
}

function settingWords(path: string): string {
  if (/conditions.*leftValue|value1$/.test(path)) return 'the field the condition looks at';
  if (/conditions.*rightValue|value2$/.test(path)) return 'the value the condition wants';
  if (/conditions.*operation/.test(path)) return 'how the condition compares';
  if (/jsCode|functionCode|pythonCode/.test(path)) return 'the code';
  if (/^url$/.test(path)) return 'the address';
  if (/jsonBody|^body/.test(path)) return 'what it sends';
  if (/limit|maxItems|returnAll/i.test(path)) return 'how many records it reads';
  const last =
    path
      .replace(/\[\d+\]/g, '')
      .split('.')
      .filter((p) => p !== 'value' && p !== 'values')
      .pop() ?? path;
  return `“${last}”`;
}
