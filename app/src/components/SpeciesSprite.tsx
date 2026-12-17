import { useEffect, useRef, useState } from 'preact/hooks';
import { Sprites } from '@pkmn/img';

import { fetchCachedSprite } from '../net/ipc';

export interface SpeciesSpriteInfo {
  url: string;
  w: number;
  h: number;
}

/**
 * Resolve a Pokémon sprite URL using the pinned @pkmn/img package. Front sprites are the default
 * everywhere; back sprites are only requested explicitly for the player's own active Pokémon on
 * the battle field. Shiny sprites use Showdown's shiny sprite folders when requested. The desktop
 * shell downloads each image on demand and caches it locally under app-data so later launches reuse
 * the cached copy.
 */
export function getSpeciesSprite(
  species: string,
  options: { back?: boolean; shiny?: boolean } = {},
): SpeciesSpriteInfo | null {
  const trimmed = species?.trim();
  if (!trimmed) return null;
  try {
    const sprite = Sprites.getPokemon(trimmed, {
      gen: 9,
      side: options.back ? 'p1' : 'p2',
      shiny: options.shiny === true,
    });
    return { url: sprite.url, w: sprite.w, h: sprite.h };
  } catch {
    return null;
  }
}

function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const scope = window as unknown as { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown };
  return Boolean(scope.__TAURI_INTERNALS__ || scope.__TAURI__);
}

const objectUrlCache = new Map<string, string>();
const pendingLoads = new Map<string, Promise<string>>();

function decodeBase64(data: string): ArrayBuffer {
  const binary = atob(data);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return buffer;
}

async function loadCachedSpriteUrl(url: string): Promise<string> {
  const cached = objectUrlCache.get(url);
  if (cached) return cached;
  const pending = pendingLoads.get(url);
  if (pending) return pending;
  const promise = fetchCachedSprite(url)
    .then((payload) => {
      const blob = new Blob([decodeBase64(payload.data)], {
        type: payload.mime || 'application/octet-stream',
      });
      const objectUrl = URL.createObjectURL(blob);
      objectUrlCache.set(url, objectUrl);
      return objectUrl;
    })
    .finally(() => {
      pendingLoads.delete(url);
    });
  pendingLoads.set(url, promise);
  return promise;
}

/**
 * Resolve an image URL to a local object URL backed by the app-data sprite cache when running in
 * the Tauri shell. Outside Tauri (tests/browser preview) the original remote URL is used directly.
 * If the cache IPC fails, it falls back to the allowlisted remote URL.
 */
export function useSpriteSrc(url: string | null | undefined): string | null {
  const [src, setSrc] = useState<string | null>(() => {
    if (!url) return null;
    return objectUrlCache.get(url) ?? (isTauriRuntime() ? null : url);
  });

  useEffect(() => {
    if (!url) {
      setSrc(null);
      return;
    }
    const cached = objectUrlCache.get(url);
    if (cached) {
      setSrc(cached);
      return;
    }
    if (!isTauriRuntime()) {
      setSrc(url);
      return;
    }
    let cancelled = false;
    setSrc(null);
    void loadCachedSpriteUrl(url)
      .then((objectUrl) => {
        if (!cancelled) setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSrc(url);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return src;
}

export interface SpeciesSpriteProps {
  species: string;
  class?: string;
  /** Use the back sprite. Only set this for the player's own active Pokémon in battle. */
  back?: boolean;
  /** Use the shiny sprite variant for sets or revealed battle Pokémon that are shiny. */
  shiny?: boolean;
}

/** Decorative sprite image with empty alt text; the species name is always rendered as text nearby. */
export function SpeciesSprite({
  species,
  class: className,
  back = false,
  shiny = false,
}: SpeciesSpriteProps) {
  const sprite = getSpeciesSprite(species, { back, shiny });
  const spriteUrl = sprite?.url ?? null;
  const rootRef = useRef<HTMLElement | null>(null);
  const setRoot = (node: HTMLElement | null) => {
    rootRef.current = node;
  };
  const [shouldLoad, setShouldLoad] = useState(() => typeof IntersectionObserver === 'undefined');
  const src = useSpriteSrc(shouldLoad ? spriteUrl : null);

  useEffect(() => {
    if (!spriteUrl) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    if (shouldLoad) return;
    const node = rootRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: '180px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [spriteUrl, shouldLoad]);

  if (!sprite) return null;
  const classes = className ? `species-sprite ${className}` : 'species-sprite';
  if (!src) {
    return (
      <span ref={setRoot} class={`${classes} species-sprite-placeholder`} aria-hidden="true" />
    );
  }
  return (
    <img
      ref={setRoot}
      class={classes}
      src={src}
      width={sprite.w}
      height={sprite.h}
      alt=""
      aria-hidden="true"
      loading="lazy"
      draggable={false}
    />
  );
}
