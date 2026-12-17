import type { BattleProjection } from '../../../coach/src/protocol/types';

export interface FieldBarProps {
  field: BattleProjection['field'];
  turn: number;
}

function listOrNone(items: readonly string[]): string {
  return items.length > 0 ? items.join(', ') : 'None';
}

/** Field overview: turn plus side-grouped field effects (everyone / just you / just opponent). */
export function FieldBar({ field, turn }: FieldBarProps) {
  return (
    <section class="field-bar state-panel" aria-label="Battle field">
      <header class="field-bar-header">
        <div>
          <h4>Field - Turn {turn}</h4>
        </div>
      </header>
      <div class="field-groups">
        <section
          class="field-group field-group-everyone"
          aria-labelledby="field-group-everyone-title"
        >
          <h5 class="field-group-title" id="field-group-everyone-title">
            Everyone
          </h5>
          <dl class="field-details field-details-everyone">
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
              <div class="field-row field-tile field-tile-wide" data-active="true">
                <dt>Field effects</dt>
                <dd>{listOrNone(field.pseudoWeather)}</dd>
              </div>
            )}
          </dl>
        </section>

        <section class="field-group field-group-self" aria-labelledby="field-group-self-title">
          <h5 class="field-group-title" id="field-group-self-title">
            Just you
          </h5>
          <dl class="field-details field-details-self">
            <div
              class="field-row field-tile"
              data-active={field.hazards.self.length > 0 ? 'true' : 'false'}
            >
              <dt>Hazards</dt>
              <dd>{listOrNone(field.hazards.self)}</dd>
            </div>
            <div
              class="field-row field-tile"
              data-active={field.screens.self.length > 0 ? 'true' : 'false'}
            >
              <dt>Screens</dt>
              <dd>{listOrNone(field.screens.self)}</dd>
            </div>
            <div
              class="field-row field-tile field-tile-tailwind"
              data-active={field.tailwind.self ? 'true' : 'false'}
            >
              <dt>Tailwind</dt>
              <dd>{field.tailwind.self ? 'Active' : 'None'}</dd>
            </div>
          </dl>
        </section>

        <section
          class="field-group field-group-opponent"
          aria-labelledby="field-group-opponent-title"
        >
          <h5 class="field-group-title" id="field-group-opponent-title">
            Just opponent
          </h5>
          <dl class="field-details field-details-opponent">
            <div
              class="field-row field-tile"
              data-active={field.hazards.opponent.length > 0 ? 'true' : 'false'}
            >
              <dt>Hazards</dt>
              <dd>{listOrNone(field.hazards.opponent)}</dd>
            </div>
            <div
              class="field-row field-tile"
              data-active={field.screens.opponent.length > 0 ? 'true' : 'false'}
            >
              <dt>Screens</dt>
              <dd>{listOrNone(field.screens.opponent)}</dd>
            </div>
            <div
              class="field-row field-tile field-tile-tailwind"
              data-active={field.tailwind.opponent ? 'true' : 'false'}
            >
              <dt>Tailwind</dt>
              <dd>{field.tailwind.opponent ? 'Active' : 'None'}</dd>
            </div>
          </dl>
        </section>
      </div>
    </section>
  );
}
