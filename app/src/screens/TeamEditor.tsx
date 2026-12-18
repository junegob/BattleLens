import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import {
  formatLabel,
  getGameFormat,
  getMove,
  getSpecies,
  isMonotypeFormat,
} from '../../../coach/src/dex';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import {
  MONOTYPE_TYPES,
  getSpeciesTypes,
  isSpeciesEligibleForType,
} from '../../../teambuilder/src/monotype';
import {
  filterMoveNames,
  getLearnableMoves,
  searchItems,
  searchSpecies,
} from '../../../teambuilder/src/pickers';
import {
  MAX_STAT_EVS,
  MAX_TOTAL_EVS,
  STAT_LABELS,
  STAT_ORDER,
  createSetForSpecies,
  getLegalAbilitiesForSpecies,
  getNatureEffect,
  getNatureNames,
  updateEv,
  updateIv,
  updateLevel,
  updateNature,
  validateSetLimits,
} from '../../../teambuilder/src/set-editor';
import { parseShowdownTeam, serializeShowdownTeam } from '../../../teambuilder/src/teams';
import { canQueueWithValidation, validationLabel } from '../../../teambuilder/src/validation';
import type { PokemonSet, Stat, Team, ValidationResult } from '../../../teambuilder/src/types';
import { ItemPickerCard, MovePickerCard, SpeciesPickerCard } from '../components/DexPickerCards';
import { GenderControl } from '../components/GenderControl';
import { Icon } from '../components/Icon';
import { ItemControl } from '../components/ItemControl';
import { MoveCategoryIcon } from '../components/MoveCategoryIcon';
import { NatureControl } from '../components/NatureControl';
import { SearchableSelect, type SearchableSelectOption } from '../components/SearchableSelect';
import { teamFormatOptionsWith } from '../state/format-options';
import { SearchFilterInput } from '../components/SearchFilterInput';
import { TypeSelect } from '../components/TypeSelect';
import { AbilityControl } from '../components/AbilityControl';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeBadge, TypeLabel } from '../components/TypeIcon';
import { TypeMatchupBadges } from '../components/TypeMatchupBadges';
import { TeraTypeSelect } from '../components/TeraTypeSelect';
import { TeamStudy } from './TeamStudy';

export interface TeamEditorProps {
  team: Team | null;
  loading?: boolean;
  error?: string | null;
  editLocked?: boolean;
  lockReason?: string | null;
  additionalFormats?: readonly SearchableSelectOption[];
  favoriteFormatIds?: readonly string[];
  onToggleFavoriteFormat?: (formatId: string) => void;
  onSave?: (team: Team) => void | Promise<void>;
  onDraftChange?: (team: Team) => void | Promise<void>;
  onDiscardDraft?: (teamId: string) => void | Promise<void>;
  onBack?: () => void;
  onDelete?: (teamId: string) => void | Promise<void>;
  onValidateServer?: (team: Team) => Promise<ValidationResult> | ValidationResult;
  onDirtyChange?: (dirty: boolean) => void;
}

const NATURE_NAMES = getNatureNames();
function baseStatsForSpecies(species: string): Record<Stat, number> | null {
  if (!species) return null;
  try {
    const info = getSpecies(species);
    return info.exists ? (info.baseStats as Record<Stat, number>) : null;
  } catch {
    return null;
  }
}

function maxFinalStatFor(stat: Stat, base: number, level: number, isShedinja: boolean): number {
  if (stat === 'hp') {
    if (isShedinja) return 1;
    return Math.floor(((2 * base + 31 + 63) * level) / 100) + level + 10;
  }
  const raw = Math.floor(((2 * base + 31 + 63) * level) / 100) + 5;
  return Math.floor(raw * 1.1);
}

interface StatStops {
  base: number;
  iv: number;
  ev: number;
  final: number;
}

function statStopsFor(
  stat: Stat,
  base: number,
  level: number,
  iv: number,
  ev: number,
  final: number,
): StatStops {
  if (stat === 'hp' && final === 1) {
    return { base: 1, iv: 1, ev: 1, final: 1 };
  }
  const flatBonus = stat === 'hp' ? level + 10 : 5;
  const rawAt = (ivValue: number, evValue: number) =>
    Math.floor(((2 * base + ivValue + Math.floor(evValue / 4)) * level) / 100) + flatBonus;
  return {
    base: rawAt(0, 0),
    iv: rawAt(iv, 0),
    ev: rawAt(iv, ev),
    final: Math.max(0, final),
  };
}

function typesForSpecies(species: string): string[] {
  if (!species) return [];
  try {
    return getSpeciesTypes(species);
  } catch {
    return [];
  }
}

interface MoveDetails {
  type: string;
  category: string;
  power: string;
  accuracy: string;
  pp: string;
  priority: string;
  description: string;
}

function moveDetailsFor(moveName: string): MoveDetails {
  let move: ReturnType<typeof getMove> | null = null;
  try {
    const found = getMove(moveName);
    if (found.exists) move = found;
  } catch {
    move = null;
  }
  return {
    type: move?.type ?? 'Normal',
    category: move?.category ?? '',
    power: move && move.basePower > 0 ? String(move.basePower) : '-',
    accuracy: move ? (typeof move.accuracy === 'number' ? `${move.accuracy}%` : 'Always') : '-',
    pp: move ? String(move.pp) : '-',
    priority: move ? (move.priority > 0 ? `+${move.priority}` : String(move.priority)) : '-',
    description: move?.shortDesc || move?.desc || 'No description available.',
  };
}

function inferSharedType(sets: PokemonSet[], current: string): string {
  if (sets.length === 0) return current;
  const candidates = MONOTYPE_TYPES.filter((type) =>
    sets.every((set) => !set.species || isSpeciesEligibleForType(set.species, type)),
  );
  if (candidates.length === 0) return current;
  if (candidates.includes(current)) return current;
  return candidates[0] ?? current;
}

function cloneTeam(team: Team): Team {
  return JSON.parse(JSON.stringify(team)) as Team;
}

function invoke(action: (() => void | Promise<void>) | undefined): void {
  if (!action) return;
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => {});
    }
  } catch {
    // Screen state keeps errors visible without breaking the editor.
  }
}

