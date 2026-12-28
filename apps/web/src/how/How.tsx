import { useEffect, useState } from 'preact/hooks';
import type { Promise_, Shared } from '@nonefell/engine';
import { Dots } from '../app/Dots.tsx';
import { Homeward } from '../app/Homeward.tsx';
import { Sentence } from '../app/PromiseLine.tsx';
import { Walk } from '../app/Walk.tsx';
import { Machine, type MachineKind } from '../show/Goods.tsx';
import figures from './figures.json';

const WAY = [
  { id: 'a', name: 'New order', app: 'Webhook', action: '' },
  { id: 'b', name: 'Has email', app: 'Condition', action: '' },
  { id: 'c', name: 'Make invoice', app: 'HTTP', action: '' },
  { id: 'd', name: 'Add to sheet', app: 'Google Sheets', action: '' },
  { id: 'e', name: 'Send receipt', app: 'Mail', action: '' },
];
const PROMISE: Promise_ = {
  noun: { one: 'order', many: 'orders' },
  when: [{ field: 'status', op: 'is', value: 'paid', words: 'paid' }],
  to: [
    { end: 'invoice', noun: { one: 'invoice', many: 'invoices' }, count: 1, same: [], filled: [] },
    { end: 'row', noun: { one: 'row', many: 'rows' }, count: 1, same: [], filled: [] },
    {
      end: 'mail',
      noun: { one: 'email', many: 'emails' },
      count: 1,
      same: [
        { from: 'total', to: 'total' },
        { from: 'email', to: 'to' },
      ],
      filled: [],
    },
  ],
  withinMs: 600_000,
  graceMs: 60_000,
} as unknown as Promise_;
const RENAMED = {
  kind: 'renamed',
  field: 'email',
  now: 'contact_email',
  lost: 7,
  lostOf: 7,
  landed: 0,
  landedOf: 193,
  chance: 0,
  words: '7 of 7 lost orders have “contact_email” instead of “email”. None of the others do.',
} as Shared & { words: string };

/** Falls, waits, goes home, and falls again. It stands still for those who asked for that. */
function Loop() {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(
      () => document.visibilityState === 'visible' && setT((x) => (x + 1) % 22),
      520,
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <Homeward
      way={WAY}
      step="b"
      noun="order"
      list={Array.from({ length: 7 }, (_, i) => ({
        id: String(i),
        label: '',
        far: Math.max(0, Math.min(3, t - 3 - i)) / 3,
        trouble: false,
      }))}
    />
  );
}

/** Two lists, and a thread between each pair. One thread finds nobody. */
function BothEnds() {
  const left = ['#5706', '#5707', '#5708', '#5709'];
  const y = (i: number): number => 40 + i * 46;
  return (
    <svg
      class="both"
      viewBox="0 0 460 230"
      role="img"
      aria-label="Four orders in the shop, three invoices in the ledger. Order 5708 has none."
    >
      <rect x="0" y="4" width="150" height="218" rx="30" />
      <rect x="310" y="4" width="150" height="218" rx="30" />
      {left.map((n, i) =>
        i === 2 ? (
          <g key={n}>
            <path
              class="fell"
              d={`M130 ${y(i)}C190 ${y(i) - 26} 226 ${y(i) - 8} 226 ${y(i) + 38}`}
            />
            <circle class="gone" cx="226" cy={y(i) + 46} r="10" />
            <text x="24" y={y(i) + 6}>
              {n}
            </text>
          </g>
        ) : (
          <g key={n}>
            <path d={`M130 ${y(i)}C190 ${y(i) - 30} 270 ${y(i) - 30} 330 ${y(i)}`} />
            <circle cx="130" cy={y(i)} r="6" />
            <circle cx="330" cy={y(i)} r="6" />
            <text x="24" y={y(i) + 6}>
              {n}
            </text>
            <text x="352" y={y(i) + 6}>
              {n}
            </text>
          </g>
        ),
      )}
    </svg>
  );
}

const ROWS = [
  { words: 'Nonefell noticed', n: figures.noticed, own: true },
  { words: 'It named the right step', n: figures.step, own: true },
  { words: 'It named the right cause', n: figures.cause, own: true },
  { words: 'n8n’s own error workflow', n: figures.n8n, own: false },
  { words: 'A “did it run?” ping', n: figures.ping, own: false },
  { words: 'A fixed limit on the number of runs', n: figures.volume, own: false },
];

const READS: readonly { how: string; list: readonly { name: string; kind: MachineKind }[] }[] = [
  {
    how: 'Tested against the real thing',
    list: [
      { name: 'n8n 2.49', kind: 'wheel' },
      { name: 'Any JSON address', kind: 'box' },
      { name: 'Postgres, embedded', kind: 'drawer' },
      { name: 'A file or an inbox', kind: 'post' },
      { name: 'Google Sheets', kind: 'sheet' },
      { name: 'HubSpot', kind: 'drawer' },
      { name: 'Shopify, reading', kind: 'door' },
    ],
  },
  {
    how: 'Built from the documentation, and not tried on a live account yet',
    list: [
      { name: 'Make', kind: 'wheel' },
      { name: 'Airtable', kind: 'sheet' },
    ],
  },
];

