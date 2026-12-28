import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  handover,
  handoverMarkdown,
  readFlow,
  xray,
  type Finding,
  type FlowMap,
  type Handover,
} from '@nonefell/flowmap';
import { Machine } from '../show/Goods.tsx';
import { Pick } from '../show/Pick.tsx';
import { count } from '../lib/words.ts';
import { chart } from './chart.ts';

const HOW: Record<Finding['likelihood'], string> = {
  likely: 'Likely',
  possible: 'Possible',
  'worth-knowing': 'Good to know',
};
const EXAMPLES = [
  { file: '/examples/orders-n8n.json', words: 'an n8n example' },
  { file: '/examples/leads-make.json', words: 'a Make example' },
] as const;

export function Check() {
  const [map, setMap] = useState<FlowMap | null>(null);
  const [wrong, setWrong] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const take = (text: string): void => {
    try {
      let file: unknown;
      try {
        file = JSON.parse(text);
      } catch {
        throw new Error(
          'This isn’t readable as JSON. Export the workflow as a file, or copy it from the editor.',
        );
      }
      setMap(readFlow(file));
      setWrong('');
      scrollTo(0, 0);
    } catch (e) {
      setWrong((e as Error).message);
    }
  };
  const open = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (file.size > 20_000_000)
      setWrong('This file is larger than 20 MB. A workflow is usually far smaller.');
    else take(await file.text());
  };
  useEffect(() => {
    const paste = (e: ClipboardEvent): void => {
      const text = e.clipboardData?.getData('text') ?? '';
      if (text.trim().startsWith('{') || text.trim().startsWith('[')) take(text);
    };
    addEventListener('paste', paste);
    return () => removeEventListener('paste', paste);
  }, []);

  if (map) return <Result map={map} onAgain={() => setMap(null)} />;
  return (
    <section class="check">
      <header>
        <h1>Where could this workflow lose something?</h1>
        <p>
          Drop in an exported n8n workflow or a Make blueprint. You see every place where a record
          can vanish while the run says success, and you get a handover page for it.
        </p>
      </header>
      <div
        class="drop"
        data-over={over}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void open(e.dataTransfer?.files[0]);
        }}
      >
        <div class="row-of" aria-hidden="true">
          {(['door', 'gate', 'printer', 'sheet', 'post'] as const).map((k) => (
            <Machine key={k} kind={k} />
          ))}
        </div>
        <h2>{over ? 'Let go' : 'Drop the file here'}</h2>
        <p>Or paste a workflow you copied in the n8n editor.</p>
        <div class="acts">
          <button class="press" type="button" onClick={() => input.current?.click()}>
            Choose a file
          </button>
          {EXAMPLES.map((e) => (
            <button
              key={e.file}
              class="quiet in"
              type="button"
              onClick={() =>
                void fetch(e.file)
                  .then((r) => r.text())
                  .then(take)
              }
            >
              Try {e.words}
            </button>
          ))}
        </div>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          class="hush"
          aria-label="Workflow file"
          tabIndex={-1}
          onChange={(e) => void open(e.currentTarget.files?.[0])}
        />
        {wrong && (
          <p class="wrong" role="alert">
            {wrong}
          </p>
        )}
        <p class="safe">The file stays in your browser. This page works without a connection.</p>
      </div>
    </section>
  );
}

