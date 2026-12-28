import { render } from 'preact';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/check.css';
import '../styles/app.css';
import { Mark } from '../show/Mark.tsx';
import { get } from './api.ts';
import { useLoad, Waiting, Wrong } from './kit.tsx';
import { Sheet, type ReportView } from './Report.tsx';

/** What a client sees behind the link: one month, and nothing else. */
function Shared() {
  const [client = '', token = '', month = ''] = location.hash.slice(1).split('/');
  const { data, error } = useLoad(() => get<ReportView>(`shared/${client}/${token}/${month}`), []);
  return (
    <>
      <header class="top">
        <span class="brand">
          {data?.agency || (
            <>
              <Mark /> Nonefell
            </>
          )}
        </span>
      </header>
      <main class="report">
        <header>
          <h1>{data?.client ?? 'Monthly report'}</h1>
        </header>
        <Wrong words={error} />
        {data ? (
          <div class="slate">
            <Sheet r={data} />
          </div>
        ) : (
          !error && <Waiting />
        )}
      </main>
    </>
  );
}
render(<Shared />, document.getElementById('app')!);
