import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

/** The first page needs the engine at once. Named in the page, it is fetched beside the script and not after it. */
const engineEarly = (): Plugin => ({
  name: 'engine-early',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { filename, bundle }) => {
      const engine = Object.keys(bundle ?? {}).find((f) => f.includes('engine.worker'));
      if (!engine || !/web.index\.html$/.test(filename)) return html;
      return html.replace(
        '</title>',
        `</title>\n    <link rel="preload" href="/${engine}" as="fetch" crossorigin />`,
      );
    },
  },
});

export default defineConfig({
  root: import.meta.dirname,
  plugins: [preact(), engineEarly()],
  worker: { format: 'es' },
  server: { proxy: { '/api': { target: 'http://127.0.0.1:5203' } } },
  build: {
    target: 'es2023',
    rollupOptions: {
      input: {
        home: `${import.meta.dirname}/index.html`,
        check: `${import.meta.dirname}/check/index.html`,
        app: `${import.meta.dirname}/app/index.html`,
        how: `${import.meta.dirname}/how/index.html`,
        report: `${import.meta.dirname}/report/index.html`,
      },
    },
  },
});
