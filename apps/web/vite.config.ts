import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [preact()],
  worker: { format: 'es' },
  build: {
    target: 'es2023',
    rollupOptions: {
      input: {
        home: `${import.meta.dirname}/index.html`,
        check: `${import.meta.dirname}/check/index.html`,
      },
    },
  },
});
