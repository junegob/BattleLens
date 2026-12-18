import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('../../app/node_modules/@tauri-apps/api/event.js', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

import { CoachFeed } from '../../app/src/screens/CoachFeed';
import { createSettingsStore } from '../../app/src/state/settings';
import { createCoachSession } from '../../coach/src/index';
import { replayFixture } from '../../coach/src/replay';
import { basicBattle } from '../coach/fixtures/logs';
import { buildStressLog } from '../coach/fixtures/stress';

function memoryStorage() {
  const files = new Map<string, string>();
  return {
    files,
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      files.set(path, contents);
    },
  };
}

function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!;
}

function buildEventLog(turns = 14): string {
  const body: string[] = [];
  for (let turn = 1; turn <= turns; turn += 1) {
    if (turn > 1) body.push(`|turn|${turn}`);
    body.push(
      turn % 2 === 1
        ? '|move|p2a: Gyarados|Waterfall|p1a: Pikachu'
        : '|move|p2a: Gyarados|Dragon Dance|p2a: Gyarados',
    );
    if (turn % 2 === 1) {
      body.push(`|-damage|p1a: Pikachu|${Math.max(5, 100 - turn * 4)}/100`);
    } else {
      body.push('|-boost|p2a: Gyarados|atk|1');
      body.push('|-boost|p2a: Gyarados|spe|1');
    }
    if (turn % 3 === 0) {
      body.push('|-heal|p1a: Pikachu|60/100|[from] item: Leftovers');
    }
    body.push('|upkeep');
  }
  body.push('|win|PlayerA');
  return basicBattle(body.join('\n'));
}

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  invokeMock.mockReset();
  listenMock.mockReset();
  invokeMock.mockImplementation(async (command: unknown) => {
    if (command === 'storage_read' || command === 'credentials_load') return null;
    if (command === 'storage_list') return [];
    return undefined;
  });
  listenMock.mockResolvedValue(() => {});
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
  });
}

