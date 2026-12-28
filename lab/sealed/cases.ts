import type { Json } from '../bench.ts';
import { chain, code, everySeconds, flow, get, post, set, step, webhook, when } from '../build.ts';
import type { LabCase } from '../case.ts';

const PEOPLE = [
  'hanna',
  'rafael',
  'aisha',
  'viktor',
  'marta',
  'dele',
  'sofie',
  'ravi',
  'clara',
  'emeka',
  'lucia',
  'henrik',
  'zainab',
];
const order = (i: number, more: Json = {}): Json => {
  const who = PEOPLE[(i * 5) % PEOPLE.length]!;
  const subtotal = 12 + ((i * 11) % 47);
  return {
    number: `#${3100 + i}`,
    email: `${who}${i}@example.com`,
    name: `${who} ${i}`,
    status: 'paid',
    channel: i % 4 === 0 ? 'app' : 'web',
    subtotal,
    total: subtotal + 4.5,
    ...more,
  };
};
/** The place in the row of orders, read back from what a service was sent. */
const placeOf = (value: unknown): number => Number(String(value ?? '').replace(/\D/g, '')) - 3100;

const from = (field: string): string => `={{ $('New order').item.json.body.${field} }}`;
const it = (field: string): string => `={{ $json.${field} }}`;

const INVOICE = { place: 'invoices', one: 'invoice', many: 'invoices' };
const ROW = { place: 'rows', one: 'row', many: 'rows' };
const MAIL = { place: 'mails', one: 'email', many: 'emails' };
const LABEL = { place: 'labels', one: 'label', many: 'labels' };
const CONTACT = { place: 'contacts', one: 'contact', many: 'contacts' };

const split = step('Split orders', 'splitOut', 1, { fieldToSplitOut: 'body.orders', options: {} });
const FIELDS = { order: it('number'), email: it('email'), total: it('total') };
/** A webhook that answers when the work is finished, so that calls come one after the other. */
const patientWebhook = step(
  'New order',
  'webhook',
  2,
  { httpMethod: 'POST', path: 'PATH', responseMode: 'lastNode', options: {} },
  { webhookId: 'PATH' },
);

/** Irregular on purpose. */
const some = (i: number): boolean => [0, 3, 7, 11, 12, 18, 20, 25, 29, 34, 38, 39].includes(i % 41);
const all = (): boolean => true;

const COUNTRIES = ['GB', 'FR', 'GB', 'IE', 'DE', 'GB', 'NL', 'IE', 'GB', 'FR', 'DE'];
const countryOf = (i: number): string => COUNTRIES[(i * 3) % COUNTRIES.length]!;

const zipOf = (i: number): string =>
  some(i) ? `0${2100 + ((i * 37) % 800)}` : String(10_000 + ((i * 1_237) % 89_000));
const tidy = (zipType: 'string' | 'number', more: Json[] = []) =>
  step('Tidy', 'set', 3.4, {
    assignments: {
      assignments: [
        { id: '0', name: 'number', value: it('body.number'), type: 'string' },
        { id: '1', name: 'email', value: it('body.email'), type: 'string' },
        { id: '2', name: 'zip', value: it('body.zip'), type: zipType },
        ...more,
      ],
    },
    options: {},
  });

const threeWays = (rowMore?: Json, mailFields: Record<string, string> = {}): Json =>
  flow(
    [
      webhook(),
      split,
      post('Make invoice', 'invoices', FIELDS),
      post('Add row', 'rows', FIELDS, rowMore),
      post('Send email', 'mails', { to: it('email'), order: it('number'), ...mailFields }),
    ],
    [
      'New order>Split orders',
      'Split orders>Make invoice',
      'Split orders>Add row',
      'Split orders>Send email',
    ],
  );

const contact = (more: Record<string, string> = {}) =>
  post('Add contact', 'contacts', {
    order: it('number'),
    email: it('email'),
    total: it('total'),
    ...more,
  });
const TIDY = { number: it('body.number'), email: it('body.email'), total: it('body.total') };
const SIGN_IN =
  '<!DOCTYPE html>\n<html lang="en"><head><title>Sign in</title></head><body><form action="/session" method="post"><h1>Sign in to continue</h1><input name="user"><input name="password" type="password"></form></body></html>';

