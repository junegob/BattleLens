// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
) {
  await act(async () => {
    render(h(BattleTimer, { timer }), container);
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
    const tooltip = container.querySelector('.battle-timer-tooltip') as HTMLElement;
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
    const tooltip = container.querySelector('.battle-timer-tooltip') as HTMLElement;
    expect(tooltip.textContent).toContain('120s');
    expect(tooltip.textContent).toContain('300s');
    expect(tooltip.textContent).toContain('Yes');
  });
});
