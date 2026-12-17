import { useEffect, useState } from 'preact/hooks';

import { EmptyState, LoadingState } from '../components/States';
import { Icon } from '../components/Icon';
import type { AccountSession } from '../state/session';

export interface SignInProps {
  session: AccountSession;
  loading?: boolean;
  error?: string | null;
  onSignIn: (username: string, password: string) => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
  onReconnect?: () => Promise<void> | void;
}

const CONNECTION_LABEL: Record<AccountSession['connectionState'], string> = {
  connected: '● Connected',
  reconnecting: '◌ Reconnecting…',
  disconnected: '○ Disconnected',
};

const CONNECTION_TEXT: Record<AccountSession['connectionState'], string> = {
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
  disconnected: 'Disconnected',
};

/**
 * SignIn screen (FR-001-FR-003, FR-044): username/password entry, plain-language errors without
 * echoing the password, saved-session controls, and loading/empty/error/populated states.
 */
export function SignIn({
  session,
  loading = false,
  error = null,
  onSignIn,
  onSignOut,
  onReconnect,
}: SignInProps) {
  const [username, setUsername] = useState(session.username);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setUsername(session.username);
  }, [session.username]);

  const message = error ?? localError ?? session.lastError;
  const isConnected = session.connectionState === 'connected' && Boolean(session.username);
  const hasSavedSession = Boolean(session.username) && session.credentialStored;
  const moderationBlocked = session.moderationBlocked;

  const handleSubmit = async (event: Event) => {
    event.preventDefault();
    if (moderationBlocked) return;
    const enteredUsername = username.trim();
    const enteredPassword = password;
    setPassword('');
    setLocalError(null);
    setSubmitting(true);
    try {
      await onSignIn(enteredUsername, enteredPassword);
    } catch (err) {
      setLocalError(
        err instanceof Error && /blocked/i.test(err.message)
          ? 'Sign-in is blocked while a moderation restriction is active. Sign out to clear the saved session.'
          : 'Sign-in could not start. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const busy = loading || submitting || moderationBlocked;

  return (
    <section class="screen-section sign-in-screen" aria-labelledby="sign-in-heading">
      <div class="sign-in-layout">
        <aside class="sign-in-hero" aria-label="About ShowdownEnhanced">
          <p class="eyebrow">Gen 9 Monotype</p>
          <h2 class="hero-title">Learn Monotype with a coach that only looks back.</h2>
          <p class="hero-lead">
            ShowdownEnhanced connects directly to Pokémon Showdown so you can build a team, queue
            for Gen 9 Monotype, and review what happened after each turn.
          </p>
          <ul class="feature-list">
            <li class="feature-item">
              <span class="feature-icon" aria-hidden="true">
                <Icon name="shield" />
              </span>
              <div>
                <strong>Server-checked teams</strong>
                <p>Only teams accepted by the Showdown validator can enter the queue.</p>
              </div>
            </li>
            <li class="feature-item">
              <span class="feature-icon" aria-hidden="true">
                <Icon name="coach" />
              </span>
              <div>
                <strong>Retrospective coach</strong>
                <p>
                  Deterministic explanations of events that already happened. No advice,
                  predictions, or hidden information.
                </p>
              </div>
            </li>
            <li class="feature-item">
              <span class="feature-icon" aria-hidden="true">
                <Icon name="study" />
              </span>
              <div>
                <strong>Offline study and history</strong>
                <p>
                  Build teams and revisit saved battles with their logs and explanations, even
                  without a connection.
                </p>
              </div>
            </li>
          </ul>
          <p class="hero-footnote">
            Unofficial, fan-made client. Human-operated controls only — no automation or background
            play.
          </p>
        </aside>

        <div class="sign-in-card state-panel">
          <header class="sign-in-card-header">
            <div>
              <p class="eyebrow">Account</p>
              <h3 id="sign-in-heading" class="section-heading">
                Account and connection
              </h3>
            </div>
            <span
              class="status-pill"
              data-connection-state={session.connectionState}
              aria-hidden="true"
            >
              <span class="status-dot" />
              {CONNECTION_TEXT[session.connectionState]}
            </span>
          </header>
          <p class="connection-state" data-connection-state={session.connectionState}>
            Connection: {CONNECTION_LABEL[session.connectionState]}
          </p>

          {session.conflictNotice && (
            <section
              class="state-panel state-error notice-panel"
              role="alert"
              aria-label="Session conflict"
            >
              <h4>Session conflict</h4>
              <p>{session.conflictNotice}</p>
            </section>
          )}
          {session.moderationNotice && (
            <section
              class="state-panel state-error notice-panel"
              role="alert"
              aria-label="Moderation notice"
            >
              <h4>Moderation notice</h4>
              <p>{session.moderationNotice}</p>
            </section>
          )}

          {busy && <LoadingState label="Signing in…" />}

          {message && (
            <section class="state-panel state-error" role="alert">
              <p>{message}</p>
            </section>
          )}

          {isConnected ? (
            <section class="account-summary state-panel" aria-label="Signed-in account">
              <span class="account-summary-avatar" aria-hidden="true">
                <Icon name="user" />
              </span>
              <div class="account-summary-body">
                <h4>Signed in as {session.username}</h4>
                <p>Account status: Signed in</p>
                <p>Connection: {CONNECTION_LABEL[session.connectionState]}</p>
                <p>
                  Credential saved:{' '}
                  {session.credentialStored
                    ? 'Credential saved in Windows Credential Manager'
                    : 'Not saved'}
                </p>
                {session.credentialKey && (
                  <p class="account-credential-key">{session.credentialKey}</p>
                )}
                <button
                  type="button"
                  class="button"
                  onClick={() => {
                    void onSignOut();
                  }}
                >
                  Sign out
                </button>
              </div>
            </section>
          ) : (
            <div class="sign-in-body">
              {!username && !hasSavedSession ? (
                <EmptyState
                  title="Not signed in"
                  description="No saved session on this device. Sign in with your existing Pokémon Showdown account."
                />
              ) : (
                <section class="state-panel saved-session-panel" aria-label="Saved session">
                  <p>
                    Saved account: {username || session.username}
                    {session.connectionState === 'disconnected' ? ' (disconnected)' : ''}
                  </p>
                  {onReconnect && hasSavedSession && (
                    <button
                      type="button"
                      class="button"
                      disabled={moderationBlocked}
                      onClick={() => {
                        void Promise.resolve(onReconnect()).catch(() => {});
                      }}
                    >
                      Reconnect
                    </button>
                  )}
                  <button
                    type="button"
                    class="button"
                    onClick={() => {
                      void Promise.resolve(onSignOut()).catch(() => {});
                    }}
                  >
                    Sign out
                  </button>
                </section>
              )}

              <form class="sign-in-form" onSubmit={handleSubmit} noValidate>
                <div class="form-field">
                  <label for="signin-username">Username</label>
                  <input
                    id="signin-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    placeholder="Showdown username"
                    value={username}
                    disabled={busy}
                    onInput={(event) =>
                      setUsername((event.currentTarget as HTMLInputElement).value)
                    }
                  />
                </div>
                <div class="form-field">
                  <label for="signin-password">Password</label>
                  <input
                    id="signin-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Showdown password"
                    value={password}
                    disabled={busy}
                    onInput={(event) =>
                      setPassword((event.currentTarget as HTMLInputElement).value)
                    }
                  />
                </div>
                <button type="submit" class="button button-primary button-block" disabled={busy}>
                  Sign in
                </button>
                <p class="form-hint">
                  Sign-in happens once when you submit, and credentials stay in Windows Credential
                  Manager. The app never signs in or reconnects in the background.
                </p>
              </form>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
