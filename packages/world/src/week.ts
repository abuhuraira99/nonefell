import type { N8nExecution } from '@nonefell/connectors/n8n/run';
import type { CauseCode, Protection } from '@nonefell/engine';
import { Rng } from './rng.ts';
import { COUNTRIES, person, SHOPS } from './people.ts';
import { orderFlow, TROUBLES, type Trouble } from './flows.ts';
import { runFlow, type Outside, type Reply } from './machine.ts';

type Json = Record<string, unknown>;
export interface Row {
  readonly id: string;
  readonly at: number;
  readonly row: Json;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How a small shop's day looks. One number per hour. */
const SHAPE = [1, 0, 0, 0, 0, 1, 2, 4, 6, 8, 9, 9, 10, 9, 8, 8, 9, 10, 12, 13, 12, 9, 5, 2];

/** The systems at the far end. They remember what they hold and can be asked. */
export class Ends {
  readonly invoices: Row[] = [];
  readonly sheet: Row[] = [];
  readonly mail: Row[] = [];
  private readonly keys = new Map<string, string>();

  add(end: 'invoices' | 'sheet' | 'mail', row: Json, at: number, key?: string): string {
    const known = key === undefined ? undefined : this.keys.get(`${end}|${key}`);
    if (known) return known;
    const id = `${end}-${this[end].length + 1}`;
    this[end].push({ id, at, row });
    if (key !== undefined) this.keys.set(`${end}|${key}`, id);
    return id;
  }