export function TeamEditor({
  team,
  loading = false,
  error = null,
  editLocked = false,
  lockReason = null,
  additionalFormats,
  favoriteFormatIds = [],
  onToggleFavoriteFormat,
  onSave,
  onDraftChange,
  onDiscardDraft,
  onBack,
  onDelete,
  onValidateServer,
  onDirtyChange,
}: TeamEditorProps) {
  const formatOptions = useMemo(
    () => teamFormatOptionsWith(additionalFormats),
    [additionalFormats],
  );
  const [draft, setDraft] = useState<Team | null>(() => (team ? cloneTeam(team) : null));
  const [dirty, setDirty] = useState<boolean>(() => Boolean(team?.draft));
  const [restoredNotice, setRestoredNotice] = useState<boolean>(() => Boolean(team?.draft));
  const [selectedSetIndex, setSelectedSetIndex] = useState(0);
  const [itemQuery, setItemQuery] = useState('');
  const [moveQuery, setMoveQuery] = useState('');
  const [itemSearchOpen, setItemSearchOpen] = useState(false);
  const itemSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [moveFocused, setMoveFocused] = useState(false);
  const [moveSearchOpen, setMoveSearchOpen] = useState(false);
  const [moveReplaceIndex, setMoveReplaceIndex] = useState<number | null>(null);
  const moveSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [addPokemonOpen, setAddPokemonOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const evDragCleanupRef = useRef<(() => void) | null>(null);
  const [addSpeciesQuery, setAddSpeciesQuery] = useState('');
  const [addSpeciesFocused, setAddSpeciesFocused] = useState(false);
  const addPokemonInputRef = useRef<HTMLInputElement | null>(null);
  const [importText, setImportText] = useState<string | null>(null);
  const [transferStatus, setTransferStatus] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [setClipboardStatus, setSetClipboardStatus] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [learnableMoves, setLearnableMoves] = useState<string[]>([]);
  const [serverResult, setServerResult] = useState<ValidationResult | null>(() =>
    team && team.validation.source === 'server' && team.validation.verdict !== 'unvalidated'
      ? team.validation
      : null,
  );
  const [serverBusy, setServerBusy] = useState(false);
  const [leavePrompt, setLeavePrompt] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'team' | 'import' | 'analyze'>('team');
  const [nameDraft, setNameDraft] = useState(() => team?.name ?? '');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const loadedTeamIdRef = useRef<string | null>(team?.id ?? null);

  useEffect(() => {
    if (!validationOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setValidationOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [validationOpen]);

  useEffect(
    () => () => {
      dragCleanupRef.current?.();
      evDragCleanupRef.current?.();
    },
    [],
  );

  useEffect(() => {
    if (itemSearchOpen && !editLocked) itemSearchInputRef.current?.focus();
  }, [itemSearchOpen, editLocked]);

  useEffect(() => {
    if (!itemSearchOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setItemSearchOpen(false);
        setItemQuery('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [itemSearchOpen]);

  useEffect(() => {
    if (moveSearchOpen && !editLocked) moveSearchInputRef.current?.focus();
  }, [moveSearchOpen, editLocked]);

  useEffect(() => {
    if (addPokemonOpen && !editLocked) addPokemonInputRef.current?.focus();
  }, [addPokemonOpen, editLocked]);

  useEffect(() => {
    if (!moveSearchOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoveFocused(false);
        setMoveSearchOpen(false);
        setMoveReplaceIndex(null);
        setMoveQuery('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [moveSearchOpen]);

  useEffect(() => {
    if (!addPokemonOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAddPokemonOpen(false);
        setAddSpeciesQuery('');
        setAddSpeciesFocused(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [addPokemonOpen]);

  useEffect(() => {
    const nextId = team?.id ?? null;
    if (loadedTeamIdRef.current === nextId) return;
    loadedTeamIdRef.current = nextId;
    if (!team) {
      setDraft(null);
      setDirty(false);
      setRestoredNotice(false);
      onDirtyChange?.(false);
      return;
    }
    setDraft(cloneTeam(team));
    setDirty(Boolean(team.draft));
    onDirtyChange?.(Boolean(team.draft));
    setRestoredNotice(Boolean(team.draft));
    setSelectedSetIndex(0);
    setItemQuery('');
    setItemSearchOpen(false);
    setMoveQuery('');
    setMoveFocused(false);
    setMoveSearchOpen(false);
    setMoveReplaceIndex(null);
    setAddPokemonOpen(false);
    setAddSpeciesQuery('');
    setAddSpeciesFocused(false);
    setImportText(null);
    setTransferStatus(null);
    setSetClipboardStatus(null);
    setFieldError(null);
    setServerResult(
      team.validation.source === 'server' && team.validation.verdict !== 'unvalidated'
        ? team.validation
        : null,
    );
    setLeavePrompt(false);
    setValidationOpen(false);
    setEditorMode('team');
    setNameDraft(team.name);
    setConfirmingDelete(false);
  }, [team?.id]);

  const selectedSet: PokemonSet | null = draft
    ? (draft.sets[selectedSetIndex] ?? draft.sets[0] ?? null)
    : null;
  const selectedSpeciesName = selectedSet?.species ?? '';

  useEffect(() => {
    let cancelled = false;
    if (!selectedSpeciesName) {
      setLearnableMoves([]);
      return () => {
        cancelled = true;
      };
    }
    setLearnableMoves([]);
    void getLearnableMoves(selectedSpeciesName).then((moves) => {
      if (!cancelled) setLearnableMoves(moves);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedSpeciesName]);

  const monotypeFormat = isMonotypeFormat(draft?.format ?? 'gen9monotype');

  const addSpeciesResults = useMemo(() => {
    if (!draft) return [];
    return searchSpecies(addSpeciesQuery, monotypeFormat ? { type: draft.sharedType } : {});
  }, [addSpeciesQuery, draft?.sharedType, draft?.format, monotypeFormat]);

  const addIneligibleSpecies = useMemo(() => {
    if (!draft || !monotypeFormat) return null;
    const query = addSpeciesQuery.trim();
    if (!query) return null;
    const species = getSpecies(query);
    if (!species.exists) return null;
    if (isSpeciesEligibleForType(species.name, draft.sharedType)) return null;
    return species;
  }, [addSpeciesQuery, draft?.sharedType, draft?.format, monotypeFormat]);

  const itemResults = useMemo(() => searchItems(itemQuery.trim()), [itemQuery]);

  const filteredMoves = useMemo(
    () => filterMoveNames(learnableMoves, moveQuery),
    [learnableMoves, moveQuery],
  );

  if (loading) {
    return <LoadingState label="Loading team editor." />;
  }
  if (error) {
    return <ErrorState title="Could not load the team" message={error} />;
  }
  if (!team || !draft) {
    return (
      <EmptyState
        title="No team selected"
        description="Select a team from your saved teams or create a new one to start editing."
      />
    );
  }

  const publish = (nextDraft: Team) => {
    const sets = nextDraft.sets;
    const next: Team = {
      ...nextDraft,
      format: getGameFormat(nextDraft.format)?.id ?? nextDraft.format,
      draft: true,
      showdownText: serializeShowdownTeam(sets),
      updatedAt: new Date().toISOString(),
    };
    setDraft(next);
    setDirty(true);
    setRestoredNotice(false);
    setServerResult(null);
    setValidationOpen(false);
    onDirtyChange?.(true);
    onDraftChange?.(cloneTeam(next));
  };

  const updateSelectedSet = (
    updater: (set: PokemonSet) => PokemonSet,
    errorMessage: string | null = null,
  ) => {
    if (editLocked || !draft || !selectedSet) return;
    setFieldError(errorMessage);
    const sets = draft.sets.map((set, index) => (index === selectedSetIndex ? updater(set) : set));
    publish({ ...draft, sets });
  };

  const copySelectedPokemon = async (): Promise<void> => {
    if (!selectedSet) return;
    setSetClipboardStatus(null);
    const text = serializeShowdownTeam([selectedSet]);
    if (!text.trim()) {
      setSetClipboardStatus({ kind: 'error', text: 'There is no Pokémon set to copy yet.' });
      return;
    }
    const success = {
      kind: 'ok' as const,
      text: `Copied ${selectedSet.species || 'Pokémon'} in Showdown format to the clipboard.`,
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setSetClipboardStatus(success);
        return;
      }
    } catch {
      // Fall through to the temporary textarea copy fallback below.
    }
    if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        if (typeof document.execCommand === 'function' && document.execCommand('copy')) {
          setSetClipboardStatus(success);
          return;
        }
      } catch {
        // Fall through to the error message below.
      } finally {
        textarea.remove();
      }
    }
    setSetClipboardStatus({
      kind: 'error',
      text: 'Could not copy the Pokémon set to the clipboard.',
    });
  };

  const importSelectedPokemonFromClipboard = async (): Promise<void> => {
    if (editLocked || !selectedSet) return;
    setSetClipboardStatus(null);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
        setSetClipboardStatus({ kind: 'error', text: 'Clipboard access is unavailable.' });
        return;
      }
      const text = await navigator.clipboard.readText();
      const sets = parseShowdownTeam(text);
      if (sets.length === 0) {
        setSetClipboardStatus({
          kind: 'error',
          text: 'The clipboard does not contain a readable Showdown Pokémon set.',
        });
        return;
      }
      if (sets.length > 1) {
        setSetClipboardStatus({
          kind: 'error',
          text: `The clipboard contains ${sets.length} Pokémon sets. Import one Pokémon set from this card, or use Import & export for a full team.`,
        });
        return;
      }
      const imported = sets[0]!;
      updateSelectedSet(() => imported);
      setSetClipboardStatus({
        kind: 'ok',
        text: `Imported ${imported.species} from the clipboard.`,
      });
    } catch {
      setSetClipboardStatus({ kind: 'error', text: 'Could not read from the clipboard.' });
    }
  };

  const handleTeamNameInput = (value: string) => {
    if (editLocked || !draft) return;
    setNameDraft(value);
  };

  const commitTeamName = () => {
    if (editLocked || !draft) return;
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameDraft(draft.name);
      setFieldError('Team name is required.');
      return;
    }
    if (trimmed !== draft.name) {
      setFieldError(null);
      setNameDraft(trimmed);
      publish({ ...draft, name: trimmed });
    } else if (nameDraft !== draft.name) {
      setNameDraft(draft.name);
    }
  };

  const handleDeleteTeam = async () => {
    if (!onDelete || editLocked) return;
    setFieldError(null);
    try {
      await onDelete(draft.id);
      setConfirmingDelete(false);
    } catch (err) {
      setConfirmingDelete(false);
      setFieldError(`Could not delete team: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const openAddPokemon = () => {
    if (editLocked || !draft) return;
    if (draft.sets.length >= 6) {
      setFieldError('A team can have at most 6 Pokémon.');
      return;
    }
    setFieldError(null);
    setAddSpeciesQuery('');
    setAddSpeciesFocused(true);
    setAddPokemonOpen(true);
  };

  const closeAddPokemon = () => {
    setAddPokemonOpen(false);
    setAddSpeciesQuery('');
    setAddSpeciesFocused(false);
  };

  const handleAddSpeciesSelect = (speciesName: string) => {
    if (editLocked || !draft) return;
    if (draft.sets.length >= 6) {
      setFieldError('A team can have at most 6 Pokémon.');
      closeAddPokemon();
      return;
    }
    const species = getSpecies(speciesName);
    if (!species.exists) return;
    const newSet = createSetForSpecies(species.name, monotypeFormat ? draft.sharedType : undefined);
    const sets = [...draft.sets, newSet];
    setSelectedSetIndex(sets.length - 1);
    setItemQuery('');
    setItemSearchOpen(false);
    setMoveQuery('');
    setMoveFocused(false);
    setMoveSearchOpen(false);
    setMoveReplaceIndex(null);
    setFieldError(null);
    closeAddPokemon();
    publish({ ...draft, sets });
  };

  const handleRemoveSet = (index: number) => {
    if (editLocked || !draft) return;
    const sets = draft.sets.filter((_, candidate) => candidate !== index);
    const nextIndex = Math.max(0, Math.min(index, sets.length - 1));
    setSelectedSetIndex(nextIndex);
    setFieldError(null);
    publish({ ...draft, sets });
  };

  const handleReorderSet = (fromIndex: number, toIndex: number) => {
    if (editLocked || !draft) return;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= draft.sets.length ||
      toIndex >= draft.sets.length
    ) {
      return;
    }
    const selected = draft.sets[selectedSetIndex];
    const sets = [...draft.sets];
    const [moved] = sets.splice(fromIndex, 1);
    if (!moved) return;
    sets.splice(toIndex, 0, moved);
    const nextSelected = selected ? sets.indexOf(selected) : 0;
    setSelectedSetIndex(nextSelected < 0 ? 0 : nextSelected);
    setFieldError(null);
    publish({ ...draft, sets });
  };

  const startRosterDrag = (event: PointerEvent, fromIndex: number) => {
    if (editLocked || event.button !== 0) return;
    const eventTarget = event.target as Element | null;
    if (eventTarget?.closest('.set-tab-remove')) return;
    dragCleanupRef.current?.();
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let hoverIndex: number | null = null;

    function tileIndexAt(target: EventTarget | null): number | null {
      const element = target as Element | null;
      const wrap = element?.closest?.('.set-tab-wrap') as HTMLElement | null;
      if (!wrap) return null;
      const raw = wrap.dataset.setIndex;
      if (raw == null) return null;
      const parsed = Number(raw);
      return Number.isInteger(parsed) ? parsed : null;
    }

    function cleanup() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onBlur);
      dragCleanupRef.current = null;
      setDragIndex(null);
      setDragOverIndex(null);
    }

    function onMove(moveEvent: PointerEvent) {
      if (pointerId !== undefined && moveEvent.pointerId !== pointerId) return;
      if (!dragging) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) return;
        dragging = true;
        setDragIndex(fromIndex);
      }
      moveEvent.preventDefault();
      const index = tileIndexAt(moveEvent.target);
      hoverIndex = index !== null && index !== fromIndex ? index : null;
      setDragOverIndex((current) => (current === hoverIndex ? current : hoverIndex));
    }

    function onUp(upEvent: PointerEvent) {
      if (pointerId !== undefined && upEvent.pointerId !== pointerId) return;
      if (dragging) {
        const index = tileIndexAt(upEvent.target) ?? hoverIndex;
        if (index !== null && index !== fromIndex) handleReorderSet(fromIndex, index);
      }
      cleanup();
    }

    function onCancel(cancelEvent: PointerEvent) {
      if (pointerId !== undefined && cancelEvent.pointerId !== pointerId) return;
      cleanup();
    }

    function onBlur() {
      cleanup();
    }

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur);
    dragCleanupRef.current = cleanup;
  };

  const startEvDrag = (
    event: PointerEvent,
    stat: Stat,
    startEv: number,
    maxEv: number,
    baseSet: PokemonSet,
    statMax: number,
    level: number,
  ) => {
    if (editLocked || event.button !== 0) return;
    event.preventDefault();
    evDragCleanupRef.current?.();
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const bar = event.currentTarget as HTMLElement;
    const width = bar.getBoundingClientRect().width || 1;
    const evPerPixel = (statMax * 400) / (width * Math.max(1, level));
    let lastEv = startEv;

    function apply(clientX: number) {
      // Match pointer travel to the thumb's visual movement along the stat bar,
      // accounting for the current level. The thumb sits at the raw EV stop.
      const delta = (clientX - startX) * evPerPixel;
      const nextEv = Math.max(0, Math.min(maxEv, Math.round(startEv + delta)));
      if (nextEv === lastEv) return;
      lastEv = nextEv;
      const update = updateEv(baseSet, stat, String(nextEv));
      updateSelectedSet(() => update.set, null);
    }

    function cleanup() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      evDragCleanupRef.current = null;
    }

    function onMove(moveEvent: PointerEvent) {
      if (pointerId !== undefined && moveEvent.pointerId !== pointerId) return;
      moveEvent.preventDefault();
      apply(moveEvent.clientX);
    }

    function onEnd(endEvent: PointerEvent) {
      if (pointerId !== undefined && endEvent.pointerId !== pointerId) return;
      apply(endEvent.clientX);
      cleanup();
    }

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    evDragCleanupRef.current = cleanup;
  };

  const openItemSearch = () => {
    if (editLocked) return;
    setItemQuery('');
    setItemSearchOpen(true);
  };

  const closeItemSearch = () => {
    setItemSearchOpen(false);
    setItemQuery('');
  };

  const handleItemSelect = (itemName: string) => {
    if (editLocked) return;
    updateSelectedSet((set) => ({ ...set, item: itemName }));
    closeItemSearch();
  };

  const openMoveSearch = (replaceIndex: number | null = null) => {
    if (editLocked) return;
    setMoveQuery('');
    setMoveReplaceIndex(replaceIndex);
    setMoveSearchOpen(true);
    setMoveFocused(true);
  };

  const closeMoveSearch = () => {
    setMoveFocused(false);
    setMoveSearchOpen(false);
    setMoveReplaceIndex(null);
    setMoveQuery('');
  };

  const handleMoveAdd = (moveName: string) => {
    if (editLocked) return;
    updateSelectedSet((set) => {
      if (set.moves.includes(moveName)) return set;
      const moves =
        set.moves.length >= 4 ? [...set.moves.slice(0, 3), moveName] : [...set.moves, moveName];
      return { ...set, moves };
    });
    closeMoveSearch();
  };

  const handleMoveReplace = (moveName: string, replaceIndex: number) => {
    if (editLocked) return;
    updateSelectedSet((set) => {
      if (replaceIndex < 0 || replaceIndex >= set.moves.length) return set;
      const moves = [...set.moves];
      const existingIndex = moves.indexOf(moveName);
      if (existingIndex === replaceIndex) return set;
      if (existingIndex >= 0) {
        const displaced = moves[replaceIndex]!;
        moves[replaceIndex] = moveName;
        moves[existingIndex] = displaced;
      } else {
        moves[replaceIndex] = moveName;
      }
      return { ...set, moves };
    });
    closeMoveSearch();
  };

  const handleMovePick = (moveName: string) => {
    if (moveReplaceIndex === null) handleMoveAdd(moveName);
    else handleMoveReplace(moveName, moveReplaceIndex);
  };

  const handleMoveRemove = (moveName: string) => {
    if (editLocked) return;
    updateSelectedSet((set) => ({ ...set, moves: set.moves.filter((move) => move !== moveName) }));
  };

  const currentExportText = draft.showdownText || serializeShowdownTeam(draft.sets);
  const transferText = importText ?? currentExportText;

  const handleImport = () => {
    if (editLocked) return;
    setFieldError(null);
    setTransferStatus(null);
    const sets = parseShowdownTeam(transferText);
    if (sets.length === 0) {
      setTransferStatus({
        kind: 'error',
        text: 'Could not import team text: no Pokémon sets were found.',
      });
      return;
    }
    if (sets.length > 6) {
      setTransferStatus({
        kind: 'error',
        text: `Could not import team text: found ${sets.length} Pokémon sets, but a team can hold at most 6. Remove ${
          sets.length - 6
        } set${sets.length - 6 === 1 ? '' : 's'} and click Import again.`,
      });
      return;
    }
    const sharedType = isMonotypeFormat(draft.format)
      ? inferSharedType(sets, draft.sharedType || 'Normal')
      : '';
    setSelectedSetIndex(0);
    setMoveQuery('');
    setImportText(null);
    publish({ ...draft, sharedType, sets });
    setTransferStatus({
      kind: 'ok',
      text: isMonotypeFormat(draft.format)
        ? `Imported ${sets.length} Pokémon from Showdown text. Shared type set to ${sharedType}.`
        : `Imported ${sets.length} Pokémon from Showdown text.`,
    });
  };

  const handleFormatChange = (formatId: string) => {
    if (editLocked || !formatOptions.some((option) => option.value === formatId)) return;
    const nextMonotype = isMonotypeFormat(formatId);
    const sharedType = nextMonotype
      ? inferSharedType(draft.sets, draft.sharedType || 'Normal')
      : '';
    setFieldError(null);
    setServerResult(null);
    setTransferStatus(null);
    setMoveQuery('');
    publish({ ...draft, format: formatId, sharedType });
  };

  const copyExportText = async (): Promise<void> => {
    setTransferStatus(null);
    const text = transferText;
    if (!text.trim()) {
      setTransferStatus({ kind: 'error', text: 'There is no team text to copy yet.' });
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setTransferStatus({ kind: 'ok', text: 'Copied Showdown export text to the clipboard.' });
        return;
      }
    } catch {
      // Fall through to the manual copy fallback below.
    }
    const textarea = document.getElementById('showdown-team-text') as HTMLTextAreaElement | null;
    if (textarea) {
      textarea.focus();
      textarea.select();
      try {
        if (typeof document.execCommand === 'function' && document.execCommand('copy')) {
          setTransferStatus({ kind: 'ok', text: 'Copied Showdown export text to the clipboard.' });
          return;
        }
      } catch {
        // Fall through to the manual copy instruction.
      }
    }
    setTransferStatus({
      kind: 'error',
      text: 'Could not copy automatically. Select the export text and copy it with Ctrl+C.',
    });
  };

  const pasteImportText = async (): Promise<void> => {
    if (editLocked) return;
    setTransferStatus(null);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) {
          setTransferStatus({ kind: 'error', text: 'The clipboard does not contain team text.' });
          return;
        }
        setImportText(text);
        setTransferStatus({
          kind: 'ok',
          text: 'Pasted from the clipboard. Click Import to apply it.',
        });
        return;
      }
    } catch {
      // Fall through to the manual paste instruction.
    }
    const textarea = document.getElementById('showdown-team-text') as HTMLTextAreaElement | null;
    textarea?.focus();
    setTransferStatus({
      kind: 'error',
      text: 'Clipboard access is unavailable. Click the import box and paste with Ctrl+V.',
    });
  };

  const runServerValidation = async (target: Team) => {
    if (!onValidateServer) return;
    setServerBusy(true);
    setServerResult(null);
    try {
      const result = await onValidateServer(cloneTeam(target));
      setServerResult(result);
      setValidationOpen(result.verdict === 'rejected' || result.verdict === 'error');
    } catch (err) {
      const result: ValidationResult = {
        verdict: 'error',
        messages: [
          `Server validation unavailable: ${err instanceof Error ? err.message : String(err)}`,
        ],
        checkedAt: new Date().toISOString(),
        source: 'server',
      };
      setServerResult(result);
      setValidationOpen(true);
    } finally {
      setServerBusy(false);
    }
  };

  const handleBack = () => {
    if (dirty && !editLocked) {
      setLeavePrompt(true);
      return;
    }
    onBack?.();
  };

  const limitErrors = selectedSet ? validateSetLimits(selectedSet).errors : [];
  const displayedError = fieldError ?? (limitErrors.length > 0 ? limitErrors[0] : null);
  const primaryResult = dirty ? null : serverResult;
  const primaryLabel = primaryResult ? validationLabel(primaryResult) : '';
  const validationFailed = Boolean(
    primaryResult && (primaryResult.verdict === 'rejected' || primaryResult.verdict === 'error'),
  );
  const validationPassed = Boolean(primaryResult && canQueueWithValidation(primaryResult));
  const formattedCheckedAt = (iso: string): string => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
      ? iso
      : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
          date,
        );
  };

  return (
    <section class="screen-section team-editor-screen" aria-labelledby="team-editor-heading">
      <header class="team-editor-header state-panel">
        <button
          type="button"
          class="button team-editor-back"
          aria-label="Back to teams"
          title="Back to teams"
          onClick={handleBack}
        >
          <Icon name="arrow-left" />
        </button>
        <div class="team-editor-title">
          <span class="type-emblem" data-type={draft.sharedType || undefined} aria-hidden="true">
            {draft.sharedType ? (
              <TypeLabel type={draft.sharedType}>
                {draft.sharedType.charAt(0).toUpperCase()}
              </TypeLabel>
            ) : (
              formatLabel(draft.format).charAt(0).toUpperCase()
            )}
          </span>
          <div class="team-editor-title-body">
            <h3 id="team-editor-heading" class="section-heading sr-only">
              {draft.name || 'Team editor'}
            </h3>
            <input
              class="team-name-input"
              aria-label="Team name"
              type="text"
              value={nameDraft}
              disabled={editLocked}
              placeholder="Team name"
              onInput={(event) => handleTeamNameInput(event.currentTarget.value)}
              onBlur={commitTeamName}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitTeamName();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setNameDraft(draft.name);
                }
              }}
            />
            <div class="team-header-selectors">
              <SearchableSelect
                id="team-format"
                ariaLabel="Team format"
                value={draft.format}
                options={
                  draft.format && !formatOptions.some((option) => option.value === draft.format)
                    ? [...formatOptions, { value: draft.format, label: formatLabel(draft.format) }]
                    : formatOptions
                }
                favoriteValues={favoriteFormatIds}
                onToggleFavorite={onToggleFavoriteFormat}
                placeholder="Select format"
                disabled={editLocked}
                onChange={handleFormatChange}
              />
              {monotypeFormat && (
                <TypeSelect
                  id="team-shared-type"
                  ariaLabel="Shared type"
                  value={draft.sharedType}
                  types={MONOTYPE_TYPES}
                  disabled={editLocked}
                  onChange={(sharedType) => {
                    if (editLocked) return;
                    publish({ ...draft, sharedType });
                  }}
                />
              )}
              {dirty && <span class="badge team-draft-badge">Draft (unsaved edits)</span>}
              {editLocked && <span class="badge badge-muted">Editing locked</span>}
            </div>
          </div>
        </div>
        <div class="team-editor-actions">
          {onDelete &&
            (confirmingDelete ? (
              <>
                <button
                  type="button"
                  class="button button-danger button-icon-only"
                  aria-label="Confirm delete"
                  title="Confirm delete"
                  disabled={editLocked}
                  onClick={() => void handleDeleteTeam()}
                >
                  <Icon name="trash" class="button-icon" />
                </button>
                <button
                  type="button"
                  class="button button-icon-only"
                  aria-label="Cancel delete"
                  title="Cancel delete"
                  onClick={() => setConfirmingDelete(false)}
                >
                  <Icon name="close" class="button-icon" />
                </button>
              </>
            ) : (
              <button
                type="button"
                class="button button-danger-ghost button-icon-only"
                aria-label="Delete team"
                title="Delete team"
                disabled={editLocked}
                onClick={() => setConfirmingDelete(true)}
              >
                <Icon name="trash" class="button-icon" />
              </button>
            ))}
          {onDiscardDraft && (
            <button
              type="button"
              class="button button-icon-only"
              aria-label="Discard draft"
              title="Discard draft"
              disabled={editLocked || !draft.draft}
              onClick={() => invoke(() => onDiscardDraft(draft.id))}
            >
              <Icon name="undo" class="button-icon" />
            </button>
          )}
          {(serverBusy || primaryResult) && (
            <div class="validation-bubble-anchor">
              {serverBusy ? (
                <span
                  class="validation-status-pending"
                  role="status"
                  aria-label="Validating team with the server."
                  title="Validating team with the server."
                >
                  <span
                    class="validation-light validation-light-yellow"
                    data-state="yellow"
                    aria-hidden="true"
                  />
                </span>
              ) : validationFailed ? (
                <button
                  type="button"
                  class="validation-status-button is-failed"
                  aria-label="Validation failed. Show errors"
                  aria-expanded={validationOpen}
                  aria-controls="validation-bubble"
                  title={primaryResult?.messages[0] ?? 'Validation failed'}
                  onClick={() => setValidationOpen((open) => !open)}
                >
                  <Icon name="bang" class="button-icon" />
                </button>
              ) : validationPassed ? (
                <button
                  type="button"
                  class="validation-status-button is-passed"
                  aria-label="Validation passed. Show details"
                  aria-expanded={validationOpen}
                  aria-controls="validation-bubble"
                  title="Server validated"
                  onClick={() => setValidationOpen((open) => !open)}
                >
                  <Icon name="check" class="button-icon" />
                </button>
              ) : null}
              {validationOpen && primaryResult && !serverBusy && (
                <section
                  id="validation-bubble"
                  class="validation-bubble"
                  role="dialog"
                  aria-label="Validation details"
                >
                  <div class="validation-bubble-head">
                    <h5>{primaryLabel}</h5>
                    <button
                      type="button"
                      class="button button-small button-icon-only validation-bubble-close"
                      aria-label="Close validation details"
                      title="Close validation details"
                      onClick={() => setValidationOpen(false)}
                    >
                      <Icon name="close" class="button-icon" />
                    </button>
                  </div>
                  <p class="validation-bubble-context">
                    <span class="badge validation-source-badge" data-source={primaryResult.source}>
                      {primaryResult.source === 'server'
                        ? 'Server validation'
                        : 'Local preview (not final)'}
                    </span>
                    <span>Checked: {formattedCheckedAt(primaryResult.checkedAt)}</span>
                  </p>
                  {primaryResult.messages.length > 0 && (
                    <ul class="validation-bubble-messages">
                      {primaryResult.messages.map((message, index) => (
                        <li key={index}>{message}</li>
                      ))}
                    </ul>
                  )}
                  <p class="validation-bubble-note">
                    {canQueueWithValidation(primaryResult)
                      ? 'Server accepted - this team can be used to join the queue.'
                      : primaryResult.source === 'local-preview'
                        ? 'Preview is local and never unlocks the queue. Only a server acceptance does.'
                        : 'Not accepted by the server - this team cannot be used to join the queue.'}
                  </p>
                </section>
              )}
            </div>
          )}
          <button
            type="button"
            class="button button-primary button-icon-only"
            aria-label="Save team"
            title="Save team"
            disabled={editLocked || !onSave}
            onClick={() => {
              void (async () => {
                try {
                  const committedName = nameDraft.trim() || draft.name;
                  const toSave: Team = {
                    ...draft,
                    name: committedName,
                    draft: false,
                    showdownText: serializeShowdownTeam(draft.sets),
                  };
                  setNameDraft(committedName);
                  await onSave?.(cloneTeam(toSave));
                  setDraft(toSave);
                  setDirty(false);
                  setRestoredNotice(false);
                  onDirtyChange?.(false);
                  setServerResult(null);
                  setValidationOpen(false);
                  if (onValidateServer && !editLocked) {
                    void runServerValidation(toSave);
                  }
                } catch (err) {
                  setFieldError(
                    `Could not save team: ${err instanceof Error ? err.message : String(err)}`,
                  );
                }
              })();
            }}
          >
            <Icon name="save" class="button-icon" />
          </button>
        </div>
      </header>

      {editLocked && (
        <section class="state-panel edit-lock-notice" role="status" aria-live="polite">
          <p>Editing is disabled while queued or in battle. {lockReason ? lockReason : ''}</p>
        </section>
      )}
      {restoredNotice && (
        <section class="state-panel draft-restored-notice" role="status" aria-live="polite">
          <p>Draft restored from autosave. Save the team to keep these changes.</p>
        </section>
      )}
      {leavePrompt && (
        <section class="state-panel leave-guard" role="dialog" aria-label="Unsaved changes">
          <h4>Unsaved changes</h4>
          <p>Your draft is saved locally and will be restored next time you open this team.</p>
          <div class="inline-actions">
            <button
              type="button"
              class="button"
              onClick={() => {
                setLeavePrompt(false);
              }}
            >
              Stay in editor
            </button>
            <button
              type="button"
              class="button"
              onClick={() => {
                setLeavePrompt(false);
                onBack?.();
              }}
            >
              Leave (draft kept)
            </button>
          </div>
        </section>
      )}

      {displayedError && (
        <p class="field-error" role="alert">
          {displayedError}
        </p>
      )}

      <div class="team-level-tabs editor-mode-toggle" role="tablist" aria-label="Team panel">
        <button
          type="button"
          role="tab"
          id="team-panel-tab-team"
          aria-selected={editorMode === 'team'}
          aria-controls="team-panel-team"
          class={`button button-small${editorMode === 'team' ? ' is-active' : ''}`}
          onClick={() => setEditorMode('team')}
        >
          Team editor
        </button>
        <button
          type="button"
          role="tab"
          id="team-panel-tab-import"
          aria-selected={editorMode === 'import'}
          aria-controls="team-panel-import"
          class={`button button-small${editorMode === 'import' ? ' is-active' : ''}`}
          onClick={() => setEditorMode('import')}
        >
          Import &amp; export
        </button>
        <button
          type="button"
          role="tab"
          id="team-panel-tab-analyze"
          aria-selected={editorMode === 'analyze'}
          aria-controls="team-panel-analyze"
          class={`button button-small${editorMode === 'analyze' ? ' is-active' : ''}`}
          onClick={() => setEditorMode('analyze')}
        >
          Analyze
        </button>
      </div>
      {editorMode === 'team' && (
        <div
          class="team-editor-grid"
          id="team-panel-team"
          role="tabpanel"
          aria-labelledby="team-panel-tab-team"
        >
          <section
            class={`team-settings-panel state-panel${dragIndex !== null ? ' is-reordering' : ''}`}
            aria-label="Team settings"
          >
            <div class="set-tabs" role="group" aria-label="Team sets">
              {draft.sets.map((set, index) => {
                const eligible =
                  !monotypeFormat ||
                  !set.species ||
                  isSpeciesEligibleForType(set.species, draft.sharedType);
                const types = typesForSpecies(set.species);
                const nickname = set.nickname?.trim() ?? '';
                const displayName = nickname || set.species || 'Choose Pokémon';
                const typeLabel = types.length > 0 ? types.join(' / ') : '';
                return (
                  <div
                    key={`${index}-${set.species}`}
                    class={`set-tab-wrap${editLocked ? ' is-locked' : ''}${
                      dragIndex === index ? ' is-dragging' : ''
                    }${dragOverIndex === index && dragIndex !== index ? ' is-drag-over' : ''}`}
                    data-type={types[0] ?? (draft.sharedType || 'Normal')}
                    data-type2={types[1] ?? undefined}
                    data-set-index={index}
                    onPointerDown={(event) => startRosterDrag(event, index)}
                  >
                    <button
                      type="button"
                      aria-pressed={index === selectedSetIndex}
                      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
                      aria-label={`${index + 1}. ${displayName}${
                        typeLabel ? ` — ${typeLabel}` : ''
                      }`}
                      title={nickname && set.species ? `${nickname} (${set.species})` : displayName}
                      class={`set-tab${index === selectedSetIndex ? ' is-selected' : ''}`}
                      data-type={types[0] ?? (draft.sharedType || 'Normal')}
                      data-type2={types[1] ?? undefined}
                      onKeyDown={(event) => {
                        if (!event.altKey || editLocked) return;
                        if (event.key === 'ArrowLeft') {
                          event.preventDefault();
                          handleReorderSet(index, index - 1);
                        } else if (event.key === 'ArrowRight') {
                          event.preventDefault();
                          handleReorderSet(index, index + 1);
                        } else if (event.key === 'ArrowUp') {
                          event.preventDefault();
                          handleReorderSet(index, index - 3);
                        } else if (event.key === 'ArrowDown') {
                          event.preventDefault();
                          handleReorderSet(index, index + 3);
                        }
                      }}
                      onClick={() => {
                        setSelectedSetIndex(index);
                        setMoveQuery('');
                        setItemSearchOpen(false);
                        setItemQuery('');
                        setMoveFocused(false);
                        setMoveSearchOpen(false);
                        setMoveReplaceIndex(null);
                        setSetClipboardStatus(null);
                        setFieldError(null);
                      }}
                    >
                      <span class="set-tab-index" aria-hidden="true">
                        {index + 1}
                      </span>
                      <span class="set-tab-sprite" aria-hidden="true">
                        {set.species ? (
                          <SpeciesSprite species={set.species} shiny={set.shiny} />
                        ) : (
                          <span class="set-tab-sprite-fallback">?</span>
                        )}
                      </span>
                      <span class="set-tab-body">
                        <span class="set-tab-name">{displayName}</span>
                        {typeLabel && <span class="set-tab-sub">{typeLabel}</span>}
                        {!eligible && (
                          <span class="set-tab-warning">(ineligible for {draft.sharedType})</span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      class="set-tab-remove"
                      aria-label={`Remove ${set.species || 'Pokémon'}`}
                      title={`Remove ${set.species || 'Pokémon'}`}
                      disabled={editLocked}
                      onClick={() => handleRemoveSet(index)}
                    >
                      <Icon name="close" class="button-icon" />
                    </button>
                  </div>
                );
              })}
              {draft.sets.length < 6 && (
                <button
                  type="button"
                  class="set-tab-add"
                  aria-label="Add Pokémon"
                  title="Add Pokémon"
                  disabled={editLocked}
                  onClick={openAddPokemon}
                >
                  <Icon name="plus" class="button-icon" />
                </button>
              )}
            </div>

            {monotypeFormat &&
              selectedSet &&
              !isSpeciesEligibleForType(selectedSet.species, draft.sharedType) && (
                <p class="ineligible-flag" role="alert">
                  {selectedSet.species} is not eligible for {draft.sharedType} teams.
                </p>
              )}
          </section>

          <section class="set-editor-panel-bare" aria-label="Pokémon editor">
            {!selectedSet ? (
              <div class="editor-tab-panel">
                <EmptyState
                  title="No Pokémon sets yet"
                  description="Add a Pokémon to begin building the team."
                />
              </div>
            ) : (
              <div class="editor-tab-panel">
                <>
                  {(() => {
                    const types = typesForSpecies(selectedSet.species);
                    const primaryType = types[0] ?? (draft.sharedType || 'Normal');
                    const hasNickname = selectedSet.nickname.trim().length > 0;
                    const placeholderName = selectedSet.species || 'Nickname';
                    return (
                      <div
                        class="set-editor-title set-editor-card"
                        data-type={primaryType}
                        data-type2={types[1] ?? undefined}
                      >
                        <div class="set-editor-card-top">
                          <div class="set-editor-portrait" aria-hidden="true">
                            {selectedSet.species ? (
                              <SpeciesSprite
                                species={selectedSet.species}
                                shiny={selectedSet.shiny}
                                class="set-editor-sprite"
                              />
                            ) : (
                              <span class="set-editor-sprite-fallback">?</span>
                            )}
                          </div>
                          <div class="set-editor-name-row">
                            <input
                              id="set-nickname"
                              class="set-nickname-input"
                              aria-label="Nickname"
                              type="text"
                              autoComplete="off"
                              spellcheck={false}
                              value={selectedSet.nickname}
                              placeholder={placeholderName}
                              disabled={editLocked}
                              onInput={(event) =>
                                updateSelectedSet((set) => ({
                                  ...set,
                                  nickname: event.currentTarget.value,
                                }))
                              }
                            />
                            <div class="set-editor-name-meta">
                              {hasNickname && selectedSet.species && (
                                <span class="set-species-name">{selectedSet.species}</span>
                              )}
                              <TypeMatchupBadges
                                types={types}
                                class="set-editor-types"
                                id="set-editor-type-tip"
                              />
                            </div>
                          </div>
                          <div
                            class="set-editor-card-actions"
                            role="group"
                            aria-label="Pokémon set actions"
                          >
                            <button
                              type="button"
                              class="button button-small button-icon-only set-editor-copy-button"
                              aria-label="Copy Pokémon set"
                              title="Copy Pokémon set in Showdown format"
                              onClick={() => {
                                void copySelectedPokemon();
                              }}
                            >
                              <Icon name="copy" class="button-icon" />
                            </button>
                            <button
                              type="button"
                              class="button button-small button-icon-only set-editor-import-button"
                              aria-label="Import Pokémon from clipboard"
                              title="Import Pokémon from clipboard"
                              disabled={editLocked}
                              onClick={() => {
                                void importSelectedPokemonFromClipboard();
                              }}
                            >
                              <Icon name="clipboard" class="button-icon" />
                            </button>
                          </div>
                        </div>
                        {setClipboardStatus && (
                          <p
                            class={`transfer-status set-clipboard-status ${
                              setClipboardStatus.kind === 'error' ? 'is-error' : 'is-ok'
                            }`}
                            role={setClipboardStatus.kind === 'error' ? 'alert' : 'status'}
                            aria-live="polite"
                          >
                            {setClipboardStatus.text}
                          </p>
                        )}
                        <div class="set-id-fields" role="group" aria-label="Pokémon details">
                          <label class="set-id-field id-control id-control-level">
                            <span class="set-id-prefix">Lv.</span>
                            <input
                              id="set-level"
                              class="set-id-input"
                              aria-label="Level"
                              type="number"
                              min={1}
                              max={100}
                              value={String(selectedSet.level)}
                              disabled={editLocked}
                              onInput={(event) => {
                                const result = updateLevel(selectedSet, event.currentTarget.value);
                                if (result.error) {
                                  setFieldError(result.error);
                                  return;
                                }
                                updateSelectedSet(() => result.set);
                              }}
                            />
                          </label>
                          <GenderControl
                            id="set-gender"
                            ariaLabel="Gender"
                            value={selectedSet.gender}
                            disabled={editLocked}
                            onChange={(gender) => updateSelectedSet((set) => ({ ...set, gender }))}
                          />
                          <TeraTypeSelect
                            id="set-tera-type"
                            ariaLabel="Tera Type"
                            value={selectedSet.teraType}
                            types={MONOTYPE_TYPES}
                            disabled={editLocked}
                            onChange={(teraType) =>
                              updateSelectedSet((set) => ({ ...set, teraType }))
                            }
                          />
                          <AbilityControl
                            id="set-ability"
                            ariaLabel="Ability"
                            value={selectedSet.ability}
                            options={getLegalAbilitiesForSpecies(selectedSet.species)}
                            disabled={editLocked}
                            onChange={(ability) =>
                              updateSelectedSet((set) => ({ ...set, ability }))
                            }
                          />
                          <label
                            class="set-id-field id-control id-shiny-toggle"
                            data-checked={selectedSet.shiny ? 'true' : 'false'}
                          >
                            <input
                              id="set-shiny"
                              aria-label="Shiny"
                              type="checkbox"
                              class="sr-only"
                              checked={selectedSet.shiny}
                              disabled={editLocked}
                              onChange={(event) =>
                                updateSelectedSet((set) => ({
                                  ...set,
                                  shiny: event.currentTarget.checked,
                                }))
                              }
                            />
                            <Icon name="star" class="id-control-icon id-shiny-icon" />
                            <span>Shiny</span>
                          </label>
                          <ItemControl
                            itemName={selectedSet.item}
                            disabled={editLocked}
                            onOpen={openItemSearch}
                            onClear={() => updateSelectedSet((set) => ({ ...set, item: '' }))}
                          />
                        </div>
                        {(() => {
                          const baseStats = baseStatsForSpecies(selectedSet.species);
                          const natureEffect = getNatureEffect(selectedSet.nature);
                          const speciesInfo = (() => {
                            try {
                              return selectedSet.species ? getSpecies(selectedSet.species) : null;
                            } catch {
                              return null;
                            }
                          })();
                          const isShedinja = Boolean(
                            speciesInfo?.exists && speciesInfo.id === 'shedinja',
                          );
                          const totalEv = STAT_ORDER.reduce(
                            (total, stat) => total + selectedSet.evs[stat],
                            0,
                          );
                          const remainingEv = Math.max(0, MAX_TOTAL_EVS - totalEv);
                          const level =
                            Number.isFinite(selectedSet.level) && selectedSet.level > 0
                              ? Math.trunc(selectedSet.level)
                              : 100;
                          return (
                            <details class="pokemon-stats-panel">
                              <summary>
                                <span>Stats &amp; Nature</span>
                                <Icon name="chevron" class="stats-summary-chevron" />
                              </summary>
                              <div class="stats-panel-body">
                                <div class="stats-panel-top">
                                  <NatureControl
                                    id="set-nature"
                                    ariaLabel="Nature"
                                    value={selectedSet.nature}
                                    options={NATURE_NAMES}
                                    disabled={editLocked}
                                    onChange={(nature) => {
                                      const result = updateNature(selectedSet, nature);
                                      if (result.error) {
                                        setFieldError(result.error);
                                        return;
                                      }
                                      updateSelectedSet(() => result.set);
                                    }}
                                  />
                                  <div
                                    class={`ev-budget${totalEv >= MAX_TOTAL_EVS ? ' is-maxed' : ''}`}
                                    aria-label={`EV total ${totalEv} of ${MAX_TOTAL_EVS}`}
                                    aria-live="polite"
                                  >
                                    <span>EV total</span>
                                    <strong>{totalEv}</strong>
                                    <span>/ {MAX_TOTAL_EVS}</span>
                                  </div>
                                  <div class="stats-panel-meta">
                                    <div class="stat-legend" aria-label="Stat bar colors">
                                      <span class="stat-legend-item">
                                        <span class="stat-legend-swatch is-base" />
                                        Base
                                      </span>
                                      <span class="stat-legend-item">
                                        <span class="stat-legend-swatch is-iv" />
                                        IV
                                      </span>
                                      <span class="stat-legend-item">
                                        <span class="stat-legend-swatch is-ev" />
                                        EV
                                      </span>
                                      <span class="stat-legend-item">
                                        <span class="stat-legend-swatch is-nature-buff" />
                                        Nature +
                                      </span>
                                      <span class="stat-legend-item">
                                        <span class="stat-legend-swatch is-nature-nerf" />
                                        Nature -
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div class="stat-rows">
                                  <div class="stat-row stat-row-head" aria-hidden="true">
                                    <span class="stat-name">Stat</span>
                                    <span>Base</span>
                                    <span>EV</span>
                                    <span>IV</span>
                                    <span>Result</span>
                                  </div>
                                  {STAT_ORDER.map((stat: Stat) => {
                                    const label = STAT_LABELS[stat];
                                    const base = baseStats?.[stat] ?? 0;
                                    const ev = selectedSet.evs[stat];
                                    const iv = selectedSet.ivs[stat];
                                    const result = selectedSet.derivedStats[stat];
                                    const natureModifier =
                                      natureEffect?.plus === stat
                                        ? 'buff'
                                        : natureEffect?.minus === stat
                                          ? 'nerf'
                                          : null;
                                    const stops = statStopsFor(stat, base, level, iv, ev, result);
                                    const statMax = Math.max(
                                      1,
                                      maxFinalStatFor(stat, base, level, isShedinja),
                                    );
                                    const pct = (value: number) =>
                                      Math.max(0, Math.min(100, (value / statMax) * 100));
                                    const basePct = pct(stops.base);
                                    const ivPct = pct(stops.iv);
                                    const evPct = pct(stops.ev);
                                    const finalPct = pct(stops.final);
                                    const natureBar =
                                      stops.final > stops.ev
                                        ? 'buff'
                                        : stops.final < stops.ev
                                          ? 'nerf'
                                          : null;
                                    const maxEv = Math.min(MAX_STAT_EVS, ev + remainingEv);
                                    return (
                                      <div
                                        class={`stat-row${
                                          natureModifier ? ` is-nature-${natureModifier}` : ''
                                        }`}
                                        key={stat}
                                        data-stat={stat}
                                        data-nature={natureModifier ?? undefined}
                                        data-stat-max={statMax}
                                      >
                                        <span class="stat-name">
                                          {label}
                                          {natureModifier && (
                                            <span
                                              class={`stat-nature-mark is-${natureModifier}`}
                                              aria-label={
                                                natureModifier === 'buff'
                                                  ? `${label} raised by nature`
                                                  : `${label} lowered by nature`
                                              }
                                            >
                                              {natureModifier === 'buff' ? '+' : '-'}
                                            </span>
                                          )}
                                        </span>
                                        <span
                                          class="stat-base"
                                          aria-label={`${label} base stat ${base}`}
                                        >
                                          <span class="stat-base-value">{base}</span>
                                        </span>
                                        <span class="stat-ev-control">
                                          <input
                                            id={`ev-${stat}`}
                                            class="stat-ev-number"
                                            aria-label={`EV ${label}`}
                                            type="number"
                                            min={0}
                                            max={MAX_STAT_EVS}
                                            value={String(ev)}
                                            disabled={editLocked}
                                            onInput={(event) => {
                                              const update = updateEv(
                                                selectedSet,
                                                stat,
                                                event.currentTarget.value,
                                              );
                                              updateSelectedSet(() => update.set, update.error);
                                            }}
                                          />
                                        </span>
                                        <input
                                          id={`iv-${stat}`}
                                          class="stat-iv-number"
                                          aria-label={`IV ${label}`}
                                          type="number"
                                          min={0}
                                          max={31}
                                          value={String(iv)}
                                          disabled={editLocked}
                                          onInput={(event) => {
                                            const update = updateIv(
                                              selectedSet,
                                              stat,
                                              event.currentTarget.value,
                                            );
                                            updateSelectedSet(() => update.set, update.error);
                                          }}
                                        />
                                        <span
                                          class="stat-result"
                                          aria-label={`${label} stat ${result}${
                                            natureModifier === 'buff'
                                              ? ', raised by nature'
                                              : natureModifier === 'nerf'
                                                ? ', lowered by nature'
                                                : ''
                                          }`}
                                        >
                                          <span
                                            class={`stat-bar stat-composite-bar${
                                              editLocked ? ' is-locked' : ''
                                            }`}
                                            role="slider"
                                            tabIndex={editLocked ? -1 : 0}
                                            aria-label={`Adjust EV ${label}`}
                                            aria-valuemin={0}
                                            aria-valuemax={maxEv}
                                            aria-valuenow={ev}
                                            title="Drag to adjust EV"
                                            onPointerDown={(event) =>
                                              startEvDrag(
                                                event,
                                                stat,
                                                ev,
                                                maxEv,
                                                selectedSet,
                                                statMax,
                                                level,
                                              )
                                            }
                                            onKeyDown={(event) => {
                                              if (editLocked) return;
                                              let next: number | null = null;
                                              if (
                                                event.key === 'ArrowLeft' ||
                                                event.key === 'ArrowDown'
                                              ) {
                                                next = ev - 1;
                                              } else if (
                                                event.key === 'ArrowRight' ||
                                                event.key === 'ArrowUp'
                                              ) {
                                                next = ev + 1;
                                              } else if (event.key === 'Home') {
                                                next = 0;
                                              } else if (event.key === 'End') {
                                                next = maxEv;
                                              }
                                              if (next === null) return;
                                              event.preventDefault();
                                              const clamped = Math.max(0, Math.min(maxEv, next));
                                              if (clamped === ev) return;
                                              const update = updateEv(
                                                selectedSet,
                                                stat,
                                                String(clamped),
                                              );
                                              updateSelectedSet(() => update.set, update.error);
                                            }}
                                          >
                                            <span class="stat-track" aria-hidden="true">
                                              <span
                                                class="stat-segment is-base"
                                                style={{ left: '0%', width: `${basePct}%` }}
                                              />
                                              <span
                                                class="stat-segment is-iv"
                                                style={{
                                                  left: `${basePct}%`,
                                                  width: `${Math.max(0, ivPct - basePct)}%`,
                                                }}
                                              />
                                              <span
                                                class="stat-segment is-ev"
                                                style={{
                                                  left: `${ivPct}%`,
                                                  width: `${Math.max(0, evPct - ivPct)}%`,
                                                }}
                                              />
                                              {natureBar === 'buff' && (
                                                <span
                                                  class="stat-segment is-nature-buff"
                                                  style={{
                                                    left: `${evPct}%`,
                                                    width: `${Math.max(0, finalPct - evPct)}%`,
                                                  }}
                                                />
                                              )}
                                              {natureBar === 'nerf' && (
                                                <span
                                                  class="stat-segment is-nature-nerf"
                                                  style={{
                                                    left: `${finalPct}%`,
                                                    width: `${Math.max(0, evPct - finalPct)}%`,
                                                  }}
                                                />
                                              )}
                                            </span>
                                            <span
                                              class="stat-ev-thumb"
                                              style={{
                                                left: `clamp(0.55rem, ${evPct}%, calc(100% - 0.55rem))`,
                                              }}
                                              aria-hidden="true"
                                            />
                                          </span>
                                          <strong>{result}</strong>
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </details>
                          );
                        })()}
                        {itemSearchOpen && (
                          <div class="move-search-overlay item-search-overlay">
                            <button
                              type="button"
                              class="move-search-backdrop"
                              aria-label="Close item search"
                              tabIndex={-1}
                              onClick={closeItemSearch}
                            />
                            <section
                              class="move-search-popup item-search-popup state-panel"
                              role="dialog"
                              aria-modal="true"
                              aria-label={selectedSet.item ? 'Replace item' : 'Search items'}
                            >
                              <div class="move-search-popup-head">
                                <h5>{selectedSet.item ? 'Replace item' : 'Choose an item'}</h5>
                              </div>
                              <div class="item-search-panel">
                                <SearchFilterInput
                                  inputRef={itemSearchInputRef}
                                  id="item-search"
                                  kind="item"
                                  ariaLabel="Item search"
                                  value={itemQuery}
                                  disabled={editLocked}
                                  placeholder={'Search items — text:"restores HP"'}
                                  onValueChange={setItemQuery}
                                />
                                {itemResults.length > 0 ? (
                                  <div class="item-picker" role="group" aria-label="Item results">
                                    {itemResults.map((item) => (
                                      <ItemPickerCard
                                        key={item.id}
                                        name={item.name}
                                        disabled={editLocked}
                                        onSelect={handleItemSelect}
                                      />
                                    ))}
                                  </div>
                                ) : (
                                  <p class="picker-note">No items match that search.</p>
                                )}
                              </div>
                            </section>
                          </div>
                        )}
                        <div class="moves-section picker-block">
                          <h5>Moves ({selectedSet.moves.length}/4)</h5>
                          <ul class="selected-moves">
                            {selectedSet.moves.map((move, index) => {
                              const details = moveDetailsFor(move);
                              return (
                                <li key={move} class="selected-move" data-type={details.type}>
                                  <button
                                    type="button"
                                    class="selected-move-info selected-move-select"
                                    aria-label={`Replace ${move}`}
                                    title={`Replace ${move}`}
                                    disabled={editLocked}
                                    onClick={() => openMoveSearch(index)}
                                  >
                                    <span class="selected-move-head">
                                      <span class="selected-move-name">{move}</span>
                                      <TypeBadge type={details.type} class="move-type-chip" />
                                      {details.category && (
                                        <MoveCategoryIcon category={details.category} />
                                      )}
                                    </span>
                                    <span class="selected-move-stats">
                                      <span class="selected-move-stat">
                                        <span>Power</span>
                                        <strong>{details.power}</strong>
                                      </span>
                                      <span class="selected-move-stat">
                                        <span>Accuracy</span>
                                        <strong>{details.accuracy}</strong>
                                      </span>
                                      <span class="selected-move-stat">
                                        <span>PP</span>
                                        <strong>{details.pp}</strong>
                                      </span>
                                      <span class="selected-move-stat">
                                        <span>Priority</span>
                                        <strong>{details.priority}</strong>
                                      </span>
                                    </span>
                                    <span class="selected-move-desc">{details.description}</span>
                                  </button>
                                  <button
                                    type="button"
                                    class="button button-small button-icon-only selected-move-remove"
                                    aria-label={`Remove ${move}`}
                                    title={`Remove ${move}`}
                                    disabled={editLocked}
                                    onClick={() => handleMoveRemove(move)}
                                  >
                                    <Icon name="close" class="button-icon" />
                                  </button>
                                </li>
                              );
                            })}
                            {selectedSet.moves.length < 4 && !moveSearchOpen && (
                              <li class="selected-move-add-item">
                                <button
                                  type="button"
                                  class="add-move-slot"
                                  aria-label="Add move"
                                  title="Add move"
                                  disabled={editLocked}
                                  onClick={() => openMoveSearch(null)}
                                >
                                  <Icon name="plus" class="button-icon" />
                                </button>
                              </li>
                            )}
                          </ul>
                          {moveSearchOpen && (
                            <div class="move-search-overlay">
                              <button
                                type="button"
                                class="move-search-backdrop"
                                aria-label="Close move search"
                                tabIndex={-1}
                                onClick={closeMoveSearch}
                              />
                              <section
                                class="move-search-popup state-panel"
                                role="dialog"
                                aria-modal="true"
                                aria-label={
                                  moveReplaceIndex === null ? 'Search moves' : 'Replace move'
                                }
                              >
                                <div class="move-search-popup-head">
                                  <h5>
                                    {moveReplaceIndex === null ? 'Add a move' : 'Replace move'}
                                  </h5>
                                </div>
                                <div class="move-search-panel">
                                  <SearchFilterInput
                                    inputRef={moveSearchInputRef}
                                    id="move-search"
                                    kind="move"
                                    ariaLabel="Move search"
                                    value={moveQuery}
                                    disabled={editLocked}
                                    placeholder="Search moves — type:fire category:special power>=80"
                                    onValueChange={setMoveQuery}
                                    onFocusChange={(focused) => {
                                      if (focused) setMoveFocused(true);
                                    }}
                                  />
                                  {moveFocused && (
                                    <div
                                      class="move-picker"
                                      role="group"
                                      aria-label="Legal move results"
                                    >
                                      {filteredMoves
                                        .filter((move) => {
                                          if (moveReplaceIndex === null) return true;
                                          const target = selectedSet.moves[moveReplaceIndex];
                                          if (move === target) return false;
                                          return !selectedSet.moves.includes(move);
                                        })
                                        .map((move) => (
                                          <MovePickerCard
                                            key={move}
                                            name={move}
                                            disabled={editLocked}
                                            onSelect={handleMovePick}
                                          />
                                        ))}
                                    </div>
                                  )}
                                </div>
                              </section>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  {addPokemonOpen && (
                    <div class="move-search-overlay add-pokemon-overlay">
                      <button
                        type="button"
                        class="move-search-backdrop"
                        aria-label="Close add Pokémon"
                        tabIndex={-1}
                        onClick={closeAddPokemon}
                      />
                      <section
                        class="move-search-popup add-pokemon-popup state-panel"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Add a Pokémon"
                      >
                        <div class="move-search-popup-head">
                          <h5>Add a Pokémon</h5>
                        </div>
                        <div class="add-pokemon-search">
                          <SearchFilterInput
                            inputRef={addPokemonInputRef}
                            id="add-pokemon-search"
                            kind="species"
                            ariaLabel="Pokémon search"
                            value={addSpeciesQuery}
                            disabled={editLocked}
                            placeholder={
                              monotypeFormat
                                ? `Search ${draft.sharedType} species — type:flying speed>=100 ability:levitate`
                                : 'Search species — type:water speed>=100 ability:levitate'
                            }
                            onValueChange={setAddSpeciesQuery}
                            onFocusChange={(focused) => {
                              if (focused) setAddSpeciesFocused(true);
                            }}
                          />
                          {addSpeciesFocused && (
                            <>
                              {addIneligibleSpecies && (
                                <p class="picker-note" role="status">
                                  {addIneligibleSpecies.name} is not eligible for {draft.sharedType}{' '}
                                  teams (types:{' '}
                                  {getSpeciesTypes(addIneligibleSpecies.name).join(', ')}).
                                </p>
                              )}
                              <div
                                class="species-picker"
                                role="group"
                                aria-label="Add Pokémon results"
                              >
                                {addSpeciesResults.map((species) => (
                                  <SpeciesPickerCard
                                    key={species.id}
                                    name={species.name}
                                    disabled={editLocked}
                                    onSelect={handleAddSpeciesSelect}
                                  />
                                ))}
                              </div>
                              {addSpeciesResults.length === 0 && !addIneligibleSpecies && (
                                <p class="picker-note">
                                  {monotypeFormat
                                    ? 'No eligible species match that search.'
                                    : 'No species match that search.'}
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      </section>
                    </div>
                  )}
                </>
              </div>
            )}
          </section>
        </div>
      )}

      {editorMode === 'import' && (
        <section
          class="team-level-panel state-panel import-export-tab"
          role="tabpanel"
          id="team-panel-import"
          aria-labelledby="team-panel-tab-import"
        >
          <p class="picker-note">
            Standard Pokémon Showdown team text. Paste or edit it below, then click Import to
            replace the team; Copy copies what is in this box.
          </p>
          <div class="import-export-box">
            <div class="import-export-actions">
              <button
                type="button"
                class="button button-small button-icon-only"
                aria-label="Paste from clipboard"
                title="Paste from clipboard"
                disabled={editLocked}
                onClick={() => {
                  void pasteImportText();
                }}
              >
                <Icon name="clipboard" class="button-icon" />
              </button>
              <button
                type="button"
                class="button button-small button-icon-only"
                aria-label="Copy Showdown text"
                title="Copy Showdown text"
                onClick={() => {
                  void copyExportText();
                }}
              >
                <Icon name="copy" class="button-icon" />
              </button>
              <button
                type="button"
                class="button button-small button-primary-soft import-button"
                disabled={editLocked}
                onClick={handleImport}
              >
                Import
              </button>
            </div>
            <textarea
              id="showdown-team-text"
              aria-label="Showdown import and export text"
              rows={16}
              value={transferText}
              disabled={editLocked}
              placeholder="Paste a team copied from Pokémon Showdown here"
              onInput={(event) => {
                setImportText(event.currentTarget.value);
                setTransferStatus(null);
              }}
              onPaste={(event) => {
                const pasted = event.clipboardData?.getData('text/plain');
                if (typeof pasted === 'string' && pasted.length > 0) {
                  // Pasting team text replaces the whole box so it can never append to existing text.
                  event.preventDefault();
                  setImportText(pasted);
                  setTransferStatus(null);
                }
              }}
            />
          </div>
          {transferStatus && (
            <p
              class={`transfer-status ${transferStatus.kind === 'error' ? 'is-error' : 'is-ok'}`}
              role={transferStatus.kind === 'error' ? 'alert' : 'status'}
              aria-live="polite"
            >
              {transferStatus.text}
            </p>
          )}
        </section>
      )}

      {editorMode === 'analyze' && (
        <section
          class="team-level-panel state-panel analyze-tab"
          role="tabpanel"
          id="team-panel-analyze"
          aria-labelledby="team-panel-tab-analyze"
        >
          <TeamStudy team={draft} embedded blocked={editLocked} />
        </section>
      )}
    </section>
  );
}
