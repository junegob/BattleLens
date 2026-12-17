import { useEffect, useState } from 'preact/hooks';

import { listGameFormats } from '../../../coach/src/dex';
import { Icon, type IconName } from './Icon';
import { SCREENS, type ScreenId } from '../state/navigation';

const TEAM_FORMATS = listGameFormats().filter((format) => format.teamMode === 'team');

const NAV_GROUPS: ReadonlyArray<{
  id: string;
  label: string;
  screens: readonly ScreenId[];
}> = [
  { id: 'play', label: 'Play', screens: ['lobby', 'battle', 'coach-feed'] },
  { id: 'review', label: 'Review', screens: ['history-list', 'history-viewer'] },
  { id: 'account', label: 'Account', screens: ['settings-about'] },
];

const NAV_ICONS: Record<ScreenId, IconName> = {
  'sign-in': 'sign-in',
  lobby: 'lobby',
  battle: 'battle',
  'coach-feed': 'coach',
  'team-list': 'teams',
  'team-editor': 'editor',
  'team-study': 'study',
  'history-list': 'history',
  'history-viewer': 'viewer',
  'settings-about': 'settings',
};

export interface SidebarTeam {
  id: string;
  name: string;
  format: string;
}

export interface SidebarNavProps {
  displayScreen: ScreenId;
  teams: readonly SidebarTeam[];
  activeTeamId: string | null;
  inBattle: boolean;
  queued: boolean;
  onNavigate: (screen: ScreenId, params?: Record<string, string>) => void;
  onOpenTeam: (teamId: string) => void;
}

export function SidebarNav({
  displayScreen,
  teams,
  activeTeamId,
  inBattle,
  queued,
  onNavigate,
  onOpenTeam,
}: SidebarNavProps) {
  const activeTeamFormat = teams.find((team) => team.id === activeTeamId)?.format ?? null;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    play: true,
    review: true,
    account: true,
  });
  const [teamsOpen, setTeamsOpen] = useState(true);
  const [openModes, setOpenModes] = useState<Record<string, boolean>>(() =>
    activeTeamFormat ? { [activeTeamFormat]: true } : {},
  );

  useEffect(() => {
    if (!activeTeamFormat) return;
    setTeamsOpen(true);
    setOpenModes((previous) =>
      previous[activeTeamFormat] ? previous : { ...previous, [activeTeamFormat]: true },
    );
  }, [activeTeamFormat]);

  const toggleGroup = (id: string) => {
    setOpenGroups((previous) => ({ ...previous, [id]: !previous[id] }));
  };

  const toggleMode = (id: string) => {
    setOpenModes((previous) => ({ ...previous, [id]: !previous[id] }));
  };

  const renderGroup = (group: (typeof NAV_GROUPS)[number]) => {
    const expanded = openGroups[group.id] !== false;
    const listId = `nav-group-${group.id}`;
    return (
      <div class="nav-group" key={group.id}>
        <button
          type="button"
          class="nav-group-toggle"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => toggleGroup(group.id)}
        >
          <Icon name="chevron" class={`nav-chevron${expanded ? ' is-open' : ''}`} />
          <span class="nav-group-label">{group.label}</span>
        </button>
        {expanded && (
          <ul class="nav-list" id={listId}>
            {group.screens.map((screen) => {
              const screenMeta = SCREENS[screen];
              const active = displayScreen === screen;
              const live = screen === 'battle' && inBattle;
              const searching = screen === 'lobby' && queued;
              return (
                <li key={screen}>
                  <button
                    type="button"
                    class={`nav-button${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onNavigate(screen)}
                  >
                    <Icon name={NAV_ICONS[screen]} class="nav-icon" />
                    <span class="nav-label">{screenMeta.label}</span>
                    {(live || searching) && (
                      <span
                        class="nav-live-dot"
                        data-live={live ? 'battle' : 'queue'}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const generalTeamsActive = displayScreen === 'team-list';
  const modeGroups = TEAM_FORMATS.map((format) => ({
    format,
    teams: teams.filter((team) => (team.format || 'gen9monotype') === format.id),
  })).filter((group) => group.teams.length > 0);

  return (
    <nav class="app-nav" aria-label="Screens">
      {renderGroup(NAV_GROUPS[0]!)}
      <div class="nav-group nav-tree" role="group" aria-label="Teams">
        <div class="nav-tree-row nav-tree-root-row">
          {modeGroups.length > 0 && (
            <button
              type="button"
              class="nav-tree-expander"
              aria-expanded={teamsOpen}
              aria-label="Toggle game modes under Teams (general)"
              onClick={() => setTeamsOpen((value) => !value)}
            >
              <Icon name="chevron" class={`nav-chevron${teamsOpen ? ' is-open' : ''}`} />
            </button>
          )}
          <button
            type="button"
            class={`nav-button nav-tree-link${generalTeamsActive ? ' is-active' : ''}`}
            aria-current={generalTeamsActive ? 'page' : undefined}
            onClick={() => onNavigate('team-list')}
          >
            <Icon name="teams" class="nav-icon" />
            <span class="nav-label">Teams (general)</span>
          </button>
        </div>
        {teamsOpen && modeGroups.length > 0 && (
          <ul class="nav-tree-children">
            {modeGroups.map(({ format, teams: modeTeams }) => {
              const expanded = Boolean(openModes[format.id]);
              const listId = `nav-mode-${format.id}`;
              return (
                <li key={format.id}>
                  <div class="nav-tree-row">
                    <button
                      type="button"
                      class="nav-tree-label"
                      aria-expanded={expanded}
                      aria-controls={listId}
                      onClick={() => toggleMode(format.id)}
                    >
                      <Icon name="chevron" class={`nav-chevron${expanded ? ' is-open' : ''}`} />
                      <span>{format.label}</span>
                    </button>
                  </div>
                  {expanded && (
                    <ul class="nav-tree-children" id={listId}>
                      {modeTeams.map((team) => {
                        const leafActive = activeTeamId === team.id;
                        return (
                          <li key={team.id}>
                            <button
                              type="button"
                              class={`nav-button nav-tree-leaf nav-team-leaf${
                                leafActive ? ' is-active' : ''
                              }`}
                              aria-current={leafActive ? 'page' : undefined}
                              aria-label={`${team.name} (${format.label} team)`}
                              data-team-id={team.id}
                              onClick={() => onOpenTeam(team.id)}
                            >
                              <Icon name="editor" class="nav-icon" />
                              <span class="nav-label">{team.name}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {NAV_GROUPS.slice(1).map(renderGroup)}
    </nav>
  );
}
