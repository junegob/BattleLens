import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import {
  AUTOMATIC_UPDATE_CHECK_INTERVAL_MS,
  useUpdateManager,
} from '../../app/src/state/update-manager';
import type { AvailableUpdate, UpdateService } from '../../app/src/state/updater';

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function makeUpdate(overrides: Partial<AvailableUpdate> = {}): AvailableUpdate {
  return {
    version: '0.2.0',
    currentVersion: '0.1.1',
    date: '2026-12-18T12:00:00.000Z',
    body: '- Added automatic update checks.',
    downloadAndInstall: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    ...overrides,
  };
}

function Harness({
  service,
  automaticChecks = true,
  intervalMs = AUTOMATIC_UPDATE_CHECK_INTERVAL_MS,
}: {
  service: UpdateService;
  automaticChecks?: boolean;
  intervalMs?: number;
}) {
  const manager = useUpdateManager(service, {
    automaticChecks,
    automaticCheckIntervalMs: intervalMs,
  });
  return h(
    'div',
    null,
    h('span', { class: 'phase' }, manager.phase),
    h('span', { class: 'version' }, manager.update?.version ?? ''),
  );
}

let container: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  render(null, container);
  container.remove();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('automatic update checks', () => {
  it('checks at boot and every 30 minutes without downloading or installing', async () => {
    const update = makeUpdate();
    const check = vi.fn(async () => update as AvailableUpdate | null);
    const relaunch = vi.fn(async () => {});
    const service: UpdateService = { check, relaunch };

    await act(async () => {
      render(h(Harness, { service }), container);
    });
    await flush();

    expect(AUTOMATIC_UPDATE_CHECK_INTERVAL_MS).toBe(30 * 60 * 1000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.phase')?.textContent).toBe('available');
    expect(container.querySelector('.version')?.textContent).toBe('0.2.0');
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
    expect(relaunch).not.toHaveBeenCalled();

    // The 30-minute check runs again and keeps the already-flagged update without re-downloading.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOMATIC_UPDATE_CHECK_INTERVAL_MS);
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);
    expect(container.querySelector('.version')?.textContent).toBe('0.2.0');
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
    expect(update.close).not.toHaveBeenCalled();

    // Unmounting closes the update handle and clears the timer.
    await act(async () => {
      render(null, container);
    });
    expect(update.close).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOMATIC_UPDATE_CHECK_INTERVAL_MS * 2);
    });
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('keeps checking every 30 minutes when no update is available and stays silent on errors', async () => {
    const check = vi
      .fn<() => Promise<AvailableUpdate | null>>()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(makeUpdate({ version: '0.3.0' }));
    const service: UpdateService = { check, relaunch: vi.fn(async () => {}) };

    await act(async () => {
      render(h(Harness, { service }), container);
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.phase')?.textContent).toBe('idle');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOMATIC_UPDATE_CHECK_INTERVAL_MS);
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);
    expect(container.querySelector('.phase')?.textContent).toBe('idle');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOMATIC_UPDATE_CHECK_INTERVAL_MS);
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(3);
    expect(container.querySelector('.phase')?.textContent).toBe('available');
    expect(container.querySelector('.version')?.textContent).toBe('0.3.0');
  });

  it('does not start automatic checks when disabled', async () => {
    const check = vi.fn(async () => null);
    const service: UpdateService = { check, relaunch: vi.fn(async () => {}) };
    await act(async () => {
      render(h(Harness, { service, automaticChecks: false }), container);
    });
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOMATIC_UPDATE_CHECK_INTERVAL_MS * 2);
    });
    await flush();
    expect(check).not.toHaveBeenCalled();
  });
});
