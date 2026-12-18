import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

const invokeMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import { TypeBadge, TypeIcon, TypeLabel, getTypeIcon } from '../../app/src/components/TypeIcon';
import { TypeMatchupBadges } from '../../app/src/components/TypeMatchupBadges';
import {
  computeTypeComboMatchups,
  formatTypeMultiplier,
} from '../../coach/src/rules/type-matchups';

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  invokeMock.mockReset();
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

describe('official type icons (loaded on demand and cached, never bundled)', () => {
  it('resolves type icons through @pkmn/img official URLs and keeps type text accessible', async () => {
    expect(getTypeIcon('Water')).toEqual({
      url: 'https://play.pokemonshowdown.com/sprites/types/Water.png',
      type: 'Water',
      w: 32,
      h: 14,
    });
    expect(getTypeIcon('fire')?.url).toBe(
      'https://play.pokemonshowdown.com/sprites/types/Fire.png',
    );
    expect(getTypeIcon('')).toBeNull();
    expect(getTypeIcon('   ')).toBeNull();

    await act(async () => {
      render(
        h(
          'div',
          {},
          h(TypeIcon, { type: 'Water' }),
          h(TypeBadge, { type: 'Water', class: 'mon-type-chip' }),
        ),
        container,
      );
    });
    await flush();

    const icon = container.querySelector('img.type-icon') as HTMLImageElement;
    expect(icon).not.toBeNull();
    expect(icon.getAttribute('src')).toBe(
      'https://play.pokemonshowdown.com/sprites/types/Water.png',
    );
    expect(icon.getAttribute('width')).toBe('32');
    expect(icon.getAttribute('height')).toBe('14');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.getAttribute('alt')).toBe('');
    const badge = container.querySelector('.type-badge.mon-type-chip') as HTMLElement;
    expect(badge.getAttribute('data-type')).toBe('Water');
    expect(badge.querySelector('img.type-icon')).not.toBeNull();
    expect(badge.textContent).toBe('Water');
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('loads type icons from the local sprite cache in the Tauri shell and falls back to text', async () => {
    const tauriWindow = window as unknown as { __TAURI_INTERNALS__?: unknown };
    const previous = tauriWindow.__TAURI_INTERNALS__;
    tauriWindow.__TAURI_INTERNALS__ = {};
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:type-icon-cache-test');
    URL.revokeObjectURL = vi.fn();
    invokeMock.mockResolvedValue({ mime: 'image/png', data: 'eA==', cached: false });
    try {
      await act(async () => {
        render(h(TypeBadge, { type: 'Fire' }), container);
      });
      await flush();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(invokeMock).toHaveBeenCalledWith('sprite_cache_fetch', {
        url: 'https://play.pokemonshowdown.com/sprites/types/Fire.png',
      });
      const icon = container.querySelector('img.type-icon') as HTMLImageElement;
      expect(icon).not.toBeNull();
      expect(icon.getAttribute('src')).toBe('blob:type-icon-cache-test');
      expect(container.textContent).toBe('Fire');
    } finally {
      if (previous === undefined) delete tauriWindow.__TAURI_INTERNALS__;
      else tauriWindow.__TAURI_INTERNALS__ = previous;
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('computes combined defensive and offensive matchups for single and dual type combos', () => {
    const charizard = computeTypeComboMatchups(['fire', 'Flying', 'Fire']);
    expect(charizard).not.toBeNull();
    expect(charizard!.types).toEqual(['Fire', 'Flying']);
    expect(charizard!.weakTo).toEqual([
      { type: 'Rock', multiplier: 4 },
      { type: 'Electric', multiplier: 2 },
      { type: 'Water', multiplier: 2 },
    ]);
    expect(charizard!.resists).toEqual([
      { type: 'Bug', multiplier: 0.25 },
      { type: 'Grass', multiplier: 0.25 },
      { type: 'Fairy', multiplier: 0.5 },
      { type: 'Fighting', multiplier: 0.5 },
      { type: 'Fire', multiplier: 0.5 },
      { type: 'Steel', multiplier: 0.5 },
    ]);
    expect(charizard!.immuneTo).toEqual([{ type: 'Ground', multiplier: 0 }]);
    expect(charizard!.strongAgainst).toEqual(['Bug', 'Fighting', 'Grass', 'Ice', 'Steel']);

    const pikachu = computeTypeComboMatchups(['electric']);
    expect(pikachu).toMatchObject({
      types: ['Electric'],
      weakTo: [{ type: 'Ground', multiplier: 2 }],
      resists: [
        { type: 'Electric', multiplier: 0.5 },
        { type: 'Flying', multiplier: 0.5 },
        { type: 'Steel', multiplier: 0.5 },
      ],
      immuneTo: [],
      strongAgainst: ['Flying', 'Water'],
    });

    expect(computeTypeComboMatchups(['Stellar'])).toBeNull();
    expect(computeTypeComboMatchups(['NotAType'])).toBeNull();
    expect(computeTypeComboMatchups([])).toBeNull();
    expect(formatTypeMultiplier(4)).toBe('4×');
    expect(formatTypeMultiplier(0.25)).toBe('0.25×');
    expect(formatTypeMultiplier(0)).toBe('0×');
  });

  it('shows a keyboard-accessible type matchup card on hover, focus, click, and Escape', async () => {
    await act(async () => {
      render(
        h(TypeMatchupBadges, {
          types: ['Fire', 'Flying'],
          badgeClass: 'mon-type-chip',
          id: 'test-type-tip',
        }),
        container,
      );
    });
    await flush();
    const trigger = container.querySelector('.type-matchup-trigger') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toBe('Fire / Flying type matchups');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(
      [...trigger.querySelectorAll('.type-badge')].map((badge) => badge.getAttribute('data-type')),
    ).toEqual(['Fire', 'Flying']);
    expect(document.querySelector('.type-matchup-card')).toBeNull();

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const tip = document.querySelector('#test-type-tip') as HTMLElement;
    expect(tip).not.toBeNull();
    expect(tip.getAttribute('role')).toBe('tooltip');
    expect(trigger.getAttribute('aria-describedby')).toBe('test-type-tip');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(tip.style.left).toMatch(/px$/);
    expect(tip.style.top).toMatch(/px$/);
    expect(tip.textContent).toContain('Type matchups');
    expect(
      tip
        .querySelector('[data-matchup="weak"] [data-type="Rock"]')
        ?.getAttribute('data-multiplier'),
    ).toBe('4');
    expect(tip.querySelector('[data-matchup="weak"]')?.textContent).toContain('4×');
    expect(tip.querySelector('[data-matchup="resist"]')?.textContent).toContain('Bug');
    expect(tip.querySelector('[data-matchup="resist"]')?.textContent).toContain('0.25×');
    expect(tip.querySelector('[data-matchup="immune"]')?.textContent).toContain('Ground');
    expect(tip.querySelector('[data-matchup="strong"]')?.textContent).toContain('Fighting');
    expect(container.contains(tip)).toBe(false);
    expect(document.body.contains(tip)).toBe(true);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('#test-type-tip')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      trigger.focus();
    });
    await flush();
    expect(document.querySelector('#test-type-tip')).not.toBeNull();
    await act(async () => {
      trigger.blur();
    });
    await flush();
    expect(document.querySelector('#test-type-tip')).toBeNull();

    await act(async () => {
      trigger.click();
    });
    await flush();
    expect(document.querySelector('#test-type-tip')).not.toBeNull();
    await act(async () => {
      trigger.click();
    });
    await flush();
    expect(document.querySelector('#test-type-tip')).toBeNull();

    // Inside another button or label, the trigger is a hover-only span instead of a nested button.
    await act(async () => {
      render(
        h(TypeMatchupBadges, {
          types: ['Water', 'Flying'],
          id: 'static-type-tip',
          interactive: false,
        }),
        container,
      );
    });
    await flush();
    const staticTrigger = container.querySelector('.type-matchup-trigger') as HTMLElement;
    expect(staticTrigger.tagName).toBe('SPAN');
    expect(container.querySelector('button.type-matchup-trigger')).toBeNull();
    await act(async () => {
      staticTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await flush();
    const staticTip = document.querySelector('#static-type-tip') as HTMLElement;
    expect(staticTip).not.toBeNull();
    expect(staticTip.querySelector('[data-matchup="weak"]')?.textContent).toContain('Electric');
    await act(async () => {
      staticTrigger.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
    });
    await flush();
    expect(document.querySelector('#static-type-tip')).toBeNull();

    // Stellar-only badges still render without a chart tooltip.
    await act(async () => {
      render(h(TypeMatchupBadges, { types: ['Stellar'], badgeClass: 'mon-type-chip' }), container);
    });
    await flush();
    expect(container.querySelector('.type-matchup-trigger')).toBeNull();
    expect(container.querySelector('.type-badge')?.textContent).toBe('Stellar');
  });

  it('falls back to the allowlisted remote type icon URL when the cache IPC fails', async () => {
    const tauriWindow = window as unknown as { __TAURI_INTERNALS__?: unknown };
    const previous = tauriWindow.__TAURI_INTERNALS__;
    tauriWindow.__TAURI_INTERNALS__ = {};
    invokeMock.mockRejectedValue(new Error('cache unavailable'));
    try {
      await act(async () => {
        render(h(TypeLabel, { type: 'Grass' }), container);
      });
      await flush();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      // After a cache failure the component falls back to the allowlisted remote URL.
      const icon = container.querySelector('img.type-icon') as HTMLImageElement;
      expect(icon).not.toBeNull();
      expect(icon.getAttribute('src')).toBe(
        'https://play.pokemonshowdown.com/sprites/types/Grass.png',
      );
      expect(container.textContent).toBe('Grass');
    } finally {
      if (previous === undefined) delete tauriWindow.__TAURI_INTERNALS__;
      else tauriWindow.__TAURI_INTERNALS__ = previous;
    }
  });
});
