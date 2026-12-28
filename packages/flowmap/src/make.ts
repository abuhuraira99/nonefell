import type { FlowMap, Link, OnError, Rule, Step, StepKind } from './types.ts';
import { appName, spaced } from './names.ts';

type Json = Record<string, unknown>;

interface MakeModule {
  id: number;
  module: string;
  parameters?: Json;
  mapper?: Json | null;
  filter?: { name?: string; conditions?: { a?: unknown; b?: unknown; o?: string }[][] } | null;
  routes?: { flow?: MakeModule[]; disabled?: boolean }[];
  onerror?: MakeModule[];
  metadata?: { designer?: { x?: number; y?: number; name?: string }; [k: string]: unknown };
}

const HANDLERS: Record<string, OnError> = {
  'builtin:Ignore': 'hide',
  'builtin:Resume': 'hide',
  'builtin:Commit': 'hide',
  'builtin:Rollback': 'stop',
  'builtin:Break': 'retry-later',
};

export function looksLikeMake(value: unknown): boolean {
  return find(value) !== null;
}

function find(value: unknown): Json | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as Json;
  if (
    Array.isArray(v['flow']) &&
    (v['flow'] as Json[]).every((m) => typeof m?.['module'] === 'string')
  )
    return v;
  for (const key of ['blueprint', 'response', 'subflows']) {
    const inner = Array.isArray(v[key]) ? (v[key] as unknown[])[0] : v[key];
    const found = find(inner);
    if (found) return found;
  }
  return null;
}

export function readMake(value: unknown): FlowMap {
  const b = find(value);
  if (!b)
    throw new Error('This file has no modules in it. Use "Export blueprint" in the scenario menu.');
  const steps: Step[] = [];
  const links: Link[] = [];
  const walk = (flow: readonly MakeModule[], from: { id: string; out: number } | null): void => {
    let previous = from;
    flow.forEach((m, index) => {
      const step = toStep(m, previous === null && index === 0);
      steps.push(step);
      if (previous) {
        const gate = m.filter?.conditions?.length
          ? m.filter.name?.trim() || 'unnamed filter'
          : undefined;
        links.push({
          from: previous.id,
          out: previous.out,
          to: step.id,
          into: 0,
          ...(gate ? { gate, gateRules: rules(m.filter?.conditions) } : {}),
        });
      }
      m.routes?.forEach((route, out) => {
        if (route.flow?.length && !route.disabled) walk(route.flow, { id: step.id, out });
      });
      if (m.onerror?.length) {
        const out = step.outs.length - 1;
        if (step.onError === 'branch') walk(m.onerror, { id: step.id, out });
      }
      previous = m.routes ? null : { id: step.id, out: 0 };
    });
  };
  walk(b['flow'] as MakeModule[], null);
  const scenario = ((b['metadata'] as Json | undefined)?.['scenario'] ?? {}) as Json;
  return {
    platform: 'make',
    name: String(b['name'] ?? 'Untitled scenario'),
    steps,
    links,
    settings: {
      errorFlow: false,
      savesSuccess: scenario['confidential'] !== true,
      keepsFailed: scenario['dlq'] === true,
      inOrder: scenario['sequential'] === true,
      mayLoseData: scenario['dataloss'] === true,
    },
    notes: [],
  };
}

function rules(groups: { a?: unknown; b?: unknown; o?: string }[][] | undefined): Rule[] {
  return (groups ?? []).flat().map((r) => ({
    left: String(r.a ?? ''),
    op: (r.o ?? 'exist').split(':').pop()!,
    right: String(r.b ?? ''),
  }));
}

function toStep(m: MakeModule, first: boolean): Step {
  const [app = '', action = ''] = m.module.split(':');
  const kind = kindOf(app, action, first, m);
  const handler = m.onerror?.find((h) => HANDLERS[h.module]);
  const onError: OnError = !m.onerror?.length
    ? 'stop'
    : handler && m.onerror.length === 1
      ? HANDLERS[handler.module]!
      : 'branch';
  const outs = m.routes
    ? m.routes.map((r, i) => r.flow?.[0]?.filter?.name || `route ${i + 1}`)
    : ['main'];
  if (onError === 'branch') outs.push('error');
  const at = m.metadata?.designer;
  const login = m.parameters?.['__IMTCONN__'] ?? m.parameters?.['__IMTHOOK__'];
  return {
    id: String(m.id),
    name: at?.name?.trim() || `${appName(app)}, ${spaced(action)}`,
    type: m.module,
    kind,
    app: kind === 'switch' ? 'Router' : appName(app),
    action: words(app, action, kind),
    params: { ...(m.parameters ?? {}), ...(m.mapper ?? {}) },
    disabled: false,
    onError,
    retries: onError === 'retry-later',
    keepsGoingWhenEmpty: false,
    onlyFirst: false,
    ...(login !== undefined ? { login: `connection ${String(login)}` } : {}),
    ...(handler ? { notes: `error handler: ${handler.module.split(':')[1]}` } : {}),
    at: [at?.x ?? 0, at?.y ?? 0],
    outs,
  };
}

function kindOf(app: string, action: string, first: boolean, m: MakeModule): StepKind {
  const plain = action.replace(/^Action/, '');
  const a = action.toLowerCase();
  if (m.routes || a === 'basicrouter') return 'switch';
  if (app === 'gateway' && a.includes('respond')) return 'respond';
  if (first)
    return /^(?:watch|custom|trigger|new)/i.test(action) ||
      app === 'gateway' ||
      /trigger/i.test(action)
      ? 'trigger'
      : READ.test(action)
        ? 'read'
        : 'trigger';
  if (app === 'builtin')
    return a.includes('feeder') ? 'split' : a.includes('aggregator') ? 'gather' : 'handler';
  if (app === 'util')
    return a.includes('aggregator') ? 'gather' : a === 'functionsleep' ? 'wait' : 'shape';
  if (app === 'http') return 'call';
  if (app === 'json') return 'shape';
  if (/^(?:send|create(?:a)?message)/i.test(plain) || app === 'email') return 'send';
  if (READ.test(plain)) return 'read';
  return 'write';
}

const READ = /^(?:search|list|get|find|retrieve|filterrows|watch|select|download|read)/i;

function words(app: string, action: string, kind: StepKind): string {
  if (kind === 'switch') return 'sends each record down one or more routes';
  if (kind === 'split') return 'turns a list into separate records';
  if (kind === 'gather') return 'combines several records into one';
  if (kind === 'trigger' && app === 'gateway') return 'waits for a call';
  if (kind === 'handler') return `handles an error: ${spaced(action)}`;
  return spaced(action.replace(/^Action/, '')) || 'does its own thing';
}
