import { useMemo, useState } from 'preact/hooks';
import type { Evidence, Promise_, Question } from '@nonefell/engine';
import { count, tail } from '../lib/words.ts';
import { Machine, type MachineKind } from '../show/Goods.tsx';
import { get, post, type Kind, type Me } from './api.ts';
import { Field, go, useLoad, useTask, Waiting, Wrong } from './kit.tsx';
import { Sentence } from './PromiseLine.tsx';

interface EndRow {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
}
interface Far {
  readonly end: string;
  readonly one: string;
  readonly many: string;
}
interface Draft {
  readonly promise: Promise_;
  readonly evidence: readonly Evidence[];
  readonly questions: readonly Question[];
  readonly records: number;
  readonly targets: Record<string, string>;
  readonly steps: readonly { readonly id: string; readonly name: string }[];
  readonly keepable: readonly string[];
}
const FACE: Record<string, MachineKind> = {
  shopify: 'door',
  'google-sheets': 'sheet',
  airtable: 'sheet',
  postgres: 'drawer',
  hubspot: 'drawer',
  'json-api': 'box',
  inbox: 'post',
};
/** A plain address says nothing about what is behind it. Its name often does. */
const faceOf = (r: EndRow): MachineKind =>
  r.kind !== 'json-api'
    ? (FACE[r.kind] ?? 'box')
    : /shop|store|form|site/i.test(r.name)
      ? 'door'
      : /sheet|table|list/i.test(r.name)
        ? 'sheet'
        : /mail|message|inbox/i.test(r.name)
          ? 'post'
          : /ledger|invoice|bill|account/i.test(r.name)
            ? 'printer'
            : 'box';
const STAGES = ['Where they start', 'The flow', 'Where they arrive', 'The promise'] as const;

