// JS bridge to the vendored upstream Showdown TeamEditor component. Keeping the import in a JS
// module avoids typechecking the unmodified upstream TSX source while still bundling it.
export { TeamEditor, TeamEditorState } from '../vendor/battle-team-editor.tsx';