describe('app performance (SC-004, SC-010, 300+ turn responsiveness)', () => {
  it('renders coach cards within 1 s for at least 95% of live server events', async () => {
    const log = buildEventLog(16);
    const lines = log.split('\n').filter((line) => line.length > 0);
    const startIndex = lines.findIndex((line) => line.startsWith('|move|'));
    expect(startIndex).toBeGreaterThan(0);
    const session = createCoachSession('gen9monotype');
    session.pushServerMessage(lines.slice(0, startIndex).join('\n'));
    const store = createSettingsStore(memoryStorage());
    await store.load();

    const durations: number[] = [];
    let renderedCards = 0;
    for (const line of lines.slice(startIndex)) {
      const start = performance.now();
      let produced = 0;
      await act(async () => {
        produced = session.pushServerMessage(line).length;
        if (produced > 0) {
          render(
            h(CoachFeed, {
              cards: session.getCards(),
              referenceEntries: session.getReferenceEntries(),
              settings: store,
            }),
            container,
          );
          await Promise.resolve();
        }
      });
      const elapsed = performance.now() - start;
      renderedCards += produced;
      durations.push(elapsed);
    }

    expect(durations.length).toBeGreaterThan(50);
    expect(renderedCards).toBeGreaterThan(20);
    const underOneSecond = durations.filter((duration) => duration < 1000).length;
    const ratio = underOneSecond / durations.length;
    const p95 = percentile(durations, 0.95);
    expect(
      ratio,
      `only ${(ratio * 100).toFixed(1)}% of events rendered under 1 s`,
    ).toBeGreaterThanOrEqual(0.95);
    expect(p95, `p95 render latency ${p95.toFixed(1)} ms`).toBeLessThan(1000);
  });

  it('keeps a virtualized 300+ turn feed responsive with controls within 1 s and retains early cards', async () => {
    const log = buildStressLog();
    const result = replayFixture(log);
    expect(result.cards.length).toBeGreaterThan(900);
    expect(result.turns.length).toBeGreaterThan(300);

    const store = createSettingsStore(memoryStorage());
    await store.load();

    let start = performance.now();
    await act(async () => {
      render(
        h(CoachFeed, {
          cards: result.cards,
          referenceEntries: result.referenceEntries,
          settings: store,
          defaultViewMode: 'scrollable',
          autoFollow: false,
        }),
        container,
      );
      await Promise.resolve();
    });
    const initialRender = performance.now() - start;
    expect(
      initialRender,
      `initial 320-turn feed render ${initialRender.toFixed(1)} ms`,
    ).toBeLessThan(1000);

    const scroller = container.querySelector('.coach-feed-scroll') as HTMLElement;
    expect(scroller).not.toBeNull();
    expect(scroller.getAttribute('data-virtualized')).toBe('true');
    expect(container.querySelectorAll('.coach-card').length).toBeLessThan(30);
    expect(scroller.textContent).toContain('Start of battle');
    expect(scroller.textContent).toContain('Waterfall');

    start = performance.now();
    await act(async () => {
      scroller.scrollTop = 999999;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await Promise.resolve();
    });
    const scrollDown = performance.now() - start;
    expect(scrollDown, `scroll-to-end update ${scrollDown.toFixed(1)} ms`).toBeLessThan(1000);
    expect(scroller.textContent).toContain('Victory');
    expect(container.querySelectorAll('.coach-card').length).toBeLessThan(30);

    start = performance.now();
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await Promise.resolve();
    });
    const scrollUp = performance.now() - start;
    expect(scrollUp, `scroll-to-start update ${scrollUp.toFixed(1)} ms`).toBeLessThan(1000);
    expect(scroller.textContent).toContain('Waterfall');

    const toggle = container.querySelector('.coach-feed-toggle') as HTMLButtonElement;
    start = performance.now();
    await act(async () => {
      toggle.click();
      await Promise.resolve();
    });
    const hideUpdate = performance.now() - start;
    expect(hideUpdate, `hide feed control update ${hideUpdate.toFixed(1)} ms`).toBeLessThan(1000);
    expect(container.querySelector('.coach-card')).toBeNull();

    start = performance.now();
    await act(async () => {
      toggle.click();
      await Promise.resolve();
    });
    const showUpdate = performance.now() - start;
    expect(showUpdate, `show feed control update ${showUpdate.toFixed(1)} ms`).toBeLessThan(1000);
    expect(container.querySelector('.coach-card')).not.toBeNull();
    expect((container.querySelector('.coach-feed-scroll') as HTMLElement).textContent).toContain(
      'Waterfall',
    );

    // Early cards remain in the underlying ordered list (not discarded by virtualization).
    const early = result.cards.find(
      (card) => card.category === 'move' && card.title === 'Waterfall',
    );
    expect(early).toBeDefined();
    expect(early!.turn).toBe(1);
  });

  it('renders the usable main window sign-in within 3 s (SC-010)', async () => {
    const root = document.createElement('div');
    root.id = 'app';
    document.body.appendChild(root);
    const start = performance.now();
    await act(async () => {
      await import('../../app/src/main.tsx');
    });
    await flush();
    for (let attempt = 0; attempt < 20 && !root.querySelector('.auth-shell'); attempt += 1) {
      await flush();
    }
    const elapsed = performance.now() - start;
    expect(elapsed, `main window module + first render ${elapsed.toFixed(0)} ms`).toBeLessThan(
      3000,
    );
    expect(root.textContent).toContain('Battle Lens');
    expect(root.textContent).toContain('Sign in');
    expect(root.querySelector('.app-sidebar')).toBeNull();
    const username = root.querySelector('input[name="username"]') as HTMLInputElement;
    expect(username).not.toBeNull();
    username.focus();
    expect(document.activeElement).toBe(username);
    root.remove();
  });
});
