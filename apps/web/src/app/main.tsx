import { render } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/show.css';
import '../styles/path.css';
import '../styles/check.css';
import '../styles/app.css';
import { Result } from '../check/Check.tsx';
import { Mark } from '../show/Mark.tsx';
import { Failed, get, post, type Me } from './api.ts';
import { Connect } from './Connect.tsx';
import { Desk } from './Desk.tsx';
import { Flow } from './Flow.tsx';
import { Gate } from './Gate.tsx';
import { Incident } from './Incident.tsx';
import { Record_ } from './Record.tsx';
import { Report } from './Report.tsx';
import { Settings } from './Settings.tsx';
import { useLoad, Waiting, Wrong } from './kit.tsx';
import { Reports } from './Reports.tsx';
import type { FlowMap } from '@nonefell/flowmap';

const parts = (): string[] =>
  location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);

function App() {
  const [path, setPath] = useState(parts);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    get<Me>('me').then(setMe, (e: unknown) => {
      setMe(null);
      if (e instanceof Failed && e.status !== 401 && e.status > 0) setError(e.message);
    });
  }, []);
  useEffect(() => {
    load();
    const on = (): void => {
      setPath(parts());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  if (me === undefined) return <Waiting />;
  if (!me) {
    return (
      <>
        <Bar me={null} />
        <main>
          <Wrong words={error} />
          <Gate invite={path[0] === 'join' ? path[1] : undefined} onIn={load} />
        </main>
      </>
    );
  }
  const [area, client = '', what, flow = '', kind, item = ''] = path;
  const own = me.clients.find((c) => c.id === client);
  let page = <Desk me={me} />;
  if (me.person.role === 'reader')
    page = me.clients[0] ? (
      <Report client={own?.id ?? me.clients[0].id} reader />
    ) : (
      <Wrong words="No client was given to you yet." />
    );
  else if (area === 'reports') page = <Reports me={me} />;
  else if (area === 'settings') page = <Settings me={me} onChanged={load} />;
  else if (area === 'c' && own) {
    if (what === 'connect') page = <Connect me={me} client={client} />;
    else if (what === 'report') page = <Report client={client} />;
    else if (what === 'f' && kind === 'i')
      page = (
        <Incident
          client={client}
          flow={flow}
          id={item}
          name={own.name}
          maySend={own.may_send === 1}
        />
      );
    else if (what === 'f' && kind === 'r')
      page = <Record_ name={own.name} client={client} flow={flow} id={item} />;
    else if (what === 'f' && kind === 'check') page = <Weak client={client} flow={flow} />;
    else if (what === 'f') page = <Flow key={flow} client={client} name={own.name} id={flow} />;
  } else if (area === 'c') page = <Wrong words="There is no such client." />;
  return (
    <>
      <Bar me={me} here={area ?? ''} onOut={() => void post('logout').finally(() => setMe(null))} />
      <main>{page}</main>
    </>
  );
}

function Weak({ client, flow }: { client: string; flow: string }) {
  const { data, error } = useLoad(
    () => get<{ map: FlowMap }>(`c/${client}/flows/${flow}/map`),
    [flow],
  );
  if (error) return <Wrong words={error} />;
  return data ? <Result map={data.map} /> : <Waiting />;
}

function Bar({ me, here, onOut }: { me: Me | null; here?: string; onOut?: () => void }) {
  return (
    <header class="top">
      <a
        class="brand"
        href={me ? '#/' : '/'}
        aria-label={me ? 'Nonefell, all flows' : 'Nonefell, first page'}
      >
        <Mark /> Nonefell
      </a>
      {me && (
        <nav aria-label="Control room">
          {me.person.role !== 'reader' && (
            <a href="#/" aria-current={here === '' ? 'page' : undefined}>
              All flows
            </a>
          )}
          {me.person.role !== 'reader' && (
            <a href="#/reports" aria-current={here === 'reports' ? 'page' : undefined}>
              Reports
            </a>
          )}
          {me.person.role === 'owner' && (
            <a href="#/settings" aria-current={here === 'settings' ? 'page' : undefined}>
              Settings
            </a>
          )}
          <a
            href="#/"
            onClick={(e) => {
              e.preventDefault();
              onOut?.();
            }}
          >
            Sign out
          </a>
        </nav>
      )}
    </header>
  );
}

render(<App />, document.getElementById('app')!);
