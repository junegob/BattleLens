import { useSpriteSrc } from './SpeciesSprite';

export interface MoveCategoryIconInfo {
  url: string;
  category: 'Physical' | 'Special' | 'Status';
  w: number;
  h: number;
}

const CATEGORY_NAMES: Record<string, MoveCategoryIconInfo['category']> = {
  physical: 'Physical',
  special: 'Special',
  status: 'Status',
};

/**
 * Resolve an official Showdown move-category icon URL. Category icons are not bundled; the desktop
 * shell downloads them on demand from the allowlisted Showdown host and caches them locally.
 */
export function getMoveCategoryIcon(category: string): MoveCategoryIconInfo | null {
  const canonical = CATEGORY_NAMES[category.trim().toLowerCase()];
  if (!canonical) return null;
  return {
    url: `https://play.pokemonshowdown.com/sprites/categories/${canonical}.png`,
    category: canonical,
    w: 32,
    h: 14,
  };
}

export interface MoveCategoryIconProps {
  category: string;
  class?: string;
}

/** Official move-category badge icon with a plain-text fallback while loading. */
export function MoveCategoryIcon({ category, class: className }: MoveCategoryIconProps) {
  const icon = getMoveCategoryIcon(category);
  const src = useSpriteSrc(icon?.url ?? null);
  if (!icon) return null;
  if (!src) {
    return (
      <span class={className ? `move-category-fallback ${className}` : 'move-category-fallback'}>
        {icon.category}
      </span>
    );
  }
  const classes = className ? `move-category-icon ${className}` : 'move-category-icon';
  return (
    <img
      class={classes}
      src={src}
      width={icon.w}
      height={icon.h}
      alt={icon.category}
      title={icon.category}
      loading="lazy"
      draggable={false}
    />
  );
}
