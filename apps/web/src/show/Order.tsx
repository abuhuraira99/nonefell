import { useEffect, useMemo, useState } from 'preact/hooks';
import { clock, clockFine, day, money, tail, plainTime } from '../lib/words.ts';
import { Path, type PathStep, type Value } from '../path/Path.tsx';
import { preview, putBack, type Back, type Made } from './ask.ts';
import { Good, machineOf } from './Goods.tsx';
import { Pick } from './Pick.tsx';

type Json = Record<string, unknown>;
const NOUN: Record<string, readonly [string, string, string]> = {
  invoices: ['invoice', 'No invoice', 'Invoice made'],
  sheet: ['row', 'No row in the sheet', 'Row added'],
  mail: ['email', 'No email', 'Email sent'],
};

const flat = (v: unknown, at = ''): [string, string][] => {
  if (v !== null && typeof v === 'object' && !Array.isArray(v))
    return Object.entries(v).flatMap(([k, x]) => flat(x, at ? `${at}.${k}` : k));
  return [
    [
      at,
      v === null || v === undefined || v === ''
        ? 'empty'
        : Array.isArray(v)
          ? v.join(', ')
          : typeof v === 'number' && /total|amount/i.test(at)
            ? money(v)
            : plainTime(String(v)),
    ],
  ];
};
const held = (values: Json | undefined): [string, string][] =>
  flat(
    values && 'body' in values && Object.keys(values).length === 1
      ? values['body']
      : (values ?? {}),
  );
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** The page of one order in the invented week. */
export function Order({
  week,
  id,
  back,
  onBack,
  onClose,
  onTurn,
}: {
  week: Made;
  id: string;
  back: readonly string[];
  onBack: (id: string) => void;
  onClose: () => void;
  onTurn: (id: string) => void;
}) {
  const [only, setOnly] = useState<'lost' | 'all'>(week.loss.records.includes(id) ? 'lost' : 'all');
  const [plan, setPlan] = useState<Back | null>(null);
  const [home, setHome] = useState(0);
  const r = week.records.find((x) => x.id === id)!;
  const wasLost = r.state !== 'landed';
  const lost = wasLost && !back.includes(id);

  useEffect(() => {
    let old = false;
    setPlan(null);
    setHome(0);
    if (wasLost) void preview(id).then((p) => !old && setPlan(p));
    scrollTo(0, 0);
    return () => {
      old = true;
    };
  }, [id]);

  const list = only === 'lost' ? week.records.filter((x) => x.state !== 'landed') : week.records;
  const at = list.findIndex((x) => x.id === id);
  const turn = (by: number): void => {
    const next = list[at + by];
    if (next) onTurn(next.id);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowLeft') turn(-1);
      else if (e.key === 'ArrowRight') turn(1);
      else if (e.key === 'Escape') onClose();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const steps = useMemo((): PathStep[] => {
    const telling = new Set<string>();
    for (const c of week.loss.raw.causes)
      for (const f of [c.field, c.now]) if (f) telling.add(tail(f));
    for (const s of week.loss.raw.shared)
      for (const f of [s.field, s.now]) if (f) telling.add(tail(f));
    const asks = /body\.(\w+)/.exec(week.steps[r.reached]!.action)?.[1];
    if (asks) telling.add(asks);
    const value = ([name, v]: [string, string]): Value => ({
      name,
      value: v,
      telling: wasLost && !name.includes('customer.') && telling.has(tail(name)),
      quiet: v === 'empty',
    });
    const { clash, change } = week.loss;
    return week.steps.map((s, k): PathStep => {
      const visit = r.visits[k];
      const before = new Map(held(r.visits[k - 1]?.values));
      const mine = held(visit?.values);
      const fresh = k === 0 ? mine : mine.filter(([n, v]) => before.get(n) !== v);
      const body = (plan?.events ?? []).find((e) => e.kind === 'sent' && e.end === s.end);
      const trouble = wasLost && s.id === week.loss.step;
      const noun = s.end ? NOUN[s.end] : undefined;
      return {
        id: s.id,
        name: s.name,
        machine: machineOf(s),
        when: visit ? clockFine(visit.at) : lost ? 'Not reached' : 'Put back',
        does: cap(s.action.replace(/body\./g, '')),
        ms: visit?.ms ?? 400,
        values: noun ? [] : fresh.map(value),
        ...(visit && !noun && fresh.length === 0 && !trouble
          ? { note: 'Passed on unchanged.' }
          : {}),
        ...(trouble
          ? {
              why: {
                words: `${clash.wants.replace(/^“[^”]*” /, 'It ')} “${clash.want}”. ${clash.gets.replace('These orders', 'This order').replace('bring', 'brings').replace(/say$/, 'says')} “${clash.got}”.`,
                more: [
                  change
                    ? `Someone changed this. The first order fell ${change.gap}.`
                    : 'The run ended here and was marked a success.',
                ],
              },
            }
          : {}),
        ...(noun
          ? {
              made: {
                yes: noun[2],
                no: noun[1],
                is: !lost,
                hint: lost ? 'This will be sent:' : wasLost ? 'Sent once' : 'Made by the flow',
                values: (wasLost ? flat(body?.kind === 'sent' ? body.body : {}) : mine)
                  .filter(([n]) => n !== '')
                  .map(([n, v]) => value([n, lost && /^INV-/.test(v) ? 'the new invoice' : v])),
              },
            }
          : {}),
      };
    });
  }, [week, id, plan, lost]);

  const go = async (): Promise<void> => {
    await putBack(id);
    setHome((n) => n + 1);
  };
  const next = week.loss.records.find((x) => x !== id && !back.includes(x));
  return (
    <section class="order" aria-label={`Order ${r.number}`}>
      <header class="order-head">
        <button class="ring" type="button" onClick={onClose} aria-label="Back to the week">
          <Arrow />
        </button>
        <div class="words">
          <h1>{lost ? `${r.name} is still waiting` : `${r.name} has everything`}</h1>
          <p>
            Order {r.number}, {r.item}, {money(r.total)}, {day(r.at)} {clock(r.at)}
          </p>
        </div>
        <Pick
          label="Which orders"
          value={only}
          onPick={setOnly}
          choices={[
            { id: 'lost', words: `Lost ${week.loss.records.length}` },
            { id: 'all', words: `All ${week.records.length}` },
          ]}
        />
        <div class="turn">
          <button
            class="ring"
            type="button"
            onClick={() => turn(-1)}
            disabled={at <= 0}
            aria-label="Previous order"
          >
            <Arrow />
          </button>
          <span>
            {at + 1} of {list.length}
          </span>
          <button
            class="ring"
            type="button"
            onClick={() => turn(1)}
            disabled={at >= list.length - 1}
            aria-label="Next order"
          >
            <Arrow right />
          </button>
        </div>
      </header>
      <div class="slab">
        <div class="sky" data-hard="cut to the round corners of its sheet" />
        <Path
          steps={steps}
          reached={r.reached}
          fell={wasLost && (lost || home > 0)}
          thing={
            <span>
              <Good name={r.item} size={34} />
            </span>
          }
          homeward={home}
          onHome={() => onBack(id)}
        />
        <div class="deed">
          <p>
            {lost
              ? 'One invoice, one row and one email. Each place is looked at first, so nothing goes twice.'
              : wasLost
                ? 'Invoice, row and email are there. Sending again would send nothing.'
                : 'Everything arrived. There is nothing to send.'}
          </p>
          {lost ? (
            <button
              class="press"
              type="button"
              onClick={() => void go()}
              disabled={!plan || home > 0}
            >
              Put it back
            </button>
          ) : (
            wasLost && (
              <button class="press" type="button" onClick={() => (next ? onTurn(next) : onClose())}>
                {next ? 'Next lost order' : 'See the week'}
              </button>
            )
          )}
        </div>
      </div>
    </section>
  );
}

export const Arrow = ({ right = false }: { right?: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    stroke-width="2.800"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d={right ? 'm9 5 7 7-7 7' : 'm15 5-7 7 7 7'} />
  </svg>
);
