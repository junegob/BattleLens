import { Icons } from '@pkmn/img';

import { useSpriteSrc } from './SpeciesSprite';

export interface ItemIconInfo {
  url: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

function dimension(value: string | number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Resolve an official Showdown item icon from the shared sprite sheet using @pkmn/img. Icons are
 * never bundled; the desktop shell downloads the allowlisted sheet on demand and caches it under
 * app-data in the local sprite cache, then the component crops the requested cell.
 */
export function getItemIcon(itemName: string): ItemIconInfo | null {
  const trimmed = itemName?.trim();
  if (!trimmed) return null;
  try {
    const icon = Icons.getItem(trimmed);
    if (!icon || !icon.url) return null;
    return {
      url: icon.url,
      left: icon.left,
      top: icon.top,
      width: dimension(icon.css?.width, 24),
      height: dimension(icon.css?.height, 24),
    };
  } catch {
    return null;
  }
}

export interface ItemIconProps {
  item: string;
  class?: string;
}

/** Cropped item icon rendered from the cached item sheet (or remote fallback outside Tauri). */
export function ItemIcon({ item, class: className }: ItemIconProps) {
  const icon = getItemIcon(item);
  const src = useSpriteSrc(icon?.url ?? null);
  if (!icon || !src) return null;
  const classes = className ? `item-icon ${className}` : 'item-icon';
  return (
    <span
      class={classes}
      aria-hidden="true"
      style={{
        width: `${icon.width}px`,
        height: `${icon.height}px`,
        backgroundImage: `url(${src})`,
        backgroundPosition: `${icon.left}px ${icon.top}px`,
        backgroundRepeat: 'no-repeat',
        imageRendering: 'pixelated',
      }}
    />
  );
}
