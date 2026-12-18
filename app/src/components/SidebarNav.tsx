import { useEffect, useState } from 'preact/hooks';

import { listGameFormats } from '../../../coach/src/dex';
import { Icon, type IconName } from './Icon';
import { SCREENS, type ScreenId } from '../state/navigation';

const TEAM_FORMATS = listGameFormats().filter((format) => format.teamMode === 'team');

const NAV_GROUPS: ReadonlyArray<{
  id: string;
  label: string;
  icon: IconName;
  screens: readonly ScreenId[];
}> = [{ id: 'play', label: 'Play', icon: 'lobby', screens: ['lobby', 'battle', 'coach-feed'] }];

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
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function SidebarNav({
  displayScreen,
  teams,
  activeTeamId,
  inBattle,
  queued,
  onNavigate,
  onOpenTeam,
  collapsed = false,
  onToggleCollapse,
}: SidebarNavProps) {
  const activeTeamFormat = teams.find((team) => team.id === activeTeamId)?.format ?? null;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ play: true });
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
    const activeChild = group.screens.includes(displayScreen);
    const listId = `nav-group-${group.id}`;
    return (
      <div class="nav-group" key={group.id}>
        <button
          type="button"
          class={`nav-button nav-section-toggle${activeChild ? ' has-active' : ''}`}
          aria-expanded={collapsed ? undefined : expanded}
          aria-controls={collapsed ? undefined : listId}
          aria-label={collapsed ? group.label : undefined}
          title={group.label}
          onClick={() => {
            if (collapsed) {
              setOpenGroups((previous) => ({ ...previous, [group.id]: true }));
              onToggleCollapse?.();
              return;
            }
            toggleGroup(group.id);
          }}
        >
          <Icon name={group.icon} class="nav-icon" />
          {!collapsed && <span class="nav-label">{group.label}</span>}
          {!collapsed && <Icon name="chevron" class={`nav-chevron${expanded ? ' is-open' : ''}`} />}
        </button>
        {!collapsed && expanded && (
          <ul class="nav-list nav-sub-list" id={listId}>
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
  const teamsBranchActive = generalTeamsActive || Boolean(activeTeamId);
  const historyActive = displayScreen === 'history-list' || displayScreen === 'history-viewer';
  const settingsActive = displayScreen === 'settings-about';
  const modeGroups = TEAM_FORMATS.map((format) => ({
    format,
    teams: teams.filter((team) => (team.format || 'gen9monotype') === format.id),
  })).filter((group) => group.teams.length > 0);

  return (
    <>
      <div class="sidebar-header">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            <Icon name="battle" />
          </span>
          {!collapsed && <h1>Battle Lens</h1>}
        </div>
        <button
          type="button"
          class="sidebar-collapse-button"
          aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          aria-expanded={!collapsed}
          aria-controls="app-sidebar"
          title={collapsed ? 'Expand menu' : 'Collapse menu'}
          onClick={() => onToggleCollapse?.()}
        >
          <Icon name="menu" class="sidebar-collapse-icon" />
        </button>
      </div>
      <nav class="app-nav" aria-label="Screens">
        <div class="nav-primary">
          {renderGroup(NAV_GROUPS[0]!)}
          <div class="nav-group nav-tree" role="group" aria-label="Teams">
            <div class="nav-tree-row nav-tree-root-row">
              <button
                type="button"
                class={`nav-button nav-tree-link${
                  generalTeamsActive || (collapsed && teamsBranchActive) ? ' is-active' : ''
                }`}
                aria-current={generalTeamsActive ? 'page' : undefined}
                aria-label={collapsed ? 'Teams' : undefined}
                title="Teams"
                onClick={() => onNavigate('team-list')}
              >
                <Icon name="teams" class="nav-icon" />
                {!collapsed && <span class="nav-label">Teams</span>}
              </button>
              {!collapsed && modeGroups.length > 0 && (
                <button
                  type="button"
                  class="nav-tree-expander"
                  aria-expanded={teamsOpen}
                  aria-label="Toggle game modes under Teams"
                  onClick={() => setTeamsOpen((value) => !value)}
                >
                  <Icon name="chevron" class={`nav-chevron${teamsOpen ? ' is-open' : ''}`} />
                </button>
              )}
            </div>
            {!collapsed && teamsOpen && modeGroups.length > 0 && (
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
          <button
            type="button"
            class={`nav-button${historyActive ? ' is-active' : ''}`}
            aria-current={historyActive ? 'page' : undefined}
            aria-label={collapsed ? 'History' : undefined}
            title="History"
            onClick={() => onNavigate('history-list')}
          >
            <Icon name="history" class="nav-icon" />
            {!collapsed && <span class="nav-label">History</span>}
          </button>
        </div>
        <div class="nav-secondary">
          <button
            type="button"
            class={`nav-button nav-settings-link${settingsActive ? ' is-active' : ''}`}
            aria-current={settingsActive ? 'page' : undefined}
            aria-label={collapsed ? 'Settings' : undefined}
            title="Settings"
            onClick={() => onNavigate('settings-about')}
          >
            <Icon name="settings" class="nav-icon" />
            {!collapsed && <span class="nav-label">Settings</span>}
          </button>
        </div>
      </nav>
    </>
  );
}
