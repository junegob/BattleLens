import type { ComponentChildren } from 'preact';
import { Icons } from '@pkmn/img';

import { useSpriteSrc } from './SpeciesSprite';

export interface TypeIconInfo {
  url: string;
  type: string;
  w: number;
  h: number;
}

/**
 * Resolve an official Showdown type icon URL using the pinned @pkmn/img package. Icons are not
 * bundled; the desktop shell downloads them on demand and caches them in the local sprite cache.
 */
export function getTypeIcon(type: string): TypeIconInfo | null {
  const trimmed = type?.trim();
  if (!trimmed) return null;
  try {
    const icon = Icons.getType(trimmed);
    return { url: icon.url, type: icon.type, w: icon.w, h: icon.h };
  } catch {
    return null;
  }
}

export interface TypeIconProps {
  type: string;
  class?: string;
}

/** Official type icon image rendered from the local cache (or remote fallback outside Tauri). */
export function TypeIcon({ type, class: className }: TypeIconProps) {
  const icon = getTypeIcon(type);
  const src = useSpriteSrc(icon?.url ?? null);
  if (!icon || !src) return null;
  const classes = className ? `type-icon ${className}` : 'type-icon';
  return (
    <img
      class={classes}
      src={src}
      width={icon.w}
      height={icon.h}
      alt=""
      aria-hidden="true"
      loading="lazy"
      draggable={false}
    />
  );
}

export interface TypeLabelProps {
  type: string;
  class?: string;
  children?: ComponentChildren;
}

/**
 * Type name with its official icon once loaded. While the cached icon is unavailable the visible
 * text fallback renders; with the icon, the text stays available to assistive tech (and tests).
 */
export function TypeLabel({ type, class: className, children }: TypeLabelProps) {
  const icon = getTypeIcon(type);
  const src = useSpriteSrc(icon?.url ?? null);
  const fallback = children ?? type;
  if (!icon || !src) return <>{fallback}</>;
  const classes = className ? `type-icon ${className}` : 'type-icon';
  return (
    <>
      <img
        class={classes}
        src={src}
        width={icon.w}
        height={icon.h}
        alt=""
        aria-hidden="true"
        loading="lazy"
        draggable={false}
      />
      <span class="sr-only">{fallback}</span>
    </>
  );
}

export interface TypeBadgeProps {
  type: string;
  class?: string;
  children?: ComponentChildren;
}

/** Type-coloured chip that shows the official type icon and keeps the type name as its text. */
export function TypeBadge({ type, class: className, children }: TypeBadgeProps) {
  const classes = className ? `type-badge ${className}` : 'type-badge';
  return (
    <span class={classes} data-type={type}>
      <TypeLabel type={type}>{children ?? type}</TypeLabel>
    </span>
  );
}
