import { Sprites } from '@pkmn/img';

export interface SpeciesSpriteInfo {
  url: string;
  w: number;
  h: number;
}

/**
 * Resolve a Pokémon sprite URL using the pinned @pkmn/img package. The image itself is never
 * bundled or cached in the app: it is loaded on demand by the WebView from the allowlisted
 * official Showdown image host. Front sprites are the default everywhere; back sprites are only
 * requested explicitly for the player's own active Pokémon on the battle field.
 */
export function getSpeciesSprite(
  species: string,
  options: { back?: boolean } = {},
): SpeciesSpriteInfo | null {
  const trimmed = species?.trim();
  if (!trimmed) return null;
  try {
    const sprite = Sprites.getPokemon(trimmed, { gen: 9, side: options.back ? 'p1' : 'p2' });
    return { url: sprite.url, w: sprite.w, h: sprite.h };
  } catch {
    return null;
  }
}

export interface SpeciesSpriteProps {
  species: string;
  class?: string;
  /** Use the back sprite. Only set this for the player's own active Pokémon in battle. */
  back?: boolean;
}

/** Decorative sprite image with empty alt text; the species name is always rendered as text nearby. */
export function SpeciesSprite({ species, class: className, back = false }: SpeciesSpriteProps) {
  const sprite = getSpeciesSprite(species, { back });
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
