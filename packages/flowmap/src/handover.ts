import type { Finding, FlowMap, Step } from './types.ts';
import { after, graphOf, isEffect } from './graph.ts';
import { fieldsUsed, texts } from './expr.ts';
import { list, plural } from './names.ts';
import { rulesOf, rulesWords } from './n8n.ts';

export interface Handover {
  readonly title: string;
  readonly summary: string;
  readonly starts: string;
  readonly steps: readonly {
    readonly name: string;
    readonly words: string;
    readonly off: boolean;
    readonly branch?: string;
  }[];
  readonly touches: readonly {
    readonly app: string;
    readonly how: string;
    readonly steps: readonly string[];
  }[];
  readonly needs: readonly { readonly what: string; readonly why: string }[];
  readonly checks: readonly {
    readonly when: string;
    readonly look: string;
    readonly step: string;
  }[];
  readonly authorNotes: readonly string[];
}

const INNER = new Set([
  'filter',
  'switch',
  'merge',
  'loop',
  'split',
  'gather',
  'code',
  'shape',
  'pass',
  'wait',
  'stop',
  'dedupe',
  'limit',
  'handler',
]);

/** The page you leave behind when the flow becomes someone else’s job. */
export function handover(map: FlowMap, findings: readonly Finding[]): Handover {
  const g = graphOf(map);
  const ordered = [...map.steps].sort(
    (a, b) => (g.depth.get(a.id) ?? 0) - (g.depth.get(b.id) ?? 0) || a.at[1] - b.at[1],
  );
  const start = g.starts[0];
  const effects = ordered.filter(isEffect);
  return {
    title: map.name,
    summary: summary(start, effects, map),
    starts: start
      ? `${where(start)}: ${start.action}.`
      : 'The start of this flow could not be recognised.',
    steps: ordered.map((s) => {
      const link = g.before
        .get(s.id)
        ?.find(
          (l) =>
            l.gate !== undefined ||
            (g.step.get(l.from)!.outs.length > 1 && g.step.get(l.from)!.kind !== 'loop'),
        );
      const from = link ? g.step.get(link.from)! : undefined;
      const branch = link?.gate ?? (from ? branchWords(from, link!.out) : undefined);
      return { name: s.name, words: sentence(s), off: s.disabled, ...(branch ? { branch } : {}) };
    }),
    touches: touches(ordered.filter((s) => !s.disabled)),
    needs: needs(ordered, map),
    checks: checks(findings, map, g),
    authorNotes: map.notes,
  };
}

const where = (s: Step): string => (s.app === s.name ? s.app : `${s.app} (“${s.name}”)`);

function summary(start: Step | undefined, effects: readonly Step[], map: FlowMap): string {
  const begin = !start
    ? 'When this flow runs'
    : start.app === 'Schedule'
      ? start.action.replace(/^starts /, '').replace(/^./, (c) => c.toUpperCase())
      : start.app === 'By hand'
        ? 'When someone presses the button'
        : /webhook|gateway/i.test(start.type)
          ? 'When a call comes in'
          : `When something new arrives in ${start.app}`;
  if (effects.length === 0)
    return `${begin}, this flow reads and prepares data. It doesn’t write or send anything.`;
  const does = [
    ...new Set(effects.map((s) => (s.kind === 'call' ? s.action : `${s.action} in ${s.app}`))),
  ].map((t) => t.replace(/sends an? (email|message) in (?:Email|Gmail)/, 'sends an $1'));
  const more = does.length > 4 ? ` and ${does.length - 4} more things` : '';
  return `${begin}, this flow ${more ? `${does.slice(0, 4).join(', ')}${more}` : list(does)}. It has ${plural(map.steps.length, 'step')}.`;
}

function branchWords(from: Step, out: number): string | undefined {
  const name = from.outs[out] ?? `path ${out + 1}`;
  if (name === 'error') return `if “${from.name}” fails`;
  if (name === 'main' || name === 'kept') return undefined;
  if (from.outs[0] === 'true') {
    const words = rulesWords(rulesOf(from.params));
    return out === 0 ? `if ${words || 'yes'}` : `if not: ${words || 'no'}`;
  }
  return `if “${name}”`;
}

