import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import {
  useBattleAttention,
  type WindowAttentionService,
} from '../../app/src/state/window-attention';
import type { BattleRequest, BattleSnapshot } from '../../app/src/state/battle';

function makeRequest(overrides: Partial<BattleRequest> = {}): BattleRequest {
  return {
    teamPreview: false,
    forceSwitch: false,
    wait: false,
    moves: [{ name: 'Thunderbolt', id: 'thunderbolt', pp: 24, maxpp: 24, disabled: false }],
    switches: [],
    ...overrides,
  };
}

function makeSnapshot(options: {
  id?: string;
  status?: 'preview' | 'active' | 'ended';
  turn?: number;
  request?: BattleRequest | null;
}): BattleSnapshot {
  const { id = 'battle-1', status = 'active', turn = 1, request = null } = options;
  return {
    battle: { id, status, turn },
    request,
  } as unknown as BattleSnapshot;
}

function Harness({
  snapshot,
  service,
}: {
  snapshot: BattleSnapshot | null;
  service: WindowAttentionService;
}) {
  useBattleAttention(snapshot, service);
  return null;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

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

describe('battle attention flashing', () => {
  it('flashes on battle found and on each new player turn while unfocused, then clears on focus', async () => {
    let focused = false;
    const service: WindowAttentionService = {
      isFocused: () => focused,
      request: vi.fn(async () => {}),
      clear: vi.fn(async () => {}),
    };
    const mount = async (snapshot: BattleSnapshot): Promise<void> => {
      await act(async () => {
        render(h(Harness, { snapshot, service }), container);
      });
      await flush();
    };

    await mount(makeSnapshot({ id: 'battle-1', status: 'preview', turn: 0 }));
    expect(service.request).toHaveBeenCalledTimes(1);

    // The opening preview request is folded into the battle-found flash.
    await mount(
      makeSnapshot({
        id: 'battle-1',
        status: 'preview',
        turn: 0,
        request: makeRequest({ teamPreview: true }),
      }),
    );
    expect(service.request).toHaveBeenCalledTimes(1);

    // A real new turn flashes.
    await mount(
      makeSnapshot({ id: 'battle-1', status: 'active', turn: 2, request: makeRequest() }),
    );
    expect(service.request).toHaveBeenCalledTimes(2);

    // Re-rendering the same request does not flash again.
    await mount(
      makeSnapshot({ id: 'battle-1', status: 'active', turn: 2, request: makeRequest() }),
    );
    expect(service.request).toHaveBeenCalledTimes(2);

    // Focus clears an active taskbar flash once.
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(service.clear).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(service.clear).toHaveBeenCalledTimes(1);

    // Focused turns do not flash; the next unfocused turn does.
    focused = true;
    await mount(
      makeSnapshot({
        id: 'battle-1',
        status: 'active',
        turn: 3,
        request: makeRequest({ rqid: 9 }),
      }),
    );
    expect(service.request).toHaveBeenCalledTimes(2);
    focused = false;
    await mount(
      makeSnapshot({
        id: 'battle-1',
        status: 'active',
        turn: 4,
        request: makeRequest({ rqid: 10 }),
      }),
    );
    expect(service.request).toHaveBeenCalledTimes(3);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(service.clear).toHaveBeenCalledTimes(2);
  });

  it('ignores waiting requests and flashes for a new battle id', async () => {
    const service: WindowAttentionService = {
      isFocused: () => false,
      request: vi.fn(async () => {}),
      clear: vi.fn(async () => {}),
    };
    const mount = async (snapshot: BattleSnapshot): Promise<void> => {
      await act(async () => {
        render(h(Harness, { snapshot, service }), container);
      });
      await flush();
    };

    await mount(makeSnapshot({ id: 'battle-1', request: makeRequest({ wait: true }) }));
    expect(service.request).toHaveBeenCalledTimes(1); // battle found itself flashes
    await mount(
      makeSnapshot({ id: 'battle-1', turn: 2, request: makeRequest({ wait: true, rqid: 2 }) }),
    );
    expect(service.request).toHaveBeenCalledTimes(1);

    await mount(makeSnapshot({ id: 'battle-2', status: 'preview' }));
    expect(service.request).toHaveBeenCalledTimes(2);

    await mount(makeSnapshot({ id: 'battle-2', status: 'ended', turn: 2 }));
    expect(service.request).toHaveBeenCalledTimes(2);
  });
});
