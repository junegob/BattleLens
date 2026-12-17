import type { ComponentChildren } from 'preact';

import { Icon } from './Icon';

export interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading…' }: LoadingStateProps) {
  return (
    <section class="state-panel state-loading" role="status" aria-live="polite">
      <span class="state-indicator spinner" aria-hidden="true" />
      <p>{label}</p>
    </section>
  );
}

export interface EmptyStateProps {
  title?: string;
  description?: string;
  children?: ComponentChildren;
}

export function EmptyState({ title = 'Nothing here yet', description, children }: EmptyStateProps) {
  return (
    <section class="state-panel state-empty">
      <span class="state-empty-icon" aria-hidden="true">
        <Icon name="spark" />
      </span>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {children && <div class="state-empty-actions">{children}</div>}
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
      <span class="state-error-icon" aria-hidden="true">
        <Icon name="alert" />
      </span>
      <div class="state-error-body">
        <h2>{title}</h2>
        <p>{message}</p>
        {onRetry && (
          <button type="button" class="button" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    </section>
  );
}
