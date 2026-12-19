import { Component, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { render } from 'preact';
import './styles/base.css';
import { CoachFeed } from './screens/CoachFeed';
import { SignIn } from './screens/SignIn';
import { Lobby } from './screens/Lobby';
import { Room } from './screens/Room';
import { Spectate } from './screens/Spectate';
import { Battle, BattleHeaderInfo } from './screens/Battle';
import { TeamList } from './screens/TeamList';
import { TeamEditor } from './screens/TeamEditor';
import { TeamStudy } from './screens/TeamStudy';
import { HistoryList } from './screens/HistoryList';
import { HistoryViewer } from './screens/HistoryViewer';
import { SettingsAbout, type SettingsSavePayload } from './screens/SettingsAbout';
import { EmptyState, ErrorState } from './components/States';
import { Icon, type IconName } from './components/Icon';
import { AccountMenu } from './components/AccountMenu';
import { ConnectionStatus } from './components/ConnectionStatus';
import { SidebarNav } from './components/SidebarNav';
import { navigation, type NavigationState, type ScreenId } from './state/navigation';
import { sessionStore, type AccountSession } from './state/session';
import { LobbyController, isTeamQueueable, type LobbyTeam } from './state/lobby';
import {
  ChallengesStore,
  parseChallengeDeepLink,
  type ChallengesSnapshot,
} from './state/challenges';
import { RecentPlayersStore, type RecentPlayer } from './state/recent-players';
import { SpectateStore, type SpectateSnapshot } from './state/spectate';
import {
  RoomsStore,
  normalizeRoomId,
  parseRoomDeepLink,
  parseRoomInput,
  showdownId,
  splitRoomBlocks,
  type RoomsSnapshot,
} from './state/rooms';
import { isFormatChallengeable, packTeamForChallenge, resolveRematchPlan } from './state/rematch';
import { BattleStore, type BattleSnapshot } from './state/battle';
import { createHistoryStore, type BattleHistoryEntry } from './state/history';
import { settingsStore, type Settings, type ThemePreference } from './state/settings';
import { tauriUpdateService, type UpdateService } from './state/updater';
import { useUpdateManager, type UpdateManager } from './state/update-manager';
import { useBattleAttention } from './state/window-attention';
import { applyResolvedTheme } from './state/theme';
import { installCloseRequestedGuard } from './state/close-guard';
import {
  openExternal,
  storageDelete,
  storageList,
  storageRead,
  storageWrite,
  subscribeDeepLinks,
  subscribeWsEvents,
  wsSend,
} from './net/ipc';
import {
  buildAcceptChallengeMessages,
  buildCancelChallengeMessage,
  buildChallengeMessages,
  buildChatMessage,
  buildJoinRoomMessage,
  buildRejectChallengeMessage,
  buildRoomInviteMessage,
  buildRoomLeaveMessage,
  buildSpectateListMessage,
  type SpectateListFilters,
} from './net/showdown-client';
import { createTeamStore, type Team, type ValidationResult } from '../../teambuilder/src/store';
import { createServerValidator } from '../../teambuilder/src/validation';
import { formatLabel, isMonotypeFormat } from '../../coach/src/dex';
import { advertisedFormatOptions, resolveFormatInfo } from './state/format-options';

export { EmptyState, ErrorState, LoadingState } from './components/States';

const appTeamStore = createTeamStore({
  storage: {
    read: (path) => storageRead(path),
    write: (path, contents) => storageWrite(path, contents),
    delete: (path) => storageDelete(path),
    list: (dir) => storageList(dir),
  },
});

const appHistoryStore = createHistoryStore({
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
  create: (format?: string) => Promise<void>;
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
}

const THEME_LABEL: Record<ThemePreference, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

const THEME_ICON: Record<ThemePreference, IconName> = {
  system: 'monitor',
  light: 'sun',
  dark: 'moon',
};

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
  teamListFormat: string | null;
  onClearTeamFilter: () => void;
  editorTeamId: string | null;
  editorKey: number;
  editLocked: boolean;
  lockReason: string | null;
  selectedTeamId: string | null;
  selectedFormatId: string;
  roomId: string | null;
  roomsSnapshot: RoomsSnapshot;
  pendingRoomLink: string | null;
  pendingChallengeLink: string | null;
  challengesSnapshot: ChallengesSnapshot;
  challengeError: string | null;
  recentPlayers: RecentPlayer[];
  onJoinRoom: (roomInput: string) => Promise<{ ok: boolean; error?: string }>;
  onInviteToRoom: (roomId: string, username: string) => Promise<{ ok: boolean; error?: string }>;
  onSendRoomChat: (roomId: string, text: string) => Promise<void>;
  onLeaveRoom: (roomId: string) => Promise<void>;
  onDismissRoomInvite: (id: string) => void;
  onOpenRoom: (roomId: string) => void;
  spectateSnapshot: SpectateSnapshot;
  onRefreshSpectate: (filters: SpectateListFilters) => Promise<{ ok: boolean; error?: string }>;
  onWatchSpectate: (battleId: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenSpectateBattle: () => void;
  onBackToSpectate: () => void;
  onChallengePlayer: (username: string) => Promise<{ ok: boolean; error?: string }>;
  onAcceptChallenge: (from: string) => Promise<{ ok: boolean; error?: string }>;
  onRejectChallenge: (from: string) => Promise<{ ok: boolean; error?: string }>;
  onCancelChallenge: () => Promise<{ ok: boolean; error?: string }>;
  onRemoveRecentPlayer: (userId: string) => Promise<void>;
  onToggleFavoriteRecentPlayer: (userId: string, favorite: boolean) => Promise<void>;
  queued: boolean;
  queueAgainBusy: boolean;
  queueAgainError: string | null;
  rematchBusy: boolean;
  rematchSent: boolean;
  rematchError: string | null;
  lobbyError: string | null;
  battleSnapshot: BattleSnapshot | null;
  historyEntries: BattleHistoryEntry[];
  historyLoading: boolean;
  historyError: string | null;
  viewerEntry: BattleHistoryEntry | null;
  viewerLog: string | null;
  viewerLoading: boolean;
  viewerError: string | null;
  settings: Settings;
  settingsLoading: boolean;
  settingsError: string | null;
  favoriteFormatIds: readonly string[];
  onToggleFavoriteFormat: (formatId: string) => Promise<void>;
  onRetrySettings: () => Promise<void>;
  onSaveSettings: (next: SettingsSavePayload) => Promise<void>;
  onThemeChange: (theme: ThemePreference) => Promise<void>;
  onBattleAnimationsChange: (enabled: boolean) => Promise<void>;
  updateManager: UpdateManager;
  onSignIn: (username: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSelectTeam: (teamId: string) => void;
  onSelectFormat: (formatId: string) => void;
  onJoinQueue: (teamId: string | null) => Promise<void>;
  onCancelQueue: () => Promise<void>;
  battleActions: BattleActions;
  teamActions: TeamActions;
  historyActions: HistoryActions;
}

interface HistoryActions {
  open: (entryId: string) => void;
  remove: (entryId: string) => Promise<void>;
  clearAll: () => Promise<void>;
  refresh: () => Promise<void>;
  retryViewer: () => void;
  exportEntry: (entry: BattleHistoryEntry) => Promise<void>;
  importReplay: (text: string) => Promise<{ ok: boolean; error?: string; duplicate?: boolean }>;
}

interface BattleActions {
  chooseMove: (index: number, activeSlot?: number, targetLoc?: number) => Promise<void>;
  chooseSwitch: (slot: number, activeSlot?: number) => Promise<void>;
  setPreviewLead: (index: number, leadIndex?: number) => Promise<void>;
  clearSlotChoice: (activeSlot?: number) => void;
  toggleTera: (activeSlot?: number) => void;
  toggleMega: (activeSlot?: number) => void;
  toggleTimer: () => Promise<void>;
  confirmPreview: () => Promise<void>;
  requestForfeit: () => void;
  confirmForfeit: () => Promise<void>;
  cancelForfeit: () => void;
  cancelChoice: () => Promise<void>;
  queueAgain: () => Promise<void>;
  rematch: () => Promise<void>;
  sendChat: (text: string) => Promise<void>;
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
    teamListFormat,
    onClearTeamFilter,
    editorTeamId,
    editorKey,
    editLocked,
    lockReason,
    selectedTeamId,
    selectedFormatId,
    roomId,
    roomsSnapshot,
    pendingRoomLink,
    pendingChallengeLink,
    challengesSnapshot,
    challengeError,
    recentPlayers,
    onJoinRoom,
    onInviteToRoom,
    onSendRoomChat,
    onLeaveRoom,
    onDismissRoomInvite,
    onOpenRoom,
    spectateSnapshot,
    onRefreshSpectate,
    onWatchSpectate,
    onOpenSpectateBattle,
    onBackToSpectate,
    onChallengePlayer,
    onAcceptChallenge,
    onRejectChallenge,
    onCancelChallenge,
    onRemoveRecentPlayer,
    onToggleFavoriteRecentPlayer,
    onSelectFormat,
    queued,
    queueAgainBusy,
    queueAgainError,
    rematchBusy,
    rematchSent,
    rematchError,
    lobbyError,
    battleSnapshot,
    historyEntries,
    historyLoading,
    historyError,
    viewerEntry,
    viewerLog,
    viewerLoading,
    viewerError,
    settings,
    settingsLoading,
    settingsError,
    favoriteFormatIds,
    onToggleFavoriteFormat,
    onRetrySettings,
    onSaveSettings,
    onThemeChange,
    onBattleAnimationsChange,
    updateManager,
    onSignIn,
    onSignOut,
    onSelectTeam,
    onJoinQueue,
    onCancelQueue,
    battleActions,
    teamActions,
    historyActions,
  } = props;

  const battleActive = Boolean(battleSnapshot && battleSnapshot.battle.status !== 'ended');
  const serverTeamFormats = advertisedFormatOptions(
    session.advertisedFormats,
    session.advertisedFormatIds,
    { teamBuilderOnly: true },
  );

  if (screen === 'sign-in') {
    return (
      <SignIn
        session={session}
        loading={session.connectionState === 'reconnecting'}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />
    );
  }
  if (screen === 'lobby') {
    const challengeFormatInfo = resolveFormatInfo(selectedFormatId, session.advertisedFormats);
    const challengeTeam =
      teams.find(
        (team) =>
          team.id === selectedTeamId && (team.format ?? 'gen9monotype') === selectedFormatId,
      ) ?? null;
    const advertisedChallenge = session.advertisedFormats?.find(
      (format) => format.id === selectedFormatId,
    );
    const challengeable = advertisedChallenge
      ? advertisedChallenge.flags.challengeShow
      : session.advertisedFormatIds.includes(selectedFormatId);
    const challengeFormatAvailable =
      session.advertisedFormatIds.includes(selectedFormatId) || Boolean(advertisedChallenge);
    return (
      <Lobby
        session={session}
        teams={teams}
        advertisedFormatIds={session.advertisedFormatIds}
        advertisedFormats={session.advertisedFormats}
        selectedFormatId={selectedFormatId}
        favoriteFormatIds={favoriteFormatIds}
        onToggleFavoriteFormat={(formatId) => void onToggleFavoriteFormat(formatId)}
        selectedTeamId={selectedTeamId}
        queued={queued}
        loading={teamsLoading}
        error={teamsError ?? lobbyError}
        onSelectTeam={onSelectTeam}
        onSelectFormat={onSelectFormat}
        onJoinQueue={onJoinQueue}
        onCancelQueue={onCancelQueue}
        onEditTeam={teamActions.open}
        editLocked={editLocked}
        challenges={{
          incoming: challengesSnapshot.incoming,
          outgoing: challengesSnapshot.outgoing,
          advertisedFormats: session.advertisedFormats ?? [],
          formatName: challengeFormatInfo?.label ?? formatLabel(selectedFormatId),
          challengeable,
          formatAvailable: challengeFormatAvailable,
          isRandomFormat: challengeFormatInfo?.teamMode === 'random',
          selectedTeamName: challengeTeam?.name ?? null,
          teamReady: Boolean(challengeTeam && isTeamQueueable(challengeTeam.validation)),
          connected: session.connectionState === 'connected' && Boolean(session.username),
          blocked: session.moderationBlocked,
          selfUsername: session.username,
          pendingChallengeTarget: pendingChallengeLink,
          serverError: challengeError,
          recentPlayers,
          onRemoveRecentPlayer,
          onToggleFavoriteRecentPlayer,
          onChallenge: onChallengePlayer,
          onAccept: onAcceptChallenge,
          onReject: onRejectChallenge,
          onCancel: onCancelChallenge,
        }}
        rooms={{
          invites: roomsSnapshot.invites,
          rooms: Object.values(roomsSnapshot.rooms),
          pendingRoomId: pendingRoomLink,
          connected: session.connectionState === 'connected' && Boolean(session.username),
          blocked: session.moderationBlocked,
          onJoinRoom,
          onInvite: onInviteToRoom,
          onDismissInvite: onDismissRoomInvite,
          onOpenRoom,
          onLeaveRoom,
        }}
      />
    );
  }
  if (screen === 'spectate') {
    return (
      <Spectate
        connected={session.connectionState === 'connected' && Boolean(session.username)}
        blocked={session.moderationBlocked}
        loading={spectateSnapshot.loading}
        battles={spectateSnapshot.battles}
        error={spectateSnapshot.error}
        joiningRoomId={spectateSnapshot.joiningRoomId}
        advertisedFormatIds={session.advertisedFormatIds}
        advertisedFormats={session.advertisedFormats}
        favoriteFormatIds={favoriteFormatIds}
        onToggleFavoriteFormat={(formatId) => void onToggleFavoriteFormat(formatId)}
        activeBattle={battleSnapshot}
        onRefresh={onRefreshSpectate}
        onSpectate={onWatchSpectate}
        onOpenBattle={onOpenSpectateBattle}
      />
    );
  }
  if (screen === 'room') {
    const normalizedRoomId = normalizeRoomId(roomId);
    if (!normalizedRoomId) {
      return (
        <EmptyState
          title="Room not found"
          description="Enter a room ID or open a Battle Lens room link from the Lobby."
        />
      );
    }
    return (
      <Room
        roomId={normalizedRoomId}
        room={roomsSnapshot.rooms[normalizedRoomId] ?? null}
        connectionState={session.connectionState}
        blocked={session.moderationBlocked}
        selfName={session.username}
        onBack={() => navigation.navigate('lobby')}
        onJoinRoom={onJoinRoom}
        onInvite={onInviteToRoom}
        onSendChat={onSendRoomChat}
        onLeaveRoom={onLeaveRoom}
      />
    );
  }
  if (screen === 'battle') {
    const battleTeam = battleSnapshot?.teamUsed.id
      ? teamRecords.find((team) => team.id === battleSnapshot.teamUsed.id)
      : null;
    return (
      <Battle
        battle={battleSnapshot}
        ownTeamSets={battleTeam?.sets}
        connectionState={session.connectionState}
        moderationNotice={session.moderationNotice}
        blocked={session.moderationBlocked}
        queued={queued}
        queueAgainBusy={queueAgainBusy}
        queueAgainError={queueAgainError}
        rematchBusy={rematchBusy}
        rematchSent={rematchSent}
        rematchError={rematchError}
        onChooseMove={battleActions.chooseMove}
        onChooseSwitch={battleActions.chooseSwitch}
        onSetPreviewLead={battleActions.setPreviewLead}
        onClearSlotChoice={battleActions.clearSlotChoice}
        onToggleTera={battleActions.toggleTera}
        onToggleMega={battleActions.toggleMega}
        onToggleTimer={battleActions.toggleTimer}
        onConfirmPreview={battleActions.confirmPreview}
        onRequestForfeit={battleActions.requestForfeit}
        onConfirmForfeit={battleActions.confirmForfeit}
        onCancelForfeit={battleActions.cancelForfeit}
        onCancelChoice={battleActions.cancelChoice}
        onQueueAgain={battleActions.queueAgain}
        onRematch={battleActions.rematch}
        onSendChat={battleActions.sendChat}
        viewerName={session.username}
        onBackToSpectate={onBackToSpectate}
        headerInTopbar
      />
    );
  }
  if (screen === 'team-list') {
    return (
      <TeamList
        teams={teamRecords}
        loading={teamStoreLoading && teamRecords.length === 0}
        error={teamStoreError}
        formatFilter={teamListFormat}
        additionalFormats={serverTeamFormats}
        favoriteFormatIds={favoriteFormatIds}
        onToggleFavoriteFormat={(formatId) => void onToggleFavoriteFormat(formatId)}
        onClearFormatFilter={onClearTeamFilter}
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
        additionalFormats={serverTeamFormats}
        favoriteFormatIds={favoriteFormatIds}
        onToggleFavoriteFormat={(formatId) => void onToggleFavoriteFormat(formatId)}
        onSave={teamActions.save}
        onDraftChange={teamActions.draftChange}
        onDiscardDraft={teamActions.discardDraft}
        onBack={teamActions.back}
        onDelete={teamActions.remove}
        onValidateServer={
          session.connectionState === 'connected' && Boolean(session.username)
            ? teamActions.validateServer
            : undefined
        }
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
  if (screen === 'history-list') {
    return (
      <HistoryList
        entries={historyEntries}
        loading={historyLoading}
        error={historyError}
        onOpen={historyActions.open}
        onDelete={historyActions.remove}
        onExport={historyActions.exportEntry}
        onImportReplay={historyActions.importReplay}
        onClearAll={historyActions.clearAll}
        onRefresh={historyActions.refresh}
      />
    );
  }
  if (screen === 'history-viewer') {
    const viewerTeam = viewerEntry?.teamUsed.id
      ? (teamRecords.find((team) => team.id === viewerEntry.teamUsed.id) ?? null)
      : null;
    return (
      <HistoryViewer
        entry={viewerEntry}
        log={viewerLog}
        loading={viewerLoading}
        error={viewerError}
        onBack={() => navigation.navigate('history-list')}
        onRetry={historyActions.retryViewer}
        ownTeamSets={viewerTeam?.sets}
      />
    );
  }
  if (screen === 'coach-feed') {
    return (
      <section class="screen-section coach-feed-screen" aria-label="Battle Log screen">
        <CoachFeed
          cards={battleSnapshot?.cards ?? []}
          referenceEntries={battleSnapshot?.referenceEntries ?? []}
        />
      </section>
    );
  }
  if (screen === 'settings-about') {
    return (
      <SettingsAbout
        settings={settings}
        loading={settingsLoading}
        error={settingsError}
        onRetry={onRetrySettings}
        onSaveSettings={onSaveSettings}
        onThemeChange={onThemeChange}
        onBattleAnimationsChange={onBattleAnimationsChange}
        updateManager={updateManager}
        onOpenExternal={openExternal}
      />
    );
  }
  return null;
}

export interface AppShellProps {
  updateService?: UpdateService;
  automaticUpdateCheckIntervalMs?: number;
}

export function AppShell({
  updateService = tauriUpdateService,
  automaticUpdateCheckIntervalMs,
}: AppShellProps = {}) {
  const state = useNavigationState();
  const [session, setSession] = useState<AccountSession>(() => sessionStore.get());
  const [teams, setTeams] = useState<LobbyTeam[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(true);
  const [teamsError, setTeamsError] = useState<string | null>(null);
  const [teamRecords, setTeamRecords] = useState<Team[]>([]);
  const [teamStoreLoading, setTeamStoreLoading] = useState(true);
  const [teamStoreError, setTeamStoreError] = useState<string | null>(null);
  const [editorTeamId, setEditorTeamId] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [selectedFormatId, setSelectedFormatId] = useState('gen9monotype');
  const [queued, setQueued] = useState(false);
  const [queueAgainBusy, setQueueAgainBusy] = useState(false);
  const [queueAgainError, setQueueAgainError] = useState<string | null>(null);
  const [rematchBusy, setRematchBusy] = useState(false);
  const [rematchSent, setRematchSent] = useState(false);
  const [rematchError, setRematchError] = useState<string | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const roomsRef = useRef<RoomsStore | null>(null);
  if (!roomsRef.current) roomsRef.current = new RoomsStore();
  const roomsStore = roomsRef.current;
  const [roomsSnapshot, setRoomsSnapshot] = useState<RoomsSnapshot>(() => roomsStore.getState());
  const [pendingRoomLink, setPendingRoomLink] = useState<string | null>(null);
  const [pendingChallengeLink, setPendingChallengeLink] = useState<string | null>(null);
  const challengesRef = useRef<ChallengesStore | null>(null);
  if (!challengesRef.current) challengesRef.current = new ChallengesStore();
  const challengesStore = challengesRef.current;
  const [challengesSnapshot, setChallengesSnapshot] = useState<ChallengesSnapshot>(() =>
    challengesStore.getState(),
  );
  const spectateRef = useRef<SpectateStore | null>(null);
  if (!spectateRef.current) spectateRef.current = new SpectateStore();
  const spectateStore = spectateRef.current;
  const [spectateSnapshot, setSpectateSnapshot] = useState<SpectateSnapshot>(() =>
    spectateStore.getState(),
  );
  const pendingSpectateRoomRef = useRef<string | null>(null);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const awaitingChallengeResponseRef = useRef(false);
  const recentPlayersRef = useRef<RecentPlayersStore | null>(null);
  if (!recentPlayersRef.current) recentPlayersRef.current = new RecentPlayersStore();
  const recentPlayersStore = recentPlayersRef.current;
  const [recentPlayers, setRecentPlayers] = useState<RecentPlayer[]>(() =>
    recentPlayersStore.get(),
  );
  const [battleSnapshot, setBattleSnapshot] = useState<BattleSnapshot | null>(null);
  const [historyEntries, setHistoryEntries] = useState<BattleHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [viewerEntry, setViewerEntry] = useState<BattleHistoryEntry | null>(null);
  const [viewerLog, setViewerLog] = useState<string | null>(null);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [viewerReload, setViewerReload] = useState(0);
  const [settings, setSettings] = useState<Settings>(() => settingsStore.get());
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(true);
  const updates = useUpdateManager(updateService, {
    automaticChecks: true,
    automaticCheckIntervalMs: automaticUpdateCheckIntervalMs,
  });
  useBattleAttention(battleSnapshot);
  const updateAvailableVersion =
    updates.phase === 'available' && updates.update ? updates.update.version : null;
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(media.matches);
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    applyResolvedTheme(settings.theme, systemDark);
  }, [settings.theme, systemDark]);

  const lobbyRef = useRef<LobbyController | null>(null);
  const battleRef = useRef<BattleStore | null>(null);
  const teamsRef = useRef<LobbyTeam[]>([]);
  const selectedRef = useRef<string | null>(null);
  const selectedFormatRef = useRef('gen9monotype');
  const pendingSavedFormatRef = useRef<string | null>(null);
  const formatPinnedRef = useRef(false);
  const serverValidatorRef = useRef<ReturnType<typeof createServerValidator> | null>(null);
  const editorTeamIdRef = useRef<string | null>(null);
  const queueAgainBusyRef = useRef(false);
  const rematchBusyRef = useRef(false);
  const awaitingRematchResponseRef = useRef(false);
  const rematchTargetRef = useRef<{ userId: string; format: string } | null>(null);
  const rematchConfirmedRef = useRef(false);
  const editorDraftSaveRef = useRef<Promise<void>>(Promise.resolve());
  const pendingEditorDraftRef = useRef<Team | null>(null);

  // Draft edits are persisted serially and only the latest snapshot is written, so leaving the
  // team builder always saves the newest draft without old writes overwriting it.
  const queueEditorDraftSave = (team: Team): Promise<void> => {
    pendingEditorDraftRef.current = team;
    const next = editorDraftSaveRef.current
      .catch(() => {})
      .then(async () => {
        const pending = pendingEditorDraftRef.current;
        if (!pending) return;
        pendingEditorDraftRef.current = null;
        await appTeamStore.updateTeam(pending.id, {
          name: pending.name,
          sets: pending.sets,
          format: pending.format,
          sharedType: pending.sharedType,
        });
      })
      .catch((err) => {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      });
    editorDraftSaveRef.current = next;
    return next;
  };

  const flushEditorDraft = async (): Promise<void> => {
    await editorDraftSaveRef.current.catch(() => {});
  };

  const navigateAwayFromEditor = (target: ScreenId, params: Record<string, string> = {}): void => {
    if (navigation.get().screen === 'team-editor' && target !== 'team-editor') {
      void flushEditorDraft().then(() => navigation.navigate(target, params));
      return;
    }
    navigation.navigate(target, params);
  };

  const pickTeamForFormat = (formatId: string): LobbyTeam | null => {
    const info = resolveFormatInfo(formatId, sessionStore.get().advertisedFormats);
    if (!info || info.teamMode === 'random') return null;
    return teamsRef.current.find((team) => (team.format ?? 'gen9monotype') === formatId) ?? null;
  };

  const applyFormat = (formatId: string): void => {
    const info = resolveFormatInfo(formatId, sessionStore.get().advertisedFormats);
    if (!info) return;
    selectedFormatRef.current = info.id;
    setSelectedFormatId(info.id);
    lobbyRef.current?.setFormat(info.id);
    if (lobbyRef.current?.isQueued()) return;
    const team = pickTeamForFormat(info.id);
    selectedRef.current = team?.id ?? null;
    setSelectedTeamId(team?.id ?? null);
    lobbyRef.current?.selectTeam(team?.id ?? null);
    setLobbyError(null);
  };

  const restoreSavedFormat = (formatId: string): void => {
    formatPinnedRef.current = true;
    const info = resolveFormatInfo(formatId, sessionStore.get().advertisedFormats);
    if (info) {
      pendingSavedFormatRef.current = null;
      applyFormat(info.id);
      return;
    }
    // Server-advertised formats outside the local catalog may not be resolvable until the
    // session delivers |formats|; keep the saved id pending until then.
    selectedFormatRef.current = formatId;
    setSelectedFormatId(formatId);
    lobbyRef.current?.setFormat(formatId);
    pendingSavedFormatRef.current = formatId;
  };

  useEffect(() => {
    editorTeamIdRef.current = editorTeamId;
  }, [editorTeamId]);

  useEffect(() => {
    const inBattle = Boolean(
      battleSnapshot &&
      battleSnapshot.battle.status !== 'ended' &&
      !battleSnapshot.battle.spectating,
    );
    appTeamStore.setEditLock({ queued, inBattle });
  }, [queued, battleSnapshot?.battle.status, battleSnapshot?.battle.spectating]);

  useEffect(() => {
    queueAgainBusyRef.current = false;
    setQueueAgainBusy(false);
    setQueueAgainError(null);
    rematchBusyRef.current = false;
    setRematchBusy(false);
    setRematchSent(false);
    setRematchError(null);
    awaitingRematchResponseRef.current = false;
    rematchTargetRef.current = null;
    rematchConfirmedRef.current = false;
  }, [battleSnapshot?.battle.id]);

  useEffect(() => {
    if (state.screen !== 'history-list') return;
    let cancelled = false;
    setHistoryLoading(true);
    void appHistoryStore
      .list()
      .then((entries) => {
        if (cancelled) return;
        setHistoryEntries(entries);
        setHistoryError(null);
      })
      .catch(() => {
        if (!cancelled) setHistoryError('Could not read saved battle history.');
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [state.screen]);

  useEffect(() => {
    if (state.screen !== 'history-viewer') return;
    const entryId = state.params.entryId;
    if (!entryId) {
      setViewerEntry(null);
      setViewerLog(null);
      setViewerError(null);
      setViewerLoading(false);
      return;
    }
    let cancelled = false;
    setViewerLoading(true);
    setViewerError(null);
    setViewerLog(null);
    void (async () => {
      try {
        const entry = await appHistoryStore.get(entryId);
        if (cancelled) return;
        setViewerEntry(entry);
        if (!entry) {
          setViewerError('Saved battle entry not found.');
          return;
        }
        const log = await appHistoryStore.loadLog(entryId);
        if (cancelled) return;
        if (log === null) {
          setViewerLog(null);
          setViewerError('Saved battle log file is missing.');
        } else {
          setViewerLog(log);
          setViewerError(null);
        }
      } catch {
        if (!cancelled) {
          setViewerEntry(null);
          setViewerLog(null);
          setViewerError('Could not load saved battle log.');
        }
      } finally {
        if (!cancelled) setViewerLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [state.screen, state.params.entryId, viewerReload]);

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
    let disposed = false;
    let startupTasksRemaining = 2;
    const markStartupTaskDone = () => {
      startupTasksRemaining -= 1;
      if (startupTasksRemaining <= 0 && !disposed) setLaunching(false);
    };
    const unsubscribeSettings = settingsStore.subscribe(setSettings);
    const unsubSession = sessionStore.subscribe(setSession);
    const unsubscribeRecentPlayers = recentPlayersStore.subscribe(setRecentPlayers);
    const unsubscribeSpectate = spectateStore.subscribe(setSpectateSnapshot);
    let previousChallengePlayers = new Map<string, string>();
    const unsubscribeChallenges = challengesStore.subscribe((snapshot) => {
      setChallengesSnapshot(snapshot);
      const rematchTarget = rematchTargetRef.current;
      if (rematchTarget) {
        const outgoing = snapshot.outgoing;
        if (outgoing && showdownId(outgoing.to) === rematchTarget.userId) {
          rematchConfirmedRef.current = true;
        } else if (rematchConfirmedRef.current) {
          rematchTargetRef.current = null;
          rematchConfirmedRef.current = false;
          setRematchSent(false);
        }
      }
      const currentPlayers = new Map<string, string>();
      for (const incoming of snapshot.incoming) {
        currentPlayers.set(incoming.from, incoming.fromName);
      }
      if (snapshot.outgoing) currentPlayers.set(snapshot.outgoing.to, snapshot.outgoing.toName);
      for (const [userId, name] of currentPlayers) {
        if (previousChallengePlayers.get(userId) !== name) {
          void recentPlayersStore.record(userId, name);
        }
      }
      previousChallengePlayers = currentPlayers;
    });
    const unsubscribeRooms = roomsStore.subscribe(setRoomsSnapshot);

    const controller = new LobbyController({
      send: (message) => wsSend(message),
      canAct: () => {
        const current = sessionStore.get();
        return current.connectionState === 'connected' && !sessionStore.isActionBlocked();
      },
      advertisedFormatIds: sessionStore.get().advertisedFormatIds,
      advertisedFormats: sessionStore.get().advertisedFormats ?? [],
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
      getFormatInfo: (formatId) =>
        resolveFormatInfo(formatId, sessionStore.get().advertisedFormats),
    });

    let unlisten: (() => void) | undefined;
    // All WebSocket events are processed strictly in arrival order so a close/kick event can never
    // race ahead of a final battle message (for example |win| followed by a socket close).
    let eventQueue: Promise<void> = Promise.resolve();
    const enqueue = (task: () => Promise<void> | void) => {
      eventQueue = eventQueue.then(task).catch(() => {});
    };

    const refreshLobbyFromSession = () => {
      const currentSession = sessionStore.get();
      const advertised = currentSession.advertisedFormatIds;
      const advertisedFormats = currentSession.advertisedFormats ?? [];
      if (advertisedFormats.length > 0) controller.setAdvertisedFormats(advertisedFormats);
      else controller.setAdvertisedFormatIds(advertised);
      if (
        pendingSavedFormatRef.current &&
        (advertised.length > 0 || advertisedFormats.length > 0)
      ) {
        const pending = pendingSavedFormatRef.current;
        pendingSavedFormatRef.current = null;
        const pendingInfo = resolveFormatInfo(pending, advertisedFormats);
        if (pendingInfo && (advertised.length === 0 || advertised.includes(pendingInfo.id))) {
          applyFormat(pendingInfo.id);
        }
      }
      if (
        !controller.isQueued() &&
        advertised.length > 0 &&
        !advertised.includes(selectedFormatRef.current)
      ) {
        const supported = advertised.filter((id) => resolveFormatInfo(id, advertisedFormats));
        const next = supported.includes('gen9monotype') ? 'gen9monotype' : supported[0];
        if (next) applyFormat(next);
      }
      setQueued(controller.isQueued());
    };

    const incomingBattleRoomId = (text: string): string | null => {
      for (const block of splitRoomBlocks(text)) {
        if (!block.roomId || !block.roomId.startsWith('battle-')) continue;
        if (block.lines.some((line) => line.startsWith('|noinit|'))) continue;
        return block.roomId;
      }
      return null;
    };

    void subscribeWsEvents({
      onMessage: ({ text }) => {
        enqueue(async () => {
          const roomId = incomingBattleRoomId(text);
          if (roomId) {
            const current = battleRef.current;
            const currentId = current?.getSnapshot().battle.id ?? '';
            if (!current || (currentId && currentId !== roomId)) {
              const spectating = pendingSpectateRoomRef.current === roomId;
              if (spectating) {
                pendingSpectateRoomRef.current = null;
                spectateStore.setJoining(null);
              }
              const selected = teamsRef.current.find((team) => team.id === selectedRef.current);
              const store = new BattleStore({
                send: (message) => wsSend(message),
                storage: {
                  read: (path) => storageRead(path),
                  write: (path, contents) => storageWrite(path, contents),
                },
                teamUsed: spectating
                  ? { id: '', name: '', pokemon: [] }
                  : selected
                    ? {
                        id: selected.id,
                        name: selected.name,
                        pokemon: (selected.members ?? []).slice(0, 6).map((member) => ({
                          species: member.species,
                          shiny: member.shiny === true,
                          ...(member.nickname ? { nickname: member.nickname } : {}),
                        })),
                      }
                    : { id: '', name: '', pokemon: [] },
                battleId: roomId,
                playerName: sessionStore.get().username || undefined,
                spectate: spectating,
              });
              store.subscribe(setBattleSnapshot);
              battleRef.current = store;
              setBattleSnapshot(store.getSnapshot());
              navigateAwayFromEditor('battle');
            }
          } else if (pendingSpectateRoomRef.current) {
            for (const block of splitRoomBlocks(text)) {
              if (block.roomId !== pendingSpectateRoomRef.current) continue;
              const noinit = block.lines.find((line) => line.startsWith('|noinit|'));
              if (noinit) {
                const parts = noinit.split('|');
                pendingSpectateRoomRef.current = null;
                spectateStore.setJoining(null);
                spectateStore.setError(
                  parts.slice(3).join('|') || 'Could not join that battle room.',
                );
              }
              break;
            }
          }
          if (battleRef.current) {
            await battleRef.current.ingestServerStream(text);
          }
          serverValidatorRef.current?.handleServerMessage(text);
          await sessionStore.handleServerMessage(text);
          roomsStore.ingestServerText(text, sessionStore.get().username);
          spectateStore.ingestServerText(text);
          challengesStore.ingestServerText(text, sessionStore.get().username);
          let challengeUpdateSeen = false;
          for (const rawLine of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
            const line = rawLine.trimEnd();
            if (!line) continue;
            if (
              line.startsWith('|updatechallenges|') ||
              (line.startsWith('|pm|') && line.includes('/challenge'))
            ) {
              challengeUpdateSeen = true;
            }
            if (line.startsWith('|popup|')) {
              const message = line.slice('|popup|'.length).replace(/\|\|/g, ' ').trim();
              if (awaitingRematchResponseRef.current) {
                awaitingRematchResponseRef.current = false;
                if (message) {
                  setRematchError(message);
                  setRematchSent(false);
                  rematchTargetRef.current = null;
                  rematchConfirmedRef.current = false;
                }
              } else if (awaitingChallengeResponseRef.current) {
                awaitingChallengeResponseRef.current = false;
                if (message) setChallengeError(message);
              }
            }
          }
          if (challengeUpdateSeen) {
            awaitingChallengeResponseRef.current = false;
            awaitingRematchResponseRef.current = false;
            setChallengeError(null);
          }
          refreshLobbyFromSession();
          controller.handleServerMessage(text);
          setQueued(controller.isQueued());
        });
      },
      onClose: (event) => {
        enqueue(async () => {
          pendingSpectateRoomRef.current = null;
          spectateStore.cancelPending();
          challengesStore.reset();
          awaitingChallengeResponseRef.current = false;
          awaitingRematchResponseRef.current = false;
          setChallengeError(null);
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
        format: team.format,
        validation: team.validation,
        sharedType: team.sharedType,
        leadSpecies: team.sets[0]?.species,
        leadShiny: team.sets[0]?.shiny === true,
        members: team.sets
          .filter((set) => Boolean(set.species))
          .map((set) => ({
            species: set.species,
            shiny: set.shiny === true,
            ...(set.nickname?.trim() ? { nickname: set.nickname.trim() } : {}),
          })),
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
        try {
          const loaded = await settingsStore.load();
          setSettings(loaded);
          setSettingsError(null);
          sessionStore.setServer({
            mode: loaded.serverMode,
            localServerUrl: loaded.localServerUrl,
          });
          if (loaded.lastFormatId) restoreSavedFormat(loaded.lastFormatId);
        } catch {
          // Default official server settings remain in effect.
          setSettingsError('Could not read saved settings.');
        } finally {
          setSettingsLoading(false);
        }
        try {
          await recentPlayersStore.load();
        } catch {
          // The in-memory recent opponents list remains usable if local storage fails.
        }
        try {
          await sessionStore.restoreOnLaunch();
        } catch {
          // The session state exposes any restore failure; continue without blocking launch.
        }
      } finally {
        markStartupTaskDone();
      }
    })();

    void (async () => {
      try {
        setTeamsLoading(true);
        setTeamStoreLoading(true);
        const list = await appTeamStore.load();
        syncTeamsFromStore(list);
        const preferred = settingsStore.get().lastTeamId;
        const preferredTeam = preferred ? list.find((team) => team.id === preferred) : undefined;
        const currentFormat = selectedFormatRef.current;
        const matchingPreferred =
          preferredTeam && (preferredTeam.format ?? 'gen9monotype') === currentFormat
            ? preferredTeam
            : undefined;
        const matchingFormat = list.find(
          (team) => (team.format ?? 'gen9monotype') === currentFormat,
        );
        const initial = formatPinnedRef.current
          ? (matchingPreferred ?? matchingFormat)
          : (matchingPreferred ?? matchingFormat ?? preferredTeam ?? list[0]);
        if (initial) {
          const initialFormat = initial.format ?? 'gen9monotype';
          if (initialFormat !== currentFormat) {
            applyFormat(initialFormat);
          } else {
            setSelectedTeamId(initial.id);
            selectedRef.current = initial.id;
            controller.selectTeam(initial.id);
          }
        }
        setTeamsError(null);
        setTeamStoreError(null);
      } catch {
        setTeamsError('Could not read saved teams.');
        setTeamStoreError('Could not read saved teams.');
      } finally {
        setTeamsLoading(false);
        setTeamStoreLoading(false);
        markStartupTaskDone();
      }
    })();

    return () => {
      disposed = true;
      unsubscribeSettings();
      unsubSession();
      unsubscribeRecentPlayers();
      unsubscribeSpectate();
      unsubscribeChallenges();
      unsubscribeRooms();
      unsubscribeTeamStore();
      unlisten?.();
    };
  }, []);

  const onRetrySettings = async (): Promise<void> => {
    setSettingsLoading(true);
    setSettingsError(null);
    try {
      const loaded = await settingsStore.load();
      setSettings(loaded);
      sessionStore.setServer({
        mode: loaded.serverMode,
        localServerUrl: loaded.localServerUrl,
      });
    } catch {
      setSettingsError('Could not read saved settings.');
    } finally {
      setSettingsLoading(false);
    }
  };

  const onSaveSettings = async (next: SettingsSavePayload): Promise<void> => {
    const updated = await settingsStore.update({
      serverMode: next.serverMode,
      localServerUrl: next.localServerUrl,
    });
    setSettings(updated);
    // Update the configured target only; never reconnect, restore, or sign in automatically.
    sessionStore.setServer({
      mode: updated.serverMode,
      localServerUrl: updated.localServerUrl,
    });
  };

  const onToggleFavoriteFormat = async (formatId: string): Promise<void> => {
    const current = settingsStore.get().favoriteFormats ?? [];
    const next = current.includes(formatId)
      ? current.filter((id) => id !== formatId)
      : [...current, formatId];
    try {
      const updated = await settingsStore.update({ favoriteFormats: next });
      setSettings(updated);
    } catch {
      // Favorites are best-effort; keep the current picker state when persistence fails.
    }
  };

  const onThemeChange = async (theme: ThemePreference): Promise<void> => {
    const updated = await settingsStore.update({ theme });
    setSettings(updated);
  };

  const onBattleAnimationsChange = async (enabled: boolean): Promise<void> => {
    const updated = await settingsStore.update({ battleAnimations: enabled });
    setSettings(updated);
  };

  const cycleTheme = (): void => {
    const order: ThemePreference[] = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length] ?? 'system';
    void onThemeChange(next).catch(() => {
      // Theme persistence is best-effort; the current appearance stays intact.
    });
  };

  const onSignIn = async (username: string, password: string): Promise<void> => {
    await sessionStore.signIn(username, password);
    const current = sessionStore.get();
    if (current.username && current.connectionState === 'connected') {
      navigation.navigate('lobby');
    }
  };

  const onSignOut = async (): Promise<void> => {
    await flushEditorDraft();
    await sessionStore.signOut();
    battleRef.current = null;
    setBattleSnapshot(null);
    roomsStore.reset();
    pendingSpectateRoomRef.current = null;
    spectateStore.reset();
    challengesStore.reset();
    awaitingChallengeResponseRef.current = false;
    awaitingRematchResponseRef.current = false;
    rematchTargetRef.current = null;
    rematchConfirmedRef.current = false;
    rematchBusyRef.current = false;
    setRematchBusy(false);
    setRematchSent(false);
    setRematchError(null);
    setChallengeError(null);
    setPendingRoomLink(null);
    setPendingChallengeLink(null);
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

  const onSelectFormat = (formatId: string): void => {
    const info = resolveFormatInfo(formatId, sessionStore.get().advertisedFormats);
    if (!info) return;
    formatPinnedRef.current = true;
    pendingSavedFormatRef.current = null;
    applyFormat(info.id);
    if (settingsStore.get().lastFormatId !== info.id) {
      void settingsStore
        .update({ lastFormatId: info.id })
        .then(setSettings)
        .catch(() => {
          // Remembering the last mode is best-effort; the selection still applies now.
        });
    }
  };

  const onJoinQueue = async (teamId: string | null): Promise<void> => {
    const controller = lobbyRef.current;
    if (!controller) return;
    const team = teamId
      ? (teamsRef.current.find((candidate) => candidate.id === teamId) ?? null)
      : null;
    if (team) {
      controller.selectTeam(team.id);
      selectedRef.current = team.id;
      setSelectedTeamId(team.id);
    }
    const result = await controller.joinQueue(team, selectedFormatRef.current);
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

  const joinRoom = async (roomInput: string): Promise<{ ok: boolean; error?: string }> => {
    const parsed = parseRoomInput(roomInput);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect before joining a room.' };
    }
    roomsStore.markRoomJoining(parsed.roomId);
    try {
      await wsSend(buildJoinRoomMessage(parsed.roomId));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not send the room join request.';
      roomsStore.markRoomError(parsed.roomId, message);
      return { ok: false, error: message };
    }
    navigateAwayFromEditor('room', { roomId: parsed.roomId });
    return { ok: true };
  };

  const inviteToRoom = async (
    roomId: string,
    username: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect before sending invites.' };
    }
    try {
      await wsSend(buildRoomInviteMessage(roomId, username));
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/username_invalid/.test(message)) {
        return { ok: false, error: 'Enter a valid Showdown username.' };
      }
      if (/room_id_invalid/.test(message)) {
        return { ok: false, error: 'Enter a valid room ID first.' };
      }
      return { ok: false, error: 'Could not send the room invite.' };
    }
  };

  const sendRoomChat = async (roomId: string, text: string): Promise<void> => {
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      throw new Error('action_blocked');
    }
    await wsSend(buildChatMessage(roomId, text));
  };

  const leaveRoom = async (roomId: string): Promise<void> => {
    try {
      await wsSend(buildRoomLeaveMessage(roomId));
    } catch {
      // Closing the local room view still succeeds if the connection already dropped.
    }
    roomsStore.removeRoom(roomId);
    // Leaving from a Room screen returns to the Lobby home screen; leaving from Lobby stays there.
    if (navigation.get().screen === 'room') {
      navigateAwayFromEditor('lobby');
    }
  };

  const dismissRoomInvite = (id: string): void => {
    roomsStore.dismissInvite(id);
  };

  const openRoom = (roomId: string): void => {
    const normalized = normalizeRoomId(roomId);
    if (!normalized) return;
    navigateAwayFromEditor('room', { roomId: normalized });
  };

  // Custom URL protocol handler: battlelens://room/<roomid> opens and joins the room directly
  // once signed in and connected. Opening the link is the explicit user action.
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const seen = new Set<string>();
    const onUrls = (urls: string[]) => {
      for (const url of urls) {
        if (typeof url !== 'string' || seen.has(url)) continue;
        seen.add(url);
        const room = parseRoomDeepLink(url);
        if (room.ok) {
          setPendingRoomLink(room.roomId);
          continue;
        }
        const challenge = parseChallengeDeepLink(url);
        if (challenge.ok) setPendingChallengeLink(challenge.username);
      }
    };
    void subscribeDeepLinks(onUrls).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!pendingRoomLink) return;
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return;
    }
    const roomId = pendingRoomLink;
    setPendingRoomLink(null);
    void joinRoom(roomId);
    // joinRoom is recreated each render; the state deps below are the triggers for a pending link.
  }, [pendingRoomLink, session.username, session.connectionState, session.moderationBlocked]);

  const refreshSpectate = async (
    filters: SpectateListFilters,
  ): Promise<{ ok: boolean; error?: string }> => {
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect to load active battles.' };
    }
    let message: string;
    try {
      message = buildSpectateListMessage(filters);
    } catch {
      return { ok: false, error: 'Choose valid Spectate filters.' };
    }
    spectateStore.beginLoad();
    try {
      await wsSend(message);
      return { ok: true };
    } catch {
      spectateStore.setError('Could not request the active battle list.');
      return { ok: false, error: 'Could not request the active battle list.' };
    }
  };

  const watchSpectateBattle = async (
    battleId: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const normalized = normalizeRoomId(battleId);
    if (!normalized || !normalized.startsWith('battle-')) {
      return { ok: false, error: 'That battle room is not valid.' };
    }
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect before spectating a battle.' };
    }
    const activeBattle = battleRef.current?.getSnapshot();
    if (activeBattle && activeBattle.battle.status !== 'ended' && !activeBattle.battle.spectating) {
      return { ok: false, error: 'Finish your current battle before spectating.' };
    }
    if (lobbyRef.current?.isQueued()) {
      return { ok: false, error: 'Cancel your queue before spectating.' };
    }
    pendingSpectateRoomRef.current = normalized;
    spectateStore.setError(null);
    spectateStore.setJoining(normalized);
    try {
      await wsSend(buildJoinRoomMessage(normalized));
      return { ok: true };
    } catch {
      pendingSpectateRoomRef.current = null;
      spectateStore.setJoining(null);
      spectateStore.setError('Could not send the spectate request.');
      return { ok: false, error: 'Could not send the spectate request.' };
    }
  };

  const removeRecentPlayer = async (userId: string): Promise<void> => {
    await recentPlayersStore.remove(userId);
  };

  const toggleFavoriteRecentPlayer = async (userId: string, favorite: boolean): Promise<void> => {
    await recentPlayersStore.setFavorite(userId, favorite);
  };

  const challengeFailureMessage = (error: unknown): string => {
    const message = error instanceof Error ? error.message : String(error);
    if (/username_invalid/.test(message)) return 'Enter a valid Showdown username.';
    if (/format/i.test(message)) return 'This format is not supported for challenges.';
    return 'Could not update the challenge. Try again.';
  };

  const sendChallenge = async (username: string): Promise<{ ok: boolean; error?: string }> => {
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect before challenging a player.' };
    }
    const formatId = selectedFormatRef.current;
    const info = resolveFormatInfo(formatId, current.advertisedFormats);
    if (!info) return { ok: false, error: 'This format is not supported by the client.' };
    if (!isFormatChallengeable(formatId, current.advertisedFormats, current.advertisedFormatIds)) {
      return { ok: false, error: `${info.label} is not challengeable on this server.` };
    }
    let packedTeam = '';
    if (info.teamMode !== 'random') {
      const team =
        teamsRef.current.find(
          (candidate) =>
            candidate.id === selectedRef.current &&
            (candidate.format ?? 'gen9monotype') === formatId,
        ) ?? null;
      if (!team || !isTeamQueueable(team.validation)) {
        return {
          ok: false,
          error: `Select a server-validated team for ${info.label} before challenging.`,
        };
      }
      const packed = packTeamForChallenge(team);
      if (!packed) return { ok: false, error: 'This saved team has no team text to send.' };
      packedTeam = packed;
    }
    setChallengeError(null);
    awaitingChallengeResponseRef.current = true;
    try {
      for (const message of buildChallengeMessages(packedTeam, formatId, username.trim())) {
        await wsSend(message);
      }
      return { ok: true };
    } catch (error) {
      awaitingChallengeResponseRef.current = false;
      return { ok: false, error: challengeFailureMessage(error) };
    }
  };

  const acceptChallenge = async (from: string): Promise<{ ok: boolean; error?: string }> => {
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect before accepting a challenge.' };
    }
    const incoming = challengesStore.getState().incoming.find((entry) => entry.from === from);
    if (!incoming) return { ok: false, error: 'That challenge is no longer available.' };
    const info = resolveFormatInfo(incoming.format, current.advertisedFormats);
    let packedTeam = '';
    if (info?.teamMode !== 'random') {
      const selectedTeam =
        teamsRef.current.find(
          (team) =>
            team.id === selectedRef.current &&
            (team.format ?? 'gen9monotype') === incoming.format &&
            isTeamQueueable(team.validation),
        ) ?? null;
      const fallbackTeam =
        teamsRef.current.find(
          (team) =>
            (team.format ?? 'gen9monotype') === incoming.format && isTeamQueueable(team.validation),
        ) ?? null;
      const team = selectedTeam ?? fallbackTeam;
      if (!team) {
        return {
          ok: false,
          error: `You need a server-validated ${info?.label ?? formatLabel(incoming.format)} team before accepting.`,
        };
      }
      const packed = packTeamForChallenge(team);
      if (!packed) return { ok: false, error: 'Your saved team has no team text to send.' };
      packedTeam = packed;
    }
    setChallengeError(null);
    awaitingChallengeResponseRef.current = true;
    try {
      for (const message of buildAcceptChallengeMessages(packedTeam, incoming.from)) {
        await wsSend(message);
      }
      return { ok: true };
    } catch (error) {
      awaitingChallengeResponseRef.current = false;
      return { ok: false, error: challengeFailureMessage(error) };
    }
  };

  const rejectChallenge = async (from: string): Promise<{ ok: boolean; error?: string }> => {
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect before rejecting a challenge.' };
    }
    const incoming = challengesStore.getState().incoming.find((entry) => entry.from === from);
    if (!incoming) return { ok: false, error: 'That challenge is no longer available.' };
    setChallengeError(null);
    awaitingChallengeResponseRef.current = true;
    try {
      await wsSend(buildRejectChallengeMessage(incoming.from));
      return { ok: true };
    } catch (error) {
      awaitingChallengeResponseRef.current = false;
      return { ok: false, error: challengeFailureMessage(error) };
    }
  };

  const cancelChallenge = async (): Promise<{ ok: boolean; error?: string }> => {
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return { ok: false, error: 'Sign in and connect before cancelling a challenge.' };
    }
    const outgoing = challengesStore.getState().outgoing;
    if (!outgoing) return { ok: false, error: 'There is no pending challenge to cancel.' };
    setChallengeError(null);
    awaitingChallengeResponseRef.current = true;
    try {
      await wsSend(buildCancelChallengeMessage(outgoing.to));
      return { ok: true };
    } catch (error) {
      awaitingChallengeResponseRef.current = false;
      return { ok: false, error: challengeFailureMessage(error) };
    }
  };

  useEffect(() => {
    if (!pendingChallengeLink || launching) return;
    const current = sessionStore.get();
    if (
      !current.username ||
      current.connectionState !== 'connected' ||
      sessionStore.isActionBlocked()
    ) {
      return;
    }
    const target = pendingChallengeLink;
    setPendingChallengeLink(null);
    setChallengeError(null);
    navigateAwayFromEditor('lobby');
    void sendChallenge(target).then((result) => {
      if (!result.ok) {
        setChallengeError(result.error ?? `Could not send a challenge to ${target}.`);
      }
    });
    // sendChallenge is recreated each render; the state deps below trigger pending links.
  }, [
    pendingChallengeLink,
    launching,
    session.username,
    session.connectionState,
    session.moderationBlocked,
  ]);

  const teamActions: TeamActions = {
    open: (teamId) => {
      const proceed = () => {
        setEditorTeamId(teamId);
        setEditorKey((key) => key + 1);
        navigation.navigate('team-editor', { teamId });
      };
      if (navigation.get().screen === 'team-editor') {
        void flushEditorDraft().then(proceed);
      } else {
        proceed();
      }
    },
    create: async (format?: string) => {
      try {
        const formatId =
          format && resolveFormatInfo(format, sessionStore.get().advertisedFormats)
            ? format
            : 'gen9monotype';
        const team = await appTeamStore.createTeam({
          name: 'New Team',
          format: formatId,
          sharedType: isMonotypeFormat(formatId) ? 'Normal' : '',
        });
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
        await flushEditorDraft();
        const wasOpenInEditor = editorTeamIdRef.current === teamId;
        await appTeamStore.deleteTeam(teamId);
        if (wasOpenInEditor) {
          setEditorTeamId(null);
          navigation.navigate('team-list');
        }
        setTeamStoreError(null);
      } catch (err) {
        setTeamStoreError(err instanceof Error ? err.message : String(err));
      }
    },
    study: (teamId) => {
      if (!teamId) return;
      const active = Boolean(
        battleSnapshot &&
        battleSnapshot.battle.status !== 'ended' &&
        !battleSnapshot.battle.spectating,
      );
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
          format: team.format,
          validation: team.validation,
          sharedType: team.sharedType,
          leadSpecies: team.sets[0]?.species,
          leadShiny: team.sets[0]?.shiny === true,
          members: team.sets
            .filter((set) => Boolean(set.species))
            .map((set) => ({
              species: set.species,
              shiny: set.shiny === true,
              ...(set.nickname?.trim() ? { nickname: set.nickname.trim() } : {}),
            })),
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
      void flushEditorDraft().then(() => navigation.navigate('team-list'));
    },
    save: async (team) => {
      await flushEditorDraft();
      const current = appTeamStore.getTeam(team.id);
      if (!current) throw new Error('Team not found.');
      if (
        current.name !== team.name ||
        current.showdownText !== team.showdownText ||
        current.sharedType !== team.sharedType ||
        current.format !== team.format
      ) {
        await appTeamStore.updateTeam(team.id, {
          name: team.name,
          sets: team.sets,
          format: team.format,
          sharedType: team.sharedType,
        });
      }
      await appTeamStore.saveTeam(team.id);
    },
    draftChange: async (team) => {
      await queueEditorDraftSave(team);
    },
    discardDraft: async (teamId) => {
      try {
        await flushEditorDraft();
        await appTeamStore.discardDraft(teamId);
        setEditorKey((key) => key + 1);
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
      if (
        current.name !== team.name ||
        current.showdownText !== team.showdownText ||
        current.sharedType !== team.sharedType ||
        current.format !== team.format
      ) {
        await appTeamStore.updateTeam(team.id, {
          name: team.name,
          sets: team.sets,
          format: team.format,
          sharedType: team.sharedType,
        });
      }
      const result = await validator.validateTeam(team.showdownText, team.format);
      const latest = appTeamStore.getTeam(team.id);
      if (!latest || latest.showdownText !== team.showdownText || latest.format !== team.format) {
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
  };

  const battleActions: BattleActions = {
    chooseMove: async (index, activeSlot, targetLoc) => {
      await battleRef.current?.chooseMove(index, activeSlot, targetLoc);
    },
    chooseSwitch: async (slot, activeSlot) => {
      await battleRef.current?.chooseSwitch(slot, activeSlot);
    },
    setPreviewLead: async (index, leadIndex) => {
      battleRef.current?.setPreviewLead(index, leadIndex);
    },
    clearSlotChoice: (activeSlot) => {
      battleRef.current?.clearSlotChoice(activeSlot);
    },
    toggleTera: (activeSlot) => {
      battleRef.current?.toggleTera(activeSlot);
    },
    toggleMega: (activeSlot) => {
      battleRef.current?.toggleMega(activeSlot);
    },
    toggleTimer: async () => {
      await battleRef.current?.toggleTimer();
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
    cancelChoice: async () => {
      await battleRef.current?.cancelChoice();
    },
    queueAgain: async () => {
      const controller = lobbyRef.current;
      const snapshot = battleRef.current?.getSnapshot() ?? battleSnapshot;
      if (
        !controller ||
        !snapshot ||
        snapshot.battle.status !== 'ended' ||
        controller.isQueued() ||
        queueAgainBusyRef.current
      ) {
        return;
      }
      const currentSession = sessionStore.get();
      const battleFormat = snapshot.battle.format || selectedFormatRef.current;
      const formatInfo = resolveFormatInfo(battleFormat, currentSession.advertisedFormats);
      const formatId = formatInfo?.id ?? battleFormat;
      controller.setFormat(formatId);
      selectedFormatRef.current = formatId;
      setSelectedFormatId(formatId);
      let team: LobbyTeam | null = null;
      if (formatInfo?.teamMode !== 'random') {
        const teamId = snapshot.teamUsed.id || selectedRef.current;
        team = teamId
          ? (teamsRef.current.find((candidate) => candidate.id === teamId) ?? null)
          : null;
      }
      if (team) {
        controller.selectTeam(team.id);
        selectedRef.current = team.id;
        setSelectedTeamId(team.id);
      } else if (formatInfo?.teamMode === 'random') {
        controller.selectTeam(null);
        selectedRef.current = null;
        setSelectedTeamId(null);
      }
      queueAgainBusyRef.current = true;
      setQueueAgainBusy(true);
      setQueueAgainError(null);
      setLobbyError(null);
      try {
        const result = await controller.joinQueue(team, formatId);
        setQueued(controller.isQueued());
        const message = result.ok ? null : (result.error ?? 'Could not join the queue.');
        setLobbyError(message);
        setQueueAgainError(message);
        if (result.ok) {
          navigateAwayFromEditor('lobby');
        }
        if (result.ok && settingsStore.get().lastFormatId !== formatId) {
          void settingsStore
            .update({ lastFormatId: formatId })
            .then(setSettings)
            .catch(() => {
              // Remembering the last mode is best-effort; queueing still proceeds.
            });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setQueueAgainError(message);
        setLobbyError(message);
      } finally {
        queueAgainBusyRef.current = false;
        setQueueAgainBusy(false);
      }
    },
    rematch: async () => {
      const snapshot = battleRef.current?.getSnapshot() ?? battleSnapshot;
      if (
        !snapshot ||
        snapshot.battle.status !== 'ended' ||
        snapshot.battle.spectating ||
        rematchBusyRef.current ||
        rematchSent
      ) {
        return;
      }
      const current = sessionStore.get();
      if (
        !current.username ||
        current.connectionState !== 'connected' ||
        sessionStore.isActionBlocked()
      ) {
        setRematchError('Sign in and connect before challenging a player.');
        return;
      }
      if (challengesStore.getState().outgoing) {
        setRematchError('Cancel your pending challenge before challenging another player.');
        return;
      }
      const plan = resolveRematchPlan({
        battle: snapshot.battle,
        teamUsedId: snapshot.teamUsed.id,
        selfUsername: current.username,
        advertisedFormats: current.advertisedFormats,
        advertisedFormatIds: current.advertisedFormatIds,
        teams: teamsRef.current,
        selectedTeamId: selectedRef.current,
      });
      if (!plan.ok) {
        setRematchError(plan.error);
        return;
      }
      rematchBusyRef.current = true;
      setRematchBusy(true);
      setRematchError(null);
      awaitingRematchResponseRef.current = true;
      try {
        for (const message of buildChallengeMessages(
          plan.packedTeam,
          plan.formatId,
          plan.opponentName,
        )) {
          await wsSend(message);
        }
        const outgoingAfter = challengesStore.getState().outgoing;
        rematchTargetRef.current = { userId: plan.opponentId, format: plan.formatId };
        rematchConfirmedRef.current = Boolean(
          outgoingAfter && showdownId(outgoingAfter.to) === plan.opponentId,
        );
        setRematchSent(true);
      } catch (error) {
        awaitingRematchResponseRef.current = false;
        rematchTargetRef.current = null;
        rematchConfirmedRef.current = false;
        setRematchSent(false);
        setRematchError(challengeFailureMessage(error));
      } finally {
        rematchBusyRef.current = false;
        setRematchBusy(false);
      }
    },
    sendChat: async (text) => {
      if (!battleRef.current) throw new Error('battle_unavailable');
      await battleRef.current.sendChat(text);
    },
  };

  const historyActions: HistoryActions = {
    open: (entryId) => {
      navigation.navigate('history-viewer', { entryId });
    },
    remove: async (entryId) => {
      try {
        await appHistoryStore.deleteEntry(entryId, { confirmed: true });
        setHistoryError(null);
        const entries = await appHistoryStore.list();
        setHistoryEntries(entries);
      } catch {
        setHistoryError('Could not delete the saved battle.');
      }
    },
    clearAll: async () => {
      try {
        await appHistoryStore.clearAll({ confirmed: true });
        setHistoryError(null);
        setHistoryEntries([]);
      } catch {
        setHistoryError('Could not clear saved battle history.');
      }
    },
    refresh: async () => {
      setHistoryLoading(true);
      try {
        const entries = await appHistoryStore.list();
        setHistoryEntries(entries);
        setHistoryError(null);
      } catch {
        setHistoryError('Could not read saved battle history.');
      } finally {
        setHistoryLoading(false);
      }
    },
    retryViewer: () => setViewerReload((value) => value + 1),
    importReplay: async (text) => {
      try {
        const result = await appHistoryStore.importReplayLog(text, {
          selfName: sessionStore.get().username || undefined,
        });
        const entries = await appHistoryStore.list();
        setHistoryEntries(entries);
        setHistoryError(null);
        return { ok: true, duplicate: result.duplicate };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Could not import the replay.',
        };
      }
    },
    exportEntry: async (entry) => {
      try {
        const logText = await appHistoryStore.exportLog(entry.id);
        if (typeof document === 'undefined') return;
        const blob = new Blob([logText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${entry.id}.log`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      } catch {
        setHistoryError('Could not export the saved battle log.');
      }
    },
  };

  const inBattle = Boolean(
    battleSnapshot && battleSnapshot.battle.status !== 'ended' && !battleSnapshot.battle.spectating,
  );
  const spectating = Boolean(battleSnapshot?.battle.spectating);
  const editLocked = queued || inBattle;
  const lockReason = queued
    ? 'You are queued for matchmaking.'
    : inBattle
      ? 'You are in a battle.'
      : null;

  const navigateWithGuard = (target: ScreenId, params: Record<string, string> = {}): void => {
    navigateAwayFromEditor(target, params);
  };

  const signedIn = Boolean(session.username);
  const displayScreen: ScreenId = signedIn && state.screen === 'sign-in' ? 'lobby' : state.screen;
  const teamListFormat =
    displayScreen === 'team-list' &&
    state.params.format &&
    resolveFormatInfo(state.params.format, session.advertisedFormats)?.teamMode === 'team'
      ? state.params.format
      : null;
  const activeTeamId =
    displayScreen === 'team-editor'
      ? editorTeamId
      : displayScreen === 'team-study'
        ? (state.params.teamId ?? null)
        : null;
  const themeButton = (
    <button
      type="button"
      class="theme-toggle theme-toggle-icon-only"
      aria-label={`Color theme: ${THEME_LABEL[settings.theme]}. Switch theme`}
      title={`Theme: ${THEME_LABEL[settings.theme]}`}
      onClick={cycleTheme}
    >
      <Icon name={THEME_ICON[settings.theme]} class="theme-toggle-icon" />
    </button>
  );

  if (launching) {
    return (
      <div class="launch-shell" role="status" aria-live="polite" aria-label="Loading Battle Lens">
        <div class="launch-panel">
          <p class="launch-app-name">Battle Lens</p>
          <span class="launch-spinner" aria-hidden="true" />
          <p class="launch-message">Checking your saved session…</p>
        </div>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div class="auth-shell">
        <a class="skip-link" href="#main-content">
          Skip to main content
        </a>
        <div class="auth-topbar">
          <div class="topbar-status">
            <ConnectionStatus
              state={session.connectionState}
              blocked={session.moderationBlocked}
              onReconnect={onReconnect}
            />
            {updateAvailableVersion && (
              <span
                class="update-available-pill"
                role="status"
                title={`Version ${updateAvailableVersion} is available. Sign in and open Settings to install it.`}
              >
                <span class="update-available-dot" aria-hidden="true" />
                Update {updateAvailableVersion} available
              </span>
            )}
            {themeButton}
          </div>
        </div>
        <main class="auth-main" id="main-content" tabIndex={-1}>
          <p class="auth-app-name">Battle Lens</p>
          <ErrorBoundary>
            <SignIn
              session={session}
              loading={session.connectionState === 'reconnecting'}
              onSignIn={onSignIn}
              onSignOut={onSignOut}
            />
          </ErrorBoundary>
        </main>
      </div>
    );
  }

  return (
    <div class={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <a class="skip-link" href="#main-content">
        Skip to main content
      </a>
      <aside class="app-sidebar" id="app-sidebar" data-collapsed={sidebarCollapsed}>
        <SidebarNav
          displayScreen={displayScreen}
          teams={teamRecords}
          activeTeamId={activeTeamId}
          inBattle={inBattle}
          queued={queued}
          spectating={spectating}
          updateAvailableVersion={updateAvailableVersion}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
          onNavigate={navigateWithGuard}
          onOpenTeam={teamActions.open}
        />
      </aside>
      <div class="app-workspace">
        <header
          class={`app-topbar${displayScreen === 'battle' && battleSnapshot ? ' has-battle-info' : ''}`}
        >
          {displayScreen === 'battle' && battleSnapshot && (
            <div class="topbar-battle-slot">
              <BattleHeaderInfo battle={battleSnapshot} compact />
            </div>
          )}
          <div class="topbar-status">
            <ConnectionStatus
              state={session.connectionState}
              blocked={session.moderationBlocked}
              onReconnect={onReconnect}
            />
            {updateAvailableVersion && (
              <button
                type="button"
                class="update-available-pill"
                title={`Version ${updateAvailableVersion} is available. Open Settings to review the changelog and install it.`}
                onClick={() => navigateWithGuard('settings-about')}
              >
                <span class="update-available-dot" aria-hidden="true" />
                Update {updateAvailableVersion} available
              </button>
            )}
            <AccountMenu username={session.username} onSignOut={onSignOut} />
            {themeButton}
          </div>
        </header>
        <main class="app-main" id="main-content" tabIndex={-1}>
          <ErrorBoundary>
            {renderScreen({
              screen: displayScreen,
              studyTeamId: state.params.teamId ?? null,
              session,
              teams,
              teamsLoading,
              teamsError,
              teamRecords,
              teamStoreLoading,
              teamStoreError,
              teamListFormat,
              onClearTeamFilter: () => navigation.navigate('team-list'),
              editorTeamId,
              editorKey,
              editLocked,
              lockReason,
              selectedTeamId,
              selectedFormatId,
              roomId: state.params.roomId ?? null,
              roomsSnapshot,
              pendingRoomLink,
              pendingChallengeLink,
              challengesSnapshot,
              challengeError,
              recentPlayers,
              onJoinRoom: joinRoom,
              onInviteToRoom: inviteToRoom,
              onSendRoomChat: sendRoomChat,
              onLeaveRoom: leaveRoom,
              onDismissRoomInvite: dismissRoomInvite,
              onOpenRoom: openRoom,
              spectateSnapshot,
              onRefreshSpectate: refreshSpectate,
              onWatchSpectate: watchSpectateBattle,
              onOpenSpectateBattle: () => navigation.navigate('battle'),
              onBackToSpectate: () => navigation.navigate('spectate'),
              onChallengePlayer: sendChallenge,
              onAcceptChallenge: acceptChallenge,
              onRejectChallenge: rejectChallenge,
              onCancelChallenge: cancelChallenge,
              onRemoveRecentPlayer: removeRecentPlayer,
              onToggleFavoriteRecentPlayer: toggleFavoriteRecentPlayer,
              queued,
              queueAgainBusy,
              queueAgainError,
              rematchBusy,
              rematchSent,
              rematchError,
              lobbyError,
              battleSnapshot,
              historyEntries,
              historyLoading,
              historyError,
              viewerEntry,
              viewerLog,
              viewerLoading,
              viewerError,
              settings,
              settingsLoading,
              settingsError,
              favoriteFormatIds: settings.favoriteFormats ?? [],
              onToggleFavoriteFormat,
              onRetrySettings,
              onSaveSettings,
              onThemeChange,
              onBattleAnimationsChange,
              updateManager: updates,
              onSignIn,
              onSignOut,
              onSelectTeam,
              onSelectFormat,
              onJoinQueue,
              onCancelQueue,
              battleActions,
              teamActions,
              historyActions,
            })}
          </ErrorBoundary>
        </main>
      </div>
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
