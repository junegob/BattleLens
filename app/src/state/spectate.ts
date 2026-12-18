// Public battle-list state for the Spectate screen. Parses Showdown's
// `|queryresponse|roomlist|JSON` response from the explicit `/cmd roomlist` query.

export interface SpectateBattle {
  id: string;
  format: string;
  p1: string;
  p2: string;
  minElo: number | string | null;
}

export interface SpectateSnapshot {
  battles: SpectateBattle[] | null;
  loading: boolean;
  error: string | null;
  joiningRoomId: string | null;
}

export const SPECTATE_ROOMLIST_PREFIX = '|queryresponse|roomlist|';

/** Parse a `|queryresponse|roomlist|JSON` line into active public battle rows. */
export function parseSpectateRoomListLine(line: string): SpectateBattle[] | null {
  if (typeof line !== 'string' || !line.startsWith(SPECTATE_ROOMLIST_PREFIX)) return null;
  const payload = line.slice(SPECTATE_ROOMLIST_PREFIX.length).trim();
  if (!payload) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const rooms = (parsed as { rooms?: unknown }).rooms;
  if (!rooms || typeof rooms !== 'object' || Array.isArray(rooms)) return null;
  const battles: SpectateBattle[] = [];
  for (const [rawId, rawInfo] of Object.entries(rooms as Record<string, unknown>)) {
    const id = rawId.trim().toLowerCase();
    if (!/^battle-[a-z0-9][a-z0-9-]*$/.test(id)) continue;
    if (!rawInfo || typeof rawInfo !== 'object' || Array.isArray(rawInfo)) continue;
    const info = rawInfo as Record<string, unknown>;
    const p1 = typeof info.p1 === 'string' ? info.p1.trim() : '';
    const p2 = typeof info.p2 === 'string' ? info.p2.trim() : '';
    if (!p1 || !p2) continue;
    let minElo: number | string | null = null;
    if (typeof info.minElo === 'number' && Number.isFinite(info.minElo)) {
      minElo = info.minElo;
    } else if (typeof info.minElo === 'string' && info.minElo.trim()) {
      minElo = info.minElo.trim();
    }
    const format = id.split('-')[1] ?? '';
    battles.push({ id, format, p1, p2, minElo });
  }
  return battles;
}

type SpectateListener = (snapshot: SpectateSnapshot) => void;

export class SpectateStore {
  private state: SpectateSnapshot = {
    battles: null,
    loading: false,
    error: null,
    joiningRoomId: null,
  };
  private readonly listeners = new Set<SpectateListener>();

  getState(): SpectateSnapshot {
    return {
      battles: this.state.battles ? this.state.battles.map((battle) => ({ ...battle })) : null,
      loading: this.state.loading,
      error: this.state.error,
      joiningRoomId: this.state.joiningRoomId,
    };
  }

  subscribe(listener: SpectateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  reset(): void {
    if (
      this.state.battles === null &&
      !this.state.loading &&
      this.state.error === null &&
      this.state.joiningRoomId === null
    ) {
      return;
    }
    this.state = { battles: null, loading: false, error: null, joiningRoomId: null };
    this.notify();
  }

  beginLoad(): void {
    this.state = { ...this.state, loading: true, error: null };
    this.notify();
  }

  setLoading(loading: boolean): void {
    if (this.state.loading === loading) return;
    this.state = { ...this.state, loading };
    this.notify();
  }

  setError(error: string | null): void {
    if (this.state.error === error && !this.state.loading) return;
    this.state = { ...this.state, loading: false, error };
    this.notify();
  }

  setJoining(roomId: string | null): void {
    if (this.state.joiningRoomId === roomId) return;
    this.state = { ...this.state, joiningRoomId: roomId };
    this.notify();
  }

  /** Clear transient request/join state after disconnect while keeping any already loaded list. */
  cancelPending(): void {
    if (!this.state.loading && this.state.joiningRoomId === null) return;
    this.state = { ...this.state, loading: false, joiningRoomId: null };
    this.notify();
  }

  ingestServerText(text: string): void {
    if (typeof text !== 'string' || !text) return;
    for (const rawLine of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
      const line = rawLine.trimEnd();
      if (!line.startsWith(SPECTATE_ROOMLIST_PREFIX)) continue;
      const battles = parseSpectateRoomListLine(line);
      if (battles) {
        this.state = { ...this.state, battles, loading: false, error: null };
      } else {
        this.state = {
          ...this.state,
          loading: false,
          error: 'Could not load the active battle list.',
        };
      }
      this.notify();
    }
  }

  private notify(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) listener(snapshot);
  }
}
