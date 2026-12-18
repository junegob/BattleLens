// In-app update checks through the Tauri updater plugin. Update manifests point at signed
// GitHub Releases artifacts; nothing is downloaded until the user chooses to install.

export interface UpdateProgress {
  downloadedBytes: number;
  contentLength: number | null;
}

export interface AvailableUpdate {
  version: string;
  currentVersion: string;
  date: string | null;
  body: string | null;
  downloadAndInstall(onProgress: (progress: UpdateProgress) => void): Promise<void>;
  close(): Promise<void>;
}

export interface UpdateService {
  check(): Promise<AvailableUpdate | null>;
  relaunch(): Promise<void>;
}

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const candidate = window as unknown as {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };
  return Boolean(candidate.__TAURI_INTERNALS__ || candidate.__TAURI__);
}

export const tauriUpdateService: UpdateService = {
  async check(): Promise<AvailableUpdate | null> {
    if (!isTauriRuntime()) throw new Error('updates_unavailable');
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check({ timeout: 15000 });
    if (!update) return null;
    return {
      version: update.version,
      currentVersion: update.currentVersion,
      date: update.date ?? null,
      body: update.body ?? null,
      async downloadAndInstall(onProgress) {
        let downloadedBytes = 0;
        let contentLength: number | null = null;
        await update.downloadAndInstall((event) => {
          if (event.event === 'Started') {
            contentLength = event.data.contentLength ?? null;
            onProgress({ downloadedBytes: 0, contentLength });
          } else if (event.event === 'Progress') {
            downloadedBytes += event.data.chunkLength;
            onProgress({ downloadedBytes, contentLength });
          } else if (event.event === 'Finished') {
            onProgress({ downloadedBytes, contentLength });
          }
        });
        await update.close().catch(() => {});
      },
      close: () => update.close().catch(() => {}),
    };
  },
  async relaunch(): Promise<void> {
    if (!isTauriRuntime()) throw new Error('updates_unavailable');
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  },
};
