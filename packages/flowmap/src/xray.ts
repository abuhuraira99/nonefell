import type { Finding, FlowMap, Step } from './types.ts';
import { after, graphOf, isEffect, upstream, wired, type Graph } from './graph.ts';
import { fieldsUsed, stepsNamed, texts } from './expr.ts';
import { list } from './names.ts';
import { rulesOf, rulesWords } from './n8n.ts';

/** Words that show a step is looking at a failure, and not only at some field called "status". */
const FAILURE = /\b(?:errors?|errorMessage|userErrors|failed|failure)\b/i;
const TRUTH =
  /\b(?:error|errors|userErrors|success|ok|status|statusCode|failed|result_code|faults?)\b/i;
const LISTING =
  /(?:[?&](?:limit|per_page|page_size|pagesize|page|maxResults|first)=)|\/(?:orders|products|customers|contacts|items|records|tickets|leads|users|invoices|deals|companies|posts|messages|transactions|payments|events|rows|list|all)(?:\.json)?\/?(?:\?|$|["'}\s])/i;

/** Finds the places where a flow can lose a record and still report success. */
export function xray(map: FlowMap): Finding[] {
  const g = graphOf(map);
  const found: Finding[] = [];
  const reached = new Set(g.starts.flatMap((s) => [s.id, ...after(g, s.id).map((x) => x.id)]));
  for (const step of map.steps) {
    if (step.disabled) {
      if (g.before.has(step.id) && g.next.has(step.id)) found.push(skipped(step));
      continue;
    }
    if (!reached.has(step.id)) continue;
    for (const rule of map.platform === 'n8n' ? N8N_RULES : MAKE_RULES) {
      const hit = rule(step, g);
      if (hit) found.push(...(Array.isArray(hit) ? hit : [hit]));
    }
  }
  found.push(...wholeFlow(g));
  // Once is enough for what is true of every message.
  const first = found.find((f) => f.rule === 'accepted-not-delivered');
  const kept = found.filter((f) => f.rule !== 'accepted-not-delivered' || f === first);
  const order = { likely: 0, possible: 1, 'worth-knowing': 2 };
  return kept.sort(
    (a, b) =>
      order[a.likelihood] - order[b.likelihood] ||
      (g.depth.get(a.step) ?? 999) - (g.depth.get(b.step) ?? 999),
  );
}

type RuleFn = (s: Step, g: Graph) => Finding | Finding[] | null;

const hasEffectAfter = (g: Graph, id: string, out?: number): boolean =>
  after(g, id, out).some(isEffect);
const isWebhook = (s: Step): boolean => /webhook$|gateway:custom/i.test(s.type);

function skipped(s: Step): Finding {
  return {
    rule: 'switched-off',
    step: s.id,
    title: 'This step is switched off',
    what: 'Records pass over it as if it were done. Nothing in the run shows that it was skipped.',
    fix: 'Switch it on, or remove it if it is no longer needed.',
    likelihood: 'likely',
    evidence: 'disabled: true',
  };
}

const filterGap: RuleFn = (s, g) => {
  if (s.kind !== 'filter' || !g.next.has(s.id)) return null;
  const words = rulesWords(rulesOf(s.params), combinator(s.params));
  const isFilter = s.outs[0] === 'kept';
  const missing = isFilter ? 1 : s.outs.findIndex((_, i) => i < 2 && !wired(g, s.id, i));
  if (missing < 0) return null;
  const used = isFilter || missing === 1 ? 0 : 1;
  // A check that sends failures somewhere and lets the good ones end is what this page recommends.
  if (used === 1 && rulesOf(s.params).some((r) => TRUTH.test(r.left))) return null;
  if (!hasEffectAfter(g, s.id, used)) return null;
  const exact = rulesOf(s.params).some(
    (r) => /^equals?$/.test(r.op) && r.right !== '' && !/^(?:true|false|\d+)$/.test(r.right),
  );
  return {
    rule: 'filter-without-else',
    step: s.id,
    out: missing,
    title: 'Records that don’t match end here, silently',
    what: `Only records where ${words || 'the condition holds'} go on. The others stop, and the run still says success.${exact ? ' It wants an exact spelling, so a renamed field or a different capital letter stops everything.' : ''}`,
    fix: 'Lead the other output somewhere you can see it, such as a row in a “set aside” sheet.',
    likelihood: exact ? 'likely' : 'possible',
    evidence: words || 'one output leads nowhere',
  };
};

function combinator(params: Readonly<Record<string, unknown>>): string {
  const c = params['conditions'] as { combinator?: string } | undefined;
  return (c?.combinator ?? params['combineOperation']) === 'or' ||
    params['combineOperation'] === 'any'
    ? 'or'
    : 'and';
}

const switchGap: RuleFn = (s, g) => {
  if (s.kind !== 'switch' || s.type.startsWith('builtin') || !g.next.has(s.id)) return null;
  const out: Finding[] = [];
  if (!s.outs.includes('anything else') && s.params['mode'] !== 'expression') {
    out.push({
      rule: 'switch-without-rest',
      step: s.id,
      title: 'Anything the rules don’t name disappears',
      what: 'A record that fits none of the paths leaves the flow here without a trace.',
      fix: 'Turn on the extra output for everything else (Options, Fallback Output) and lead it somewhere visible.',
      likelihood: 'likely',
      evidence: `${s.outs.filter((o) => o !== 'error').length} paths, no path for the rest`,
    });
  }
  s.outs.forEach((name, i) => {
    if (name === 'error' || wired(g, s.id, i)) return;
    out.push({
      rule: 'switch-open-path',
      step: s.id,
      out: i,
      title: `The path “${name}” leads nowhere`,
      what: 'Records sent down this path stop at once.',
      fix: 'Connect it, or remove the path if those records should be ignored.',
      likelihood: 'possible',
      evidence: `output ${i + 1} has no connection`,
    });
  });
  return out;
};

const errorIn200: RuleFn = (s, g) => {
  if (s.kind !== 'call' || s.outs.length === 0) return null;
  const graphql =
    /graphql/i.test(s.type) ||
    /graphql/i.test(String(s.params['url'] ?? '')) ||
    /\bmutation\b/.test(JSON.stringify(s.params));
  if (!graphql && !isEffect(s)) return null;
  if (checked(s, g)) return null;
  return {
    rule: 'error-in-success',
    step: s.id,
    title: 'A polite refusal looks like success',
    what: graphql
      ? 'This service answers “200 OK” even when it refuses, and puts the reason inside the answer. Nothing after this step reads it.'
      : 'Many services answer “200 OK” with an error written inside. Nothing after this step reads the answer.',
    fix: 'Add a condition right after it that checks for the ID you expect back, and lead the other case somewhere visible.',
    likelihood: graphql ? 'likely' : 'possible',
    evidence: `${String(s.params['method'] ?? s.params['requestMethod'] ?? 'POST')} call, answer never checked`,
  };
};

/** Does a condition or code after this step look at an error or a status? */
function checked(s: Step, g: Graph): boolean {
  return after(g, s.id).some((n) => {
    if (!['filter', 'switch', 'code', 'stop'].includes(n.kind)) return false;
    return texts(n.params).some(
      ({ text }) => TRUTH.test(text) || new RegExp(`['"]${escape(s.name)}['"]`).test(text),
    );
  });
}
const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const hiddenError: RuleFn = (s, g) => {
  if (s.onError !== 'hide') return null;
  if (
    (g.next.get(s.id) ?? []).some(({ to }) => {
      const n = g.step.get(to)!;
      return (
        ['filter', 'switch', 'stop'].includes(n.kind) &&
        texts(n.params).some(({ text }) => FAILURE.test(text))
      );
    })
  )
    return null;
  if (!isEffect(s) && !g.next.has(s.id)) return null;
  return {
    rule: 'hidden-error',
    step: s.id,
    title: 'Errors here are hidden on purpose',
    what: 'When this step fails, the flow carries on and the run is marked a success. No error alarm goes off, because nothing failed officially.',
    fix: 'Use “Continue (using error output)” and lead that output somewhere visible.',
    likelihood: 'likely',
    evidence: 'On Error: continue',
  };
};

const openErrorPath: RuleFn = (s, g) => {
  if (s.onError !== 'branch' || wired(g, s.id, s.outs.length - 1)) return null;
  return {
    rule: 'error-path-open',
    step: s.id,
    out: s.outs.length - 1,
    title: 'The error path leads nowhere',
    what: 'Failed records are sent down a separate error output, and nothing is connected to it. They vanish and the run says success.',
    fix: 'Connect the error output to a message or a list of failed records.',
    likelihood: 'likely',
    evidence: 'error output has no connection',
  };
};

const firstPage: RuleFn = (s, g) => {
  if (!hasEffectAfter(g, s.id) && g.map.steps.some(isEffect)) return null;
  const p = s.params;
  if (
    s.kind === 'read' &&
    /getAll|getMany|search/i.test(String(p['operation'] ?? '')) &&
    p['returnAll'] !== true &&
    !/googleSheets$/i.test(s.type)
  ) {
    const limit = Number(p['limit'] ?? 50);
    if (limit <= 1) return null;
    return {
      rule: 'first-page-only',
      step: s.id,
      title: `It reads ${limit} records and stops`,
      what: `If there are more than ${limit}, the rest are never read. The run looks the same either way.`,
      fix: 'Turn on “Return All”, or make sure each run can never have more than this.',
      likelihood: 'likely',
      evidence: p['limit'] === undefined ? 'limit left at its default of 50' : `limit: ${limit}`,
    };
  }
  if (s.kind === 'call' && !isEffect(s)) {
    const options = (p['options'] ?? {}) as {
      pagination?: { pagination?: { paginationMode?: string } };
    };
    if (options.pagination?.pagination || options.pagination) return null;
    const query = JSON.stringify(p['queryParameters'] ?? '');
    const paged = /"name":"(?:limit|per_page|page_size|pageSize|page|offset|maxResults)"/.test(
      query,
    );
    if (!paged && !LISTING.test(String(p['url'] ?? ''))) return null;
    if (
      upstream(g, s.id).some((u) => u.kind === 'loop') ||
      /cursor|offset|next|\$json\.page|\$runIndex/i.test(
        String(p['url']) + query.replace(/"name":"\w+"/g, ''),
      )
    )
      return null;
    return {
      rule: 'first-page-only',
      step: s.id,
      title: 'It reads the first page only',
      what: 'This address returns a list in pages. Everything after the first page is never read, and the run says success.',
      fix: 'Turn on Pagination in the options of this step.',
      likelihood: paged ? 'likely' : 'possible',
      evidence: `${String(p['url'] ?? 'list call').slice(0, 80)}, no pagination`,
    };
  }
  return null;
};

/** A download or a look at one thing by its ID gives that thing or an error. A search can give nothing at all. */
function canBeEmpty(s: Step): boolean {
  if (/redis|readWriteFile|readBinaryFile/i.test(s.type)) return false;
  const op = String(s.params['operation'] ?? '');
  return op === ''
    ? /sheet|postgres|mysql|mongo|sql|supabase|airtable|baserow|nocodb|notion|datatable/i.test(
        s.type,
      )
    : !/^(?:get|download|read|export|info|copy|move|share)$/i.test(op) ||
        /sheet|mongo|supabase|datatable/i.test(s.type);
}

/** A call that asks a list for the ones that fit the record. An empty list ends the flow in n8n. */
function searches(s: Step): boolean {
  if (s.kind !== 'call' || isEffect(s)) return false;
  const url = String(s.params['url'] ?? '');
  if (!LISTING.test(url.replace(/\?.*$/, ''))) return false;
  const inUrl = [...url.matchAll(/[?&]([\w[\].]+)=\{\{/g)].map((m) => m[1]!);
  const given = (s.params['queryParameters'] ?? {}) as {
    parameters?: { name?: string; value?: unknown }[];
  };
  const inForm = (given.parameters ?? [])
    .filter((p) => String(p?.value ?? '').startsWith('='))
    .map((p) => String(p.name));
  return [...inUrl, ...inForm].some(
    (n) => !/key|token|secret|page|cursor|limit|offset|^lat|^lon|lang|format/i.test(n),
  );
}

const emptyEnds: RuleFn = (s, g) => {
  if (
    !(s.kind === 'read' ? canBeEmpty(s) : searches(s)) ||
    s.keepsGoingWhenEmpty ||
    !g.before.has(s.id)
  )
    return null;
  const fromTrigger = (g.before.get(s.id) ?? []).every((l) =>
    /schedule|cron|interval|manual/i.test(g.step.get(l.from)!.type),
  );
  if (fromTrigger || !hasEffectAfter(g, s.id)) return null;
  return {
    rule: 'empty-ends-flow',
    step: s.id,
    title: 'If it finds nothing, the record stops here',
    what: 'A lookup with no result passes nothing on. The steps after it never run, and the run says success.',
    fix: 'Turn on “Always Output Data” in this step’s settings and decide what should happen when nothing is found.',
    likelihood: 'likely',
    evidence: 'lookup in the middle of the flow, Always Output Data is off',
  };
};

/** One row found by its ID, or a list cut to one. */
const looksUpOne = (s: Step): boolean =>
  Number(s.params['limit']) === 1 ||
  (/googleSheets$/i.test(s.type) &&
    Object.keys((s.params['filtersUI'] as object | undefined) ?? {}).length > 0);

const oneStopsAll: RuleFn = (s, g) => {
  if (s.onError !== 'stop' || !isEffect(s)) return null;
  const before = upstream(g, s.id);
  const many = before.find(
    (u) =>
      ['loop', 'split'].includes(u.kind) ||
      (u.kind === 'trigger' && u.params['pollTimes'] !== undefined) ||
      (u.kind === 'read' &&
        !/readWriteFile|readBinaryFile/i.test(u.type) &&
        !looksUpOne(u) &&
        /getAll|getMany|read|search|select|list/i.test(String(u.params['operation'] ?? 'read'))),
  );
  if (!many) return null;
  // The first step that can fail tells the story. The ones behind it would only repeat it.
  if (before.some((u) => isEffect(u) && u.onError === 'stop' && upstream(g, u.id).includes(many)))
    return null;
  return {
    rule: 'one-stops-all',
    step: s.id,
    title: 'One bad record stops all the ones behind it',
    what: `“${many.name}” brings several records. If one of them fails here, the run ends and the rest are never handled.`,
    fix: 'Let this step continue with its error output, so that a bad record steps aside and the others go on.',
    likelihood: 'possible',
    evidence: `On Error: stop, after “${many.name}”`,
  };
};

const literal: RuleFn = (s) => {
  if (s.kind === 'code' || s.type.endsWith('stickyNote')) return null;
  const hit = texts(s.params).find(
    ({ text, path }) =>
      !text.startsWith('=') &&
      /\{\{\s*(?:\$|json)[^}]*\}\}/.test(text) &&
      !/html|jsCode|content$|message.*prompt|(?:^|\.)query$/i.test(path),
  );
  if (!hit || s.kind === 'model') return null;
  return {
    rule: 'typed-expression',
    step: s.id,
    title: 'An expression was typed as plain text',
    what: 'The receiver gets the curly brackets themselves instead of the value.',
    fix: 'Switch the field from Fixed to Expression.',
    likelihood: 'likely',
    evidence: `${hit.path}: ${hit.text.slice(0, 70)}`,
  };
};

const ghostStep: RuleFn = (s, g) => {
  const names = new Set(g.map.steps.map((x) => x.name));
  const ghosts = texts(s.params)
    .filter(({ text }) => text.startsWith('=') || s.kind === 'code')
    .flatMap(({ text }) => stepsNamed(text))
    .filter((n) => !names.has(n) && !n.includes('$'));
  if (ghosts.length === 0) return null;
  return {
    rule: 'missing-step',
    step: s.id,
    title: `It reads from “${ghosts[0]}”, which isn’t in this flow`,
    what: 'The step was renamed or removed. The value will be empty or the step will fail.',
    fix: 'Point the expression at the step that exists now.',
    likelihood: 'likely',
    evidence: `$('${ghosts[0]}')`,
  };
};

/** Fields a step leaves behind, when that can be known from the file alone. */
function leaves(s: Step): Set<string> | null {
  if (!/\.set$/.test(s.type)) return null;
  const p = s.params;
  const keepsAll =
    p['includeOtherFields'] === true ||
    (p['keepOnlySet'] === undefined && p['assignments'] === undefined && p['fields'] === undefined);
  if (
    p['keepOnlySet'] === false ||
    keepsAll ||
    (p['fields'] !== undefined && p['include'] !== 'none')
  )
    return null;
  const a = (p['assignments'] as { assignments?: { name?: string }[] } | undefined)?.assignments;
  const v1 = Object.values((p['values'] ?? {}) as Record<string, { name?: string }[]>).flat();
  const named = [...(a ?? []), ...v1].map((x) => x?.name).filter((n): n is string => Boolean(n));
  return named.length > 0 ? new Set(named.map((n) => n.split('.')[0]!)) : null;
}

const wiped: RuleFn = (s, g) => {
  const kept = leaves(s);
  if (!kept) return null;
  const lost = new Map<string, string>();
  const queue = (g.next.get(s.id) ?? []).map((l) => l.to);
  const seen = new Set<string>();
  while (queue.length > 0) {
    const n = g.step.get(queue.shift()!)!;
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    if ((g.before.get(n.id) ?? []).length > 1) continue;
    for (const { text } of texts(n.params)) {
      if (!text.startsWith('=')) continue;
      for (const use of fieldsUsed(text))
        if (use.step === null && !kept.has(use.field.split('.')[0]!)) lost.set(use.field, n.name);
    }
    if (['filter', 'switch', 'pass', 'wait'].includes(n.kind))
      queue.push(...(g.next.get(n.id) ?? []).map((l) => l.to));
  }
  if (lost.size === 0) return null;
  const [field, reader] = [...lost][0]!;
  return {
    rule: 'wiped-fields',
    step: s.id,
    title: `This step drops “${field}”, and “${reader}” needs it`,
    what: 'It keeps only the fields it sets. Later steps read a field that is no longer there and get an empty value.',
    fix: 'Turn on “Include Other Input Fields”, or add the field here.',
    likelihood: 'likely',
    evidence: `keeps ${list([...kept].slice(0, 5))}`,
  };
};

/** After a call, the current item is the answer, not the record that was sent. */
const answerReplaces: RuleFn = (s, g) => {
  if (!isEffect(s) && s.kind !== 'send') return null;
  const before = g.before.get(s.id) ?? [];
  if (before.length !== 1) return null;
  const previous = g.step.get(before[0]!.from)!;
  if (!['send', 'write'].includes(previous.kind) || previous.disabled) return null;
  if (/googleSheets|postgres|mySql|airtable|supabase/i.test(previous.type)) return null;
  const uses = texts(s.params)
    .filter(({ text }) => text.startsWith('='))
    .flatMap(({ text }) => fieldsUsed(text))
    .filter(
      (u) =>
        u.step === null &&
        !/^(?:id|key|ts|status|statusCode|success|data|body|message|messageId|threadId|error|errors|result|response|url|name|properties)\b/i.test(
          u.field,
        ),
    );
  if (uses.length === 0) return null;
  return {
    rule: 'wiped-fields',
    step: s.id,
    title: `“${uses[0]!.field}” may be gone by now`,
    what: `“${previous.name}” replaces the record with its own answer. This step still reads “${uses[0]!.field}” from what arrives, and that may be empty.`,
    fix: 'Read the field from the step that had it, by naming that step in the expression.',
    likelihood: 'possible',
    evidence: `$json.${uses[0]!.field} after “${previous.name}”`,
  };
};

const retryTwice: RuleFn = (s) => {
  if (!s.retries || !isEffect(s) || safeToRepeat(s)) return null;
  return {
    rule: 'retry-doubles',
    step: s.id,
    title: 'Trying again can do it twice',
    what: 'If the answer is lost but the work was done, the retry does the work a second time.',
    fix: 'Send a key that is the same for every attempt, or look first whether it already exists.',
    likelihood: 'possible',
    evidence: 'Retry On Fail is on, and no repeat protection is set',
  };
};

function safeToRepeat(s: Step): boolean {
  const op = String(s.params['operation'] ?? '');
  if (/upsert|appendOrUpdate|update|delete|put/i.test(op)) return true;
  if (/^(?:PUT|DELETE|PATCH)$/i.test(String(s.params['method'] ?? ''))) return true;
  return /idempoten|skipOnConflict|on conflict|dedup|external_?id/i.test(JSON.stringify(s.params));
}

const repeats: RuleFn = (s, g) => {
  if (!isWebhook(s)) return null;
  const later = after(g, s.id);
  if (later.some((n) => n.kind === 'dedupe')) return null;
  const creates = later.filter((n) => isEffect(n) && !safeToRepeat(n));
  if (creates.length === 0 || later.some((n) => n.kind === 'read')) return null;
  return {
    rule: 'repeat-doubles',
    step: s.id,
    title: 'The same call twice makes everything twice',
    what: `Most services send a call again when the answer is slow. Then ${list(creates.slice(0, 3).map((c) => `“${c.name}”`))} ${creates.length === 1 ? 'happens' : 'happen'} again.`,
    fix: 'Drop repeats right after the trigger, using the ID of the record.',
    likelihood: 'possible',
    evidence: 'nothing after the trigger checks for repeats',
  };
};

const answersEarly: RuleFn = (s, g) => {
  if (!/\.webhook$/.test(s.type) || !hasEffectAfter(g, s.id)) return null;
  const mode = String(s.params['responseMode'] ?? 'onReceived');
  if (mode !== 'onReceived') return null;
  return {
    rule: 'answers-first',
    step: s.id,
    title: 'It says “received” before doing the work',
    what: 'The sender is told all is well at once. If anything fails later, the sender will never try again.',
    fix: 'Answer when the last step is done, or keep a list of what came in so that you can compare.',
    likelihood: 'worth-knowing',
    evidence: 'Respond: Immediately',
  };
};

const onlyFirst: RuleFn = (s, g) => {
  const fan = upstream(g, s.id).some(
    (u) => ['split', 'read', 'loop'].includes(u.kind) || (u.kind === 'call' && !isEffect(u)),
  );
  if (s.onlyFirst && isEffect(s) && fan) {
    return {
      rule: 'first-only',
      step: s.id,
      title: 'Only the first record is handled',
      what: 'This step is set to run once. When several records arrive together, the others are left out.',
      fix: 'Turn off “Execute Once”.',
      likelihood: 'likely',
      evidence: 'Execute Once is on',
    };
  }
  if (!fan) return null;
  const code =
    s.kind === 'code' ? String(s.params['jsCode'] ?? s.params['functionCode'] ?? '') : '';
  const each = s.params['mode'] === 'runOnceForEachItem';
  if (
    code &&
    !each &&
    /(?:\$input\.first\(\)|\bitems\[0\]|\$input\.all\(\)\[0\])/.test(code) &&
    !/\.map\(|for\s*\(|\.forEach\(|\.reduce\(|\.filter\(/.test(code)
  ) {
    return {
      rule: 'first-only',
      step: s.id,
      title: 'The code looks at the first record only',
      what: 'When several records arrive together, the others are dropped here.',
      fix: 'Go through all of them with $input.all(), or set the step to run once for each item.',
      likelihood: 'likely',
      evidence: '$input.first() without a loop',
    };
  }
  return null;
};

const limited: RuleFn = (s, g) => {
  if (s.kind !== 'limit' || !hasEffectAfter(g, s.id)) return null;
  const n = Number(s.params['maxItems'] ?? 1);
  return {
    rule: 'cut-off',
    step: s.id,
    title: `Everything after the first ${n === 1 ? 'record' : `${n} records`} is dropped`,
    what: 'This is often left in from testing. The dropped records are not mentioned anywhere.',
    fix: 'Remove the step, or check that the limit is meant to be there.',
    likelihood: 'possible',
    evidence: `maxItems: ${n}`,
  };
};

const mergeDrops: RuleFn = (s, g) => {
  if (s.kind !== 'merge' || !hasEffectAfter(g, s.id)) return null;
  const p = s.params;
  const by = String(p['combineBy'] ?? p['combinationMode'] ?? '');
  if (p['mode'] === 'combine' && /position/i.test(by)) {
    return {
      rule: 'merge-by-order',
      step: s.id,
      title: 'It pairs records by their order',
      what: 'If one side has a record fewer, every record after it is paired with the wrong one, and the last ones are dropped.',
      fix: 'Combine by a matching field, such as the order number.',
      likelihood: 'likely',
      evidence: 'Combine by: position',
    };
  }
  const join = String(p['joinMode'] ?? 'keepMatches');
  if (p['mode'] === 'combine' && !/all|multiplex/i.test(by) && join === 'keepMatches') {
    return {
      rule: 'merge-drops',
      step: s.id,
      title: 'Records without a partner are dropped',
      what: 'Only records found on both sides go on. The rest end here without a message.',
      fix: 'Choose “Enrich Input 1”, or send the unmatched ones somewhere visible.',
      likelihood: 'likely',
      evidence: 'Output Type: keep matches',
    };
  }
  return null;
};

/** What stands in each catch, inner brackets included. */
function catches(code: string): string[] {
  const out = [...code.matchAll(/except[^:\n]*:\s*\n([^\n]*)/g)].map((m) => m[1]!);
  for (const m of code.matchAll(/catch\s*(?:\([^)]*\))?\s*\{/g)) {
    let deep = 1;
    let i = m.index + m[0].length;
    const from = i;
    while (i < code.length && deep > 0) {
      if (code[i] === '{') deep += 1;
      else if (code[i] === '}') deep -= 1;
      i += 1;
    }
    out.push(code.slice(from, i - 1));
  }
  return out;
}

/** True when the catch does nothing, or puts an empty value where the result should be and nobody asks for it later. */
function saysNothing(body: string, code: string): boolean {
  const left = body
    .replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')
    .replace(/#[^\n]*/g, '')
    .replace(/(?:console\.\w+|print)\([^;]*\);?/g, '')
    .trim();
  if (left === '' || /^(?:continue|pass);?$/.test(left)) return true;
  const empty = String.raw`(?:null|undefined|None|\[\s*\]|\{\s*\}|''|""|false|0)`;
  if (new RegExp(`^return(?:\\s+${empty})?;?$`).test(left)) return true;
  const set = new RegExp(`^([\\w$]+)\\s*=\\s*${empty};?$`).exec(left);
  return set !== null && !new RegExp(`!\\s*${set[1]!}\\b|${set[1]!}\\s*===?\\s*null`).test(code);
}

const swallows: RuleFn = (s, g) => {
  if (s.kind !== 'code' || !hasEffectAfter(g, s.id)) return null;
  const code = String(
    s.params['jsCode'] ?? s.params['functionCode'] ?? s.params['pythonCode'] ?? '',
  );
  const silent = catches(code).find((body) => saysNothing(body, code));
  if (silent !== undefined) {
    return {
      rule: 'code-swallows',
      step: s.id,
      title: 'The code catches errors and says nothing',
      what: 'When something goes wrong inside, the record is lost and the run says success.',
      fix: 'Throw the error again, or return the record with a note that it failed.',
      likelihood: 'likely',
      evidence: `catch { ${silent.trim().slice(0, 50) || 'nothing'} }`,
    };
  }
  if (/return\s*\[\s*\]/.test(code)) {
    return {
      rule: 'code-returns-nothing',
      step: s.id,
      title: 'The code can return nothing',
      what: 'In that case the flow ends here quietly, whatever the reason was.',
      fix: 'Return the record with a reason, and let a later step decide.',
      likelihood: 'possible',
      evidence: 'return []',
    };
  }
  return null;
};

const accepted: RuleFn = (s) => {
  if (s.kind !== 'send') return null;
  return {
    rule: 'accepted-not-delivered',
    step: s.id,
    title: 'Sent is not the same as delivered',
    what: 'The run is green as soon as the provider accepts the message. A bounce or a full mailbox comes later and never reaches this flow.',
    fix: 'Read the delivery report of your provider now and then, or let Nonefell read it.',
    likelihood: 'worth-knowing',
    evidence: s.action,
  };
};

const N8N_RULES: readonly RuleFn[] = [
  filterGap,
  switchGap,
  errorIn200,
  hiddenError,
  openErrorPath,
  firstPage,
  emptyEnds,
  oneStopsAll,
  literal,
  ghostStep,
  wiped,
  answerReplaces,
  retryTwice,
  repeats,
  answersEarly,
  onlyFirst,
  limited,
  mergeDrops,
  swallows,
  accepted,
];

const makeGate: RuleFn = (s, g) => {
  const links = (g.next.get(s.id) ?? []).filter((l) => l.gate !== undefined);
  if (s.kind === 'switch') return null;
  return links
    .filter((l) => isEffect(g.step.get(l.to)!) || hasEffectAfter(g, l.to))
    .map((l) => ({
      rule: 'filter-without-else',
      step: s.id,
      out: l.out,
      title: 'Records that don’t pass the filter end here, silently',
      what: `The filter “${l.gate}” lets a record through only when ${rulesWords(l.gateRules ?? []) || 'its condition holds'}. The rest stop, and the run is green.`,
      fix: 'Put a router before it, with a second route marked as the fallback.',
      likelihood: 'possible' as const,
      evidence: l.gate!,
    }));
};

const makeRouter: RuleFn = (s, g) => {
  if (s.kind !== 'switch') return null;
  const links = g.next.get(s.id) ?? [];
  if (links.length === 0 || links.some((l) => l.gate === undefined)) return null;
  return {
    rule: 'switch-without-rest',
    step: s.id,
    title: 'Anything the routes don’t name disappears',
    what: 'Every route has a filter. A record that fits none of them leaves here without a trace.',
    fix: 'Add one more route and mark it as the fallback.',
    likelihood: 'likely',
    evidence: `${links.length} filtered routes, no fallback`,
  };
};

const makeHandler: RuleFn = (s) => {
  if (s.onError !== 'hide') return null;
  const name = s.notes?.split(': ')[1] ?? 'Ignore';
  return {
    rule: 'hidden-error',
    step: s.id,
    title: `Errors here are hidden by “${name}”`,
    what:
      name === 'Resume'
        ? 'When this step fails, a made-up value takes its place and the scenario is marked a success.'
        : 'When this step fails, the record is dropped and the scenario is marked a success.',
    fix: 'Use “Break” with incomplete runs switched on, so that failed records are kept and can be tried again.',
    likelihood: 'likely',
    evidence: `error handler: ${name}`,
  };
};

const makeHttp: RuleFn = (s) => {
  if (s.type.split(':')[0] !== 'http') return null;
  if (s.params['handleErrors'] === true || s.params['stopOnHttpError'] === true) return null;
  if (s.params['handleErrors'] === undefined && s.params['stopOnHttpError'] === undefined)
    return null;
  return {
    rule: 'error-in-success',
    step: s.id,
    title: 'Refused calls count as success',
    what: 'The setting that turns error answers into errors is off. A 404 or 500 passes as if it had worked.',
    fix: 'Turn on “Evaluate all states as errors”.',
    likelihood: 'likely',
    evidence: 'Evaluate all states as errors: no',
  };
};

const makeLimit: RuleFn = (s, g) => {
  if (s.kind !== 'read' || !hasEffectAfter(g, s.id)) return null;
  const raw = s.params['limit'] ?? s.params['maxResults'];
  const limit = Number(raw);
  if (raw === undefined || raw === '' || !(limit > 1)) return null;
  return {
    rule: 'first-page-only',
    step: s.id,
    title: `It reads ${limit} records and stops`,
    what: `If there are more than ${limit}, the rest are not read in this run.`,
    fix: 'Raise the limit above anything one run can have, or sort so that the oldest come first.',
    likelihood: 'possible',
    evidence: `limit: ${limit}`,
  };
};

const makeEmpty: RuleFn = (s, g) => {
  if (s.kind !== 'read' || !g.before.has(s.id) || !hasEffectAfter(g, s.id)) return null;
  if (s.params['continueWhenNoRes'] === true) return null;
  return {
    rule: 'empty-ends-flow',
    step: s.id,
    title: 'If it finds nothing, the record stops here',
    what: 'A search with no result passes nothing on. The modules after it never run, and the scenario is green.',
    fix: 'Turn on “Continue the execution of the route even if the module returns no results”.',
    likelihood: 'likely',
    evidence: 'continue without results: no',
  };
};

const MAKE_RULES: readonly RuleFn[] = [
  makeGate,
  makeRouter,
  makeHandler,
  makeHttp,
  makeLimit,
  makeEmpty,
  openErrorPath,
  accepted,
];

/** When a person or a service waits for the answer, they see that it failed. */
const somebodyWaits = (g: Graph): boolean =>
  g.starts.length > 0 &&
  g.starts.every(
    (s) =>
      /formTrigger/i.test(s.type) ||
      (/\.webhook$/.test(s.type) &&
        /responseNode|lastNode/.test(String(s.params['responseMode'] ?? ''))),
  );

function wholeFlow(g: Graph): Finding[] {
  const { map } = g;
  const out: Finding[] = [];
  const first = g.starts[0] ?? map.steps[0];
  if (!first || !map.steps.some(isEffect)) return out;
  if (map.platform === 'n8n') {
    if (
      !map.settings.errorFlow &&
      !map.steps.some((s) => s.onError === 'branch' && g.next.has(s.id)) &&
      !somebodyWaits(g)
    ) {
      out.push({
        rule: 'no-error-path',
        step: first.id,
        title: 'Nobody is told when this flow fails',
        what: 'There is no error workflow and no error path. A failed run waits in the list until someone looks.',
        fix: 'Choose an error workflow in the settings. It still won’t see silent losses, only crashes.',
        likelihood: 'possible',
        evidence: 'Error Workflow: not set',
      });
    }
    if (!map.settings.savesSuccess) {
      out.push({
        rule: 'no-record-kept',
        step: first.id,
        title: 'Successful runs are not kept',
        what: 'When a record turns out to be missing, there is nothing to look back at.',
        fix: 'Set “Save successful production executions” to Save.',
        likelihood: 'possible',
        evidence: 'saveDataSuccessExecution: none',
      });
    }
    const byClock = map.steps.find((s) => s.app === 'Schedule' && !s.disabled);
    if (
      byClock &&
      !map.settings.timeZone &&
      /triggerAtHour|cronExpression/.test(JSON.stringify(byClock.params))
    ) {
      out.push({
        rule: 'no-time-zone',
        step: byClock.id,
        title: 'The hour depends on the server',
        what: 'No time zone is set, so “9:00” means nine o’clock wherever n8n happens to run.',
        fix: 'Set the time zone in the workflow settings.',
        likelihood: 'worth-knowing',
        evidence: 'Timezone: default',
      });
    }
  } else {
    if (map.settings.mayLoseData) {
      out.push({
        rule: 'may-lose-data',
        step: first.id,
        title: 'The scenario is allowed to lose data',
        what: 'When storage for incomplete runs is full, new ones are thrown away.',
        fix: 'Turn off “Enable data loss” in the scenario settings.',
        likelihood: 'likely',
        evidence: 'dataloss: true',
      });
    }
    if (!map.settings.keepsFailed) {
      out.push({
        rule: 'failed-not-kept',
        step: first.id,
        title: 'Failed runs are not kept',
        what: 'When a module fails, the record it was working on is gone. There is nothing to try again with.',
        fix: 'Turn on “Allow storing of incomplete executions” in the scenario settings.',
        likelihood: 'possible',
        evidence: 'dlq: false',
      });
    }
  }
  return out;
}
