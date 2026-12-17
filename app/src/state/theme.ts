// Theme preference resolution. 'system' follows Windows light/dark mode; 'light' and 'dark'
// override it explicitly. The resolved theme is written to <html data-theme="..."> and the CSS
// colour-scheme property so native controls, scrollbars and the stylesheet stay in sync.

import type { ThemePreference } from './settings';

export type ResolvedTheme = 'light' | 'dark';

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemPrefersDark ? 'dark' : 'light';
}

export function applyResolvedTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
  doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
): ResolvedTheme {
  const resolved = resolveTheme(preference, systemPrefersDark);
  if (doc) {
    doc.documentElement.dataset.theme = resolved;
    doc.documentElement.style.colorScheme = resolved;
  }
  return resolved;
}
