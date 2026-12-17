import { Sprites } from '@pkmn/img';

export interface SpeciesSpriteInfo {
  url: string;
  w: number;
  h: number;
}

/**
 * Resolve a Pokémon sprite URL using the pinned @pkmn/img package. The image itself is never
 * bundled or cached in the app: it is loaded on demand by the WebView from the allowlisted
 * official Showdown image host.
 */
export function getSpeciesSprite(species: string): SpeciesSpriteInfo | null {
  const trimmed = species?.trim();
  if (!trimmed) return null;
  try {
    const sprite = Sprites.getPokemon(trimmed, { gen: 9, side: 'p1' });
    return { url: sprite.url, w: sprite.w, h: sprite.h };
  } catch {
    return null;
  }
}

export interface SpeciesSpriteProps {
  species: string;
  class?: string;
}

/** Decorative sprite image with empty alt text; the species name is always rendered as text nearby. */
export function SpeciesSprite({ species, class: className }: SpeciesSpriteProps) {
  const sprite = getSpeciesSprite(species);
  if (!sprite) return null;
  return (
    <img
      class={className ? `species-sprite ${className}` : 'species-sprite'}
      src={sprite.url}
      width={sprite.w}
      height={sprite.h}
      alt=""
      aria-hidden="true"
      loading="lazy"
      draggable={false}
    />
  );
}
