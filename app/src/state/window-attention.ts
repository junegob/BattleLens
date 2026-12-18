// Taskbar/window attention flashing when a battle is found or it becomes the player's turn.
//
// Uses Tauri's request_user_attention (Windows taskbar flash, Linux urgency hint) only while the
// window is unfocused, and clears the request when the window regains focus.

import { useEffect, useRef } from 'preact/hooks';

import { isTauriRuntime } from './updater';
import type { BattleSnapshot } from './battle';

export interface WindowAttentionService {
  isFocused(): boolean;
  request(): Promise<void>;
  clear(): Promise<void>;
}

function documentHasFocus(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    return typeof document.hasFocus === 'function' ? document.hasFocus() : true;
  } catch {
    return true;
  }
}

export const tauriWindowAttention: WindowAttentionService = {
  isFocused: documentHasFocus,
  async request(): Promise<void> {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow, UserAttentionType } = await import('@tauri-apps/api/window');
    await getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
  },
  async clear(): Promise<void> {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().requestUserAttention(null);
  },
};

function requestSignature(
  battleId: string,
  turn: number,
  request: NonNullable<BattleSnapshot['request']>,
): string {
  return [
    battleId,
    turn,
    request.teamPreview ? 'preview' : '',
    request.forceSwitch ? 'switch' : '',
    request.rqid ?? '',
    request.moves.map((move) => `${move.id}:${move.pp}`).join(','),
    (request.activeSlots ?? [])
      .map((slot) => `${slot.index}:${slot.moves.map((move) => `${move.id}:${move.pp}`).join(',')}`)
      .join(';'),
  ].join('|');
}

function needsPlayerAction(
  request: BattleSnapshot['request'],
): request is NonNullable<BattleSnapshot['request']> {
  if (!request || request.wait) return false;
  return (
    request.teamPreview ||
    request.forceSwitch ||
    request.moves.length > 0 ||
    (request.activeSlots?.length ?? 0) > 0 ||
    request.switches.length > 0
  );
}

export function useBattleAttention(
  battleSnapshot: BattleSnapshot | null,
  service: WindowAttentionService = tauriWindowAttention,
): void {
  const lastBattleIdRef = useRef<string | null>(null);
  const lastTurnSignatureRef = useRef<string | null>(null);
  const suppressInitialTurnBattleRef = useRef<string | null>(null);
  const attentionActiveRef = useRef(false);

  useEffect(() => {
    const battle = battleSnapshot?.battle;
    if (!battle || !battle.id || battle.status === 'ended') return;

    let newBattle = false;
    if (lastBattleIdRef.current !== battle.id) {
      lastBattleIdRef.current = battle.id;
      lastTurnSignatureRef.current = null;
      suppressInitialTurnBattleRef.current = null;
      newBattle = true;
    }

    let newTurn = false;
    const request = battleSnapshot?.request ?? null;
    if (needsPlayerAction(request)) {
      const signature = requestSignature(battle.id, battle.turn, request);
      if (lastTurnSignatureRef.current !== signature) {
        lastTurnSignatureRef.current = signature;
        if (suppressInitialTurnBattleRef.current === battle.id) {
          // The battle-found flash already covers the opening preview/request; don't double-flash.
          suppressInitialTurnBattleRef.current = null;
        } else {
          newTurn = true;
        }
      }
    }

    if ((newBattle || newTurn) && !service.isFocused()) {
      if (newBattle && !newTurn) {
        // If the opening request arrives in a follow-up update, fold it into this battle-found flash.
        suppressInitialTurnBattleRef.current = battle.id;
      }
      attentionActiveRef.current = true;
      void service.request().catch(() => {});
    }
  }, [battleSnapshot, service]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const clearAttention = () => {
      if (!attentionActiveRef.current) return;
      attentionActiveRef.current = false;
      void service.clear().catch(() => {});
    };
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) clearAttention();
    };
    window.addEventListener('focus', clearAttention);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', clearAttention);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [service]);
}
