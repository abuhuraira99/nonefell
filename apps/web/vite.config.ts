import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [preact()],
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
