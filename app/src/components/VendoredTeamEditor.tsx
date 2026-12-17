import '../polyfills/global';
import { useEffect, useMemo, useRef } from 'preact/hooks';

import { packTeamText } from '../../../coach/src/dex';
import { parseShowdownTeam, serializeShowdownTeam } from '../../../teambuilder/src/teams';
import type { PokemonSet, Team } from '../../../teambuilder/src/types';
import {
  TeamEditor as UpstreamTeamEditor,
  type VendoredTeamEditorHandle,
} from '../../../teambuilder/src/vendor-editor-bridge';

export interface VendoredTeamEditorProps {
  team: Team;
  readOnly?: boolean;
  onChange?: (sets: PokemonSet[]) => void;
}

function packForServer(team: Team): string {
  const text = team.showdownText || serializeShowdownTeam(team.sets);
  try {
    return packTeamText(text);
  } catch {
    return packTeamText(serializeShowdownTeam(team.sets));
  }
}

/**
 * Wrapper around the vendored, unmodified official Showdown `TeamEditor` component
 * (smogon/pokemon-showdown-client commit 1926a241...). Converts between the app's Team/
 * PokemonSet model and the upstream packed-team model, and keeps edits in two-way sync with the
 * surrounding ShowdownEnhanced team editor (Monotype shared type, pickers, validation, drafts).
 */
export function VendoredTeamEditor({ team, readOnly = false, onChange }: VendoredTeamEditorProps) {
  const editorRef = useRef<VendoredTeamEditorHandle | null>(null);
  const lastSyncedTextRef = useRef<string | null>(null);

  const upstreamTeam = useMemo(
    () => ({
      key: team.id,
      name: team.name,
      format: 'gen9monotype',
      packedTeam: packForServer(team),
      isBox: false,
    }),
    // Recreate only when switching teams; edits are synced through the editor handle below.
    [team.id],
  );

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = team.showdownText || serializeShowdownTeam(team.sets);
    if (lastSyncedTextRef.current === text) return;
    const packed = packForServer(team);
    if (upstreamTeam.packedTeam !== packed) {
      upstreamTeam.packedTeam = packed;
      editor.updateTeam(Boolean(readOnly));
      const maybeUpdate = editor as unknown as { update?: () => void };
      maybeUpdate.update?.();
    }
    lastSyncedTextRef.current = text;
  }, [team.showdownText, team.sets, readOnly, upstreamTeam]);

  const handleChange = () => {
    const editor = editorRef.current;
    if (!editor || readOnly) return;
    try {
      const sets = parseShowdownTeam(editor.export());
      lastSyncedTextRef.current = serializeShowdownTeam(sets);
      onChange?.(sets);
    } catch {
      // Malformed intermediate editor text is ignored until it becomes valid Showdown text.
    }
  };

  return (
    <div
      class={`vendored-team-editor${readOnly ? ' vendored-team-editor-locked' : ''}`}
      data-vendored-editor="true"
      role="group"
      aria-label="Official Showdown team editor"
      aria-disabled={readOnly || undefined}
    >
      <UpstreamTeamEditor
        team={upstreamTeam}
        width={900}
        readOnly={readOnly}
        onChange={handleChange}
        editorRef={(editor) => {
          editorRef.current = editor;
        }}
      />
    </div>
  );
}
