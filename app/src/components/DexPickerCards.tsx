import { getItem, getMove, getSpecies } from '../../../coach/src/dex';
import { ItemIcon } from './ItemIcon';
import { MoveCategoryIcon } from './MoveCategoryIcon';
import { SpeciesSprite } from './SpeciesSprite';
import { TypeBadge } from './TypeIcon';
import { TypeMatchupBadges } from './TypeMatchupBadges';

const STAT_ROWS = [
  ['hp', 'HP'],
  ['atk', 'Atk'],
  ['def', 'Def'],
  ['spa', 'SpA'],
  ['spd', 'SpD'],
  ['spe', 'Spe'],
] as const;

function safeSpecies(name: string) {
  try {
    const species = getSpecies(name);
    return species.exists ? species : null;
  } catch {
    return null;
  }
}

function safeMove(name: string) {
  try {
    const move = getMove(name);
    return move.exists ? move : null;
  } catch {
    return null;
  }
}

function safeItem(name: string) {
  try {
    const item = getItem(name);
    return item.exists ? item : null;
  } catch {
    return null;
  }
}

export interface PickerCardProps {
  name: string;
  disabled?: boolean;
  onSelect: (name: string) => void;
}

/**
 * Species search result card: select button, sprite, type chips, base stats, base stat total and abilities are
 * always rendered inline (never hidden behind hover-only tooltips).
 */
export function SpeciesPickerCard({ name, disabled = false, onSelect }: PickerCardProps) {
  const species = safeSpecies(name);
  const types = species ? [...species.types] : [];
  const primaryType = types[0] ?? 'Normal';
  const abilities = species
    ? [
        ...new Set(
          Object.values(species.abilities ?? {}).filter(
            (ability): ability is string => typeof ability === 'string' && ability.length > 0,
          ),
        ),
      ]
    : [];
  const bst = species
    ? STAT_ROWS.reduce((total, [key]) => total + (species.baseStats[key] ?? 0), 0)
    : 0;

  return (
    <button
      type="button"
      class="picker-card species-card"
      data-type={primaryType}
      data-type2={types[1] ?? undefined}
      disabled={disabled}
      onClick={() => onSelect(name)}
    >
      <span class="picker-card-head">
        <span class="picker-card-sprite" aria-hidden="true">
          <SpeciesSprite species={name} class="picker-sprite" />
        </span>
        <span class="picker-option species-option">
          <span class="picker-option-label">{name}</span>
        </span>
        {types.length > 0 && (
          <TypeMatchupBadges
            types={types}
            class="picker-card-types"
            badgeClass="mon-type-chip"
            id={`species-picker-type-tip-${name.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`}
            interactive={false}
          />
        )}
      </span>
      {species && (
        <>
          <span class="picker-stat-row" aria-label={`${name} base stats and base stat total`}>
            {STAT_ROWS.map(([key, label]) => (
              <span class="picker-stat" key={key}>
                <span class="picker-stat-label">{label}</span>
                <span class="picker-stat-value">{species.baseStats[key]}</span>
              </span>
            ))}
            <span class="picker-stat picker-stat-bst" title="Sum of all six base stats">
              <span class="picker-stat-label">Base stat total</span>
              <span class="picker-stat-value">{bst}</span>
            </span>
          </span>
          {abilities.length > 0 && (
            <span class="picker-card-desc">
              <span class="picker-card-key">Abilities:</span> {abilities.join(', ')}
            </span>
          )}
        </>
      )}
    </button>
  );
}

/**
 * Move search result card: select button, type/category badges, power, accuracy, PP, priority and
 * the dex description are always rendered inline.
 */
export function MovePickerCard({ name, disabled = false, onSelect }: PickerCardProps) {
  const move = safeMove(name);
  const moveType = move?.type ?? 'Normal';
  const category = move?.category ?? '';
  const power = move && move.basePower > 0 ? String(move.basePower) : '—';
  const accuracy = move
    ? typeof move.accuracy === 'number'
      ? String(move.accuracy)
      : 'Always'
    : '—';
  const pp = move ? String(move.pp) : '—';
  const priority = move ? (move.priority > 0 ? `+${move.priority}` : String(move.priority)) : '—';
  const description = move?.shortDesc || move?.desc || 'No description available.';

  return (
    <button
      type="button"
      class="picker-card move-card-option"
      data-type={moveType}
      disabled={disabled}
      onClick={() => onSelect(name)}
    >
      <span class="picker-card-head">
        <span class="picker-option move-option">
          <span class="picker-option-label">{name}</span>
        </span>
        <TypeBadge type={moveType} class="mon-type-chip" />
        {category && <MoveCategoryIcon category={category} />}
      </span>
      <span class="picker-stat-row" aria-label={`${name} move stats`}>
        <span class="picker-stat">
          <span class="picker-stat-label">Power</span>
          <span class="picker-stat-value">{power}</span>
        </span>
        <span class="picker-stat">
          <span class="picker-stat-label">Accuracy</span>
          <span class="picker-stat-value">{accuracy}</span>
        </span>
        <span class="picker-stat">
          <span class="picker-stat-label">PP</span>
          <span class="picker-stat-value">{pp}</span>
        </span>
        <span class="picker-stat">
          <span class="picker-stat-label">Priority</span>
          <span class="picker-stat-value">{priority}</span>
        </span>
      </span>
      <span class="picker-card-desc">{description}</span>
    </button>
  );
}

/**
 * Item search result card: select button, optional fling power and the dex effect description are
 * always rendered inline.
 */
export function ItemPickerCard({ name, disabled = false, onSelect }: PickerCardProps) {
  const item = safeItem(name);
  const description = item?.shortDesc || item?.desc || 'No description available.';
  const flingPower = item && typeof item.fling === 'number' && item.fling > 0 ? item.fling : null;

  return (
    <button
      type="button"
      class="picker-card item-card"
      disabled={disabled}
      onClick={() => onSelect(name)}
    >
      <span class="picker-card-head">
        <span class="picker-card-item-icon" aria-hidden="true">
          <ItemIcon item={name} class="picker-item-icon" />
        </span>
        <span class="picker-option item-option">
          <span class="picker-option-label">{name}</span>
        </span>
        {flingPower !== null && (
          <span class="picker-stat picker-stat-inline">
            <span class="picker-stat-label">Fling power</span>
            <span class="picker-stat-value">{flingPower}</span>
          </span>
        )}
      </span>
      <span class="picker-card-desc">{description}</span>
    </button>
  );
}
