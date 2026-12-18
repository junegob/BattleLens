import type { AccountSession } from '../state/session';

const CONNECTION_TEXT: Record<Exclude<AccountSession['connectionState'], 'connected'>, string> = {
  reconnecting: 'Reconnecting.',
  disconnected: 'Disconnected',
};

export interface ConnectionStatusProps {
  state: AccountSession['connectionState'];
  blocked?: boolean;
  onReconnect?: () => Promise<void> | void;
}

/**
 * Top status-bar connection warning. Nothing is shown while connected; when the connection goes
 * down, the same control shows reconnecting or becomes an explicit Reconnect button. Nothing
 * reconnects automatically.
 */
export function ConnectionStatus({ state, blocked = false, onReconnect }: ConnectionStatusProps) {
  if (state === 'connected') return null;
  if (state === 'disconnected') {
    return (
      <button
        type="button"
        class="status-pill status-pill-reconnect"
        data-connection-state={state}
        title="Connection lost. Reconnect"
        aria-label="Connection lost. Reconnect"
        disabled={blocked}
        onClick={() => {
          void Promise.resolve(onReconnect?.()).catch(() => {});
        }}
      >
        <span class="status-dot" aria-hidden="true" />
        {CONNECTION_TEXT[state]} <span class="status-reconnect-label">Reconnect</span>
      </button>
    );
  }
  return (
    <span class="status-pill" data-connection-state={state} title="Connection status">
      <span class="status-dot" aria-hidden="true" />
      {CONNECTION_TEXT[state]}
    </span>
  );
}
