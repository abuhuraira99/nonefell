import type { FlowMap, Link, Step } from './types.ts';

export interface Graph {
  readonly map: FlowMap;
  readonly step: ReadonlyMap<string, Step>;
  readonly next: ReadonlyMap<string, readonly Link[]>;
  readonly before: ReadonlyMap<string, readonly Link[]>;
  readonly starts: readonly Step[];
  /** Distance from the start, counted along the longest simple path. */
  readonly depth: ReadonlyMap<string, number>;
}

export function graphOf(map: FlowMap): Graph {
  const step = new Map(map.steps.map((s) => [s.id, s]));
  const next = new Map<string, Link[]>();
  const before = new Map<string, Link[]>();
  for (const l of map.links) {
    if (!step.has(l.from) || !step.has(l.to)) continue;
    next.set(l.from, [...(next.get(l.from) ?? []), l]);
    before.set(l.to, [...(before.get(l.to) ?? []), l]);
  }
  const starts = map.steps.filter(
    (s) => s.kind === 'trigger' || (!before.has(s.id) && next.has(s.id)),
  );
  const depth = new Map<string, number>();
  // Longest path that never revisits a step, bounded so a loop can't run away.
  let budget = 20_000;
  const walk = (id: string, d: number, trail: Set<string>): void => {
    if ((depth.get(id) ?? -1) >= d || trail.has(id) || budget-- <= 0) return;
    depth.set(id, d);
    trail.add(id);
    for (const l of next.get(id) ?? []) walk(l.to, d + 1, trail);
    trail.delete(id);
  };
  for (const s of starts) walk(s.id, 0, new Set());
  let last = Math.max(0, ...depth.values());
  for (const s of map.steps) if (!depth.has(s.id)) depth.set(s.id, (last += 1));
  return { map, step, next, before, starts, depth };
}

/** Every step reachable after this one, nearest first. */
export function after(g: Graph, id: string, out?: number): Step[] {
  const seen = new Set<string>([id]);
  const queue = (g.next.get(id) ?? [])
    .filter((l) => out === undefined || l.out === out)
    .map((l) => l.to);
  const found: Step[] = [];
  while (queue.length > 0) {
    const n = queue.shift()!;
    if (seen.has(n)) continue;
    seen.add(n);
    found.push(g.step.get(n)!);
    for (const l of g.next.get(n) ?? []) queue.push(l.to);
  }
  return found;
}

export function upstream(g: Graph, id: string): Step[] {
  const seen = new Set<string>([id]);
  const queue = (g.before.get(id) ?? []).map((l) => l.from);
  const found: Step[] = [];
  while (queue.length > 0) {
    const n = queue.shift()!;
    if (seen.has(n)) continue;
    seen.add(n);
    found.push(g.step.get(n)!);
    for (const l of g.before.get(n) ?? []) queue.push(l.from);
  }
  return found;
}

/** Steps that change the world outside: rows, messages, calls that send. */
export function isEffect(s: Step): boolean {
  if (s.disabled) return false;
  if (s.kind === 'write' || s.kind === 'send') return true;
  if (s.kind !== 'call') return false;
  const method = String(s.params['method'] ?? s.params['requestMethod'] ?? 'GET').toUpperCase();
  return method !== 'GET' && method !== 'HEAD' && !onlyAsks(s);
}

/** Many services take questions as a POST: language models, scrapers, converters, searches, logins. */
const ASKS =
  /openai|mistral|generativelanguage|aiplatform|groq\.com|openrouter|perplexity|cohere|deepseek|x\.ai|replicate|huggingface|elevenlabs|deepgram|assemblyai|dashscope|fal\.(?:ai|run)|stability\.ai|ollama|:11434|firecrawl|apify|serper|tavily|exa\.ai|scrap|crawl|browserless|brightdata|\/(?:v\d+\/)?(?:chat\/completions|completions|embeddings|responses|v1\/messages|images\/generations|audio\/\w+|transcri\w*|generate\w*|predict|infer\w*|rerank|search|query|lookup|convert|screenshot|ocr|parse|extract|analy[sz]e|classify|translate|validate|verify|check|token|oauth\w*|login|auth\w*|sessions?)(?:$|[/?:"'}])/i;
function onlyAsks(s: Step): boolean {
  const url = String(s.params['url'] ?? s.params['requestUrl'] ?? '');
  if (/graphql/i.test(url) || /"query"\s*:/.test(JSON.stringify(s.params)))
    return !/\bmutation\b/.test(JSON.stringify(s.params)) && /graphql/i.test(url);
  return ASKS.test(url);
}

export function wired(g: Graph, id: string, out: number): boolean {
  return (g.next.get(id) ?? []).some((l) => l.out === out);
}
