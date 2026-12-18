import type { BattleFxState } from '../state/battle-animations';

export interface BattleFxLayersProps {
  fx: BattleFxState | null;
  onLifecycleEnd?: () => void;
  /** True when the arena renders left/right active slots per side (doubles/multi battles). */
  doubles?: boolean;
}

/** Shared CSS-only battle animation layers for live and saved battles. */
export function BattleFxLayers({ fx, onLifecycleEnd, doubles = false }: BattleFxLayersProps) {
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
  const slotClass = (slot: number | null): string =>
    slot === 0 || slot === 1 ? ` is-target-slot-${slot}` : '';
  const projectile = fx.projectile;
  const impactTargets =
    projectile && fx.projectileTargets.length > 0
      ? projectile.cleave
        ? fx.projectileTargets
        : [fx.projectileTargets[0]!]
      : projectile
        ? [{ side: projectile.targetSide, slot: null as number | null }]
        : [];
  const actorSlot = projectile ? (projectile.actorSlot === 1 ? 1 : 0) : 0;
  const targetSlotClass = projectile ? slotClass(projectile.targetSlot) : '';
  return (
    <>
      <span
        key={`fx-lifecycle-${fx.token}`}
        class="battle-fx-lifecycle"
        aria-hidden="true"
        onAnimationEnd={onLifecycleEnd}
      />
      {projectile && (
        <div class={`battle-fx-layer${doubles ? ' is-doubles' : ''}`} aria-hidden="true">
          <span
            key={`fx-projectile-${fx.token}`}
            class={`battle-fx-projectile ${
              projectile.sameSide
                ? `is-same-side is-target-${projectile.targetSide}`
                : projectile.actorSide === 'self'
                  ? 'is-self-to-opponent'
                  : 'is-opponent-to-self'
            } is-actor-slot-${actorSlot}${targetSlotClass}${projectile.cleave ? ' is-cleave' : ''}${
              projectile.missed ? ' is-missed' : ''
            }`}
            data-type={projectile.moveType}
            data-category={projectile.category}
          />
          {!projectile.missed &&
            impactTargets.map((target) => (
              <span
                key={`fx-impact-${fx.token}-${target.side}-${target.slot ?? 'center'}`}
                class={`battle-fx-impact is-target-${target.side}${slotClass(target.slot)}`}
                data-type={projectile.moveType}
                data-category={projectile.category}
              />
            ))}
          {showMoveName && (
            <span
              key={`fx-move-${fx.token}`}
              class={`battle-fx-move-label is-target-${projectile.targetSide}${targetSlotClass}${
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
