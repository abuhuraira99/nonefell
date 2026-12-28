import { Mark } from '../show/Mark.tsx';

const PAGES = [
  { id: 'check', href: '/check/', words: 'Check a workflow', short: 'Check' },
  { id: 'how', href: '/how/', words: 'How it works', short: 'How' },
  { id: 'app', href: '/app/', words: 'Open the control room', short: 'Open' },
] as const;

export const Top = ({ here }: { here?: (typeof PAGES)[number]['id'] }) => (
  <header class="top">
    <a class="brand" href="/" aria-label="Nonefell, first page">
      <Mark /> Nonefell
    </a>
    <nav aria-label="Pages">
      {PAGES.map((p) => (
        <a
          key={p.id}
          href={p.href}
          aria-label={p.words}
          aria-current={p.id === here ? 'page' : undefined}
        >
          <span class="wide">{p.words}</span>
          <span class="short" aria-hidden="true">
            {p.short}
          </span>
        </a>
      ))}
    </nav>
  </header>
);
