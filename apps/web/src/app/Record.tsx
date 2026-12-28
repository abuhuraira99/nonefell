import { useEffect, useMemo, useState } from 'preact/hooks';
import { clock, dayClock, plainTime, tail } from '../lib/words.ts';
import { Path, type PathStep, type Value } from '../path/Path.tsx';
import { Good, machineOf, thingOf } from '../show/Goods.tsx';
import { Arrow } from '../show/Order.tsx';
import { get, post, type RecordView } from './api.ts';
import { go, useLoad, useTask, Waiting, Wrong } from './kit.tsx';

type Json = Record<string, unknown>;
const KIND: Record<string, string> = {
  empty: 'empty',
  text: 'text',
  number: 'a number',
  flag: 'yes or no',
  list: 'a list',
  object: 'several fields',
  literal: 'the expression itself',
  junk: 'not a real value',
};
const flat = (v: unknown, at = ''): [string, string][] =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
    ? Object.entries(v).flatMap(([k, x]) => flat(x, at ? `${at}.${k}` : k))
    : [
        [
          at,
          v === null || v === undefined || v === ''
            ? 'empty'
            : typeof v === 'object'
              ? JSON.stringify(v)
              : plainTime(String(v)),
        ],
      ];

const same = (a: string, b: string | null): boolean => b !== null && tail(a) === tail(b);

/** "body.email" and "body.total" are "email" and "total" to anyone who reads them. */
function short(names: readonly string[]): (name: string) => string {
  const head = names[0]?.split('.')[0];
  return head && names.length > 1 && names.every((n) => n.startsWith(`${head}.`))
    ? (n) => n.slice(head.length + 1)
    : (n) => n;
}

