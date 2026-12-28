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
        <Clients me={me} onChanged={onChanged} />
        <Alerts />
        <Beat />
        <People me={me} />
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
            <span>{c.zone}</span>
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
              <button
                class="quiet in small"
                type="button"
                onClick={() => (setLeaving(c.id), setTyped(''))}
              >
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

function Alerts() {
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
        why, and what to do. None of these has been sent to a real inbox by us yet, so send yourself
        a test.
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

function People({ me }: { me: Me }) {
  const { data, again } = useLoad(() => get<readonly PersonRow[]>('people'), []);
  const [form, setForm] = useState({
    name: '',
    email: '',
    role: 'member',
    maySend: false,
    clients: [] as string[],
  });
  const [link, setLink] = useState('');
  const task = useTask();
  return (
    <section>
      <h2>People</h2>
      <ul class="rows">
        {data?.map((p) => (
          <li key={p.id}>
            <b>{p.name}</b>
            <span>
              {p.role === 'owner'
                ? 'Owner'
                : p.role === 'reader'
                  ? 'Reads the monthly report'
                  : p.clients.some((c) => c.may_send)
                    ? 'Looks, and puts records back'
                    : 'Looks'}
              {p.joined ? '' : ', invited'}
            </span>
            {p.role !== 'owner' && (
              <button
                class="quiet in small"
                type="button"
                onClick={() => void task.run(() => call('DELETE', `people/${p.id}`)).then(again)}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        class="add"
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            setLink((await post<{ link: string }>('people', form)).link);
            again();
          });
        }}
      >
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
              value={form.maySend ? 'send' : form.role}
              onChange={(e) =>
                setForm({
                  ...form,
                  role: e.currentTarget.value === 'reader' ? 'reader' : 'member',
                  maySend: e.currentTarget.value === 'send',
                })
              }
            >
              <option value="reader">Read the monthly report</option>
              <option value="member">Look at everything</option>
              <option value="send">Look, and put records back</option>
            </select>
          </Field>
        </div>
        <div class="chips" role="group" aria-label="For which clients">
          {me.clients.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={form.clients.includes(c.id)}
              onClick={() =>
                setForm({
                  ...form,
                  clients: form.clients.includes(c.id)
                    ? form.clients.filter((x) => x !== c.id)
                    : [...form.clients, c.id],
                })
              }
            >
              {c.name}
            </button>
          ))}
        </div>
        <button class="press small" type="submit" disabled={task.busy || form.clients.length === 0}>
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
