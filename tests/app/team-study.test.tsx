import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { TeamList } from '../../app/src/screens/TeamList';
import { TeamEditor } from '../../app/src/screens/TeamEditor';
import { TeamStudy } from '../../app/src/screens/TeamStudy';
import { createSetForSpecies } from '../../teambuilder/src/set-editor';
import { serializeShowdownTeam } from '../../teambuilder/src/teams';
import type { Team } from '../../teambuilder/src/types';

function makeTeam(overrides: Partial<Team> = {}): Team {
  const sets = overrides.sets ?? [
    { ...createSetForSpecies('Squirtle', 'Water'), moves: ['Surf', 'Protect'] },
    { ...createSetForSpecies('Gyarados', 'Water'), moves: ['Waterfall', 'Crunch'] },
  ];
  const base: Team = {
    id: 'team-1',
    name: 'Water Squad',
    format: 'gen9monotype',
    sharedType: 'Water',
    sets,
    validation: {
      verdict: 'unvalidated',
      messages: [],
      checkedAt: '2026-12-17T00:00:00.000Z',
      source: 'local-preview',
    },
    draft: false,
    updatedAt: '2026-12-17T00:00:00.000Z',
    showdownText: serializeShowdownTeam(sets),
  };
  return { ...base, ...overrides };
}

const FORBIDDEN =
  /\b(recommend(?:ation|ed|s|ing)?|should|predict(?:ion|ed|s|ing)?|opponent|threat(?:s|en|ens)?|battle|turn|win probability|best move|team preview)\b/i;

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

async function mount(node: ReturnType<typeof h>): Promise<void> {
  await act(async () => {
    render(node, container);
  });
  await flush();
}

function buttonByText(pattern: RegExp): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find((candidate) =>
    pattern.test(candidate.textContent ?? ''),
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button matching ${pattern} not found`);
  return button;
}

async function click(element: Element): Promise<void> {
  await act(async () => {
    (element as HTMLElement).click();
  });
  await flush();
}

describe('TeamStudy screen (T071, T073, FR-038, FR-045)', () => {
  it('renders loading, empty, error, and populated states', async () => {
    await mount(h(TeamStudy, { team: makeTeam(), loading: true }));
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);

    await mount(h(TeamStudy, { team: null }));
    expect(container.querySelector('.state-empty')).not.toBeNull();

    await mount(
      h(TeamStudy, {
        team: makeTeam(),
        error: 'Could not read saved teams.',
        onRetry: vi.fn(),
      }),
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not read saved teams.',
    );
    expect(buttonByText(/try again/i)).toBeTruthy();

    await mount(h(TeamStudy, { team: makeTeam() }));
    const text = container.textContent ?? '';
    expect(text).toContain('Water Squad');
    expect(text).toContain('Water');
    expect(text).toContain('Defensive type summary');
    expect(text).toContain('Offensive type summary');
    expect(text).toContain('Super effective');
    expect(text).toContain('Resisted');
    expect(text).toContain('Ineffective');
    expect(text).toContain('Neutral');
    expect(text).toContain('Electric');
    expect(text).toContain('4×');
    expect(text).toContain('Squirtle');
    expect(text).toContain('Gyarados');
    expect(text).toContain('Coverage');
  });

  it('is static own-team-only content with no recommendation, prediction, threat, or opponent UI', async () => {
    await mount(h(TeamStudy, { team: makeTeam() }));
    const text = container.textContent ?? '';
    expect(text).not.toMatch(FORBIDDEN);
    expect(container.innerHTML).not.toMatch(FORBIDDEN);
  });

  it('blocks the study route during an active match or team preview', async () => {
    await mount(h(TeamStudy, { team: makeTeam(), blocked: true }));
    expect(container.textContent ?? '').toMatch(/unavailable/i);
    expect(container.textContent ?? '').not.toContain('Defensive type summary');
    expect(container.textContent ?? '').not.toContain('Offensive type summary');
    expect(container.textContent ?? '').not.toMatch(FORBIDDEN);
  });

  it('is reachable from TeamList but the Study action is disabled while editing is locked', async () => {
    const onStudy = vi.fn();
    const baseProps = {
      teams: [makeTeam()],
      onOpen: vi.fn(),
      onCreate: vi.fn(),
      onDuplicate: vi.fn(),
      onRename: vi.fn(),
      onDelete: vi.fn(),
      onStudy,
      onRefresh: vi.fn(),
    };

    await mount(h(TeamList, baseProps));
    await click(buttonByText(/study/i));
    expect(onStudy).toHaveBeenCalledWith('team-1');

    onStudy.mockClear();
    await mount(h(TeamList, { ...baseProps, editLocked: true }));
    const lockedButton = buttonByText(/study/i);
    expect(lockedButton.disabled).toBe(true);
    await click(lockedButton);
    expect(onStudy).not.toHaveBeenCalled();
  });

  it('is reachable from TeamEditor and passed the current team id', async () => {
    const onStudy = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), onStudy }));
    await click(buttonByText(/study/i));
    expect(onStudy).toHaveBeenCalledWith('team-1');
  });

  it('guards unsaved draft edits before leaving the editor for Study', async () => {
    const onStudy = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam({ draft: true }), onStudy }));
    await click(buttonByText(/study/i));
    expect(onStudy).not.toHaveBeenCalled();
    expect(container.textContent).toMatch(/unsaved changes/i);
    await click(buttonByText(/leave/i));
    expect(onStudy).toHaveBeenCalledWith('team-1');
  });

  it('disables the TeamEditor Study action while editing is locked', async () => {
    const onStudy = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), editLocked: true, onStudy }));
    const button = buttonByText(/study/i);
    expect(button.disabled).toBe(true);
    await click(button);
    expect(onStudy).not.toHaveBeenCalled();
  });

  it('supports keyboard operation with focusable controls, visible focus, and back navigation', async () => {
    const onBack = vi.fn();
    await mount(h(TeamStudy, { team: makeTeam(), onBack }));

    const backButton = buttonByText(/back/i);
    expect(backButton.tabIndex).toBeGreaterThanOrEqual(0);
    expect(backButton.disabled).toBe(false);
    backButton.focus();
    expect(document.activeElement).toBe(backButton);
    await click(backButton);
    expect(onBack).toHaveBeenCalledTimes(1);

    const focusable = [
      ...container.querySelectorAll('button, a, input, select, textarea, [tabindex]'),
    ];
    for (const control of focusable) {
      const tabIndex = (control as HTMLElement).tabIndex;
      expect(tabIndex).toBeGreaterThanOrEqual(0);
    }
  });

  it('carries meaning with text labels and symbols, never colour alone', async () => {
    await mount(h(TeamStudy, { team: makeTeam() }));
    const text = container.textContent ?? '';
    expect(text).toContain('▲');
    expect(text).toContain('▼');
    expect(text).toContain('✕');
    expect(text).toContain('●');
    expect(text).toContain('Super effective');
    expect(text).toContain('Resisted');
    expect(text).toContain('Ineffective');
    expect(text).toContain('Neutral');
    expect(text).toMatch(/Super effective \(4×\)/);
    expect(text).toMatch(/Resisted \(0\.5×\)/);
  });
});
