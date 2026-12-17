// Tauri close-requested guard (T068, FR-037, contracts/desktop-ipc.md App lifecycle).
// When any Team.draft is true the window close is vetoed and the user is prompted; drafts remain
// persisted on disk so a confirmed close can restore them on the next launch.

export interface CloseRequestedEventLike {
  preventDefault(): void;
}

export type CloseCallback = (
  event: CloseRequestedEventLike,
  confirmOverride?: (message: string) => boolean,
  destroyOverride?: () => void | Promise<void>,
) => void;

export interface CloseGuardOptions {
  /** Registers the Tauri/window close-requested listener and returns an unlisten function. */
  handler: (callback: CloseCallback) => (() => void) | Promise<() => void>;
  /** Returns the currently loaded teams (or their draft flags). */
  getTeams: () => ReadonlyArray<{ draft?: boolean }>;
  confirm?: (message: string) => boolean;
  destroy?: () => void | Promise<void>;
}

export function shouldVetoClose(teams: ReadonlyArray<{ draft?: boolean }>): boolean {
  return teams.some((team) => team.draft === true);
}

export const DRAFT_CLOSE_PROMPT =
  'You have unsaved team draft changes. Your draft is saved locally and will be restored next time. Close the app anyway?';

export async function installCloseRequestedGuard(options: CloseGuardOptions): Promise<() => void> {
  const unlisten = await options.handler((event, confirmOverride, destroyOverride) => {
    if (!shouldVetoClose(options.getTeams())) return;
    event.preventDefault();
    const confirmFn =
      confirmOverride ??
      options.confirm ??
      ((message: string) =>
        typeof globalThis.confirm === 'function' ? globalThis.confirm(message) : false);
    const destroyFn = destroyOverride ?? options.destroy;
    const confirmed = confirmFn(DRAFT_CLOSE_PROMPT);
    if (confirmed && destroyFn) {
      void Promise.resolve(destroyFn()).catch(() => {});
    }
  });
  return typeof unlisten === 'function' ? unlisten : () => {};
}
