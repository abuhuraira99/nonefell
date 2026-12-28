import { render } from 'preact';
import './styles/tokens.css';
import './styles/base.css';
import './styles/show.css';
import './styles/path.css';
import { Mark } from './show/Mark.tsx';
import { Show } from './show/Show.tsx';

function Home() {
  return (
    <>
      <header class="top">
        <a class="brand" href="/" aria-label="Nonefell, home">
          <Mark /> Nonefell
        </a>
        <nav aria-label="Pages">
          <a href="/check/">Check a workflow</a>
        </nav>
      </header>
      <main>
        <Show />
      </main>
    </>
  );
}
render(<Home />, document.getElementById('app')!);
