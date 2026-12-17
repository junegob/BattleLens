import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

const invokeMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import { TypeBadge, TypeIcon, TypeLabel, getTypeIcon } from '../../app/src/components/TypeIcon';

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
