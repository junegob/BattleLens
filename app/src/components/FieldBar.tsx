import type { BattleProjection } from '../../../coach/src/protocol/types';
import { SpeciesSprite } from './SpeciesSprite';

export interface FieldBarProps {
  field: BattleProjection['field'];
  turn: number;
  remaining: BattleProjection['remaining'];
  remainingShiny?: BattleProjection['remainingShiny'];
}

function listOrNone(items: readonly string[]): string {
  return items.length > 0 ? items.join(', ') : 'None';
}

function SpeciesList({
  species,
  shiny,
}: {
  species: readonly string[];
  shiny?: readonly boolean[];
}) {
  if (species.length === 0) return <>None</>;
  return (
    <span class="species-list">
      {species.map((name, index) => (
        <span class="species-list-item" key={`${name}-${index}`}>
          <SpeciesSprite
            species={name}
            shiny={shiny?.[index] === true}
            class="species-list-sprite"
          />
          <span>
            {index > 0 ? ', ' : ''}
            {name}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Field overview: turn, weather, terrain, hazards, screens, Tailwind, remaining members. */
export function FieldBar({ field, turn, remaining, remainingShiny }: FieldBarProps) {
  return (
    <section class="field-bar state-panel" aria-label="Battle field">
      <header class="field-bar-header">
        <div>
          <h4>Field — Turn {turn}</h4>
        </div>
      </header>
      <dl class="field-details">
        <div
          class="field-row field-tile field-weather"
          data-active={field.weather ? 'true' : 'false'}
          data-value={field.weather ?? 'None'}
        >
          <dt>Weather</dt>
          <dd>{field.weather ?? 'None'}</dd>
        </div>
        <div
          class="field-row field-tile field-terrain"
          data-active={field.terrain ? 'true' : 'false'}
          data-value={field.terrain ?? 'None'}
        >
          <dt>Terrain</dt>
          <dd>{field.terrain ? `${field.terrain} Terrain` : 'None'}</dd>
        </div>
        {field.pseudoWeather.length > 0 && (
          <div class="field-row field-tile" data-active="true">
            <dt>Field effects</dt>
            <dd>{listOrNone(field.pseudoWeather)}</dd>
          </div>
        )}
        <div
          class="field-row field-tile"
          data-active={field.hazards.self.length > 0 ? 'true' : 'false'}
        >
          <dt>Your hazards</dt>
          <dd>{listOrNone(field.hazards.self)}</dd>
        </div>
        <div
          class="field-row field-tile"
          data-active={field.hazards.opponent.length > 0 ? 'true' : 'false'}
        >
          <dt>Opponent hazards</dt>
          <dd>{listOrNone(field.hazards.opponent)}</dd>
        </div>
        <div
          class="field-row field-tile"
          data-active={field.screens.self.length > 0 ? 'true' : 'false'}
        >
          <dt>Your screens</dt>
          <dd>{listOrNone(field.screens.self)}</dd>
        </div>
        <div
          class="field-row field-tile"
          data-active={field.screens.opponent.length > 0 ? 'true' : 'false'}
        >
          <dt>Opponent screens</dt>
          <dd>{listOrNone(field.screens.opponent)}</dd>
        </div>
        <div
          class="field-row field-tile"
          data-active={field.tailwind.self || field.tailwind.opponent ? 'true' : 'false'}
        >
          <dt>Tailwind</dt>
          <dd>
            You: {field.tailwind.self ? 'Yes' : 'No'}; Opponent:{' '}
            {field.tailwind.opponent ? 'Yes' : 'No'}
          </dd>
        </div>
        <div class="field-row field-tile field-tile-wide">
          <dt>Your remaining</dt>
          <dd>
            <SpeciesList species={remaining.self} shiny={remainingShiny?.self} />
          </dd>
        </div>
        <div class="field-row field-tile field-tile-wide">
          <dt>Opponent remaining (revealed)</dt>
          <dd>
            <SpeciesList species={remaining.opponent} shiny={remainingShiny?.opponent} />
          </dd>
        </div>
      </dl>
    </section>
  );
}
