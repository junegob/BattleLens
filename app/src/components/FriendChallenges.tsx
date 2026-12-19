import { useState } from 'preact/hooks';

import { formatLabel } from '../../../coach/src/dex';
import type { AdvertisedFormat } from '../../../coach/src/protocol/stream';
import { copyTextToClipboard } from '../state/clipboard';
import { resolveFormatInfo } from '../state/format-options';
import {
  buildChallengeShareLink,
  type IncomingChallenge,
  type OutgoingChallenge,
} from '../state/challenges';
import type { RecentPlayer } from '../state/recent-players';
import { Icon } from './Icon';
import type { RoomActionResult } from './LobbyRooms';

export interface FriendChallengesProps {
  incoming: readonly IncomingChallenge[];
  outgoing: OutgoingChallenge | null;
  advertisedFormats?: readonly AdvertisedFormat[];
  formatName: string;
  challengeable: boolean;
  formatAvailable: boolean;
  isRandomFormat: boolean;
  selectedTeamName: string | null;
  teamReady: boolean;
  connected: boolean;
  blocked: boolean;
  selfUsername?: string;
  pendingChallengeTarget?: string | null;
  serverError?: string | null;
  recentPlayers?: readonly RecentPlayer[];
  onRemoveRecentPlayer?: (userId: string) => Promise<void> | void;
  onToggleFavoriteRecentPlayer?: (userId: string, favorite: boolean) => Promise<void> | void;
  onChallenge: (username: string) => Promise<RoomActionResult>;
  onAccept: (from: string) => Promise<RoomActionResult>;
  onReject: (from: string) => Promise<RoomActionResult>;
  onCancel: () => Promise<RoomActionResult>;
}

type Feedback = { kind: 'ok' | 'error'; text: string };

