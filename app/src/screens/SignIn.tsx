import { useEffect, useState } from 'preact/hooks';

import { EmptyState, LoadingState } from '../components/States';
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
      <div class="sign-in-panel state-panel">
        <header class="sign-in-panel-header">
          <h3 id="sign-in-heading" class="section-heading">
            Sign in
          </h3>
          <p class="connection-state" data-connection-state={session.connectionState}>
            Connection: {CONNECTION_LABEL[session.connectionState]}
          </p>
        </header>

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
            <h4>Signed in as {session.username}</h4>
            <p>Account status: Signed in</p>
            <p>Connection: {CONNECTION_LABEL[session.connectionState]}</p>
            <p>
              Credential saved:{' '}
              {session.credentialStored
                ? 'Credential saved in Windows Credential Manager'
                : 'Not saved'}
            </p>
            {session.credentialKey && <p class="account-credential-key">{session.credentialKey}</p>}
            <button
              type="button"
              class="button"
              onClick={() => {
                void onSignOut();
              }}
            >
              Sign out
            </button>
          </section>
        ) : (
          <div class="sign-in-body">
            {!username && !hasSavedSession ? (
              <EmptyState
                title="Not signed in"
                description="Sign in with your existing Pokémon Showdown account."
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
                  value={username}
                  disabled={busy}
                  onInput={(event) => setUsername((event.currentTarget as HTMLInputElement).value)}
                />
              </div>
              <div class="form-field">
                <label for="signin-password">Password</label>
                <input
                  id="signin-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  disabled={busy}
                  onInput={(event) => setPassword((event.currentTarget as HTMLInputElement).value)}
                />
              </div>
              <button type="submit" class="button button-primary button-block" disabled={busy}>
                Sign in
              </button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
