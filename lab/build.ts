import { BENCH, type Json } from './bench.ts';

/** Short ways to write n8n workflow files for the lab. */
export interface Node_ {
  readonly name: string;
  readonly type: string;
  readonly version: number;
  readonly params: Json;
  readonly more?: Json;
}

export const step = (
  name: string,
  type: string,
  version: number,
  params: Json,
  more?: Json,
): Node_ => ({ name, type: `n8n-nodes-base.${type}`, version, params, ...(more ? { more } : {}) });

export const webhook = (name = 'New order'): Node_ =>
  step(
    name,
    'webhook',
    2,
    { httpMethod: 'POST', path: 'PATH', options: {} },
    { webhookId: 'PATH' },
  );
export const everySeconds = (seconds: number, name = 'Every few seconds'): Node_ =>
  step(name, 'scheduleTrigger', 1.2, {
    rule: { interval: [{ field: 'seconds', secondsInterval: seconds }] },
  });

export const cond = (left: string, operation: string, right = '', type = 'string'): Json => ({
  conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
    combinator: 'and',
    conditions: [
      {
        id: 'c',
        leftValue: `={{ ${left} }}`,
        rightValue: right,
        operator: { type, operation, ...(right === '' ? { singleValue: true } : {}) },
      },
    ],
  },
  options: {},
});
export const when = (
  name: string,
  left: string,
  operation: string,
  right = '',
  type = 'string',
): Node_ => step(name, 'if', 2.2, cond(left, operation, right, type));

export const post = (
  name: string,
  place: string,
  fields: Record<string, string>,
  more?: Json,
  params: Json = {},
): Node_ =>
  step(
    name,
    'httpRequest',
    4.2,
    {
      method: 'POST',
      url: `${BENCH}/${place}`,
      sendBody: true,
      contentType: 'json',
      specifyBody: 'keypair',
      bodyParameters: {
        parameters: Object.entries(fields).map(([n, value]) => ({ name: n, value })),
      },
      options: {},
      ...params,
    },
    more,
  );
export const get = (name: string, path: string, more?: Json): Node_ =>
  step(
    name,
    'httpRequest',
    4.2,
    {
      method: 'GET',
      url: path.startsWith('=') ? `=${BENCH}/${path.slice(1)}` : `${BENCH}/${path}`,
      options: {},
    },
    more,
  );
export const code = (name: string, jsCode: string): Node_ => step(name, 'code', 2, { jsCode });
export const set = (name: string, fields: Record<string, string>, keepOthers = false): Node_ =>
  step(name, 'set', 3.4, {
    assignments: {
      assignments: Object.entries(fields).map(([n, value], i) => ({
        id: String(i),
        name: n,
        value,
        type: 'string',
      })),
    },
    includeOtherFields: keepOthers,
    options: {},
  });

/** "A>B" links output 0. "A:1>B" links output 1. "A>B:1" goes into input 1. */
export function flow(nodes: readonly Node_[], links: readonly string[], settings: Json = {}): Json {
  const connections: Record<string, { main: { node: string; type: 'main'; index: number }[][] }> =
    {};
  for (const l of links) {
    const [left, right] = l.split('>') as [string, string];
    const [from, out = '0'] = left.split(':') as [string, string?];
    const [to, into = '0'] = right.split(':') as [string, string?];
    const main = (connections[from] ??= { main: [] }).main;
    while (main.length <= Number(out)) main.push([]);
    main[Number(out)]!.push({ node: to, type: 'main', index: Number(into) });
  }
  return {
    nodes: nodes.map((n, i) => ({
      id: `n${i}`,
      name: n.name,
      type: n.type,
      typeVersion: n.version,
      position: [i * 220, 300],
      parameters: n.params,
      ...n.more,
    })),
    connections,
    settings: { executionOrder: 'v1', ...settings },
  };
}
export const chain = (nodes: readonly Node_[], settings?: Json): Json =>
  flow(
    nodes,
    nodes.slice(1).map((n, i) => `${nodes[i]!.name}>${n.name}`),
    settings,
  );
