// Update state manager shared by the app shell (automatic checks) and the Updates panel.
//
// Automatic checks only read the signed update manifest and flag an available version. Nothing is
// downloaded or installed until the user explicitly chooses to install it.

import { useEffect, useRef, useState } from 'preact/hooks';

import { tauriUpdateService, type AvailableUpdate, type UpdateService } from './updater';

export const AUTOMATIC_UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

export type UpdatePhase =
  'idle' | 'checking' | 'up-to-date' | 'available' | 'installing' | 'ready' | 'error';

export interface UpdateManager {
  phase: UpdatePhase;
  update: AvailableUpdate | null;
  message: string | null;
  downloadedBytes: number;
  contentLength: number | null;
  installFinished: boolean;
  checkForUpdates(): Promise<void>;
  installUpdate(): Promise<void>;
  restartApp(): Promise<void>;
}

export interface UseUpdateManagerOptions {
  /** Defaults to false so standalone panel use only checks when the user asks. */
  automaticChecks?: boolean;
  automaticCheckIntervalMs?: number;
}

export function friendlyUpdateError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (message === 'updates_unavailable') {
    return 'In-app updates are available in the installed desktop app.';
  }
  return fallback;
}

export function useUpdateManager(
  updateService: UpdateService = tauriUpdateService,
  options: UseUpdateManagerOptions = {},
): UpdateManager {
  const { automaticChecks = false, automaticCheckIntervalMs = AUTOMATIC_UPDATE_CHECK_INTERVAL_MS } =
    options;
  const [phase, setPhase] = useState<UpdatePhase>('idle');
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [contentLength, setContentLength] = useState<number | null>(null);
  const [installFinished, setInstallFinished] = useState(false);
  const updateRef = useRef<AvailableUpdate | null>(null);
  const phaseRef = useRef<UpdatePhase>('idle');

  const setPhaseSafe = (next: UpdatePhase): void => {
    phaseRef.current = next;
    setPhase(next);
  };

  const discardCurrentUpdate = (): void => {
    const current = updateRef.current;
    updateRef.current = null;
    if (current) void current.close().catch(() => {});
  };

  useEffect(
    () => () => {
      const current = updateRef.current;
      updateRef.current = null;
      if (current) void current.close().catch(() => {});
    },
    [],
  );

  useEffect(() => {
    if (!automaticChecks) return;
    let disposed = false;
    let running = false;

    const runAutomaticCheck = async (): Promise<void> => {
      if (running) return;
      const currentPhase = phaseRef.current;
      if (
        currentPhase === 'checking' ||
        currentPhase === 'installing' ||
        currentPhase === 'ready'
      ) {
        return;
      }
      running = true;
      try {
        const found = await updateService.check();
        if (disposed) {
          if (found) void found.close().catch(() => {});
          return;
        }
        if (!found) return;
        const phaseNow = phaseRef.current;
        if (phaseNow === 'checking' || phaseNow === 'installing' || phaseNow === 'ready') {
          void found.close().catch(() => {});
          return;
        }
        if (phaseNow === 'available' && updateRef.current) {
          if (found === updateRef.current) return;
          if (found.version === updateRef.current.version) {
            void found.close().catch(() => {});
            return;
          }
        }
        discardCurrentUpdate();
        updateRef.current = found;
        setUpdate(found);
        setMessage(null);
        setDownloadedBytes(0);
        setContentLength(null);
        setInstallFinished(false);
        setPhaseSafe('available');
      } catch {
        // Automatic checks are silent; manual checks surface errors in the Updates panel.
      } finally {
        running = false;
      }
    };

    void runAutomaticCheck();
    const timer = setInterval(() => {
      void runAutomaticCheck();
    }, automaticCheckIntervalMs);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [updateService, automaticChecks, automaticCheckIntervalMs]);

  const checkForUpdates = async (): Promise<void> => {
    discardCurrentUpdate();
    setPhaseSafe('checking');
    setUpdate(null);
    setMessage(null);
    setDownloadedBytes(0);
    setContentLength(null);
    setInstallFinished(false);
    try {
      const found = await updateService.check();
      if (!found) {
        setPhaseSafe('up-to-date');
        return;
      }
      updateRef.current = found;
      setUpdate(found);
      setPhaseSafe('available');
    } catch (error) {
      setPhaseSafe('error');
      setMessage(
        friendlyUpdateError(
          error,
          'Could not check for updates. Check your connection and try again.',
        ),
      );
    }
  };

  const installUpdate = async (): Promise<void> => {
    const current = updateRef.current;
    if (!current) return;
    setPhaseSafe('installing');
    setMessage(null);
    setDownloadedBytes(0);
    setContentLength(null);
    try {
      await current.downloadAndInstall((progress) => {
        setDownloadedBytes(progress.downloadedBytes);
        setContentLength(progress.contentLength);
      });
      updateRef.current = null;
      void current.close().catch(() => {});
      setInstallFinished(true);
      setPhaseSafe('ready');
    } catch (error) {
      setPhaseSafe('error');
      setMessage(
        friendlyUpdateError(
          error,
          'Could not download or install the update. Check your connection and try again.',
        ),
      );
    }
  };

  const restartApp = async (): Promise<void> => {
    try {
      await updateService.relaunch();
    } catch (error) {
      setPhaseSafe('error');
      setMessage(
        friendlyUpdateError(error, 'Could not restart Battle Lens. Close and reopen the app.'),
      );
    }
  };

  return {
    phase,
    update,
    message,
    downloadedBytes,
    contentLength,
    installFinished,
    checkForUpdates,
    installUpdate,
    restartApp,
  };
}
