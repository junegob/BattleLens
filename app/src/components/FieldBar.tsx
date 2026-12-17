import type { BattleProjection } from '../../../coach/src/protocol/types';

export interface FieldBarProps {
  field: BattleProjection['field'];
  turn: number;
  remaining: BattleProjection['remaining'];
}

function listOrNone(items: readonly string[]): string {
  return items.length > 0 ? items.join(', ') : 'None';
}

/** Field overview: turn, weather, terrain, hazards, screens, Tailwind, remaining members. */
export function FieldBar({ field, turn, remaining }: FieldBarProps) {
  return (
    <section class="field-bar state-panel" aria-label="Battle field">
      <h4>Field — Turn {turn}</h4>
      <dl class="field-details">
        <div class="field-row">
          <dt>Weather</dt>
          <dd>{field.weather ?? 'None'}</dd>
        </div>
        <div class="field-row">
          <dt>Terrain</dt>
          <dd>{field.terrain ? `${field.terrain} Terrain` : 'None'}</dd>
        </div>
        {field.pseudoWeather.length > 0 && (
          <div class="field-row">
            <dt>Field effects</dt>
            <dd>{listOrNone(field.pseudoWeather)}</dd>
          </div>
        )}
        <div class="field-row">
          <dt>Your hazards</dt>
          <dd>{listOrNone(field.hazards.self)}</dd>
        </div>
        <div class="field-row">
          <dt>Opponent hazards</dt>
          <dd>{listOrNone(field.hazards.opponent)}</dd>
        </div>
        <div class="field-row">
          <dt>Your screens</dt>
          <dd>{listOrNone(field.screens.self)}</dd>
        </div>
        <div class="field-row">
          <dt>Opponent screens</dt>
          <dd>{listOrNone(field.screens.opponent)}</dd>
        </div>
        <div class="field-row">
          <dt>Tailwind</dt>
          <dd>
            You: {field.tailwind.self ? 'Yes' : 'No'}; Opponent:{' '}
            {field.tailwind.opponent ? 'Yes' : 'No'}
          </dd>
        </div>
        <div class="field-row">
          <dt>Your remaining</dt>
          <dd>{listOrNone(remaining.self)}</dd>
        </div>
        <div class="field-row">
          <dt>Opponent remaining (revealed)</dt>
          <dd>{listOrNone(remaining.opponent)}</dd>
        </div>
      </dl>
    </section>
  );
}