function sentence(s: Step): string {
  const text =
    INNER.has(s.kind) || s.kind === 'trigger' || s.kind === 'call'
      ? s.action
      : `${s.app}: ${s.action}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function touches(steps: readonly Step[]): Handover['touches'] {
  const apps = new Map<string, { how: Set<string>; steps: string[] }>();
  for (const s of steps) {
    if (
      INNER.has(s.kind) ||
      ['By hand', 'Schedule', 'Error alarm', 'Webhook reply'].includes(s.app)
    )
      continue;
    const host = s.app === 'HTTP' || s.app === 'GraphQL' ? hostOf(s) : undefined;
    const key = host ?? s.app;
    const entry = apps.get(key) ?? { how: new Set<string>(), steps: [] };
    entry.how.add(
      s.kind === 'trigger'
        ? 'listens'
        : s.kind === 'send'
          ? 'sends'
          : isEffect(s)
            ? 'writes'
            : 'reads',
    );
    entry.steps.push(s.name);
    apps.set(key, entry);
  }
  return [...apps].map(([app, e]) => ({ app, how: list([...e.how]), steps: e.steps }));
}

function hostOf(s: Step): string | undefined {
  const m = /https?:\/\/([^/{}$?\s'"]+)/.exec(
    String(s.params['url'] ?? s.params['endpoint'] ?? ''),
  );
  return m?.[1];
}

function needs(steps: readonly Step[], map: FlowMap): Handover['needs'] {
  const out: { what: string; why: string }[] = [];
  const logins = new Map<string, string[]>();
  for (const s of steps) if (s.login) logins.set(s.login, [...(logins.get(s.login) ?? []), s.name]);
  for (const [login, used] of logins)
    out.push({ what: `The login “${login}”`, why: `used by ${list(used.map((u) => `“${u}”`))}` });
  const fields = new Map<string, string>();
  for (const s of steps) {
    for (const { text } of texts(s.params)) {
      if (!text.startsWith('=') && s.kind !== 'code' && map.platform === 'n8n') continue;
      for (const u of fieldsUsed(text))
        if (u.step !== null && steps.find((x) => x.name === u.step)?.kind === 'trigger')
          fields.set(u.field.replace(/^body\./, ''), s.name);
    }
  }
  const names = [...fields.keys()];
  if (names.length > 0) {
    out.push({
      what: `These fields in every record: ${list(names.slice(0, 8))}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`,
      why: 'later steps read them from the start of the flow',
    });
  }
  const env = new Set(
    steps
      .flatMap((s) => texts(s.params))
      .flatMap(({ text }) => [...text.matchAll(/\$(?:env|vars)\.(\w+)/g)].map((m) => m[1]!)),
  );
  if (env.size > 0)
    out.push({
      what: `The settings ${list([...env])}`,
      why: 'read from the n8n server or its variables',
    });
  const others = steps.filter((s) => s.kind === 'subflow');
  if (others.length > 0)
    out.push({
      what: 'Another workflow',
      why: `called by ${list(others.map((o) => `“${o.name}”`))}`,
    });
  return out;
}

function checks(
  findings: readonly Finding[],
  map: FlowMap,
  g: ReturnType<typeof graphOf>,
): Handover['checks'] {
  const name = new Map(map.steps.map((s) => [s.id, s.name]));
  const out = findings
    .filter((f) => f.likelihood !== 'worth-knowing' && f.rule !== 'no-error-path')
    .slice(0, 8)
    .map((f) => {
      const later = after(g, f.step).find(isEffect);
      return {
        when: /double/.test(f.rule)
          ? `${later ? `“${later.name}”` : 'Something'} happened twice for some records`
          : later
            ? `“${later.name}” didn’t happen for some records`
            : 'Some records are missing',
        look: `${f.title}. ${f.fix}`,
        step: name.get(f.step)!,
      };
    });
  const start = g.starts[0];
  if (start && start.app !== 'By hand') {
    out.unshift({
      when: 'Nothing happens at all',
      look:
        start.app === 'Schedule'
          ? 'Is the flow active, and was the computer or server awake at that time?'
          : 'Is the flow active, and does the sender still use the right address? A test address stops working when the editor is closed.',
      step: start.name,
    });
  }
  return out;
}

export function handoverMarkdown(h: Handover): string {
  const lines = [
    `# ${h.title}`,
    '',
    h.summary,
    '',
    '## How it starts',
    '',
    h.starts,
    '',
    '## Step by step',
    '',
  ];
  h.steps.forEach((s, i) =>
    lines.push(
      `${i + 1}. **${s.name}**${s.branch ? ` (${s.branch})` : ''}: ${s.words}.${s.off ? ' *Switched off.*' : ''}`,
    ),
  );
  if (h.touches.length > 0) {
    lines.push('', '## What it touches', '');
    for (const t of h.touches)
      lines.push(`- **${t.app}**: ${t.how} (${list(t.steps.map((s) => `“${s}”`))})`);
  }
  if (h.needs.length > 0) {
    lines.push('', '## What it needs', '');
    for (const n of h.needs) lines.push(`- ${n.what}: ${n.why}`);
  }
  if (h.checks.length > 0) {
    lines.push('', '## When something is wrong', '');
    for (const c of h.checks) lines.push(`- **${c.when}.** Look at “${c.step}”. ${c.look}`);
  }
  if (h.authorNotes.length > 0) {
    lines.push('', '## Notes left by the author', '');
    for (const n of h.authorNotes) lines.push(`> ${n.replace(/\n+/g, '\n> ')}`, '');
  }
  return `${lines.join('\n')}\n`;
}
