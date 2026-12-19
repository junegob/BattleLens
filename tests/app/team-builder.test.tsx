import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { TeamList } from '../../app/src/screens/TeamList';
import { TeamEditor } from '../../app/src/screens/TeamEditor';
import { getItemIcon } from '../../app/src/components/ItemIcon';
import { getMoveCategoryIcon } from '../../app/src/components/MoveCategoryIcon';
import { getSpeciesSprite } from '../../app/src/components/SpeciesSprite';
import { matchTypes } from '../../app/src/components/TypeSelect';
import { getLearnableMoves, searchItems, searchSpecies } from '../../teambuilder/src/pickers';
import { MONOTYPE_TYPES } from '../../teambuilder/src/monotype';
import { getAbility, getItem, getMove } from '../../coach/src/dex';
import {
  MAX_STAT_EVS,
  MAX_TOTAL_EVS,
  createSetForSpecies,
  updateEv,
  updateIv,
  updateNature,
} from '../../teambuilder/src/set-editor';
import { serializeShowdownTeam } from '../../teambuilder/src/teams';
import { installCloseRequestedGuard, shouldVetoClose } from '../../app/src/state/close-guard';
import type { Team, ValidationResult } from '../../teambuilder/src/types';

function makeTeam(overrides: Partial<Team> = {}): Team {
  const sets = overrides.sets ?? [
    {
      ...createSetForSpecies('Squirtle', 'Water'),
      item: 'Leftovers',
      moves: ['Surf', 'Protect', 'Tackle', 'Water Gun'],
    },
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

const SERVER_ACCEPTED: ValidationResult = {
  verdict: 'accepted',
  messages: ['Your team is valid for [Gen 9] Monotype.'],
  checkedAt: '2026-12-17T12:00:00.000Z',
  source: 'server',
};

const SERVER_REJECTED: ValidationResult = {
  verdict: 'rejected',
  messages: ['Pikachu is banned on Monotype.'],
  checkedAt: '2026-12-17T12:00:00.000Z',
  source: 'server',
};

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

function setInput(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function buttonByLabel(pattern: RegExp): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find((candidate) =>
    pattern.test(candidate.getAttribute('aria-label') ?? ''),
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`button with label matching ${pattern} not found`);
  return button;
}

function combobox(ariaLabel: string): HTMLInputElement {
  return container.querySelector(
    `input[role="combobox"][aria-label="${ariaLabel}"]`,
  ) as HTMLInputElement;
}

async function chooseSearchable(ariaLabel: string, value: string, query?: string): Promise<void> {
  const input = combobox(ariaLabel);
  await act(async () => {
    input.click();
  });
  await flush();
  if (query !== undefined) {
    await act(async () => setInput(input, query));
    await flush();
  }
  const option = container.querySelector(
    `.searchable-select-option[data-value="${value}"]`,
  ) as HTMLButtonElement | null;
  if (!option) throw new Error(`option ${value} not found for ${ariaLabel}`);
  await click(option);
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

describe('TeamList screen (T057, T066, FR-029, FR-045)', () => {
  it('renders loading, empty, error, and populated states', async () => {
    const baseProps = {
      teams: [makeTeam()],
      onOpen: vi.fn(),
      onCreate: vi.fn(),
      onDuplicate: vi.fn(),
      onRename: vi.fn(),
      onDelete: vi.fn(),
      onStudy: vi.fn(),
      onRefresh: vi.fn(),
    };

    await mount(h(TeamList, { ...baseProps, loading: true }));
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);

    await mount(h(TeamList, { ...baseProps, teams: [] }));
    expect(container.querySelector('.state-empty')).not.toBeNull();
    expect(container.textContent).toMatch(/no saved teams/i);
    await click(buttonByText(/create team/i));
    expect(baseProps.onCreate).toHaveBeenCalledTimes(1);

    expect(combobox('New team format').value).toBe('Gen 9 Monotype');
    await chooseSearchable('New team format', 'gen9ou', 'ou');
    expect(combobox('New team format').getAttribute('data-value')).toBe('gen9ou');
    await click(buttonByText(/create team/i));
    expect(baseProps.onCreate).toHaveBeenLastCalledWith('gen9ou');

    await mount(h(TeamList, { ...baseProps, error: 'Could not read saved teams.' }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not read saved teams.',
    );

    await mount(h(TeamList, baseProps));
    expect(container.textContent).toContain('Water Squad');
    expect(container.textContent).toContain('Water');
    expect(container.textContent).toContain('Not validated');
    expect(container.textContent).not.toMatch(/server validated/i);
  });

  it('shows server vs preview labels and draft indicator as text, and supports open/analyze', async () => {
    const onOpen = vi.fn();
    const onStudy = vi.fn();
    const preview = makeTeam({
      id: 'preview',
      name: 'Preview Team',
      validation: {
        verdict: 'accepted',
        messages: [],
        checkedAt: '2026-12-17T00:00:00.000Z',
        source: 'local-preview',
      },
    });
    const server = makeTeam({
      id: 'server',
      name: 'Server Team',
      validation: SERVER_ACCEPTED,
      draft: true,
    });
    await mount(
      h(TeamList, {
        teams: [preview, server],
        onOpen,
        onCreate: vi.fn(),
        onDuplicate: vi.fn(),
        onRename: vi.fn(),
        onDelete: vi.fn(),
        onStudy,
      }),
    );
    expect(container.textContent).toContain('Preview (not final)');
    expect(container.textContent).toContain('Server validated');
    expect(container.textContent).toContain('Draft');

    await click(buttonByLabel(/^open$/i));
    expect(onOpen).toHaveBeenCalledWith('preview');
    await click(buttonByLabel(/^analyze$/i));
    expect(onStudy).toHaveBeenCalledWith('preview');
  });

  it('filters the teams library to a game mode and offers a general view again', async () => {
    const onCreate = vi.fn();
    const onClearFormatFilter = vi.fn();
    const mono = makeTeam({ id: 't-mono', name: 'Mono Squad', format: 'gen9monotype' });
    const ou = makeTeam({
      id: 't-ou',
      name: 'OU Squad',
      format: 'gen9ou',
      sharedType: '',
      sets: makeTeam().sets,
    });
    await mount(
      h(TeamList, {
        teams: [mono, ou],
        formatFilter: 'gen9ou',
        onClearFormatFilter,
        onCreate,
        onDuplicate: vi.fn(),
        onRename: vi.fn(),
        onDelete: vi.fn(),
        onOpen: vi.fn(),
      }),
    );
    expect(container.querySelector('#team-list-heading')?.textContent).toBe('OU Teams');
    expect(container.textContent).toContain('Showing OU teams only.');
    const names = [...container.querySelectorAll('.team-card-name')].map(
      (node) => node.textContent,
    );
    expect(names).toEqual(['OU Squad']);
    const formatInput = combobox('New team format');
    expect(formatInput.getAttribute('data-value')).toBe('gen9ou');
    expect(formatInput.value).toBe('OU');
    await click(buttonByText(/create team/i));
    expect(onCreate).toHaveBeenCalledWith('gen9ou');
    await click(buttonByText(/show all teams/i));
    expect(onClearFormatFilter).toHaveBeenCalledTimes(1);

    await mount(
      h(TeamList, {
        teams: [mono],
        formatFilter: 'gen9ou',
        onClearFormatFilter,
        onCreate: vi.fn(),
        onDuplicate: vi.fn(),
        onRename: vi.fn(),
        onDelete: vi.fn(),
        onOpen: vi.fn(),
      }),
    );
    expect(container.textContent).toMatch(/no OU teams/i);
  });

  it('filters saved teams with Discord-style Pokemon, format, and validity tokens', async () => {
    const rain = makeTeam({
      id: 'rain',
      name: 'Rain Squad',
      format: 'gen9monotype',
      sharedType: 'Water',
      sets: [createSetForSpecies('Pelipper', 'Water'), createSetForSpecies('Gyarados', 'Water')],
      validation: SERVER_ACCEPTED,
    });
    const sun = makeTeam({
      id: 'sun',
      name: 'Sun Squad',
      format: 'gen9monotype',
      sharedType: 'Fire',
      sets: [createSetForSpecies('Charizard', 'Fire'), createSetForSpecies('Talonflame', 'Fire')],
      validation: { ...SERVER_ACCEPTED, source: 'local-preview' },
    });
    const ou = makeTeam({
      id: 'ou',
      name: 'OU Balance',
      format: 'gen9ou',
      sharedType: '',
      sets: [createSetForSpecies('Pikachu', 'Electric'), createSetForSpecies('Gyarados', 'Water')],
    });
    const rejected = makeTeam({
      id: 'bad',
      name: 'Invalid Squad',
      format: 'gen9ou',
      sharedType: '',
      sets: [createSetForSpecies('Squirtle', 'Water')],
      validation: { ...SERVER_ACCEPTED, verdict: 'rejected', messages: ['Bad set.'] },
    });
    await mount(
      h(TeamList, {
        teams: [rain, sun, ou, rejected],
        onCreate: vi.fn(),
        onDuplicate: vi.fn(),
        onRename: vi.fn(),
        onDelete: vi.fn(),
        onOpen: vi.fn(),
      }),
    );
    const filterInput = container.querySelector('#team-list-filter') as HTMLInputElement;
    expect(filterInput).not.toBeNull();
    expect(filterInput.getAttribute('role')).toBe('combobox');
    expect(filterInput.getAttribute('aria-label')).toBe('Filter saved teams');
    const names = () =>
      [...container.querySelectorAll('.team-card-name')].map((node) => node.textContent);
    const suggestionLabels = () =>
      [...container.querySelectorAll('.filter-search-suggestion-label')].map(
        (node) => node.textContent,
      );
    const typeFilter = async (value: string) => {
      await act(async () => {
        filterInput.focus();
        filterInput.value = value;
        filterInput.setSelectionRange(value.length, value.length);
        filterInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await flush();
    };
    const pressKey = async (key: string) => {
      await act(async () => {
        filterInput.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
      });
      await flush();
    };
    const clear = async () => {
      await click(buttonByText(/clear filters/i));
    };

    expect(names()).toEqual(['Rain Squad', 'Sun Squad', 'OU Balance', 'Invalid Squad']);

    await typeFilter('po');
    expect(suggestionLabels()).toEqual(['pokemon:']);
    await pressKey('Tab');
    expect(filterInput.value).toBe('pokemon:');
    expect(suggestionLabels()).toEqual(expect.arrayContaining(['pokemon:Gyarados']));
    await typeFilter('pokemon:pel');
    expect(suggestionLabels()).toEqual(['pokemon:Pelipper']);
    await pressKey('Tab');
    expect(filterInput.value).toBe('pokemon:Pelipper ');
    expect(names()).toEqual(['Rain Squad']);

    await typeFilter('pokemon:Pelipper pokemon:gyarados');
    expect(names()).toEqual(['Rain Squad']);
    await typeFilter('pokemon:Pelipper,pikachu');
    expect(names()).toEqual([]);
    expect(container.textContent).toContain('No teams match these filters');
    expect(container.querySelector('.team-filter-count')?.textContent).toContain('0 of 4');
    await clear();
    expect(names()).toEqual(['Rain Squad', 'Sun Squad', 'OU Balance', 'Invalid Squad']);

    await typeFilter('format:gen9o');
    expect(suggestionLabels()).toEqual(['format:gen9ou']);
    await pressKey('Tab');
    expect(filterInput.value).toBe('format:gen9ou ');
    expect(names()).toEqual(['OU Balance', 'Invalid Squad']);
    await clear();

    await typeFilter('validity:ser');
    expect(suggestionLabels()).toEqual(['validity:valid']);
    await pressKey('Tab');
    expect(filterInput.value).toBe('validity:valid ');
    expect(names()).toEqual(['Rain Squad']);
    await clear();

    await typeFilter('validity:prev');
    expect(suggestionLabels()).toEqual(['validity:preview']);
    await pressKey('Tab');
    expect(filterInput.value).toBe('validity:preview ');
    expect(names()).toEqual(['Sun Squad']);
    await clear();

    await typeFilter('format:gen9ou validity:invalid');
    expect(names()).toEqual(['Invalid Squad']);
    await clear();
    await typeFilter('rain squad');
    expect(names()).toEqual(['Rain Squad']);
    expect(container.querySelector('.team-filter-count')?.textContent).toContain('1 of 4');
    await clear();
    expect(container.querySelector('.team-filter-count')).toBeNull();
  });

  it('supports create/duplicate/rename/delete through keyboard-accessible controls', async () => {
    const onCreate = vi.fn();
    const onDuplicate = vi.fn();
    const onRename = vi.fn();
    const onDelete = vi.fn();
    await mount(
      h(TeamList, {
        teams: [makeTeam()],
        onCreate,
        onDuplicate,
        onRename,
        onDelete,
        onOpen: vi.fn(),
        onStudy: vi.fn(),
      }),
    );
    await click(buttonByText(/create team/i));
    expect(onCreate).toHaveBeenCalledTimes(1);
    await click(buttonByLabel(/^duplicate$/i));
    expect(onDuplicate).toHaveBeenCalledWith('team-1');

    const nameInput = container.querySelector('input[aria-label="Team name"]') as HTMLInputElement;
    expect(nameInput).not.toBeNull();
    expect(nameInput.value).toBe('Water Squad');
    expect(
      [...container.querySelectorAll('.team-card-actions button')].some(
        (button) => button.textContent?.trim() === 'Rename',
      ),
    ).toBe(false);
    await act(async () => setInput(nameInput, 'New Name'));
    await act(async () => {
      nameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await flush();
    expect(onRename).toHaveBeenCalledWith('team-1', 'New Name');

    await click(buttonByLabel(/^delete$/i));
    expect(onDelete).not.toHaveBeenCalled();
    await click(buttonByLabel(/^confirm delete$/i));
    expect(onDelete).toHaveBeenCalledWith('team-1');
  });

  it('disables edit actions while queued/in battle and explains why', async () => {
    const onCreate = vi.fn();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();
    const onOpen = vi.fn();
    await mount(
      h(TeamList, {
        teams: [makeTeam()],
        editLocked: true,
        lockReason: 'You are queued for a battle.',
        onCreate,
        onDuplicate,
        onRename: vi.fn(),
        onDelete,
        onOpen,
        onStudy: vi.fn(),
      }),
    );
    expect(container.textContent).toMatch(/editing is disabled/i);
    expect(container.textContent).toContain('You are queued for a battle.');
    expect(buttonByText(/create team/i).disabled).toBe(true);
    expect(buttonByLabel(/^duplicate$/i).disabled).toBe(true);
    expect(buttonByLabel(/^delete$/i).disabled).toBe(true);
    expect(
      (container.querySelector('input[aria-label="Team name"]') as HTMLInputElement).disabled,
    ).toBe(true);
    expect(buttonByLabel(/^open$/i).disabled).toBe(false);
    await click(buttonByLabel(/^open$/i));
    expect(onOpen).toHaveBeenCalledWith('team-1');
  });
});

describe('TeamEditor screen (T057, T067, FR-029-FR-037, FR-045)', () => {
  it('renders loading, empty, error, and populated states', async () => {
    await mount(h(TeamEditor, { team: null, loading: true }));
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);

    await mount(h(TeamEditor, { team: null }));
    expect(container.querySelector('.state-empty')).not.toBeNull();
    expect(container.textContent).toMatch(/no team selected|select a team/i);

    await mount(h(TeamEditor, { team: null, error: 'Could not load team.' }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load team.',
    );

    await mount(h(TeamEditor, { team: makeTeam() }));
    expect(container.textContent).toContain('Water Squad');
    expect(container.textContent).toContain('Squirtle');
    const sharedTypeTrigger = container.querySelector(
      'button[aria-label="Shared type"]',
    ) as HTMLButtonElement;
    expect(sharedTypeTrigger).not.toBeNull();
    expect(sharedTypeTrigger.getAttribute('role')).toBe('combobox');
    expect(sharedTypeTrigger.getAttribute('data-value')).toBe('Water');
    expect(sharedTypeTrigger.querySelector('img.type-icon')).not.toBeNull();
    expect(container.querySelector('input[aria-label="Shared type"]')).toBeNull();
    expect(combobox('Team format').value).toBe('Gen 9 Monotype');
    expect(combobox('Team format').closest('.team-editor-header')).not.toBeNull();
    expect(sharedTypeTrigger.closest('.team-editor-header')).not.toBeNull();
    // Format and type are not repeated as badges/labels in the header or settings.
    expect(container.querySelector('.team-editor-format')).toBeNull();
    expect(container.querySelector('.team-format-badge')).toBeNull();
  });

  it('shows the Pokémon ID-style card with nickname placeholder, species and types at the top', async () => {
    const draftChanges = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));
    expect(container.textContent).not.toMatch(/Editing set/i);
    const card = container.querySelector('.set-editor-card') as HTMLElement;
    expect(card).not.toBeNull();
    const nickname = container.querySelector('input[aria-label="Nickname"]') as HTMLInputElement;
    expect(nickname).not.toBeNull();
    expect(nickname.value).toBe('');
    expect(nickname.placeholder).toBe('Squirtle');
    expect(nickname.getAttribute('autocomplete')).toBe('off');
    expect(nickname.getAttribute('style')).toBeNull();
    const nameMeta = card.querySelector('.set-editor-name-meta') as HTMLElement;
    expect(nameMeta).not.toBeNull();
    expect(nickname.nextElementSibling).toBe(nameMeta);
    expect(container.querySelector('.set-species-name')).toBeNull();
    expect(nameMeta.querySelector('.set-editor-types')?.textContent).toContain('Water');
    expect(card.querySelector('.set-editor-card-top')?.textContent).not.toMatch(/Editing set/i);
    expect(card.querySelector('.set-id-fields')).not.toBeNull();
    expect(card.querySelector('.current-item')).not.toBeNull();
    expect(card.querySelector('details.pokemon-stats-panel')).not.toBeNull();
    expect(card.querySelector('.moves-section')).not.toBeNull();
    expect(container.querySelector('.set-editor-panel')).toBeNull();
    expect(card.querySelector('.set-card-remove')).toBeNull();
    expect(container.querySelector('.set-tabs .set-tab-remove')).not.toBeNull();
    expect(container.querySelector('.set-tabs .set-tab-remove')?.getAttribute('aria-label')).toBe(
      'Remove Squirtle',
    );
    const addSlot = buttonByLabel(/^add pok/i);
    expect(addSlot.className).toContain('set-tab-add');
    expect(addSlot.closest('.set-tabs')).not.toBeNull();
    expect(addSlot.querySelector('.icon')).not.toBeNull();

    await act(async () => setInput(nickname, 'Bubbles'));
    await flush();
    expect(nickname.value).toBe('Bubbles');
    expect(container.querySelector('.set-species-name')?.textContent).toBe('Squirtle');
    expect(card.querySelector('.set-editor-types')?.textContent).toContain('Water');
    const rosterTab = container.querySelector('.set-tab') as HTMLButtonElement;
    expect(rosterTab.querySelector('.set-tab-name')?.textContent).toBe('Bubbles');
    expect(rosterTab.querySelector('.set-tab-sub')?.textContent).toBe('Water');
    expect(rosterTab.textContent).not.toContain('Lv.');
    expect(rosterTab.getAttribute('aria-label')).toBe('1. Bubbles — Water');
    expect(rosterTab.getAttribute('title')).toBe('Bubbles (Squirtle)');
  });

  it('uses app-styled icon controls in the Pokémon ID card including gender and a type-icon tera dropdown', async () => {
    const base = createSetForSpecies('Squirtle', 'Water');
    const team = makeTeam({
      sets: [{ ...base, gender: 'F', teraType: 'Fire' }],
    });
    await mount(h(TeamEditor, { team }));
    const card = container.querySelector('.set-editor-card') as HTMLElement;
    const genderControl = card.querySelector('.id-control-gender') as HTMLElement;
    expect(genderControl).not.toBeNull();
    expect(genderControl.getAttribute('data-gender')).toBe('F');
    const genderIcon = genderControl.querySelector('.id-control-icon') as SVGElement;
    expect(genderIcon).not.toBeNull();
    const genderTrigger = genderControl.querySelector(
      'button[aria-label="Gender"]',
    ) as HTMLButtonElement;
    expect(genderTrigger).not.toBeNull();
    expect(genderTrigger.getAttribute('role')).toBe('combobox');
    expect(genderTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(genderTrigger.textContent).toContain('Female');
    expect(genderControl.getAttribute('title')).toBeNull();
    expect(genderControl.querySelector('select')).toBeNull();
    const pickGender = async (label: string) => {
      await click(genderTrigger);
      const option = [...container.querySelectorAll('.gender-select-option')].find(
        (candidate) => candidate.querySelector('.gender-select-option-name')?.textContent === label,
      ) as HTMLButtonElement;
      expect(option).toBeTruthy();
      await click(option);
    };
    await click(genderTrigger);
    const genderMenu = container.querySelector('.gender-select-menu') as HTMLElement;
    expect(genderMenu).not.toBeNull();
    expect(genderMenu.getAttribute('role')).toBe('group');
    const genderOptions = [...genderMenu.querySelectorAll('.gender-select-option')];
    expect(
      genderOptions.map(
        (option) => option.querySelector('.gender-select-option-name')?.textContent,
      ),
    ).toEqual(['Random', 'Male', 'Female', 'Genderless']);
    expect(genderMenu.querySelector('.is-selected .gender-select-option-name')?.textContent).toBe(
      'Female',
    );
    await click(
      genderOptions.find(
        (option) => option.querySelector('.gender-select-option-name')?.textContent === 'Random',
      ) as HTMLButtonElement,
    );
    expect(container.querySelector('.gender-select-menu')).toBeNull();
    expect(genderControl.getAttribute('data-gender')).toBe('R');
    expect(genderTrigger.textContent).toContain('Random');
    expect(genderControl.querySelector('.id-control-icon path')?.getAttribute('d')).toContain(
      'M3 7h3.2',
    );
    await pickGender('Genderless');
    expect(genderControl.getAttribute('data-gender')).toBe('N');
    expect(genderTrigger.textContent).toContain('Genderless');
    await pickGender('Female');
    expect(genderControl.getAttribute('data-gender')).toBe('F');
    expect(genderTrigger.textContent).toContain('Female');

    const teraTrigger = card.querySelector('button[aria-label="Tera Type"]') as HTMLButtonElement;
    expect(teraTrigger).not.toBeNull();
    expect(teraTrigger.getAttribute('role')).toBe('combobox');
    expect(teraTrigger.getAttribute('data-value')).toBe('Fire');
    expect(teraTrigger.getAttribute('title')).toBeNull();
    expect(teraTrigger.querySelector('img.type-icon')).not.toBeNull();
    await click(teraTrigger);
    const teraMenu = container.querySelector('.tera-select-menu') as HTMLElement;
    expect(teraMenu).not.toBeNull();
    const teraSearch = teraMenu.querySelector(
      'input[aria-label="Search tera type"]',
    ) as HTMLInputElement;
    expect(teraSearch).not.toBeNull();
    expect(document.activeElement).toBe(teraSearch);
    const options = [...teraMenu.querySelectorAll('.tera-select-option')];
    expect(options).toHaveLength(19);
    expect(container.querySelector('.tera-select-option[data-value="Dragon"]')).not.toBeNull();
    expect(container.querySelector('.tera-select-option[data-value=""]')).not.toBeNull();
    for (const option of options) {
      expect(option.querySelector('.type-dropdown-option-name')?.textContent).toBeTruthy();
      if (option.getAttribute('data-value')) {
        expect(option.querySelector('img.type-icon')).not.toBeNull();
      }
    }
    await act(async () => setInput(teraSearch, 'drag'));
    await flush();
    const searchedTeraOptions = [...teraMenu.querySelectorAll('.tera-select-option')];
    expect(searchedTeraOptions.map((option) => option.getAttribute('data-value'))).toEqual([
      'Dragon',
    ]);
    expect(searchedTeraOptions[0]?.querySelector('img.type-icon')).not.toBeNull();
    expect(searchedTeraOptions[0]?.textContent).toContain('Dragon');
    await click(searchedTeraOptions[0]!);
    expect(container.querySelector('.tera-select-menu')).toBeNull();
    expect(teraTrigger.getAttribute('data-value')).toBe('Dragon');
    expect(teraTrigger.closest('.id-control-tera')?.getAttribute('data-type')).toBe('Dragon');
    await click(teraTrigger);
    await click(container.querySelector('.tera-select-option[data-value=""]')!);
    expect(teraTrigger.getAttribute('data-value')).toBe('');
    expect(teraTrigger.textContent).toContain('None');

    const abilityTrigger = card.querySelector('button[aria-label="Ability"]') as HTMLButtonElement;
    expect(abilityTrigger).not.toBeNull();
    expect(abilityTrigger.getAttribute('role')).toBe('combobox');
    expect(abilityTrigger.textContent).toContain('Torrent');
    expect(abilityTrigger.closest('.id-control')?.querySelector('.id-control-icon')).not.toBeNull();
    expect(card.querySelector('.id-shiny-toggle .id-shiny-icon')).not.toBeNull();
    const nature = container.querySelector('button[aria-label="Nature"]') as HTMLButtonElement;
    expect(nature).not.toBeNull();
    expect(nature.getAttribute('role')).toBe('combobox');
    expect(nature.textContent).toContain('Serious');
    expect(nature.closest('.id-control')?.querySelector('.id-control-icon')).not.toBeNull();
  });

  it('hides the dotted add Pokémon slot when the team already has six Pokémon', async () => {
    const sixSets = Array.from({ length: 6 }, () => createSetForSpecies('Squirtle', 'Water'));
    await mount(h(TeamEditor, { team: makeTeam({ sets: sixSets }) }));
    expect(container.querySelector('.set-tab-add')).toBeNull();
    expect(container.querySelectorAll('.set-tab-remove')).toHaveLength(6);
  });

  it('removes inline species and item search boxes and opens item search in a popup', async () => {
    await mount(h(TeamEditor, { team: makeTeam() }));
    expect(container.querySelector('input[aria-label="Species search"]')).toBeNull();
    expect(container.querySelector('input[aria-label="Item search"]')).toBeNull();
    expect(container.querySelector('.species-picker')).toBeNull();
    expect(container.querySelector('.item-picker')).toBeNull();
    expect(container.querySelector('.move-picker')).toBeNull();

    const itemSelect = container.querySelector('.current-item-select') as HTMLButtonElement;
    expect(itemSelect).not.toBeNull();
    expect(itemSelect.tagName).toBe('BUTTON');
    await click(itemSelect);
    const popup = container.querySelector('.item-search-popup') as HTMLElement;
    expect(popup).not.toBeNull();
    expect(popup.getAttribute('role')).toBe('dialog');
    expect(popup.getAttribute('aria-modal')).toBe('true');
    expect(popup.textContent).toContain('Replace item');
    expect(popup.getAttribute('aria-label')).toBe('Replace item');
    const itemSearch = popup.querySelector('input[aria-label="Item search"]') as HTMLInputElement;
    expect(itemSearch).not.toBeNull();
    expect(document.activeElement).toBe(itemSearch);
    expect(popup.querySelector('.item-picker')).not.toBeNull();
    expect(popup.querySelector('.move-search-popup-head button')).toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.item-search-popup')).toBeNull();
    expect(container.querySelector('input[aria-label="Item search"]')).toBeNull();

    await click(itemSelect);
    expect(container.querySelector('.item-search-popup')).not.toBeNull();
    await click(
      container.querySelector('.item-search-overlay .move-search-backdrop') as HTMLElement,
    );
    expect(container.querySelector('.item-search-popup')).toBeNull();
  });

  it('shows a dashed add-move outline when moves are missing and only reveals move search on click', async () => {
    const baseSet = createSetForSpecies('Squirtle', 'Water');
    await mount(
      h(TeamEditor, {
        team: makeTeam({ sets: [{ ...baseSet, moves: ['Surf'] }] }),
      }),
    );
    expect(container.querySelector('input[aria-label="Move search"]')).toBeNull();
    expect(container.querySelector('.move-picker')).toBeNull();
    const slot = buttonByLabel(/^add move$/i);
    expect(slot.className).toContain('add-move-slot');
    expect(slot.closest('li.selected-move-add-item')).not.toBeNull();
    expect(slot.closest('.selected-moves')).not.toBeNull();
    await click(slot);
    const popup = container.querySelector('.move-search-popup') as HTMLElement;
    expect(popup).not.toBeNull();
    expect(popup.getAttribute('role')).toBe('dialog');
    expect(popup.getAttribute('aria-modal')).toBe('true');
    expect(container.querySelector('.move-search-overlay')).not.toBeNull();
    expect(popup.querySelector('.move-search-popup-head button')).toBeNull();
    const input = container.querySelector('input[aria-label="Move search"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    expect(container.querySelector('.move-picker')).not.toBeNull();
    expect(container.querySelector('.add-move-slot')).toBeNull();

    await act(async () => setInput(input, 'protect'));
    await flush();
    const protect = [...container.querySelectorAll('.move-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Protect',
    ) as HTMLButtonElement;
    expect(protect).toBeTruthy();
    expect(protect.tagName).toBe('BUTTON');
    await click(protect);
    expect(container.querySelector('.move-search-popup')).toBeNull();
    expect(container.querySelector('input[aria-label="Move search"]')).toBeNull();
    expect(container.querySelector('.add-move-slot')).not.toBeNull();

    await click(buttonByLabel(/^add move$/i));
    expect(container.querySelector('.move-search-popup')).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.move-search-popup')).toBeNull();
    expect(container.querySelector('.add-move-slot')).not.toBeNull();

    render(null, container);
    await mount(h(TeamEditor, { team: makeTeam() }));
    expect(container.querySelector('.add-move-slot')).toBeNull();
    expect(container.querySelector('input[aria-label="Move search"]')).toBeNull();
  });

  it('opens replace popups from the selected move and current item boxes', async () => {
    const draftChanges = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));

    const surfCard = [...container.querySelectorAll('.selected-move')].find(
      (card) => card.querySelector('.selected-move-name')?.textContent === 'Surf',
    ) as HTMLElement;
    const surfSelect = surfCard.querySelector('.selected-move-select') as HTMLButtonElement;
    await click(surfSelect);
    const movePopup = container.querySelector('.move-search-popup') as HTMLElement;
    expect(movePopup).not.toBeNull();
    expect(movePopup.textContent).toContain('Replace move');
    expect(movePopup.getAttribute('aria-label')).toBe('Replace move');
    const moveSearch = movePopup.querySelector(
      'input[aria-label="Move search"]',
    ) as HTMLInputElement;
    expect(document.activeElement).toBe(moveSearch);
    const initialMoveLabels = [...movePopup.querySelectorAll('.picker-option-label')].map(
      (label) => label.textContent,
    );
    expect(initialMoveLabels).not.toContain('Surf');
    expect(initialMoveLabels).not.toContain('Protect');

    await act(async () => setInput(moveSearch, 'ice beam'));
    await flush();
    const iceBeamCard = [...movePopup.querySelectorAll('.move-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Ice Beam',
    ) as HTMLButtonElement | undefined;
    expect(iceBeamCard).toBeTruthy();
    await click(iceBeamCard!);
    expect(container.querySelector('.move-search-popup')).toBeNull();
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets[0]!.moves).toEqual([
      'Ice Beam',
      'Protect',
      'Tackle',
      'Water Gun',
    ]);

    const itemSelect = container.querySelector('.current-item-select') as HTMLButtonElement;
    expect(itemSelect.getAttribute('aria-label')).toBe('Replace item (currently Leftovers)');
    await click(itemSelect);
    const itemPopup = container.querySelector('.item-search-popup') as HTMLElement;
    expect(itemPopup).not.toBeNull();
    expect(itemPopup.textContent).toContain('Replace item');
    expect(itemPopup.getAttribute('aria-label')).toBe('Replace item');
    const itemSearch = itemPopup.querySelector(
      'input[aria-label="Item search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(itemSearch, 'choice band'));
    await flush();
    const choiceBand = [...itemPopup.querySelectorAll('.item-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Choice Band',
    ) as HTMLButtonElement | undefined;
    expect(choiceBand).toBeTruthy();
    await click(choiceBand!);
    expect(container.querySelector('.item-search-popup')).toBeNull();
    expect(container.querySelector('.current-item')?.textContent).toContain('Choice Band');
  });

  it('shows the same ability description tooltip on hover/focus and inside the ability dropdown', async () => {
    const pelipper = {
      ...createSetForSpecies('Pelipper', 'Water'),
      ability: 'Keen Eye',
    };
    await mount(h(TeamEditor, { team: makeTeam({ sets: [pelipper] }) }));
    const control = container.querySelector('.id-control-ability') as HTMLElement;
    const trigger = control.querySelector('button[aria-label="Ability"]') as HTMLButtonElement;
    const keenEye = getAbility('Keen Eye');
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('Keen Eye');
    expect(control.getAttribute('title')).toBeNull();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    await act(async () => {
      trigger.focus();
    });
    await flush();
    const tooltip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltip).not.toBeNull();
    expect(tooltip.closest('.tooltip-portal-host')).not.toBeNull();
    expect(control.contains(tooltip)).toBe(false);
    expect(trigger.getAttribute('aria-describedby')).toBe(tooltip.id);
    expect(tooltip.textContent).toContain('Keen Eye');
    expect(tooltip.textContent).toContain(keenEye.shortDesc || keenEye.desc);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(trigger.getAttribute('aria-describedby')).toBeNull();

    await act(async () => {
      control.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
    await act(async () => {
      control.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
    });
    await flush();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    await click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const menu = container.querySelector('.ability-select-menu') as HTMLElement;
    expect(menu).not.toBeNull();
    expect(menu.getAttribute('role')).toBe('group');
    const options = [...menu.querySelectorAll('.ability-select-option')];
    expect(
      options.map((option) => option.querySelector('.ability-select-option-name')?.textContent),
    ).toEqual(['Keen Eye', 'Drizzle', 'Rain Dish']);
    expect(menu.querySelector('.is-selected .ability-select-option-name')?.textContent).toBe(
      'Keen Eye',
    );
    expect(document.querySelector('.ability-detail-card')).toBeNull();
    expect(options[0]?.querySelector('.ability-select-option-desc')?.textContent).toContain(
      keenEye.shortDesc || keenEye.desc,
    );

    const drizzle = getAbility('Drizzle');
    const drizzleOption = options.find(
      (option) => option.querySelector('.ability-select-option-name')?.textContent === 'Drizzle',
    ) as HTMLElement;
    expect(drizzleOption.querySelector('.ability-select-option-desc')?.textContent).toContain(
      drizzle.shortDesc || drizzle.desc,
    );
    await act(async () => {
      drizzleOption.focus();
    });
    await flush();
    expect(drizzleOption.classList.contains('is-active')).toBe(true);
    expect(document.querySelector('.ability-detail-card')).toBeNull();
    await click(drizzleOption);
    expect(container.querySelector('.ability-select-menu')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('Drizzle');

    await act(async () => {
      control.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const hoverTooltip = document.querySelector('.ability-detail-card') as HTMLElement;
    expect(hoverTooltip).not.toBeNull();
    expect(hoverTooltip.textContent).toContain('Drizzle');
    expect(hoverTooltip.textContent).toContain(drizzle.shortDesc || drizzle.desc);
    expect(control.getAttribute('title')).toBeNull();
  });

  it('shows category, stats, and effect inline in each selected move box', async () => {
    expect(getMoveCategoryIcon('Physical')?.url).toContain('/sprites/categories/Physical.png');
    expect(getMoveCategoryIcon('special')?.url).toContain('/sprites/categories/Special.png');
    expect(getMoveCategoryIcon('Status')?.url).toContain('/sprites/categories/Status.png');
    expect(getMoveCategoryIcon('Unknown')).toBeNull();
    await mount(h(TeamEditor, { team: makeTeam() }));
    const cards = [
      ...container.querySelectorAll('.selected-moves .selected-move'),
    ] as HTMLElement[];
    expect(cards).toHaveLength(4);
    expect(container.querySelector('.selected-moves [role="tooltip"]')).toBeNull();
    const byName = (name: string) =>
      cards.find((card) => card.querySelector('.selected-move-name')?.textContent === name);
    const surf = getMove('Surf');
    const surfCard = byName('Surf');
    expect(surfCard).toBeTruthy();
    const surfSelect = surfCard!.querySelector('.selected-move-select') as HTMLButtonElement;
    expect(surfSelect).not.toBeNull();
    expect(surfSelect.tagName).toBe('BUTTON');
    expect(surfSelect.getAttribute('aria-label')).toBe('Replace Surf');
    const surfText = surfCard!.textContent ?? '';
    expect(surfText).toContain('Surf');
    expect(surfText).toContain('Water');
    expect(surfText).not.toContain('picker-meta-badge');
    const surfCategory = surfCard!.querySelector('img.move-category-icon') as HTMLImageElement;
    expect(surfCategory).not.toBeNull();
    expect(surfCategory.alt).toBe(surf.category);
    expect(surfCategory.getAttribute('src')).toContain(`/sprites/categories/${surf.category}.png`);
    expect(surfText).toContain('Power');
    expect(surfText).toContain('90');
    expect(surfText).toContain('Accuracy');
    expect(surfText).toContain('100%');
    expect(surfText).toContain('PP');
    expect(surfText).toContain(String(surf.pp));
    expect(surfText).toContain('Priority');
    expect(surfText).toContain(String(surf.priority));
    expect(surfText).toContain(surf.shortDesc || surf.desc);

    const protect = getMove('Protect');
    const protectCard = byName('Protect');
    const protectText = protectCard?.textContent ?? '';
    const protectCategory = protectCard?.querySelector(
      'img.move-category-icon',
    ) as HTMLImageElement;
    expect(protectCategory).not.toBeNull();
    expect(protectCategory.alt).toBe(protect.category);
    expect(protectCategory.getAttribute('src')).toContain(
      `/sprites/categories/${protect.category}.png`,
    );
    expect(protectText).toContain('Always');
    expect(protectText).toContain(protect.shortDesc || protect.desc);
    for (const card of cards) {
      expect(card.querySelector('.selected-move-stats')).not.toBeNull();
      expect(card.querySelector('.selected-move-desc')?.textContent).toBeTruthy();
    }
  });

  it('closes the add Pokémon popup with Escape without changing the team', async () => {
    const draftChanges = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));
    await click(buttonByLabel(/^add pok/i));
    expect(container.querySelector('.add-pokemon-popup')).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.add-pokemon-popup')).toBeNull();
    expect(container.querySelector('.set-tab-add')).not.toBeNull();
    expect(draftChanges).not.toHaveBeenCalled();
  });

  it('reorders Pokémon by keyboard and drag-and-drop while keeping the selected Pokémon', async () => {
    const draftChanges = vi.fn();
    const team = makeTeam({
      sets: [
        createSetForSpecies('Squirtle', 'Water'),
        createSetForSpecies('Pelipper', 'Water'),
        createSetForSpecies('Toxapex', 'Water'),
      ],
    });
    await mount(h(TeamEditor, { team, onDraftChange: draftChanges }));
    expect(container.textContent).not.toContain('Team roster');
    expect(container.textContent).not.toContain('Drag to reorder');
    const names = () =>
      [...container.querySelectorAll('.set-tab-name')].map((node) => node.textContent);
    expect(names()).toEqual(['Squirtle', 'Pelipper', 'Toxapex']);
    expect(container.querySelector('.set-tabs')?.textContent).not.toContain('Lv.');
    expect(container.querySelector('.set-tab-sub')?.textContent).toBe('Water');
    const firstTab = container.querySelector('.set-tab') as HTMLButtonElement;
    await act(async () => {
      firstTab.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }),
      );
    });
    await flush();
    expect(names()).toEqual(['Pelipper', 'Squirtle', 'Toxapex']);
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets.map((set) => set.species)).toEqual([
      'Pelipper',
      'Squirtle',
      'Toxapex',
    ]);
    expect(container.querySelector('.set-tab.is-selected .set-tab-name')?.textContent).toBe(
      'Squirtle',
    );

    const wraps = [...container.querySelectorAll('.set-tab-wrap')] as HTMLElement[];
    await act(async () => {
      wraps[2]!.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 0,
          clientY: 0,
        }),
      );
    });
    await act(async () => {
      wraps[0]!.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 0,
        }),
      );
    });
    await flush();
    expect(container.querySelector('.set-tab-wrap.is-dragging')).not.toBeNull();
    expect(container.querySelector('.set-tab-wrap.is-drag-over')).not.toBeNull();
    expect(container.querySelector('.team-settings-panel.is-reordering')).not.toBeNull();
    await act(async () => {
      wraps[0]!.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 0,
        }),
      );
    });
    await flush();
    expect(names()).toEqual(['Toxapex', 'Pelipper', 'Squirtle']);
    expect(container.querySelector('.set-tab.is-selected .set-tab-name')?.textContent).toBe(
      'Squirtle',
    );
    expect(container.querySelector('.set-tab-wrap.is-dragging')).toBeNull();

    render(null, container);
    const lockedChanges = vi.fn();
    await mount(h(TeamEditor, { team, editLocked: true, onDraftChange: lockedChanges }));
    const lockedWrap = container.querySelector('.set-tab-wrap') as HTMLElement;
    expect(lockedWrap.classList.contains('is-locked')).toBe(true);
    expect(lockedWrap.getAttribute('draggable')).toBeNull();
    const lockedTab = container.querySelector('.set-tab') as HTMLButtonElement;
    await act(async () => {
      lockedWrap.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 0,
          clientY: 0,
        }),
      );
      lockedWrap.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 0,
        }),
      );
      lockedWrap.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 0,
        }),
      );
    });
    await flush();
    expect(lockedChanges).not.toHaveBeenCalled();
    await act(async () => {
      lockedTab.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }),
      );
    });
    await flush();
    expect(lockedChanges).not.toHaveBeenCalled();
  });

  it('offers search/browse species, legal moves/abilities, items, and Monotype eligibility', async () => {
    const draftChanges = vi.fn();
    await mount(
      h(TeamEditor, {
        team: makeTeam(),
        onDraftChange: draftChanges,
        onCreate: vi.fn(),
      }),
    );
    await click(buttonByLabel(/^add pok/i));
    const addPopup = container.querySelector('.add-pokemon-popup') as HTMLElement;
    expect(addPopup).not.toBeNull();
    expect(addPopup.getAttribute('role')).toBe('dialog');
    expect(addPopup.getAttribute('aria-modal')).toBe('true');
    expect(addPopup.querySelector('.move-search-popup-head button')).toBeNull();
    const addSearch = addPopup.querySelector(
      'input[aria-label="Pokémon search"]',
    ) as HTMLInputElement;
    expect(addSearch).not.toBeNull();
    expect(document.activeElement).toBe(addSearch);
    expect(addPopup.querySelector('.species-picker')).not.toBeNull();
    const allWaterSpecies = searchSpecies('', { type: 'Water' });
    expect(allWaterSpecies.length).toBeGreaterThan(20);
    expect(addPopup.querySelectorAll('.species-picker .picker-card')).toHaveLength(
      allWaterSpecies.length,
    );
    // Blurring the search input (as when clicking the result scrollbar) keeps results open.
    await act(async () => addSearch.blur());
    await flush();
    expect(addPopup.querySelector('.species-picker')).not.toBeNull();
    await act(async () => addSearch.focus());
    await act(async () => setInput(addSearch, 'pelipper'));
    await flush();
    const addOptions = [...addPopup.querySelectorAll('.species-picker .picker-card')];
    const pelipper = addOptions.find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Pelipper',
    ) as HTMLButtonElement | undefined;
    expect(pelipper).toBeTruthy();
    expect(pelipper!.tagName).toBe('BUTTON');
    await click(pelipper!);
    expect(container.querySelector('.add-pokemon-popup')).toBeNull();
    expect(draftChanges).toHaveBeenCalled();
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets).toHaveLength(2);

    // Add another eligible Water species from the popup.
    await click(buttonByLabel(/^add pok/i));
    const secondPopup = container.querySelector('.add-pokemon-popup') as HTMLElement;
    const secondSearch = secondPopup.querySelector(
      'input[aria-label="Pokémon search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(secondSearch, 'squirtle'));
    await flush();
    const resultCards = [...secondPopup.querySelectorAll('.species-picker .picker-card')];
    const resultLabels = resultCards.map(
      (card) => card.querySelector('.picker-option-label')?.textContent,
    );
    expect(resultLabels).toContain('Squirtle');
    const squirtleCard = resultCards.find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Squirtle',
    ) as HTMLButtonElement;
    expect(squirtleCard.tagName).toBe('BUTTON');
    await click(squirtleCard);
    expect(container.querySelector('.add-pokemon-popup')).toBeNull();
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets).toHaveLength(3);

    // Ineligible species are flagged, not offered, in the add popup.
    await click(buttonByLabel(/^add pok/i));
    const eligibilityPopup = container.querySelector('.add-pokemon-popup') as HTMLElement;
    const eligibilitySearch = eligibilityPopup.querySelector(
      'input[aria-label="Pokémon search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(eligibilitySearch, 'pikachu'));
    await flush();
    expect(
      [...eligibilityPopup.querySelectorAll('.species-picker .picker-option-label')].map(
        (label) => label.textContent,
      ),
    ).not.toContain('Pikachu');
    expect(eligibilityPopup.textContent).toMatch(/not eligible for Water/i);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.add-pokemon-popup')).toBeNull();

    // Legal abilities only.
    const abilityTrigger = container.querySelector(
      'button[aria-label="Ability"]',
    ) as HTMLButtonElement;
    await click(abilityTrigger);
    const abilityOptions = [...container.querySelectorAll('.ability-select-option-name')].map(
      (option) => option.textContent,
    );
    expect(abilityOptions).toContain('Torrent');
    expect(abilityOptions).not.toContain('Static');
    expect(container.querySelector('.ability-select-menu')).not.toBeNull();
    await click(container.querySelector('.ability-select-option.is-selected') as HTMLButtonElement);
    expect(container.querySelector('.ability-select-menu')).toBeNull();

    // Legal moves only, loaded from shared dex with every learnable move listed.
    await click(buttonByLabel(/^add move$/i));
    await flush();
    const allSquirtleMoves = await getLearnableMoves('Squirtle');
    expect(allSquirtleMoves.length).toBeGreaterThan(20);
    expect(container.querySelectorAll('.move-picker .picker-card')).toHaveLength(
      allSquirtleMoves.length,
    );
    const moveSearch = container.querySelector(
      'input[aria-label="Move search"]',
    ) as HTMLInputElement;
    await act(async () => moveSearch.blur());
    await flush();
    expect(container.querySelector('.move-picker')).not.toBeNull();
    await act(async () => moveSearch.focus());
    await act(async () => setInput(moveSearch, 'surf'));
    await flush();
    expect(container.textContent).toMatch(/Surf/);
    const surfButton = [...container.querySelectorAll('.move-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Surf',
    ) as HTMLButtonElement | undefined;
    expect(surfButton).toBeTruthy();
    expect(surfButton!.tagName).toBe('BUTTON');
    await click(surfButton!);
    expect(draftChanges).toHaveBeenCalled();

    // Item search popup.
    await click(container.querySelector('.current-item-select') as HTMLButtonElement);
    const itemPopup = container.querySelector('.item-search-popup') as HTMLElement;
    expect(itemPopup).not.toBeNull();
    const itemSearch = itemPopup.querySelector(
      'input[aria-label="Item search"]',
    ) as HTMLInputElement;
    const allItems = searchItems('');
    expect(allItems.length).toBeGreaterThan(20);
    expect(itemPopup.querySelectorAll('.item-picker .picker-card')).toHaveLength(allItems.length);
    await act(async () => setInput(itemSearch, 'left'));
    await flush();
    const leftovers = [...itemPopup.querySelectorAll('.item-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Leftovers',
    ) as HTMLButtonElement | undefined;
    expect(leftovers).toBeTruthy();
    expect(leftovers!.tagName).toBe('BUTTON');
    await click(leftovers!);
    expect(container.querySelector('.item-search-popup')).toBeNull();
    expect(container.querySelector('.current-item')?.textContent).toContain('Leftovers');
  });

  it('enforces EV 0-252 / total 508 and IV 0-31 in a collapsible stats panel with bars and EV sliders', async () => {
    await mount(h(TeamEditor, { team: makeTeam() }));
    const card = container.querySelector('.set-editor-card');
    const panel = container.querySelector('details.pokemon-stats-panel') as HTMLDetailsElement;
    expect(panel).not.toBeNull();
    expect(panel.closest('.set-editor-card')).toBe(card);
    expect(panel.parentElement).toBe(card);
    expect(panel.querySelector('summary')?.textContent).toBe('Stats & Nature');
    expect(panel.querySelector('summary')?.textContent).not.toContain('EV');
    expect(panel.querySelector('summary')?.textContent).not.toContain('Serious Nature');
    expect(panel.querySelector('.stats-summary-chevron')).not.toBeNull();
    expect(panel.querySelectorAll('.stat-row[data-nature]')).toHaveLength(0);
    expect(panel.querySelectorAll('input[type="range"]')).toHaveLength(0);
    expect(panel.querySelectorAll('.stat-base .stat-bar')).toHaveLength(0);
    expect(panel.querySelectorAll('.stat-result .stat-composite-bar')).toHaveLength(6);
    expect(panel.querySelectorAll('.stat-composite-bar[role="slider"]')).toHaveLength(6);
    expect(panel.querySelectorAll('.stat-legend-item')).toHaveLength(5);
    expect(panel.querySelectorAll('.stat-final-tick')).toHaveLength(0);
    expect(panel.querySelector('.stat-drag-hint')).toBeNull();
    for (const stat of ['hp', 'atk', 'def', 'spa', 'spd', 'spe']) {
      const bar = panel.querySelector(`[data-stat="${stat}"] .stat-composite-bar`) as HTMLElement;
      expect(bar.querySelector('.stat-track .stat-segment.is-base')).not.toBeNull();
      expect(bar.querySelector('.stat-track .stat-segment.is-iv')).not.toBeNull();
      expect(bar.querySelector('.stat-track .stat-segment.is-ev')).not.toBeNull();
      expect(bar.querySelector('.stat-track .stat-segment.is-nature-nerf')).toBeNull();
      expect(bar.querySelector('.stat-track .stat-final-tick')).toBeNull();
      expect(bar.querySelector('.stat-ev-thumb')).not.toBeNull();
    }
    // A stat with no EV has no dark end cap that looks like a tiny EV segment.
    const noEvBar = panel.querySelector('[data-stat="spa"] .stat-composite-bar') as HTMLElement;
    expect(noEvBar.querySelector('.stat-final-tick')).toBeNull();
    expect(noEvBar.querySelector('.stat-ev-thumb')).not.toBeNull();
    expect(panel.querySelector('[data-stat="atk"] .stat-base-value')?.textContent).toBe('48');
    expect(
      panel.querySelector('button[aria-label="Nature"]')?.closest('details.pokemon-stats-panel'),
    ).toBe(panel);

    const evAtk = container.querySelector('input[aria-label="EV Atk"]') as HTMLInputElement;
    await act(async () => setInput(evAtk, '300'));
    expect(evAtk.value).toBe('252');
    expect(container.textContent).toMatch(/252/);
    expect(container.textContent).toMatch(/EV/i);

    const evSpe = container.querySelector('input[aria-label="EV Spe"]') as HTMLInputElement;
    await act(async () => setInput(evSpe, '300'));
    expect(evSpe.value).toBe('252');
    const evDef = container.querySelector('input[aria-label="EV Def"]') as HTMLInputElement;
    await act(async () => setInput(evDef, '10'));
    // Clamped to remaining total 508 (252+252=504 -> 4 remaining).
    expect(evDef.value).toBe('4');
    expect(container.textContent).toMatch(/508/);
    expect(panel.querySelector('.ev-budget')?.textContent?.replace(/\s+/g, ' ')).toContain('508');

    const evAtkSlider = panel.querySelector('[data-stat="atk"] .stat-composite-bar') as HTMLElement;
    const evDefSlider = panel.querySelector('[data-stat="def"] .stat-composite-bar') as HTMLElement;
    expect(evAtkSlider.getAttribute('role')).toBe('slider');
    expect(evAtkSlider.getAttribute('aria-valuemax')).toBe('252');
    expect(evAtkSlider.getAttribute('aria-valuenow')).toBe('252');
    // The total is maxed, so the only remaining EV movement is down.
    expect(evDefSlider.getAttribute('aria-valuemax')).toBe('4');
    expect(evDefSlider.getAttribute('aria-valuenow')).toBe('4');
    const widthSpy = vi
      .spyOn(evAtkSlider, 'getBoundingClientRect')
      .mockReturnValue({ width: 200 } as DOMRect);
    await act(async () => {
      evAtkSlider.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 0,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: 100,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          clientX: 100,
        }),
      );
    });
    await flush();
    expect(evAtk.value).toBe('252');
    await act(async () => {
      evAtkSlider.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 100,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: 90,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          clientX: 90,
        }),
      );
    });
    await flush();
    widthSpy.mockRestore();
    // Pointer travel matches the thumb's visual movement on the stat's own scale.
    expect(evAtk.value).toBe('209');
    // Freed budget becomes available to the other sliders.
    expect(
      (panel.querySelector('[data-stat="def"] .stat-composite-bar') as HTMLElement).getAttribute(
        'aria-valuemax',
      ),
    ).toBe('47');
    // Keyboard adjustment also respects the remaining budget.
    const refreshedAtkBar = panel.querySelector(
      '[data-stat="atk"] .stat-composite-bar',
    ) as HTMLElement;
    await act(async () => {
      refreshedAtkBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    await flush();
    expect(evAtk.value).toBe('252');
    expect(evAtkSlider.getAttribute('aria-valuemax')).toBe('252');

    const ivAtk = container.querySelector('input[aria-label="IV Atk"]') as HTMLInputElement;
    await act(async () => setInput(ivAtk, '40'));
    expect(ivAtk.value).toBe('31');

    const natureTrigger = container.querySelector(
      'button[aria-label="Nature"]',
    ) as HTMLButtonElement;
    expect(natureTrigger).not.toBeNull();
    expect(natureTrigger.getAttribute('role')).toBe('combobox');
    expect(natureTrigger.getAttribute('aria-expanded')).toBe('false');
    const atkBefore = Number(
      panel.querySelector('[data-stat="atk"] .stat-result strong')?.textContent,
    );
    await click(natureTrigger);
    expect(natureTrigger.getAttribute('aria-expanded')).toBe('true');
    const natureMenu = container.querySelector('.nature-select-menu') as HTMLElement;
    expect(natureMenu).not.toBeNull();
    expect(natureMenu.getAttribute('role')).toBe('group');
    const natureOptions = [...natureMenu.querySelectorAll('.nature-select-option')];
    expect(natureOptions).toHaveLength(25);
    const adamantOption = natureOptions.find(
      (option) => option.querySelector('.nature-select-option-name')?.textContent === 'Adamant',
    ) as HTMLButtonElement;
    expect(adamantOption).toBeTruthy();
    expect(adamantOption.querySelector('.nature-select-option-desc')?.textContent).toContain(
      'Raises Attack by 10% and lowers Sp. Atk by 10%.',
    );
    const seriousOption = natureOptions.find(
      (option) => option.querySelector('.nature-select-option-name')?.textContent === 'Serious',
    );
    expect(seriousOption?.querySelector('.nature-select-option-desc')?.textContent).toContain(
      'Neutral: no stats are raised or lowered.',
    );
    expect(natureMenu.querySelector('.nature-detail-card')).toBeNull();
    await click(adamantOption);
    expect(container.querySelector('.nature-select-menu')).toBeNull();
    const nature = container.querySelector('button[aria-label="Nature"]') as HTMLButtonElement;
    expect(nature.textContent).toContain('Adamant');
    const atkRow = panel.querySelector('[data-stat="atk"]') as HTMLElement;
    const spaRow = panel.querySelector('[data-stat="spa"]') as HTMLElement;
    const defRow = panel.querySelector('[data-stat="def"]') as HTMLElement;
    expect(atkRow.classList.contains('is-nature-buff')).toBe(true);
    expect(atkRow.getAttribute('data-nature')).toBe('buff');
    expect(atkRow.querySelector('.stat-nature-mark')?.textContent).toBe('+');
    expect(atkRow.querySelector('.stat-nature-mark')?.getAttribute('aria-label')).toBe(
      'Atk raised by nature',
    );
    expect(spaRow.classList.contains('is-nature-nerf')).toBe(true);
    expect(spaRow.getAttribute('data-nature')).toBe('nerf');
    expect(spaRow.querySelector('.stat-nature-mark')?.textContent).toBe('-');
    expect(spaRow.querySelector('.stat-nature-mark')?.getAttribute('aria-label')).toBe(
      'SpA lowered by nature',
    );
    expect(defRow.hasAttribute('data-nature')).toBe(false);
    expect(defRow.querySelector('.stat-nature-mark')).toBeNull();
    expect(atkRow.querySelector('.stat-segment.is-nature-buff')).not.toBeNull();
    expect(spaRow.querySelector('.stat-segment.is-nature-nerf')).not.toBeNull();
    expect(defRow.querySelector('.stat-segment.is-nature-buff')).toBeNull();
    expect(defRow.querySelector('.stat-segment.is-nature-nerf')).toBeNull();
    expect(atkRow.querySelector('.stat-result')?.getAttribute('aria-label')).toContain(
      'raised by nature',
    );
    const atkAfter = Number(atkRow.querySelector('.stat-result strong')?.textContent);
    expect(atkAfter).toBeGreaterThan(atkBefore);
    expect(panel.querySelector('summary')?.textContent).toBe('Stats & Nature');

    await act(async () => {
      nature.focus();
    });
    await flush();
    const natureTooltip = document.querySelector('.nature-detail-card') as HTMLElement;
    expect(natureTooltip).not.toBeNull();
    expect(natureTooltip.getAttribute('role')).toBe('tooltip');
    expect(nature.getAttribute('aria-describedby')).toBe(natureTooltip.id);
    expect(natureTooltip.textContent).toContain('Adamant Nature');
    expect(natureTooltip.textContent).toContain('Raises Attack by 10%');
    expect(natureTooltip.textContent).toContain('lowers Sp. Atk by 10%');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.nature-detail-card')).toBeNull();
  });

  it('proportions each stat bar so the maximum achievable value fills it to the end', async () => {
    let set = {
      ...createSetForSpecies('Squirtle', 'Water'),
      moves: ['Tackle'],
    };
    set = updateIv(updateEv(set, 'hp', MAX_STAT_EVS).set, 'hp', 31).set;
    set = updateNature(set, 'Adamant').set;
    set = updateEv(set, 'atk', MAX_STAT_EVS).set;
    expect(Object.values(set.evs).reduce((sum, value) => sum + value, 0)).toBe(MAX_TOTAL_EVS - 4);

    await mount(h(TeamEditor, { team: makeTeam({ sets: [set] }) }));
    const panel = container.querySelector('details.pokemon-stats-panel') as HTMLDetailsElement;
    const hpRow = panel.querySelector('[data-stat="hp"]') as HTMLElement;
    const atkRow = panel.querySelector('[data-stat="atk"]') as HTMLElement;
    expect(hpRow.getAttribute('data-stat-max')).toBe('292');
    expect(atkRow.getAttribute('data-stat-max')).toBe('214');

    const segmentEnd = (row: HTMLElement, selector: string) => {
      const segment = row.querySelector(selector) as HTMLElement;
      return parseFloat(segment.style.left) + parseFloat(segment.style.width);
    };
    // Max HP (31 IV, 252 EV) reaches the full bar.
    expect(segmentEnd(hpRow, '.stat-segment.is-ev')).toBeCloseTo(100, 5);
    expect(hpRow.querySelector('.stat-result strong')?.textContent).toBe('292');
    // Max Attack with a beneficial nature reaches the full bar including nature.
    expect(segmentEnd(atkRow, '.stat-segment.is-ev')).toBeCloseTo((195 / 214) * 100, 5);
    expect(segmentEnd(atkRow, '.stat-segment.is-nature-buff')).toBeCloseTo(100, 5);
    expect(atkRow.querySelector('.stat-result strong')?.textContent).toBe('214');
  });

  it('imports and exports Showdown text losslessly', async () => {
    const draftChanges = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));
    await click(buttonByText(/import & export/i));
    const transferAreas = container.querySelectorAll('#team-panel-import textarea');
    expect(transferAreas).toHaveLength(1);
    const importBox = container.querySelector(
      'textarea[aria-label="Showdown import and export text"]',
    ) as HTMLTextAreaElement;
    expect(importBox).not.toBeNull();
    expect(importBox.readOnly).toBe(false);
    expect(importBox.value).toContain('Squirtle');
    expect(buttonByLabel(/^paste from clipboard$/i)).not.toBeNull();
    expect(buttonByLabel(/^copy showdown text$/i)).not.toBeNull();
    const importButton = buttonByText(/^import$/i);
    expect(importButton.querySelector('.icon')).toBeNull();
    const importText = [
      'Pikachu @ Light Ball',
      'Ability: Static',
      'Tera Type: Electric',
      'EVs: 252 SpA / 4 SpD / 252 Spe',
      'Timid Nature',
      '- Thunderbolt',
      '- Quick Attack',
      '',
    ].join('\n');
    await act(async () => setInput(importBox, importText));
    await click(buttonByText(/^import$/i));
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets.map((set) => set.species)).toEqual([
      'Pikachu',
    ]);
    // The single box now shows the imported team's canonical Showdown text.
    const importedBox = container.querySelector(
      'textarea[aria-label="Showdown import and export text"]',
    ) as HTMLTextAreaElement;
    expect(importedBox.value).toContain('Pikachu @ Light Ball');
    await click(buttonByText(/^team editor$/i));
    expect(container.textContent).toContain('Pikachu');
    await click(buttonByText(/import & export/i));
    const exportBox = container.querySelector(
      'textarea[aria-label="Showdown import and export text"]',
    ) as HTMLTextAreaElement;
    expect(exportBox.value).toContain('Pikachu @ Light Ball');
    expect(exportBox.value).toContain('Ability: Static');
    expect(exportBox.value).toContain('Timid Nature');
    expect(exportBox.value).toContain('- Thunderbolt');
    expect(draftChanges).toHaveBeenCalled();
  });

  it('overwrites imported text on paste, replaces sets, and reports too many sets inline', async () => {
    const draftChanges = vi.fn();
    const team = makeTeam({
      sets: [
        { ...createSetForSpecies('Squirtle', 'Water'), moves: ['Surf'] },
        { ...createSetForSpecies('Pelipper', 'Water'), moves: ['Surf'] },
      ],
    });
    await mount(h(TeamEditor, { team, onDraftChange: draftChanges }));
    await click(buttonByText(/import & export/i));
    const box = container.querySelector(
      'textarea[aria-label="Showdown import and export text"]',
    ) as HTMLTextAreaElement;
    expect(box.value).toContain('Squirtle');
    expect(box.value).toContain('Pelipper');

    const pasted = [
      'Pikachu @ Light Ball',
      'Ability: Static',
      'EVs: 252 SpA / 4 SpD / 252 Spe',
      'Timid Nature',
      '- Thunderbolt',
      '',
    ].join('\n');
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: { getData: (type: string) => (type === 'text/plain' ? pasted : '') },
    });
    await act(async () => {
      box.dispatchEvent(pasteEvent);
    });
    await flush();
    // Pasting replaces the whole box (including the new team's previous default/export text).
    expect(box.value).toBe(pasted);
    expect(box.value).not.toContain('Squirtle');

    await click(buttonByText(/^import$/i));
    expect(draftChanges).toHaveBeenCalledTimes(1);
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets.map((set) => set.species)).toEqual([
      'Pikachu',
    ]);
    expect(container.querySelector('.transfer-status.is-ok')?.textContent).toContain(
      'Imported 1 Pokémon',
    );

    const sevenSets = Array.from(
      { length: 7 },
      () => 'Pikachu @ Light Ball\nAbility: Static\n- Thunderbolt',
    ).join('\n\n');
    const nextBox = container.querySelector(
      'textarea[aria-label="Showdown import and export text"]',
    ) as HTMLTextAreaElement;
    await act(async () => setInput(nextBox, sevenSets));
    await click(buttonByText(/^import$/i));
    const error = container.querySelector('.transfer-status.is-error');
    expect(error?.textContent).toContain('found 7 Pokémon sets');
    expect(error?.textContent).toContain('at most 6');
    expect(error?.textContent).toContain('Remove 1 set');
    // Failed import leaves the team untouched and keeps the pasted text in the box.
    expect(draftChanges).toHaveBeenCalledTimes(1);
    expect(nextBox.value).toContain('Pikachu @ Light Ball');
  });

  it('starts an empty team with no sets and an empty transfer box', async () => {
    const emptyTeam = makeTeam({ sets: [], showdownText: '' });
    await mount(h(TeamEditor, { team: emptyTeam }));
    expect(container.textContent).toContain('No Pokémon sets yet');
    expect(container.querySelector('button[aria-label="Add Pokémon"]')).not.toBeNull();
    await click(buttonByText(/import & export/i));
    const box = container.querySelector(
      'textarea[aria-label="Showdown import and export text"]',
    ) as HTMLTextAreaElement;
    expect(box.value).toBe('');
    expect(box.getAttribute('placeholder')).toContain('Paste a team');
  });

  it('adds a Pokémon from the team editor when the new team has zero sets', async () => {
    const draftChanges = vi.fn(async () => {});
    const emptyTeam = makeTeam({ sets: [], showdownText: '' });
    await mount(h(TeamEditor, { team: emptyTeam, onDraftChange: draftChanges }));
    expect(container.textContent).toContain('No Pokémon sets yet');

    await click(container.querySelector('button[aria-label="Add Pokémon"]') as HTMLButtonElement);
    expect(container.querySelector('.add-pokemon-popup')).not.toBeNull();
    const search = container.querySelector(
      'input[aria-label="Pokémon search"]',
    ) as HTMLInputElement;
    expect(search).not.toBeNull();
    await act(async () => setInput(search, 'pelipper'));
    await flush();
    const card = [...container.querySelectorAll('.species-picker .picker-card')].find(
      (candidate) => candidate.querySelector('.picker-option-label')?.textContent === 'Pelipper',
    ) as HTMLButtonElement | undefined;
    expect(card).toBeTruthy();
    await click(card!);
    expect(draftChanges).toHaveBeenCalled();
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets.map((set) => set.species)).toEqual([
      'Pelipper',
    ]);
    expect(container.querySelector('.add-pokemon-popup')).toBeNull();
    expect(container.textContent).not.toContain('No Pokémon sets yet');
    expect(container.querySelector('input[aria-label="Nickname"]')).not.toBeNull();
  });

  it('searches the shared type in a dropdown with icon and text options and keeps only the selected icon', async () => {
    const draftChanges = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));
    const trigger = container.querySelector(
      'button[aria-label="Shared type"]',
    ) as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.getAttribute('data-value')).toBe('Water');
    expect(trigger.closest('.type-select')?.getAttribute('data-type')).toBe('Water');
    expect(trigger.querySelector('img.type-icon')).not.toBeNull();
    expect(trigger.querySelector('.type-dropdown-option-name')).toBeNull();

    expect(matchTypes('fi', MONOTYPE_TYPES)).toEqual([]);
    expect(matchTypes('fie', MONOTYPE_TYPES)).toEqual(['Fighting', 'Fire']);
    expect(matchTypes('watre', MONOTYPE_TYPES)).toContain('Water');
    expect(matchTypes('fyr', MONOTYPE_TYPES)).toEqual(['Fire']);

    await click(trigger);
    const menu = container.querySelector('.type-select-menu') as HTMLElement;
    expect(menu).not.toBeNull();
    const search = menu.querySelector('input[aria-label="Search shared type"]') as HTMLInputElement;
    expect(search).not.toBeNull();
    expect(document.activeElement).toBe(search);
    const allOptions = [...menu.querySelectorAll('.type-select-option')];
    expect(allOptions.length).toBeGreaterThan(0);
    for (const option of allOptions) {
      expect(option.querySelector('img.type-icon')).not.toBeNull();
      expect(option.querySelector('.type-dropdown-option-name')?.textContent).toBeTruthy();
    }

    await act(async () => setInput(search, 'fie'));
    await flush();
    const options = [...menu.querySelectorAll('.type-select-option')];
    expect(options.map((option) => option.getAttribute('data-value'))).toEqual([
      'Fighting',
      'Fire',
    ]);
    for (const option of options) {
      expect(option.getAttribute('data-type')).toBeTruthy();
      expect(option.querySelector('img.type-icon')).not.toBeNull();
      expect(option.querySelector('.type-dropdown-option-name')?.textContent).toBe(
        option.getAttribute('data-value'),
      );
    }
    const fire = menu.querySelector('.type-select-option[data-value="Fire"]') as HTMLButtonElement;
    await click(fire);
    expect(container.querySelector('.type-select-menu')).toBeNull();
    expect(trigger.getAttribute('data-value')).toBe('Fire');
    expect(trigger.closest('.type-select')?.getAttribute('data-type')).toBe('Fire');
    expect(trigger.querySelector('img.type-icon')).not.toBeNull();
    expect(trigger.querySelector('.type-dropdown-option-name')).toBeNull();
    expect(draftChanges).toHaveBeenCalled();

    // Typo-tolerant search plus Enter selects the matched type.
    await click(trigger);
    const reopened = container.querySelector('.type-select-menu') as HTMLElement;
    const reopenedSearch = reopened.querySelector(
      'input[aria-label="Search shared type"]',
    ) as HTMLInputElement;
    await act(async () => setInput(reopenedSearch, 'watre'));
    await flush();
    const typoOptions = [...reopened.querySelectorAll('.type-select-option')];
    expect(typoOptions.map((option) => option.getAttribute('data-value'))).toEqual(['Water']);
    await act(async () => {
      reopenedSearch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await flush();
    expect(container.querySelector('.type-select-menu')).toBeNull();
    expect(trigger.getAttribute('data-value')).toBe('Water');
  });

  it('builds non-Monotype formats without shared-type filtering and validates with that format', async () => {
    const draftChanges = vi.fn();
    const onSave = vi.fn(async () => {});
    const onValidateServer = vi.fn(async () => SERVER_ACCEPTED);
    await mount(
      h(TeamEditor, {
        team: makeTeam(),
        onDraftChange: draftChanges,
        onSave,
        onValidateServer,
      }),
    );
    expect(combobox('Team format').getAttribute('data-value')).toBe('gen9monotype');
    expect(combobox('Team format').value).toBe('Gen 9 Monotype');
    await chooseSearchable('Team format', 'gen9ou', 'ou');
    expect(combobox('Team format').getAttribute('data-value')).toBe('gen9ou');
    expect(combobox('Team format').value).toBe('OU');
    expect(container.querySelector('button[aria-label="Shared type"]')).toBeNull();
    expect(container.querySelector('.team-format-badge')).toBeNull();

    await click(buttonByLabel(/^add pok/i));
    const popup = container.querySelector('.add-pokemon-popup') as HTMLElement;
    const popupSearch = popup.querySelector(
      'input[aria-label="Pokémon search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(popupSearch, 'pikachu'));
    await flush();
    const options = [...popup.querySelectorAll('.species-picker .picker-option-label')].map(
      (label) => label.textContent,
    );
    expect(options).toContain('Pikachu');
    expect(popup.textContent).not.toMatch(/not eligible for/i);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.add-pokemon-popup')).toBeNull();

    expect(onValidateServer).not.toHaveBeenCalled();
    await click(buttonByLabel(/^save team$/i));
    await flush();
    expect(onValidateServer).toHaveBeenCalledTimes(1);
    expect((onValidateServer.mock.calls[0]![0] as Team).format).toBe('gen9ou');
    expect(draftChanges).toHaveBeenCalled();
    expect(
      container.querySelector('button[aria-label="Validation passed. Show details"]'),
    ).not.toBeNull();
  });

  it('shows the grouped all-generation format picker in the team editor', async () => {
    await mount(h(TeamEditor, { team: makeTeam() }));
    const input = combobox('Team format');
    await act(async () => {
      input.click();
    });
    await flush();
    expect(container.querySelectorAll('.format-picker-column')).toHaveLength(3);
    const sectionTitles = [...container.querySelectorAll('.format-picker-section-title')].map(
      (heading) => heading.textContent,
    );
    expect(sectionTitles).toEqual(
      expect.arrayContaining(['Singles', 'Doubles', 'Other Metagames']),
    );
    const optionValues = () =>
      [...container.querySelectorAll('.searchable-select-option')].map((option) =>
        option.getAttribute('data-value'),
      );
    expect(optionValues()).toEqual(
      expect.arrayContaining(['gen9monotype', 'gen9ou', 'gen9doublesou', 'gen8ou', 'gen1ou']),
    );
    expect(optionValues()).not.toContain('gen9randombattle');
    const generationButtons = [...container.querySelectorAll('.format-picker-gen-button')].map(
      (button) => button.textContent?.trim(),
    );
    expect(generationButtons).toEqual(expect.arrayContaining(['All', 'Gen 9', 'Gen 8', 'Gen 1']));
    expect(generationButtons).not.toContain('Gen 91');
    expect(generationButtons).not.toContain('Gen 92');
    expect(optionValues()).toContain('gen91v1');
    const gen8Button = [...container.querySelectorAll('.format-picker-gen-button')].find(
      (button) => button.textContent?.trim() === 'Gen 8',
    ) as HTMLButtonElement;
    await act(async () => {
      gen8Button.click();
    });
    await flush();
    expect(optionValues()).toContain('gen8ou');
    expect(optionValues()).not.toContain('gen9doublesou');
    expect(optionValues()).not.toContain('gen1ou');
    const allButton = [...container.querySelectorAll('.format-picker-gen-button')].find(
      (button) => button.textContent?.trim() === 'All',
    ) as HTMLButtonElement;
    await act(async () => {
      allButton.click();
    });
    await flush();
    expect(optionValues()).toContain('gen9doublesou');
    await act(async () => setInput(input, 'doubles ou'));
    await flush();
    expect(optionValues()).toEqual(expect.arrayContaining(['gen9doublesou']));
    expect(optionValues()).not.toContain('gen9ou');
  });

  it('edits the team name in an always-visible text box and keeps it in drafts and saves', async () => {
    const draftChanges = vi.fn();
    const onSave = vi.fn(async () => {});
    await mount(
      h(TeamEditor, {
        team: makeTeam(),
        onDraftChange: draftChanges,
        onSave,
      }),
    );
    const input = container.querySelector('input[aria-label="Team name"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('Water Squad');
    expect(
      [...container.querySelectorAll('.team-editor-actions button')].some(
        (button) => button.textContent?.trim() === 'Rename',
      ),
    ).toBe(false);
    await act(async () => setInput(input, '  New Squad  '));
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await flush();
    expect(input.value).toBe('New Squad');
    expect((draftChanges.mock.calls.at(-1)![0] as Team).name).toBe('New Squad');

    await click(buttonByLabel(/^save team$/i));
    expect((onSave.mock.calls.at(-1)![0] as Team).name).toBe('New Squad');

    // Escape restores the last committed name.
    await act(async () => setInput(input, 'Ignored'));
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(input.value).toBe('New Squad');

    // An empty name is rejected and restored on blur.
    await act(async () => setInput(input, '   '));
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await flush();
    expect(input.value).toBe('New Squad');
    expect(container.textContent).toMatch(/team name is required/i);
  });

  it('deletes the open team from the editor header only after confirmation', async () => {
    const onDelete = vi.fn(async () => {});
    await mount(h(TeamEditor, { team: makeTeam(), onDelete }));
    await click(buttonByLabel(/^delete team$/i));
    expect(onDelete).not.toHaveBeenCalled();
    await click(buttonByLabel(/^cancel delete$/i));
    expect(container.querySelector('button.button-danger')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();

    await click(buttonByLabel(/^delete team$/i));
    await click(buttonByLabel(/^confirm delete$/i));
    expect(onDelete).toHaveBeenCalledWith('team-1');

    render(null, container);
    await mount(h(TeamEditor, { team: makeTeam(), onDelete, editLocked: true }));
    expect(buttonByLabel(/^delete team$/i).disabled).toBe(true);
    expect(container.querySelector('button.button-danger')).toBeNull();
  });

  it('supports paste/import and copy/export of full Showdown text with shared-type detection', async () => {
    const clipboardText = [
      'Charizard @ Heavy-Duty Boots',
      'Ability: Blaze',
      'Tera Type: Fire',
      'EVs: 252 SpA / 4 SpD / 252 Spe',
      'Timid Nature',
      '- Flamethrower',
      '- Air Slash',
      '',
      'Cinderace @ Heavy-Duty Boots',
      'Ability: Libero',
      'EVs: 4 HP / 252 Atk / 252 Spe',
      'Jolly Nature',
      '- Pyro Ball',
      '- U-turn',
      '',
    ].join('\n');
    const writeText = vi.fn(async () => {});
    const readText = vi.fn(async () => clipboardText);
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, readText },
      configurable: true,
    });
    try {
      const draftChanges = vi.fn();
      await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));
      await click(buttonByText(/import & export/i));

      await click(buttonByLabel(/^paste from clipboard$/i));
      const importBox = container.querySelector(
        'textarea[aria-label="Showdown import and export text"]',
      ) as HTMLTextAreaElement;
      expect(importBox.value).toContain('Charizard @ Heavy-Duty Boots');
      expect(container.textContent).toMatch(/pasted from the clipboard/i);

      await click(buttonByText(/^import$/i));
      expect(container.textContent).toMatch(/shared type set to fire/i);
      await click(buttonByText(/^team editor$/i));
      expect(container.textContent).toContain('Charizard');
      expect(container.textContent).toContain('Cinderace');
      expect(
        container.querySelector('button[aria-label="Shared type"]')?.getAttribute('data-value'),
      ).toBe('Fire');
      expect(container.textContent).not.toMatch(/not eligible for Water/i);
      expect(draftChanges).toHaveBeenCalled();

      await click(buttonByText(/import & export/i));
      const exportBox = container.querySelector(
        'textarea[aria-label="Showdown import and export text"]',
      ) as HTMLTextAreaElement;
      expect(exportBox.value).toContain('Charizard @ Heavy-Duty Boots');
      expect(exportBox.value).toContain('Tera Type: Fire');
      expect(exportBox.value).toContain('Cinderace @ Heavy-Duty Boots');
      expect(exportBox.value).toContain('- Pyro Ball');

      await click(buttonByLabel(/^copy showdown text$/i));
      expect(writeText).toHaveBeenCalledWith(exportBox.value);
      expect(container.textContent).toMatch(/copied showdown export text/i);
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });

  it('copies the selected Pokemon in Showdown format and imports one from the clipboard in the details card', async () => {
    const clipboardSet = [
      'Sparky (Pikachu) (M) @ Light Ball',
      'Ability: Lightning Rod',
      'Tera Type: Ice',
      'EVs: 4 HP / 252 SpA / 252 Spe',
      'IVs: 0 Atk',
      'Timid Nature',
      'Shiny: Yes',
      '- Thunderbolt',
      '- Quick Attack',
      '',
    ].join('\n');
    const writeText = vi.fn(async () => {});
    const readText = vi.fn(async () => clipboardSet);
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, readText },
      configurable: true,
    });
    try {
      const draftChanges = vi.fn();
      await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));
      const card = container.querySelector('.set-editor-card') as HTMLElement;
      const actions = card.querySelector(
        '.set-editor-card-top .set-editor-card-actions',
      ) as HTMLElement;
      expect(actions).not.toBeNull();
      expect(actions.getAttribute('role')).toBe('group');
      const copyButton = actions.querySelector('.set-editor-copy-button') as HTMLButtonElement;
      const importButton = actions.querySelector('.set-editor-import-button') as HTMLButtonElement;
      expect(copyButton).not.toBeNull();
      expect(importButton).not.toBeNull();
      expect(copyButton.getAttribute('aria-label')).toBe('Copy Pokémon set');
      expect(importButton.getAttribute('aria-label')).toBe('Import Pokémon from clipboard');
      expect(copyButton.querySelector('.icon')).not.toBeNull();
      expect(importButton.querySelector('.icon')).not.toBeNull();
      // Copy is read-only and remains available while editing is locked; import is disabled.
      await click(copyButton);
      await flush();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copiedText = String(writeText.mock.calls[0]![0]);
      expect(copiedText).toContain('Squirtle @ Leftovers');
      expect(copiedText).toContain('Ability: Torrent');
      expect(copiedText).toContain('- Surf');
      expect(card.querySelector('.set-clipboard-status.is-ok')?.textContent).toContain(
        'Copied Squirtle in Showdown format to the clipboard.',
      );

      await click(importButton);
      await flush();
      expect(readText).toHaveBeenCalledTimes(1);
      expect(draftChanges).toHaveBeenCalled();
      const updatedCard = container.querySelector('.set-editor-card') as HTMLElement;
      expect(
        (updatedCard.querySelector('input[aria-label="Nickname"]') as HTMLInputElement).value,
      ).toBe('Sparky');
      expect(updatedCard.querySelector('.set-species-name')?.textContent).toBe('Pikachu');
      expect(updatedCard.textContent).toContain('Light Ball');
      expect(updatedCard.textContent).toContain('Thunderbolt');
      expect(updatedCard.textContent).toContain('Quick Attack');
      expect(updatedCard.querySelector('.set-clipboard-status.is-ok')?.textContent).toContain(
        'Imported Pikachu from the clipboard.',
      );
      const latest = draftChanges.mock.calls.at(-1)![0] as Team;
      expect(latest.sets[0]).toMatchObject({
        species: 'Pikachu',
        nickname: 'Sparky',
        ability: 'Lightning Rod',
        item: 'Light Ball',
        teraType: 'Ice',
        shiny: true,
        moves: ['Thunderbolt', 'Quick Attack'],
      });
      const callCount = draftChanges.mock.calls.length;

      // Multiple clipboard sets are rejected clearly without replacing the selected Pokemon.
      readText.mockResolvedValueOnce(
        `${clipboardSet}\nCharizard @ Heavy-Duty Boots\nAbility: Blaze\n- Flamethrower`,
      );
      await click(importButton);
      await flush();
      expect(draftChanges).toHaveBeenCalledTimes(callCount);
      expect(container.querySelector('.set-clipboard-status.is-error')?.textContent).toContain(
        '2 Pokémon sets',
      );
      expect(
        (
          container.querySelector(
            '.set-editor-card input[aria-label="Nickname"]',
          ) as HTMLInputElement
        ).value,
      ).toBe('Sparky');

      // Import is disabled while editing is locked, while copying stays available.
      render(null, container);
      await mount(h(TeamEditor, { team: makeTeam(), editLocked: true }));
      const lockedCopy = container.querySelector('.set-editor-copy-button') as HTMLButtonElement;
      const lockedImport = container.querySelector(
        '.set-editor-import-button',
      ) as HTMLButtonElement;
      expect(lockedCopy.disabled).toBe(false);
      expect(lockedImport.disabled).toBe(true);
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });

  it('validates automatically on save, with green pass and red ! failure status next to Save', async () => {
    const onSave = vi.fn(async () => {});
    const onValidateServer = vi.fn(async () => SERVER_ACCEPTED);
    await mount(h(TeamEditor, { team: makeTeam(), onSave, onValidateServer }));
    expect(
      [...container.querySelectorAll('button')].some(
        (button) => button.textContent?.trim() === 'Validate',
      ),
    ).toBe(false);
    expect(container.querySelector('.validation-bubble-anchor')).toBeNull();
    expect(onValidateServer).not.toHaveBeenCalled();

    await click(buttonByLabel(/^save team$/i));
    await flush();
    expect(onValidateServer).toHaveBeenCalledTimes(1);
    const passed = container.querySelector(
      'button[aria-label="Validation passed. Show details"]',
    ) as HTMLButtonElement;
    expect(passed).not.toBeNull();
    expect(container.querySelector('#validation-bubble')).toBeNull();

    await click(passed);
    const bubble = container.querySelector('#validation-bubble') as HTMLElement;
    expect(bubble.textContent).toContain('Server validated');
    expect(bubble.textContent).toContain(
      'Server accepted - this team can be used to join the queue.',
    );
    expect(bubble.textContent).toMatch(/checked:/i);
    expect(bubble.textContent).toContain('Server validation');
    await click(container.querySelector('button[aria-label="Close validation details"]')!);
    expect(container.querySelector('#validation-bubble')).toBeNull();

    render(null, container);
    await mount(
      h(TeamEditor, {
        team: makeTeam(),
        onSave,
        onValidateServer: async () => SERVER_REJECTED,
      }),
    );
    await click(buttonByLabel(/^save team$/i));
    await flush();
    const failed = container.querySelector(
      'button[aria-label="Validation failed. Show errors"]',
    ) as HTMLButtonElement;
    expect(failed).not.toBeNull();
    expect(failed.className).toContain('is-failed');
    expect(failed.querySelector('.icon')).not.toBeNull();
    const failedBubble = container.querySelector('#validation-bubble') as HTMLElement;
    expect(failedBubble).not.toBeNull();
    expect(failedBubble.textContent).toContain('Rejected by server');
    expect(failedBubble.textContent).toContain('Pikachu is banned on Monotype.');
    expect(failedBubble.textContent).toContain(
      'Not accepted by the server - this team cannot be used to join the queue.',
    );
    await click(container.querySelector('button[aria-label="Close validation details"]')!);
    expect(container.querySelector('#validation-bubble')).toBeNull();
    await click(failed);
    expect(container.querySelector('#validation-bubble')?.textContent).toContain(
      'Pikachu is banned on Monotype.',
    );

    render(null, container);
    await mount(
      h(TeamEditor, {
        team: makeTeam(),
        onSave,
        onValidateServer: async () => ({
          verdict: 'error',
          messages: ['Server validation unavailable: not signed in.'],
          checkedAt: '2026-12-17T12:00:00.000Z',
          source: 'server',
        }),
      }),
    );
    await click(buttonByLabel(/^save team$/i));
    await flush();
    expect(
      container.querySelector('button[aria-label="Validation failed. Show errors"]'),
    ).not.toBeNull();
    expect(container.querySelector('#validation-bubble')?.textContent).toContain(
      'Server validation unavailable',
    );
  });

  it('is usable offline/signed out: saving succeeds without automatic validation', async () => {
    const onSave = vi.fn(async () => {});
    await mount(h(TeamEditor, { team: makeTeam(), onSave }));
    const nickname = container.querySelector('input[aria-label="Nickname"]') as HTMLInputElement;
    expect(nickname.disabled).toBe(false);
    await click(buttonByLabel(/^save team$/i));
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.validation-bubble-anchor')).toBeNull();
    expect(container.querySelector('.validation-status-button')).toBeNull();
  });

  it('does not validate until saved, hides stale status on edit, and revalidates on next save', async () => {
    const onSave = vi.fn(async () => {});
    const onValidateServer = vi.fn(async () => SERVER_ACCEPTED);
    await mount(
      h(TeamEditor, {
        team: makeTeam({ draft: true }),
        onSave,
        onValidateServer,
      }),
    );
    expect(onValidateServer).not.toHaveBeenCalled();
    expect(container.querySelector('.validation-status-button')).toBeNull();
    await click(buttonByLabel(/^save team$/i));
    await flush();
    expect(onValidateServer).toHaveBeenCalledTimes(1);
    expect(
      container.querySelector('button[aria-label="Validation passed. Show details"]'),
    ).not.toBeNull();

    const nickname = container.querySelector('input[aria-label="Nickname"]') as HTMLInputElement;
    await act(async () => setInput(nickname, 'Bubbles'));
    await flush();
    expect(container.querySelector('.validation-status-button')).toBeNull();
    await click(buttonByLabel(/^save team$/i));
    await flush();
    expect(onValidateServer).toHaveBeenCalledTimes(2);
    expect(
      container.querySelector('button[aria-label="Validation passed. Show details"]'),
    ).not.toBeNull();
  });

  it('restores drafts, autosaves changes, and leaves without an unsaved warning', async () => {
    const onBack = vi.fn();
    const onDraftChange = vi.fn();
    const restored = makeTeam({ draft: true });
    restored.sets = [{ ...restored.sets[0]!, nickname: 'Recovered' }];
    restored.showdownText = serializeShowdownTeam(restored.sets);
    await mount(h(TeamEditor, { team: restored, onBack, onDraftChange }));
    expect(container.textContent).toMatch(/draft restored/i);
    expect(
      (container.querySelector('input[aria-label="Nickname"]') as HTMLInputElement).value,
    ).toBe('Recovered');

    await click(container.querySelector('button[aria-label="Back to teams"]')!);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toMatch(/unsaved changes/i);
    expect(container.querySelector('.leave-guard')).toBeNull();
  });

  it('saves the latest unsaved edits as a draft when leaving the team builder', async () => {
    const onBack = vi.fn();
    const onDraftChange = vi.fn(async () => {});
    await mount(h(TeamEditor, { team: makeTeam(), onBack, onDraftChange }));
    const nickname = container.querySelector('input[aria-label="Nickname"]') as HTMLInputElement;
    await act(async () => setInput(nickname, 'Bubbles'));
    await flush();
    expect((onDraftChange.mock.calls.at(-1)![0] as Team).sets[0]!.nickname).toBe('Bubbles');

    const nameInput = container.querySelector('input[aria-label="Team name"]') as HTMLInputElement;
    await act(async () => setInput(nameInput, 'New Squad'));
    await flush();
    expect(onDraftChange.mock.calls.at(-1)![0].name).toBe('Water Squad');

    await click(container.querySelector('button[aria-label="Back to teams"]')!);
    expect(onBack).toHaveBeenCalledTimes(1);
    const savedDraft = onDraftChange.mock.calls.at(-1)![0] as Team;
    expect(savedDraft.name).toBe('New Squad');
    expect(savedDraft.draft).toBe(true);
    expect(container.querySelector('.leave-guard')).toBeNull();
    expect(container.textContent).not.toMatch(/unsaved changes/i);
    expect(
      [...container.querySelectorAll('button')].some((button) =>
        /stay in editor/i.test(button.textContent ?? ''),
      ),
    ).toBe(false);
  });

  it('removes the non-functional Official Showdown editor tab from the team panel', async () => {
    await mount(h(TeamEditor, { team: makeTeam() }));
    const tabs = [...container.querySelectorAll('.editor-mode-toggle [role="tab"]')].map((tab) =>
      tab.textContent?.trim(),
    );
    expect(tabs).toEqual(['Team editor', 'Import & export', 'Analyze']);
    expect(container.querySelector('#team-panel-tab-showdown')).toBeNull();
    expect(container.querySelector('[data-vendored-editor="true"]')).toBeNull();
    expect(container.textContent).not.toContain('Official Showdown editor');
  });

  it('allows removing the last team set back to an empty team and shows persisted server validation on reopen', async () => {
    const draftChanges = vi.fn();
    await mount(h(TeamEditor, { team: makeTeam(), onDraftChange: draftChanges }));
    const removeButton = container.querySelector('.set-tab-remove') as HTMLButtonElement;
    expect(removeButton.getAttribute('aria-label')).toBe('Remove Squirtle');
    await click(removeButton);
    expect(draftChanges).toHaveBeenCalled();
    expect((draftChanges.mock.calls.at(-1)![0] as Team).sets).toEqual([]);
    expect(container.textContent).toContain('No Pokémon sets yet');
    expect(container.querySelector('button[aria-label="Add Pokémon"]')).not.toBeNull();

    render(null, container);
    await mount(
      h(TeamEditor, {
        team: makeTeam({ validation: SERVER_ACCEPTED }),
      }),
    );
    const passed = container.querySelector(
      'button[aria-label="Validation passed. Show details"]',
    ) as HTMLButtonElement;
    expect(passed).not.toBeNull();
    await click(passed);
    expect(container.textContent).toContain('Server validated');
    expect(container.textContent).toMatch(/can be used to join the queue/i);
  });

  it('disables editing while queued/in battle and shows the lock notice', async () => {
    await mount(
      h(TeamEditor, {
        team: makeTeam(),
        editLocked: true,
        lockReason: 'You are in a battle.',
      }),
    );
    expect(container.textContent).toMatch(/editing is disabled/i);
    expect(container.textContent).toContain('You are in a battle.');
    const nickname = container.querySelector('input[aria-label="Nickname"]') as HTMLInputElement;
    expect(nickname.disabled).toBe(true);
    expect(container.querySelector('input[aria-label="Species search"]')).toBeNull();
    expect(container.querySelector('input[aria-label="Item search"]')).toBeNull();
    expect((container.querySelector('.current-item-select') as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(buttonByLabel(/^clear item$/i).disabled).toBe(true);
    expect(buttonByLabel(/^add pok/i).disabled).toBe(true);
    expect((container.querySelector('.set-tab-remove') as HTMLButtonElement).disabled).toBe(true);
    expect(buttonByLabel(/^save team$/i).disabled).toBe(true);
    await click(buttonByText(/import & export/i));
    const importBox = container.querySelector(
      'textarea[aria-label="Showdown import and export text"]',
    ) as HTMLTextAreaElement;
    expect(importBox.disabled).toBe(true);
  });

  it('uses front sprites in the teams library and team editor, reserving back sprites for the active battle Pokémon', async () => {
    const front = getSpeciesSprite('Gyarados');
    const back = getSpeciesSprite('Gyarados', { back: true });
    expect(front).not.toBeNull();
    expect(front!.url).not.toContain('ani-back');
    expect(back!.url).toContain('ani-back');
    const shinyFront = getSpeciesSprite('Gyarados', { shiny: true });
    const shinyBack = getSpeciesSprite('Gyarados', { back: true, shiny: true });
    expect(shinyFront!.url).toContain('ani-shiny');
    expect(shinyFront!.url).not.toContain('ani-back');
    expect(shinyBack!.url).toContain('ani-back-shiny');

    await mount(
      h(TeamList, {
        teams: [makeTeam()],
        onOpen: vi.fn(),
        onCreate: vi.fn(),
        onDuplicate: vi.fn(),
        onRename: vi.fn(),
        onDelete: vi.fn(),
        onStudy: vi.fn(),
      }),
    );
    const rosterSprites = [
      ...container.querySelectorAll('img.roster-sprite'),
    ] as HTMLImageElement[];
    expect(rosterSprites.length).toBeGreaterThan(0);
    for (const sprite of rosterSprites) expect(sprite.src).not.toContain('ani-back');

    await mount(h(TeamEditor, { team: makeTeam() }));
    const editorSprites = [
      ...container.querySelectorAll('.set-tab-sprite img, .set-editor-sprite'),
    ] as HTMLImageElement[];
    expect(editorSprites.length).toBeGreaterThan(0);
    for (const sprite of editorSprites) expect(sprite.src).not.toContain('ani-back');
  });

  it('uses shiny sprites for shiny sets in the editor, roster, team list, and toggles live', async () => {
    const shinyTeam = makeTeam({
      sets: [
        {
          ...createSetForSpecies('Squirtle', 'Water'),
          shiny: true,
          moves: ['Surf', 'Protect', 'Tackle', 'Water Gun'],
        },
        {
          ...createSetForSpecies('Pelipper', 'Water'),
          shiny: false,
          moves: ['Surf', 'Protect', 'Tackle', 'Water Gun'],
        },
      ],
    });
    await mount(h(TeamEditor, { team: shinyTeam }));
    const rosterSprites = [
      ...container.querySelectorAll('.set-tab-sprite img'),
    ] as HTMLImageElement[];
    expect(rosterSprites).toHaveLength(2);
    expect(rosterSprites[0]!.src).toContain('ani-shiny');
    expect(rosterSprites[1]!.src).not.toContain('ani-shiny');
    const portrait = container.querySelector('img.set-editor-sprite') as HTMLImageElement;
    expect(portrait.src).toContain('ani-shiny');

    const shinyToggle = container.querySelector('#set-shiny') as HTMLInputElement;
    expect(shinyToggle.checked).toBe(true);
    await act(async () => {
      shinyToggle.click();
    });
    await flush();
    expect(
      (container.querySelector('img.set-editor-sprite') as HTMLImageElement).src,
    ).not.toContain('ani-shiny');
    expect(
      (container.querySelectorAll('.set-tab-sprite img')[0] as HTMLImageElement).src,
    ).not.toContain('ani-shiny');

    await mount(
      h(TeamList, {
        teams: [shinyTeam],
        onOpen: vi.fn(),
        onCreate: vi.fn(),
        onDuplicate: vi.fn(),
        onRename: vi.fn(),
        onDelete: vi.fn(),
        onStudy: vi.fn(),
      }),
    );
    const listSprites = [...container.querySelectorAll('img.roster-sprite')] as HTMLImageElement[];
    expect(listSprites[0]!.src).toContain('ani-shiny');
    expect(listSprites[1]!.src).not.toContain('ani-shiny');
  });

  it('shows cached item sheet icons for the current item and item search results', async () => {
    const icon = getItemIcon('Leftovers');
    expect(icon).not.toBeNull();
    expect(icon!.url).toBe('https://play.pokemonshowdown.com/sprites/itemicons-sheet.png');
    expect(icon!.left).toBeLessThan(0);
    expect(icon!.top).toBeLessThan(0);
    expect(icon!.width).toBe(24);
    expect(icon!.height).toBe(24);
    expect(getItemIcon('')).toBeNull();

    await mount(h(TeamEditor, { team: makeTeam() }));
    const currentIcon = container.querySelector('.current-item .item-icon') as HTMLElement;
    expect(currentIcon).not.toBeNull();
    expect(currentIcon.style.backgroundImage).toContain('itemicons-sheet.png');
    expect(currentIcon.style.backgroundPosition).toBe(`${icon!.left}px ${icon!.top}px`);
    expect(currentIcon.style.imageRendering).toBe('pixelated');

    await click(container.querySelector('.current-item-select') as HTMLButtonElement);
    const itemSearch = container.querySelector(
      'input[aria-label="Item search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(itemSearch, 'left'));
    await flush();
    const leftoversCard = [...container.querySelectorAll('.item-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Leftovers',
    ) as HTMLElement | undefined;
    expect(leftoversCard).toBeTruthy();
    const pickerIcon = leftoversCard!.querySelector(
      '.picker-card-item-icon .item-icon',
    ) as HTMLElement;
    expect(pickerIcon).not.toBeNull();
    expect(pickerIcon.style.backgroundImage).toContain('itemicons-sheet.png');
    expect(pickerIcon.style.backgroundPosition).toBe(`${icon!.left}px ${icon!.top}px`);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.item-search-popup')).toBeNull();

    await click(buttonByLabel(/^clear item$/i));
    expect(container.querySelector('.current-item .item-icon')).toBeNull();
    expect(container.querySelector('.current-item')?.textContent).toContain('No item');
  });

  it('shows the selected item inline with the Pokémon data controls', async () => {
    await mount(h(TeamEditor, { team: makeTeam() }));
    const card = container.querySelector('.set-editor-card') as HTMLElement;
    const fields = card.querySelector('.set-id-fields') as HTMLElement;
    const itemControl = fields.querySelector('.current-item') as HTMLElement;
    expect(itemControl).not.toBeNull();
    expect(itemControl.classList.contains('id-control-item')).toBe(true);
    const itemTrigger = itemControl.querySelector('.current-item-select') as HTMLButtonElement;
    expect(itemTrigger).not.toBeNull();
    expect(itemControl.querySelector('.item-icon')).not.toBeNull();
    expect(itemControl.textContent).toContain('Leftovers');
    expect(itemTrigger.querySelector('.current-item-chevron')).toBeNull();
    expect(itemTrigger.querySelector('.icon')).toBeNull();
    expect(itemControl.querySelector('.current-item-desc')).toBeNull();
    expect(itemControl.querySelector('.current-item-fling')).toBeNull();
    expect(fields.querySelector('.id-shiny-toggle')).not.toBeNull();

    const leftovers = getItem('Leftovers');
    await act(async () => {
      itemTrigger.focus();
    });
    await flush();
    const itemTooltip = document.querySelector('.item-detail-card') as HTMLElement;
    expect(itemTooltip).not.toBeNull();
    expect(itemTooltip.getAttribute('role')).toBe('tooltip');
    expect(itemTrigger.getAttribute('aria-describedby')).toBe(itemTooltip.id);
    expect(itemTooltip.textContent).toContain('Leftovers');
    expect(itemTooltip.textContent).toContain(leftovers.shortDesc || leftovers.desc);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.item-detail-card')).toBeNull();
    await act(async () => {
      itemTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('.item-detail-card')).not.toBeNull();
    await act(async () => {
      itemTrigger.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
    });
    await flush();
    expect(document.querySelector('.item-detail-card')).toBeNull();

    await click(buttonByLabel(/^clear item$/i));
    expect(itemControl.querySelector('.item-icon')).toBeNull();
    expect(itemControl.textContent).toContain('No item');

    render(null, container);
    const emptyItemTeam = makeTeam({
      sets: [{ ...createSetForSpecies('Squirtle', 'Water'), item: '' }],
    });
    await mount(h(TeamEditor, { team: emptyItemTeam }));
    const emptyControl = container.querySelector('.set-id-fields .current-item') as HTMLElement;
    expect(emptyControl).not.toBeNull();
    expect(emptyControl.textContent).toContain('No item');
    expect(emptyControl.querySelector('.item-icon')).toBeNull();
  });

  it('always shows base stats, abilities, move stats, and item effects inline in search results', async () => {
    const baseSet = createSetForSpecies('Squirtle', 'Water');
    const moveTeam = makeTeam({
      sets: [{ ...baseSet, item: 'Leftovers', moves: ['Protect', 'Tackle'] }],
    });
    await mount(h(TeamEditor, { team: moveTeam }));
    await click(buttonByLabel(/^add pok/i));
    const addPopup = container.querySelector('.add-pokemon-popup') as HTMLElement;
    const addSearch = addPopup.querySelector(
      'input[aria-label="Pokémon search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(addSearch, 'squirtle'));
    await flush();
    const squirtleCard = [...addPopup.querySelectorAll('.species-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Squirtle',
    ) as HTMLButtonElement | undefined;
    expect(squirtleCard).toBeTruthy();
    expect(squirtleCard!.tagName).toBe('BUTTON');
    expect(squirtleCard!.querySelector('.picker-option-label')?.textContent).toBe('Squirtle');
    const squirtleText = squirtleCard!.textContent ?? '';
    expect(squirtleText).toContain('HP');
    expect(squirtleText).toContain('Atk');
    expect(squirtleText).toContain('Def');
    expect(squirtleText).toContain('SpA');
    expect(squirtleText).toContain('SpD');
    expect(squirtleText).toContain('Spe');
    expect(squirtleText).toContain('Base stat total');
    expect(squirtleText).toContain('314');
    expect(squirtleText).toContain('Torrent');
    expect(squirtleText).toContain('Rain Dish');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.add-pokemon-popup')).toBeNull();

    await click(buttonByLabel(/^add move$/i));
    const moveSearch = container.querySelector(
      'input[aria-label="Move search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(moveSearch, 'surf'));
    await flush();
    const surfCard = [...container.querySelectorAll('.move-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Surf',
    ) as HTMLButtonElement | undefined;
    expect(surfCard).toBeTruthy();
    expect(surfCard!.tagName).toBe('BUTTON');
    const moveCategoryIcon = surfCard!.querySelector('img.move-category-icon') as HTMLImageElement;
    expect(moveCategoryIcon).not.toBeNull();
    expect(moveCategoryIcon.alt).toBe(getMove('Surf').category);
    expect(moveCategoryIcon.getAttribute('src')).toContain(
      `/sprites/categories/${getMove('Surf').category}.png`,
    );
    const surfText = surfCard!.textContent ?? '';
    expect(surfText).toContain('Water');
    expect(surfText).toContain('Power');
    expect(surfText).toContain('90');
    expect(surfText).toContain('Accuracy');
    expect(surfText).toContain('100');
    expect(surfText).toContain('PP');
    expect(surfText).toContain('15');
    expect(surfText).toContain('Priority');
    expect(surfText).toContain(getMove('Surf').shortDesc || getMove('Surf').desc);

    await click(container.querySelector('.current-item-select') as HTMLButtonElement);
    const itemSearch = container.querySelector(
      'input[aria-label="Item search"]',
    ) as HTMLInputElement;
    await act(async () => setInput(itemSearch, 'left'));
    await flush();
    const leftoversCard = [...container.querySelectorAll('.item-picker .picker-card')].find(
      (card) => card.querySelector('.picker-option-label')?.textContent === 'Leftovers',
    ) as HTMLButtonElement | undefined;
    expect(leftoversCard).toBeTruthy();
    expect(leftoversCard!.tagName).toBe('BUTTON');
    expect(leftoversCard!.querySelector('.picker-option-label')?.textContent).toBe('Leftovers');
    expect(leftoversCard!.textContent).toContain(
      getItem('Leftovers').shortDesc || getItem('Leftovers').desc,
    );
    for (const card of container.querySelectorAll('.picker-card')) {
      expect(card.closest('details')).toBeNull();
      expect(card.querySelector('[hidden]')).toBeNull();
    }
  });

  it('composes filters with autocomplete suggestions for moves, items, and Pokemon', async () => {
    const baseSet = {
      ...createSetForSpecies('Squirtle', 'Water'),
      item: 'Leftovers',
      moves: ['Surf', 'Protect', 'Tackle', 'Water Gun'],
    };
    await mount(
      h(TeamEditor, {
        team: makeTeam({ sets: [{ ...baseSet, moves: ['Surf'] }] }),
        onDraftChange: vi.fn(),
      }),
    );

    const typeInto = async (input: HTMLInputElement, value: string) => {
      await act(async () => {
        input.focus();
        input.value = value;
        input.setSelectionRange(value.length, value.length);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await flush();
    };
    const pressKey = async (input: HTMLInputElement, key: string) => {
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
      await flush();
    };
    const resultLabels = (selector: string) =>
      [...container.querySelectorAll(`${selector} .picker-option-label`)].map(
        (label) => label.textContent,
      );

    // Move search: compose category -> special -> power >= 90 using Tab/Enter autocomplete.
    await click(buttonByLabel(/^add move$/i));
    const moveInput = container.querySelector(
      'input[aria-label="Move search"]',
    ) as HTMLInputElement;
    expect(moveInput).not.toBeNull();
    expect(moveInput.getAttribute('role')).toBe('combobox');
    expect(moveInput.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.filter-search-suggestions')).toBeNull();

    await typeInto(moveInput, 'cat');
    expect(moveInput.getAttribute('aria-expanded')).toBe('true');
    const keySuggestions = [...container.querySelectorAll('.filter-search-suggestion')];
    expect(
      keySuggestions.map(
        (item) => item.querySelector('.filter-search-suggestion-label')?.textContent,
      ),
    ).toEqual(['category:']);
    expect(container.querySelector('[role="listbox"]')).toBeNull();
    await pressKey(moveInput, 'Tab');
    expect(moveInput.value).toBe('category:');
    const categorySuggestions = [
      ...container.querySelectorAll('.filter-search-suggestion-label'),
    ].map((item) => item.textContent);
    expect(categorySuggestions).toEqual([
      'category:physical',
      'category:special',
      'category:status',
    ]);
    await pressKey(moveInput, 'ArrowDown');
    await pressKey(moveInput, 'Enter');
    expect(moveInput.value).toBe('category:special ');

    await typeInto(moveInput, `${moveInput.value}power`);
    expect(
      [...container.querySelectorAll('.filter-search-suggestion-label')].map(
        (item) => item.textContent,
      ),
    ).toEqual(['power>=', 'power<=', 'power>', 'power<', 'power=']);
    await pressKey(moveInput, 'Tab');
    expect(moveInput.value).toBe('category:special power>=');
    await typeInto(moveInput, `${moveInput.value}90`);
    expect(container.querySelector('.filter-search-suggestions')).toBeNull();
    const specialMoves = resultLabels('.move-picker');
    expect(specialMoves).toEqual(expect.arrayContaining(['Surf', 'Ice Beam', 'Hydro Pump']));
    expect(specialMoves).not.toContain('Aqua Tail');
    expect(specialMoves).not.toContain('Protect');
    expect(specialMoves).not.toContain('Water Gun');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.move-search-popup')).toBeNull();

    // Item search: click the text: suggestion and filter by effect/rules text.
    await click(container.querySelector('.current-item-select') as HTMLButtonElement);
    const itemInput = container.querySelector(
      'input[aria-label="Item search"]',
    ) as HTMLInputElement;
    await typeInto(itemInput, 'te');
    expect(
      [...container.querySelectorAll('.filter-search-suggestion-label')].map(
        (item) => item.textContent,
      ),
    ).toEqual(['text:']);
    await click(container.querySelector('.filter-search-suggestion') as HTMLButtonElement);
    expect(itemInput.value).toBe('text:');
    await typeInto(itemInput, 'text:restores');
    const items = resultLabels('.item-picker');
    expect(items).toEqual(expect.arrayContaining(['Leftovers', 'Black Sludge']));
    expect(items).not.toContain('Choice Band');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(container.querySelector('.item-search-popup')).toBeNull();

    // Pokemon search: ability filter autocomplete and combined type/speed filters.
    await click(buttonByLabel(/^add pok/i));
    const speciesInput = container.querySelector(
      'input[aria-label="Pokémon search"]',
    ) as HTMLInputElement;
    await typeInto(speciesInput, 'ab');
    expect(
      [...container.querySelectorAll('.filter-search-suggestion-label')].map(
        (item) => item.textContent,
      ),
    ).toEqual(['ability:']);
    await pressKey(speciesInput, 'Enter');
    expect(speciesInput.value).toBe('ability:');
    await typeInto(speciesInput, 'ability:torr');
    expect(
      [...container.querySelectorAll('.filter-search-suggestion-label')].map(
        (item) => item.textContent,
      ),
    ).toEqual(['ability:Torrent']);
    await pressKey(speciesInput, 'Tab');
    expect(speciesInput.value).toBe('ability:Torrent ');
    await typeInto(speciesInput, 'ability:Torrent type:water');
    const torrentSpecies = resultLabels('.species-picker');
    expect(torrentSpecies).toContain('Squirtle');
    expect(torrentSpecies).not.toContain('Pelipper');

    await typeInto(speciesInput, 'type:water type:flying speed>=70');
    const fastWaterFlyers = resultLabels('.species-picker');
    expect(fastWaterFlyers).toContain('Gyarados');
    expect(fastWaterFlyers).not.toContain('Pelipper');
    expect(fastWaterFlyers).not.toContain('Squirtle');
  });
});

describe('Tauri close-requested guard (T057, T068, FR-037)', () => {
  it('vetoes close when Team.draft is true until confirmed and preserves drafts', async () => {
    const preventDefault = vi.fn();
    const confirm = vi.fn(() => false);
    const destroy = vi.fn(async () => {});
    const team = makeTeam({ draft: true });
    const shouldVeto = shouldVetoClose([team]);
    expect(shouldVeto).toBe(true);
    await installCloseRequestedGuard({
      handler: (callback) => {
        callback({ preventDefault }, confirm, destroy);
        return () => {};
      },
      getTeams: () => [team],
      confirm: confirm as never,
    });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(destroy).not.toHaveBeenCalled();

    const preventDefault2 = vi.fn();
    const confirmYes = vi.fn(() => true);
    await installCloseRequestedGuard({
      handler: (callback) => {
        callback({ preventDefault: preventDefault2 }, confirmYes, destroy);
        return () => {};
      },
      getTeams: () => [team],
      confirm: confirmYes as never,
    });
    expect(preventDefault2).toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('keeps the Tauri capability allowed to destroy the window after a confirmed close', () => {
    const capability = JSON.parse(
      readFileSync(resolve(__dirname, '../../desktop/capabilities/default.json'), 'utf8'),
    ) as { permissions: string[] };
    expect(capability.permissions).toContain('core:event:allow-listen');
    expect(capability.permissions).toContain('core:event:allow-unlisten');
    expect(capability.permissions).toContain('core:window:allow-destroy');
  });

  it('allows close without prompting when no draft exists', async () => {
    const preventDefault = vi.fn();
    const confirm = vi.fn(() => false);
    expect(shouldVetoClose([makeTeam({ draft: false })])).toBe(false);
    await installCloseRequestedGuard({
      handler: (callback) => {
        callback(
          { preventDefault },
          confirm,
          vi.fn(async () => {}),
        );
        return () => {};
      },
      getTeams: () => [makeTeam({ draft: false })],
    });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });
});
