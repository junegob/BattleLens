import type { AccountSession } from '../state/session';

const CONNECTION_TEXT: Record<AccountSession['connectionState'], string> = {
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
  disconnected: 'Disconnected',
};

export interface ConnectionStatusProps {
  state: AccountSession['connectionState'];
  blocked?: boolean;
  onReconnect?: () => Promise<void> | void;
}

/**
 * Top status-bar connection indicator. When the connection is closed, the same control becomes an
 * explicit Reconnect button; nothing reconnects automatically.
 */
export function ConnectionStatus({ state, blocked = false, onReconnect }: ConnectionStatusProps) {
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
