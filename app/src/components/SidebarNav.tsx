import { useEffect, useState } from 'preact/hooks';

import { formatLabel, listGameFormats } from '../../../coach/src/dex';
import { Icon } from './Icon';
import type { ScreenId } from '../state/navigation';

const TEAM_FORMATS = listGameFormats().filter((format) => format.isTeambuilderFormat);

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
  /** True when a spectator battle is currently open. */
  spectating?: boolean;
  updateAvailableVersion?: string | null;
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
  spectating = false,
  updateAvailableVersion = null,
  onNavigate,
  onOpenTeam,
  collapsed = false,
  onToggleCollapse,
}: SidebarNavProps) {
  const activeTeamFormat = teams.find((team) => team.id === activeTeamId)?.format ?? null;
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

  const toggleMode = (id: string) => {
    setOpenModes((previous) => ({ ...previous, [id]: !previous[id] }));
  };

  const generalTeamsActive = displayScreen === 'team-list';
  const teamsBranchActive = generalTeamsActive || Boolean(activeTeamId);
  const historyActive = displayScreen === 'history-list' || displayScreen === 'history-viewer';
  const spectateActive =
    displayScreen === 'spectate' ||
    ((displayScreen === 'battle' || displayScreen === 'coach-feed') && spectating);
  const playActive =
    displayScreen === 'lobby' ||
    displayScreen === 'room' ||
    ((displayScreen === 'battle' || displayScreen === 'coach-feed') && !spectating);
  const playLabel = inBattle ? 'Battle' : 'Play';
  const playLive = inBattle ? 'battle' : queued ? 'queue' : null;
  const settingsActive = displayScreen === 'settings-about';
  const teamFormatIds = [...new Set(teams.map((team) => team.format || 'gen9monotype'))];
  const modeGroups = teamFormatIds
    .map((formatId) => {
      const known = TEAM_FORMATS.find((format) => format.id === formatId);
      return {
        format: known ?? { id: formatId, label: formatLabel(formatId) },
        teams: teams.filter((team) => (team.format || 'gen9monotype') === formatId),
      };
    })
    .filter((group) => group.teams.length > 0);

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
          <div class="nav-group nav-play-group">
            <button
              type="button"
              class={`nav-button nav-play-link${playActive ? ' is-active' : ''}`}
              aria-current={playActive ? 'page' : undefined}
              aria-label={collapsed ? playLabel : undefined}
              title={playLabel}
              onClick={() => onNavigate(inBattle ? 'battle' : 'lobby')}
            >
              <Icon name={inBattle ? 'battle' : 'lobby'} class="nav-icon" />
              {!collapsed && <span class="nav-label">{playLabel}</span>}
              {playLive && <span class="nav-live-dot" data-live={playLive} aria-hidden="true" />}
            </button>
            <div class="nav-sub-list nav-play-sub-list">
              <button
                type="button"
                class={`nav-button nav-spectate-link${spectateActive ? ' is-active' : ''}`}
                aria-current={spectateActive ? 'page' : undefined}
                aria-label={collapsed ? 'Spectate' : undefined}
                title="Spectate"
                onClick={() => onNavigate('spectate')}
              >
                <Icon name="eye" class="nav-icon" />
                {!collapsed && <span class="nav-label">Spectate</span>}
                {spectating && (
                  <span class="nav-live-dot" data-live="spectate" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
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
            aria-label={
              updateAvailableVersion
                ? `Settings, update ${updateAvailableVersion} available`
                : collapsed
                  ? 'Settings'
                  : undefined
            }
            title={
              updateAvailableVersion
                ? `Settings - update ${updateAvailableVersion} available`
                : 'Settings'
            }
            onClick={() => onNavigate('settings-about')}
          >
            <Icon name="settings" class="nav-icon" />
            {!collapsed && <span class="nav-label">Settings</span>}
            {updateAvailableVersion &&
              (collapsed ? (
                <span class="nav-update-dot" aria-hidden="true" />
              ) : (
                <span
                  class="nav-update-badge"
                  title={`Version ${updateAvailableVersion} is available`}
                >
                  Update
                </span>
              ))}
          </button>
        </div>
      </nav>
    </>
  );
}
