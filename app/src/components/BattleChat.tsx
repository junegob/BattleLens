import { useEffect, useRef, useState } from 'preact/hooks';

import { chatMessageError } from '../net/showdown-client';

export interface BattleChatMessage {
  id: string;
  sender: string;
  message: string;
  timestamp: string | null;
}

export interface BattleChatProps {
  serverMessages: readonly string[];
  selfName: string;
  opponentName: string;
  disabled?: boolean;
  onSendChat?: (text: string) => Promise<void> | void;
}

/** Parse room-scoped Showdown chat lines (`|c|User|Text` and `|c:|Time|User|Text`). */
export function parseBattleChat(serverMessages: readonly string[]): BattleChatMessage[] {
  const messages: BattleChatMessage[] = [];
  for (const raw of serverMessages) {
    let sender = '';
    let message = '';
    let timestamp: string | null = null;
    if (raw.startsWith('|c:|')) {
      const parts = raw.split('|');
      timestamp = parts[2] ?? '';
      sender = parts[3] ?? '';
      message = parts.slice(4).join('|');
    } else if (raw.startsWith('|c|')) {
      const parts = raw.split('|');
      sender = parts[2] ?? '';
      message = parts.slice(3).join('|');
    } else {
      continue;
    }
    if (!sender && !message) continue;
    messages.push({
      id: `battle-chat-${messages.length}`,
      sender,
      message,
      timestamp,
    });
  }
  return messages;
}

function normalizeName(name: string): string {
  return name
    .replace(/^[+%@~&*^]+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Battle-room chat panel: displays room chat and sends explicit single-line messages. */
export function BattleChat({
  serverMessages,
  selfName,
  opponentName,
  disabled = false,
  onSendChat,
}: BattleChatProps) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLDivElement | null>(null);
  const messages = parseBattleChat(serverMessages);
  const inputDisabled = disabled || sending;

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length]);

  const handleSubmit = async (event: Event) => {
    event.preventDefault();
    if (inputDisabled) return;
    const validationError = chatMessageError(draft);
    if (validationError) {
      setError(validationError);
      return;
    }
    const text = draft.trim();
    setError(null);
    setSending(true);
    try {
      await onSendChat?.(text);
      setDraft('');
    } catch {
      setError('Could not send chat message. Try again.');
    } finally {
      setSending(false);
    }
  };

  const selfKey = normalizeName(selfName);
  const headerLabel = opponentName ? `Chat with ${opponentName}` : 'Chat with your opponent';

  return (
    <section class="battle-chat state-panel" aria-labelledby="battle-chat-heading">
      <header class="battle-chat-header">
        <h4 id="battle-chat-heading">Battle chat</h4>
        <span class="battle-chat-subtitle">{headerLabel}</span>
      </header>
      <div
        class="battle-chat-log"
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Battle chat messages"
        tabIndex={0}
      >
        {messages.length === 0 ? (
          <p class="battle-chat-empty">No messages yet.</p>
        ) : (
          messages.map((entry) => {
            const own = selfKey !== '' && normalizeName(entry.sender) === selfKey;
            return (
              <p
                class={`battle-chat-message${own ? ' is-self' : ''}`}
                key={entry.id}
                data-sender={entry.sender}
              >
                <span class="battle-chat-sender">{entry.sender}:</span>{' '}
                <span class="battle-chat-text">{entry.message}</span>
              </p>
            );
          })
        )}
      </div>
      <form
        class="battle-chat-form"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <label class="sr-only" for="battle-chat-input">
          Chat message
        </label>
        <input
          id="battle-chat-input"
          class="battle-chat-input"
          type="text"
          name="battle-chat"
          autocomplete="off"
          placeholder={inputDisabled ? 'Chat is unavailable right now.' : 'Message your opponent'}
          aria-label="Chat message"
          value={draft}
          disabled={inputDisabled}
          onInput={(event) => {
            setDraft(event.currentTarget.value);
            if (error) setError(null);
          }}
        />
        <button
          type="submit"
          class="button button-primary battle-chat-send"
          disabled={inputDisabled || draft.trim().length === 0}
        >
          Send
        </button>
      </form>
      {error && (
        <p class="field-error battle-chat-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