export function FriendChallenges({
  incoming,
  outgoing,
  advertisedFormats = [],
  formatName,
  challengeable,
  formatAvailable,
  isRandomFormat,
  selectedTeamName,
  teamReady,
  connected,
  blocked,
  selfUsername = '',
  pendingChallengeTarget = null,
  serverError = null,
  recentPlayers = [],
  onRemoveRecentPlayer,
  onToggleFavoriteRecentPlayer,
  onChallenge,
  onAccept,
  onReject,
  onCancel,
}: FriendChallengesProps) {
  const [username, setUsername] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const canAct = connected && !blocked;
  const formatDisplay = (id: string): string =>
    resolveFormatInfo(id, advertisedFormats)?.label ?? formatLabel(id);

  const challengeIssue = !connected
    ? 'Sign in and connect to challenge a player.'
    : blocked
      ? 'Challenges are unavailable while moderation restrictions apply.'
      : !formatAvailable || !challengeable
        ? `${formatName} is not challengeable on this server.`
        : outgoing
          ? 'Cancel your pending challenge before challenging another player.'
          : !isRandomFormat && !teamReady
            ? `Select a server-validated team for ${formatName} before challenging.`
            : null;

  const displayedFeedback = serverError ? { kind: 'error' as const, text: serverError } : feedback;

  const submitChallenge = async (rawTarget?: string) => {
    if (busy) return;
    if (challengeIssue) {
      setFeedback({ kind: 'error', text: challengeIssue });
      return;
    }
    const target = (rawTarget ?? username).trim();
    if (!target) {
      setFeedback({ kind: 'error', text: 'Enter a Showdown username to challenge.' });
      return;
    }
    setBusy('challenge');
    setFeedback(null);
    try {
      const result = await onChallenge(target);
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not send the challenge.' });
      } else {
        setFeedback({ kind: 'ok', text: `Challenge request sent to ${target}.` });
        if (rawTarget === undefined) setUsername('');
      }
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not send the challenge.',
      });
    } finally {
      setBusy(null);
    }
  };

  const copyChallengeLink = async () => {
    const target = selfUsername.trim();
    if (!target) {
      setFeedback({ kind: 'error', text: 'Sign in before copying your challenge link.' });
      return;
    }
    let link: string;
    try {
      link = buildChallengeShareLink(target);
    } catch {
      setFeedback({ kind: 'error', text: 'Could not create your challenge link.' });
      return;
    }
    const copied = await copyTextToClipboard(link);
    setFeedback(
      copied
        ? { kind: 'ok', text: 'Copied challenge link.' }
        : {
            kind: 'error',
            text: 'Could not copy challenge link. Copy it manually instead.',
          },
    );
  };

  const removeRecent = async (userId: string, name: string) => {
    if (!onRemoveRecentPlayer || busy) return;
    setBusy(`remove:${userId}`);
    setFeedback(null);
    try {
      await onRemoveRecentPlayer(userId);
    } catch {
      setFeedback({ kind: 'error', text: `Could not remove ${name} from recent opponents.` });
    } finally {
      setBusy(null);
    }
  };

  const favoriteRecent = async (userId: string, name: string, favorite: boolean) => {
    if (!onToggleFavoriteRecentPlayer || busy) return;
    setBusy(`favorite:${userId}`);
    setFeedback(null);
    try {
      await onToggleFavoriteRecentPlayer(userId, favorite);
    } catch {
      setFeedback({
        kind: 'error',
        text: `Could not update favorite opponents for ${name}.`,
      });
    } finally {
      setBusy(null);
    }
  };

  const orderedRecentPlayers = [
    ...recentPlayers.filter((player) => player.favorite),
    ...recentPlayers.filter((player) => !player.favorite),
  ];

  const respond = async (
    kind: 'accept' | 'reject' | 'cancel',
    from: string,
    action: () => Promise<RoomActionResult>,
  ) => {
    if (busy) return;
    if (!canAct) {
      setFeedback({ kind: 'error', text: 'Sign in and connect to respond to challenges.' });
      return;
    }
    setBusy(`${kind}:${from}`);
    setFeedback(null);
    try {
      const result = await action();
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error ?? 'Could not update the challenge.' });
      } else if (kind === 'accept') {
        setFeedback({ kind: 'ok', text: 'Challenge accepted. Starting battle...' });
      } else if (kind === 'reject') {
        setFeedback({ kind: 'ok', text: 'Challenge rejected.' });
      }
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not update the challenge.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section class="state-panel lobby-challenges" aria-labelledby="lobby-challenges-heading">
      <header class="lobby-rooms-header">
        <div>
          <h4 id="lobby-challenges-heading">Play a friend</h4>
          <p class="lobby-rooms-subtitle">
            Challenge an online Showdown player using your selected Lobby format and team.
          </p>
        </div>
      </header>

      {pendingChallengeTarget && (
        <div class="challenge-pending-link" role="status" aria-live="polite">
          <p>
            Challenge link ready: challenge <strong>{pendingChallengeTarget}</strong>. Sign in and
            connect to send it automatically.
          </p>
        </div>
      )}

      <div class="challenge-share-row">
        <p class="field-hint">
          Share your one-click link. Another Battle Lens player can open it to challenge you using
          their selected Lobby format and team.
        </p>
        <button
          type="button"
          class="button button-small"
          disabled={!selfUsername.trim()}
          aria-label="Copy challenge link"
          title="Copy your Battle Lens challenge link"
          onClick={() => void copyChallengeLink()}
        >
          <Icon name="copy" class="button-icon" /> Copy link
        </button>
      </div>

      {incoming.length > 0 && (
        <div class="challenge-incoming" aria-label="Incoming challenges">
          <h5>Incoming challenges</h5>
          <ul class="challenge-list">
            {incoming.map((challenge) => (
              <li
                class="challenge-item"
                key={`${challenge.from}:${challenge.format}`}
                data-from={challenge.from}
                data-format={challenge.format}
              >
                <p class="challenge-text">
                  <strong>{challenge.fromName}</strong> challenged you to{' '}
                  <strong>{formatDisplay(challenge.format)}</strong>.
                </p>
                <div class="inline-actions">
                  <button
                    type="button"
                    class="button button-small button-primary"
                    disabled={!canAct || busy !== null}
                    onClick={() =>
                      void respond('accept', challenge.from, () => onAccept(challenge.from))
                    }
                  >
                    Accept challenge
                  </button>
                  <button
                    type="button"
                    class="button button-small"
                    disabled={!canAct || busy !== null}
                    onClick={() =>
                      void respond('reject', challenge.from, () => onReject(challenge.from))
                    }
                  >
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {outgoing && (
        <div class="challenge-outgoing" role="status" aria-live="polite">
          <p class="challenge-text">
            Challenge sent to <strong>{outgoing.toName}</strong> for{' '}
            <strong>{formatDisplay(outgoing.format)}</strong>. Waiting for a response.
          </p>
          <button
            type="button"
            class="button button-small"
            disabled={!canAct || busy !== null}
            onClick={() => void respond('cancel', outgoing.to, onCancel)}
          >
            Cancel challenge
          </button>
        </div>
      )}

      <div class="challenge-recent" aria-label="Recent opponents">
        <h5>Recent opponents</h5>
        {recentPlayers.length === 0 ? (
          <p class="field-hint">
            Players you challenge or who challenge you will appear here for quick rematches.
          </p>
        ) : (
          <ul class="recent-player-list">
            {orderedRecentPlayers.map((player) => (
              <li
                class={`recent-player-item${player.favorite ? ' is-favorite' : ''}`}
                key={player.userId}
                data-user-id={player.userId}
                data-favorite={player.favorite ? 'true' : 'false'}
              >
                <span class="recent-player-name-group">
                  {onToggleFavoriteRecentPlayer && (
                    <button
                      type="button"
                      class={`format-picker-star recent-player-star${player.favorite ? ' is-favorite' : ''}`}
                      aria-label={
                        player.favorite
                          ? `Remove ${player.name} from favorite opponents`
                          : `Add ${player.name} to favorite opponents`
                      }
                      aria-pressed={player.favorite}
                      title={player.favorite ? 'Remove from favorites' : 'Add to favorites'}
                      disabled={busy !== null}
                      onClick={() =>
                        void favoriteRecent(player.userId, player.name, !player.favorite)
                      }
                    >
                      <Icon name="star" class="format-picker-star-icon" />
                    </button>
                  )}
                  <span class="recent-player-name">{player.name}</span>
                </span>
                <div class="inline-actions">
                  <button
                    type="button"
                    class="button button-small"
                    aria-label={`Challenge ${player.name}`}
                    disabled={!canAct || busy !== null || Boolean(challengeIssue)}
                    onClick={() => void submitChallenge(player.name)}
                  >
                    Challenge
                  </button>
                  {onRemoveRecentPlayer && (
                    <button
                      type="button"
                      class="button button-small"
                      aria-label={`Remove ${player.name} from recent opponents`}
                      disabled={busy !== null}
                      onClick={() => void removeRecent(player.userId, player.name)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div class="lobby-room-form">
        <label class="field-label" for="lobby-challenge-user">
          Challenge a Showdown player
        </label>
        <p class="challenge-context">
          Using <strong>{formatName}</strong>
          {isRandomFormat
            ? ' with a random team.'
            : selectedTeamName
              ? ` with ${selectedTeamName}.`
              : '.'}
        </p>
        <div class="lobby-room-invite-row">
          <input
            id="lobby-challenge-user"
            class="text-input"
            type="text"
            value={username}
            placeholder="Online Showdown username"
            autocomplete="off"
            spellcheck={false}
            aria-describedby="lobby-challenge-hint"
            onInput={(event) => {
              setUsername(event.currentTarget.value);
              if (feedback) setFeedback(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submitChallenge();
              }
            }}
          />
          <button
            type="button"
            class="button button-primary"
            disabled={!canAct || busy !== null || Boolean(challengeIssue) || !username.trim()}
            onClick={() => void submitChallenge()}
          >
            Challenge player
          </button>
        </div>
        <p id="lobby-challenge-hint" class="field-hint">
          {challengeIssue ??
            'Your opponent must be online and accepting challenges. Team formats use your selected server-validated Lobby team; random formats need no team.'}
        </p>
      </div>

      {displayedFeedback && (
        <p
          class={`lobby-room-feedback${displayedFeedback.kind === 'error' ? ' is-error' : ''}`}
          role={displayedFeedback.kind === 'error' ? 'alert' : 'status'}
        >
          {displayedFeedback.text}
        </p>
      )}
    </section>
  );
}
