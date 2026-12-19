import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { SidebarNav, type SidebarNavProps } from '../../app/src/components/SidebarNav';

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  render(null, container);
  container.remove();
  document.body.innerHTML = '';
});

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

const TEAMS = [
  { id: 't-mono', name: 'Mono Squad', format: 'gen9monotype' },
  { id: 't-ou', name: 'OU Squad', format: 'gen9ou' },
];

async function mount(props: Partial<SidebarNavProps> = {}): Promise<void> {
  await act(async () => {
    render(
      h(SidebarNav, {
        displayScreen: 'lobby',
        teams: TEAMS,
        activeTeamId: null,
        inBattle: false,
        queued: false,
        onNavigate: vi.fn(),
        onOpenTeam: vi.fn(),
        ...props,
      }),
      container,
    );
  });
  await flush();
}

async function click(element: Element): Promise<void> {
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
}

function buttonByText(text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button ${text} not found`);
  return button;
}

describe('sidebar navigation', () => {
  it('shows the centered brand and Play/Teams/History with Settings anchored at the bottom', async () => {
    const onNavigate = vi.fn();
    const onOpenTeam = vi.fn();
    await mount({ onNavigate, onOpenTeam });

    expect(container.querySelector('nav[aria-label="Screens"]')).not.toBeNull();
    expect(container.querySelector('.brand h1')?.textContent).toBe('Battle Lens');
    expect(container.textContent).not.toContain('Monotype learning client');
    expect(container.querySelector('.nav-group-label')).toBeNull();
    expect(container.textContent).not.toContain('Review');
    expect(container.textContent).not.toContain('Account');

    const primaryText = container.querySelector('.nav-primary')?.textContent ?? '';
    expect(primaryText).toContain('Play');
    expect(primaryText).toContain('Teams');
    expect(primaryText).toContain('History');
    expect(primaryText).not.toContain('Lobby');
    expect(primaryText).not.toContain('Battle Log');
    expect(primaryText).not.toContain('Settings');

    const playLink = buttonByText('Play');
    await click(playLink);
    expect(onNavigate).toHaveBeenCalledWith('lobby');

    const settings = buttonByText('Settings');
    expect(settings.closest('.nav-secondary')).not.toBeNull();
    await click(settings);
    expect(onNavigate).toHaveBeenCalledWith('settings-about');

    expect(container.querySelector('.nav-tree-expander')).not.toBeNull();
    expect(container.textContent).not.toContain('Game modes');
    expect(container.textContent).not.toContain('Team editor');
    expect(container.textContent).not.toContain('Team study');
    // Only modes that have saved teams are listed.
    expect(buttonByText('Gen 9 Monotype')).toBeDefined();
    expect(buttonByText('OU')).toBeDefined();
    expect(() => buttonByText('UU')).toThrow();

    const teamsLink = buttonByText('Teams');
    await click(teamsLink);
    expect(onNavigate).toHaveBeenCalledWith('team-list');

    const ouMode = buttonByText('OU');
    expect(ouMode.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('button[data-team-id="t-ou"]')).toBeNull();

    await click(ouMode);
    expect(ouMode.getAttribute('aria-expanded')).toBe('true');
    const ouTeam = container.querySelector('button[data-team-id="t-ou"]') as HTMLButtonElement;
    expect(ouTeam).not.toBeNull();
    expect(ouTeam.textContent?.trim()).toBe('OU Squad');
    expect(container.querySelector('button[data-team-id="t-mono"]')).toBeNull();
    await click(ouTeam);
    expect(onOpenTeam).toHaveBeenCalledWith('t-ou');

    await click(ouMode);
    expect(container.querySelector('button[data-team-id="t-ou"]')).toBeNull();
  });

  it('aligns the format chevron to the right and color-codes teams by shared type', async () => {
    await mount({
      teams: [
        { id: 't-water', name: 'Water Squad', format: 'gen9monotype', sharedType: 'Water' },
        { id: 't-dark', name: 'Dark Squad', format: 'gen9monotype', sharedType: 'Dark' },
      ],
    });
    const mode = buttonByText('Gen 9 Monotype');
    const children = [...mode.children];
    expect(children).toHaveLength(2);
    expect(children[0]?.textContent).toBe('Gen 9 Monotype');
    expect(children[1]?.classList.contains('nav-chevron')).toBe(true);
    expect(mode.querySelector('.nav-chevron')?.previousElementSibling?.textContent).toBe(
      'Gen 9 Monotype',
    );

    await click(mode);
    const water = container.querySelector('button[data-team-id="t-water"]') as HTMLButtonElement;
    const dark = container.querySelector('button[data-team-id="t-dark"]') as HTMLButtonElement;
    expect(water).not.toBeNull();
    expect(dark).not.toBeNull();
    expect(water.getAttribute('data-type')).toBe('Water');
    expect(dark.getAttribute('data-type')).toBe('Dark');
    expect(water.querySelector('.nav-icon')).toBeNull();
    expect(dark.querySelector('.nav-icon')).toBeNull();
    expect(water.querySelector('.nav-label')?.textContent).toBe('Water Squad');
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    expect(css).toMatch(/\.nav-team-leaf\s*\{[^}]*var\(--type-color/s);
    expect(css).not.toMatch(/\.nav-team-leaf \.nav-icon/);
  });

  it('hides the mode tier when no teams exist, expands the active team path, and changes Play to Battle in battle', async () => {
    await mount({ displayScreen: 'team-list', teams: [] });
    expect(container.querySelector('.nav-tree-expander')).toBeNull();
    expect(container.textContent).not.toContain('OU');

    const onNavigate = vi.fn();
    await mount({ displayScreen: 'team-editor', activeTeamId: 't-ou', onNavigate });
    const ouTeam = container.querySelector('button[data-team-id="t-ou"]') as HTMLButtonElement;
    expect(ouTeam).not.toBeNull();
    expect(ouTeam.className).toContain('is-active');
    expect(ouTeam.getAttribute('aria-current')).toBe('page');
    const teamsLink = buttonByText('Teams');
    expect(teamsLink.className).not.toContain('is-active');

    await mount({ displayScreen: 'lobby', queued: true, onNavigate });
    const queuedPlay = buttonByText('Play');
    expect(queuedPlay.className).toContain('is-active');
    expect(queuedPlay.querySelector('.nav-live-dot')?.getAttribute('data-live')).toBe('queue');

    await mount({ displayScreen: 'battle', inBattle: true, onNavigate });
    const battleLink = buttonByText('Battle');
    expect(battleLink.className).toContain('is-active');
    expect(battleLink.querySelector('.nav-icon')).not.toBeNull();
    expect(battleLink.querySelector('.nav-live-dot')?.getAttribute('data-live')).toBe('battle');
    expect(container.textContent).not.toContain('Play');
    expect(container.textContent).not.toContain('Battle Log');
    await click(battleLink);
    expect(onNavigate).toHaveBeenCalledWith('battle');

    await mount({ displayScreen: 'history-list', inBattle: true, onNavigate });
    expect(buttonByText('Battle')).toBeDefined();
    expect(buttonByText('History').className).toContain('is-active');

    expect(container.textContent).not.toContain('History viewer');
    const historyLink = buttonByText('History');
    await click(historyLink);
    expect(onNavigate).toHaveBeenCalledWith('history-list');
  });

  it('places Spectate at the same level as Play and marks it active while spectating', async () => {
    const onNavigate = vi.fn();
    await mount({ onNavigate });
    const spectate = buttonByText('Spectate');
    expect(spectate.closest('.nav-primary')).not.toBeNull();
    expect(spectate.closest('.nav-sub-list')).toBeNull();
    expect(spectate.closest('.nav-play-group')).toBeNull();
    expect(spectate.parentElement).toBe(buttonByText('Play').parentElement);
    await click(spectate);
    expect(onNavigate).toHaveBeenCalledWith('spectate');

    await mount({ displayScreen: 'spectate', onNavigate });
    expect(buttonByText('Spectate').className).toContain('is-active');
    expect(buttonByText('Play').className).not.toContain('is-active');

    await mount({ displayScreen: 'battle', spectating: true, onNavigate });
    expect(buttonByText('Spectate').className).toContain('is-active');
    expect(buttonByText('Spectate').querySelector('.nav-live-dot')).not.toBeNull();
    expect(buttonByText('Play').className).not.toContain('is-active');

    await mount({ collapsed: true, displayScreen: 'spectate', onNavigate });
    const collapsedSpectate = container.querySelector(
      'nav button[aria-label="Spectate"]',
    ) as HTMLButtonElement;
    expect(collapsedSpectate).not.toBeNull();
    expect(collapsedSpectate.querySelector('.nav-icon')).not.toBeNull();
    expect(collapsedSpectate.getAttribute('title')).toBe('Spectate');
  });

  it('flags an available update on Settings in both expanded and collapsed menus', async () => {
    await mount({ updateAvailableVersion: '0.2.0' });
    const settings = container.querySelector('.nav-settings-link') as HTMLButtonElement;
    expect(settings).not.toBeNull();
    expect(settings.getAttribute('aria-label')).toContain('update 0.2.0 available');
    expect(settings.getAttribute('title')).toContain('0.2.0');
    expect(settings.querySelector('.nav-update-badge')?.textContent).toBe('Update');

    await mount({ updateAvailableVersion: '0.2.0', collapsed: true });
    const collapsedSettings = container.querySelector('.nav-settings-link') as HTMLButtonElement;
    expect(collapsedSettings.querySelector('.nav-update-dot')).not.toBeNull();
    expect(collapsedSettings.getAttribute('aria-label')).toContain('update 0.2.0 available');
  });

  it('toggles the menu collapsed state with the three-line icon and keeps icon buttons accessible', async () => {
    const onToggleCollapse = vi.fn();
    const onNavigate = vi.fn();
    await mount({ onToggleCollapse, onNavigate });
    const collapseButton = container.querySelector('.sidebar-collapse-button') as HTMLButtonElement;
    expect(collapseButton).not.toBeNull();
    expect(collapseButton.getAttribute('aria-label')).toBe('Collapse menu');
    expect(collapseButton.getAttribute('aria-expanded')).toBe('true');
    expect(collapseButton.querySelectorAll('.sidebar-collapse-icon path')).toHaveLength(3);
    await click(collapseButton);
    expect(onToggleCollapse).toHaveBeenCalledTimes(1);

    await mount({
      collapsed: true,
      displayScreen: 'battle',
      inBattle: true,
      onToggleCollapse,
      onNavigate,
    });
    expect(container.querySelector('.brand h1')).toBeNull();
    expect(container.querySelector('.brand-mark')).not.toBeNull();
    const expandButton = container.querySelector('.sidebar-collapse-button') as HTMLButtonElement;
    expect(expandButton.getAttribute('aria-label')).toBe('Expand menu');
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).not.toContain('Lobby');
    expect(container.textContent).not.toContain('Settings');

    const navButtons = [...container.querySelectorAll('nav button')] as HTMLButtonElement[];
    const labels = navButtons.map((button) => button.getAttribute('aria-label'));
    expect(labels).toEqual(expect.arrayContaining(['Battle', 'Teams', 'History', 'Settings']));
    for (const button of navButtons) {
      expect(button.querySelector('.nav-icon')).not.toBeNull();
      expect(button.getAttribute('title')).toBeTruthy();
    }
    const battleIconButton = navButtons.find(
      (button) => button.getAttribute('aria-label') === 'Battle',
    )!;
    expect(battleIconButton.className).toContain('is-active');

    await click(expandButton);
    expect(onToggleCollapse).toHaveBeenCalledTimes(2);
    await click(battleIconButton);
    expect(onNavigate).toHaveBeenCalledWith('battle');
    expect(onToggleCollapse).toHaveBeenCalledTimes(2);

    await mount({ collapsed: true, displayScreen: 'lobby', onNavigate });
    const playIconButton = container.querySelector(
      'nav button[aria-label="Play"]',
    ) as HTMLButtonElement;
    expect(playIconButton).not.toBeNull();
    await click(playIconButton);
    expect(onNavigate).toHaveBeenCalledWith('lobby');

    await mount({ collapsed: true, displayScreen: 'team-editor', activeTeamId: 't-ou' });
    const teamsIconButton = container.querySelector(
      'nav button[aria-label="Teams"]',
    ) as HTMLButtonElement;
    expect(teamsIconButton.className).toContain('is-active');

    await mount({ collapsed: true, displayScreen: 'history-viewer' });
    const historyIconButton = container.querySelector(
      'nav button[aria-label="History"]',
    ) as HTMLButtonElement;
    expect(historyIconButton.className).toContain('is-active');
  });

  it('removes extra bottom page padding on Play so fullscreen does not show an outer scrollbar', () => {
    const css = readFileSync(resolve(__dirname, '../../app/src/styles/base.css'), 'utf8');
    const rule = /\.app-shell:has\(\.lobby-screen\) \.app-main\s*\{[^}]*\}/s.exec(css)?.[0] ?? '';
    expect(rule).toContain('padding-bottom: 0');
    expect(css).toMatch(/\.lobby-action-bar\s*\{[^}]*position:\s*sticky[^}]*bottom:\s*0/s);
  });
});
