import type { FlowMap, Link, OnError, Rule, Step, StepKind } from './types.ts';
import { appName, article, spaced } from './names.ts';

type Json = Record<string, unknown>;

interface N8nNode {
  id?: string;
  name: string;
  type: string;
  typeVersion?: number;
  position?: [number, number];
  parameters?: Json;
  disabled?: boolean;
  onError?: string;
  continueOnFail?: boolean;
  alwaysOutputData?: boolean;
  retryOnFail?: boolean;
  executeOnce?: boolean;
  notes?: string;
  credentials?: Record<string, { name?: string } | string>;
}

const KINDS: Record<string, StepKind> = {
  webhook: 'trigger',
  if: 'filter',
  filter: 'filter',
  switch: 'switch',
  merge: 'merge',
  splitinbatches: 'loop',
  splitout: 'split',
  itemlists: 'gather',
  aggregate: 'gather',
  summarize: 'gather',
  code: 'code',
  function: 'code',
  functionitem: 'code',
  set: 'shape',
  renamekeys: 'shape',
  datetime: 'shape',
  html: 'shape',
  markdown: 'shape',
  xml: 'shape',
  crypto: 'shape',
  sort: 'pass',
  noop: 'pass',
  wait: 'wait',
  respondtowebhook: 'respond',
  stopanderror: 'stop',
  executeworkflow: 'subflow',
  removeduplicates: 'dedupe',
  limit: 'limit',
  comparedatasets: 'merge',
  httprequest: 'call',
  graphql: 'call',
};

const SENDS =
  /^(?:emailSend|gmail|slack|telegram|whatsApp|twilio|discord|microsoftTeams|microsoftOutlook|sendGrid|sendInBlue|mailgun|mailjet|awsSes|mattermost|pushover|messageBird|vonage|postmark|matrix|line|gotify)$/i;
const READS =
  /^(?:get|getAll|getMany|read|search|list|lookup|select|find|query|download|count|getRows|exists|info)/i;
const WRITES =
  /^(?:create|append|update|upsert|insert|add|delete|remove|upload|appendOrUpdate|copy|move|write|clear|set|post|execute)/i;

const DEFAULT_OPERATION: Record<string, [string, string]> = {
  googlesheets: ['sheet', 'read'],
  postgres: ['table', 'insert'],
  mysql: ['table', 'insert'],
  hubspot: ['contact', 'upsert'],
  shopify: ['order', 'create'],
  airtable: ['record', 'get'],
  slack: ['message', 'post'],
  gmail: ['message', 'send'],
  telegram: ['message', 'sendMessage'],
  emailsend: ['email', 'send'],
};

/** Accepts one exported workflow, an API answer, or a list with one in it. */
export function looksLikeN8n(value: unknown): boolean {
  const w = unwrap(value);
  return w !== null && Array.isArray(w['nodes']) && typeof w['connections'] === 'object';
}

function unwrap(value: unknown): Json | null {
  if (Array.isArray(value)) return unwrap(value[0]);
  if (value === null || typeof value !== 'object') return null;
  const v = value as Json;
  if (Array.isArray(v['nodes'])) return v;
  for (const key of ['workflow', 'data', 'workflowData']) {
    const inner = v[key];
    if (inner !== null && typeof inner === 'object') {
      const found = unwrap(inner);
      if (found) return found;
    }
  }
  return null;
}