export function How() {
  const [promise, setPromise] = useState(PROMISE);
  return (
    <article class="how-page">
      <header>
        <h1>A run can succeed and still lose an order</h1>
        <p>
          A filter lets nothing through, a service answers “OK” with an error inside, a lookup finds
          nobody. The flow ends early and the log says success. Nonefell reads what came in and what
          arrived, so it notices the one that is missing.
        </p>
      </header>
      <div class="slate scene">
        <Loop />
      </div>
      <div class="slate rows-of">
        <section>
          <BothEnds />
          <div>
            <h2>It reads both ends</h2>
            <p>
              Every minute it asks the shop what came in and asks the ledger, the sheet and the mail
              log what arrived. An order without an invoice is lost, whatever the run log says.
            </p>
          </div>
        </section>
        <section>
          <div class="promise">
            <Sentence promise={promise} onChange={setPromise} />
          </div>
          <div>
            <h2>You agree on one sentence</h2>
            <p>
              It drafts this from three weeks of your own records, with the evidence for each part.
              Touch a word to change it. You accept the sentence before anything is followed.
            </p>
          </div>
        </section>
        <section>
          <div class="place">
            <Walk way={WAY} step="b" fallen={6} noun="order" />
          </div>
          <div>
            <h2>It walks the way of each lost one</h2>
            <p>
              The run log remembers which item came from which. Nonefell follows that from step to
              step until the trail ends, and there it stopped.
            </p>
          </div>
        </section>
        <section>
          <Dots s={RENAMED} many="orders" />
          <div>
            <h2>It asks what the lost ones share</h2>
            <p>
              All seven say “contact_email” where the others say “email”. If somebody edited the
              flow just before the first one fell, that edit is shown with its before and after.
            </p>
          </div>
        </section>
        <section>
          <ul class="once">
            <li>
              <Machine kind="printer" />
              <b>Invoice</b>
              <span>is there, so it is left alone</span>
            </li>
            <li>
              <Machine kind="sheet" />
              <b>Row</b>
              <span>is there, so it is left alone</span>
            </li>
            <li data-made="true">
              <Machine kind="post" />
              <b>Email</b>
              <span>was missing, and is made once</span>
            </li>
          </ul>
          <div>
            <h2>It puts back what is missing, once</h2>
            <p>
              You see every message before it leaves. It looks again right before sending, writes
              down what it is about to do, and reads the result at the far end. When nobody can say
              whether something was made, it stops and asks you.
            </p>
          </div>
        </section>
      </div>
      <header>
        <h2>What was measured</h2>
        <p>
          Fifteen failures in a real n8n, designed separately and sealed until the engine was
          finished. In each of them every run said success. This is the first score, taken before
          the engine’s author had read them.
        </p>
      </header>
      <div class="slate">
        <table class="score">
          <caption class="hush">Out of 15 sealed failures</caption>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.words} data-own={r.own}>
                <th scope="row">{r.words}</th>
                <td>
                  <span class="dots" aria-hidden="true">
                    {Array.from({ length: figures.cases }, (_, i) => (
                      <i key={i} data-has={i < r.n} />
                    ))}
                  </span>
                </td>
                <td>
                  <b>{r.n}</b> of {figures.cases}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div class="plainly">
          <p>
            Noticing works. Naming the cause of a failure it has never met worked 7 times out of 15,
            and that is the weakest part of Nonefell. One failure was missed completely: the orders
            came 15 seconds late, and the promise allowed a minute.
          </p>
          <p>
            The other three alarms watch runs, and here no run failed. Keep n8n’s error workflow for
            the runs that do fail. It tells you within a second, where Nonefell waits until the
            promised time is over.
          </p>
        </div>
        <dl class="counts">
          <div>
            <dt>healthy records, and none reported by mistake</dt>
            <dd>{figures.healthy.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>
              orders put back in a simulation that kept cutting the power, and none made twice
            </dt>
            <dd>{figures.putBack.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>things in that simulation it left to a person, because nobody could say</dt>
            <dd>{figures.toPerson.toLocaleString('en-US')}</dd>
          </div>
        </dl>
      </div>
      <header>
        <h2>What it can read</h2>
        <p>Zapier has no run log that can be read. There you see what is missing, and not where.</p>
      </header>
      <div class="slate">
        {READS.map((r, i) => (
          <section class="reads" key={r.how}>
            <h3>{r.how}</h3>
            <ul class="tiles">
              {r.list.map((x) => (
                <li key={x.name} data-real={i === 0}>
                  <Machine kind={x.kind} />
                  <b>{x.name}</b>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div class="pair-of">
        <div class="slate">
          <h2>What it keeps</h2>
          <p>
            Prints. An email address becomes a short code, made with a key that stays on your
            server. That is enough to see that two values are the same, and nobody can read it back.
            You choose which fields stay readable.
          </p>
          <p class="turned" aria-label="An email address becomes a print">
            <span>sofia@example.com</span>
            <span>k7Qw2nB9</span>
          </p>
          <p>
            Reading and sending need separate keys. Without the second key it can’t change anything.
          </p>
        </div>
        <div class="slate">
          <h2>Run it yourself</h2>
          <p>
            It is open source and runs on one small computer with Node 24. No account, no Docker.
            The demo has invented shops, and one of them has just lost seven orders.
          </p>
          <pre>
            <code>
              {
                'git clone https://github.com/abuhuraira99/nonefell\ncd nonefell\nnpm install\nnpm run demo'
              }
            </code>
          </pre>
        </div>
      </div>
      <footer>
        <p>
          Made by Abu Huraira. Free software under the AGPL 3.0. n8n, Make, Zapier, Google Sheets,
          HubSpot, Shopify and Airtable are trademarks of their owners. The names say what Nonefell
          reads, and none of these companies is behind it.
        </p>
      </footer>
    </article>
  );
}