export function Result({ map, onAgain }: { map: FlowMap; onAgain?: () => void }) {
  const findings = useMemo(() => xray(map), [map]);
  const page = useMemo(() => handover(map, findings), [map, findings]);
  const drawn = useMemo(() => chart(map, findings), [map, findings]);
  const [view, setView] = useState<'spots' | 'page'>('spots');
  const [seen, setSeen] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  // A flow a little too long for the window is drawn a little smaller. A much longer one scrolls.
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const e = strip.current;
    if (!e) return undefined;
    const look = (): void => setFit(Math.max(0.7, Math.min(1, e.clientWidth / drawn.width)));
    look();
    const watch = new ResizeObserver(look);
    watch.observe(e);
    return () => watch.disconnect();
  }, [drawn.width]);
  const name = new Map(map.steps.map((s) => [s.id, s.name]));
  const real = findings.filter((f) => f.likelihood !== 'worth-knowing').length;
  const show = (i: number): void => {
    setSeen(i);
    const spot = drawn.spots.find((s) => s.step.id === findings[i]!.step);
    if (spot && strip.current)
      strip.current.scrollTo({
        left: spot.x * fit - strip.current.clientWidth / 2,
        top: spot.y * fit - 220,
        behavior: 'smooth',
      });
  };
  const words =
    real === 0
      ? 'No way to lose something was found'
      : real === 1
        ? 'One place where something could fall'
        : `${count(real)} places where something could fall`;
  return (
    <section class="check result">
      <header>
        <div>
          <h1>{words}</h1>
          <p>
            {map.name}, {count(map.steps.length)} steps in {map.platform === 'n8n' ? 'n8n' : 'Make'}
            {findings.length > real &&
              `. And ${findings.length - real} ${findings.length - real === 1 ? 'thing that is' : 'things that are'} good to know`}
          </p>
        </div>
        {onAgain && (
          <button class="quiet" type="button" onClick={onAgain}>
            Another file
          </button>
        )}
      </header>
      <div
        class="strip"
        ref={strip}
        tabIndex={0}
        role="group"
        aria-label={`The workflow drawn as ${map.steps.length} steps. The list below says the same in words.`}
      >
        <div style={{ width: `${drawn.width}px`, height: `${drawn.height}px`, zoom: fit }}>
          <svg width={drawn.width} height={drawn.height} aria-hidden="true">
            {drawn.hops.map((h, i) => (
              <path key={i} class={h.kind} d={h.d} />
            ))}
            {drawn.hops.map((h, i) =>
              h.end ? <circle key={i} class="drop-end" cx={h.end[0]} cy={h.end[1]} r="8" /> : null,
            )}
          </svg>
          {drawn.spots.map((s) => (
            <button
              key={s.step.id}
              type="button"
              class="spot"
              tabIndex={-1}
              data-off={s.step.disabled}
              data-seen={seen !== null && findings[seen]!.step === s.step.id}
              style={{ left: `${s.x}px`, top: `${s.y}px` }}
              onClick={() =>
                s.findings[0] !== undefined &&
                (setView('spots'),
                show(s.findings[0]),
                document
                  .getElementById(`f${s.findings[0]}`)
                  ?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
              }
            >
              <Machine kind={s.machine} />
              <span>{s.step.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div class="slate">
        <Pick
          label="What to read"
          value={view}
          onPick={setView}
          choices={[
            { id: 'spots', words: 'Weak spots' },
            { id: 'page', words: 'Handover page' },
          ]}
        />
        {view === 'spots' ? (
          findings.length === 0 ? (
            <p class="clean">
              Every output leads somewhere, errors are seen, and answers are checked. A file can’t
              show everything, though: it doesn’t say what the data looks like.
            </p>
          ) : (
            <ol class="finds">
              {findings.map((f, i) => (
                <li
                  key={i}
                  id={`f${i}`}
                  data-how={f.likelihood}
                  data-seen={seen === i}
                  onPointerEnter={() => setSeen(i)}
                >
                  <button
                    type="button"
                    onClick={() => show(i)}
                    aria-label={`Show “${name.get(f.step)}” in the drawing`}
                  >
                    {name.get(f.step)}
                  </button>
                  <div>
                    <h2>{f.title}</h2>
                    <p>{f.what}</p>
                    <p class="fix">{f.fix}</p>
                  </div>
                  <div class="proof">
                    <b>{HOW[f.likelihood]}</b>
                    <code>{f.evidence}</code>
                  </div>
                </li>
              ))}
            </ol>
          )
        ) : (
          <Page page={page} />
        )}
      </div>
    </section>
  );
}

export function Page({ page }: { page: Handover }) {
  const [copied, setCopied] = useState(false);
  const text = handoverMarkdown(page);
  const save = (): void => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
    a.download = `${page.title.replace(/[^\w-]+/g, '-').toLowerCase() || 'workflow'}-handover.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5_000);
  };
  return (
    <article class="handover">
      <div class="acts">
        <button class="quiet in small" type="button" onClick={() => print()}>
          Print or save as PDF
        </button>
        <button class="quiet in small" type="button" onClick={save}>
          Download as text
        </button>
        <button
          class="quiet in small"
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2_500);
            })
          }
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <h2 class="big">{page.title}</h2>
      <p class="lead">{page.summary}</p>
      <h3>Step by step</h3>
      <ol class="by-step">
        {page.steps.map((s, i) => (
          <li key={i} data-off={s.off}>
            <b>{s.name}</b>
            <p>
              {s.branch && <em>{s.branch}: </em>}
              {s.words}.{s.off && ' Switched off.'}
            </p>
          </li>
        ))}
      </ol>
      {page.touches.length > 0 && (
        <>
          <h3>What it touches</h3>
          <dl class="pairs">
            {page.touches.map((t) => (
              <div key={t.app}>
                <dt>{t.app}</dt>
                <dd>
                  {t.how}, in {t.steps.map((s) => `“${s}”`).join(', ')}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {page.needs.length > 0 && (
        <>
          <h3>What it needs</h3>
          <dl class="pairs">
            {page.needs.map((n) => (
              <div key={n.what}>
                <dt>{n.what}</dt>
                <dd>{n.why}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {page.checks.length > 0 && (
        <>
          <h3>When something is wrong</h3>
          <dl class="pairs wide">
            {page.checks.map((c, i) => (
              <div key={i}>
                <dt>{c.when}</dt>
                <dd>
                  Look at “{c.step}”. {c.look}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {page.authorNotes.length > 0 && (
        <>
          <h3>Notes left by the author</h3>
          {page.authorNotes.map((n, i) => (
            <p key={i} class="left-note">
              {n}
            </p>
          ))}
        </>
      )}
    </article>
  );
}
