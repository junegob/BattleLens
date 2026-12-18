// Screen navigation state for the Battle Lens app shell.

export const SCREEN_IDS = [
  'sign-in',
  'lobby',
  'room',
  'spectate',
  'battle',
  'coach-feed',
  'team-list',
  'team-editor',
  'team-study',
  'history-list',
  'history-viewer',
  'settings-about',
] as const;

export type ScreenId = (typeof SCREEN_IDS)[number];

export interface ScreenMeta {
  id: ScreenId;
  label: string;
  description: string;
  /** Screens that are only meaningful while signed in / connected. */
  requiresConnection?: boolean;
}

export const SCREENS: Record<ScreenId, ScreenMeta> = {
  'sign-in': {
    id: 'sign-in',
    label: 'Sign in',
    description: 'Connect to Pokémon Showdown with your account.',
  },
  lobby: {
    id: 'lobby',
    label: 'Lobby',
    description: 'Choose an advertised game format and a validated team to join the queue.',
    requiresConnection: true,
  },
  room: {
    id: 'room',
    label: 'Room',
    description: 'View a joined Showdown room, share its room ID or link, and chat.',
    requiresConnection: true,
  },
  spectate: {
    id: 'spectate',
    label: 'Spectate',
    description: 'Watch active public Showdown battles without joining as a player.',
    requiresConnection: true,
  },
  battle: {
    id: 'battle',
    label: 'Battle',
    description: 'Play a battle with human-operated controls.',
    requiresConnection: true,
  },
  'coach-feed': {
    id: 'coach-feed',
    label: 'Battle Log',
    description: 'Retrospective explanations of what already happened in the battle.',
  },
  'team-list': {
    id: 'team-list',
    label: 'Teams',
    description: 'Your saved teams, usable offline.',
  },
  'team-editor': {
    id: 'team-editor',
    label: 'Team editor',
    description: 'Build and validate a team for any supported format.',
  },
  'team-study': {
    id: 'team-study',
    label: 'Team analysis',
    description: 'Static type matchups for your own saved team.',
  },
  'history-list': {
    id: 'history-list',
    label: 'History',
    description: 'Review your saved battle history offline.',
  },
  'history-viewer': {
    id: 'history-viewer',
    label: 'History viewer',
    description: 'Replay a saved battle log with its turn-by-turn explanations.',
  },
  'settings-about': {
    id: 'settings-about',
    label: 'Settings & About',
    description: 'Server selection, data version, and licence information.',
  },
};

export interface NavigationState {
  screen: ScreenId;
  params: Record<string, string>;
  history: ScreenId[];
}

export function isScreenId(value: string): value is ScreenId {
  return (SCREEN_IDS as readonly string[]).includes(value);
}

type NavigationListener = (state: NavigationState) => void;

export class NavigationStore {
  private state: NavigationState;
  private readonly listeners = new Set<NavigationListener>();

  constructor(initial: ScreenId = 'sign-in') {
    this.state = { screen: initial, params: {}, history: [initial] };
  }

  get(): NavigationState {
    return { ...this.state, params: { ...this.state.params }, history: [...this.state.history] };
  }

  navigate(screen: ScreenId, params: Record<string, string> = {}): void {
    if (this.state.screen === screen) {
      this.state = { ...this.state, params: { ...params } };
    } else {
      this.state = {
        screen,
        params: { ...params },
        history: [...this.state.history, screen],
      };
    }
    this.notify();
  }

  back(fallback: ScreenId = 'lobby'): void {
    if (this.state.history.length <= 1) {
      this.navigate(fallback);
      return;
    }
    const history = this.state.history.slice(0, -1);
    this.state = {
      screen: history[history.length - 1]!,
      params: {},
      history,
    };
    this.notify();
  }

  subscribe(listener: NavigationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snapshot = this.get();
    for (const listener of this.listeners) listener(snapshot);
  }
}

export const navigation = new NavigationStore('sign-in');
