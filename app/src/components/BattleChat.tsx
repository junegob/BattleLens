import { useEffect, useRef, useState } from 'preact/hooks';

import { chatMessageError } from '../net/showdown-client';
import { Icon } from './Icon';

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
  /** True while watching a battle as a spectator. */
  spectating?: boolean;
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

/**
 * Floating Battle-room chat widget: collapsed by default at the bottom-right, expands into a
 * room chat panel, and shows a red unread notice while collapsed when new messages arrive.
 */
export function BattleChat({
  serverMessages,
  selfName,
  opponentName,
  spectating = false,
  disabled = false,
  onSendChat,
}: BattleChatProps) {
  const [open, setOpen] = useState(false);
  const [seenCount, setSeenCount] = useState(0);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLDivElement | null>(null);
  const messages = parseBattleChat(serverMessages);
  const inputDisabled = disabled || sending;
  const selfKey = normalizeName(selfName);
  const isOwnMessage = (entry: BattleChatMessage) =>
    selfKey !== '' && normalizeName(entry.sender) === selfKey;
  const unreadMessages = open
    ? []
    : messages.slice(Math.min(seenCount, messages.length)).filter((entry) => !isOwnMessage(entry));
  const unreadCount = unreadMessages.length;
  const latestUnread = unreadMessages[unreadMessages.length - 1] ?? null;

  useEffect(() => {
    if (open) setSeenCount(messages.length);
  }, [open, messages.length]);

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, open]);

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

  const headerLabel = spectating
    ? 'Spectate room chat'
    : opponentName
      ? `Chat with ${opponentName}`
      : 'Chat with your opponent';

  return (
    <section
      class={`battle-chat state-panel${open ? ' is-open' : ' is-collapsed'}`}
      aria-labelledby="battle-chat-heading"
      data-open={open ? 'true' : 'false'}
    >
      <header class="battle-chat-header">
        <button
          type="button"
          class="battle-chat-toggle"
          aria-expanded={open}
          aria-controls="battle-chat-body"
          aria-label={open ? 'Collapse battle chat' : 'Expand battle chat'}
          title={open ? 'Collapse battle chat' : 'Expand battle chat'}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name="chat" class="battle-chat-toggle-icon" />
          <span class="battle-chat-title-group">
            <span id="battle-chat-heading" class="battle-chat-title" role="heading" aria-level={4}>
              Battle chat
            </span>
            <span class="battle-chat-subtitle">{headerLabel}</span>
          </span>
          {!open && unreadCount > 0 && (
            <span
              class="battle-chat-unread"
              role="status"
              aria-live="polite"
              aria-label={`${unreadCount} unread message${unreadCount === 1 ? '' : 's'}`}
              title={latestUnread ? `${latestUnread.sender}: ${latestUnread.message}` : undefined}
            >
              {unreadCount}
            </span>
          )}
          <Icon name="chevron" class={`battle-chat-toggle-caret${open ? ' is-open' : ''}`} />
        </button>
      </header>
      {open && (
        <div id="battle-chat-body" class="battle-chat-body">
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
                const own = isOwnMessage(entry);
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
              placeholder={
                inputDisabled
                  ? 'Chat is unavailable right now.'
                  : spectating
                    ? 'Message this battle room'
                    : 'Message your opponent'
              }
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
        </div>
      )}
    </section>
  );
}
