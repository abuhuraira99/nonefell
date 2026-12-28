import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Failed } from './api.ts';

/** Loads something, and says plainly when it can't. */
export function useLoad<T>(
  load: () => Promise<T>,
  on: readonly unknown[],
  everyMs = 0,
): { data: T | null; error: string; again: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const turn = useRef(0);
  const again = useCallback(() => {
    const mine = (turn.current += 1);
    load().then(
      (d) => {
        if (mine !== turn.current) return;
        setData(d);
        setError('');
      },
      (e: unknown) => {
        if (mine !== turn.current) return;
        if (e instanceof Failed && e.status === 401) location.hash = '#/';
        setError((e as Error).message);
      },
    );
  }, on);
  useEffect(() => {
    setData(null);
    again();
    if (everyMs === 0) return undefined;
    const t = setInterval(() => document.visibilityState === 'visible' && again(), everyMs);
    return () => clearInterval(t);
  }, [again]);
  return { data, error, again };
}

export function useTask(): {
  busy: boolean;
  error: string;
  run: (work: () => Promise<unknown>) => Promise<void>;
  clear: () => void;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, clear: () => setError('') };
}

export const go = (path: string): void => {
  location.hash = `#${path}`;
};

export function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: string | undefined;
  children: ComponentChildren;
}) {
  return (
    <label class="field">
      <span>{label}</span>
      {children}
      {help && <small>{help}</small>}
    </label>
  );
}

export const Wrong = ({ words }: { words: string }) =>
  words ? (
    <p class="wrong" role="alert">
      {words}
    </p>
  ) : null;

export const Waiting = ({ words = 'One moment' }: { words?: string }) => (
  <div class="waiting" role="status">
    <svg viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
      <path d="M6 36C10 6 30 6 34 30S58 6 62 30 86 6 90 30 110 8 114 36" pathLength="1" />
    </svg>
    {words}
  </div>
);

/** A heading that takes the focus when what was there before is gone. */
export function Arrived({ children }: { children: ComponentChildren }) {
  const e = useRef<HTMLHeadingElement>(null);
  useEffect(() => e.current?.focus({ preventScroll: true }), []);
  return (
    <h2 ref={e} tabIndex={-1}>
      {children}
    </h2>
  );
}

/** "3 minutes ago" */
export function since(t: number, now: number): string {
  const m = Math.round((now - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