export function readN8n(value: unknown): FlowMap {
  const w = unwrap(value);
  if (!w)
    throw new Error(
      'This file has no steps in it. Export the workflow again from n8n with Download.',
    );
  const nodes = (w['nodes'] as N8nNode[]).filter(
    (n) => n && typeof n.type === 'string' && typeof n.name === 'string',
  );
  const settings = (w['settings'] ?? {}) as Json;
  const notes = nodes
    .filter((n) => shortType(n.type) === 'stickyNote')
    .map((n) => String(n.parameters?.['content'] ?? ''));
  const real = nodes.filter((n) => shortType(n.type) !== 'stickyNote');
  const connections = (w['connections'] ?? {}) as Record<string, Record<string, unknown>>;
  // A step fed only through ai_* links is part of the model step it serves, not of the path.
  const helpers = new Set<string>();
  const links: Link[] = [];
  const names = new Set(real.map((n) => n.name));
  for (const [from, kinds] of Object.entries(connections)) {
    if (!names.has(from) || kinds === null || typeof kinds !== 'object') continue;
    for (const [kind, outputs] of Object.entries(kinds)) {
      if (!Array.isArray(outputs)) continue;
      if (kind !== 'main') {
        helpers.add(from);
        continue;
      }
      outputs.forEach((targets, out) => {
        for (const t of (Array.isArray(targets) ? targets : []) as {
          node: string;
          index?: number;
        }[]) {
          if (t && names.has(t.node)) links.push({ from, out, to: t.node, into: t.index ?? 0 });
        }
      });
    }
  }
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  const steps = real.filter((n) => !helpers.has(n.name) || linked.has(n.name)).map(toStep);
  return {
    platform: 'n8n',
    ...(w['id'] ? { id: String(w['id']) } : {}),
    ...(w['versionId'] ? { version: String(w['versionId']) } : {}),
    name: String(w['name'] ?? 'Untitled workflow'),
    ...(typeof w['active'] === 'boolean' ? { active: w['active'] } : {}),
    steps,
    links,
    settings: {
      errorFlow:
        Boolean(settings['errorWorkflow']) || steps.some((s) => s.type.endsWith('.errorTrigger')),
      savesSuccess: settings['saveDataSuccessExecution'] !== 'none',
      ...(settings['timezone'] && settings['timezone'] !== 'DEFAULT'
        ? { timeZone: String(settings['timezone']) }
        : {}),
      ...(Number(settings['executionTimeout']) > 0
        ? { timeoutS: Number(settings['executionTimeout']) }
        : {}),
    },
    notes: notes.map((n) => n.trim()).filter(Boolean),
  };
}

const shortType = (type: string): string => type.split('.').pop() ?? type;

function toStep(n: N8nNode): Step {
  const short = shortType(n.type);
  const params = n.parameters ?? {};
  const [resource, operation] = operationOf(short, params);
  const kind = kindOf(n.type, short, params, operation);
  const onError = errorMode(n);
  const login = Object.entries(n.credentials ?? {})
    .map(([type, c]) => (typeof c === 'string' ? c : (c?.name ?? type)))
    .join(', ');
  return {
    id: n.name,
    name: n.name,
    type: n.type,
    kind,
    app: appOf(short, kind),
    action: describe(short, kind, resource, operation, params),
    params,
    disabled: n.disabled === true,
    onError,
    retries: n.retryOnFail === true,
    keepsGoingWhenEmpty: n.alwaysOutputData === true,
    onlyFirst: n.executeOnce === true,
    ...(n.notes ? { notes: n.notes } : {}),
    ...(login ? { login } : {}),
    at: n.position ?? [0, 0],
    outs: outputs(short, params, onError),
  };
}

function errorMode(n: N8nNode): OnError {
  if (n.onError === 'continueErrorOutput') return 'branch';
  if (n.onError === 'continueRegularOutput' || n.continueOnFail === true) return 'hide';
  return 'stop';
}

function kindOf(type: string, short: string, params: Json, operation: string): StepKind {
  const key = short.toLowerCase();
  if (/langchain/i.test(type) && !/trigger/i.test(short)) return 'model';
  if (
    /trigger$/i.test(short) ||
    key === 'cron' ||
    key === 'interval' ||
    key === 'start' ||
    key === 'emailreadimap'
  )
    return 'trigger';
  if (key === 'itemlists') {
    const op = String(params['operation'] ?? 'splitOutItems');
    return op === 'limit'
      ? 'limit'
      : op.startsWith('split')
        ? 'split'
        : op === 'removeDuplicates'
          ? 'dedupe'
          : 'gather';
  }
  if (KINDS[key]) return KINDS[key];
  if (SENDS.test(short) && !READS.test(operation)) return 'send';
  if (/^delete|^remove/i.test(operation)) return 'write';
  if (READS.test(operation)) return 'read';
  if (operation === 'executeQuery') {
    return /^\s*=?\s*(?:select|with)\b/i.test(String(params['query'] ?? '')) ? 'read' : 'write';
  }
  if (WRITES.test(operation)) return 'write';
  return operation ? 'write' : 'pass';
}

function operationOf(short: string, params: Json): [string, string] {
  const [resource, operation] = DEFAULT_OPERATION[short.toLowerCase()] ?? ['', ''];
  return [String(params['resource'] ?? resource), String(params['operation'] ?? operation)];
}

