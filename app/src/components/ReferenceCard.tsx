import type { JSX } from 'preact';
import { useMemo } from 'preact/hooks';

import type { ReferenceEntry } from '../../../coach/src/cards/types';
import { getAbility, getSpecies, getSpeciesFlavorGenerations } from '../../../coach/src/dex';
import { ItemIcon } from './ItemIcon';
import { MoveCategoryIcon } from './MoveCategoryIcon';
import { SpeciesSprite } from './SpeciesSprite';
import { TypeBadge, TypeIcon } from './TypeIcon';

export interface ReferenceCardProps {
  entry: ReferenceEntry;
  id?: string;
  style?: JSX.CSSProperties;
  elementRef?: (node: HTMLDivElement | null) => void;
}

const KIND_LABELS: Record<ReferenceEntry['kind'], string> = {
  species: 'Species',
  move: 'Move',
  ability: 'Ability',
  item: 'Item',
  type: 'Type',
  status: 'Status',
  weather: 'Weather',
  terrain: 'Terrain',
  screen: 'Screen',
  hazard: 'Hazard',
  boost: 'Stat stage',
  term: 'Term',
};

const PROPERTY_LABELS: Record<string, string> = {
  types: 'Types',
  pp: 'PP',
  hp: 'HP',
  attack: 'Attack',
  defense: 'Defense',
  specialAttack: 'Sp. Atk',
  specialDefense: 'Sp. Def',
  speed: 'Speed',
  abilities: 'Possible abilities',
};

