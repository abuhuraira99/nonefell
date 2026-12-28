import { describe, expect, it } from 'vitest';
import {
  diff,
  evaluate,
  fieldsUsed,
  fill,
  handover,
  handoverMarkdown,
  parse,
  readFlow,
  Unreadable,
  xray,
} from '../src/index.ts';
import { CASES } from '../../../lab/cases.ts';

type Json = Record<string, unknown>;
const run = (text: string, json: unknown, step?: (n: string) => unknown): unknown =>
  evaluate(parse(text), { json, ...(step ? { step } : {}) });

describe('expressions', () => {
  const json = {
    total: 12.5,
    name: ' Ana ',
    tags: ['a', 'b'],
    address: { zip: 'E1' },
    'odd name': 3,
    empty: '',
  };
  it('reads what people write', () => {
    expect(run('$json.total * 2 + 1', json)).toBe(26);
    expect(run("$json.name.trim().toLowerCase() + '!'", json)).toBe('ana!');
    expect(run("$json['odd name'] >= 3 ? $json.tags[1] : 'x'", json)).toBe('b');
    expect(run("$json.empty || $json.missing?.deep ?? 'none'", json)).toBe('none');
    expect(
      run("$('New order').item.json.body.id", {}, (n) =>
        n === 'New order' ? { body: { id: 7 } } : null,
      ),
    ).toBe(7);
    expect(run('`${$json.address.zip}-${$json.total}`', json)).toBe('E1-12.5');
    expect(fill('=Hi {{ $json.name.trim() }}, {{ $json.total }}', { json })).toBe('Hi Ana, 12.5');
    expect(fill('{{ $json.total }}', { json })).toBe('{{ $json.total }}');
  });
  it('refuses instead of guessing or running anything', () => {
    for (const bad of [
      'process.exit()',
      '$json.constructor',
      "$json['__proto__']",
      'new Date()',
      '$now.toISO()',
      '$json.name.anchor("x")',
      '(() => 1)()',
      '$json.a.b.c.toFixed(2)',
      '1 +',
      '"open',
    ]) {
      expect(() => run(bad, { a: 1, name: 'x' }), bad).toThrow(Unreadable);
    }
  });
  it('lists the fields an expression reads', () => {
    expect(
      fieldsUsed(
        "={{ $json.body.email.toLowerCase() }} {{ $('Get user').first().json.user.id }} {{ $node[\"Set\"].json['full name'] }}",
      ),
    ).toEqual(
      expect.arrayContaining([
        { step: null, field: 'body.email' },
        { step: 'Get user', field: 'user.id' },
        { step: 'Set', field: 'full name' },
      ]),
    );
  });
});

const rulesFor = (file: Json): string[] => xray(readFlow(file)).map((f) => f.rule);
const broken = (id: string): Json => {
  const c = CASES.find((x) => x.id === id)!;
  return c.edited ?? c.workflow;
};

