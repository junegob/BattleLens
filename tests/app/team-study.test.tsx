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

function buttonByLabel(pattern: RegExp): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find((candidate) =>
    pattern.test(candidate.getAttribute('aria-label') ?? ''),
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button with label matching ${pattern} not found`);
  return button;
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

  it('uses shiny species sprites for nickname and species members in the party strip and member lists', async () => {
    const base = makeTeam();
    const shinyTeam = makeTeam({
      sets: [
        { ...base.sets[0]!, nickname: 'Bubbles', shiny: true },
        { ...base.sets[1]!, shiny: false },
      ],
    });
    await mount(h(TeamStudy, { team: shinyTeam }));
    const partySprites = [
      ...container.querySelectorAll('img.study-party-sprite'),
    ] as HTMLImageElement[];
    expect(partySprites[0]!.src).toContain('ani-shiny');
    expect(partySprites[1]!.src).not.toContain('ani-shiny');
    const memberSprites = [
      ...container.querySelectorAll('img.study-member-sprite'),
    ] as HTMLImageElement[];
    const squirtleMember = memberSprites.find((sprite) =>
      sprite.parentElement?.textContent?.includes('Bubbles'),
    );
    const gyaradosMember = memberSprites.find((sprite) =>
      sprite.parentElement?.textContent?.includes('Gyarados'),
    );
    expect(squirtleMember?.src).toContain('squirtle');
    expect(squirtleMember?.src).toContain('ani-shiny');
    expect(squirtleMember?.parentElement?.querySelector('span[title="Squirtle"]')).not.toBeNull();
    expect(gyaradosMember?.src).toContain('gyarados');
    expect(gyaradosMember?.src).not.toContain('ani-shiny');
  });

  it('condenses the analysis into a Team overall section and per-Pokemon cards', async () => {
    const base = makeTeam();
    const team = makeTeam({
      sets: [{ ...base.sets[0]!, nickname: 'Bubbles' }, base.sets[1]!],
    });
    await mount(h(TeamStudy, { team }));
    expect(container.querySelectorAll('.study-team-overall')).toHaveLength(1);
    expect(container.querySelectorAll('.study-pokemon-section')).toHaveLength(1);
    const cards = [...container.querySelectorAll('.study-pokemon-card')];
    expect(cards).toHaveLength(2);
    expect(cards[0]?.textContent).toContain('Bubbles');
    expect(cards[0]?.textContent).toContain('Squirtle');
    expect(cards[0]?.textContent).toContain('Weak to');
    expect(cards[0]?.textContent).toContain('Resists');
    expect(cards[0]?.textContent).toMatch(/Super effective \(2×\)/);
    expect(cards[1]?.textContent).toContain('Gyarados');
    expect(cards[1]?.textContent).toMatch(/Super effective \(4×\)/);
    // Shared weaknesses appear first in the team overview.
    const firstWeakness = container.querySelector('.study-weakness-row');
    expect(firstWeakness?.getAttribute('data-type')).toBe('Electric');
    expect(firstWeakness?.textContent).toContain('2 members');
    // Neutral attacking types are summarized as a count instead of listed entries.
    expect(container.querySelector('.study-neutral-note')?.textContent).toContain('Neutral');
    expect(container.querySelectorAll('.study-defensive-entry')).toHaveLength(0);
    expect(container.querySelectorAll('.study-coverage-row').length).toBeGreaterThan(0);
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

  it('is reachable from TeamList via Analyze, which is disabled while editing is locked', async () => {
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
    await click(buttonByLabel(/^analyze$/i));
    expect(onStudy).toHaveBeenCalledWith('team-1');

    onStudy.mockClear();
    await mount(h(TeamList, { ...baseProps, editLocked: true }));
    const lockedButton = buttonByLabel(/^analyze$/i);
    expect(lockedButton.disabled).toBe(true);
    await click(lockedButton);
    expect(onStudy).not.toHaveBeenCalled();
  });

  it('shows type analysis inside the Analyze tab of the team editor panel', async () => {
    await mount(h(TeamEditor, { team: makeTeam() }));
    const analyzeTab = buttonByText(/^analyze$/i);
    expect(analyzeTab.getAttribute('role')).toBe('tab');
    expect(analyzeTab.getAttribute('aria-selected')).toBe('false');
    await click(analyzeTab);
    expect(analyzeTab.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[role="tabpanel"].analyze-tab')).not.toBeNull();
    expect(container.textContent).toContain('Defensive type summary');
    expect(container.textContent).toContain('Offensive type summary');
    expect(container.textContent).toContain('Squirtle');
    expect(container.textContent).toContain('Electric');
    expect(container.textContent).not.toMatch(FORBIDDEN);
    // The standalone Study header action is gone from the editor header.
    expect(
      [...container.querySelectorAll('.team-editor-actions button')].some(
        (button) => button.textContent?.trim() === 'Study',
      ),
    ).toBe(false);
  });

  it('shows the blocked analysis tab while editing is locked', async () => {
    await mount(h(TeamEditor, { team: makeTeam(), editLocked: true }));
    await click(buttonByText(/^analyze$/i));
    expect(container.querySelector('[role="tabpanel"].analyze-tab')?.textContent).toMatch(
      /unavailable/i,
    );
    expect(container.textContent).not.toContain('Defensive type summary');
  });

  it('supports keyboard operation with focusable controls, visible focus, and back navigation', async () => {
    const onBack = vi.fn();
    await mount(h(TeamStudy, { team: makeTeam(), onBack }));

    const backButton = container.querySelector(
      'button[aria-label="Back to teams"]',
    ) as HTMLButtonElement;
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
