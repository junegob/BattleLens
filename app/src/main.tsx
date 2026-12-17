import { Component, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { render } from 'preact';
import './styles/base.css';
import { CoachFeed } from './screens/CoachFeed';
import { SignIn } from './screens/SignIn';
import { Lobby } from './screens/Lobby';
import { Battle } from './screens/Battle';
import { TeamList } from './screens/TeamList';
import { TeamEditor } from './screens/TeamEditor';
import { TeamStudy } from './screens/TeamStudy';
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
import { installCloseRequestedGuard } from './state/close-guard';
import {
  storageDelete,
  storageList,
  storageRead,
  storageWrite,
  subscribeWsEvents,
  wsSend,
} from './net/ipc';
import { createTeamStore, type Team, type ValidationResult } from '../../teambuilder/src/store';
import { createServerValidator } from '../../teambuilder/src/validation';

export { EmptyState, ErrorState, LoadingState } from './components/States';

const appTeamStore = createTeamStore({
  storage: {
    read: (path) => storageRead(path),
    write: (path, contents) => storageWrite(path, contents),
    delete: (path) => storageDelete(path),
    list: (dir) => storageList(dir),
  },
});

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

interface TeamActions {
  open: (teamId: string) => void;
  create: () => Promise<void>;
  duplicate: (teamId: string) => Promise<void>;
  rename: (teamId: string, name: string) => Promise<void>;
  remove: (teamId: string) => Promise<void>;
  study: (teamId: string) => void;
  refresh: () => Promise<void>;
  back: () => void;
  save: (team: Team) => Promise<void>;
  draftChange: (team: Team) => Promise<void>;
  discardDraft: (teamId: string) => Promise<void>;
  validateServer: (team: Team) => Promise<ValidationResult>;
  dirtyChange: (dirty: boolean) => void;
}

const NAV_SCREEN_IDS = SCREEN_IDS.filter((screen) => screen !== 'team-study');

interface ScreenContentProps {
  screen: ScreenId;
  studyTeamId: string | null;
  session: AccountSession;
  teams: LobbyTeam[];
  teamsLoading: boolean;
  teamsError: string | null;
  teamRecords: Team[];
  teamStoreLoading: boolean;
  teamStoreError: string | null;
  editorTeamId: string | null;
  editorKey: number;
  editLocked: boolean;
  lockReason: string | null;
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
  teamActions: TeamActions;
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
    studyTeamId,
    session,
    teams,
    teamsLoading,
    teamsError,
    teamRecords,
    teamStoreLoading,
    teamStoreError,
    editorTeamId,
    editorKey,
    editLocked,
    lockReason,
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
    teamActions,
  } = props;

  const battleActive = Boolean(battleSnapshot && battleSnapshot.battle.status !== 'ended');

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
  if (screen === 'team-list') {
    return (
      <TeamList
        teams={teamRecords}
        loading={teamStoreLoading && teamRecords.length === 0}
        error={teamStoreError}
        editLocked={editLocked}
        lockReason={lockReason}
        onOpen={teamActions.open}
        onCreate={teamActions.create}
        onDuplicate={teamActions.duplicate}
        onRename={teamActions.rename}
        onDelete={teamActions.remove}
        onStudy={teamActions.study}
        onRefresh={teamActions.refresh}
      />
    );
  }
  if (screen === 'team-editor') {
    const selected = teamRecords.find((team) => team.id === editorTeamId) ?? null;
    return (
      <TeamEditor
        key={editorKey}
        team={selected}
        loading={teamStoreLoading && !selected}
        error={teamStoreError}
        editLocked={editLocked}
        lockReason={lockReason}
        onSave={teamActions.save}
        onDraftChange={teamActions.draftChange}
        onDiscardDraft={teamActions.discardDraft}
        onBack={teamActions.back}
        onStudy={teamActions.study}
        onValidateServer={
          session.connectionState === 'connected' && Boolean(session.username)
            ? teamActions.validateServer
            : undefined
        }
        onDirtyChange={teamActions.dirtyChange}
      />
    );
  }
  if (screen === 'team-study') {
    const selected = teamRecords.find((team) => team.id === studyTeamId) ?? null;
    return (
      <TeamStudy
        team={selected}
        loading={teamStoreLoading && !selected}
        error={teamStoreError}
        blocked={queued || battleActive}
        onBack={() => navigation.navigate('team-list')}
        onRetry={teamActions.refresh}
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
  const [teamRecords, setTeamRecords] = useState<Team[]>([]);
  const [teamStoreLoading, setTeamStoreLoading] = useState(true);
  const [teamStoreError, setTeamStoreError] = useState<string | null>(null);
  const [editorTeamId, setEditorTeamId] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [editorDirty, setEditorDirty] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<{
    screen: ScreenId;
    params: Record<string, string>;
  } | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [battleSnapshot, setBattleSnapshot] = useState<BattleSnapshot | null>(null);

  const lobbyRef = useRef<LobbyController | null>(null);
  const battleRef = useRef<BattleStore | null>(null);
  const teamsRef = useRef<LobbyTeam[]>([]);
  const selectedRef = useRef<string | null>(null);
  const serverValidatorRef = useRef<ReturnType<typeof createServerValidator> | null>(null);
  const editorTeamIdRef = useRef<string | null>(null);

  useEffect(() => {
    editorTeamIdRef.current = editorTeamId;
  }, [editorTeamId]);

  useEffect(() => {
    const inBattle = Boolean(battleSnapshot && battleSnapshot.battle.status !== 'ended');
    appTeamStore.setEditLock({ queued, inBattle });
  }, [queued, battleSnapshot?.battle.status]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const setup = async () => {
      if (typeof window === 'undefined') return;
      const tauriWindow = window as unknown as {
        __TAURI_INTERNALS__?: unknown;
        __TAURI__?: unknown;
      };
      if (!tauriWindow.__TAURI_INTERNALS__ && !tauriWindow.__TAURI__) return;
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const appWindow = getCurrentWindow();
        const stop = await installCloseRequestedGuard({
          handler: (callback) => appWindow.onCloseRequested((event) => callback(event)),
          getTeams: () => appTeamStore.listTeams(),
          confirm: (message) => window.confirm(message),
          destroy: () => appWindow.destroy(),
        });
        if (disposed) stop();
        else unlisten = stop;
      } catch {
        // Close guard is only available inside the Tauri desktop shell.
      }
    };
    void setup();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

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
    serverValidatorRef.current = createServerValidator({
      send: (message) => wsSend(message),
      isSignedIn: () => {
        const current = sessionStore.get();
        return Boolean(current.username) && current.sessionId !== null;
      },
      isConnected: () => sessionStore.get().connectionState === 'connected',
      isBlocked: () => sessionStore.isActionBlocked(),
    });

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
          serverValidatorRef.current?.handleServerMessage(text);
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

    const syncTeamsFromStore = (list: Team[]) => {
      setTeamRecords(list);
      const lobbyList: LobbyTeam[] = list.map((team) => ({
        id: team.id,
        name: team.name,
        validation: team.validation,
        showdownText: team.showdownText,
      }));
      teamsRef.current = lobbyList;
      setTeams(lobbyList);
      if (selectedRef.current && !lobbyList.some((team) => team.id === selectedRef.current)) {
        selectedRef.current = null;
        setSelectedTeamId(null);
        lobbyRef.current?.selectTeam(null);
      }
    };
    const unsubscribeTeamStore = appTeamStore.subscribe(syncTeamsFromStore);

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
        setTeamStoreLoading(true);
        const list = await appTeamStore.load();
        syncTeamsFromStore(list);
        const preferred = settingsStore.get().lastTeamId;
        const initial =
          (preferred && list.find((team) => team.id === preferred)?.id) ?? list[0]?.id ?? null;
        if (initial) {
          setSelectedTeamId(initial);
          selectedRef.current = initial;
          controller.selectTeam(initial);
        }
        setTeamsError(null);
        setTeamStoreError(null);
      } catch {
        setTeamsError('Could not read saved teams.');
        setTeamStoreError('Could not read saved teams.');
      } finally {
        setTeamsLoading(false);
        setTeamStoreLoading(false);
      }
    })();

    return () => {
      unsubSession();
      unsubscribeTeamStore();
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

  const teamActions: TeamActions = {
    open: (teamId) => {
      const team = teamRecords.find((candidate) => candidate.id === teamId);
      setEditorTeamId(teamId);
      setEditorKey((key) => key + 1);
      setEditorDirty(Boolean(team?.draft));
      navigation.navigate('team-editor', { teamId });
    },
    create: async () => {
      try {
        const team = await appTeamStore.createTeam({ name: 'New Team', sharedType: 'Normal' });
        setTeamStoreError(null);
        const open = teamActions.open;
        open(team.id);
      } catch (err) {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      }
    },
    duplicate: async (teamId) => {
      try {
        await appTeamStore.duplicateTeam(teamId);
        setTeamStoreError(null);
      } catch (err) {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      }
    },
    rename: async (teamId, name) => {
      try {
        await appTeamStore.renameTeam(teamId, name);
        setTeamStoreError(null);
      } catch (err) {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      }
    },
    remove: async (teamId) => {
      try {
        await appTeamStore.deleteTeam(teamId);
        if (editorTeamIdRef.current === teamId) {
          setEditorTeamId(null);
          setEditorDirty(false);
        }
        setTeamStoreError(null);
      } catch (err) {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      }
    },
    study: (teamId) => {
      if (!teamId) return;
      const active = Boolean(battleSnapshot && battleSnapshot.battle.status !== 'ended');
      if (queued || active) return;
      if (!teamRecords.some((team) => team.id === teamId)) return;
      navigation.navigate('team-study', { teamId });
    },
    refresh: async () => {
      setTeamStoreLoading(true);
      try {
        const list = await appTeamStore.load();
        setTeamRecords(list);
        const lobbyList: LobbyTeam[] = list.map((team) => ({
          id: team.id,
          name: team.name,
          validation: team.validation,
          showdownText: team.showdownText,
        }));
        teamsRef.current = lobbyList;
        setTeams(lobbyList);
        if (selectedRef.current && !lobbyList.some((team) => team.id === selectedRef.current)) {
          selectedRef.current = null;
          setSelectedTeamId(null);
          lobbyRef.current?.selectTeam(null);
        }
        setTeamStoreError(null);
      } catch {
        setTeamStoreError('Could not read saved teams.');
      } finally {
        setTeamStoreLoading(false);
      }
    },
    back: () => {
      setEditorDirty(false);
      navigation.navigate('team-list');
    },
    save: async (team) => {
      const current = appTeamStore.getTeam(team.id);
      if (!current) throw new Error('Team not found.');
      if (current.showdownText !== team.showdownText || current.sharedType !== team.sharedType) {
        await appTeamStore.updateTeam(team.id, {
          sets: team.sets,
          sharedType: team.sharedType,
        });
      }
      await appTeamStore.saveTeam(team.id);
    },
    draftChange: async (team) => {
      try {
        await appTeamStore.updateTeam(team.id, {
          sets: team.sets,
          sharedType: team.sharedType,
        });
      } catch (err) {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      }
    },
    discardDraft: async (teamId) => {
      try {
        await appTeamStore.discardDraft(teamId);
        setEditorKey((key) => key + 1);
        setEditorDirty(false);
        setTeamStoreError(null);
      } catch (err) {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      }
    },
    validateServer: async (team) => {
      const validator = serverValidatorRef.current;
      if (!validator) {
        return {
          verdict: 'error',
          messages: ['Server validation unavailable: validator is not initialized.'],
          checkedAt: new Date().toISOString(),
          source: 'server',
        };
      }
      // Ensure the persisted draft matches exactly the text that will be validated and queued.
      const current = appTeamStore.getTeam(team.id);
      if (!current) {
        return {
          verdict: 'error',
          messages: ['Server validation unavailable: team not found.'],
          checkedAt: new Date().toISOString(),
          source: 'server',
        };
      }
      if (current.showdownText !== team.showdownText || current.sharedType !== team.sharedType) {
        await appTeamStore.updateTeam(team.id, {
          sets: team.sets,
          sharedType: team.sharedType,
        });
      }
      const result = await validator.validateTeam(team.showdownText);
      const latest = appTeamStore.getTeam(team.id);
      if (!latest || latest.showdownText !== team.showdownText) {
        return {
          verdict: 'error',
          messages: [
            'Server validation result was discarded because the team changed during validation. Validate again.',
          ],
          checkedAt: new Date().toISOString(),
          source: 'server',
        };
      }
      await appTeamStore.setValidation(team.id, result);
      return result;
    },
    dirtyChange: (dirty) => setEditorDirty(dirty),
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

  const inBattle = Boolean(battleSnapshot && battleSnapshot.battle.status !== 'ended');
  const editLocked = queued || inBattle;
  const lockReason = queued
    ? 'You are queued for matchmaking.'
    : inBattle
      ? 'You are in a battle.'
      : null;

  const navigateWithGuard = (target: ScreenId): void => {
    if (state.screen === 'team-editor' && target !== 'team-editor' && editorDirty) {
      setPendingNavigation({ screen: target, params: {} });
      return;
    }
    navigation.navigate(target);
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
            {NAV_SCREEN_IDS.map((screen) => {
              const screenMeta = SCREENS[screen];
              const active = state.screen === screen;
              return (
                <li key={screen}>
                  <button
                    type="button"
                    class={`nav-button${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navigateWithGuard(screen)}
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
          {pendingNavigation && (
            <section class="state-panel leave-guard" role="dialog" aria-label="Unsaved changes">
              <h4>Unsaved changes</h4>
              <p>Your draft is saved locally and will be restored next time you open this team.</p>
              <div class="inline-actions">
                <button type="button" class="button" onClick={() => setPendingNavigation(null)}>
                  Stay in editor
                </button>
                <button
                  type="button"
                  class="button"
                  onClick={() => {
                    const target = pendingNavigation;
                    setPendingNavigation(null);
                    setEditorDirty(false);
                    navigation.navigate(target.screen, target.params);
                  }}
                >
                  Leave (draft kept)
                </button>
              </div>
            </section>
          )}
          <header class="screen-header">
            <h2>{meta.label}</h2>
            <p>{meta.description}</p>
          </header>
          {renderScreen({
            screen: state.screen,
            studyTeamId: state.params.teamId ?? null,
            session,
            teams,
            teamsLoading,
            teamsError,
            teamRecords,
            teamStoreLoading,
            teamStoreError,
            editorTeamId,
            editorKey,
            editLocked,
            lockReason,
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
            teamActions,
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
