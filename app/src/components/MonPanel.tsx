import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icons, Sprites } from '@pkmn/img';

import { getAbility, getItem, getSpecies } from '../../../coach/src/dex';
import type { ActivePokemon, OwnPokemonDetails, Stat } from '../../../coach/src/protocol/types';
import {
  formatBoostLabel,
  type PanelBoostFx,
  type PanelIncapFx,
  type PanelItemFx,
} from '../state/battle-animations';
import { getStatusInfo, statusNextTickText, type StatusInfo } from '../state/status-info';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import { computeDerivedStats, type PokemonSet } from '../../../teambuilder/src/set-editor';
import { buildOwnPokemonView } from '../state/own-pokemon';
import { Icon } from './Icon';
import { ItemIcon } from './ItemIcon';
import { useSpriteSrc } from './SpeciesSprite';
import {
  FloatingTooltipCard,
  TooltipPortal,
  useDismissStaleHover,
  useFloatingTooltipPosition,
} from './Tooltip';
import { TypeMatchupBadges } from './TypeMatchupBadges';
import { TypeBadge } from './TypeIcon';

export interface MonPanelProps {
  side: 'self' | 'opponent';
  pokemon: ActivePokemon | null;
  /** The matching own-team set, used to compute this Pokémon's actual stats on hover/focus. */
  pokemonSet?: PokemonSet | null;
  /** Own-side request details (moves/stats/ability/item/Tera) for hover and details views. */
  battleDetails?: OwnPokemonDetails | null;
  /** Right-click handler for opening the player's own Pokemon details context menu. */
  onContextMenu?: (event: MouseEvent) => void;
  /** Whether the current format allows Terastallization; hides the inline Tera control when false. */
  teraAllowed?: boolean;
  /** Transient animation class (lunge/hit/faint) derived from newly logged events. */
  fxClass?: string;
  /** Token used to restart transient overlays on repeated events. */
  fxToken?: number;
  fxStatus?: string | null;
  fxBoost?: PanelBoostFx | null;
  fxProtect?: string | null;
  fxItem?: PanelItemFx | null;
  fxSwitchLabel?: string | null;
  fxSwitchOut?: string | null;
  fxSwitchOutLabel?: string | null;
  fxSwitchOutShiny?: boolean;
  fxIncap?: PanelIncapFx | null;
  fxSubstituteNotice?: string | null;
  /** Stage the next badly-poisoned tick will deal, derived from logged poison ticks. */
  toxicStage?: number;
  /** Highlight this panel as a target of the currently hovered spread move. */
  targetPreview?: boolean;
  /** True while this panel is a valid clickable target for the pending move. */
  targetable?: boolean;
  onTargetSelect?: () => void;
  /** Click this own active panel to choose which Pokemon is receiving move orders. */
  actorSelectable?: boolean;
  actorSelected?: boolean;
  actorActionLabel?: string;
  onActorSelect?: () => void;
  /** Doubles layout keeps own status icons under the level badge instead of beside the HP bar. */
  doublesLayout?: boolean;
  /** Whether this own active Pokemon may Terastallize and the inline Tera control toggles it. */
  teraActionable?: boolean;
  teraPlanned?: boolean;
  onToggleTera?: () => void;
  /** Whether this own active Pokemon can Mega Evolve with its held Mega Stone. */
  megaEligible?: boolean;
  /** Whether the Mega Evolution sprite toggle can be changed and whether it is planned. */
  megaActionable?: boolean;
  megaPlanned?: boolean;
  onToggleMega?: () => void;
}

const STAT_LABEL: Record<Stat, string> = {
  hp: 'HP',
  atk: 'Attack',
  def: 'Defense',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Speed',
};

const STAT_SHORT: Record<Stat, string> = {
  hp: 'HP',
  atk: 'Atk',
  def: 'Def',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Spe',
};

function hpTone(percent: number): 'high' | 'mid' | 'low' {
  if (percent > 50) return 'high';
  if (percent > 20) return 'mid';
  return 'low';
}

function safeSpeciesTypes(species: string): string[] {
  try {
    return getSpeciesTypes(species);
  } catch {
    return [];
  }
}

function itemDescription(itemName: string): string | null {
  try {
    const item = getItem(itemName);
    if (!item.exists) return null;
    return item.shortDesc || item.desc || null;
  } catch {
    return null;
  }
}

