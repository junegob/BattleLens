import type { ReferenceEntry } from '../../../coach/src/cards/types';
import { SpeciesSprite } from './SpeciesSprite';

export interface ReferenceCardProps {
  entry: ReferenceEntry;
  id?: string;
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

function propertyLabel(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Encyclopedic reference card shown in hover/focus tooltips (FR-026). Text/symbol labels carry meaning. */
export function ReferenceCard({ entry, id }: ReferenceCardProps) {
  const properties = Object.entries(entry.properties);
  return (
    <div class="reference-card" role="tooltip" id={id} data-reference-id={entry.id}>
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
      <p class="reference-card-version">
        Data version: dex {entry.dataVersion.pkmnDex}, sim {entry.dataVersion.pkmnSim}, client{' '}
        {entry.dataVersion.clientPin.slice(0, 7)}
      </p>
    </div>
  );
}