/** Four questions, and the promise at the end. */
export function Connect({ me, client }: { me: Me; client: string }) {
  const c = `c/${client}`;
  const ends = useLoad(() => get<readonly EndRow[]>(`${c}/ends`), [client]);
  const platforms = useLoad(() => get<readonly EndRow[]>(`${c}/platforms`), [client]);
  const [stage, setStage] = useState(0);
  const [source, setSource] = useState('');
  const [noun, setNoun] = useState({ one: 'order', many: 'orders' });
  const [flow, setFlow] = useState<{ platform: string; id: string; name: string } | null>(null);
  const [far, setFar] = useState<readonly Far[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const task = useTask();
  if (!ends.data || !platforms.data) return ends.error ? <Wrong words={ends.error} /> : <Waiting />;
  const named = (id: string): string => ends.data!.find((e) => e.id === id)?.name ?? '';
  const write = (): void =>
    void task.run(async () => {
      setDraft(
        await post<Draft>(`${c}/draft`, {
          source,
          ...noun,
          to: far,
          ...(flow ? { platform: flow.platform, platformFlow: flow.id } : {}),
        }),
      );
      setStage(3);
    });
  return (
    <section class="connect">
      <header>
        <h1>
          {
            [
              'Where do the records start?',
              'Which flow carries them?',
              'Where should they arrive?',
              'Is this what should happen?',
            ][stage]
          }
        </h1>
        <ol class="stages">
          {STAGES.map((s, i) => (
            <li key={s} data-at={i === stage ? 'here' : i < stage ? 'done' : 'ahead'}>
              <button type="button" disabled={i > stage} onClick={() => setStage(i)}>
                {s}
              </button>
            </li>
          ))}
        </ol>
      </header>
      <div class="slate">
        {stage === 0 && (
          <>
            <p class="lead">
              The place that knows about every one: the shop, the form, the inbox. Not the
              automation itself.
            </p>
            <Places
              kinds={me.kinds.ends}
              rows={ends.data}
              chosen={source ? [source] : []}
              c={c}
              onPick={(id) => setSource(id)}
              onAdded={(id) => (ends.again(), setSource(id))}
            />
            <div class="pair">
              <Field label="What is one of them called?">
                <input
                  value={noun.one}
                  maxLength={40}
                  onInput={(e) => setNoun({ ...noun, one: e.currentTarget.value })}
                />
              </Field>
              <Field label="And several?">
                <input
                  value={noun.many}
                  maxLength={40}
                  onInput={(e) => setNoun({ ...noun, many: e.currentTarget.value })}
                />
              </Field>
            </div>
            <Foot
              words={
                source
                  ? `${named(source)} is where ${noun.many} start.`
                  : 'Choose one, or connect a new one.'
              }
              ready={source !== '' && noun.one.trim() !== '' && noun.many.trim() !== ''}
              onNext={() => setStage(1)}
            />
          </>
        )}
        {stage === 1 && (
          <>
            <p class="lead">
              Nonefell reads its steps and its run log, to say why something was lost. Without it
              you still see what is missing, and not where.
            </p>
            <Flows
              kinds={me.kinds.platforms}
              rows={platforms.data}
              c={c}
              chosen={flow?.id ?? ''}
              onPick={setFlow}
              onAdded={platforms.again}
            />
            <Foot
              words={
                flow
                  ? `“${flow.name}”`
                  : 'Zapier has no run log that can be read. Go on without one, and add a receipt step.'
              }
              ready
              onNext={() => setStage(2)}
              next={flow ? 'Next' : 'Go on without a flow'}
            />
          </>
        )}
        {stage === 2 && (
          <>
            <p class="lead">
              For every {noun.one}, something should be left in these places: an invoice, a row, an
              email.
            </p>
            <Places
              kinds={me.kinds.ends}
              rows={ends.data.filter((e) => e.id !== source)}
              chosen={far.map((f) => f.end)}
              c={c}
              onPick={(id) =>
                setFar(
                  far.some((f) => f.end === id)
                    ? far.filter((f) => f.end !== id)
                    : [...far, { end: id, ...guess(named(id)) }],
                )
              }
              onAdded={(id, name) => (ends.again(), setFar([...far, { end: id, ...guess(name) }]))}
            />
            {far.map((f) => (
              <div class="pair" key={f.end}>
                <Field label={`One thing in ${named(f.end)} is called`}>
                  <input
                    value={f.one}
                    maxLength={40}
                    onInput={(e) =>
                      setFar(far.map((x) => (x === f ? { ...x, one: e.currentTarget.value } : x)))
                    }
                  />
                </Field>
                <Field label="And several?">
                  <input
                    value={f.many}
                    maxLength={40}
                    onInput={(e) =>
                      setFar(far.map((x) => (x === f ? { ...x, many: e.currentTarget.value } : x)))
                    }
                  />
                </Field>
              </div>
            ))}
            <Wrong words={task.error} />
            <Foot
              words={
                task.busy
                  ? 'Reading the last three weeks at both ends'
                  : 'Choose every place where something should arrive.'
              }
              ready={far.length > 0 && !task.busy}
              onNext={write}
              next={task.busy ? 'Writing the promise' : 'Write the promise'}
            />
          </>
        )}
        {stage === 3 && draft && (
          <Accept
            draft={draft}
            noun={noun}
            flowName={flow?.name ?? `${noun.many} from ${named(source)}`}
            onSave={(p, keep, name) =>
              task.run(async () => {
                const { id } = await post<{ id: string }>(`${c}/flows`, {
                  name,
                  source,
                  promise: p,
                  targets: draft.targets,
                  keep,
                  ...(flow ? { platform: flow.platform, platformFlow: flow.id } : {}),
                });
                await post(`${c}/flows/${id}/look`);
                go(`/c/${client}/f/${id}`);
              })
            }
            busy={task.busy}
            error={task.error}
          />
        )}
      </div>
    </section>
  );
}

function guess(name: string): { one: string; many: string } {
  if (/mail/i.test(name)) return { one: 'email', many: 'emails' };
  if (/sheet|table|list|row/i.test(name)) return { one: 'row', many: 'rows' };
  if (/invoice|ledger|book|account/i.test(name)) return { one: 'invoice', many: 'invoices' };
  if (/crm|contact|hubspot/i.test(name)) return { one: 'contact', many: 'contacts' };
  return { one: 'entry', many: 'entries' };
}

function Foot({
  words,
  ready,
  onNext,
  next = 'Next',
}: {
  words: string;
  ready: boolean;
  onNext: () => void;
  next?: string;
}) {
  return (
    <div class="deed">
      <p>{words}</p>
      <button class="press" type="button" disabled={!ready} onClick={onNext}>
        {next}
      </button>
    </div>
  );
}

function Places({
  kinds,
  rows,
  chosen,
  c,
  onPick,
  onAdded,
}: {
  kinds: readonly Kind[];
  rows: readonly EndRow[];
  chosen: readonly string[];
  c: string;
  onPick: (id: string) => void;
  onAdded: (id: string, name: string) => void;
}) {
  const [adding, setAdding] = useState<Kind | null>(null);
  return (
    <>
      <ul class="tiles">
        {rows.map((r) => (
          <li key={r.id}>
            <button type="button" aria-pressed={chosen.includes(r.id)} onClick={() => onPick(r.id)}>
              <Machine kind={faceOf(r)} />
              <b>{r.name}</b>
              <span>{kinds.find((k) => k.id === r.kind)?.name}</span>
            </button>
          </li>
        ))}
        {kinds.map((k) => (
          <li key={k.id}>
            <button
              type="button"
              class="new"
              aria-expanded={adding?.id === k.id}
              onClick={() => setAdding(adding?.id === k.id ? null : k)}
            >
              <Machine kind={FACE[k.id] ?? 'box'} />
              <b>{k.name}</b>
              <span>
                {k.tried === 'real' ? 'Connect a new one' : 'New. Not tried on a live account yet'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {adding && (
        <Add
          key={adding.id}
          kind={adding}
          path={`${c}/ends`}
          onAdded={(r, name) => {
            if (!('address' in r)) setAdding(null);
            onAdded(r.id, name);
          }}
        />
      )}
    </>
  );
}

/** The form for one connection. Keys go in and are never shown again. */
function Add({
  kind,
  path,
  onAdded,
}: {
  kind: Kind;
  path: string;
  onAdded: (r: { id: string; address?: string }, name: string) => void;
}) {
  const [name, setName] = useState(kind.id === 'inbox' ? 'Receipts' : kind.name);
  const [values, setValues] = useState<Record<string, string>>({});
  const [address, setAddress] = useState('');
  const [more, setMore] = useState(false);
  const task = useTask();
  const shown = kind.settings.filter((s) => !s.name.startsWith('write') && (!s.optional || more));
  const hidden = kind.settings.filter((s) => !s.name.startsWith('write') && s.optional).length;
  return (
    <form
      class="add"
      onSubmit={(e) => {
        e.preventDefault();
        void task.run(async () => {
          const r = await post<{ id: string; address?: string }>(path, {
            kind: kind.id,
            name,
            settings: values,
          });
          if (r.address) setAddress(r.address);
          onAdded(r, name);
        });
      }}
    >
      <h2>{kind.name}</h2>
      <p>Reading only. The right it needs: {kind.readOnly}.</p>
      <div class="fields">
        <Field label="Name it so that you recognise it">
          <input
            value={name}
            maxLength={80}
            required
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </Field>
        {shown.map((s) => (
          <Field
            key={s.name}
            label={s.label + (s.optional ? ', if there is one' : '')}
            help={s.help}
          >
            {s.name === 'account' ? (
              <textarea
                rows={4}
                required
                autocomplete="off"
                spellcheck={false}
                onInput={(e) => setValues({ ...values, [s.name]: e.currentTarget.value })}
              />
            ) : (
              <input
                type={s.secret ? 'password' : 'text'}
                autocomplete="off"
                spellcheck={false}
                required={!s.optional}
                placeholder={s.example}
                onInput={(e) => setValues({ ...values, [s.name]: e.currentTarget.value })}
              />
            )}
          </Field>
        ))}
      </div>
      <Wrong words={task.error} />
      {address && (
        <p class="address">
          Send every record here, as JSON: <code>{address}</code>
        </p>
      )}
      <div class="acts">
        <button class="press small" type="submit" disabled={task.busy}>
          {task.busy ? 'Trying to read' : 'Connect'}
        </button>
        {hidden > 0 && !more && (
          <button class="quiet in small" type="button" onClick={() => setMore(true)}>
            {hidden} more settings
          </button>
        )}
      </div>
    </form>
  );
}

function Flows({
  kinds,
  rows,
  c,
  chosen,
  onPick,
  onAdded,
}: {
  kinds: readonly Kind[];
  rows: readonly EndRow[];
  c: string;
  chosen: string;
  onPick: (f: { platform: string; id: string; name: string } | null) => void;
  onAdded: () => void;
}) {
  const [platform, setPlatform] = useState(rows[0]?.id ?? '');
  const [adding, setAdding] = useState<Kind | null>(null);
  const [find, setFind] = useState('');
  const list = useLoad(
    () =>
      platform
        ? get<readonly { id: string; name: string; active: boolean }[]>(
            `${c}/platforms/${platform}`,
          )
        : Promise.resolve([]),
    [platform],
  );
  const shown = (list.data ?? [])
    .filter((f) => f.name.toLowerCase().includes(find.toLowerCase()))
    .sort((a, b) => Number(b.active) - Number(a.active));
  return (
    <>
      <ul class="tiles">
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              aria-pressed={platform === r.id}
              onClick={() => setPlatform(r.id)}
            >
              <Machine kind="wheel" />
              <b>{r.name}</b>
              <span>{kinds.find((k) => k.id === r.kind)?.name}</span>
            </button>
          </li>
        ))}
        {kinds.map((k) => (
          <li key={k.id}>
            <button
              type="button"
              class="new"
              onClick={() => setAdding(adding?.id === k.id ? null : k)}
            >
              <Machine kind="wheel" />
              <b>{k.name}</b>
              <span>
                {k.tried === 'real' ? 'Connect a new one' : 'New. Not tried on a live account yet'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {adding && (
        <Add
          key={adding.id}
          kind={adding}
          path={`${c}/platforms`}
          onAdded={(r) => {
            setAdding(null);
            setPlatform(r.id);
            onAdded();
          }}
        />
      )}
      <Wrong words={list.error} />
      {platform && list.data && (
        <>
          {list.data.length > 8 && (
            <Field label="Find a flow">
              <input type="search" value={find} onInput={(e) => setFind(e.currentTarget.value)} />
            </Field>
          )}
          <ul class="flows">
            {shown.slice(0, 60).map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  aria-pressed={chosen === f.id}
                  onClick={() =>
                    onPick(chosen === f.id ? null : { platform, id: f.id, name: f.name })
                  }
                >
                  <b>{f.name}</b>
                  <span>{f.active ? 'active' : 'switched off'}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Accept({
  draft,
  noun,
  flowName,
  onSave,
  busy,
  error,
}: {
  draft: Draft;
  noun: { one: string; many: string };
  flowName: string;
  onSave: (p: Promise_, keep: string[], name: string) => Promise<void>;
  busy: boolean;
  error: string;
}) {
  const [promise, setPromise] = useState(draft.promise);
  const [name, setName] = useState(flowName);
  const [keep, setKeep] = useState<readonly string[]>([]);
  const [answered, setAnswered] = useState<readonly number[]>([]);
  const id = useMemo(() => draft.promise.to.find((d) => d.identity)?.identity?.from, [draft]);
  const offers = [...(id ? [id] : []), ...draft.keepable.filter((k) => k !== id)];
  const answer = (i: number, yes: boolean): void => {
    const q = draft.questions[i]!;
    if (yes && q.condition) setPromise((p) => ({ ...p, when: [...p.when, q.condition!] }));
    if (yes && q.fill)
      setPromise((p) => ({
        ...p,
        to: p.to.map((d) =>
          d.end === q.fill!.end ? { ...d, filled: [...d.filled, q.fill!.field] } : d,
        ),
      }));
    setAnswered([...answered, i]);
  };
  const least = Math.min(...draft.evidence.map((e) => e.confidence), 1);
  return (
    <>
      <p class="lead">
        Written from {count(draft.records)} {draft.records === 1 ? noun.one : noun.many} of the last
        three weeks. Touch a coloured word to see what it is based on, or to change it.
      </p>
      <Sentence promise={promise} evidence={draft.evidence} onChange={setPromise} />
      {draft.records < 10 && (
        <p class="note">That is very little to learn from. Check every part of it.</p>
      )}
      {least < 0.5 && draft.records >= 10 && (
        <p class="note">Some parts are only a guess. Their confidence is low.</p>
      )}
      {draft.questions.map((q, i) =>
        answered.includes(i) ? null : (
          <div class="doubt" key={i}>
            <h2>{q.words}</h2>
            <button class="press small" type="button" onClick={() => answer(i, true)}>
              Yes
            </button>
            <button class="quiet in small" type="button" onClick={() => answer(i, false)}>
              {q.condition ? 'No, they are lost' : 'No, it may be empty'}
            </button>
          </div>
        ),
      )}
      {offers.length > 0 && (
        <section class="keep">
          <h2>What may be readable?</h2>
          <p>
            Everything else is kept as a print that nobody can read. Readable fields let Nonefell
            say “7 of 7 came from the new form”.
          </p>
          <div class="chips">
            {offers.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={keep.includes(k)}
                onClick={() =>
                  setKeep(keep.includes(k) ? keep.filter((x) => x !== k) : [...keep, k])
                }
              >
                {tail(k)}
              </button>
            ))}
          </div>
        </section>
      )}
      <Field label="Name of this flow">
        <input value={name} maxLength={120} onInput={(e) => setName(e.currentTarget.value)} />
      </Field>
      <Wrong words={error} />
      <Foot
        words={busy ? 'Following the last two weeks' : 'From now on it looks every minute.'}
        ready={!busy && name.trim() !== ''}
        next={busy ? 'Following' : 'Follow every one'}
        onNext={() => void onSave(promise, [...keep], name)}
      />
    </>
  );
}
