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

describe('tiered sidebar navigation', () => {
  it('shows only modes with teams, expands a mode into its teams, and opens a team on click', async () => {
    const onNavigate = vi.fn();
    const onOpenTeam = vi.fn();
    await mount({ onNavigate, onOpenTeam });

    expect(container.querySelector('nav[aria-label="Screens"]')).not.toBeNull();
    expect(container.textContent).toContain('Teams (general)');
    expect(container.textContent).not.toContain('Game modes');
    expect(container.textContent).not.toContain('Team editor');
    expect(container.textContent).not.toContain('Team study');
    // Only modes that have saved teams are listed.
    expect(buttonByText('Gen 9 Monotype')).toBeDefined();
    expect(buttonByText('OU')).toBeDefined();
    expect(() => buttonByText('UU')).toThrow();
    expect(() => buttonByText('Teams')).toThrow();

    await click(buttonByText('Teams (general)'));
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

  it('hides the mode tier when no teams exist, collapses top-level groups, and expands the active team path', async () => {
    await mount({ displayScreen: 'team-list', teams: [] });
    expect(container.querySelector('.nav-tree-expander')).toBeNull();
    expect(container.textContent).not.toContain('OU');

    await mount({ displayScreen: 'team-editor', activeTeamId: 't-ou' });
    const ouTeam = container.querySelector('button[data-team-id="t-ou"]') as HTMLButtonElement;
    expect(ouTeam).not.toBeNull();
    expect(ouTeam.className).toContain('is-active');
    expect(ouTeam.getAttribute('aria-current')).toBe('page');
    const general = buttonByText('Teams (general)');
    expect(general.className).not.toContain('is-active');

    const playToggle = [...container.querySelectorAll('.nav-group-toggle')].find(
      (candidate) => candidate.textContent?.trim() === 'Play',
    ) as HTMLButtonElement;
    expect(playToggle.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('Lobby');
    await click(playToggle);
    expect(playToggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).not.toContain('Lobby');
  });
});
