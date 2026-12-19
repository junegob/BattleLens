import { useEffect, useRef, useState } from 'preact/hooks';

import { formatLabel } from '../../../coach/src/dex';
import type { AdvertisedFormat } from '../../../coach/src/protocol/stream';
import { EmptyState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import { SearchableSelect, type SearchableSelectOption } from '../components/SearchableSelect';
import type { SpectateListFilters } from '../net/showdown-client';
import type { BattleSnapshot } from '../state/battle';
import { advertisedFormatOptions, resolveFormatInfo } from '../state/format-options';
import type { SpectateBattle } from '../state/spectate';
import { historyFormatCategory } from './HistoryList';

export interface SpectateProps {
  connected: boolean;
  blocked: boolean;
  loading: boolean;
  battles: readonly SpectateBattle[] | null;
  error: string | null;
  joiningRoomId: string | null;
  advertisedFormatIds: readonly string[];
  advertisedFormats?: readonly AdvertisedFormat[];
  favoriteFormatIds?: readonly string[];
  onToggleFavoriteFormat?: (formatId: string) => void;
  activeBattle: BattleSnapshot | null;
  onRefresh: (filters: SpectateListFilters) => Promise<{ ok: boolean; error?: string }> | void;
  onSpectate: (battleId: string) => Promise<{ ok: boolean; error?: string }> | void;
  onOpenBattle: () => void;
}

const ELO_FILTERS = ['', '1100', '1300', '1500', '1700', '1900'] as const;

function battleStatusText(battle: BattleSnapshot): string {
  if (battle.battle.status === 'ended') return 'Ended';
  if (battle.battle.status === 'preview') return 'Team preview';
  return `Turn ${battle.battle.turn}`;
}

export function Spectate({
  connected,
  blocked,
  loading,
  battles,
  error,
  joiningRoomId,
  advertisedFormatIds,
  advertisedFormats = [],
  favoriteFormatIds = [],
  onToggleFavoriteFormat,
  activeBattle,
  onRefresh,
  onSpectate,
  onOpenBattle,
}: SpectateProps) {
  const [format, setFormat] = useState('');
  const [minElo, setMinElo] = useState('');
  const [prefix, setPrefix] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const initialLoadedRef = useRef(false);

  const formatDisplay = (id: string): string =>
    resolveFormatInfo(id, advertisedFormats)?.label ?? formatLabel(id);
  const formatOptions: SearchableSelectOption[] = [
    {
      value: '',
      label: 'All formats',
      section: '',
      column: 1,
      searchText: 'All formats',
      favoriteDisabled: true,
    },
    ...advertisedFormatOptions(advertisedFormats, advertisedFormatIds),
  ];
  const hasActiveFilters = Boolean(format || minElo || prefix.trim());
  const displayError = feedback?.kind === 'error' ? feedback.text : error;
  const watching = activeBattle && activeBattle.battle.spectating ? activeBattle : null;
  const joinedName = joiningRoomId
    ? (battles?.find((battle) => battle.id === joiningRoomId)?.p1 ?? joiningRoomId)
    : null;

  const runRefresh = async (nextFilters: SpectateListFilters): Promise<void> => {
    if (busyAction) return;
    if (!connected || blocked) {
      setFeedback({ kind: 'error', text: 'Sign in and connect to load active battles.' });
      return;
    }
    setBusyAction('refresh');
    setFeedback(null);
    try {
      const result = await onRefresh(nextFilters);
      if (result && !result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not load active battles.' });
      }
    } catch (errorValue) {
      setFeedback({
        kind: 'error',
        text: errorValue instanceof Error ? errorValue.message : 'Could not load active battles.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  useEffect(() => {
    if (initialLoadedRef.current) return;
    if (!connected || blocked) return;
    initialLoadedRef.current = true;
    void runRefresh({ format: '', minElo: '', usernamePrefix: '' });
    // runRefresh is recreated per render; the ref above ensures this fires once on first open.
  }, [connected, blocked]);

  const watchBattle = async (battleId: string): Promise<void> => {
    if (busyAction || joiningRoomId) return;
    if (!connected || blocked) {
      setFeedback({ kind: 'error', text: 'Sign in and connect before spectating a battle.' });
      return;
    }
    setBusyAction(`watch:${battleId}`);
    setFeedback(null);
    try {
      const result = await onSpectate(battleId);
      if (result && !result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not spectate this battle.' });
      }
    } catch (errorValue) {
      setFeedback({
        kind: 'error',
        text: errorValue instanceof Error ? errorValue.message : 'Could not spectate this battle.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const clearFilters = (): void => {
    setFormat('');
    setMinElo('');
    setPrefix('');
    void runRefresh({ format: '', minElo: '', usernamePrefix: '' });
  };

  const listLoading = loading || (connected && !blocked && battles === null && !displayError);
  const filterDisabled = !connected || blocked || busyAction !== null || loading;

  return (
    <section class="screen-section spectate-screen" aria-labelledby="spectate-heading">
      <header class="page-heading-row">
        <div>
          <h3 id="spectate-heading" class="section-heading">
            Spectate
          </h3>
          <p class="spectate-subtitle">
            Watch active public Showdown battles. Spectated battles are not saved to your History.
          </p>
        </div>
        <button
          type="button"
          class="button"
          disabled={!connected || blocked || busyAction !== null || loading}
          onClick={() => void runRefresh({ format, minElo, usernamePrefix: prefix })}
        >
          <Icon name="refresh" class="button-icon" /> Refresh
        </button>
      </header>

      {!connected && (
        <section class="state-panel format-pending" role="status">
          <p>Sign in and connect to load and spectate active public battles.</p>
        </section>
      )}
      {connected && blocked && (
        <section class="state-panel state-error" role="alert">
          <p>Spectating is unavailable while moderation restrictions apply.</p>
        </section>
      )}

      {watching && (
        <section class="state-panel spectate-current" aria-label="Currently spectating">
          <div class="spectate-current-copy">
            <h4>Currently watching</h4>
            <p>
              <strong>{watching.battle.players.self.name || 'Player 1'}</strong> vs{' '}
              <strong>{watching.battle.players.opponent.name || 'Player 2'}</strong> -{' '}
              {formatDisplay(watching.battle.format)} - {battleStatusText(watching)}
            </p>
          </div>
          <button type="button" class="button button-primary-soft" onClick={onOpenBattle}>
            {watching.battle.status === 'ended' ? 'Open final board' : 'Return to battle'}
          </button>
        </section>
      )}

      <form
        class="state-panel spectate-filters"
        onSubmit={(event) => {
          event.preventDefault();
          void runRefresh({ format, minElo, usernamePrefix: prefix });
        }}
      >
        <div class="spectate-filter-field">
          <label class="field-label" for="spectate-format">
            Format
          </label>
          <SearchableSelect
            id="spectate-format"
            ariaLabel="Spectate format"
            value={format}
            options={formatOptions}
            favoriteValues={favoriteFormatIds}
            onToggleFavorite={onToggleFavoriteFormat}
            placeholder="All formats"
            disabled={filterDisabled}
            onChange={setFormat}
          />
        </div>
        <div class="spectate-filter-field">
          <label class="field-label" for="spectate-elo">
            Minimum rating
          </label>
          <select
            id="spectate-elo"
            class="text-input"
            value={minElo}
            disabled={filterDisabled}
            onChange={(event) => setMinElo(event.currentTarget.value)}
          >
            {ELO_FILTERS.map((value) => (
              <option key={value || 'any'} value={value}>
                {value ? `${value}+` : 'Any rating'}
              </option>
            ))}
          </select>
        </div>
        <div class="spectate-filter-field spectate-filter-search">
          <label class="field-label" for="spectate-prefix">
            Username prefix
          </label>
          <input
            id="spectate-prefix"
            class="text-input"
            type="search"
            value={prefix}
            placeholder="Player name"
            autocomplete="off"
            spellcheck={false}
            disabled={filterDisabled}
            onInput={(event) => setPrefix(event.currentTarget.value)}
          />
        </div>
        <div class="inline-actions spectate-filter-actions">
          <button
            type="submit"
            class="button button-primary"
            disabled={!connected || blocked || busyAction !== null || loading}
          >
            Apply filters
          </button>
          {hasActiveFilters && (
            <button
              type="button"
              class="button"
              disabled={!connected || blocked || busyAction !== null || loading}
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
        </div>
      </form>

      {displayError && (
        <section class="state-panel state-error" role="alert">
          <p>{displayError}</p>
        </section>
      )}
      {joiningRoomId && (
        <p class="spectate-joining" role="status" aria-live="polite">
          Joining battle{joinedName ? ` (${joinedName})` : ''}...
        </p>
      )}

      {listLoading ? (
        <LoadingState label="Loading active battles." />
      ) : battles === null ? (
        !displayError &&
        connected &&
        !blocked && (
          <EmptyState
            title="No battle list loaded"
            description="Refresh to load the active public battles from Showdown."
          >
            <button
              type="button"
              class="button button-small"
              onClick={() => void runRefresh({ format, minElo, usernamePrefix: prefix })}
            >
              Refresh
            </button>
          </EmptyState>
        )
      ) : battles.length === 0 ? (
        <EmptyState
          title={hasActiveFilters ? 'No battles match these filters' : 'No active battles'}
          description={
            hasActiveFilters
              ? 'Try a different format, rating, or username prefix.'
              : 'No public Showdown battles are going on right now.'
          }
        >
          {hasActiveFilters ? (
            <button
              type="button"
              class="button button-small"
              disabled={!connected || blocked || busyAction !== null}
              onClick={clearFilters}
            >
              Clear filters
            </button>
          ) : (
            <button
              type="button"
              class="button button-small"
              disabled={!connected || blocked || busyAction !== null || loading}
              onClick={() => void runRefresh({ format, minElo, usernamePrefix: prefix })}
            >
              Refresh
            </button>
          )}
        </EmptyState>
      ) : (
        <>
          <p class="history-filter-count" role="status">
            Showing {battles.length === 100 ? '100+' : battles.length}{' '}
            {battles.length === 1 ? 'active battle' : 'active battles'}
          </p>
          <ul class="spectate-list" aria-label="Active public battles">
            {battles.map((battle) => (
              <li class="spectate-battle" key={battle.id} data-battle-id={battle.id}>
                <div class="spectate-battle-main">
                  <div class="spectate-battle-heading">
                    <strong
                      class="history-format-badge"
                      data-format-category={historyFormatCategory(battle.format)}
                    >
                      <span class="history-format-name">{formatDisplay(battle.format)}</span>
                    </strong>
                    {battle.minElo !== null && (
                      <span class="spectate-battle-meta">
                        {battle.minElo === 'tour' ? 'Tournament' : `Rated ${battle.minElo}`}
                      </span>
                    )}
                  </div>
                  <p class="spectate-battle-players">
                    <strong>{battle.p1}</strong> <span class="versus">vs</span>{' '}
                    <strong>{battle.p2}</strong>
                  </p>
                  <code class="room-id-code spectate-battle-id">{battle.id}</code>
                </div>
                <button
                  type="button"
                  class="button button-primary-soft"
                  aria-label={`Spectate ${battle.p1} vs ${battle.p2}`}
                  disabled={!connected || blocked || busyAction !== null || joiningRoomId !== null}
                  onClick={() => void watchBattle(battle.id)}
                >
                  <Icon name="eye" class="button-icon" />{' '}
                  {joiningRoomId === battle.id ? 'Joining...' : 'Spectate'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
