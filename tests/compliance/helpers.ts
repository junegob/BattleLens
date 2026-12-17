import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import ts from 'typescript';

export const REPO_ROOT = resolve('.');

export function walkFiles(dir: string, extensions: readonly string[]): string[] {
  const absolute = resolve(dir);
  if (!existsSync(absolute)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(absolute).sort()) {
    const full = join(absolute, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist' || entry === 'target') continue;
      out.push(...walkFiles(full, extensions));
    } else if (extensions.includes(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

export function readText(path: string): string {
  return readFileSync(path, 'utf8');
}

/** Extract all string literal, template text, and JSX text values from a TS/TSX/JS file. */
export function extractUserFacingStrings(filePath: string, source?: string): string[] {
  const text = source ?? readFileSync(filePath, 'utf8');
  const kind = filePath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : filePath.endsWith('.js')
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
  const strings: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      strings.push(node.text);
    } else if (
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      strings.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return strings;
}

/** Remove // and block comments from source text (keeps string contents intact enough for scans). */
export function stripLineAndBlockComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'`\\])\/\/[^\n]*/g, '$1');
}

/** Strip Rust `#[cfg(test)]` sections (all test modules in desktop/src live at file end). */
export function stripRustTestModules(source: string): string {
  const index = source.indexOf('#[cfg(test)]');
  return index === -1 ? source : source.slice(0, index);
}

export interface LocalBattleFixture {
  id: string;
  log: string;
}

/** Local sanitized logs are git-ignored by design; return [] in a clean checkout. */
export function localBattleFixtures(includeStress = true): LocalBattleFixture[] {
  const dir = resolve('tests/fixtures/battles/logs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.log') && (includeStress || !name.includes('stress')))
    .sort()
    .map((name) => ({
      id: name.replace(/\.log$/u, ''),
      log: readFileSync(join(dir, name), 'utf8'),
    }));
}