function propertyLabel(key: string): string {
  if (PROPERTY_LABELS[key]) return PROPERTY_LABELS[key]!;
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function speciesAbilityText(species: {
  abilities?: Record<string, string | undefined>;
}): string | null {
  const entries = Object.entries(species.abilities ?? {})
    .filter(([, name]) => typeof name === 'string' && name.trim().length > 0)
    .sort(([left], [right]) => {
      const rank = (slot: string) => (slot === '0' ? 0 : slot === '1' ? 1 : slot === 'H' ? 2 : 3);
      return rank(left) - rank(right);
    });
  const seen = new Set<string>();
  const abilities: string[] = [];
  for (const [slot, rawName] of entries) {
    const name = rawName!.trim();
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    abilities.push(slot === 'H' ? `${name} (Hidden)` : name);
  }
  return abilities.length > 0 ? abilities.join(', ') : null;
}

function displayProperties(entry: ReferenceEntry): Array<[string, string | number]> {
  if (entry.kind !== 'species') return Object.entries(entry.properties);
  let species: ReturnType<typeof getSpecies> | null = null;
  try {
    const found = getSpecies(entry.name);
    if (found.exists) species = found;
  } catch {
    species = null;
  }
  const properties = new Map<string, string | number>(Object.entries(entry.properties));
  properties.delete('baseStatTotal');
  if (species) {
    const stats = species.baseStats as Record<string, number>;
    if (!properties.has('types')) properties.set('types', species.types.join(', '));
    const statValues: Array<[string, number]> = [
      ['hp', stats.hp ?? 0],
      ['attack', stats.atk ?? 0],
      ['defense', stats.def ?? 0],
      ['specialAttack', stats.spa ?? 0],
      ['specialDefense', stats.spd ?? 0],
      ['speed', stats.spe ?? 0],
    ];
    for (const [key, value] of statValues) {
      if (!properties.has(key)) properties.set(key, value);
    }
    const abilities = speciesAbilityText(
      species as unknown as { abilities?: Record<string, string | undefined> },
    );
    if (abilities) properties.set('abilities', abilities);
  }
  const order = [
    'types',
    'hp',
    'attack',
    'defense',
    'specialAttack',
    'specialDefense',
    'speed',
    'abilities',
  ];
  const ordered: Array<[string, string | number]> = [];
  for (const key of order) {
    if (properties.has(key)) ordered.push([key, properties.get(key)!]);
  }
  for (const [key, value] of properties) {
    if (!order.includes(key)) ordered.push([key, value]);
  }
  return ordered;
}

interface SpeciesAbilityInfo {
  name: string;
  hidden: boolean;
  description: string | null;
}

function speciesAbilitiesForEntry(entry: ReferenceEntry): SpeciesAbilityInfo[] {
  if (entry.kind !== 'species') return [];
  try {
    const species = getSpecies(entry.name);
    if (!species.exists) return [];
    const entries = Object.entries(species.abilities ?? {})
      .filter(([, name]) => typeof name === 'string' && name.trim().length > 0)
      .sort(([left], [right]) => {
        const rank = (slot: string) => (slot === '0' ? 0 : slot === '1' ? 1 : slot === 'H' ? 2 : 3);
        return rank(left) - rank(right);
      });
    const seen = new Set<string>();
    const abilities: SpeciesAbilityInfo[] = [];
    for (const [slot, rawName] of entries) {
      const name = rawName!.trim();
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      let description: string | null = null;
      try {
        const ability = getAbility(name);
        if (ability?.exists) description = ability.shortDesc || ability.desc || null;
      } catch {
        description = null;
      }
      abilities.push({ name, hidden: slot === 'H', description });
    }
    return abilities;
  } catch {
    return [];
  }
}

const STAT_DISPLAY: Record<string, { short: string; full: string }> = {
  hp: { short: 'HP', full: 'HP' },
  attack: { short: 'Atk', full: 'Attack' },
  defense: { short: 'Def', full: 'Defense' },
  specialAttack: { short: 'SpA', full: 'Sp. Atk' },
  specialDefense: { short: 'SpD', full: 'Sp. Def' },
  speed: { short: 'Spe', full: 'Speed' },
};
const MAX_BASE_STAT = 255;

function referenceValue(entry: ReferenceEntry, key: string, value: string | number) {
  if (key === 'types' && entry.kind === 'species') {
    const types = String(value)
      .split(',')
      .map((type) => type.trim())
      .filter(Boolean);
    return (
      <span class="reference-type-list">
        {types.map((type) => (
          <TypeBadge type={type} class="reference-type-badge" key={type} />
        ))}
      </span>
    );
  }
  if (key === 'type' && entry.kind === 'move') {
    return <TypeBadge type={String(value)} class="reference-type-badge" />;
  }
  if (key === 'category' && entry.kind === 'move') {
    return (
      <span class="reference-category">
        <MoveCategoryIcon category={String(value)} class="reference-card-category-icon" />
        <span>{String(value)}</span>
      </span>
    );
  }
  return String(value);
}

function referenceDescription(entry: ReferenceEntry): string {
  if (entry.kind !== 'species') return entry.description;
  try {
    const generations = getSpeciesFlavorGenerations(entry.name);
    if (generations.length === 0) return entry.description;
    const generationIndex = Math.min(
      generations.length - 1,
      Math.floor(Math.random() * generations.length),
    );
    const entries = generations[generationIndex]!.entries;
    const entryIndex = Math.min(entries.length - 1, Math.floor(Math.random() * entries.length));
    return entries[entryIndex] ?? entry.description;
  } catch {
    return entry.description;
  }
}

/** Encyclopedic reference card shown in hover/focus tooltips (FR-026). Text/symbol labels carry meaning. */
export function ReferenceCard({ entry, id, style, elementRef }: ReferenceCardProps) {
  const properties = displayProperties(entry);
  const description = useMemo(
    () => referenceDescription(entry),
    [entry.kind, entry.id, entry.name, entry.description],
  );
  return (
    <div
      class="reference-card"
      role="tooltip"
      id={id}
      data-reference-id={entry.id}
      style={style}
      ref={elementRef}
    >
      <div class="reference-card-header">
        <strong class="reference-card-name">
          {entry.kind === 'species' && (
            <SpeciesSprite species={entry.name} class="reference-card-sprite" />
          )}
          {entry.kind === 'item' && <ItemIcon item={entry.name} class="reference-card-item-icon" />}
          {entry.kind === 'type' && <TypeIcon type={entry.name} class="reference-card-type-icon" />}
          {entry.name}
        </strong>
        <span class="badge badge-reference-kind">{KIND_LABELS[entry.kind] ?? entry.kind}</span>
      </div>
      <p class="reference-card-description">{description}</p>
      {properties.length > 0 && (
        <dl class="reference-card-properties">
          {properties.map(([key, value]) => {
            const stat = entry.kind === 'species' ? STAT_DISPLAY[key] : null;
            if (stat) {
              const numeric = typeof value === 'number' ? value : Number(value);
              const percent = Number.isFinite(numeric)
                ? Math.max(2, Math.min(100, (numeric / MAX_BASE_STAT) * 100))
                : 0;
              return (
                <div
                  class="reference-card-property reference-card-stat"
                  data-stat={key}
                  key={key}
                  title={`${stat.full}: ${numeric}`}
                >
                  <dt>{stat.short}</dt>
                  <dd class="reference-stat-bar" aria-hidden="true">
                    <span class="reference-stat-fill" style={{ width: `${percent}%` }} />
                  </dd>
                  <dd class="reference-stat-value">{numeric}</dd>
                </div>
              );
            }
            if (entry.kind === 'species' && key === 'abilities') {
              const abilities = speciesAbilitiesForEntry(entry);
              if (abilities.length > 0) {
                return (
                  <div class="reference-card-property reference-card-abilities-row" key={key}>
                    <dt>{propertyLabel(key)}</dt>
                    <dd>
                      <ul class="reference-ability-list">
                        {abilities.map((ability) => (
                          <li class="reference-ability-item" key={ability.name}>
                            <strong class="reference-ability-name">
                              {ability.hidden ? `${ability.name} (Hidden)` : ability.name}
                            </strong>
                            {ability.description && (
                              <span class="reference-ability-desc">{ability.description}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                );
              }
            }
            return (
              <div
                class={`reference-card-property${
                  entry.kind === 'species' && key === 'types' ? ' reference-card-types-row' : ''
                }`}
                key={key}
              >
                <dt>{propertyLabel(key)}</dt>
                <dd>{referenceValue(entry, key, value)}</dd>
              </div>
            );
          })}
        </dl>
      )}
    </div>
  );
}
