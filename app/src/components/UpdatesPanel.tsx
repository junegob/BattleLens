import type { ComponentChildren } from 'preact';

import { tauriUpdateService, type UpdateService } from '../state/updater';
import { useUpdateManager, type UpdateManager } from '../state/update-manager';

type ReleaseNoteTone = 'feature' | 'fix' | 'neutral';

interface ReleaseNoteBlock {
  kind: 'list' | 'paragraph';
  items?: string[];
  text?: string;
}

interface ReleaseNoteSection {
  heading: string | null;
  tone: ReleaseNoteTone;
  blocks: ReleaseNoteBlock[];
}

function releaseNoteTone(heading: string): ReleaseNoteTone {
  const normalized = heading.toLowerCase();
  if (/\bfix(?:es|ed)?\b|bug/.test(normalized)) return 'fix';
  if (/\b(?:features?|added|new)\b/.test(normalized)) return 'feature';
  return 'neutral';
}

function parseReleaseNotes(body: string): ReleaseNoteSection[] {
  const sections: ReleaseNoteSection[] = [];
  let current: ReleaseNoteSection = { heading: null, tone: 'neutral', blocks: [] };
  const pushCurrent = () => {
    if (current.heading !== null || current.blocks.length > 0) sections.push(current);
  };
  for (const rawLine of body.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line || /^-{3,}$/.test(line)) continue;
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      pushCurrent();
      const text = heading[1]!.trim();
      current = { heading: text, tone: releaseNoteTone(text), blocks: [] };
      continue;
    }
    const listItem = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
    if (listItem) {
      const text = listItem[1]!.trim();
      const last = current.blocks[current.blocks.length - 1];
      if (last?.kind === 'list' && last.items) last.items.push(text);
      else current.blocks.push({ kind: 'list', items: [text] });
      continue;
    }
    const last = current.blocks[current.blocks.length - 1];
    if (last?.kind === 'paragraph' && last.text) last.text = `${last.text} ${line}`;
    else current.blocks.push({ kind: 'paragraph', text: line });
  }
  pushCurrent();
  return sections;
}

function renderReleaseNoteInline(text: string): ComponentChildren {
  const parts: ComponentChildren[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) parts.push(text.slice(cursor, match.index));
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={`note-strong-${index}`}>{token.slice(2, -2)}</strong>);
    } else {
      parts.push(
        <code class="release-note-code" key={`note-code-${index}`}>
          {token.slice(1, -1)}
        </code>,
      );
    }
    cursor = match.index + token.length;
    index += 1;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

function ReleaseNotes({ body }: { body: string }) {
  const sections = parseReleaseNotes(body);
  if (sections.length === 0) return null;
  return (
    <div class="release-notes">
      {sections.map((section, sectionIndex) => (
        <section
          class="release-notes-section"
          data-tone={section.tone}
          key={`release-note-section-${sectionIndex}`}
        >
          {section.heading && (
            <h6 class={`release-note-heading is-${section.tone}`}>
              {renderReleaseNoteInline(section.heading)}
            </h6>
          )}
          {section.blocks.map((block, blockIndex) =>
            block.kind === 'list' ? (
              <ul class="release-notes-list" key={`release-note-list-${blockIndex}`}>
                {(block.items ?? []).map((item, itemIndex) => (
                  <li key={`release-note-item-${itemIndex}`}>{renderReleaseNoteInline(item)}</li>
                ))}
              </ul>
            ) : (
              <p class="release-notes-paragraph" key={`release-note-paragraph-${blockIndex}`}>
                {renderReleaseNoteInline(block.text ?? '')}
              </p>
            ),
          )}
        </section>
      ))}
    </div>
  );
}

export interface UpdatesPanelProps {
  clientVersion: string;
  updateService?: UpdateService;
  /** Shared manager owned by the app shell so automatic checks flag updates in navigation. */
  updateManager?: UpdateManager;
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

export function UpdatesPanel({
  clientVersion,
  updateService = tauriUpdateService,
  updateManager,
}: UpdatesPanelProps) {
  const internalManager = useUpdateManager(updateService);
  const manager = updateManager ?? internalManager;
  const {
    phase,
    update,
    message,
    downloadedBytes,
    contentLength,
    installFinished,
    checkForUpdates,
    installUpdate,
    restartApp,
  } = manager;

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
        Check GitHub Releases for a newer signed version of Battle Lens. Battle Lens also checks at
        startup and every 30 minutes and flags available updates. Updates are only downloaded and
        installed when you choose to install them.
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
              <h5>Changelog</h5>
              <ReleaseNotes body={update.body} />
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
