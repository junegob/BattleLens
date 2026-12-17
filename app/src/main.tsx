import { Component, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { render } from 'preact';
import './styles/base.css';
import { CoachFeed } from './screens/CoachFeed';
import { SignIn } from './screens/SignIn';
import { Lobby } from './screens/Lobby';
import { Battle } from './screens/Battle';
import { EmptyState, ErrorState } from './components/States';
import {
  SCREENS,
  SCREEN_IDS,
  navigation,
  type NavigationState,
  type ScreenId,
} from './state/navigation';
import { sessionStore, type AccountSession } from './state/session';
import { LobbyController, type LobbyTeam } from './state/lobby';
import { BattleStore, type BattleSnapshot } from './state/battle';
import { settingsStore } from './state/settings';
import { loadLobbyTeams } from './state/teams';
import { storageRead, storageWrite, subscribeWsEvents, wsSend } from './net/ipc';

export { EmptyState, ErrorState, LoadingState } from './components/States';

interface ErrorBoundaryProps {
  children: ComponentChildren;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  override componentDidCatch(error: Error): void {
    this.setState({ error });
  }

  override render() {
    if (this.state.error) {
      return (
        <ErrorState
          title="Screen error"
          message="This screen hit an unexpected error. Other parts of the app remain available."
          onRetry={() => this.setState({ error: null })}
        />
      );
    }
    return this.props.children;
  }
}

function useNavigationState(): NavigationState {
  const [state, setState] = useState<NavigationState>(() => navigation.get());
  useEffect(() => navigation.subscribe(setState), []);
  return state;
}

interface ScreenContentProps {
  screen: ScreenId;
  session: AccountSession;
  teams: LobbyTeam[];
  teamsLoading: boolean;
  teamsError: string | null;
  selectedTeamId: string | null;
  queued: boolean;
  lobbyError: string | null;
  battleSnapshot: BattleSnapshot | null;
  onSignIn: (username: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onReconnect: () => Promise<void>;
  onSelectTeam: (teamId: string) => void;
  onJoinQueue: (teamId: string) => Promise<void>;
  onCancelQueue: () => Promise<void>;
  battleActions: BattleActions;
}

interface BattleActions {
  chooseMove: (index: number) => Promise<void>;
  chooseSwitch: (slot: number) => Promise<void>;
  movePreview: (index: number, direction: -1 | 1) => Promise<void>;
  confirmPreview: () => Promise<void>;
  requestForfeit: () => void;
  confirmForfeit: () => Promise<void>;
  cancelForfeit: () => void;
  queueAgain: () => Promise<void>;
}

function renderScreen(props: ScreenContentProps) {
  const {
    screen,
    session,
    teams,
    teamsLoading,
    teamsError,
    selectedTeamId,
    queued,
    lobbyError,
    battleSnapshot,
    onSignIn,
    onSignOut,
    onReconnect,
    onSelectTeam,
    onJoinQueue,
    onCancelQueue,
    battleActions,
  } = props;

  if (screen === 'sign-in') {
    return (
      <SignIn
        session={session}
        loading={session.connectionState === 'reconnecting'}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        onReconnect={onReconnect}
      />
    );
  }
  if (screen === 'lobby') {
    return (
      <Lobby
        session={session}
        teams={teams}
        advertisedFormatIds={session.advertisedFormatIds}
        selectedTeamId={selectedTeamId}
        queued={queued}
        loading={teamsLoading}
        error={teamsError ?? lobbyError}
        onSelectTeam={onSelectTeam}
        onJoinQueue={onJoinQueue}
        onCancelQueue={onCancelQueue}
        onReconnect={onReconnect}
      />
    );
  }
  if (screen === 'battle') {
    return (
      <Battle
        battle={battleSnapshot}
        connectionState={session.connectionState}
        moderationNotice={session.moderationNotice}
        blocked={session.moderationBlocked}
        onChooseMove={battleActions.chooseMove}
        onChooseSwitch={battleActions.chooseSwitch}
        onMovePreview={battleActions.movePreview}
        onConfirmPreview={battleActions.confirmPreview}
        onRequestForfeit={battleActions.requestForfeit}
        onConfirmForfeit={battleActions.confirmForfeit}
        onCancelForfeit={battleActions.cancelForfeit}
        onQueueAgain={battleActions.queueAgain}
        onReconnect={onReconnect}
      />
    );
  }
  if (screen === 'coach-feed') {
    return (
      <article class="screen-panel" aria-labelledby={`screen-title-${screen}`}>
        <h2 id={`screen-title-${screen}`}>{SCREENS[screen].label}</h2>
        <CoachFeed
          cards={battleSnapshot?.cards ?? []}
          referenceEntries={battleSnapshot?.referenceEntries ?? []}
        />
      </article>
    );
  }
  const meta = SCREENS[screen];
  return (
    <article class="screen-panel" aria-labelledby={`screen-title-${screen}`}>
      <h2 id={`screen-title-${screen}`}>{meta.label}</h2>
      <p>{meta.description}</p>
      <EmptyState
        title="No content loaded"
        description="This screen will show its data once the related workflow is available."
      />
    </article>
  );
}

export function AppShell() {
  const state = useNavigationState();
  const meta = SCREENS[state.screen];
  const [session, setSession] = useState<AccountSession>(() => sessionStore.get());
  const [teams, setTeams] = useState<LobbyTeam[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(true);
  const [teamsError, setTeamsError] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [battleSnapshot, setBattleSnapshot] = useState<BattleSnapshot | null>(null);

  const lobbyRef = useRef<LobbyController | null>(null);
  const battleRef = useRef<BattleStore | null>(null);
  const teamsRef = useRef<LobbyTeam[]>([]);
  const selectedRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubSession = sessionStore.subscribe(setSession);

    const controller = new LobbyController({
      send: (message) => wsSend(message),
      canAct: () => {
        const current = sessionStore.get();
        return current.connectionState === 'connected' && !sessionStore.isActionBlocked();
      },
      advertisedFormatIds: sessionStore.get().advertisedFormatIds,
    });
    lobbyRef.current = controller;

    let unlisten: (() => void) | undefined;
    // All WebSocket events are processed strictly in arrival order so a close/kick event can never
    // race ahead of a final battle message (for example |win| followed by a socket close).
    let eventQueue: Promise<void> = Promise.resolve();
    const enqueue = (task: () => Promise<void> | void) => {
      eventQueue = eventQueue.then(task).catch(() => {});
    };

    const refreshLobbyFromSession = () => {
      controller.setAdvertisedFormatIds(sessionStore.get().advertisedFormatIds);
      setQueued(controller.isQueued());
    };

    const incomingBattleRoomId = (text: string): string | null => {
      const match = />battle-[^\s\n]+/.exec(text);
      return match ? match[0].slice(1) : null;
    };

    void subscribeWsEvents({
      onMessage: ({ text }) => {
        enqueue(async () => {
          const roomId = incomingBattleRoomId(text);
          if (roomId) {
            const current = battleRef.current;
            const currentId = current?.getSnapshot().battle.id ?? '';
            if (!current || (currentId && currentId !== roomId)) {
              const selected = teamsRef.current.find((team) => team.id === selectedRef.current);
              const store = new BattleStore({
                send: (message) => wsSend(message),
                storage: {
                  read: (path) => storageRead(path),
                  write: (path, contents) => storageWrite(path, contents),
                },
                teamUsed: selected
                  ? { id: selected.id, name: selected.name }
                  : { id: '', name: '' },
                battleId: roomId,
              });
              store.subscribe(setBattleSnapshot);
              battleRef.current = store;
              setBattleSnapshot(store.getSnapshot());
              navigation.navigate('battle');
            }
          }
          if (battleRef.current) {
            await battleRef.current.ingestServerStream(text);
          }
          await sessionStore.handleServerMessage(text);
          refreshLobbyFromSession();
          controller.handleServerMessage(text);
          setQueued(controller.isQueued());
        });
      },
      onClose: (event) => {
        enqueue(async () => {
          sessionStore.handleWsClose(event);
          refreshLobbyFromSession();
          if (battleRef.current) {
            await battleRef.current.handleDisconnect(event.reason || 'connection closed');
          }
        });
      },
      onError: (event) => {
        enqueue(() => sessionStore.handleTransportError(event.message));
      },
    }).then((fn) => {
      unlisten = fn;
    });

    void (async () => {
      try {
        const settings = await settingsStore.load();
        sessionStore.setServer({
          mode: settings.serverMode,
          localServerUrl: settings.localServerUrl,
        });
      } catch {
        // Default official server settings remain in effect.
      }
      await sessionStore.restoreOnLaunch();
    })();

    void (async () => {
      try {
        setTeamsLoading(true);
        const list = await loadLobbyTeams({ read: (path) => storageRead(path) });
        teamsRef.current = list;
        setTeams(list);
        const preferred = settingsStore.get().lastTeamId;
        const initial =
          (preferred && list.find((team) => team.id === preferred)?.id) ?? list[0]?.id ?? null;
        if (initial) {
          setSelectedTeamId(initial);
          selectedRef.current = initial;
          controller.selectTeam(initial);
        }
        setTeamsError(null);
      } catch {
        setTeamsError('Could not read saved teams.');
      } finally {
        setTeamsLoading(false);
      }
    })();

    return () => {
      unsubSession();
      unlisten?.();
    };
  }, []);

  const onSignIn = async (username: string, password: string): Promise<void> => {
    await sessionStore.signIn(username, password);
  };

  const onSignOut = async (): Promise<void> => {
    await sessionStore.signOut();
    battleRef.current = null;
    setBattleSnapshot(null);
    setQueued(false);
    lobbyRef.current?.selectTeam(selectedRef.current);
    navigation.navigate('sign-in');
  };

  const onReconnect = async (): Promise<void> => {
    try {
      await sessionStore.reconnect();
    } catch {
      // Session state exposes the plain-language reason; UI stays responsive.
    }
  };

  const onSelectTeam = (teamId: string): void => {
    setSelectedTeamId(teamId);
    selectedRef.current = teamId;
    lobbyRef.current?.selectTeam(teamId);
  };

  const onJoinQueue = async (teamId: string): Promise<void> => {
    const controller = lobbyRef.current;
    const team = teamsRef.current.find((candidate) => candidate.id === teamId);
    if (!controller || !team) return;
    controller.selectTeam(teamId);
    const result = await controller.joinQueue(team);
    setQueued(controller.isQueued());
    setLobbyError(result.ok ? null : (result.error ?? 'Could not join the queue.'));
  };

  const onCancelQueue = async (): Promise<void> => {
    const controller = lobbyRef.current;
    if (!controller) return;
    const result = await controller.cancelQueue();
    setQueued(controller.isQueued());
    setLobbyError(result.ok ? null : (result.error ?? 'Could not cancel the queue.'));
  };

  const battleActions: BattleActions = {
    chooseMove: async (index) => {
      await battleRef.current?.chooseMove(index);
    },
    chooseSwitch: async (slot) => {
      await battleRef.current?.chooseSwitch(slot);
    },
    movePreview: async (index, direction) => {
      battleRef.current?.movePreview(index, direction);
    },
    confirmPreview: async () => {
      await battleRef.current?.confirmTeamPreview();
    },
    requestForfeit: () => {
      battleRef.current?.requestForfeit();
    },
    confirmForfeit: async () => {
      await battleRef.current?.confirmForfeit();
    },
    cancelForfeit: () => {
      battleRef.current?.cancelForfeit();
    },
    queueAgain: async () => {
      battleRef.current = null;
      setBattleSnapshot(null);
      setLobbyError(null);
      navigation.navigate('lobby');
    },
  };

  return (
    <div class="app-shell">
      <header class="app-header">
        <div class="brand">
          <h1>ShowdownEnhanced</h1>
          <p class="brand-tagline">Monotype learning client</p>
        </div>
        <nav class="app-nav" aria-label="Screens">
          <ul class="nav-list">
            {SCREEN_IDS.map((screen) => {
              const screenMeta = SCREENS[screen];
              const active = state.screen === screen;
              return (
                <li key={screen}>
                  <button
                    type="button"
                    class={`nav-button${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navigation.navigate(screen)}
                  >
                    {screenMeta.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      <main class="app-main" id="main-content" tabIndex={-1}>
        <ErrorBoundary>
          <header class="screen-header">
            <h2>{meta.label}</h2>
            <p>{meta.description}</p>
          </header>
          {renderScreen({
            screen: state.screen,
            session,
            teams,
            teamsLoading,
            teamsError,
            selectedTeamId,
            queued,
            lobbyError,
            battleSnapshot,
            onSignIn,
            onSignOut,
            onReconnect,
            onSelectTeam,
            onJoinQueue,
            onCancelQueue,
            battleActions,
          })}
        </ErrorBoundary>
      </main>
    </div>
  );
}

export function App() {
  return <AppShell />;
}

const root = typeof document !== 'undefined' ? document.getElementById('app') : null;
if (root) {
  render(<App />, root);
}
