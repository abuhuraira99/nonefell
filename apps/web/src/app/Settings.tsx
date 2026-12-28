import { useState } from 'preact/hooks';
import { call, get, post, type Me, type SettingField } from './api.ts';
import { Field, useLoad, useTask, Wrong } from './kit.tsx';

interface Channels {
  readonly set: readonly {
    readonly kind: string;
    readonly settings: Record<string, string | boolean>;
  }[];
  readonly kinds: readonly {
    readonly id: string;
    readonly name: string;
    readonly tried: boolean;
    readonly settings: readonly SettingField[];
  }[];
  readonly beat: string | null;
}
interface PersonRow {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: string;
  readonly joined: number;
  readonly clients: readonly { readonly client: string; readonly may_send: number }[];
}

export function Settings({ me, onChanged }: { me: Me; onChanged: () => void }) {
  if (me.person.role !== 'owner') return <Wrong words="Only the owner can change these." />;
  return (
    <section class="settings">
      <header>
        <h1>Settings</h1>
      </header>
      <div class="slate">
        <Alerts me={me} onChanged={onChanged} />
        <People me={me} />
        <Beat />
        <Agency me={me} onChanged={onChanged} />
        <Clients me={me} onChanged={onChanged} />
      </div>
    </section>
  );
}

function Clients({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const task = useTask();
  return (
    <section>
      <h2>Clients</h2>
      <p>Each one has a database file of its own.</p>
      <ul class="rows">
        {me.clients.map((c) => (
          <li key={c.id}>
            <b>{c.name}</b>
            <span>{c.zone === me.clients[0]?.zone ? '' : c.zone}</span>
            {leaving === c.id ? (
              <form
                class="inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  void task
                    .run(() => call('DELETE', `clients/${c.id}`, { name: typed }))
                    .then(onChanged);
                }}
              >
                <input
                  aria-label={`Type ${c.name} to remove it`}
                  placeholder={c.name}
                  value={typed}
                  onInput={(e) => setTyped(e.currentTarget.value)}
                />
                <button class="press small" type="submit" disabled={typed !== c.name || task.busy}>
                  Remove for good
                </button>
              </form>
            ) : (
              <button class="plain" type="button" onClick={() => (setLeaving(c.id), setTyped(''))}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        class="line"
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            await post('clients', { name, zone });
            setName('');
            onChanged();
          });
        }}
      >
        <Field label="Name of a new client">
          <input
            value={name}
            required
            maxLength={80}
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </Field>
        <Field label="Time zone">
          <input
            value={zone}
            required
            list="zones"
            onInput={(e) => setZone(e.currentTarget.value)}
          />
        </Field>
        <datalist id="zones">
          {Intl.supportedValuesOf('timeZone').map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
        <button class="press small" type="submit" disabled={task.busy}>
          Add
        </button>
      </form>
      <Wrong words={task.error} />
    </section>
  );
}

function Alerts({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const { data, again, error } = useLoad(() => get<Channels>('channels'), []);
  const [open, setOpen] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [sent, setSent] = useState('');
  const task = useTask();
  return (
    <section>
      <h2>Alerts</h2>
      <p>
        One message for one incident, after the second look. It says what, how many, since when,
        why, and what to do. Send yourself a test before you rely on it.
      </p>
      <Wrong words={error} />
      <ul class="rows">
        {data?.kinds.map((k) => {
          const on = data.set.some((s) => s.kind === k.id);
          return (
            <li key={k.id}>
              <b>{k.name}</b>
              <span>{on ? 'On' : 'Off'}</span>
              <span class="acts">
                {on && (
                  <button
                    class="quiet in small"
                    type="button"
                    disabled={task.busy}
                    onClick={() =>
                      void task.run(async () => {
                        setSent('');
                        await post(`channels/${k.id}`);
                        setSent(k.id);
                      })
                    }
                  >
                    {sent === k.id ? 'Sent. Did it arrive?' : 'Send a test'}
                  </button>
                )}
                <button
                  class="quiet in small"
                  type="button"
                  aria-expanded={open === k.id}
                  onClick={() => (setOpen(open === k.id ? null : k.id), setValues({}))}
                >
                  {on ? 'Change' : 'Set up'}
                </button>
                {on && (
                  <button
                    class="quiet in small"
                    type="button"
                    onClick={() =>
                      void task
                        .run(() => call('PUT', 'channels', { kind: k.id, settings: null }))
                        .then(again)
                    }
                  >
                    Turn off
                  </button>
                )}
              </span>
              {open === k.id && (
                <form
                  class="add"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void task.run(async () => {
                      await call('PUT', 'channels', { kind: k.id, settings: values });
                      setOpen(null);
                      again();
                      onChanged();
                    });
                  }}
                >
                  <div class="fields">
                    {k.settings.map((s) => (
                      <Field key={s.name} label={s.label}>
                        <input
                          type={s.secret ? 'password' : 'text'}
                          autocomplete="off"
                          required={s.name !== 'user' && s.name !== 'password'}
                          placeholder={s.example}
                          onInput={(e) => setValues({ ...values, [s.name]: e.currentTarget.value })}
                        />
                      </Field>
                    ))}
                  </div>
                  <button class="press small" type="submit" disabled={task.busy}>
                    Save
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {data && data.set.length > 0 && me.clients.length > 1 && (
        <Care me={me} set={data.kinds.filter((k) => data.set.some((x) => x.kind === k.id))} />
      )}
      <Wrong words={task.error} />
    </section>
  );
}

interface CareRow {
  readonly client: string;
  readonly muted: boolean;
  readonly ways: Readonly<Record<string, string>>;
}

/** One client may belong to another technician, or to nobody for a week. */
function Care({
  me,
  set,
}: {
  me: Me;
  set: readonly { readonly id: string; readonly name: string }[];
}) {
  const { data, again } = useLoad(() => get<readonly CareRow[]>('care'), []);
  const [open, setOpen] = useState<string | null>(null);
  const [ways, setWays] = useState<Record<string, string>>({});
  const task = useTask();
  const save = (client: string, muted: boolean, w: Record<string, string>): void =>
    void task
      .run(() => call('PUT', 'care', { client, muted, ways: w }))
      .then(() => (setOpen(null), again()));
  return (
    <>
      <h3>Who hears about which client</h3>
      <ul class="rows">
        {data?.map((c) => {
          const own = Object.keys(c.ways).length;
          return (
            <li key={c.client}>
              <b>{me.clients.find((x) => x.id === c.client)?.name}</b>
              <span>{c.muted ? 'Muted' : own > 0 ? 'Somebody else' : 'As above'}</span>
              <span class="acts">
                <button
                  class="plain"
                  type="button"
                  disabled={task.busy}
                  onClick={() => save(c.client, !c.muted, {})}
                >
                  {c.muted ? 'Unmute' : 'Mute'}
                </button>
                <button
                  class="plain"
                  type="button"
                  aria-expanded={open === c.client}
                  onClick={() => (
                    setOpen(open === c.client ? null : c.client),
                    setWays({ ...c.ways })
                  )}
                >
                  Change
                </button>
              </span>
              {open === c.client && (
                <form
                  class="add"
                  onSubmit={(e) => {
                    e.preventDefault();
                    save(c.client, c.muted, ways);
                  }}
                >
                  <div class="fields">
                    {set.map((k) => (
                      <Field
                        key={k.id}
                        label={`${k.name}: send to`}
                        help="Leave it empty to use the usual one"
                      >
                        <input
                          value={ways[k.id] === 'set' ? '' : (ways[k.id] ?? '')}
                          placeholder={ways[k.id] === 'set' ? 'One is set' : ''}
                          onInput={(e) => setWays({ ...ways, [k.id]: e.currentTarget.value })}
                        />
                      </Field>
                    ))}
                  </div>
                  <button class="press small" type="submit" disabled={task.busy}>
                    Save
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <Wrong words={task.error} />
    </>
  );
}

function Agency({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [name, setName] = useState(me.agency);
  const task = useTask();
  return (
    <section>
      <h2>Your name on the reports</h2>
      <p>Clients read it at the top and at the end of their month.</p>
      <form
        class="line"
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(() => call('PUT', 'agency', { name })).then(onChanged);
        }}
      >
        <Field label="Name of your agency">
          <input value={name} maxLength={80} onInput={(e) => setName(e.currentTarget.value)} />
        </Field>
        <button class="press small" type="submit" disabled={task.busy || name === me.agency}>
          {name === me.agency && name !== '' ? 'Saved' : 'Save'}
        </button>
      </form>
      <Wrong words={task.error} />
    </section>
  );
}

function Beat() {
  const { data, again } = useLoad(() => get<Channels>('channels'), []);
  const [url, setUrl] = useState('');
  const task = useTask();
  return (
    <section>
      <h2>If Nonefell itself stops</h2>
      <p>
        It calls this address after every finished round. A service such as Healthchecks.io tells
        you when the calls stop. {data?.beat ? 'It is set.' : 'Nothing is set yet.'}
      </p>
      <form
        class="line"
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            await call('PUT', 'beat', { url });
            setUrl('');
            again();
          });
        }}
      >
        <Field label="Address to call">
          <input
            type="url"
            value={url}
            placeholder="https://hc-ping.com/…"
            onInput={(e) => setUrl(e.currentTarget.value)}
          />
        </Field>
        <button class="press small" type="submit" disabled={task.busy}>
          {url || !data?.beat ? 'Save' : 'Remove'}
        </button>
      </form>
      <Wrong words={task.error} />
    </section>
  );
}

/** For each client: not at all, look, or look and put back. One press goes to the next. */
function Rights({
  me,
  reader,
  value,
  onChange,
}: {
  me: Me;
  reader: boolean;
  value: Readonly<Record<string, 0 | 1>>;
  onChange: (v: Record<string, 0 | 1>) => void;
}) {
  const all = (to: 0 | 1 | null): void =>
    onChange(to === null ? {} : Object.fromEntries(me.clients.map((c) => [c.id, to])));
  return (
    <>
      <div class="acts">
        <button class="plain" type="button" onClick={() => all(0)}>
          All clients
        </button>
        {!reader && (
          <button class="plain" type="button" onClick={() => all(1)}>
            All, and put back
          </button>
        )}
        <button class="plain" type="button" onClick={() => all(null)}>
          None
        </button>
      </div>
      <div class="chips" role="group" aria-label="For which clients">
        {me.clients.map((c) => {
          const now = value[c.id];
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={now !== undefined}
              onClick={() => {
                const next = { ...value };
                if (now === undefined) next[c.id] = 0;
                else if (now === 0 && !reader) next[c.id] = 1;
                else delete next[c.id];
                onChange(next);
              }}
            >
              {c.name}
              {now === 1 && ', may put back'}
            </button>
          );
        })}
      </div>
    </>
  );
}

const rights = (v: Readonly<Record<string, 0 | 1>>): { clients: string[]; sends: string[] } => ({
  clients: Object.keys(v),
  sends: Object.keys(v).filter((k) => v[k] === 1),
});

function People({ me }: { me: Me }) {
  const { data, again } = useLoad(() => get<readonly PersonRow[]>('people'), []);
  const [form, setForm] = useState({ name: '', email: '', role: 'member' });
  const [may, setMay] = useState<Record<string, 0 | 1>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [theirs, setTheirs] = useState<Record<string, 0 | 1>>({});
  const [link, setLink] = useState('');
  const task = useTask();
  const tells = (p: PersonRow): string => {
    if (p.role === 'owner') return 'Owner';
    const n = p.clients.length;
    const sends = p.clients.filter((c) => c.may_send).length;
    const of = n === me.clients.length ? 'all clients' : `${n} ${n === 1 ? 'client' : 'clients'}`;
    return p.role === 'reader'
      ? `Reads the monthly report of ${of}`
      : `Looks at ${of}${sends > 0 ? `, puts records back for ${sends === n ? 'all of them' : sends}` : ''}`;
  };
  return (
    <section>
      <h2>People</h2>
      <ul class="rows">
        {data?.map((p) => (
          <li key={p.id}>
            <b>{p.name}</b>
            <span>
              {tells(p)}
              {p.joined ? '' : ', invited'}
            </span>
            {p.role !== 'owner' && (
              <span class="acts">
                <button
                  class="plain"
                  type="button"
                  aria-expanded={open === p.id}
                  onClick={() => (
                    setOpen(open === p.id ? null : p.id),
                    setTheirs(
                      Object.fromEntries(p.clients.map((c) => [c.client, c.may_send ? 1 : 0])),
                    )
                  )}
                >
                  Change
                </button>
                <button
                  class="plain"
                  type="button"
                  onClick={() =>
                    confirm(`Remove ${p.name}? They are signed out at once.`) &&
                    void task.run(() => call('DELETE', `people/${p.id}`)).then(again)
                  }
                >
                  Remove
                </button>
              </span>
            )}
            {open === p.id && (
              <form
                class="add"
                onSubmit={(e) => {
                  e.preventDefault();
                  void task
                    .run(() => call('PATCH', `people/${p.id}`, rights(theirs)))
                    .then(() => (setOpen(null), again()));
                }}
              >
                <Rights me={me} reader={p.role === 'reader'} value={theirs} onChange={setTheirs} />
                <button class="press small" type="submit" disabled={task.busy}>
                  Save
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <form
        class="add"
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            setLink((await post<{ link: string }>('people', { ...form, ...rights(may) })).link);
            again();
          });
        }}
      >
        <h3>Invite somebody</h3>
        <div class="fields">
          <Field label="Name">
            <input
              required
              value={form.name}
              onInput={(e) => setForm({ ...form, name: e.currentTarget.value })}
            />
          </Field>
          <Field label="Email">
            <input
              type="email"
              required
              value={form.email}
              onInput={(e) => setForm({ ...form, email: e.currentTarget.value })}
            />
          </Field>
          <Field label="What may they do?">
            <select
              value={form.role}
              onChange={(e) => {
                setForm({ ...form, role: e.currentTarget.value });
                if (e.currentTarget.value === 'reader')
                  setMay(Object.fromEntries(Object.keys(may).map((k) => [k, 0])));
              }}
            >
              <option value="reader">Read the monthly report</option>
              <option value="member">Look after flows</option>
            </select>
          </Field>
        </div>
        <p>
          {form.role === 'reader'
            ? 'Press the clients whose report they may read.'
            : 'Press a client once so that they can look, and twice so that they can also put records back.'}
        </p>
        <Rights me={me} reader={form.role === 'reader'} value={may} onChange={setMay} />
        <button
          class="press small"
          type="submit"
          disabled={task.busy || Object.keys(may).length === 0}
        >
          Make an invitation
        </button>
      </form>
      {link && (
        <p class="address">
          Send this to them. It works once, for a week: <code>{link}</code>
        </p>
      )}
      <Wrong words={task.error} />
    </section>
  );
}
