import { useEffect, useRef, useState } from 'preact/hooks';

import { Icon } from '../components/Icon';
import { chatMessageError } from '../net/showdown-client';
import { copyTextToClipboard } from '../state/clipboard';
import { buildRoomShareLink, showdownId, type JoinedRoomState } from '../state/rooms';
import type { ConnectionState } from '../state/session';

export interface RoomProps {
  roomId: string;
  room: JoinedRoomState | null;
  connectionState: ConnectionState;
  blocked?: boolean;
  selfName: string;
  onBack: () => void;
  onJoinRoom: (roomInput: string) => Promise<{ ok: boolean; error?: string }>;
  onInvite?: (roomId: string, username: string) => Promise<{ ok: boolean; error?: string }>;
  onSendChat: (roomId: string, text: string) => Promise<void>;
  onLeaveRoom: (roomId: string) => Promise<void>;
}

type Feedback = { kind: 'ok' | 'error'; text: string };

export function Room({
  roomId,
  room,
  connectionState,
  blocked = false,
  selfName,
  onBack,
  onJoinRoom,
  onInvite,
  onSendChat,
  onLeaveRoom,
}: RoomProps) {
  const [draft, setDraft] = useState('');
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviting, setInviting] = useState(false);
  const [sending, setSending] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const connected = connectionState === 'connected';
  const canSend = connected && !blocked;
  const shareLink = buildRoomShareLink(roomId);
  const status = room?.status ?? 'joining';
  const messages = room?.messages ?? [];
  const isBattleRoom = roomId.startsWith('battle-');

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, status]);

  const copyText = async (text: string, label: string) => {
    const copied = await copyTextToClipboard(text);
    setFeedback(
      copied
        ? { kind: 'ok', text: `Copied ${label}.` }
        : {
            kind: 'error',
            text: `Could not copy ${label}. Select the text and copy it manually.`,
          },
    );
  };

  const retryJoin = async () => {
    if (retrying) return;
    setRetrying(true);
    setFeedback(null);
    try {
      const result = await onJoinRoom(roomId);
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not join the room.' });
      }
    } finally {
      setRetrying(false);
    }
  };

  const submitInvite = async () => {
    if (inviting || !onInvite) return;
    if (!canSend) {
      setFeedback({ kind: 'error', text: 'Sign in and connect before sending invites.' });
      return;
    }
    const username = inviteUsername.trim();
    if (!username) {
      setFeedback({ kind: 'error', text: 'Enter a Showdown username to invite.' });
      return;
    }
    setInviting(true);
    setFeedback(null);
    try {
      const result = await onInvite(roomId, username);
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not send the room invite.' });
      } else {
        setFeedback({
          kind: 'ok',
          text: `Invite request sent to ${username} for room ${roomId}.`,
        });
        setInviteUsername('');
      }
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not send the room invite.',
      });
    } finally {
      setInviting(false);
    }
  };

  const submitChat = async (event: Event) => {
    event.preventDefault();
    if (sending) return;
    if (!canSend) {
      setChatError('Sign in and connect before sending room chat.');
      return;
    }
    const validationError = chatMessageError(draft);
    if (validationError) {
      setChatError(validationError);
      return;
    }
    const text = draft.trim();
    setChatError(null);
    setSending(true);
    try {
      await onSendChat(roomId, text);
      setDraft('');
    } catch {
      setChatError('Could not send the chat message. Try again.');
    } finally {
      setSending(false);
    }
  };

  const leaveRoom = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await onLeaveRoom(roomId);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <section class="screen-section room-screen" aria-labelledby="room-heading">
      <header class="page-heading-row room-heading-row">
        <div>
          <h3 id="room-heading" class="section-heading">
            {room?.title || roomId}
          </h3>
          <p class="room-id-line">
            Room ID <code class="room-id-code">{roomId}</code>
          </p>
        </div>
        <button type="button" class="button" onClick={onBack}>
          <Icon name="arrow-left" class="button-icon" /> Back to Lobby
        </button>
      </header>

      <section class="state-panel room-share-panel" aria-label="Share room">
        <div class="room-share-field">
          <label class="field-label" for="room-share-id">
            Room ID (copy and paste in Discord)
          </label>
          <div class="room-share-row">
            <input
              id="room-share-id"
              class="room-id-input"
              type="text"
              readOnly
              value={roomId}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button type="button" class="button" onClick={() => void copyText(roomId, 'room ID')}>
              <Icon name="copy" class="button-icon" /> Copy room ID
            </button>
          </div>
        </div>
        <div class="room-share-field">
          <label class="field-label" for="room-share-link">
            Battle Lens room link
          </label>
          <div class="room-share-row">
            <input
              id="room-share-link"
              class="room-id-input"
              type="text"
              readOnly
              value={shareLink}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button
              type="button"
              class="button"
              onClick={() => void copyText(shareLink, 'Battle Lens room link')}
            >
              <Icon name="copy" class="button-icon" /> Copy room link
            </button>
          </div>
        </div>
        {onInvite && (
          <div class="room-share-field">
            <label class="field-label" for="room-invite-user">
              Invite a Showdown player
            </label>
            <div class="room-share-row">
              <input
                id="room-invite-user"
                class="text-input"
                type="text"
                value={inviteUsername}
                placeholder="Online Showdown username"
                autocomplete="off"
                spellcheck={false}
                onInput={(event) => {
                  setInviteUsername(event.currentTarget.value);
                  if (feedback) setFeedback(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void submitInvite();
                  }
                }}
              />
              <button
                type="button"
                class="button"
                disabled={!canSend || inviting || inviteUsername.trim().length === 0}
                onClick={() => void submitInvite()}
              >
                Send invite
              </button>
            </div>
            <p class="field-hint">
              Group chats are temporary and invite-only. Invite an online player, or share the room
              ID or link with players who can join it.
            </p>
          </div>
        )}
        {feedback && (
          <p
            class={`lobby-room-feedback${feedback.kind === 'error' ? ' is-error' : ''}`}
            role={feedback.kind === 'error' ? 'alert' : 'status'}
          >
            {feedback.text}
          </p>
        )}
      </section>

      {status === 'error' ? (
        <section class="state-panel state-error room-error-panel" role="alert">
          <h4>Could not join this room</h4>
          <p>{room?.error || 'The server refused the room join request.'}</p>
          <div class="inline-actions">
            <button
              type="button"
              class="button button-primary"
              disabled={!canSend || retrying}
              onClick={() => void retryJoin()}
            >
              Try joining again
            </button>
            <button type="button" class="button" onClick={onBack}>
              Back to Lobby
            </button>
          </div>
        </section>
      ) : status === 'joined' ? (
        isBattleRoom ? (
          <section class="state-panel room-status-panel" role="status">
            <p>This is a battle room. Battle Lens opens battle rooms on the Battle screen.</p>
          </section>
        ) : (
          <section class="state-panel room-chat-panel" aria-label="Room chat">
            <div
              class="room-chat-log"
              ref={logRef}
              role="log"
              aria-live="polite"
              aria-label="Room chat messages"
              tabIndex={0}
            >
              {messages.length === 0 ? (
                <p class="room-chat-empty">No messages yet.</p>
              ) : (
                messages.map((entry) =>
                  entry.kind === 'system' ? (
                    <p class="room-chat-message is-system" key={entry.id}>
                      <span class="room-chat-text">{entry.text}</span>
                    </p>
                  ) : (
                    <p
                      class={`room-chat-message${
                        selfName &&
                        entry.sender &&
                        showdownId(entry.sender) === showdownId(selfName)
                          ? ' is-self'
                          : ''
                      }`}
                      key={entry.id}
                      data-sender={entry.sender ?? ''}
                    >
                      <span class="room-chat-sender">{entry.sender}:</span>{' '}
                      <span class="room-chat-text">{entry.text}</span>
                    </p>
                  ),
                )
              )}
            </div>
            <form
              class="room-chat-form"
              onSubmit={(event) => {
                void submitChat(event);
              }}
            >
              <label class="sr-only" for="room-chat-input">
                Room chat message
              </label>
              <input
                id="room-chat-input"
                class="battle-chat-input room-chat-input"
                type="text"
                name="room-chat"
                autocomplete="off"
                placeholder={
                  canSend ? 'Message this room' : 'Room chat is unavailable while disconnected.'
                }
                aria-label="Room chat message"
                value={draft}
                disabled={!canSend || sending}
                onInput={(event) => {
                  setDraft(event.currentTarget.value);
                  if (chatError) setChatError(null);
                }}
              />
              <button
                type="submit"
                class="button button-primary"
                disabled={!canSend || sending || draft.trim().length === 0}
              >
                Send
              </button>
            </form>
            {chatError && (
              <p class="field-error" role="alert">
                {chatError}
              </p>
            )}
          </section>
        )
      ) : status === 'left' ? (
        <section class="state-panel room-status-panel" role="status">
          <p>You left this room.</p>
          <div class="inline-actions">
            <button
              type="button"
              class="button button-primary"
              disabled={!canSend || retrying}
              onClick={() => void retryJoin()}
            >
              Rejoin room
            </button>
          </div>
        </section>
      ) : (
        <section class="state-panel room-status-panel" role="status" aria-live="polite">
          <span class="state-indicator spinner" aria-hidden="true" />
          <p>Joining room {roomId}...</p>
        </section>
      )}

      {status !== 'error' && (
        <div class="room-footer-actions">
          <button
            type="button"
            class="button"
            disabled={!canSend || retrying}
            onClick={() => void leaveRoom()}
          >
            Leave room
          </button>
        </div>
      )}
    </section>
  );
}