  find(end: 'invoices' | 'sheet' | 'mail', field: string, value: string): Row | undefined {
    return this[end].find((r) => String(r.row[field]) === value);
  }
}

export const PROTECTIONS: Readonly<Record<string, Protection>> = {
  invoices: {
    kind: 'native',
    words: 'Drops a repeat that carries the same key',
    keepsKeyMs: 24 * HOUR,
  },
  sheet: {
    kind: 'look',
    words: 'Has no protection of its own, so it is searched first',
    settleMs: 3_000,
  },
  mail: {
    kind: 'native',
    words: 'Drops a repeat that carries the same key',
    keepsKeyMs: 24 * HOUR,
  },
};

export interface Answer {
  readonly trouble: Trouble;
  readonly code: CauseCode;
  readonly step: string;
  readonly lost: readonly string[];
  readonly field?: string;
  readonly now?: string;
  readonly editAt?: number;
}

export interface Week {
  readonly shop: string;
  readonly from: number;
  readonly now: number;
  readonly orders: readonly Row[];
  readonly ends: Ends;
  readonly executions: readonly N8nExecution[];
  readonly versions: readonly { readonly id: string; readonly at: number; readonly file: Json }[];
  readonly answer: Answer;
}

export interface WeekOptions {
  readonly now: number;
  readonly runs?: number;
  readonly lost?: number;
  readonly trouble?: Trouble;
}

/** A week in which every run succeeded and some orders went missing. */
export function makeWeek(seed: number, options: WeekOptions): Week {
  const rng = new Rng(seed * 7919 + 17);
  for (let i = 0; i < 5; i += 1) rng.next();
  const runs = options.runs ?? 200;
  const lose = options.lost ?? 7;
  const trouble = options.trouble ?? rng.pick(TROUBLES);
  const shop = rng.pick(SHOPS);
  const now = options.now;
  const from = now - 7 * DAY;

  const times = orderTimes(rng, runs, from, now - 40 * 60_000);
  const lost = pickLost(rng, trouble, runs, lose);
  const firstLost = times[Math.min(...lost)]!;
  // The unlucky edit happens shortly before the first loss, never before an order that landed.
  const previous = times[Math.min(...lost) - 1] ?? from;
  // Two orders can come seconds apart, so the edit never gets more than half of the gap.
  const clear = Math.min(60_000, Math.ceil((firstLost - previous) / 2));
  const editAt = Math.max(previous + clear, firstLost - rng.int(4, 26) * 60_000);
  const harmlessAt = from + Math.round((0.15 + rng.next() * 0.2) * 7 * DAY);
  const file = (version: string, greeting: string, edited: boolean): Json =>
    orderFlow({ trouble, edited, shop: shop.name, greeting, version });
  const versions = [
    { id: 'v14', at: from - rng.int(9, 30) * DAY, file: file('v14', 'Hello', false) },
    { id: 'v15', at: harmlessAt, file: file('v15', 'Hi', false) },
    ...(trouble === 'edited-condition'
      ? [{ id: 'v16', at: editAt, file: file('v16', 'Hi', true) }]
      : []),
  ];

  const ends = new Ends();
  const start = rng.int(1040, 7800);
  const newSku = rng.int(0, shop.goods.length - 1);
  if (trouble === 'nothing-found')
    forgetSku(ends, `${shop.goods[newSku]![0].slice(0, 2).toUpperCase()}-${100 + newSku * 7}`);
  const orders: Row[] = [];
  const executions: N8nExecution[] = [];
  times.forEach((at, i) => {
    const row = order(rng, shop.goods, start + i, at, trouble, lost.has(i), newSku);
    orders.push({ id: String(start + i), at, row });
    const version = versions.findLast((v) => v.at <= at)!;
    const { execution } = runFlow(
      version.file,
      [{ body: row }],
      at + rng.int(300, 2_500),
      String(48_200 + i * 3 + rng.int(0, 2)),
      outside(ends, rng, () => trouble === 'refused' && lost.has(i)),
    );
    executions.push(execution);
  });

  const answers: Record<Trouble, Omit<Answer, 'trouble' | 'lost'>> = {
    'new-form': { code: 'field-renamed', step: 'Has email', field: 'email', now: 'contact_email' },
    'edited-condition': { code: 'filter-stops-them', step: 'Is paid', field: 'status', editAt },
    refused: { code: 'error-in-success', step: 'Make invoice' },
    'nothing-found': { code: 'empty-ends-flow', step: 'Find product', field: 'sku' },
    'new-delivery': { code: 'filter-stops-them', step: 'Which delivery', field: 'delivery' },
  };
  return {
    shop: shop.name,
    from,
    now,
    orders,
    ends,
    executions,
    versions,
    answer: { trouble, lost: [...lost].map((i) => orders[i]!.id), ...answers[trouble] },
  };
}

function orderTimes(rng: Rng, n: number, from: number, to: number): number[] {
  const out: number[] = [];
  while (out.length < n) {
    const t = from + rng.next() * (to - from);
    const hour = Math.floor((t % DAY) / HOUR);
    if (rng.next() * 13 < SHAPE[hour]!) out.push(Math.round(t));
  }
  return out.sort((a, b) => a - b);
}

function pickLost(rng: Rng, trouble: Trouble, runs: number, n: number): Set<number> {
  if (trouble === 'edited-condition')
    return new Set(Array.from({ length: n }, (_, i) => runs - n + i));
  // Too many calls at once: the refusals come in one busy stretch.
  if (trouble === 'refused') {
    const at = rng.int(Math.floor(runs * 0.4), Math.floor(runs * 0.85));
    return new Set(Array.from({ length: n }, (_, i) => at + i + (i > 3 ? 1 : 0)));
  }
  // The odd ones begin partway through the week and are scattered among good ones.
  const from = Math.floor(runs * (0.25 + rng.next() * 0.2));
  const out = new Set<number>();
  while (out.size < n) out.add(rng.int(from, runs - 2));
  return out;
}

function order(
  rng: Rng,
  goods: readonly (readonly [string, number])[],
  number: number,
  at: number,
  trouble: Trouble,
  lost: boolean,
  newSku: number,
): Json {
  const p = person(rng);
  const odd = trouble === 'nothing-found' && lost;
  const which = odd
    ? newSku
    : rng.pick(goods.map((_, i) => i).filter((i) => trouble !== 'nothing-found' || i !== newSku));
  const [title, price] = goods[which]!;
  const quantity = rng.chance(0.72) ? 1 : rng.int(2, 4);
  const mail = trouble === 'new-form' && lost ? { contact_email: p.email } : { email: p.email };
  return {
    number: `#${number}`,
    created_at: new Date(at).toISOString(),
    status: 'paid',
    ...mail,
    customer: { name: `${p.first} ${p.last}`, first: p.first, email: p.email },
    country: rng.pick(COUNTRIES),
    sku: `${title.slice(0, 2).toUpperCase()}-${100 + which * 7}`,
    item: title,
    quantity,
    delivery:
      trouble === 'new-delivery' && lost ? 'locker' : rng.chance(0.8) ? 'courier' : 'pickup',
    total: Math.round((price * quantity + (rng.chance(0.6) ? 4.9 : 0)) * 100) / 100,
  };
}

/** The invented services. One of them refuses politely, another finds nothing. */
export function outside(
  ends: Ends,
  rng: Rng,
  busy: (at: number) => boolean = () => false,
): Outside {
  return ({ step, body, params, at }): Reply => {
    const ms = Math.round(rng.about(step === 'Send receipt' ? 900 : 420));
    if (step === 'Find product') {
      const sku = String(params['url']).split('sku=')[1] ?? '';
      const known = ![...unknownSkus(ends)].includes(sku);
      return { ms, body: known ? { sku, in_stock: true } : { __items: [] } };
    }
    if (step === 'Make invoice') {
      if (busy(at))
        return {
          ms,
          body: { ok: false, error: { message: 'Too many requests, try again later' } },
        };
      const invoice = `INV-${20_400 + ends.invoices.length}`;
      ends.add('invoices', { invoice, ...body }, at + ms);
      return { ms, body: { ok: true, invoice } };
    }
    if (step === 'Add to sheet') {
      ends.add('sheet', body, at + ms);
      return { ms, body };
    }
    ends.add('mail', { ...body, order: /#\d+/.exec(String(body['subject']))?.[0] }, at + ms);
    return { ms, body: { accepted: [body['to']], messageId: `<${at}@mail.example>` } };
  };
}

const missing = new WeakMap<Ends, Set<string>>();
export const unknownSkus = (ends: Ends): Set<string> => missing.get(ends) ?? new Set();
export const forgetSku = (ends: Ends, sku: string): void => {
  missing.set(ends, unknownSkus(ends).add(sku));
};
