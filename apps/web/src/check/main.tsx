import { render } from 'preact';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/check.css';
import { Top } from '../lib/Top.tsx';
import { Check } from './Check.tsx';

render(
  <>
    <Top here="check" />
    <main>
      <Check />
    </main>
  </>,
  document.getElementById('app')!,
);
