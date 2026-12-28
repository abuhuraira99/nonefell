import { Mark } from '../show/Mark.tsx';

const PAGES = [
  { id: 'check', href: '/check/', words: 'Check a workflow' },
  { id: 'how', href: '/how/', words: 'How it works' },
  { id: 'app', href: '/app/', words: 'Open the control room' },
] as const;

export const Top = ({ here }: { here?: (typeof PAGES)[number]['id'] }) => (
  <header class="top">
    <a class="brand" href="/" aria-label="Nonefell, first page">
      <Mark /> Nonefell
    </a>
    <nav aria-label="Pages">
      {PAGES.map((p) => (
        <a key={p.id} href={p.href} aria-current={p.id === here ? 'page' : undefined}>
          {p.words}
        </a>
      ))}
    </nav>
  </header>
);
