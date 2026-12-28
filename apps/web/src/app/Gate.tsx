import { useEffect, useState } from 'preact/hooks';
import { Machine } from '../show/Goods.tsx';
import { Failed, get, post } from './api.ts';
import { Field, useTask, Waiting, Wrong } from './kit.tsx';

/** The way in: the first visit, a sign-in, or an invitation. */
export function Gate({ invite, onIn }: { invite?: string | undefined; onIn: () => void }) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [none, setNone] = useState(false);
  const [f, setF] = useState({ code: '', name: '', email: '', password: '' });
  const task = useTask();
  useEffect(() => {
    get<{ ready: boolean }>('state').then(
      (s) => setReady(s.ready),
      (e: unknown) => setNone(e instanceof Failed),
    );
  }, []);
  const set = (k: keyof typeof f) => (e: { currentTarget: HTMLInputElement }) =>
    setF({ ...f, [k]: e.currentTarget.value });
  if (none)
    return (
      <Card title="The control room runs on your own machine">
        <p>
          It holds the keys to your systems, so there is no public copy of it. With Node 24 it takes
          two commands, and a demo with invented shops comes with it.
        </p>
        <pre>
          <code>
            {
              'git clone https://github.com/abuhuraira99/nonefell\ncd nonefell && npm install && npm run demo'
            }
          </code>
        </pre>
        <a class="press" href="/">
          Back to the first page
        </a>
      </Card>
    );
  if (ready === null) return <Waiting />;
  const mode = invite ? 'join' : ready ? 'login' : 'setup';
  return (
    <Card title={{ join: 'Choose a password', login: 'Sign in', setup: 'The first visit' }[mode]}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            await post(mode, mode === 'join' ? { token: invite, password: f.password } : f);
            location.hash = '#/';
            onIn();
          });
        }}
      >
        {mode === 'setup' && (
          <>
            <Field label="Code from the terminal">
              <input required autocomplete="off" value={f.code} onInput={set('code')} />
            </Field>
            <Field label="Your name">
              <input required autocomplete="name" value={f.name} onInput={set('name')} />
            </Field>
          </>
        )}
        {mode !== 'join' && (
          <Field label="Email">
            <input
              type="email"
              required
              autocomplete="username"
              value={f.email}
              onInput={set('email')}
            />
          </Field>
        )}
        <Field label="Password" help={mode === 'login' ? undefined : 'At least 12 characters'}>
          <input
            type="password"
            required
            minLength={mode === 'login' ? 1 : 12}
            autocomplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={f.password}
            onInput={set('password')}
          />
        </Field>
        <Wrong words={task.error} />
        <button class="press" type="submit" disabled={task.busy}>
          {task.busy ? 'One moment' : { join: 'Join', login: 'Sign in', setup: 'Begin' }[mode]}
        </button>
      </form>
    </Card>
  );
}

const Card = ({ title, children }: { title: string; children: preact.ComponentChildren }) => (
  <section class="gate-page">
    <Machine kind="gate" />
    <div class="slate">
      <h1>{title}</h1>
      {children}
    </div>
  </section>
);
