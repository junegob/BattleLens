import { Component, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { render } from 'preact';
import './styles/base.css';
import { CoachFeed } from './screens/CoachFeed';
import {
  SCREENS,
  SCREEN_IDS,
  navigation,
  type NavigationState,
  type ScreenId,
} from './state/navigation';

export interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading…' }: LoadingStateProps) {
  return (
    <section class="state-panel state-loading" role="status" aria-live="polite">
      <p class="state-indicator" aria-hidden="true">
        ◌
      </p>
      <p>{label}</p>
    </section>
  );
}

export interface EmptyStateProps {
  title?: string;
  description?: string;
}

export function EmptyState({ title = 'Nothing here yet', description }: EmptyStateProps) {
  return (
    <section class="state-panel state-empty">
      <h2>{title}</h2>
      {description && <p>{description}</p>}
    </section>
  );
}

export interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Something went wrong',
  message = 'An unexpected error occurred. You can try again or return to another screen.',
  onRetry,
}: ErrorStateProps) {
  return (
    <section class="state-panel state-error" role="alert">
      <h2>{title}</h2>
      <p>{message}</p>
      {onRetry && (
        <button type="button" class="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </section>
  );
}

interface ErrorBoundaryProps {
  children: ComponentChildren;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  override componentDidCatch(error: Error): void {
    this.setState({ error });
  }

  override render() {
    if (this.state.error) {
      return (
        <ErrorState
          title="Screen error"
          message="This screen hit an unexpected error. Other parts of the app remain available."
          onRetry={() => this.setState({ error: null })}
        />
      );
    }
    return this.props.children;
  }
}

function useNavigationState(): NavigationState {
  const [state, setState] = useState<NavigationState>(() => navigation.get());
  useEffect(() => navigation.subscribe(setState), []);
  return state;
}

function ScreenPlaceholder({ screen }: { screen: ScreenId }) {
  const meta = SCREENS[screen];
  if (screen === 'coach-feed') {
    return (
      <article class="screen-panel" aria-labelledby={`screen-title-${screen}`}>
        <h2 id={`screen-title-${screen}`}>{meta.label}</h2>
        <p>{meta.description}</p>
        <CoachFeed cards={[]} />
      </article>
    );
  }
  return (
    <article class="screen-panel" aria-labelledby={`screen-title-${screen}`}>
      <h2 id={`screen-title-${screen}`}>{meta.label}</h2>
      <p>{meta.description}</p>
      <EmptyState
        title="No content loaded"
        description="This screen will show its data once the related workflow is available."
      />
    </article>
  );
}

export function AppShell() {
  const state = useNavigationState();
  const meta = SCREENS[state.screen];
  return (
    <div class="app-shell">
      <header class="app-header">
        <div class="brand">
          <h1>ShowdownEnhanced</h1>
          <p class="brand-tagline">Monotype learning client</p>
        </div>
        <nav class="app-nav" aria-label="Screens">
          <ul class="nav-list">
            {SCREEN_IDS.map((screen) => {
              const screenMeta = SCREENS[screen];
              const active = state.screen === screen;
              return (
                <li key={screen}>
                  <button
                    type="button"
                    class={`nav-button${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navigation.navigate(screen)}
                  >
                    {screenMeta.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      <main class="app-main" id="main-content" tabIndex={-1}>
        <ErrorBoundary>
          <header class="screen-header">
            <h2>{meta.label}</h2>
            <p>{meta.description}</p>
          </header>
          <ScreenPlaceholder screen={state.screen} />
        </ErrorBoundary>
      </main>
    </div>
  );
}

export function App() {
  return <AppShell />;
}

const root = typeof document !== 'undefined' ? document.getElementById('app') : null;
if (root) {
  render(<App />, root);
}
