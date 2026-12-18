import type { BattleFxState } from '../state/battle-animations';

export interface BattleFxLayersProps {
  fx: BattleFxState | null;
  onLifecycleEnd?: () => void;
}

/** Shared CSS-only battle animation layers for live and saved battles. */
export function BattleFxLayers({ fx, onLifecycleEnd }: BattleFxLayersProps) {
  if (!fx) return null;
  const actorMove = fx.projectile ? fx[fx.projectile.actorSide] : null;
  const actorProtect = actorMove?.protect ?? null;
  const moveName = actorMove?.moveName ?? null;
  const moveType = actorMove?.moveType ?? null;
  const outcome = fx.projectile?.outcome ?? null;
  const outcomeLabel =
    outcome === 'miss'
      ? 'Miss'
      : outcome === 'no-effect'
        ? 'No effect'
        : outcome === 'critical'
          ? 'Critical Hit'
          : null;
  const moveLabelText = moveName
    ? outcomeLabel
      ? `${moveName}: ${outcomeLabel}`
      : moveName
    : outcomeLabel;
  const showMoveName = Boolean(moveLabelText && !(actorProtect && actorProtect === moveName));
  return (
    <>
      <span
        key={`fx-lifecycle-${fx.token}`}
        class="battle-fx-lifecycle"
        aria-hidden="true"
        onAnimationEnd={onLifecycleEnd}
      />
      {fx.projectile && (
        <div class="battle-fx-layer" aria-hidden="true">
          <span
            key={`fx-projectile-${fx.token}`}
            class={`battle-fx-projectile ${
              fx.projectile.sameSide
                ? `is-same-side is-target-${fx.projectile.targetSide}`
                : fx.projectile.actorSide === 'self'
                  ? 'is-self-to-opponent'
                  : 'is-opponent-to-self'
            }${fx.projectile.missed ? ' is-missed' : ''}`}
            data-type={fx.projectile.moveType}
            data-category={fx.projectile.category}
          />
          {!fx.projectile.missed && (
            <span
              key={`fx-impact-${fx.token}`}
              class={`battle-fx-impact is-target-${fx.projectile.targetSide}`}
              data-type={fx.projectile.moveType}
              data-category={fx.projectile.category}
            />
          )}
          {showMoveName && (
            <span
              key={`fx-move-${fx.token}`}
              class={`battle-fx-move-label is-target-${fx.projectile.targetSide}${
                outcome ? ` is-outcome-${outcome}` : ''
              }`}
              data-type={moveType ?? undefined}
            >
              {moveLabelText}
            </span>
          )}
        </div>
      )}
      {fx.weather && (
        <span
          key={`fx-weather-${fx.token}`}
          class="battle-fx-weather"
          data-weather={fx.weather.name}
          data-state={fx.weather.state}
          aria-hidden="true"
        />
      )}
      {fx.field && (
        <span
          key={`fx-field-${fx.token}`}
          class={`battle-fx-field is-${fx.field.kind}${fx.field.side ? ` is-${fx.field.side}` : ''}`}
          data-kind={fx.field.kind}
          data-side={fx.field.side ?? undefined}
          data-state={fx.field.state}
          aria-hidden="true"
        >
          <span class="battle-fx-field-label">{fx.field.name}</span>
        </span>
      )}
    </>
  );
}
