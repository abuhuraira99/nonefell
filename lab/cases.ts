import type { LabCase } from './case.ts';
import type { Json } from './bench.ts';
import {
  chain,
  code,
  cond,
  everySeconds,
  flow,
  get,
  post,
  set,
  step,
  webhook,
  when,
} from './build.ts';

const FIRST = [
  'amira',
  'jonas',
  'priya',
  'tomas',
  'leila',
  'oskar',
  'noor',
  'mateo',
  'ingrid',
  'kofi',
  'yuki',
  'elena',
];
export const order = (i: number, more: Json = {}): Json => ({
  number: `#${2000 + i}`,
  email: `${FIRST[i % FIRST.length]}.${i}@example.com`,
  name: `${FIRST[i % FIRST.length]} ${i}`,
  status: 'paid',
  channel: i % 3 === 0 ? 'app' : 'web',
  subtotal: 10 + ((i * 7) % 40),
  total: 14.9 + ((i * 7) % 40),
  ...more,
});

const from = (field: string): string => `={{ $('New order').item.json.body.${field} }}`;
const it = (field: string): string => `={{ $json.${field} }}`;
const INVOICE = { place: 'invoices', one: 'invoice', many: 'invoices' };
const ROW = { place: 'rows', one: 'row', many: 'rows' };
const MAIL = { place: 'mails', one: 'email', many: 'emails' };

const invoice = (more?: Json, params?: Json) =>
  post(
    'Make invoice',
    'invoices',
    { order: from('number'), email: from('email'), total: from('total') },
    more,
    params,
  );
const row = (more?: Json) =>
  post(
    'Add row',
    'rows',
    { Order: from('number'), Email: from('email'), Total: from('total') },
    more,
  );
const mail = (more?: Json) =>
  post('Send email', 'mails', { to: from('email'), order: from('number') }, more);
/** Two or three of every ten, irregular on purpose. */
const some = (i: number): boolean => [1, 4, 8, 9, 15, 17, 22, 26, 31, 33].includes(i % 36);
const all = (): boolean => true;

/** Workflows that take several orders in one call and split them. */
const split = step('Split orders', 'splitOut', 1, { fieldToSplitOut: 'body.orders', options: {} });
const each = (name: string, place: string, more?: Json) =>
  post(name, place, { order: it('number'), email: it('email'), total: it('total') }, more);
const EACH_INVOICE = [INVOICE];

