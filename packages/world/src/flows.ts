/** The invented flow, written as a real n8n workflow file. */

export type Trouble =
  'new-form' | 'edited-condition' | 'refused' | 'nothing-found' | 'new-delivery';
export const TROUBLES: readonly Trouble[] = [
  'new-form',
  'edited-condition',
  'refused',
  'nothing-found',
  'new-delivery',
];

type Json = Record<string, unknown>;

const node = (name: string, type: string, x: number, parameters: Json, more: Json = {}): Json => ({
  id: name.toLowerCase().replace(/\W+/g, '-'),
  name,
  type: `n8n-nodes-base.${type}`,
  typeVersion: 2,
  position: [x, 300],
  parameters,
  ...more,
});

const condition = (left: string, operation: string, right = '', type = 'string'): Json => ({
  conditions: {
    options: { caseSensitive: true, typeValidation: 'strict' },
    combinator: 'and',
    conditions: [
      {
        id: 'c1',
        leftValue: `={{ ${left} }}`,
        rightValue: right,
        operator: { type, operation, ...(right === '' ? { singleValue: true } : {}) },
      },
    ],
  },
});

const from = (field: string): string => `{{ $('New order').item.json.body.${field} }}`;

export interface FlowOptions {
  readonly trouble: Trouble;
  /** The version after the unlucky edit. */
  readonly edited: boolean;
  readonly shop: string;
  /** A harmless edit, so that a change alone proves nothing. */
  readonly greeting: string;
  readonly version: string;
}

export function orderFlow(o: FlowOptions): Json {
  const gate =
    o.trouble === 'new-form'
      ? node('Has email', 'if', 220, condition('$json.body.email', 'exists'))
      : o.trouble === 'edited-condition'
        ? node(
            'Is paid',
            'if',
            220,
            condition('$json.body.status', 'equals', o.edited ? 'Paid' : 'paid'),
          )
        : o.trouble === 'nothing-found'
          ? node('Find product', 'httpRequest', 220, {
              method: 'GET',
              url: '=https://stock.example/products?sku={{ $json.body.sku }}',
              options: {},
            })
          : o.trouble === 'new-delivery'
            ? node('Which delivery', 'switch', 220, {
                rules: {
                  values: ['courier', 'pickup'].map((kind) => ({
                    ...condition('$json.body.delivery', 'equals', kind),
                    outputKey: kind,
                  })),
                },
                options: {},
              })
            : node('Is paid', 'if', 220, condition('$json.body.status', 'equals', 'paid'));
  const nodes = [
    node('New order', 'webhook', 0, { httpMethod: 'POST', path: 'orders', options: {} }),
    gate,
    node('Make invoice', 'httpRequest', 440, {
      method: 'POST',
      url: 'https://api.ledgerly.example/invoices',
      sendBody: true,
      specifyBody: 'keypair',
      bodyParameters: {
        parameters: [
          { name: 'order', value: `=${from('number')}` },
          { name: 'customer', value: `=${from('customer.name')}` },
          { name: 'country', value: `=${from('country')}` },
          { name: 'total', value: `=${from('total')}` },
        ],
      },
      options: {},
    }),
    ...(o.trouble === 'refused'
      ? [node('Invoice made', 'if', 660, condition('$json.invoice', 'exists'))]
      : []),
    node('Add to sheet', 'googleSheets', 880, {
      operation: 'append',
      columns: {
        mappingMode: 'defineBelow',
        value: {
          Order: `=${from('number')}`,
          Customer: `=${from('customer.name')}`,
          Total: `=${from('total')}`,
          Invoice: "={{ $('Make invoice').item.json.invoice }}",
        },
      },
    }),
    node('Send receipt', 'emailSend', 1100, {
      toEmail: `=${from('customer.email')}`,
      subject: `=Your order ${from('number')}`,
      text: `=${o.greeting} ${from('customer.first')}, your order came to ${from('total').replace(' }}', '.toFixed(2) }}')}.`,
    }),
  ];
  const names = nodes.map((n) => String(n['name']));
  const connections: Json = {};
  names.slice(0, -1).forEach((name, i) => {
    const next = { node: names[i + 1]!, type: 'main', index: 0 };
    connections[name] = { main: name === 'Which delivery' ? [[next], [next]] : [[next]] };
  });
  return {
    id: 'wf1',
    name: `Orders, ${o.shop}`,
    active: true,
    versionId: o.version,
    nodes,
    connections,
    settings: { executionOrder: 'v1' },
  };
}
