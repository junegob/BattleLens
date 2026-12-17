import { build, context } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = resolve(root, 'dist');
const watch = process.argv.includes('--watch');

function copyStatic() {
  mkdirSync(outdir, { recursive: true });
  cpSync(resolve(root, 'index.html'), resolve(outdir, 'index.html'));
}

const options = {
  entryPoints: [resolve(root, 'src/main.tsx')],
  outdir,
  entryNames: 'app',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  alias: {
    'preact/jsx-runtime': resolve(root, 'node_modules/preact/jsx-runtime/dist/jsxRuntime.mjs'),
    'preact/jsx-dev-runtime': resolve(root, 'node_modules/preact/jsx-runtime/dist/jsxRuntime.mjs'),
  },
  sourcemap: true,
  minify: !watch,
  logLevel: 'info',
};

copyStatic();

if (watch) {
  const ctx = await context({
    ...options,
    plugins: [
      {
        name: 'copy-static',
        setup(buildApi) {
          buildApi.onEnd(() => copyStatic());
        },
      },
    ],
  });
  await ctx.watch();
} else {
  await build(options);
}
