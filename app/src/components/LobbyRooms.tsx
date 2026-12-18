import { useState } from 'preact/hooks';

import { Icon } from './Icon';
import { createRoomTitleError } from '../net/showdown-client';
import { copyTextToClipboard } from '../state/clipboard';
import {
  buildRoomShareLink,
  parseRoomInput,
  type JoinedRoomState,
  type RoomInvite,
} from '../state/rooms';

export interface RoomActionResult {
  ok: boolean;
  error?: string;
}

export interface LobbyRoomsProps {
  invites: readonly RoomInvite[];
  rooms: readonly JoinedRoomState[];
  pendingRoomId: string | null;
  connected: boolean;
  blocked: boolean;
  creatingRoom?: boolean;
  createRoomError?: string | null;
  onJoinRoom: (roomInput: string) => Promise<RoomActionResult>;
  onInvite: (roomId: string, username: string) => Promise<RoomActionResult>;
  onCreateRoom: (title: string) => Promise<RoomActionResult>;
  onDismissInvite: (id: string) => void;
  onOpenRoom: (roomId: string) => void;
}

type Feedback = { kind: 'ok' | 'error'; text: string };

export function LobbyRooms({
  invites,
  rooms,
  pendingRoomId,
  connected,
  blocked,
  creatingRoom = false,
  createRoomError = null,
  onJoinRoom,
  onInvite,
  onCreateRoom,
  onDismissInvite,
  onOpenRoom,
}: LobbyRoomsProps) {
  const [roomInput, setRoomInput] = useState('');
  const [inviteUsername, setInviteUsername] = useState('');
  const [roomTitle, setRoomTitle] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState<'join' | 'invite' | 'create' | null>(null);
  const parsedInput = parseRoomInput(roomInput);
  const activeRoomId = parsedInput.ok ? parsedInput.roomId : null;
  const canSend = connected && !blocked;
  const visibleRooms = rooms.filter((room) => room.status !== 'left');
  const statusMessage = feedback
    ? { kind: feedback.kind, text: feedback.text }
    : creatingRoom
      ? { kind: 'ok' as const, text: 'Creating room...' }
      : createRoomError
        ? { kind: 'error' as const, text: createRoomError }
        : null;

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

  const submitJoin = async (value: string) => {
    if (busy) return;
    if (!canSend) {
      setFeedback({ kind: 'error', text: 'Sign in and connect before joining a room.' });
      return;
    }
    const parsed = parseRoomInput(value);
    if (!parsed.ok) {
      setFeedback({ kind: 'error', text: parsed.error });
      return;
    }
    setBusy('join');
    setFeedback(null);
    try {
      const result = await onJoinRoom(parsed.roomId);
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not join the room.' });
      } else {
        setFeedback({ kind: 'ok', text: `Joining room ${parsed.roomId}.` });
      }
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not join the room.',
      });
    } finally {
      setBusy(null);
    }
  };

  const submitCreateRoom = async () => {
    if (busy || creatingRoom) return;
    if (!canSend) {
      setFeedback({ kind: 'error', text: 'Sign in and connect before creating a room.' });
      return;
    }
    const titleError = createRoomTitleError(roomTitle);
    if (titleError) {
      setFeedback({ kind: 'error', text: titleError });
      return;
    }
    setBusy('create');
    setFeedback(null);
    try {
      const result = await onCreateRoom(roomTitle.trim());
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not create the room.' });
      } else {
        setRoomTitle('');
      }
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not create the room.',
      });
    } finally {
      setBusy(null);
    }
  };

  const submitInvite = async () => {
    if (busy) return;
    if (!canSend) {
      setFeedback({ kind: 'error', text: 'Sign in and connect before sending invites.' });
      return;
    }
    const parsed = parseRoomInput(roomInput);
    if (!parsed.ok) {
      setFeedback({ kind: 'error', text: parsed.error });
      return;
    }
    const username = inviteUsername.trim();
    if (!username) {
      setFeedback({ kind: 'error', text: 'Enter a Showdown username to invite.' });
      return;
    }
    setBusy('invite');
    setFeedback(null);
    try {
      const result = await onInvite(parsed.roomId, username);
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not send the room invite.' });
      } else {
        setFeedback({
          kind: 'ok',
          text: `Invite request sent to ${username} for room ${parsed.roomId}.`,
        });
        setInviteUsername('');
      }
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not send the room invite.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section class="state-panel lobby-rooms" aria-labelledby="lobby-rooms-heading">
      <header class="lobby-rooms-header">
        <div>
          <h4 id="lobby-rooms-heading">Rooms</h4>
          <p class="lobby-rooms-subtitle">
            Join a Showdown room by ID, copy the room ID for Discord, or send a direct room link.
          </p>
        </div>
      </header>

      {pendingRoomId && (
        <div class="lobby-room-pending" role="status" aria-live="polite">
          <p>
            Room link ready: <code class="room-id-code">{pendingRoomId}</code>
            {canSend ? ' It will open and join automatically.' : ' Sign in and connect to join it.'}
          </p>
          <div class="inline-actions">
            <button
              type="button"
              class="button button-small"
              onClick={() => void copyText(pendingRoomId, 'room ID')}
            >
              <Icon name="copy" class="button-icon" /> Copy room ID
            </button>
            <button
              type="button"
              class="button button-small"
              onClick={() =>
                void copyText(buildRoomShareLink(pendingRoomId), 'Battle Lens room link')
              }
            >
              <Icon name="copy" class="button-icon" /> Copy room link
            </button>
            <button
              type="button"
              class="button button-small button-primary"
              disabled={!canSend || busy !== null}
              onClick={() => void submitJoin(pendingRoomId)}
            >
              Join room
            </button>
          </div>
        </div>
      )}

      {invites.length > 0 && (
        <div class="lobby-room-invites" aria-label="Room invites">
          <h5>Room invites</h5>
          <ul class="room-invite-list">
            {invites.map((invite) => (
              <li class="room-invite-item" key={invite.id} data-room-id={invite.roomId}>
                <p class="room-invite-text">
                  <strong>{invite.from}</strong> invited you to room{' '}
                  <code class="room-id-code">{invite.roomId}</code>
                </p>
                <input
                  class="room-id-input"
                  type="text"
                  readOnly
                  value={invite.roomId}
                  aria-label={`Room ID from ${invite.from}`}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <div class="inline-actions room-invite-actions">
                  <button
                    type="button"
                    class="button button-small button-primary"
                    disabled={!canSend || busy !== null}
                    onClick={() => void submitJoin(invite.roomId)}
                  >
                    Join room
                  </button>
                  <button
                    type="button"
                    class="button button-small"
                    aria-label={`Copy room ID ${invite.roomId}`}
                    onClick={() => void copyText(invite.roomId, 'room ID')}
                  >
                    <Icon name="copy" class="button-icon" /> Copy room ID
                  </button>
                  <button
                    type="button"
                    class="button button-small"
                    aria-label={`Copy room link ${invite.roomId}`}
                    onClick={() =>
                      void copyText(buildRoomShareLink(invite.roomId), 'Battle Lens room link')
                    }
                  >
                    <Icon name="copy" class="button-icon" /> Copy room link
                  </button>
                  <button
                    type="button"
                    class="button button-small"
                    onClick={() => onDismissInvite(invite.id)}
                  >
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div class="lobby-room-forms">
        <div class="lobby-room-form">
          <label class="field-label" for="lobby-room-id-input">
            Room ID or link
          </label>
          <input
            id="lobby-room-id-input"
            class="text-input"
            type="text"
            value={roomInput}
            placeholder="lobby or battlelens://room/lobby"
            autocomplete="off"
            spellcheck={false}
            aria-describedby="lobby-room-id-hint"
            onInput={(event) => {
              setRoomInput(event.currentTarget.value);
              if (feedback) setFeedback(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submitJoin(roomInput);
              }
            }}
          />
          <p id="lobby-room-id-hint" class="field-hint">
            {roomInput && !parsedInput.ok
              ? parsedInput.error
              : 'Use a room ID like lobby, a Showdown room link, or a battlelens://room/ link.'}
          </p>
          <div class="inline-actions lobby-room-buttons">
            <button
              type="button"
              class="button button-primary"
              disabled={!canSend || busy !== null}
              onClick={() => void submitJoin(roomInput)}
            >
              Join room
            </button>
            <button
              type="button"
              class="button"
              disabled={!activeRoomId}
              onClick={() => {
                if (activeRoomId) void copyText(activeRoomId, 'room ID');
              }}
            >
              <Icon name="copy" class="button-icon" /> Copy room ID
            </button>
            <button
              type="button"
              class="button"
              disabled={!activeRoomId}
              onClick={() => {
                if (activeRoomId) {
                  void copyText(buildRoomShareLink(activeRoomId), 'Battle Lens room link');
                }
              }}
            >
              <Icon name="copy" class="button-icon" /> Copy room link
            </button>
          </div>
          {activeRoomId && (
            <div class="lobby-room-share-preview">
              <label class="field-label" for="lobby-room-share-id">
                Room ID to share
              </label>
              <input
                id="lobby-room-share-id"
                class="room-id-input"
                type="text"
                readOnly
                value={activeRoomId}
                onFocus={(event) => event.currentTarget.select()}
              />
              <label class="field-label" for="lobby-room-share-link">
                Battle Lens room link
              </label>
              <input
                id="lobby-room-share-link"
                class="room-id-input"
                type="text"
                readOnly
                value={buildRoomShareLink(activeRoomId)}
                onFocus={(event) => event.currentTarget.select()}
              />
            </div>
          )}
        </div>

        <div class="lobby-room-form">
          <label class="field-label" for="lobby-room-invite-user">
            Invite a Showdown player
          </label>
          <div class="lobby-room-invite-row">
            <input
              id="lobby-room-invite-user"
              class="text-input"
              type="text"
              value={inviteUsername}
              placeholder="Showdown username"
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
              disabled={!canSend || busy !== null || !activeRoomId}
              onClick={() => void submitInvite()}
            >
              Send invite
            </button>
          </div>
          <p class="field-hint">
            {`Sends Showdown's room invite for ${activeRoomId ?? 'the room ID above'} to that online player.`}
          </p>
        </div>
      </div>

      <div class="lobby-room-create">
        <h5>Start your own room</h5>
        <label class="sr-only" for="lobby-room-create-name">
          Room name
        </label>
        <div class="lobby-room-invite-row">
          <input
            id="lobby-room-create-name"
            class="text-input"
            type="text"
            value={roomTitle}
            placeholder="Room name"
            autocomplete="off"
            spellcheck={false}
            onInput={(event) => {
              setRoomTitle(event.currentTarget.value);
              if (feedback) setFeedback(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submitCreateRoom();
              }
            }}
          />
          <button
            type="button"
            class="button button-primary"
            disabled={!canSend || busy !== null || creatingRoom}
            onClick={() => void submitCreateRoom()}
          >
            Create room
          </button>
        </div>
        <p class="field-hint">
          Creates a temporary invite-only Showdown group chat owned by your account. Showdown
          requires a trusted account (public room driver or global voice) to create one.
        </p>
      </div>

      {statusMessage && (
        <p
          class={`lobby-room-feedback${statusMessage.kind === 'error' ? ' is-error' : ''}`}
          role={statusMessage.kind === 'error' ? 'alert' : 'status'}
        >
          {statusMessage.text}
        </p>
      )}

      {visibleRooms.length > 0 && (
        <div class="lobby-joined-rooms">
          <h5>Joined rooms</h5>
          <ul class="joined-room-list">
            {visibleRooms.map((room) => (
              <li class="joined-room-item" key={room.roomId}>
                <div class="joined-room-text">
                  <strong>{room.title || room.roomId}</strong>
                  <code class="room-id-code">{room.roomId}</code>
                  <span class="joined-room-status" data-status={room.status}>
                    {room.status === 'joined'
                      ? 'Joined'
                      : room.status === 'joining'
                        ? 'Joining...'
                        : room.error || 'Join failed'}
                  </span>
                </div>
                <div class="inline-actions">
                  <button
                    type="button"
                    class="button button-small"
                    onClick={() => onOpenRoom(room.roomId)}
                  >
                    Open room
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
