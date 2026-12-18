// Dependency vulnerability audit gate for JS production packages and the Rust desktop shell.
// Usage: pnpm run audit (or `node tools/audit-deps.mjs --rust-only` / `--js-only`).
/* global console */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const root = resolve('.');
const rustOnly = process.argv.includes('--rust-only');
const jsOnly = process.argv.includes('--js-only');

function run(label, command, args, shell = false) {
  console.log(`[audit] ${label}: ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell,
  });
  if (result.error) {
    console.error(`[audit] ${label} failed to start: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

if (!rustOnly) {
  const status = run(
    'JS production dependencies',
    process.platform === 'win32' ? 'pnpm audit --prod' : 'pnpm',
    process.platform === 'win32' ? [] : ['audit', '--prod'],
    process.platform === 'win32',
  );
  if (status !== 0) process.exit(status);
}

if (!jsOnly) {
  const binary =
    process.platform === 'win32'
      ? ['cargo-audit.exe', 'cargo-audit']
      : ['cargo-audit', 'cargo-audit'];
  const candidates = [
    process.env.CARGO_AUDIT_BIN,
    join(homedir(), '.cargo', 'bin', binary[0]),
    join(homedir(), '.cargo', 'bin', binary[1]),
    binary[0],
  ].filter(Boolean);
  const command = candidates.find((candidate) => existsSync(candidate)) ?? 'cargo-audit';
  const status = run('Rust dependencies (desktop/Cargo.lock)', command, [
    'audit',
    '--file',
    'desktop/Cargo.lock',
  ]);
  if (status !== 0) {
    if (command === 'cargo-audit') {
      console.error(
        '[audit] cargo-audit is not installed. Install it with: cargo install cargo-audit --locked',
      );
    }
    process.exit(status);
  }
}

console.log('[audit] All dependency audits passed.');