describe('weak spots', () => {
  it.each([
    ['filter-spelling', 'filter-without-else'],
    ['error-in-200', 'error-in-success'],
    ['lookup-empty', 'empty-ends-flow'],
    ['loop-stops', 'error-path-open'],
    ['typed-expression', 'typed-expression'],
    ['fields-wiped', 'wiped-fields'],
    ['hidden-error', 'hidden-error'],
    ['not-delivered', 'answers-first'],
    ['sent-twice', 'repeat-doubles'],
    ['retry-doubles', 'retry-doubles'],
    ['first-page', 'first-page-only'],
    ['limit-left-in', 'cut-off'],
    ['switch-no-rest', 'switch-without-rest'],
    ['merge-drops', 'merge-drops'],
    ['code-returns-nothing', 'code-swallows'],
  ])('sees the trouble of %s in the file alone', (id, rule) => {
    expect(rulesFor(broken(id))).toContain(rule);
  });

  it('is content with a careful flow', () => {
    const ok = {
      nodes: [
        {
          name: 'New order',
          type: 'n8n-nodes-base.webhook',
          parameters: { responseMode: 'lastNode' },
        },
        { name: 'Once', type: 'n8n-nodes-base.removeDuplicates', parameters: {} },
        {
          name: 'Has email',
          type: 'n8n-nodes-base.if',
          parameters: {
            conditions: {
              conditions: [
                { leftValue: '={{ $json.body.email }}', operator: { operation: 'exists' } },
              ],
            },
          },
        },
        {
          name: 'Invoice',
          type: 'n8n-nodes-base.httpRequest',
          onError: 'continueErrorOutput',
          parameters: { method: 'POST', url: 'https://a.example/invoices' },
        },
        {
          name: 'Made?',
          type: 'n8n-nodes-base.if',
          parameters: {
            conditions: {
              conditions: [
                { leftValue: '={{ $json.error }}', operator: { operation: 'notExists' } },
              ],
            },
          },
        },
        { name: 'Aside', type: 'n8n-nodes-base.googleSheets', parameters: { operation: 'append' } },
      ],
      connections: {
        'New order': { main: [[{ node: 'Once', index: 0 }]] },
        Once: { main: [[{ node: 'Has email', index: 0 }]] },
        'Has email': { main: [[{ node: 'Invoice', index: 0 }], [{ node: 'Aside', index: 0 }]] },
        Invoice: { main: [[{ node: 'Made?', index: 0 }], [{ node: 'Aside', index: 0 }]] },
        'Made?': { main: [[], [{ node: 'Aside', index: 0 }]] },
      },
      settings: { errorWorkflow: 'x' },
    };
    expect(rulesFor(ok)).toEqual([]);
  });

  it('reads a Make blueprint', () => {
    const blueprint = {
      name: 'Orders',
      flow: [
        { id: 1, module: 'gateway:CustomWebHook', parameters: { hook: 1 }, mapper: {} },
        {
          id: 2,
          module: 'google-sheets:filterRows',
          mapper: { limit: '10' },
          filter: {
            name: 'Paid only',
            conditions: [[{ a: '{{1.status}}', o: 'text:equal', b: 'paid' }]],
          },
        },
        {
          id: 3,
          module: 'builtin:BasicRouter',
          routes: [
            {
              flow: [
                {
                  id: 4,
                  module: 'http:ActionSendData',
                  parameters: { handleErrors: false },
                  mapper: { url: 'https://a.example' },
                  filter: {
                    name: 'web',
                    conditions: [[{ a: '{{1.c}}', o: 'text:equal', b: 'web' }]],
                  },
                  onerror: [{ id: 6, module: 'builtin:Ignore' }],
                },
              ],
            },
            {
              flow: [
                {
                  id: 5,
                  module: 'google-email:ActionSendEmail',
                  mapper: { to: '{{1.email}}' },
                  filter: {
                    name: 'app',
                    conditions: [[{ a: '{{1.c}}', o: 'text:equal', b: 'app' }]],
                  },
                },
              ],
            },
          ],
        },
      ],
      metadata: { scenario: { dlq: false, dataloss: true } },
    };
    const map = readFlow(blueprint);
    expect(map.platform).toBe('make');
    expect(map.steps.map((s) => s.kind)).toEqual(['trigger', 'read', 'switch', 'call', 'send']);
    const found = xray(map).map((f) => f.rule);
    for (const rule of [
      'filter-without-else',
      'switch-without-rest',
      'hidden-error',
      'error-in-success',
      'may-lose-data',
      'failed-not-kept',
      'empty-ends-flow',
      'first-page-only',
    ])
      expect(found, rule).toContain(rule);
  });

  it('says what it is not', () => {
    for (const bad of [null, [], {}, { hello: 1 }, 'text', { nodes: 'x' }])
      expect(() => readFlow(bad)).toThrow(/isn’t an n8n workflow or a Make blueprint/);
  });
});

describe('comparing two versions', () => {
  it('says what changed in words, and ignores moved steps', () => {
    const c = CASES.find((x) => x.id === 'filter-edited')!;
    const [a, b] = [readFlow(c.workflow), readFlow(c.edited)];
    expect(diff(a, b)).toEqual([
      {
        step: 'Is paid',
        kind: 'changed',
        setting: expect.any(String) as string,
        words: 'In “Is paid”, the value the condition wants changed',
        before: 'paid',
        after: 'Paid',
      },
    ]);
    const moved = JSON.parse(JSON.stringify(c.workflow)) as { nodes: { position: number[] }[] };
    moved.nodes[1]!.position = [999, 1];
    expect(diff(a, readFlow(moved))).toEqual([]);
  });
});

describe('the handover page', () => {
  it('explains a flow to someone who has never seen it', () => {
    const map = readFlow({ name: 'Orders to invoices', ...broken('switch-no-rest') });
    const page = handover(map, xray(map));
    expect(page.summary).toMatch(
      /^When a call comes in, this flow sends data to 127\.0\.0\.1:5204\. It has 3 steps\.$/,
    );
    expect(page.steps[2]).toMatchObject({ name: 'Make invoice', branch: 'if “web”' });
    const text = handoverMarkdown(page);
    for (const part of [
      '# Orders to invoices',
      '## Step by step',
      '## What it touches',
      '## What it needs',
      '## When something is wrong',
      '127.0.0.1:5204',
    ])
      expect(text).toContain(part);
    expect(text).not.toMatch(/undefined|\[object/);
  });
});