export const CASES: readonly LabCase[] = [
  {
    id: 'filter-spelling',
    covers: '1. A condition never matches',
    ends: [INVOICE, MAIL],
    workflow: chain([
      webhook(),
      when('Is paid', '$json.body.status', 'equals', 'paid'),
      invoice(),
      mail(),
    ]),
    feed: 'push',
    order: (i, bad) => order(i, bad ? { status: 'PAID', channel: 'marketplace' } : {}),
    hit: some,
    answer: { state: 'missing', codes: ['filter-stops-them'], steps: ['Is paid'], field: 'status' },
  },
  {
    id: 'filter-edited',
    covers: '1. A condition was edited',
    ends: [INVOICE],
    workflow: chain([webhook(), when('Is paid', '$json.body.status', 'equals', 'paid'), invoice()]),
    edited: chain([webhook(), when('Is paid', '$json.body.status', 'equals', 'Paid'), invoice()]),
    feed: 'push',
    order: (i) => order(i),
    hit: all,
    answer: { state: 'missing', codes: ['filter-stops-them'], steps: ['Is paid'] },
  },
  {
    id: 'error-in-200',
    covers: '2. The API answers 200 with an error inside',
    ends: [INVOICE, MAIL],
    workflow: chain([webhook(), invoice(), mail()]),
    feed: 'push',
    order: (i, bad) => order(i, bad ? { channel: 'wholesale' } : {}),
    hit: some,
    service: (c, b, troubled) => {
      const n = Number(String((c.body as Json)['order'] ?? '').slice(1)) - 2000;
      return troubled && c.path === 'invoices' && some(n) && b
        ? { body: { ok: false, errors: [{ message: 'Customer has no tax number' }] } }
        : undefined;
    },
    answer: { state: 'missing', codes: ['error-in-success'], steps: ['Make invoice'] },
  },
  {
    id: 'lookup-empty',
    covers: '3. An empty result ends the flow early',
    ends: [INVOICE],
    workflow: chain([
      webhook(),
      get('Find customer', '=customers?segment={{ $json.body.channel }}'),
      invoice(),
    ]),
    feed: 'push',
    order: (i, bad) => order(i, bad ? { channel: 'popup' } : {}),
    hit: some,
    service: (c) =>
      c.path === 'customers'
        ? { body: c.query.get('segment') === 'popup' ? [] : [{ customer: 7 }] }
        : undefined,
    answer: {
      state: 'missing',
      codes: ['empty-ends-flow'],
      steps: ['Find customer'],
      field: 'channel',
    },
  },
  {
    id: 'loop-stops',
    covers: '4. One bad record stops a loop',
    ends: EACH_INVOICE,
    workflow: flow(
      [
        webhook(),
        split,
        step('Loop', 'splitInBatches', 3, { options: {} }),
        each('Make invoice', 'invoices', { onError: 'continueErrorOutput' }),
      ],
      ['New order>Split orders', 'Split orders>Loop', 'Loop:1>Make invoice', 'Make invoice>Loop'],
    ),
    feed: 'batch',
    batch: 6,
    order: (i, bad) => order(i, bad && i % 6 === 2 ? { total: -1 } : {}),
    hit: (i) => i % 6 >= 2,
    service: (c) =>
      c.path === 'invoices' && Number((c.body as Json)['total']) < 0
        ? { status: 422, body: { message: 'Total must be positive' } }
        : undefined,
    answer: {
      state: 'missing',
      codes: ['one-stops-all', 'hidden-error'],
      steps: ['Make invoice', 'Loop'],
    },
  },
  {
    id: 'trigger-off',
    covers: '5. The trigger stops firing',
    ends: [INVOICE],
    workflow: chain([webhook(), invoice()]),
    feed: 'push',
    special: 'deactivate',
    order: (i) => order(i),
    hit: all,
    answer: { state: 'missing', codes: ['trigger-silent'], steps: ['New order'] },
  },
  {
    id: 'asleep',
    covers: '6. The machine was restarting',
    ends: [INVOICE],
    workflow: chain([webhook(), invoice()]),
    feed: 'push',
    special: 'sleep',
    order: (i) => order(i),
    hit: (i) => i < 60,
    answer: { state: 'missing', codes: ['asleep'], steps: ['New order'] },
  },
  {
    id: 'login-expired',
    covers: '7. A login expired without a clean error',
    ends: [INVOICE],
    workflow: chain([webhook(), invoice()]),
    feed: 'push',
    order: (i) => order(i),
    hit: all,
    service: (c, _b, troubled) =>
      troubled && c.path === 'invoices'
        ? { body: { status: 'error', message: 'Session expired, please log in again' } }
        : undefined,
    answer: { state: 'missing', codes: ['login-expired'], steps: ['Make invoice'] },
  },
  {
    id: 'renamed-empty',
    covers: '8. A field was renamed upstream, the value is empty',
    ends: [ROW],
    workflow: chain([webhook(), row()]),
    feed: 'push',
    order: (i, bad) => {
      const { email, ...rest } = order(i);
      return bad ? { ...rest, contact_email: email } : { ...rest, email };
    },
    hit: some,
    answer: { state: 'changed', codes: ['field-renamed'], steps: ['Add row'], field: 'email' },
  },
  {
    id: 'renamed-filter',
    covers: '8. A field was renamed upstream, the filter drops it',
    ends: [INVOICE, MAIL],
    workflow: chain([
      webhook(),
      when('Has email', '$json.body.email', 'exists'),
      post('Make invoice', 'invoices', { order: from('number'), total: from('total') }),
      post('Send email', 'mails', { order: from('number'), name: from('name') }),
    ]),
    feed: 'push',
    order: (i, bad) => {
      const { email, ...rest } = order(i);
      return bad ? { ...rest, contact_email: email } : { ...rest, email };
    },
    hit: some,
    answer: { state: 'missing', codes: ['field-renamed'], steps: ['Has email'], field: 'email' },
  },
  {
    id: 'wrong-field',
    covers: '9. A mapping points at the wrong field',
    ends: [ROW],
    workflow: chain([webhook(), row()]),
    edited: chain([
      webhook(),
      post('Add row', 'rows', {
        Order: from('number'),
        Email: from('email'),
        Total: from('subtotal'),
      }),
    ]),
    feed: 'push',
    order: (i) => order(i),
    hit: all,
    answer: { state: 'changed', codes: ['wrong-field'], steps: ['Add row'], field: 'Total' },
  },
  {
    id: 'empty-body',
    covers: '10. Sent in the wrong place, an empty body was accepted',
    ends: [ROW],
    workflow: chain([webhook(), row()]),
    edited: chain([
      webhook(),
      step('Add row', 'httpRequest', 4.2, {
        method: 'POST',
        url: 'http://127.0.0.1:5204/rows',
        sendQuery: true,
        queryParameters: {
          parameters: [
            { name: 'Order', value: from('number') },
            { name: 'Email', value: from('email') },
          ],
        },
        options: {},
      }),
    ]),
    feed: 'push',
    order: (i) => order(i),
    hit: all,
    service: (c, b) =>
      c.path === 'rows' && c.method === 'POST'
        ? {
            body: {
              ok: true,
              id: b.store('rows', { Order: '', Email: '', Total: '', ...(c.body as Json) }).id,
            },
          }
        : undefined,
    answer: {
      state: 'missing',
      codes: ['empty-body', 'accepted-not-delivered'],
      steps: ['Add row'],
    },
  },
  {
    id: 'typed-expression',
    covers: '11. An expression was typed as plain text',
    ends: [ROW],
    workflow: chain([webhook(), row()]),
    edited: chain([
      webhook(),
      post('Add row', 'rows', {
        Order: from('number'),
        Email: "{{ $('New order').item.json.body.email }}",
        Total: from('total'),
      }),
    ]),
    feed: 'push',
    order: (i) => order(i),
    hit: all,
    answer: { state: 'changed', codes: ['typed-expression'], steps: ['Add row'], field: 'Email' },
  },
  {
    id: 'fields-wiped',
    covers: '12. A step wiped the fields the next step needed',
    ends: [ROW],
    workflow: chain([
      webhook(),
      set('Tidy', { number: it('body.number'), email: it('body.email'), total: it('body.total') }),
      post('Add row', 'rows', { Order: it('number'), Email: it('email'), Total: it('total') }),
    ]),
    edited: chain([
      webhook(),
      set('Tidy', { number: it('body.number'), total: it('body.total') }),
      post('Add row', 'rows', { Order: it('number'), Email: it('email'), Total: it('total') }),
    ]),
    feed: 'push',
    order: (i) => order(i),
    hit: all,
    answer: { state: 'changed', codes: ['fields-wiped'], steps: ['Tidy'], field: 'email' },
  },
  {
    id: 'hidden-error',
    covers: '13. An error handler hid the error',
    ends: [INVOICE, MAIL],
    workflow: chain([webhook(), invoice({ onError: 'continueRegularOutput' }), mail()]),
    feed: 'push',
    order: (i, bad) => order(i, bad ? { channel: 'export' } : {}),
    hit: some,
    service: (c, _b, troubled) =>
      troubled &&
      c.path === 'invoices' &&
      some(Number(String((c.body as Json)['order']).slice(1)) - 2000)
        ? { status: 500, body: { message: 'Something broke' } }
        : undefined,
    answer: { state: 'missing', codes: ['hidden-error'], steps: ['Make invoice'] },
  },
  {
    id: 'not-delivered',
    covers: '14. Accepted and never delivered',
    ends: [{ ...MAIL, read: 'delivered' }],
    workflow: chain([webhook(), mail()]),
    feed: 'push',
    order: (i, bad) => order(i, bad ? { email: `someone${i}@bounce.example.net` } : {}),
    hit: some,
    service: (c, b) => {
      if (c.path !== 'mails') return undefined;
      if (!String((c.body as Json)['to']).includes('bounce')) b.store('delivered', c.body);
      return { body: { accepted: true, id: `m${b.calls}` } };
    },
    answer: { state: 'missing', codes: ['accepted-not-delivered'], steps: ['Send email'] },
  },
  {
    id: 'sent-twice',
    covers: '15. The same record was created twice',
    ends: [INVOICE],
    workflow: chain([webhook(), invoice()]),
    feed: 'push',
    special: 'send-twice',
    order: (i) => order(i),
    hit: some,
    answer: { state: 'doubled', codes: ['ran-twice'], steps: ['Make invoice'] },
  },
  {
    id: 'retry-doubles',
    covers: '15. A retry repeated the work',
    ends: [INVOICE],
    workflow: chain([
      webhook(),
      invoice({ retryOnFail: true, maxTries: 2, waitBetweenTries: 100 }),
    ]),
    feed: 'push',
    order: (i) => order(i),
    hit: some,
    service: (c, b, troubled) => {
      const n = Number(String((c.body as Json)['order'] ?? '').slice(1)) - 2000;
      if (!troubled || c.path !== 'invoices' || !some(n)) return undefined;
      const before = b.rows('invoices').some((r) => r.row['order'] === (c.body as Json)['order']);
      b.store('invoices', c.body);
      return before ? { body: { ok: true } } : { status: 502, body: { message: 'Bad gateway' } };
    },
    answer: { state: 'doubled', codes: ['made-twice'], steps: ['Make invoice'] },
  },
  {
    id: 'half-made',
    covers: '15. Only half of it was made',
    ends: [{ place: 'lines', one: 'line', many: 'lines' }],
    workflow: chain([
      webhook(),
      step('Split lines', 'splitOut', 1, {
        fieldToSplitOut: 'body.line_items',
        include: 'noOtherFields',
        options: {},
      }),
      post(
        'Add line',
        'lines',
        { order: from('number'), sku: it('sku') },
        { onError: 'continueRegularOutput' },
      ),
    ]),
    feed: 'push',
    order: (i, bad) =>
      order(i, {
        line_items: Array.from({ length: 2 + (i % 3) }, (_, k) => ({
          sku: bad && k === 1 ? 'DISCONTINUED' : `S${i}-${k}`,
        })),
      }),
    hit: some,
    service: (c) =>
      c.path === 'lines' && (c.body as Json)['sku'] === 'DISCONTINUED'
        ? { status: 404, body: { message: 'Unknown item' } }
        : undefined,
    answer: { state: 'missing', codes: ['half-made', 'hidden-error'], steps: ['Add line'] },
  },
  {
    id: 'reader-sees-less',
    covers: '16. A permission changed and the reader sees fewer rows',
    ends: [INVOICE],
    workflow: chain([
      everySeconds(2),
      get('Read orders', 'fresh'),
      post('Make invoice', 'invoices', {
        order: it('number'),
        email: it('email'),
        total: it('total'),
      }),
    ]),
    feed: 'pull',
    batch: 7,
    order: (i) => order(i),
    hit: (i) => i % 7 >= 2,
    service: (c, b, troubled) => {
      if (c.path !== 'fresh') return undefined;
      const waiting = b.rows('queue').splice(0);
      return {
        body: (troubled ? waiting.filter((r) => Number(r.row['slot']) < 2) : waiting).map(
          (r) => r.row['order'],
        ),
      };
    },
    answer: { state: 'missing', codes: ['reader-sees-less'], steps: ['Read orders'] },
  },
  {
    id: 'first-page',
    covers: '17. Only the first page of results was read',
    ends: [INVOICE],
    workflow: chain([
      everySeconds(2),
      get('Read orders', 'fresh?limit=10'),
      post('Make invoice', 'invoices', {
        order: it('number'),
        email: it('email'),
        total: it('total'),
      }),
    ]),
    feed: 'pull',
    batch: 14,
    calmBatch: 7,
    order: (i) => order(i),
    hit: (i) => i % 14 >= 10,
    service: (c, b) => {
      if (c.path !== 'fresh') return undefined;
      const waiting = b.rows('queue').splice(0);
      return { body: waiting.slice(0, 10).map((r) => r.row['order']) };
    },
    answer: { state: 'missing', codes: ['first-page-only'], steps: ['Read orders'] },
  },
  {
    id: 'limit-left-in',
    covers: 'More: a limit left in from testing',
    ends: EACH_INVOICE,
    workflow: chain([webhook(), split, each('Make invoice', 'invoices')]),
    edited: chain([
      webhook(),
      split,
      step('Only a few', 'limit', 1, { maxItems: 3 }),
      each('Make invoice', 'invoices'),
    ]),
    feed: 'batch',
    batch: 6,
    order: (i) => order(i),
    hit: (i) => i % 6 >= 3,
    answer: { state: 'missing', codes: ['cut-off'], steps: ['Only a few'] },
  },
  {
    id: 'switch-no-rest',
    covers: 'More: a switch without a path for the rest',
    ends: [INVOICE],
    workflow: flow(
      [
        webhook(),
        step('Which channel', 'switch', 3.2, {
          rules: {
            values: ['web', 'app'].map((c) => ({
              conditions: cond('$json.body.channel', 'equals', c)['conditions'],
              renameOutput: true,
              outputKey: c,
            })),
          },
          options: {},
        }),
        invoice(),
      ],
      ['New order>Which channel', 'Which channel:0>Make invoice', 'Which channel:1>Make invoice'],
    ),
    feed: 'push',
    order: (i, bad) => order(i, bad ? { channel: 'kiosk' } : {}),
    hit: some,
    answer: {
      state: 'missing',
      codes: ['filter-stops-them'],
      steps: ['Which channel'],
      field: 'channel',
    },
  },
  {
    id: 'merge-drops',
    covers: 'More: a merge drops records without a partner',
    ends: EACH_INVOICE,
    workflow: flow(
      [
        webhook(),
        split,
        get('Price list', 'prices'),
        step('Match prices', 'merge', 3, {
          mode: 'combine',
          combineBy: 'combineByFields',
          fieldsToMatchString: 'channel',
          joinMode: 'keepMatches',
          options: {},
        }),
        each('Make invoice', 'invoices'),
      ],
      [
        'New order>Split orders',
        'New order>Price list',
        'Split orders>Match prices',
        'Price list>Match prices:1',
        'Match prices>Make invoice',
      ],
    ),
    feed: 'batch',
    batch: 6,
    order: (i, bad) => order(i, bad ? { channel: 'trade' } : {}),
    hit: some,
    service: (c) =>
      c.path === 'prices'
        ? {
            body: [
              { channel: 'web', list: 1 },
              { channel: 'app', list: 2 },
            ],
          }
        : undefined,
    answer: { state: 'missing', codes: ['merge-drops'], steps: ['Match prices'], field: 'channel' },
  },
  {
    id: 'code-returns-nothing',
    covers: 'More: code that catches an error and returns nothing',
    ends: [INVOICE],
    workflow: chain([
      webhook(),
      code(
        'Check address',
        "const out = [];\nfor (const item of $input.all()) {\n  try {\n    const zip = item.json.body.address.zip.trim();\n    out.push({ json: { ...item.json, zip }, pairedItem: 0 });\n  } catch (e) {\n    console.log('skipped');\n  }\n}\nreturn out;",
      ),
      invoice(),
    ]),
    feed: 'push',
    order: (i, bad) => order(i, { address: bad ? { postal_code: `AB${i}` } : { zip: `AB${i}` } }),
    hit: some,
    answer: { state: 'missing', codes: ['code-drops', 'field-renamed'], steps: ['Check address'] },
  },
  {
    id: 'taken-for-repeat',
    covers: 'More: a customer who orders twice is taken for a repeat',
    ends: EACH_INVOICE,
    workflow: chain([
      webhook(),
      split,
      step('Drop repeats', 'removeDuplicates', 2, {
        operation: 'removeDuplicateInputItems',
        compare: 'selectedFields',
        fieldsToCompare: 'email',
        options: {},
      }),
      each('Make invoice', 'invoices'),
    ]),
    feed: 'batch',
    batch: 6,
    order: (i, bad) =>
      order(
        i,
        bad
          ? { email: `regular${Math.floor(i / 6)}@example.com` }
          : i % 6 === 0
            ? { email: `regular${Math.floor(i / 6)}@example.com` }
            : {},
      ),
    hit: (i) => i % 6 === 3 || i % 6 === 5,
    answer: { state: 'missing', codes: ['taken-for-repeat'], steps: ['Drop repeats'] },
  },
];
