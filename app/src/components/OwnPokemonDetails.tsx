import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import type { OwnPokemonView } from '../state/own-pokemon';
import { getStatusInfo } from '../state/status-info';
import { Icon } from './Icon';
import { ItemIcon } from './ItemIcon';
import { MoveCategoryIcon } from './MoveCategoryIcon';
import { SpeciesSprite } from './SpeciesSprite';
import { TypeBadge } from './TypeIcon';

export interface OwnPokemonContextMenuProps {
  x: number;
  y: number;
  label: string;
  onDetails: () => void;
  onClose: () => void;
}

/** Right-click context menu for the player's own Pokemon with a single Details action. */
export function OwnPokemonContextMenu({
  x,
  y,
  label,
  onDetails,
  onClose,
}: OwnPokemonContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const viewportWidth = window.innerWidth || 1024;
    const viewportHeight = window.innerHeight || 768;
    const width = menu?.offsetWidth || 150;
    const height = menu?.offsetHeight || 64;
    setPosition({
      left: Math.max(8, Math.min(x, viewportWidth - width - 8)),
      top: Math.max(8, Math.min(y, viewportHeight - height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    itemRef.current?.focus();
    const onOutside = (event: Event) => {
      const menu = menuRef.current;
      if (menu && event.target instanceof Node && menu.contains(event.target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('contextmenu', onOutside, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('contextmenu', onOutside, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      class="battle-context-menu"
      role="menu"
      aria-label={`${label} context menu`}
      style={{ left: `${position.left}px`, top: `${position.top}px` }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button
        ref={itemRef}
        type="button"
        class="battle-context-menu-item"
        role="menuitem"
        onClick={(event) => {
          event.stopPropagation();
          onDetails();
        }}
      >
        Details
      </button>
    </div>
  );
}

export interface OwnPokemonDetailsDialogProps {
  view: OwnPokemonView;
  onClose: () => void;
}

/** Accessible modal showing the player's own Pokemon details (moves, stats, ability, item). */
export function OwnPokemonDetailsDialog({ view, onClose }: OwnPokemonDetailsDialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const statusName = view.status ? getStatusInfo(view.status).name : 'None';

  return (
    <div
      class="own-pokemon-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        class="state-panel own-pokemon-dialog"
        data-type={view.types[0] ?? undefined}
        role="dialog"
        aria-modal="true"
        aria-label={`${view.displayName} details`}
      >
        <header class="own-pokemon-dialog-head">
          <div class="own-pokemon-dialog-identity">
            <span class="own-pokemon-dialog-sprite" aria-hidden="true">
              <SpeciesSprite species={view.species} class="own-pokemon-dialog-sprite-img" />
            </span>
            <div class="own-pokemon-dialog-title">
              <div class="own-pokemon-dialog-name-row">
                <h4>{view.displayName}</h4>
                {view.nickname && <span class="own-pokemon-dialog-species">{view.species}</span>}
              </div>
              <span class="own-pokemon-dialog-badges">
                {view.level !== null && (
                  <span class="badge badge-level mon-level-badge">Level {view.level}</span>
                )}
                {view.nature && <span class="badge">{view.nature} nature</span>}
                {view.active && <span class="badge">Active</span>}
                {view.fainted && <span class="badge status-fainted">? Fainted</span>}
              </span>
              {view.types.length > 0 && (
                <span class="own-pokemon-dialog-types" aria-label="Types">
                  {view.types.map((type) => (
                    <TypeBadge type={type} class="mon-type-chip" key={type} />
                  ))}
                </span>
              )}
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            class="button button-small button-icon-only own-pokemon-dialog-close"
            aria-label="Close details"
            title="Close details"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>

        <div class="own-pokemon-dialog-summary">
          <dl class="own-pokemon-dialog-vitals">
            <div class="own-pokemon-dialog-field own-pokemon-dialog-field-vital">
              <dt>HP</dt>
              <dd>{view.hpLabel ?? 'Unknown'}</dd>
            </div>
            <div class="own-pokemon-dialog-field own-pokemon-dialog-field-vital">
              <dt>Status</dt>
              <dd>{statusName}</dd>
            </div>
            {view.teraType && (
              <div class="own-pokemon-dialog-field own-pokemon-dialog-field-vital">
                <dt>Tera type</dt>
                <dd>
                  <TypeBadge type={view.teraType} class="mon-type-chip" />
                </dd>
              </div>
            )}
          </dl>

          <dl class="own-pokemon-dialog-traits">
            <div class="own-pokemon-dialog-field own-pokemon-dialog-field-trait">
              <dt>Ability</dt>
              <dd>
                <strong>{view.ability ?? 'Unknown'}</strong>
                {view.abilityDescription && (
                  <span class="own-pokemon-dialog-desc">{view.abilityDescription}</span>
                )}
              </dd>
            </div>
            <div class="own-pokemon-dialog-field own-pokemon-dialog-field-trait">
              <dt>Item</dt>
              <dd>
                {view.item ? (
                  <span class="own-pokemon-dialog-item">
                    <ItemIcon item={view.item} class="mon-item-icon" />
                    <strong>{view.item}</strong>
                  </span>
                ) : (
                  <strong>None</strong>
                )}
                {view.itemDescription && (
                  <span class="own-pokemon-dialog-desc">{view.itemDescription}</span>
                )}
              </dd>
            </div>
          </dl>
        </div>

        <section class="own-pokemon-dialog-section" aria-label="Stats">
          <h5>Stats</h5>
          {view.stats.length > 0 ? (
            <dl class="own-pokemon-dialog-stats">
              {view.stats.map((row) => (
                <div class="own-pokemon-dialog-stat" key={row.stat}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p class="own-pokemon-dialog-empty">Stats are not available in this battle log.</p>
          )}
        </section>

        <section class="own-pokemon-dialog-section" aria-label="Moves">
          <h5>Moves</h5>
          {view.moves.length > 0 ? (
            <ul class="own-pokemon-move-list">
              {view.moves.map((move, index) => (
                <li class="own-pokemon-move" data-type={move.type} key={`${move.id}-${index}`}>
                  <div class="own-pokemon-move-head">
                    <strong class="own-pokemon-move-name">{move.name}</strong>
                    <TypeBadge type={move.type} class="mon-type-chip" />
                    <MoveCategoryIcon category={move.category} />
                  </div>
                  <p class="own-pokemon-move-meta">
                    <span>Power {move.power}</span>
                    <span>Accuracy {move.accuracy}</span>
                    <span>Priority {move.priority}</span>
                  </p>
                  {move.description && <p class="own-pokemon-move-desc">{move.description}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p class="own-pokemon-dialog-empty">Moves are not available in this battle log.</p>
          )}
        </section>
      </section>
    </div>
  );
}