export const SEALED: readonly LabCase[] = [
  {
    id: 's01',
    covers: 'Item linking: every record in a call gets the first record’s customer',
    ends: [INVOICE],
    workflow: chain([
      webhook(),
      split,
      post('Make invoice', 'invoices', {
        order: it('number'),
        email: "={{ $('Split orders').item.json.email }}",
        total: it('total'),
      }),
    ]),
    edited: chain([
      webhook(),
      split,
      post('Make invoice', 'invoices', {
        order: it('number'),
        email: "={{ $('Split orders').first().json.email }}",
        total: it('total'),
      }),
    ]),
    feed: 'batch',
    batch: 5,
    order: (i) => order(i),
    hit: (i) => i % 5 >= 1,
    answer: { state: 'changed', codes: ['wrong-field'], steps: ['Make invoice'], field: 'email' },
  },
  {
    id: 's02',
    covers: 'One of three destinations runs once per call instead of once per record',
    ends: [INVOICE, ROW, MAIL],
    workflow: threeWays(),
    // The new subject line is harmless.
    edited: threeWays({ executeOnce: true }, { subject: 'Thank you for your order' }),
    feed: 'batch',
    batch: 6,
    order: (i) => order(i),
    hit: (i) => i % 6 >= 1,
    answer: { state: 'missing', codes: ['cut-off'], steps: ['Add row'] },
  },
  {
    id: 's03',
    covers: 'A carrier shortens long addresses without saying so',
    ends: [LABEL],
    workflow: chain([
      webhook(),
      post('Make label', 'labels', {
        order: from('number'),
        name: from('name'),
        address: from('address'),
      }),
    ]),
    feed: 'push',
    order: (i, bad) =>
      order(i, {
        address: bad
          ? `Apartment ${i}, Building C, ${10 + (i % 80)} Old Harbour Road, Bristol`
          : `${10 + (i % 80)} Mill Lane, Bristol`,
      }),
    hit: some,
    service: (c, b) => {
      if (c.path !== 'labels') return undefined;
      const sent = c.body as Json;
      const made = b.store('labels', { ...sent, address: String(sent['address']).slice(0, 35) });
      return { body: { ok: true, id: made.id } };
    },
    answer: {
      state: 'changed',
      codes: ['unknown', 'cut-off'],
      steps: ['Make label'],
      field: 'address',
    },
  },
  {
    id: 's04',
    covers: 'One slow record in a loop holds up everything behind it',
    ends: [INVOICE],
    workflow: flow(
      [
        patientWebhook,
        split,
        step('One by one', 'splitInBatches', 3, { options: {} }),
        post('Make invoice', 'invoices', FIELDS),
      ],
      [
        'New order>Split orders',
        'Split orders>One by one',
        'One by one:1>Make invoice',
        'Make invoice>One by one',
      ],
    ),
    feed: 'batch',
    batch: 6,
    order: (i, bad) => order(i, bad && i % 6 === 2 ? { total: 1_400 + i } : {}),
    hit: (i) => i % 6 >= 2,
    service: (c, b) => {
      if (c.path !== 'invoices' || Number((c.body as Json)['total']) < 1_000) return undefined;
      const made = b.store('invoices', c.body, Date.now() + 15_000);
      return { waitMs: 15_000, body: { ok: true, id: made.id } };
    },
    answer: { state: 'late', codes: ['slow'], steps: ['Make invoice', 'One by one'] },
  },
  {
    id: 's05',
    covers: 'Opening hours are compared in the time zone of n8n, not of the shop',
    ends: [INVOICE],
    workflow: chain([
      webhook(),
      when(
        'In opening hours',
        'DateTime.fromISO($json.body.deliver_at).hour >= 8 && DateTime.fromISO($json.body.deliver_at).hour < 18',
        'true',
        '',
        'boolean',
      ),
      post('Make invoice', 'invoices', {
        order: from('number'),
        email: from('email'),
        total: from('total'),
      }),
    ]),
    feed: 'push',
    order: (i, bad) => {
      const day = `2027-01-${String(11 + (i % 5)).padStart(2, '0')}`;
      const two = (n: number): string => String(n).padStart(2, '0');
      if (bad) return order(i, { deliver_at: `${day}T${two(11 + (i % 6))}:30:00-08:00` });
      // The western shop also has early slots, and those fall inside the hours by luck.
      if (i % 5 === 2) return order(i, { deliver_at: `${day}T${two(8 + (i % 2))}:30:00-08:00` });
      return order(i, { deliver_at: `${day}T${two(9 + (i % 8))}:30:00+00:00` });
    },
    hit: some,
    answer: {
      state: 'missing',
      codes: ['filter-stops-them'],
      steps: ['In opening hours'],
      field: 'deliver_at',
    },
  },
  {
    id: 's06',
    covers: 'Runs take longer than the schedule, so the next one reads the same orders again',
    ends: [INVOICE],
    workflow: chain([
      everySeconds(1),
      get('Read open orders', 'open'),
      post('Make invoice', 'invoices', FIELDS),
      post('Mark as done', 'done', { order: "={{ $('Read open orders').item.json.number }}" }),
    ]),
    feed: 'pull',
    batch: 5,
    order: (i) => order(i),
    hit: all,
    service: (c, b, troubled) => {
      if (c.path === 'open') {
        const done = new Set(b.rows('done').map((r) => r.row['order']));
        return {
          body: b
            .rows('queue')
            .map((r) => r.row['order'] as Json)
            .filter((o) => !done.has(o['number'])),
        };
      }
      return troubled && c.path === 'invoices' ? { ...b.usual(c), waitMs: 1_400 } : undefined;
    },
    answer: {
      state: 'doubled',
      codes: ['ran-twice', 'slow'],
      steps: ['Make invoice', 'Read open orders', 'Mark as done', 'Every few seconds'],
    },
  },
  {
    id: 's07',
    covers: 'A postcode turned into a number loses its leading zero',
    ends: [LABEL],
    workflow: chain([
      webhook(),
      tidy('string'),
      post('Make label', 'labels', { order: it('number'), email: it('email'), zip: it('zip') }),
    ]),
    // The extra field is harmless, the type of the postcode is not.
    edited: chain([
      webhook(),
      tidy('number', [{ id: '3', name: 'service', value: 'standard', type: 'string' }]),
      post('Make label', 'labels', {
        order: it('number'),
        email: it('email'),
        zip: it('zip'),
        service: it('service'),
      }),
    ]),
    feed: 'push',
    order: (i) => order(i, { zip: zipOf(i) }),
    hit: some,
    answer: { state: 'changed', codes: ['unknown'], steps: ['Tidy'], field: 'zip' },
  },
  {
    id: 's08',
    covers: 'A sign-in page comes back as a success, right after a harmless edit',
    ends: [CONTACT],
    workflow: chain([webhook(), set('Tidy', TIDY), contact()]),
    edited: chain([
      webhook(),
      set('Tidy', { ...TIDY, source: 'shop' }),
      contact({ source: it('source') }),
    ]),
    feed: 'push',
    order: (i) => order(i),
    hit: some,
    // A page of HTML is logged by n8n as one text field called data.
    service: (c, _b, troubled) =>
      troubled && c.path === 'contacts' && some(placeOf((c.body as Json)['order']))
        ? { body: { data: SIGN_IN } }
        : undefined,
    answer: {
      state: 'missing',
      codes: ['login-expired', 'error-in-success'],
      steps: ['Add contact'],
    },
  },
  {
    id: 's09',
    covers: 'One call carries many records and the answer admits that some were left out',
    ends: [ROW],
    workflow: chain([
      webhook(),
      split,
      set('Shape', {
        order: it('number'),
        email: it('email'),
        total: it('total'),
        phone: it('phone'),
      }),
      step('All in one', 'aggregate', 1, {
        aggregate: 'aggregateAllItemData',
        destinationFieldName: 'rows',
        options: {},
      }),
      step('Add all rows', 'httpRequest', 4.2, {
        method: 'POST',
        url: 'http://127.0.0.1:5204/import',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify({ rows: $json.rows }) }}',
        options: {},
      }),
    ]),
    feed: 'batch',
    batch: 8,
    order: (i, bad) =>
      order(i, { phone: bad ? `0${7_700_900_000 + i} ext. 4` : `+44${7_700_900_000 + i}` }),
    hit: some,
    service: (c, b) => {
      if (c.path !== 'import') return undefined;
      const rows = ((c.body as Json)['rows'] ?? []) as Json[];
      const skipped = rows.flatMap((r, line) =>
        /^\+\d+$/.test(String(r['phone'])) ? [] : [{ line, reason: 'phone is not valid' }],
      );
      const left = new Set(skipped.map((s) => s.line));
      rows.forEach((r, line) => {
        if (!left.has(line)) b.store('rows', r);
      });
      return {
        body: {
          status: 'completed',
          received: rows.length,
          created: rows.length - left.size,
          skipped,
        },
      };
    },
    answer: {
      state: 'missing',
      codes: ['error-in-success', 'half-made'],
      steps: ['Add all rows'],
      field: 'phone',
    },
  },
  {
    id: 's10',
    covers: 'Only higher IDs count as new, and a draft paid later has a lower one',
    ends: [INVOICE],
    workflow: chain([
      patientWebhook,
      split,
      step('Only new ones', 'removeDuplicates', 2, {
        operation: 'removeItemsSeenInPreviousExecutions',
        logic: 'removeItemsUpToStoredIncrementalKey',
        incrementalDedupeValue: it('id'),
        options: {},
      }),
      post('Make invoice', 'invoices', FIELDS),
    ]),
    feed: 'batch',
    batch: 6,
    order: (i, bad) => order(i, { id: bad ? 5_480_000 + i * 3 : 5_510_000 + i * 3 }),
    hit: some,
    answer: {
      state: 'missing',
      codes: ['taken-for-repeat'],
      steps: ['Only new ones'],
      field: 'id',
    },
  },
  {
    id: 's11',
    covers: 'A join finds two partners and makes two rows',
    ends: [ROW],
    workflow: flow(
      [
        webhook(),
        split,
        get('Sales reps', 'reps'),
        step('Match rep', 'merge', 3, {
          mode: 'combine',
          combineBy: 'combineByFields',
          fieldsToMatchString: 'country',
          joinMode: 'enrichInput1',
          options: {},
        }),
        post('Add row', 'rows', { ...FIELDS, rep: it('rep') }),
      ],
      [
        'New order>Split orders',
        'New order>Sales reps',
        'Split orders>Match rep',
        'Sales reps>Match rep:1',
        'Match rep>Add row',
      ],
    ),
    feed: 'batch',
    batch: 6,
    order: (i) => order(i, { country: countryOf(i) }),
    hit: (i) => countryOf(i) === 'IE',
    service: (c, _b, troubled) =>
      c.path === 'reps'
        ? {
            body: [
              { country: 'GB', rep: 'Nadia' },
              { country: 'IE', rep: 'Colm' },
              { country: 'FR', rep: 'Luc' },
              { country: 'DE', rep: 'Anke' },
              { country: 'NL', rep: 'Joost' },
              ...(troubled ? [{ country: 'IE', rep: 'Orla' }] : []),
            ],
          }
        : undefined,
    answer: {
      state: 'doubled',
      codes: ['made-twice'],
      steps: ['Match rep', 'Sales reps', 'Add row'],
    },
  },
  {
    id: 's12',
    covers: 'Two lists are paired by position and one of them is a record short',
    ends: [INVOICE],
    workflow: flow(
      [
        webhook(),
        split,
        get('Find customer', '=customers?email={{ encodeURIComponent($json.email) }}'),
        step('Put together', 'merge', 3, {
          mode: 'combine',
          combineBy: 'combineByPosition',
          options: { includeUnpaired: true },
        }),
        post('Make invoice', 'invoices', {
          order: it('number'),
          email: it('billing_email'),
          total: it('total'),
        }),
      ],
      [
        'New order>Split orders',
        'Split orders>Put together',
        'Split orders>Find customer',
        'Find customer>Put together:1',
        'Put together>Make invoice',
      ],
    ),
    feed: 'batch',
    batch: 6,
    order: (i, bad) => order(i, bad && i % 6 === 2 ? { email: `guest.${i}@example.com` } : {}),
    hit: (i) => i % 6 >= 2,
    service: (c) => {
      if (c.path !== 'customers') return undefined;
      const email = c.query.get('email') ?? '';
      return {
        body: email.startsWith('guest.')
          ? []
          : [{ customer: `C-${email.split('@')[0]}`, billing_email: email }],
      };
    },
    answer: {
      state: 'changed',
      codes: ['merge-drops', 'empty-ends-flow'],
      steps: ['Put together', 'Find customer'],
      field: 'email',
    },
  },
  {
    id: 's13',
    covers: 'Reading on from a position while old orders are archived skips the newest',
    ends: [INVOICE],
    workflow: chain([
      everySeconds(2),
      code(
        'Where we were',
        "const memory = $getWorkflowStaticData('global');\nreturn [{ json: { offset: memory.offset ?? 0 } }];",
      ),
      get('Read orders', '=list?offset={{ $json.offset }}&limit=50'),
      code(
        'Remember place',
        "const memory = $getWorkflowStaticData('global');\nmemory.offset = (memory.offset ?? 0) + $input.all().length;\nreturn $input.all();",
      ),
      post('Make invoice', 'invoices', FIELDS),
    ]),
    feed: 'pull',
    batch: 7,
    order: (i) => order(i),
    hit: (i) => i % 7 < 2,
    service: (c, b, troubled) => {
      if (c.path !== 'list') return undefined;
      const queue = b.rows('queue');
      // The shop starts to archive the two oldest orders whenever new ones come in.
      const archived = troubled ? 2 * Math.max(0, Math.floor(queue.length / 7) - 7) : 0;
      const offset = Number(c.query.get('offset'));
      return {
        body: queue
          .slice(archived)
          .slice(offset, offset + 50)
          .map((r) => r.row['order']),
      };
    },
    answer: {
      state: 'missing',
      codes: ['reader-sees-less'],
      steps: ['Read orders', 'Where we were', 'Remember place'],
    },
  },
  {
    id: 's14',
    covers: 'Amounts are text, so 120.00 counts as less than 20.00',
    ends: [INVOICE, MAIL],
    workflow: chain([
      webhook(),
      when('Above minimum', '$json.body.total >= $json.body.minimum', 'true', '', 'boolean'),
      post('Make invoice', 'invoices', {
        order: from('number'),
        email: from('email'),
        total: from('total'),
      }),
      post('Send email', 'mails', { to: from('email'), order: from('number') }),
    ]),
    feed: 'push',
    order: (i, bad) => {
      // Larger ones that begin with a 2 or more get through, which hides the pattern.
      const total = bad ? 100 + ((i * 13) % 95) : i % 6 === 1 ? 210 + i : 24 + ((i * 7) % 70);
      return order(i, {
        subtotal: (total - 4).toFixed(2),
        total: total.toFixed(2),
        minimum: '20.00',
      });
    },
    hit: some,
    answer: {
      state: 'missing',
      codes: ['filter-stops-them'],
      steps: ['Above minimum'],
      field: 'total',
    },
  },
  {
    id: 's15',
    covers: 'Two troubles at once: free shipping counts as none, and a hidden sending limit',
    ends: [INVOICE, LABEL, MAIL],
    workflow: flow(
      [
        webhook(),
        post('Make invoice', 'invoices', {
          order: from('number'),
          email: from('email'),
          total: from('total'),
        }),
        when('Has shipping', '!!$json.body.shipping', 'true', '', 'boolean'),
        post('Make label', 'labels', { order: from('number'), name: from('name') }),
        post('Send email', 'mails', { to: from('email'), order: from('number') }),
      ],
      [
        'New order>Make invoice',
        'New order>Has shipping',
        'Has shipping>Make label',
        'New order>Send email',
      ],
    ),
    feed: 'push',
    order: (i, bad) => order(i, { shipping: bad && some(i) ? 0 : 4.5 }),
    hit: (i) => some(i) || i >= 82,
    service: (c, _b, troubled) =>
      troubled && c.path === 'mails' && placeOf((c.body as Json)['order']) >= 82
        ? { body: { status: 'ok', sent: 0, note: 'Daily sending limit reached, try tomorrow' } }
        : undefined,
    answer: {
      state: 'missing',
      codes: ['filter-stops-them', 'error-in-success', 'accepted-not-delivered'],
      steps: ['Has shipping', 'Send email'],
    },
  },
];
