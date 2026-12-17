import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';

const preactJsxRuntime = fileURLToPath(
  new URL('./app/node_modules/preact/jsx-runtime/dist/jsxRuntime.mjs', import.meta.url),
);

export const projects = [
  defineProject({
    test: {
      name: 'coach',
      environment: 'node',
      include: ['tests/coach/**/*.test.ts'],
    },
  }),
  defineProject({
    test: {
      name: 'teambuilder',
      environment: 'node',
      include: ['tests/teambuilder/**/*.test.ts'],
    },
  }),
  defineProject({
    oxc: {
      jsx: { importSource: 'preact' },
    },
    resolve: {
      alias: {
        'preact/jsx-runtime': preactJsxRuntime,
        'preact/jsx-dev-runtime': preactJsxRuntime,
      },
    },
    test: {
      name: 'app',
      environment: 'jsdom',
      include: ['tests/app/**/*.test.{ts,tsx}'],
    },
  }),
  defineProject({
    test: {
      name: 'compliance',
      environment: 'node',
      include: ['tests/compliance/**/*.test.ts'],
    },
  }),
];

export default projects;
