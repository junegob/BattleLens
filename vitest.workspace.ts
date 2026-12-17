import { defineProject } from 'vitest/config';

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
