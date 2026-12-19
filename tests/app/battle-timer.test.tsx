// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { BattleTimer } from '../../app/src/components/BattleTimer';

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

async function mount(
  timer: {
    turnSecondsLeft: number | null;
    totalSecondsLeft: number | null;
    inGrace: boolean;
  } | null,
  props: { ticking?: boolean; canToggle?: boolean; onToggle?: () => void } = {},
) {
  await act(async () => {
    render(h(BattleTimer, { timer, ...props }), container);
  });
}

describe('BattleTimer display', () => {
  it('shows Not active when no timer is running', async () => {
    await mount(null);
    expect(container.querySelector('.battle-timer-value')?.textContent).toBe('Not active');
    expect(container.querySelector('.battle-timer-trigger')?.getAttribute('aria-label')).toBe(
      'Battle timer: not active',
    );
  });

  it('shows an active timer placeholder instead of "-s" when countdown values are pending', async () => {
    await mount({ turnSecondsLeft: null, totalSecondsLeft: null, inGrace: false });
    const trigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(trigger.textContent).toContain('On');
    expect(container.textContent).not.toContain('-s');
    await act(async () => {
      trigger.focus();
    });
    const tooltip = document.querySelector('.battle-timer-tooltip') as HTMLElement;
    expect(tooltip).not.toBeNull();
    expect(tooltip.textContent).not.toContain('-s');
    expect(tooltip.textContent).toContain('Turn timer');
    expect(tooltip.textContent).toContain('—');
    expect(trigger.getAttribute('aria-label')).toContain('pending');
  });

  it('shows turn/total seconds and grace period once timer values arrive', async () => {
    await mount({ turnSecondsLeft: 120, totalSecondsLeft: 300, inGrace: true });
    const trigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(trigger.textContent).toContain('120s');
    await act(async () => {
      trigger.focus();
    });
    const tooltip = document.querySelector('.battle-timer-tooltip') as HTMLElement;
    expect(tooltip.textContent).toContain('120s');
    expect(tooltip.textContent).toContain('300s');
    expect(tooltip.textContent).toContain('Yes');
  });
  it('starts and stops the timer from the trigger only when toggling is enabled', async () => {
    const onToggle = vi.fn();
    await mount(null, { canToggle: true, onToggle });
    const trigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-label')).toBe(
      'Battle timer: not active. Click to start timer.',
    );
    expect(trigger.getAttribute('aria-disabled')).toBeNull();
    await act(async () => {
      trigger.click();
    });
    expect(onToggle).toHaveBeenCalledTimes(1);
    await act(async () => {
      trigger.focus();
    });
    const tooltip = document.querySelector('.battle-timer-tooltip') as HTMLElement;
    expect(tooltip.textContent).toContain('Click to start timer');

    await mount(
      { turnSecondsLeft: 90, totalSecondsLeft: 300, inGrace: false },
      { canToggle: true, onToggle },
    );
    const activeTrigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(activeTrigger.getAttribute('aria-label')).toContain('Click to stop timer.');
    await act(async () => {
      activeTrigger.click();
    });
    expect(onToggle).toHaveBeenCalledTimes(2);
    await mount({ turnSecondsLeft: 90, totalSecondsLeft: 300, inGrace: false });
    const readOnlyTrigger = container.querySelector('.battle-timer-trigger') as HTMLButtonElement;
    expect(readOnlyTrigger.getAttribute('aria-disabled')).toBe('true');
    await act(async () => {
      readOnlyTrigger.click();
    });
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('counts down locally each second only while ticking', async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      nextId += 1;
      frames.set(nextId, callback);
      return nextId;
    });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id);
    });
    let now = 0;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const runLatestFrame = async (at: number) => {
      now = at;
      const latest = [...frames.entries()].at(-1);
      expect(latest).toBeDefined();
      frames.delete(latest![0]);
      await act(async () => {
        latest![1](at);
      });
    };
    try {
      await mount({ turnSecondsLeft: 5, totalSecondsLeft: 10, inGrace: false }, { ticking: true });
      expect(container.querySelector('.battle-timer-value')?.textContent).toBe('5s');
      expect(container.querySelector('.battle-timer')?.className).toContain('is-ticking');
      await runLatestFrame(1000);
      expect(container.querySelector('.battle-timer-value')?.textContent).toBe('4s');
      await runLatestFrame(2500);
      expect(container.querySelector('.battle-timer-value')?.textContent).toBe('3s');
      await act(async () => {
        (container.querySelector('.battle-timer-trigger') as HTMLButtonElement).focus();
      });
      expect(document.querySelector('.battle-timer-tooltip')?.textContent).toContain('8s');

      await mount({ turnSecondsLeft: 3, totalSecondsLeft: 8, inGrace: false }, { ticking: false });
      expect(frames.size).toBe(0);
      expect(container.querySelector('.battle-timer-value')?.textContent).toBe('3s');
      expect(container.querySelector('.battle-timer')?.className).not.toContain('is-ticking');
    } finally {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
      nowSpy.mockRestore();
    }
  });
});