/** The way of one record. Values stay hidden until someone asks for them, and asking is written down. */
export function Record_({
  client,
  name,
  flow,
  id,
}: {
  client: string;
  name: string;
  flow: string;
  id: string;
}) {
  const base = `c/${client}/flows/${flow}`;
  const here = `/c/${client}/f/${flow}`;
  const { data: v, error } = useLoad(
    () => get<RecordView>(`${base}/record/${encodeURIComponent(id)}`),
    [base, id],
  );
  const [shown, setShown] = useState<{ source: Json | null; steps: Record<string, Json> } | null>(
    null,
  );
  const task = useTask();
  useEffect(() => setShown(null), [id]);
  const turn = (to: string | null): void => {
    if (to) go(`${here}/r/${encodeURIComponent(to)}`);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowLeft') turn(v?.before ?? null);
      else if (e.key === 'ArrowRight') turn(v?.after ?? null);
      else if (e.key === 'Escape') go(here);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [v]);

  const steps = useMemo((): PathStep[] => {
    if (!v) return [];
    const visits = new Map(v.visits.map((x) => [x.step, x]));
    const ends = new Map(v.promise.to.map((d) => [d.end, d]));
    const legs = v.legs.map((l, i) => ({ leg: l, d: ends.get(l.end) ?? v.promise.to[i]! }));
    const reachedLast = v.visits.at(-1)?.step;
    const used = v.steps.filter((s) => visits.has(s.id));
    const list: PathStep[] = used.map((s, k): PathStep => {
      const x = visits.get(s.id)!;
      const real = shown?.steps[s.id];
      const rows = real ? flat(real) : [];
      const named = short(real ? rows.map(([n]) => n) : x.fields.map((f) => f.name));
      const telling = (n: string): boolean =>
        v.state !== 'landed' &&
        [v.cause?.field, v.cause?.now].some((f) => f && (f === n || f === named(n)));
      // A step that only passes a value on has nothing to say about it.
      const own = k === 0 ? x.fields : x.fields.filter((f) => !same(f.name, f.same));
      const passed = x.fields.length - own.length;
      const values: Value[] = real
        ? rows.map(([name, value]) => ({
            name: named(name),
            value,
            quiet: value === 'empty',
            telling: telling(name),
          }))
        : own.map((f) => ({
            name: named(f.name),
            value:
              f.value ??
              (f.same && !same(f.name, f.same)
                ? `same as ${tail(f.same)}`
                : f.kind === 'text' || f.kind === 'number'
                  ? ''
                  : (KIND[f.kind] ?? f.kind)),
            quiet: f.value === null,
            telling: telling(f.name),
          }));
      const stop = v.state !== 'landed' && s.id === reachedLast;
      const { field, now } = v.cause ?? {};
      const asked = stop && v.cause?.step === s.id && field && now;
      return {
        id: s.id,
        name: s.name,
        machine: machineOf(s),
        when: clock(x.at),
        does: s.action.charAt(0).toUpperCase() + s.action.slice(1),
        ms: x.ms,
        values: asked
          ? [
              { name: field, value: 'asked for, not there', telling: true },
              { name: now, value: 'there instead', telling: true },
              ...values.filter((x) => !x.telling),
            ]
          : values,
        ...(!real && passed > 0 && !stop
          ? { note: `${passed} ${passed === 1 ? 'value' : 'values'} passed on unchanged` }
          : {}),
        ...(stop
          ? {
              why: {
                words: x.refusal ? `It said: ${x.refusal}` : 'It went no further than this.',
                more: [
                  ...(v.cause && v.cause.step === s.id && !x.refusal
                    ? [v.cause.words.replace(/^They stopped at “[^”]*”\. /, '')]
                    : []),
                  'The run was marked a success.',
                ],
              },
            }
          : {}),
      };
    });
    for (const { leg, d } of legs) {
      const is =
        leg.state === 'cant-tell' || leg.state === 'on-way' ? null : leg.arrivals.length > 0;
      const hint =
        leg.state === 'missing'
          ? 'It isn’t there'
          : leg.state === 'doubled'
            ? `${leg.arrivals.length} of them are there`
            : leg.state === 'changed'
              ? 'It arrived with a wrong or empty value'
              : leg.state === 'late'
                ? is
                  ? 'It came late'
                  : 'It is late'
                : leg.state === 'on-way'
                  ? 'It is still on its way'
                  : leg.state === 'cant-tell'
                    ? (leg.why ?? 'It can’t be read right now')
                    : v.sends.some((x) => x.end === leg.end && x.state === 'confirmed')
                      ? 'It is there, once. Nonefell put it back'
                      : 'It is there, once';
      list.push({
        id: `end-${leg.end}`,
        name: d.noun.one.charAt(0).toUpperCase() + d.noun.one.slice(1),
        machine: /mail|message/i.test(d.noun.one)
          ? 'post'
          : /row|sheet|record/i.test(d.noun.one)
            ? 'sheet'
            : 'printer',
        when: leg.at
          ? new Date(leg.at).toDateString() === new Date(v.at).toDateString()
            ? clock(leg.at)
            : dayClock(leg.at)
          : 'Not there',
        does: 'Checked at the other side',
        ms: 500,
        values: [],
        made: {
          yes:
            leg.state === 'landed'
              ? 'Landed'
              : leg.state === 'late'
                ? 'Came late'
                : leg.state === 'doubled'
                  ? 'Made twice'
                  : 'Changed',
          no: 'Missing',
          is,
          hint,
          values: (leg.changes ?? []).map((c) => ({
            name: c.to,
            value:
              c.how === 'emptied'
                ? 'arrived empty'
                : c.how === 'literal'
                  ? 'holds the expression'
                  : c.how === 'zeros'
                    ? 'lost its zeros'
                    : c.how === 'shorter'
                      ? 'cut short'
                      : 'different',
            telling: true,
          })),
        },
      });
    }
    return list;
  }, [v, shown]);

  if (error && !v) return <Wrong words={error} />;
  if (!v) return <Waiting />;
  const noun = v.promise.noun.one;
  const fell = v.state === 'missing' || v.state === 'late';
  const reached = Math.max(0, v.visits.length - 1);
  const lacks = v.legs.filter(
    (l) => l.state === 'missing' || (l.state === 'late' && l.arrivals.length === 0),
  );
  const part = lacks.length > 0 && lacks.length < v.legs.length;
  const words = {
    landed: 'landed',
    missing: part ? `has no ${lacks.map((l) => l.noun).join(' and no ')}` : 'never arrived',
    late: 'is late',
    doubled: 'was made twice',
    changed: 'arrived changed',
    'cant-tell': 'can’t be told',
    'on-way': 'is on its way',
    'not-promised': 'isn’t part of the promise',
  }[v.state ?? 'on-way'];
  return (
    <section class="order">
      <header class="order-head">
        <a class="ring" href={`#${here}${v.incident ? `/i/${v.incident}` : ''}`} aria-label="Back">
          <Arrow />
        </a>
        <div class="words">
          <h1>
            {v.label ?? `This ${noun}`} {words}
          </h1>
          <p>
            {name}. Came in {dayClock(v.at)}.{' '}
            {v.run ? `Run ${v.run.id}, marked a success.` : 'No run ever saw it.'}
            {v.runs > 1 && ` ${v.runs} runs handled it.`}
          </p>
        </div>
        <button
          class="quiet"
          type="button"
          disabled={task.busy || shown !== null}
          title="The look is written in the journal"
          onClick={() =>
            void task.run(async () =>
              setShown(await post(`${base}/values/${encodeURIComponent(id)}`)),
            )
          }
        >
          {shown ? 'Values shown' : task.busy ? 'Reading' : 'Show values'}
        </button>
        <div class="turn">
          <button
            class="ring"
            type="button"
            disabled={!v.before}
            onClick={() => turn(v.before)}
            aria-label="Previous one in trouble"
          >
            <Arrow />
          </button>
          <button
            class="ring"
            type="button"
            disabled={!v.after}
            onClick={() => turn(v.after)}
            aria-label="Next one in trouble"
          >
            <Arrow right />
          </button>
        </div>
      </header>
      <Wrong words={task.error} />
      <div class="slab">
        <div class="sky" data-hard="cut to the round corners of its sheet" />
        <Path
          steps={steps}
          reached={fell ? reached : steps.length - 1}
          fell={fell && v.visits.length > 0}
          homeward={0}
          thing={<Good name={thingOf(noun)} size={34} />}
        />
        {v.incident && v.state !== 'landed' && (
          <div class="deed">
            <p>
              {shown
                ? 'These were read just now. Nonefell wrote down that you looked.'
                : 'Values are hidden. Nonefell keeps codes that it can compare, and not the values.'}
            </p>
            <a class="press" href={`#${here}/i/${v.incident}`}>
              See why, and put it back
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
