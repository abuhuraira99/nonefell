import { render } from 'preact';
import './styles/tokens.css';
import './styles/base.css';
import './styles/show.css';
import './styles/path.css';
import { Top } from './lib/Top.tsx';
import { Show } from './show/Show.tsx';

function Home() {
  return (
    <>
      <Top />
      <main>
        <Show />
      </main>
    </>
  );
}
render(<Home />, document.getElementById('app')!);
