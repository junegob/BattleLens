import { useEffect, useRef, useState } from 'preact/hooks';

import { tauriUpdateService, type AvailableUpdate, type UpdateService } from '../state/updater';

type Phase = 'idle' | 'checking' | 'up-to-date' | 'available' | 'installing' | 'ready' | 'error';

export interface UpdatesPanelProps {
  clientVersion: string;
  updateService?: UpdateService;
}

export function formatByteCount(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatReleaseDate(isoDate: string | null): string | null {
  if (!isoDate) return null;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function friendlyError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (message === 'updates_unavailable') {
    return 'In-app updates are available in the installed desktop app.';
  }
  return fallback;
}

export function UpdatesPanel({
  clientVersion,
  updateService = tauriUpdateService,
}: UpdatesPanelProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [contentLength, setContentLength] = useState<number | null>(null);
  const [installFinished, setInstallFinished] = useState(false);
  const updateRef = useRef<AvailableUpdate | null>(null);

  const discardCurrentUpdate = () => {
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

  const checkForUpdates = async (): Promise<void> => {
    discardCurrentUpdate();
    setPhase('checking');
    setUpdate(null);
    setMessage(null);
    setDownloadedBytes(0);
    setContentLength(null);
    setInstallFinished(false);
    try {
      const found = await updateService.check();
      if (!found) {
        setPhase('up-to-date');
        return;
      }
      updateRef.current = found;
      setUpdate(found);
      setPhase('available');
    } catch (error) {
      setPhase('error');
      setMessage(
        friendlyError(error, 'Could not check for updates. Check your connection and try again.'),
      );
    }
  };

  const installUpdate = async (): Promise<void> => {
    if (!update) return;
    setPhase('installing');
    setMessage(null);
    setDownloadedBytes(0);
    setContentLength(null);
    try {
      await update.downloadAndInstall((progress) => {
        setDownloadedBytes(progress.downloadedBytes);
        setContentLength(progress.contentLength);
      });
      updateRef.current = null;
      void update.close().catch(() => {});
      setInstallFinished(true);
      setPhase('ready');
    } catch (error) {
      setPhase('error');
      setMessage(
        friendlyError(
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
      setPhase('error');
      setMessage(friendlyError(error, 'Could not restart Battle Lens. Close and reopen the app.'));
    }
  };

  const busy = phase === 'checking' || phase === 'installing';
  const releaseDate = update ? formatReleaseDate(update.date) : null;
  const percent =
    contentLength && contentLength > 0
      ? Math.min(100, Math.round((downloadedBytes / contentLength) * 100))
      : null;

  return (
    <section class="settings-panel updates-panel" aria-labelledby="updates-heading">
      <h4 id="updates-heading">Updates</h4>
      <p class="picker-note">
        Check GitHub Releases for a newer signed version of Battle Lens. Updates are only downloaded
        and installed when you choose to install them.
      </p>
      <p class="updates-installed">
        Installed version: <strong data-field="updates-client-version">{clientVersion}</strong>
      </p>

      {phase === 'up-to-date' && (
        <p class="settings-saved" role="status" aria-live="polite">
          Battle Lens {clientVersion} is up to date.
        </p>
      )}

      {phase === 'available' && update && (
        <div class="updates-available" role="status" aria-live="polite">
          <p>
            <strong>Version {update.version} is available.</strong>
            {releaseDate && <> Released {releaseDate}.</>}
          </p>
          {update.body && update.body.trim().length > 0 && (
            <div class="updates-notes">
              <h5>Release notes</h5>
              <p>{update.body}</p>
            </div>
          )}
        </div>
      )}

      {phase === 'installing' && (
        <div class="updates-progress" role="status" aria-live="polite">
          <p>
            Downloading and installing version {update?.version ?? 'update'}.
            {percent !== null && <> {percent}%</>}
          </p>
          <progress
            max={contentLength && contentLength > 0 ? contentLength : undefined}
            value={contentLength && contentLength > 0 ? downloadedBytes : undefined}
            aria-label="Update download progress"
          >
            {percent !== null ? `${percent}%` : undefined}
          </progress>
          {downloadedBytes > 0 && (
            <p class="picker-note">
              Downloaded {formatByteCount(downloadedBytes)}
              {contentLength ? ` of ${formatByteCount(contentLength)}` : ''}
            </p>
          )}
        </div>
      )}

      {phase === 'ready' && (
        <p class="settings-saved" role="status" aria-live="polite">
          {installFinished
            ? `Update ${update?.version ?? ''} finished installing. Restart Battle Lens to use it.`
            : 'Restart Battle Lens to use the new version.'}
        </p>
      )}

      {phase === 'error' && message && (
        <p class="field-error" role="alert">
          {message}
        </p>
      )}

      <div class="inline-actions updates-actions">
        <button
          type="button"
          class="button"
          disabled={busy || phase === 'ready'}
          onClick={() => void checkForUpdates()}
        >
          {phase === 'checking' ? 'Checking...' : 'Check for updates'}
        </button>
        {phase === 'available' && update && (
          <button type="button" class="button button-primary" onClick={() => void installUpdate()}>
            Download and install v{update.version}
          </button>
        )}
        {phase === 'ready' && (
          <button type="button" class="button button-primary" onClick={() => void restartApp()}>
            Restart now
          </button>
        )}
      </div>
    </section>
  );
}
