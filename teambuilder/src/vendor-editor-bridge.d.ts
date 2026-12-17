// Types for the vendored upstream TeamEditor bridge.
import type { ComponentChildren, ComponentType } from 'preact';

export interface VendoredTeamShape {
  key: string;
  name: string;
  format: string;
  packedTeam: string;
  isBox?: boolean;
  iconCache?: unknown;
  folder?: string;
}

export interface VendoredTeamEditorHandle {
  sets: Array<Record<string, unknown>>;
  save(): void;
  export(includeTrailingSpaces?: boolean): string;
  import(value: string): void;
  subscribe(listener: () => void): { unsubscribe(): void };
  updateTeam(readonly: boolean): void;
  setFormat(format: string): void;
}

export interface VendoredTeamEditorProps {
  team: VendoredTeamShape;
  width?: number;
  onChange?: () => void;
  readOnly?: boolean;
  exportOnly?: boolean;
  twoColumns?: boolean;
  children?: ComponentChildren;
  resources?: ComponentChildren;
  editorRef?: (editor: VendoredTeamEditorHandle) => void;
}

export const TeamEditor: ComponentType<VendoredTeamEditorProps>;
