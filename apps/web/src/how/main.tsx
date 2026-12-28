import { render } from 'preact';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/check.css';
import '../styles/app.css';
import '../styles/how.css';
import { Top } from '../lib/Top.tsx';
import { How } from './How.tsx';

render(
  <>
    <Top here="how" />
    <main>
      <How />
    </main>
  </>,
  document.getElementById('app')!,
);