function appOf(short: string, kind: StepKind): string {
  const own: Partial<Record<StepKind, string>> = {
    filter: 'Condition',
    switch: 'Switch',
    loop: 'Loop',
    merge: 'Merge',
    code: 'Code',
    shape: 'Fields',
    wait: 'Wait',
    split: 'Split',
    gather: 'Combine',
    dedupe: 'Remove repeats',
    limit: 'Limit',
    stop: 'Stop',
    subflow: 'Another workflow',
    respond: 'Webhook reply',
  };
  if (/^(?:schedule|cron|interval)/i.test(short)) return 'Schedule';
  if (/^manual|^start$/i.test(short)) return 'By hand';
  if (/^error/i.test(short)) return 'Error alarm';
  if (/^executeWorkflowTrigger/i.test(short)) return 'Another workflow';
  return own[kind] ?? appName(short);
}

function describe(
  short: string,
  kind: StepKind,
  resource: string,
  operation: string,
  p: Json,
): string {
  const key = short.toLowerCase();
  if (key === 'webhook') return `waits for a ${String(p['httpMethod'] ?? 'GET')} call`;
  if (/^(?:schedule|cron|interval)/i.test(short)) return `starts ${scheduleWords(p)}`;
  if (/^manual/i.test(short)) return 'starts when someone presses the button';
  if (/^error/i.test(short)) return 'starts when another workflow fails';
  if (kind === 'trigger') return 'starts when something new arrives';
  if (kind === 'filter')
    return `continues only when ${rulesWords(rulesOf(p)) || 'a condition is met'}`;
  if (kind === 'switch') return 'sends each record down one of several paths';
  if (kind === 'call') {
    const reads = /^(?:GET|HEAD)$/i.test(String(p['method'] ?? p['requestMethod'] ?? 'GET'));
    const host = /https?:\/\/([^/{}$?\s'"]+)/.exec(String(p['url'] ?? p['endpoint'] ?? ''))?.[1];
    return `${reads ? 'asks' : 'sends data to'} ${host ?? 'another service'}`;
  }
  if (kind === 'loop')
    return `works through the records ${Number(p['batchSize'] ?? 1) > 1 ? `${p['batchSize']} at a time` : 'one by one'}`;
  if (kind === 'code') return 'runs a piece of code';
  if (kind === 'shape') return 'prepares the fields';
  if (kind === 'merge') return 'brings paths together';
  if (kind === 'split') return 'turns a list into separate records';
  if (kind === 'gather') return 'combines several records';
  if (kind === 'wait') return 'waits';
  if (kind === 'respond') return 'answers the caller';
  if (kind === 'stop') return 'stops with an error';
  if (kind === 'subflow') return 'runs another workflow';
  if (kind === 'dedupe') return 'drops records it has seen before';
  if (kind === 'limit') return `lets ${String(p['maxItems'] ?? 1)} through`;
  if (kind === 'model') return 'asks a language model';
  if (kind === 'pass' && !operation) return 'passes records on';
  const noun = spaced(resource || 'record')
    .replace(/^sheet$/, 'row')
    .replace(/^table$/, 'row');
  const verbs: Record<string, string> = {
    append: `adds ${article(noun)} ${noun}`,
    create: `creates ${article(noun)} ${noun}`,
    insert: `adds ${article(noun)} ${noun}`,
    add: `adds ${article(noun)} ${noun}`,
    update: `updates ${article(noun)} ${noun}`,
    upsert: `adds or updates ${article(noun)} ${noun}`,
    appendOrUpdate: `adds or updates ${article(noun)} ${noun}`,
    delete: `deletes ${article(noun)} ${noun}`,
    get: `looks up ${article(noun)} ${noun}`,
    getAll: `reads ${noun}s`,
    getMany: `reads ${noun}s`,
    search: `searches ${noun}s`,
    read: `reads ${noun}s`,
    send: `sends ${article(noun)} ${noun}`,
    post: `posts ${article(noun)} ${noun}`,
    sendMessage: 'sends a message',
    sendAndWait: 'sends a message and waits for the answer',
    executeQuery: kind === 'read' ? 'reads with its own query' : 'runs its own query',
  };
  return verbs[operation] ?? (operation ? `${spaced(operation)}, ${noun}` : 'does its own thing');
}

function scheduleWords(p: Json): string {
  const rule = p['rule'] as { interval?: Json[] } | undefined;
  const first = rule?.interval?.[0];
  if (!first) return 'on a schedule';
  const field = String(first['field'] ?? 'days');
  if (field === 'cronExpression') return `on the schedule ${String(first['expression'] ?? '')}`;
  const every = Number(first[`${field}Interval`] ?? 1);
  const unit = field.replace(/s$/, '');
  if (field === 'days' && every === 1)
    return `every day at ${String(first['triggerAtHour'] ?? 0)}:${String(first['triggerAtMinute'] ?? 0).padStart(2, '0')}`;
  return every === 1 ? `every ${unit}` : `every ${every} ${unit}s`;
}

function outputs(short: string, params: Json, onError: OnError): string[] {
  const key = short.toLowerCase();
  let outs = ['main'];
  if (key === 'if') outs = ['true', 'false'];
  if (key === 'filter') outs = ['kept'];
  if (key === 'splitinbatches') outs = ['done', 'loop'];
  if (key === 'comparedatasets') outs = ['only in A', 'same', 'different', 'only in B'];
  if (key === 'switch') {
    const rules = (params['rules'] ?? {}) as { values?: Json[]; rules?: Json[] };
    const values = rules.values ?? rules.rules ?? [];
    outs = values.map((v, i) =>
      String(v['outputKey'] || rulesWords(rulesOf(v)) || `path ${i + 1}`),
    );
    if (params['mode'] === 'expression')
      outs = Array.from(
        { length: Number(params['numberOutputs'] ?? 4) },
        (_, i) => `path ${i + 1}`,
      );
    const options = (params['options'] ?? {}) as Json;
    if (options['fallbackOutput'] === 'extra' || Number(params['fallbackOutput'] ?? -1) >= 0)
      outs.push('anything else');
    if (outs.length === 0) outs = ['path 1'];
  }
  if (onError === 'branch') outs.push('error');
  return outs;
}

/** Conditions from both generations of the IF, Filter and Switch steps. */
export function rulesOf(params: Json): Rule[] {
  const c = params['conditions'] as Json | undefined;
  if (!c) return [];
  if (Array.isArray(c['conditions'])) {
    return (c['conditions'] as Json[]).map((r) => {
      const op = (r['operator'] ?? {}) as Json;
      return {
        left: String(r['leftValue'] ?? ''),
        op: String(op['operation'] ?? 'equals'),
        right: String(r['rightValue'] ?? ''),
      };
    });
  }
  const out: Rule[] = [];
  for (const group of Object.values(c)) {
    if (!Array.isArray(group)) continue;
    for (const r of group as Json[]) {
      out.push({
        left: String(r['value1'] ?? ''),
        op: String(r['operation'] ?? 'equal'),
        right: String(r['value2'] ?? ''),
      });
    }
  }
  return out;
}

const OP_WORDS: Record<string, string> = {
  equals: 'is',
  equal: 'is',
  notEquals: 'is not',
  notEqual: 'is not',
  contains: 'contains',
  notContains: "doesn't contain",
  exists: 'is there',
  notExists: "isn't there",
  empty: 'is empty',
  isEmpty: 'is empty',
  notEmpty: 'is filled in',
  isNotEmpty: 'is filled in',
  gt: 'is more than',
  larger: 'is more than',
  lt: 'is less than',
  smaller: 'is less than',
  gte: 'is at least',
  lte: 'is at most',
  true: 'is true',
  false: 'is false',
  startsWith: 'starts with',
  endsWith: 'ends with',
  regex: 'matches a pattern',
  after: 'is after',
  before: 'is before',
};
const ONE_SIDED = new Set([
  'exists',
  'notExists',
  'empty',
  'isEmpty',
  'notEmpty',
  'isNotEmpty',
  'true',
  'false',
]);

export function rulesWords(rules: readonly Rule[], join = 'and'): string {
  return rules
    .map((r) => {
      const left = plainName(r.left);
      const op = OP_WORDS[r.op] ?? spaced(r.op);
      return ONE_SIDED.has(r.op)
        ? `${left} ${op}`
        : `${left} ${op} ${r.right === '' ? 'empty' : `“${plainName(r.right)}”`}`;
    })
    .join(` ${join} `);
}

export function plainName(expression: string): string {
  const body = expression.replace(/^=/, '').replace(/^\s*\{\{\s*|\s*\}\}\s*$/g, '');
  const m =
    /^(?:\$json|\$input\.item\.json|\$\([^)]*\)\.(?:item|first\(\))\.json|\$node\[[^\]]*\]\.json)((?:\??\.\w+|\[['"]?[^\]]+['"]?\])+)$/.exec(
      body,
    );
  return m
    ? m[1]!
        .replace(/\?/g, '')
        .replace(/\[['"]?([^\]'"]+)['"]?\]/g, '.$1')
        .replace(/^\./, '')
    : body.slice(0, 60);
}