function abilityDescription(abilityName: string): string | null {
  try {
    const ability = getAbility(abilityName);
    if (!ability?.exists) return null;
    return ability.shortDesc || ability.desc || null;
  } catch {
    return null;
  }
}

function speedRangeForPokemon(
  speciesName: string,
  level: number | null,
): { min: number; max: number } | null {
  try {
    const species = getSpecies(speciesName);
    if (!species.exists) return null;
    const resolvedLevel =
      typeof level === 'number' && Number.isFinite(level) && level > 0 ? Math.trunc(level) : 100;
    const minimum = computeDerivedStats({
      species: speciesName,
      level: resolvedLevel,
      nature: 'Brave',
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      ivs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    });
    const maximum = computeDerivedStats({
      species: speciesName,
      level: resolvedLevel,
      nature: 'Timid',
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 252 },
      ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    });
    return { min: minimum.spe, max: maximum.spe };
  } catch {
    return null;
  }
}

function StatusConditionItem({
  entry,
  side,
  isOpen,
  tickText,
  onOpen,
  onClose,
  onToggle,
}: {
  entry: StatusInfo;
  side: 'self' | 'opponent';
  isOpen: boolean;
  tickText: string | null;
  onOpen: () => void;
  onClose: () => void;
  onToggle: () => void;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipId = `battle-status-tip-${side}-${entry.key}`;
  return (
    <span ref={anchorRef} class="mon-status-anchor">
      <button
        type="button"
        class="mon-status-icon"
        data-status={entry.key}
        aria-label={`${entry.name}: ${entry.description}${tickText ? ` ${tickText}.` : ''}`}
        aria-describedby={isOpen ? tipId : undefined}
        aria-expanded={isOpen}
        onMouseEnter={onOpen}
        onMouseOver={onOpen}
        onMouseLeave={onClose}
        onMouseOut={(event: MouseEvent) => {
          const next = event.relatedTarget as Node | null;
          const current = event.currentTarget as HTMLElement | null;
          if (!next || !current || !current.contains(next)) onClose();
        }}
        onFocus={onOpen}
        onBlur={onClose}
        onClick={onToggle}
      >
        {entry.short}
      </button>
      <FloatingTooltipCard
        open={isOpen}
        triggerRef={anchorRef}
        className="mon-status-tooltip"
        id={tipId}
        maxWidthRem={17}
      >
        <strong>{entry.name}</strong>
        <span>{entry.description}</span>
        {tickText && <span class="mon-status-tick">{tickText}</span>}
      </FloatingTooltipCard>
    </span>
  );
}

/** Active Pokémon panel styled like a classic battle HUD: type colors, HP bar, and full details. */
export function MonPanel({
  side,
  pokemon,
  pokemonSet = null,
  battleDetails = null,
  onContextMenu,
  teraAllowed = true,
  fxClass,
  fxToken = 0,
  fxStatus,
  fxBoost,
  fxProtect,
  fxItem,
  fxSwitchLabel,
  fxSwitchOut = null,
  fxSwitchOutLabel = null,
  fxSwitchOutShiny = false,
  fxIncap = null,
  fxSubstituteNotice = null,
  toxicStage = 1,
  targetPreview = false,
  targetable = false,
  onTargetSelect,
  actorSelectable = false,
  actorSelected = false,
  actorActionLabel,
  onActorSelect,
  doublesLayout = false,
  teraActionable = false,
  teraPlanned = false,
  onToggleTera,
  megaEligible = false,
  megaActionable = false,
  megaPlanned = false,
  onToggleMega,
}: MonPanelProps) {
  const heading = side === 'self' ? 'Your active Pokémon' : 'Opponent active Pokémon';
  // Back sprite only for your own active Pokémon on the battle field; opponents use front sprites.
  // Fainted actives use the static gen-5 PNG so their animated sprite freezes until they are swapped.
  const sprite = pokemon
    ? Sprites.getPokemon(pokemon.species, {
        gen: pokemon.fainted ? 5 : 9,
        side: side === 'self' ? 'p1' : 'p2',
        shiny: pokemon.shiny,
      })
    : null;
  const icon = pokemon
    ? Icons.getPokemon(pokemon.species, {
        side: side === 'self' ? 'p1' : 'p2',
        fainted: pokemon.fainted,
      })
    : null;
  const substituteAnimating = Boolean(fxClass?.includes('fx-substitute'));
  const substituteWanted = Boolean(
    pokemon && !pokemon.fainted && (pokemon.substitute === true || substituteAnimating),
  );
  const substituteUrl = substituteWanted
    ? side === 'self'
      ? 'https://play.pokemonshowdown.com/sprites/ani-back/substitute.gif'
      : 'https://play.pokemonshowdown.com/sprites/ani/substitute.gif'
    : null;
  const spriteSrc = useSpriteSrc(sprite?.url ?? null);
  const iconSrc = useSpriteSrc(icon?.url ?? null);
  const substituteSrc = useSpriteSrc(substituteUrl);
  const showSubstitute = substituteWanted && Boolean(substituteSrc);
  const outgoingSprite = fxSwitchOut
    ? Sprites.getPokemon(fxSwitchOut, {
        gen: 9,
        side: side === 'self' ? 'p1' : 'p2',
        shiny: fxSwitchOutShiny,
      })
    : null;
  const outgoingSpriteSrc = useSpriteSrc(outgoingSprite?.url ?? null);
  const [openTip, setOpenTip] = useState<'ability' | 'item' | null>(null);
  const [openStatus, setOpenStatus] = useState<string | null>(null);
  const [openStats, setOpenStats] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const nameRef = useRef<HTMLHeadingElement>(null);
  const [nameTruncated, setNameTruncated] = useState(false);
  const nameText = pokemon ? pokemon.nickname?.trim() || pokemon.species : '';
  const statsTriggerRef = useRef<HTMLButtonElement>(null);
  const abilityTriggerRef = useRef<HTMLButtonElement>(null);
  const itemTriggerRef = useRef<HTMLButtonElement>(null);
  const detailTooltipRef = useRef<HTMLElement | null>(null);
  const abilityTipPosition = useFloatingTooltipPosition(
    openTip === 'ability',
    abilityTriggerRef,
    detailTooltipRef,
    { maxWidthRem: 17 },
  );
  const itemTipPosition = useFloatingTooltipPosition(
    openTip === 'item',
    itemTriggerRef,
    detailTooltipRef,
    { maxWidthRem: 17 },
  );

  useLayoutEffect(() => {
    const node = nameRef.current;
    if (!node) {
      setNameTruncated(false);
      return undefined;
    }
    const measure = () => {
      const truncated = node.scrollWidth > node.clientWidth + 0.5;
      setNameTruncated((current) => (current === truncated ? current : truncated));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [nameText, doublesLayout, side]);

  useEffect(() => {
    if (!openTip && !openStatus && !openStats) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpenTip(null);
        setOpenStatus(null);
        setOpenStats(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [openTip, openStatus, openStats]);
  useDismissStaleHover(Boolean(openTip || openStatus || openStats), panelRef, () => {
    setOpenTip(null);
    setOpenStatus(null);
    setOpenStats(false);
  });
  useEffect(() => {
    if (!fxClass) return;
    setOpenTip(null);
    setOpenStatus(null);
    setOpenStats(false);
  }, [fxClass]);

  if (!pokemon || !sprite || !icon) {
    return (
      <section class={`mon-panel mon-panel-${side} state-panel`} aria-label={heading}>
        <h4>{heading}</h4>
        <p>No active Pokémon.</p>
      </section>
    );
  }

  const displayName = nameText;
  const showSpeciesSub =
    displayName.toLowerCase().replace(/[^a-z0-9]/g, '') !==
    pokemon.species.toLowerCase().replace(/[^a-z0-9]/g, '');
  const statusEntries: StatusInfo[] = [];
  if (pokemon.status) statusEntries.push(getStatusInfo(pokemon.status));
  if (pokemon.confusion && !pokemon.fainted) statusEntries.push(getStatusInfo('confusion'));
  const boosts = (Object.keys(STAT_LABEL) as Stat[])
    .filter((stat) => stat !== 'hp')
    .map((stat) => ({ stat, value: pokemon.boosts[stat] ?? 0 }))
    .filter((entry) => entry.value !== 0);
  const tone = hpTone(pokemon.hpPercent);
  const teraType = pokemon.terastallized && pokemon.teraType ? pokemon.teraType : null;
  const teraActive = teraType !== null;
  const baseTypes = safeSpeciesTypes(pokemon.species);
  const types = teraActive ? [teraType] : baseTypes;
  const primaryType = types[0] ?? 'Normal';
  const revealedItemDescription = pokemon.item ? itemDescription(pokemon.item) : null;
  const revealedAbilityDescription = pokemon.ability ? abilityDescription(pokemon.ability) : null;
  const hpLabel = pokemon.hpMaxKnown
    ? `HP ${pokemon.hpPercent}% (${pokemon.hp}/${pokemon.hpMax})`
    : `HP ${pokemon.hpPercent}%`;
  const ownView =
    side === 'self'
      ? buildOwnPokemonView({
          species: pokemon.species,
          nickname: pokemon.nickname,
          details: battleDetails,
          set: pokemonSet,
          hpLabel,
          status: pokemon.status,
          active: true,
          fainted: pokemon.fainted,
        })
      : null;
  const ownStats = ownView && ownView.stats.length > 0 ? ownView.stats : null;
  const ownMoves = ownView?.moves ?? [];
  const opponentSpeedRange =
    side === 'opponent' ? speedRangeForPokemon(pokemon.species, pokemon.level) : null;
  const hasSpriteInfo = ownStats !== null || ownMoves.length > 0 || opponentSpeedRange !== null;
  const statsTipId = `battle-stats-tip-${side}`;
  const statsTooltipOpen = openStats && hasSpriteInfo && !openTip && !openStatus;
  const statsLabel = ownStats
    ? `${pokemon.species} stats: ${ownStats.map((row) => `${row.label} ${row.value}`).join(', ')}${ownMoves.length > 0 ? `. Moves: ${ownMoves.map((move) => move.name).join(', ')}` : ''}`
    : ownMoves.length > 0
      ? `${pokemon.species} moves: ${ownMoves.map((move) => move.name).join(', ')}`
      : opponentSpeedRange
        ? `${pokemon.species} speed range: ${opponentSpeedRange.min} to ${opponentSpeedRange.max}`
        : '';
  const statsHandlers = hasSpriteInfo
    ? {
        onMouseEnter: () => setOpenStats(true),
        onMouseOver: () => setOpenStats(true),
        onMouseLeave: () => setOpenStats(false),
        onMouseOut: (event: MouseEvent) => {
          const next = event.relatedTarget as Node | null;
          const current = event.currentTarget as HTMLElement | null;
          if (!next || !current || !current.contains(next)) {
            setOpenStats(false);
          }
        },
      }
    : {};
  const tipHandlers = (kind: 'ability' | 'item') => ({
    onMouseEnter: () => setOpenTip(kind),
    onMouseOver: () => setOpenTip(kind),
    onMouseLeave: () => setOpenTip((current) => (current === kind ? null : current)),
    onMouseOut: (event: MouseEvent) => {
      const next = event.relatedTarget as Node | null;
      const current = event.currentTarget as HTMLElement | null;
      if (!next || !current || !current.contains(next)) {
        setOpenTip((value) => (value === kind ? null : value));
      }
    },
    onFocus: () => setOpenTip(kind),
    onBlur: () => setOpenTip((current) => (current === kind ? null : current)),
  });

  const statusBesideHp = !doublesLayout || side !== 'self';

  const renderStatusList = () =>
    statusEntries.length > 0 ? (
      <span class="mon-status-list" aria-label="Status conditions">
        {statusEntries.map((entry) => {
          const isOpen = openStatus === entry.key;
          const tickText = statusNextTickText(entry.key, pokemon.hpMax, {
            ability: pokemon.ability,
            toxicStage,
          });
          return (
            <StatusConditionItem
              key={entry.key}
              entry={entry}
              side={side}
              isOpen={isOpen}
              tickText={tickText}
              onOpen={() => setOpenStatus(entry.key)}
              onClose={() => setOpenStatus((current) => (current === entry.key ? null : current))}
              onToggle={() =>
                setOpenStatus((current) => (current === entry.key ? null : entry.key))
              }
            />
          );
        })}
      </span>
    ) : null;

  return (
    <section
      ref={panelRef}
      class={`mon-panel mon-panel-${side} game-combatant state-panel${pokemon.fainted ? ' is-fainted' : ''}${teraActive ? ' is-terastallized' : ''}${showSubstitute ? ' has-substitute' : ''}${targetPreview ? ' is-target-preview' : ''}${targetable ? ' is-targetable' : ''}${actorSelected ? ' is-actor-selected' : ''}${fxClass ? ` ${fxClass}` : ''}`}
      aria-label={heading}
      data-side={side}
      data-species={pokemon.species}
      data-hp-tone={tone}
      data-type={primaryType}
      data-type2={types[1] ?? undefined}
      onContextMenu={
        onContextMenu
          ? (event) => {
              event.preventDefault();
              onContextMenu(event);
            }
          : undefined
      }
    >
      {targetable && onTargetSelect ? (
        <button
          type="button"
          class="mon-target-pick"
          aria-label={`Target ${displayName}`}
          onClick={(event) => {
            event.stopPropagation();
            onTargetSelect();
          }}
        />
      ) : actorSelectable && onActorSelect ? (
        <button
          type="button"
          class="mon-actor-pick"
          aria-label={actorActionLabel ?? `Choose moves for ${displayName}`}
          onClick={(event) => {
            event.stopPropagation();
            onActorSelect();
          }}
        />
      ) : null}
      <div class="mon-title">
        <h4 ref={nameRef} class="mon-name" title={nameTruncated ? displayName : undefined}>
          {displayName}
        </h4>
        {showSpeciesSub && <span class="mon-species-sub">{pokemon.species}</span>}
      </div>
      <div
        class={`mon-header-side ${
          side === 'self' ? 'mon-self-header-side' : 'mon-opponent-header-side'
        }`}
      >
        {pokemon.level !== null && (
          <span class="badge badge-level mon-level-badge">Level {pokemon.level}</span>
        )}
        {side === 'self' && !statusBesideHp && renderStatusList()}
        {pokemon.substitute && !pokemon.fainted && (
          <span class="mon-badges">
            <span class="badge badge-substitute" title="Substitute is in place">
              Substitute
            </span>
          </span>
        )}
      </div>

      <div class="mon-type-line">
        <span class="mon-type-main">
          {teraActive ? (
            <>
              <span
                class="mon-tera-active-type"
                data-field={teraAllowed ? 'tera' : undefined}
                data-type={teraType}
                data-terastallized="true"
              >
                <TypeMatchupBadges
                  types={[teraType]}
                  class="mon-type-row"
                  badgeClass="mon-type-chip is-tera-type"
                  id={`battle-type-tip-${side}`}
                  leading={
                    <span
                      class="mon-tera-crystal mon-tera-header-crystal"
                      aria-hidden="true"
                      title="Terastallized"
                    />
                  }
                />
              </span>
              {baseTypes.length > 0 && (
                <span
                  class="mon-tera-base-types"
                  title={`Base type: ${baseTypes.join(' / ')} (overridden by Terastallization)`}
                >
                  <TypeMatchupBadges
                    types={baseTypes}
                    class="mon-type-base-row"
                    badgeClass="mon-type-chip"
                    id={`battle-type-tip-base-${side}`}
                  />
                </span>
              )}
            </>
          ) : (
            <>
              {types.length > 0 && (
                <TypeMatchupBadges
                  types={types}
                  class={`mon-type-row${teraPlanned ? ' is-tera-overridden' : ''}`}
                  badgeClass="mon-type-chip"
                  id={`battle-type-tip-${side}`}
                />
              )}
              {teraAllowed && (
                <span
                  class={`mon-tera-inline${teraPlanned ? ' is-tera-planned is-lit' : ' is-unlit'}${teraActionable ? ' is-tera-actionable' : ''}`}
                  data-field="tera"
                  data-type={pokemon.teraType ?? undefined}
                  data-terastallized="false"
                  data-tera-planned={teraPlanned ? 'true' : undefined}
                >
                  {teraActionable && onToggleTera && (
                    <button
                      type="button"
                      class="mon-tera-toggle"
                      aria-pressed={teraPlanned}
                      aria-label={
                        teraPlanned
                          ? `Cancel Terastallize ${displayName}`
                          : `Terastallize ${displayName}${pokemon.teraType ? ` into ${pokemon.teraType}` : ''}`
                      }
                      title={
                        teraPlanned
                          ? 'Cancel Terastallize'
                          : `Terastallize ${displayName}${pokemon.teraType ? ` into ${pokemon.teraType}` : ''}`
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        onToggleTera();
                      }}
                    />
                  )}
                  <span class="mon-tera-crystal" aria-hidden="true" />
                  {pokemon.teraType && (
                    <TypeMatchupBadges
                      types={[pokemon.teraType]}
                      class="mon-tera-type-row"
                      badgeClass="mon-tera-type-chip"
                      id={`battle-tera-type-tip-${side}`}
                    />
                  )}
                </span>
              )}
            </>
          )}
        </span>
        {pokemon.fainted && <span class="badge status-fainted">✕ Fainted</span>}
      </div>
      <div class="mon-info">
        <div class="hp-block">
          <div class="hp-bar-row">
            <div
              class="hp-bar"
              role="progressbar"
              aria-label={`${pokemon.species} HP`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pokemon.hpPercent}
            >
              <div
                class="hp-bar-fill"
                data-tone={tone}
                style={{ width: `${pokemon.hpPercent}%` }}
              />
            </div>
            {statusBesideHp && renderStatusList()}{' '}
          </div>
          <p class="hp-text">
            {pokemon.hpMaxKnown
              ? `HP ${pokemon.hpPercent}% (${pokemon.hp}/${pokemon.hpMax})`
              : `HP ${pokemon.hpPercent}%`}
          </p>
        </div>
      </div>

      <div class="mon-sprite-column">
        <div class="mon-sprite-wrap" data-type={primaryType} data-type2={types[1] ?? undefined}>
          {(() => {
            const artwork = (
              <>
                {spriteSrc ? (
                  <img
                    class="mon-sprite"
                    src={spriteSrc}
                    width={sprite.w}
                    height={sprite.h}
                    alt={`${pokemon.species} sprite`}
                  />
                ) : (
                  <span
                    class="mon-sprite mon-sprite-placeholder"
                    style={{ width: `${sprite.w}px`, height: `${sprite.h}px` }}
                    aria-hidden="true"
                  />
                )}
                <span
                  class="mon-icon"
                  role="img"
                  aria-label={`${pokemon.species} icon`}
                  style={{
                    backgroundImage: iconSrc ? `url(${iconSrc})` : undefined,
                    backgroundPosition: `${icon.left}px ${icon.top}px`,
                    width: `${Math.max(0, icon.css.width ? parseInt(icon.css.width, 10) : 40)}px`,
                    height: `${Math.max(0, icon.css.height ? parseInt(icon.css.height, 10) : 30)}px`,
                  }}
                />
              </>
            );
            return hasSpriteInfo ? (
              <button
                ref={statsTriggerRef}
                type="button"
                class="mon-stats-trigger"
                aria-label={statsLabel}
                aria-describedby={statsTooltipOpen ? statsTipId : undefined}
                aria-expanded={statsTooltipOpen}
                {...statsHandlers}
                onFocus={() => setOpenStats(true)}
                onBlur={() => setOpenStats(false)}
                onClick={() => setOpenStats((current) => !current)}
              >
                {artwork}
              </button>
            ) : (
              artwork
            );
          })()}
          {megaEligible &&
            onToggleMega &&
            (() => {
              const megaStoneName = battleDetails?.item ?? ownView?.item ?? null;
              const megaLabel = megaPlanned
                ? `Cancel Mega Evolution for ${displayName}`
                : `Mega Evolve ${displayName}${megaStoneName ? ` with ${megaStoneName}` : ''}`;
              return (
                <button
                  type="button"
                  class={`mon-mega-toggle${megaPlanned ? ' is-planned is-lit' : ' is-unlit'}${megaActionable ? ' is-mega-actionable' : ''}`}
                  data-field="mega"
                  data-mega-planned={megaPlanned ? 'true' : undefined}
                  aria-pressed={megaPlanned}
                  aria-label={megaLabel}
                  title={megaPlanned ? 'Cancel Mega Evolution' : megaLabel}
                  disabled={!megaActionable}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (megaActionable) onToggleMega();
                  }}
                >
                  <Icon name="mega" class="mon-mega-icon" />
                </button>
              );
            })()}
          <FloatingTooltipCard
            open={statsTooltipOpen && Boolean(ownStats || ownMoves.length > 0)}
            triggerRef={statsTriggerRef}
            className="mon-stats-tooltip"
            id={statsTipId}
            maxWidthRem={15}
          >
            {ownStats?.map((row) => (
              <span class="mon-stats-tooltip-row" key={row.stat}>
                <span class="mon-stats-tooltip-label">{row.label}</span>
                <span class="mon-stats-tooltip-value">{row.value}</span>
              </span>
            ))}
            {ownMoves.length > 0 && (
              <span class="mon-stats-tooltip-moves">
                <span class="mon-stats-tooltip-moves-title">Moves</span>
                {ownMoves.map((move, index) => (
                  <span class="mon-stats-tooltip-move" key={`${move.id}-${index}`}>
                    <span class="mon-stats-tooltip-move-name">{move.name}</span>
                    <TypeBadge type={move.type} class="mon-type-chip mon-stats-tooltip-move-type" />
                  </span>
                ))}
              </span>
            )}
          </FloatingTooltipCard>
          <FloatingTooltipCard
            open={statsTooltipOpen && Boolean(opponentSpeedRange)}
            triggerRef={statsTriggerRef}
            className="mon-stats-tooltip"
            id={statsTipId}
            maxWidthRem={15}
          >
            {opponentSpeedRange && (
              <span class="mon-stats-tooltip-row">
                <span class="mon-stats-tooltip-label">Speed range</span>
                <span class="mon-stats-tooltip-value">
                  {opponentSpeedRange.min}-{opponentSpeedRange.max}
                </span>
              </span>
            )}
          </FloatingTooltipCard>
          {showSubstitute && substituteSrc && (
            <img
              class="mon-substitute-sprite"
              src={substituteSrc}
              width={96}
              height={96}
              alt="Substitute sprite"
            />
          )}
          {fxSwitchOut && outgoingSprite && outgoingSpriteSrc && (
            <span key={`fx-switch-out-${fxToken}`} class="battle-fx-switch-out" aria-hidden="true">
              <img
                class="mon-sprite"
                src={outgoingSpriteSrc}
                width={outgoingSprite.w}
                height={outgoingSprite.h}
                alt=""
              />
            </span>
          )}
        </div>
      </div>
      <dl class="mon-details mon-battle-details mon-details-stats">
        <div class="mon-detail-row mon-detail-row-stages">
          <dt>Stat stages</dt>
          <dd data-field="boosts">
            {boosts.length === 0 ? (
              <span class="mon-boost-empty">None</span>
            ) : (
              <span class="mon-boost-chips">
                {boosts.map(({ stat, value }) => (
                  <span
                    class="mon-boost-chip"
                    data-direction={value > 0 ? 'up' : 'down'}
                    data-stat={stat}
                    key={stat}
                    title={`${STAT_LABEL[stat]} ${value > 0 ? '+' : ''}${value}`}
                  >
                    <span class="mon-boost-chip-stat">{STAT_SHORT[stat]}</span>
                    <span class="mon-boost-chip-value">
                      {value > 0 ? '+' : ''}
                      {value}
                    </span>
                  </span>
                ))}
              </span>
            )}
          </dd>
        </div>
        <div class="mon-detail-row mon-detail-row-ability">
          <dt>Ability</dt>
          <dd data-field="ability" class="mon-hover-field">
            {pokemon.ability ? (
              <span class="mon-hover-anchor">
                <button
                  ref={abilityTriggerRef}
                  type="button"
                  class="mon-hover-trigger"
                  aria-describedby={
                    openTip === 'ability' && revealedAbilityDescription
                      ? `battle-ability-tip-${side}`
                      : undefined
                  }
                  {...tipHandlers('ability')}
                  onClick={() =>
                    setOpenTip((current) => (current === 'ability' ? null : 'ability'))
                  }
                >
                  {pokemon.ability}
                </button>
                {openTip === 'ability' && revealedAbilityDescription && abilityTipPosition && (
                  <TooltipPortal>
                    <span
                      ref={(node) => {
                        detailTooltipRef.current = node;
                      }}
                      class="battle-detail-tooltip"
                      role="tooltip"
                      id={`battle-ability-tip-${side}`}
                      style={abilityTipPosition}
                    >
                      <span class="battle-detail-tooltip-title">{pokemon.ability}</span>
                      <span class="battle-detail-tooltip-desc">{revealedAbilityDescription}</span>
                    </span>
                  </TooltipPortal>
                )}
              </span>
            ) : (
              'Not revealed'
            )}
          </dd>
        </div>
        <div class="mon-detail-row mon-detail-row-item">
          <dt>Item</dt>
          <dd
            data-field="item"
            data-item-removed={pokemon.itemRemoved ? 'true' : undefined}
            class={`mon-item-field mon-hover-field${pokemon.itemRemoved ? ' is-removed' : ''}`}
          >
            {pokemon.item ? (
              <span class="mon-hover-anchor">
                <button
                  ref={itemTriggerRef}
                  type="button"
                  class={`mon-hover-trigger mon-item-trigger${pokemon.itemRemoved ? ' is-removed' : ''}`}
                  aria-describedby={
                    openTip === 'item' && revealedItemDescription
                      ? `battle-item-tip-${side}`
                      : undefined
                  }
                  {...tipHandlers('item')}
                  onClick={() => setOpenTip((current) => (current === 'item' ? null : 'item'))}
                >
                  <ItemIcon item={pokemon.item} class="mon-item-icon" />
                  <span class="mon-item-value">{pokemon.item}</span>
                </button>
                {openTip === 'item' && revealedItemDescription && itemTipPosition && (
                  <TooltipPortal>
                    <span
                      ref={(node) => {
                        detailTooltipRef.current = node;
                      }}
                      class="battle-detail-tooltip"
                      role="tooltip"
                      id={`battle-item-tip-${side}`}
                      style={itemTipPosition}
                    >
                      <span class="battle-detail-tooltip-head">
                        <ItemIcon item={pokemon.item} class="battle-detail-tooltip-item-icon" />
                        <span class="battle-detail-tooltip-title">{pokemon.item}</span>
                      </span>
                      <span class="battle-detail-tooltip-desc">{revealedItemDescription}</span>
                    </span>
                  </TooltipPortal>
                )}
              </span>
            ) : (
              'Not revealed'
            )}
          </dd>
        </div>
      </dl>

      {fxSwitchLabel && (
        <span
          key={`fx-switch-${fxToken}`}
          class={`battle-fx-switch-overlay${fxSwitchOutLabel ? ' has-out' : ''}`}
          aria-hidden="true"
        >
          {fxSwitchOutLabel && <span class="battle-fx-switch-chip is-out">{fxSwitchOutLabel}</span>}
          <span class="battle-fx-switch-chip is-in">{fxSwitchLabel}</span>
        </span>
      )}
      {fxStatus && (
        <span
          key={`fx-status-${fxToken}`}
          class="battle-fx-status-overlay"
          data-status={fxStatus}
          aria-hidden="true"
        />
      )}
      {fxIncap && (
        <span
          key={`fx-incap-${fxToken}`}
          class="battle-fx-incap-overlay"
          data-kind={fxIncap.kind}
          aria-hidden="true"
        >
          <span class="battle-fx-incap-icon">
            {fxIncap.kind === 'slp' ? 'Zzz' : fxIncap.kind === 'par' ? 'PAR' : 'CNF'}
          </span>
          <span class="battle-fx-incap-text">
            <strong>{fxIncap.label}</strong>
            <span>{fxIncap.detail}</span>
          </span>
        </span>
      )}
      {fxBoost && (
        <span
          key={`fx-boost-${fxToken}`}
          class={`battle-fx-boost-overlay is-${fxBoost.direction}`}
          aria-hidden="true"
        >
          <span class="battle-fx-boost-label">{formatBoostLabel(fxBoost)}</span>
        </span>
      )}
      {fxProtect && (
        <span key={`fx-protect-${fxToken}`} class="battle-fx-protect-overlay" aria-hidden="true">
          <span class="battle-fx-protect-label">{fxProtect}</span>
        </span>
      )}
      {fxSubstituteNotice && (
        <span
          key={`fx-substitute-notice-${fxToken}`}
          class="battle-fx-substitute-overlay"
          aria-hidden="true"
        >
          <span class="battle-fx-substitute-label">{fxSubstituteNotice}</span>
        </span>
      )}
      {fxItem && (
        <span
          key={`fx-item-${fxToken}`}
          class={`battle-fx-item-overlay is-${fxItem.tone}`}
          aria-hidden="true"
        >
          <ItemIcon item={fxItem.name} class="battle-fx-item-icon" />
          <span class="battle-fx-item-label">{fxItem.name}</span>
        </span>
      )}
    </section>
  );
}
