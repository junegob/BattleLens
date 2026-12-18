import type { JSX } from 'preact';

import type { ReferenceEntry } from '../../../coach/src/cards/types';
import { getSpecies } from '../../../coach/src/dex';
import { SpeciesSprite } from './SpeciesSprite';

export interface ReferenceCardProps {
  entry: ReferenceEntry;
  id?: string;
  style?: JSX.CSSProperties;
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
  hp: 'HP',
  attack: 'Attack',
  defense: 'Defense',
  specialAttack: 'Sp. Atk',
  specialDefense: 'Sp. Def',
  speed: 'Speed',
  baseStatTotal: 'Base stat total',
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
    if (!properties.has('baseStatTotal')) {
      properties.set(
        'baseStatTotal',
        statValues.reduce((total, [, value]) => total + value, 0),
      );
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
    'baseStatTotal',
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

/** Encyclopedic reference card shown in hover/focus tooltips (FR-026). Text/symbol labels carry meaning. */
export function ReferenceCard({ entry, id, style }: ReferenceCardProps) {
  const properties = displayProperties(entry);
  return (
    <div class="reference-card" role="tooltip" id={id} data-reference-id={entry.id} style={style}>
      <div class="reference-card-header">
        <strong class="reference-card-name">
          {entry.kind === 'species' && (
            <SpeciesSprite species={entry.name} class="reference-card-sprite" />
          )}
          {entry.name}
        </strong>
        <span class="badge badge-reference-kind">{KIND_LABELS[entry.kind] ?? entry.kind}</span>
      </div>
      <p class="reference-card-description">{entry.description}</p>
      {properties.length > 0 && (
        <dl class="reference-card-properties">
          {properties.map(([key, value]) => (
            <div class="reference-card-property" key={key}>
              <dt>{propertyLabel(key)}</dt>
              <dd>{String(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
