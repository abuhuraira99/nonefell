import { useState } from 'preact/hooks';
import { sentence, type Evidence, type Phrase, type Promise_, type Touch } from '@nonefell/engine';
import { tail } from '../lib/words.ts';
import { call, type FlowView } from './api.ts';
import { useTask, Wrong } from './kit.tsx';

const LIMITS = [1, 2, 5, 10, 15, 30, 60, 120, 240, 720, 1440, 2880];
const said = (m: number): string =>
  m < 60 ? `${m} min` : m < 1440 ? `${m / 60} h` : m === 1440 ? 'a day' : `${m / 1440} days`;

/** The promise as a sentence. The words that can be changed answer to a touch. */
export function Sentence({
  promise,
  evidence = [],
  onChange,
}: {
  promise: Promise_;
  evidence?: readonly Evidence[];
  onChange: (p: Promise_) => void;
}) {
  const [open, setOpen] = useState<Touch | null>(null);
  const phrases: Phrase[] = sentence(promise);
  const same = (a: Touch | null, b: Touch): boolean => JSON.stringify(a) === JSON.stringify(b);
  const why = open
    ? evidence.filter((e) => e.part === open.part && (!('end' in open) || e.end === open.end))
    : [];
  return (
    <div class="promise">
      <p class="words">
        {phrases.map((p, i) =>
          p.touch ? (
            <button
              key={i}
              type="button"
              aria-expanded={same(open, p.touch)}
              onClick={() => setOpen(same(open, p.touch!) ? null : p.touch!)}
            >
              {p.text}
            </button>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </p>
      {open && (
        <div class="mend">
          <Mend promise={promise} touch={open} onChange={onChange} />
          {why.length > 0 && (
            <ul>
              {why.map((e, i) => (
                <li key={i}>
                  {e.words}. <span>{Math.round(e.confidence * 100)}% sure</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Mend({
  promise,
  touch,
  onChange,
}: {
  promise: Promise_;
  touch: Touch;
  onChange: (p: Promise_) => void;
}) {
  if (touch.part === 'within') {
    const now = Math.round(promise.withinMs / 60_000);
    return (
      <div class="chips" role="group" aria-label="How long it may take">
        {LIMITS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={m === now}
            onClick={() =>
              onChange({ ...promise, withinMs: m * 60_000, graceMs: Math.max(m * 60_000, 300_000) })
            }
          >
            {said(m)}
          </button>
        ))}
      </div>
    );
  }
  if (touch.part === 'count') {
    const d = promise.to.find((x) => x.end === touch.end)!;
    const set = (count: number | 'per-part'): void =>
      onChange({
        ...promise,
        to: promise.to.map((x) => (x.end === touch.end ? { ...x, count } : x)),
      });
    return (
      <div class="chips" role="group" aria-label={`How many ${d.noun.many}`}>
        {([1, 2, 3, 4] as const).map((n) => (
          <button key={n} type="button" aria-pressed={d.count === n} onClick={() => set(n)}>
            {n}
          </button>
        ))}
        <button type="button" aria-pressed={d.count === 'per-part'} onClick={() => set('per-part')}>
          One per line of the {promise.noun.one}
        </button>
      </div>
    );
  }
  if (touch.part === 'when') {
    return (
      <div class="chips">
        <button
          type="button"
          onClick={() =>
            onChange({ ...promise, when: promise.when.filter((_, i) => i !== touch.index) })
          }
        >
          Leave this out, and count every {promise.noun.one}
        </button>
      </div>
    );
  }
  return (
    <div class="chips" role="group" aria-label="Fields that have to match">
      {promise.to.flatMap((d) =>
        d.same.map((s) => (
          <button
            key={`${d.end}${s.from}${s.to}`}
            type="button"
            aria-pressed="true"
            onClick={() =>
              onChange({
                ...promise,
                to: promise.to.map((x) =>
                  x === d ? { ...x, same: x.same.filter((y) => y !== s) } : x,
                ),
              })
            }
          >
            {tail(s.from)} in the {d.noun.one}
          </button>
        )),
      )}
    </div>
  );
}

export function PromiseLine({
  v,
  base,
  onSaved,
}: {
  v: FlowView;
  base: string;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Promise_ | null>(null);
  const task = useTask();
  return (
    <section class="kept">
      <Sentence promise={draft ?? v.promise} onChange={setDraft} />
      {draft && (
        <div class="acts">
          <button
            class="press small"
            type="button"
            disabled={task.busy}
            onClick={() =>
              void task.run(async () => {
                await call('PATCH', base, { promise: draft });
                await call('POST', `${base}/look`, {});
                setDraft(null);
                onSaved();
              })
            }
          >
            {task.busy ? 'Judging everything again' : 'Keep this promise'}
          </button>
          <button class="quiet in small" type="button" onClick={() => setDraft(null)}>
            Undo
          </button>
        </div>
      )}
      <Wrong words={task.error} />
    </section>
  );
}
