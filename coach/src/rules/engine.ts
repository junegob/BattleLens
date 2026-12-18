// Deterministic retrospective coach engine: normalizes server lines, updates revealed state,
// dispatches rules in server/manifest order, and composes cards. No randomness, time, network,
// or AI is used anywhere in this module.

import { toID } from '@pkmn/dex';

import { BattleTracker } from '../protocol/battle-tracker';
import { CardDraft, groupCardsByTurn, type CardSide } from '../cards/compose';
import type { CoachCard, CoachResult, ReferenceEntry, TurnGroup } from '../cards/types';
import { canonicalSpeciesName, getDex, getMove, getSpecies } from '../dex';
import { buildReferenceEntries, buildReferenceEntry, referenceRef } from '../reference/entries';
import {
  WEATHER_ALIASES,
  WEATHER_INFO,
  capFirst,
  statLabel,
  stripConditionPrefix,
  stripMovePrefix,
} from '../reference/labels';
import type {
  BattleEvent,
  BattleProjection,
  DetailItem,
  ReportedEffect,
  SideRef,
  Stat,
} from '../protocol/types';
import { effectivenessDisplay, effectivenessWord, moveTypeMultiplier } from './effectiveness';
import {
  effectArgName,
  parseEffectPrefix,
  parseHpCondition,
  parseIdent,
  parseLine,
} from './normalize';
import { RULE_IDS, RULES } from './registry';
import type {
  ActionInfo,
  CardSpec,
  HpChange,
  LineData,
  RuleContext,
  RuleFiring,
  RuleId,
  SideId,
  TriggerInfo,
} from './types';

interface SlotState {
  sideId: SideId;
  slot: 'a' | 'b';
  nickname: string;
  species: string;
  hp: number;
  hpMax: number;
  status: string | null;
  boosts: Record<string, number>;
  teraType: string | null;
  types: string[];
  terastallized: boolean;
  roostApplied?: boolean;
}

function speciesTypes(speciesName: string): string[] {
  const species = getSpecies(speciesName);
  return species.exists ? [...species.types] : [];
}

const VARIABLE_TYPE_MOVES = new Set([
  'weatherball',
  'terrainpulse',
  'revelationdance',
  'terablast',
  'ragingbull',
  'judgment',
  'multiattack',
  'technoblast',
  'hiddenpower',
  'naturalgift',
]);

/** Moves whose damage is fixed/HP-based and ignores type effectiveness. */
const FIXED_DAMAGE_MOVES = new Set([
  'seismictoss',
  'nightshade',
  'dragonrage',
  'sonicboom',
  'superfang',
  'endeavor',
  'counter',
  'mirrorcoat',
  'metalburst',
  'bide',
  'psywave',
  'finalgambit',
  'painsplit',
  'naturesmadness',
  'ruination',
  'guardianofalola',
]);

const SKIP_COMMANDS = new Set([
  'init',
  'title',
  'gametype',
  'teamsize',
  'gen',
  'tier',
  'rated',
  'rule',
  'clearpoke',
  'poke',
  'teampreview',
  'start',
  'inactive',
  'inactiveoff',
  'badge',
  'seed',
  'done',
  't:',
  'j',
  'J',
  'l',
  'L',
  'n',
  'N',
  'name',
  'users',
  'join',
  'leave',
  'c',
  'c:',
  'chat',
  'raw',
  'html',
  'uhtml',
  'uhtmlchange',
  'pm',
  ':',
  '-anim',
  'updatepoke',
  'swap',
]);

const RESIDUAL_CAUSE_SET = new Set([
  'psn',
  'tox',
  'brn',
  'sandstorm',
  'hail',
  'snowscape',
  'item: leftovers',
  'item: black sludge',
  'item: sticky barb',
  'ability: bad dreams',
  'ability: ice body',
  'ability: rain dish',
  'ability: dry skin',
  'ability: solar power',
  'grassy terrain',
  'move: wish',
  'move: infestation',
  'move: magma storm',
  'move: whirlpool',
  'move: fire spin',
  'move: sand tomb',
  'move: bind',
  'move: wrap',
  'move: clamp',
  'move: snap trap',
  'move: thunder cage',
  'leech seed',
  'move: leech seed',
  'salt cure',
  'curse',
]);

const RESIDUAL_ABILITY_IDS = new Set(['speedboost', 'moody']);

const PROTECT_MOVE_IDS = new Set([
  'protect',
  'detect',
  'kingsshield',
  'spikyshield',
  'banefulbunker',
  'burningbulwark',
  'silktrap',
  'obstruct',
]);

const TARGET_LABELS: Record<string, string> = {
  normal: 'One target',
  any: 'One target',
  adjacentFoe: 'One target',
  randomNormal: 'One target',
  self: 'The user',
  allAdjacentFoes: 'All adjacent opponents',
  allAdjacent: 'All adjacent Pokémon',
  all: 'All Pokémon on the field',
  allySide: "The user's side",
  foeSide: "The opponent's side",
  allyTeam: "The user's team",
  adjacentAlly: 'An adjacent ally',
  adjacentAllyOrSelf: 'An adjacent ally or the user',
  scripted: 'Special',
};

function targetText(target: string): string {
  return TARGET_LABELS[target] ?? (target || 'One target');
}

function emptyBoosts(): Record<string, number> {
  return { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 };
}

function clampStage(value: number): number {
  return Math.max(-6, Math.min(6, value));
}

function percentOf(amount: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((amount / max) * 100)));
}

export class CoachEngine implements RuleContext {
  private readonly tracker: BattleTracker;
  private readonly drafts: CardDraft[] = [];
  private readonly firings: RuleFiring[] = [];
  private readonly rawLines: string[] = [];
  private readonly events: BattleEvent[] = [];
  private readonly slots = new Map<string, SlotState>();
  private readonly knockoutCauses = new Map<string, string>();
  /** Sides whose active Pok�mon currently has the Leech Seed volatile. */
  private readonly leechSeededSides = new Set<SideId>();
  private readonly usedIds = new Set<string>();
  private readonly returnedRevisions = new Map<CardDraft, number>();

  private playerNames: { p1: string | null; p2: string | null } = { p1: null, p2: null };
  private selfSideId: SideId = 'p1';
  private readonly playerNameId: string | null;
  private currentTurn = 0;
  private residualMode = false;
  private actionInfo: ActionInfo | null = null;
  private triggerInfo: TriggerInfo | null = null;
  private currentLine: LineData = { raw: '', cmd: '', args: [], kw: {}, from: null, of: null };
  private currentEventInternal: BattleEvent = {
    id: 'e0',
    turn: 0,
    kind: 'unknown',
    actor: null,
    target: null,
    rawMessage: '',
    parsed: { type: 'raw', raw: '' },
    reportedEffects: [],
    seq: 0,
  };
  private activeRuleId: RuleId = 'generic.fallback';
  private currentHpChange: HpChange | null = null;
  private pendingReasonValue: string | null = null;
  private consumedLine = false;
  private lastMoveNameValue: string | null = null;
  private lastMoveEventId: string | null = null;
  private lastFormChange: { key: string; fromSpecies: string; toSpecies: string } | null = null;
  private eventSeq = 0;

  constructor(_format: string = 'gen9monotype', player: SideId = 'p1', playerName?: string) {
    this.selfSideId = player;
    this.playerNameId = playerName ? toID(playerName) : null;
    this.tracker = new BattleTracker({ player, playerName });
  }

  // ---- RuleContext getters ----

  get ruleId(): RuleId {
    return this.activeRuleId;
  }

  get event(): BattleEvent {
    return this.currentEventInternal;
  }

  get line(): LineData {
    return this.currentLine;
  }

  get turn(): number {
    return this.currentTurn;
  }

  get selfSide(): SideId {
    return this.selfSideId;
  }

  get players(): { p1: string | null; p2: string | null } {
    return { p1: this.playerNames.p1, p2: this.playerNames.p2 };
  }

  get projection(): BattleProjection {
    return this.tracker.getProjection();
  }

  get residual(): boolean {
    return this.residualMode;
  }

  get action(): ActionInfo | null {
    return this.actionInfo;
  }

  get trigger(): TriggerInfo | null {
    return this.triggerInfo;
  }

  get hpChange(): HpChange | null {
    return this.currentHpChange;
  }

  get pendingReason(): string | null {
    return this.pendingReasonValue;
  }

  // ---- Public session API ----

  pushServerMessage(rawMessage: string): CoachCard[] {
    const normalized = rawMessage.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (const raw of normalized.split('\n')) {
      if (raw === '') continue;
      this.processLine(raw);
    }
    const out: CoachCard[] = [];
    for (const draft of this.drafts) {
      const last = this.returnedRevisions.get(draft);
      if (last === draft.revision) continue;
      this.returnedRevisions.set(draft, draft.revision);
      out.push(draft.toCard());
    }
    return out;
  }

  pushLog(log: string): CoachCard[] {
    return this.pushServerMessage(log);
  }

  getProjection(): BattleProjection {
    return this.tracker.getProjection();
  }

  getLog(): string {
    return this.rawLines.join('\n');
  }

  getCards(): CoachCard[] {
    return this.drafts.map((draft) => draft.toCard());
  }

  getTurns(): TurnGroup[] {
    return groupCardsByTurn(this.getCards());
  }

  getReferenceEntries(): ReferenceEntry[] {
    const refs = this.drafts.flatMap((draft) => draft.getRefs());
    return buildReferenceEntries(refs);
  }

  getFirings(): RuleFiring[] {
    return this.firings.map((firing) => ({ ...firing, cardIds: [...firing.cardIds] }));
  }

  getEvents(): BattleEvent[] {
    return this.events.map((event) => ({
      ...event,
      reportedEffects: event.reportedEffects.map((effect) => ({ ...effect })),
    }));
  }

  toResult(): CoachResult {
    return {
      battle: this.getProjection(),
      cards: this.getCards(),
      turns: this.getTurns(),
      referenceEntries: this.getReferenceEntries(),
    };
  }

  // ---- RuleContext helpers ----

  private remapExistingEventSides(): void {
    const swapSide = (side: 'self' | 'opponent'): 'self' | 'opponent' =>
      side === 'self' ? 'opponent' : 'self';
    const swapRef = (ref: SideRef | null): SideRef | null =>
      ref ? { ...ref, side: swapSide(ref.side) } : null;
    for (const event of this.events) {
      event.actor = swapRef(event.actor);
      event.target = swapRef(event.target);
      if (event.parsed.type === 'move' && event.parsed.target) {
        event.parsed = { ...event.parsed, target: swapRef(event.parsed.target)! };
      }
      event.reportedEffects = event.reportedEffects.map((effect) => {
        if (effect.type === 'field') {
          return effect.side ? { ...effect, side: swapSide(effect.side) } : effect;
        }
        return { ...effect, target: swapRef(effect.target)! };
      });
    }
  }

  sideOf(ident: string): SideRef | null {
    const parsed = parseIdent(ident);
    if (!parsed) return null;
    const side = parsed.sideId === this.selfSideId ? 'self' : 'opponent';
    return parsed.slot ? { side, slot: parsed.slot } : { side };
  }

  sideIdOf(ident: string): SideId | null {
    return parseIdent(ident)?.sideId ?? null;
  }

  typesOf(ident: string): string[] {
    const parsed = parseIdent(ident);
    if (!parsed) return [];
    const slot = this.findSlot(parsed);
    if (slot) return [...slot.types];
    return speciesTypes(parsed.nickname);
  }

  displayName(ident: string): string {
    const parsed = parseIdent(ident);
    if (!parsed) return ident;
    const slot = this.findSlot(parsed);
    if (slot) return slot.species;
    return parsed.nickname || ident;
  }

  subject(ident: string): string {
    const parsed = parseIdent(ident);
    const sideWord = parsed && parsed.sideId === this.selfSideId ? 'your' : 'the opposing';
    return `${sideWord} ${this.displayName(ident)}`;
  }

  subjectRef(ref: SideRef): string {
    const sideWord = ref.side === 'self' ? 'your' : 'the opposing';
    const sideId: SideId =
      ref.side === 'self' ? this.selfSideId : this.otherSideId(this.selfSideId);
    if (ref.slot) {
      const slot = this.slots.get(`${sideId}${ref.slot}`);
      if (slot) return `${sideWord} ${slot.species}`;
    }
    const projection = this.projection;
    const active = ref.side === 'self' ? projection.actives.self : projection.actives.opponent;
    return `${sideWord} ${active?.species ?? 'Pokémon'}`;
  }

  hpState(ident: string): { hp: number; hpMax: number; percent: number } | null {
    const parsed = parseIdent(ident);
    if (!parsed) return null;
    const slot = this.findSlot(parsed);
    if (!slot) return null;
    return { hp: slot.hp, hpMax: slot.hpMax, percent: percentOf(slot.hp, slot.hpMax) };
  }

  stage(stat: string, ident: string): number {
    const parsed = parseIdent(ident);
    if (!parsed) return 0;
    const slot = this.findSlot(parsed);
    return slot ? (slot.boosts[stat.toLowerCase()] ?? 0) : 0;
  }

  lastMoveName(): string | null {
    return this.lastMoveNameValue;
  }

  lastKnockoutCause(ident: string): string | null {
    const parsed = parseIdent(ident);
    const key = parsed ? this.slotKey(parsed) : null;
    if (key && this.knockoutCauses.has(key)) return this.knockoutCauses.get(key) ?? null;
    return this.knockoutCauses.get(ident) ?? null;
  }

  createCard(spec: CardSpec): CardDraft {
    const key = spec.key ?? spec.ruleId ?? 'generic';
    const id = this.generateCardId(key);
    const draft = new CardDraft({
      id,
      category: spec.category,
      side: spec.side,
      title: spec.title,
      summaryBase: spec.summaryBase,
      turn: this.currentTurn,
      eventIds: spec.eventIds ?? [this.currentEventInternal.id],
      rawMessage: spec.rawMessage ?? null,
    });
    this.drafts.push(draft);
    return draft;
  }

  generateCardId(ruleIdOrKey: string): string {
    const base = `card-${ruleIdOrKey}-${this.currentEventInternal.id}`;
    if (!this.usedIds.has(base)) {
      this.usedIds.add(base);
      return base;
    }
    let suffix = 2;
    while (this.usedIds.has(`${base}-${suffix}`)) suffix += 1;
    const id = `${base}-${suffix}`;
    this.usedIds.add(id);
    return id;
  }

  setAction(action: ActionInfo): void {
    this.actionInfo = action;
  }

  beginTrigger(info: TriggerInfo): void {
    this.triggerInfo = info;
  }

  contributeAction(contribution: Parameters<CardDraft['apply']>[0]): void {
    if (this.actionInfo) this.actionInfo.draft.apply(contribution);
  }

  contributeTrigger(contribution: Parameters<CardDraft['apply']>[0]): void {
    if (this.triggerInfo) this.triggerInfo.draft.apply(contribution);
  }

  contributeBoth(contribution: Parameters<CardDraft['apply']>[0]): void {
    this.contributeAction(contribution);
    this.contributeTrigger(contribution);
  }

  consume(): void {
    this.consumedLine = true;
  }

  wasConsumed(): boolean {
    return this.consumedLine;
  }

  // ---- Engine internals ----

  private otherSideId(sideId: SideId): SideId {
    return sideId === 'p1' ? 'p2' : 'p1';
  }

  private slotKey(parsed: NonNullable<ReturnType<typeof parseIdent>>): string | null {
    return parsed.slot ? `${parsed.sideId}${parsed.slot}` : null;
  }

  private findSlot(parsed: NonNullable<ReturnType<typeof parseIdent>>): SlotState | null {
    const key = this.slotKey(parsed);
    if (key) return this.slots.get(key) ?? null;
    const wanted = parsed.nickname.toLowerCase();
    if (!wanted) return null;
    for (const slot of this.slots.values()) {
      if (slot.sideId !== parsed.sideId) continue;
      if (slot.nickname.toLowerCase() === wanted || slot.species.toLowerCase() === wanted) {
        return slot;
      }
    }
    return null;
  }

  private ensureSlot(ident: string, assumeFullHp = true): SlotState | null {
    const parsed = parseIdent(ident);
    if (!parsed) return null;
    const key = this.slotKey(parsed);
    if (!key) return this.findSlot(parsed);
    let slot = this.slots.get(key);
    if (!slot) {
      slot = {
        sideId: parsed.sideId,
        slot: parsed.slot!,
        nickname: parsed.nickname,
        species: parsed.nickname,
        hp: assumeFullHp ? 100 : 0,
        hpMax: 100,
        status: null,
        boosts: emptyBoosts(),
        teraType: null,
        types: speciesTypes(parsed.nickname),
        terastallized: false,
      };
      this.slots.set(key, slot);
    }
    return slot;
  }

  private closeAction(): void {
    this.actionInfo = null;
  }

  private closeTrigger(): void {
    this.triggerInfo = null;
  }

  private resetForPrimary(): void {
    this.residualMode = false;
    this.closeAction();
    this.closeTrigger();
  }

  private isResidualStart(line: LineData): boolean {
    const cmd = line.cmd;
    if (cmd === '-weather') {
      if (line.kw.upkeep) return true;
      return (line.args[0] ?? '') === 'none';
    }
    if (cmd === '-fieldend') return true;
    if (cmd === '-sideend') {
      const name = toID(stripConditionPrefix(stripMovePrefix(line.args[1] ?? '')));
      return (
        name === 'tailwind' || name === 'reflect' || name === 'lightscreen' || name === 'auroraveil'
      );
    }
    if (cmd === '-damage' || cmd === '-heal') {
      const cause = (line.from ?? '').trim().toLowerCase();
      if (RESIDUAL_CAUSE_SET.has(cause)) return true;
      if (cause === 'item: leftovers' || cause === 'item: black sludge') return true;
      if (cause.startsWith('move: ') && RESIDUAL_CAUSE_SET.has(cause)) return true;
      // Binding moves with [partiallytrapped]
      if (cause.startsWith('move: ') && line.kw.partiallytrapped) return true;
      if (line.kw.partiallytrapped) return true;
      return false;
    }
    if (cmd === '-status') {
      return /^item:\s*(Flame Orb|Toxic Orb)$/i.test(line.from ?? '');
    }
    if (cmd === '-boost' || cmd === '-unboost') {
      const parsed = parseEffectPrefix(line.from ?? '');
      if (parsed.kind === 'ability' && RESIDUAL_ABILITY_IDS.has(toID(parsed.name))) return true;
      return false;
    }
    return false;
  }

  private processLine(raw: string): void {
    this.rawLines.push(raw);
    this.tracker.add(raw);
    if (raw === '' || raw === '|' || raw.startsWith('>')) return;

    const line = parseLine(raw);
    this.currentLine = line;
    this.consumedLine = false;
    this.currentHpChange = null;

    if (!raw.startsWith('|')) {
      // Non-protocol line: becomes a generic fallback card with the raw text.
      this.residualMode = false;
      const event = this.buildEvent(line, 'unknown');
      this.currentEventInternal = event;
      this.emitGeneric();
      return;
    }

    const cmd = line.cmd;

    if (cmd === 'player') {
      const side = line.args[0];
      const name = line.args[1];
      if ((side === 'p1' || side === 'p2') && typeof name === 'string' && name.length > 0) {
        this.playerNames[side] = name;
        if (this.playerNameId && toID(name) === this.playerNameId) {
          this.selfSideId = side;
        }
      }
      return;
    }
    if (cmd === 'request') {
      try {
        const json = JSON.parse(line.args[0] ?? '{}') as { side?: { id?: string } };
        const sideId = json.side?.id;
        if (sideId === 'p1' || sideId === 'p2') {
          if (this.selfSideId !== sideId) {
            this.remapExistingEventSides();
            this.selfSideId = sideId;
          }
        }
      } catch {
        // Malformed request JSON is ignored; projection stays revealed-only.
      }
      return;
    }
    if (cmd === '' || SKIP_COMMANDS.has(cmd)) return;

    if (cmd === 'upkeep') {
      this.residualMode = true;
      this.closeAction();
      this.closeTrigger();
      return;
    }

    if (cmd === 'faint') {
      this.closeTrigger();
      this.updateStateFromLine(line);
      const event = this.buildEvent(line, 'faint');
      this.currentEventInternal = event;
      this.dispatchRules(event);
      if (!this.consumedLine && !this.ruleFired(event)) {
        // faint rule always matches, but guard defensively
      }
      return;
    }

    if (cmd === 'move') {
      this.resetForPrimary();
      const event = this.buildEvent(line, 'move');
      this.currentEventInternal = event;
      this.lastMoveEventId = event.id;
      this.openMoveAction(line, event);
      return;
    }

    if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
      this.resetForPrimary();
      this.updateStateFromLine(line);
      const event = this.buildEvent(line, 'switch');
      this.currentEventInternal = event;
      this.dispatchRules(event);
      return;
    }

    if (cmd === 'cant') {
      this.resetForPrimary();
      this.updateStateFromLine(line);
      const event = this.buildEvent(line, 'other');
      this.currentEventInternal = event;
      this.dispatchRules(event);
      return;
    }

    if (cmd === 'turn') {
      this.resetForPrimary();
      this.resetTurnScopedTypes();
      const parsed = Number.parseInt(line.args[0] ?? '0', 10);
      this.currentTurn = Number.isFinite(parsed) && parsed > 0 ? parsed : this.currentTurn + 1;
      const event = this.buildEvent(line, 'turn');
      this.currentEventInternal = event;
      this.dispatchRules(event);
      return;
    }

    if (cmd === 'win' || cmd === 'tie') {
      this.resetForPrimary();
      const event = this.buildEvent(line, 'end');
      this.currentEventInternal = event;
      this.dispatchRules(event);
      this.pendingReasonValue = null;
      return;
    }

    // Leech Seed's end-of-turn heal is logged as a silent `-heal` without a `[from]` cause.
    // In the residual phase, a heal on one side while the opposing active is seeded is that
    // Leech Seed heal.
    if (line.cmd === '-heal' && !line.from && this.residualMode) {
      const healed = parseIdent(line.args[0] ?? '');
      if (healed && this.leechSeededSides.has(this.otherSideId(healed.sideId))) {
        line.from = 'move: Leech Seed';
      }
    }

    // Residual phase boundary: closes any open action/trigger before the line is explained.
    if (this.isResidualStart(line)) {
      this.residualMode = true;
      this.closeAction();
      this.closeTrigger();
      if (cmd === '-weather' && line.kw.upkeep) {
        // Weather-upkeep marker: no field-change card, but keep the event for animation cues.
        const event = this.buildEvent(line, 'other');
        this.currentEventInternal = event;
        return;
      }
    }

    this.updateStateFromLine(line);
    const event = this.buildEvent(line, this.eventKindFor(cmd));
    this.currentEventInternal = event;

    if (cmd === '-message' || cmd === 'message') {
      if (this.handleMessageLine(line, event)) return;
      // Fall through: unrecognised message becomes generic.
      this.emitGeneric();
      return;
    }

    const fired = this.dispatchRules(event);
    if (fired) return;

    if (this.handleContextualLine(line, event)) return;
    if (this.consumedLine) return;

    this.emitGeneric();
  }

  private ruleFired(_event: BattleEvent): boolean {
    return true;
  }

  private resetTurnScopedTypes(): void {
    for (const slot of this.slots.values()) {
      if (slot.roostApplied) {
        slot.types = speciesTypes(slot.species);
        slot.roostApplied = false;
      }
    }
  }

  private eventKindFor(cmd: string): BattleEvent['kind'] {
    if (cmd === 'win' || cmd === 'tie') return 'end';
    if (cmd === 'faint') return 'faint';
    if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') return 'switch';
    if (cmd === 'move') return 'move';
    if (cmd === 'turn') return 'turn';
    if (cmd.startsWith('-') || cmd === 'cant' || cmd === 'detailschange' || cmd === 'message') {
      return 'other';
    }
    return 'unknown';
  }

  private buildEvent(line: LineData, kindOverride?: BattleEvent['kind']): BattleEvent {
    const seq = this.eventSeq;
    this.eventSeq += 1;
    const id = `e${seq}`;
    const cmd = line.cmd;
    let kind: BattleEvent['kind'] = kindOverride ?? this.eventKindFor(cmd);
    let actor: SideRef | null = null;
    let target: SideRef | null = null;
    let parsed: BattleEvent['parsed'];
    let turn = this.currentTurn;

    const firstIdent = line.args[0] ?? '';
    if (cmd === 'move') {
      kind = 'move';
      actor = this.sideOf(firstIdent);
      const moveName = line.args[1] ?? '';
      const move = getMove(moveName);
      const targetArg = line.args[2] ?? '';
      const targetIdent = targetArg && targetArg !== 'null' ? targetArg : '';
      if (targetIdent) target = this.sideOf(targetIdent);
      const fromEffect = line.from ?? undefined;
      parsed = {
        type: 'move',
        name: moveName,
        moveId: move.exists ? move.id : toID(moveName),
        ...(target ? { target } : {}),
        ...(fromEffect ? { fromEffect } : {}),
      };
      target = target ?? null;
    } else if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
      kind = 'switch';
      actor = this.sideOf(firstIdent);
      const details = line.args[1] ?? '';
      let species = '';
      if (cmd === 'replace') {
        const parsedIdent = parseIdent(firstIdent);
        const existing = parsedIdent ? this.findSlot(parsedIdent) : null;
        species = canonicalSpeciesName(
          details.split(',')[0]!.trim() || existing?.species || parsedIdent?.nickname || firstIdent,
        );
      } else {
        species =
          canonicalSpeciesName(details.split(',')[0]!.trim()) || this.displayName(firstIdent);
      }
      const fromTag = (line.from ?? '').toLowerCase();
      let from: 'self' | 'opponent' | 'recycle' | undefined;
      if (fromTag === 'self') from = 'self';
      else if (fromTag === 'opponent') from = 'opponent';
      else if (fromTag === 'recycle') from = 'recycle';
      parsed = {
        type: 'switch',
        pokemon: firstIdent,
        species,
        ...(from ? { from } : {}),
      };
    } else if (cmd === 'faint') {
      kind = 'faint';
      target = null;
      actor = this.sideOf(firstIdent);
      parsed = { type: 'faint', pokemon: firstIdent };
    } else if (cmd === 'turn') {
      kind = 'turn';
      const n = Number.parseInt(line.args[0] ?? '0', 10);
      turn = Number.isFinite(n) ? n : this.currentTurn;
      parsed = { type: 'turn', turn };
    } else if (cmd === 'win' || cmd === 'tie') {
      kind = 'end';
      let winner: 'self' | 'opponent' | 'tie' | 'none' = 'none';
      if (cmd === 'tie') winner = 'tie';
      else {
        const arg = toID(line.args[0] ?? '');
        const p1 = toID(this.playerNames.p1 ?? '');
        const p2 = toID(this.playerNames.p2 ?? '');
        let winnerSide: SideId | null = null;
        if (p1 && arg === p1) winnerSide = 'p1';
        else if (p2 && arg === p2) winnerSide = 'p2';
        else if (arg === 'playera') winnerSide = 'p1';
        else if (arg === 'playerb') winnerSide = 'p2';
        winner = winnerSide ? (winnerSide === this.selfSideId ? 'self' : 'opponent') : 'none';
      }
      parsed = {
        type: 'end',
        winner,
        ...(this.pendingReasonValue ? { reason: this.pendingReasonValue } : {}),
      };
    } else if (cmd === '' || this.eventKindFor(cmd) === 'unknown') {
      kind = 'unknown';
      parsed = { type: 'raw', raw: line.raw };
    } else {
      kind = kindOverride ?? 'other';
      actor = this.sideOf(firstIdent);
      parsed = { type: 'other', subtype: cmd };
    }

    const reportedEffects = this.effectsFromLine(line);
    if (kind === 'other' && cmd.startsWith('-')) {
      const effectActor = actor;
      if (effectActor && !target) target = null;
    }

    const event: BattleEvent = {
      id,
      turn,
      kind,
      actor,
      target,
      rawMessage: line.raw,
      parsed,
      reportedEffects,
      seq,
      residual: this.residualMode,
    };
    this.events.push(event);
    return event;
  }

  private effectsFromLine(line: LineData): ReportedEffect[] {
    const effects: ReportedEffect[] = [];
    const cmd = line.cmd;
    const sideRef = (ident: string): SideRef | null => this.sideOf(ident);
    const statOf = (raw: string): Stat | null => {
      const stat = raw.toLowerCase() as Stat;
      return ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].includes(stat) ? stat : null;
    };
    if (cmd === '-damage' || cmd === '-heal') {
      const ref = sideRef(line.args[0] ?? '');
      const change = this.currentHpChange;
      if (ref && change) {
        effects.push({
          type: cmd === '-damage' ? 'damage' : 'heal',
          target: ref,
          amount: change.amount,
          hpAfter: change.after,
          hpMax: change.max,
          percent: change.percentAfter,
          ...(line.from ? { cause: line.from } : {}),
        });
      }
    } else if (cmd === '-status' || cmd === '-curestatus') {
      const ref = sideRef(line.args[0] ?? '');
      if (ref) {
        effects.push({
          type: cmd === '-status' ? 'status' : 'curestatus',
          target: ref,
          status: line.args[1] ?? '',
          ...(line.from ? { cause: line.from } : {}),
        });
      }
    } else if (cmd === '-boost' || cmd === '-unboost') {
      const ref = sideRef(line.args[0] ?? '');
      const stat = statOf(line.args[1] ?? '');
      const stages = Number.parseInt(line.args[2] ?? '0', 10);
      if (ref && stat) {
        effects.push({
          type: cmd === '-boost' ? 'boost' : 'unboost',
          target: ref,
          stat,
          stages,
          ...(line.from ? { cause: line.from } : {}),
        });
      }
    } else if (cmd === '-singleturn' || cmd === '-activate') {
      const rawName = stripMovePrefix(line.args[1] ?? '');
      const effectKey = rawName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (
        /^(protect|detect|kingsshield|spikyshield|banefulbunker|burningbulwark|silktrap|obstruct)$/.test(
          effectKey,
        )
      ) {
        const ref = sideRef(line.args[0] ?? '');
        if (ref) effects.push({ type: 'protect', target: ref, name: rawName });
      } else if (effectKey === 'substitute' && cmd === '-activate') {
        const ref = sideRef(line.args[0] ?? '');
        if (ref) effects.push({ type: 'substitute', target: ref, state: 'hold' });
      }
    } else if (cmd === '-start') {
      const rawName = stripMovePrefix(line.args[1] ?? '');
      if (toID(rawName) === 'substitute') {
        const ref = sideRef(line.args[0] ?? '');
        if (ref) effects.push({ type: 'substitute', target: ref, state: 'start' });
      }
    } else if (cmd === '-end') {
      const rawName = stripMovePrefix(line.args[1] ?? '');
      if (toID(rawName) === 'substitute') {
        const ref = sideRef(line.args[0] ?? '');
        if (ref) effects.push({ type: 'substitute', target: ref, state: 'end' });
      }
    } else if (cmd === 'faint') {
      const ref = sideRef(line.args[0] ?? '');
      if (ref) effects.push({ type: 'faint', target: ref });
    } else if (cmd === '-immune' || cmd === '-miss' || cmd === '-fail') {
      const ref = sideRef(line.args[0] ?? '');
      if (ref) {
        const type = cmd === '-immune' ? 'immune' : cmd === '-miss' ? 'miss' : 'fail';
        effects.push({
          type,
          target: ref,
          ...(line.from ? { cause: line.from } : {}),
        });
      }
    } else if (cmd === 'cant') {
      const ref = sideRef(line.args[0] ?? '');
      if (ref) effects.push({ type: 'cant', target: ref, cause: line.args[1] ?? '' });
    } else if (cmd === '-weather') {
      const name = line.args[0] ?? '';
      if (name) {
        effects.push({
          type: 'field',
          effect: 'weather',
          name,
          state: line.kw.upkeep ? 'upkeep' : name === 'none' ? 'end' : 'start',
        });
      }
    } else if (cmd === '-fieldstart' || cmd === '-fieldend') {
      const name = stripMovePrefix(line.args[0] ?? '');
      effects.push({
        type: 'field',
        effect: 'terrain',
        name,
        state: cmd === '-fieldstart' ? 'start' : 'end',
      });
    } else if (cmd === '-sidestart' || cmd === '-sideend') {
      const sideRefVal = sideRef(line.args[0] ?? '');
      const name = stripMovePrefix(line.args[1] ?? '');
      const id = toID(name);
      const effectType =
        id === 'tailwind'
          ? 'tailwind'
          : ['reflect', 'lightscreen', 'auroraveil'].includes(id)
            ? 'screen'
            : 'hazard';
      if (sideRefVal) {
        effects.push({
          type: 'field',
          effect: effectType,
          name,
          side: sideRefVal.side,
          state: cmd === '-sidestart' ? 'start' : 'end',
        });
      }
    } else if (cmd === '-item' || cmd === '-enditem' || cmd === '-endability') {
      const ref = sideRef(line.args[0] ?? '');
      if (ref) {
        effects.push({
          type: cmd === '-item' ? 'volatile' : cmd === '-enditem' ? 'enditem' : 'endability',
          target: ref,
          name: line.args[1] ?? '',
        });
      }
    }
    return effects;
  }

  private updateStateFromLine(line: LineData): void {
    const cmd = line.cmd;
    const args = line.args;
    this.lastFormChange = null;
    if (cmd === 'switch' || cmd === 'drag') {
      const parsed = parseIdent(args[0] ?? '');
      const key = parsed ? this.slotKey(parsed) : null;
      if (!parsed || !key) return;
      this.leechSeededSides.delete(parsed.sideId);
      const details = args[1] ?? '';
      const species = canonicalSpeciesName(details.split(',')[0]!.trim()) || parsed.nickname;
      const hpParsed = parseHpCondition(args[2] ?? '');
      const hpMax = hpParsed.hpMax ?? 100;
      this.slots.set(key, {
        sideId: parsed.sideId,
        slot: parsed.slot!,
        nickname: parsed.nickname,
        species,
        hp: hpParsed.fainted ? 0 : hpParsed.hp,
        hpMax,
        status: hpParsed.status,
        boosts: emptyBoosts(),
        teraType: null,
        types: speciesTypes(species),
        terastallized: false,
      });
      this.knockoutCauses.delete(key);
      return;
    }
    if (cmd === 'replace') {
      const parsed = parseIdent(args[0] ?? '');
      const key = parsed ? this.slotKey(parsed) : null;
      if (!parsed || !key) return;
      const details = args[1] ?? '';
      const species = canonicalSpeciesName(details.split(',')[0]!.trim());
      const slot = this.slots.get(key);
      if (slot) {
        if (species) {
          slot.species = species;
          slot.types = speciesTypes(species);
          slot.terastallized = false;
          slot.roostApplied = false;
        }
        slot.nickname = parsed.nickname;
      } else if (species) {
        this.slots.set(key, {
          sideId: parsed.sideId,
          slot: parsed.slot!,
          nickname: parsed.nickname,
          species,
          hp: 100,
          hpMax: 100,
          status: null,
          boosts: emptyBoosts(),
          teraType: null,
          types: speciesTypes(species),
          terastallized: false,
        });
      }
      this.knockoutCauses.delete(key);
      return;
    }
    if (cmd === 'detailschange' || cmd === '-formechange') {
      const parsed = parseIdent(args[0] ?? '');
      const slot = parsed ? this.findSlot(parsed) : null;
      const species = canonicalSpeciesName((args[1] ?? '').split(',')[0]!.trim());
      if (slot && species) {
        const key = parsed ? this.slotKey(parsed) : null;
        const fromSpecies = slot.species;
        slot.species = species;
        slot.types = speciesTypes(species);
        if (key) this.lastFormChange = { key, fromSpecies, toSpecies: species };
      }
      return;
    }
    if (cmd === '-damage' || cmd === '-heal' || cmd === '-sethp') {
      const ident = args[0] ?? '';
      const parsedHp = parseHpCondition(args[1] ?? '');
      const slot = this.ensureSlot(ident);
      if (!slot) return;
      const hpMax = parsedHp.hpMax ?? (slot.hpMax > 0 ? slot.hpMax : 100);
      const hpAfter = parsedHp.fainted ? 0 : parsedHp.hp;
      let before: number;
      if (cmd === '-heal') {
        before = Math.min(slot.hp <= 0 ? hpAfter : slot.hp, hpAfter);
        if (slot.hp === 0 && slot.hpMax === 100 && parsedHp.hpMax === null) before = hpAfter;
      } else if (cmd === '-sethp') {
        before = slot.hp;
      } else {
        before = slot.hp > 0 ? slot.hp : hpAfter;
      }
      const amount =
        cmd === '-heal' ? Math.max(0, hpAfter - before) : Math.max(0, before - hpAfter);
      slot.hp = hpAfter;
      slot.hpMax = hpMax;
      if (parsedHp.fainted) {
        slot.status = null;
      } else if (parsedHp.status) {
        slot.status = parsedHp.status;
      }
      const kind: HpChange['kind'] =
        cmd === '-damage' ? 'damage' : cmd === '-heal' ? 'heal' : 'sethp';
      this.currentHpChange = {
        ident,
        kind,
        before,
        after: hpAfter,
        max: hpMax,
        amount,
        percentAfter: percentOf(hpAfter, hpMax),
      };
      if (cmd === '-damage' && hpAfter <= 0) {
        const key = `${slot.sideId}${slot.slot}`;
        const cause = this.knockoutCauseFor(line);
        if (cause) this.knockoutCauses.set(key, cause);
      }
      return;
    }
    if (cmd === '-status') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (slot) slot.status = args[1] ?? slot.status;
      return;
    }
    if (cmd === '-curestatus') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (slot) slot.status = null;
      return;
    }
    if (cmd === '-boost' || cmd === '-unboost' || cmd === '-setboost') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (!slot) return;
      const stat = (args[1] ?? '').toLowerCase();
      const value = Number.parseInt(args[2] ?? '0', 10);
      const delta = Number.isFinite(value) ? value : 0;
      if (cmd === '-boost') slot.boosts[stat] = clampStage((slot.boosts[stat] ?? 0) + delta);
      else if (cmd === '-unboost') slot.boosts[stat] = clampStage((slot.boosts[stat] ?? 0) - delta);
      else slot.boosts[stat] = clampStage(delta);
      return;
    }
    if (cmd === '-clearboost') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (slot) slot.boosts = emptyBoosts();
      return;
    }
    if (cmd === '-clearnegativeboost') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (slot) {
        for (const key of Object.keys(slot.boosts)) {
          if ((slot.boosts[key] ?? 0) < 0) slot.boosts[key] = 0;
        }
      }
      return;
    }
    if (cmd === '-clearpositiveboost') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (slot) {
        for (const key of Object.keys(slot.boosts)) {
          if ((slot.boosts[key] ?? 0) > 0) slot.boosts[key] = 0;
        }
      }
      return;
    }
    if (cmd === '-clearallboost') {
      for (const slot of this.slots.values()) slot.boosts = emptyBoosts();
      return;
    }
    if (cmd === '-invertboost') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (slot) {
        for (const key of Object.keys(slot.boosts)) {
          slot.boosts[key] = clampStage(-(slot.boosts[key] ?? 0));
        }
      }
      return;
    }
    if (cmd === '-terastallize') {
      const slot = this.ensureSlot(args[0] ?? '');
      const teraType = args[1] ?? null;
      if (slot) {
        slot.teraType = teraType;
        slot.terastallized = Boolean(teraType);
        if (teraType) slot.types = [teraType];
      }
      return;
    }
    if (cmd === '-end') {
      const parsed = parseIdent(args[0] ?? '');
      if (parsed && toID(stripMovePrefix(args[1] ?? '')) === 'leechseed') {
        this.leechSeededSides.delete(parsed.sideId);
      }
      return;
    }
    if (cmd === '-start') {
      const slot = this.ensureSlot(args[0] ?? '');
      if (!slot) return;
      if (toID(stripMovePrefix(args[1] ?? '')) === 'leechseed') {
        this.leechSeededSides.add(slot.sideId);
      }
      const effect = (args[1] ?? '').toLowerCase();
      const newType = args[2] ?? '';
      if (effect === 'typechange' && newType) {
        slot.types = [newType];
      } else if (
        effect === 'typeadd' &&
        newType &&
        !slot.types.some((type) => toID(type) === toID(newType))
      ) {
        slot.types.push(newType);
      }
      return;
    }
    if (cmd === '-singleturn') {
      const effect = stripMovePrefix(args[1] ?? '').toLowerCase();
      if (effect === 'roost') {
        const slot = this.ensureSlot(args[0] ?? '');
        if (slot && slot.types.some((type) => toID(type) === 'flying')) {
          slot.types = slot.types.filter((type) => toID(type) !== 'flying');
          slot.roostApplied = true;
        }
      }
      return;
    }
    if (cmd === '-transform') {
      const parsed = parseIdent(args[0] ?? '');
      const slot = parsed ? this.findSlot(parsed) : null;
      if (slot) {
        const targetIdent = args[1] ?? '';
        const targetName = this.displayName(targetIdent);
        if (targetName) {
          slot.species = targetName;
          const targetParsed = parseIdent(targetIdent);
          const targetSlot = targetParsed ? this.findSlot(targetParsed) : null;
          slot.types = targetSlot ? [...targetSlot.types] : speciesTypes(targetName);
        }
      }
      return;
    }
    if (cmd === 'faint') {
      const parsed = parseIdent(args[0] ?? '');
      const slot = parsed ? this.findSlot(parsed) : null;
      if (parsed) this.leechSeededSides.delete(parsed.sideId);
      if (slot) {
        slot.hp = 0;
        slot.status = null;
      }
      return;
    }
  }

  private knockoutCauseFor(line: LineData): string | null {
    const from = line.from;
    if (from) {
      const parsed = parseEffectPrefix(from);
      if (parsed.kind === 'item' || parsed.kind === 'ability' || parsed.kind === 'move') {
        return parsed.name;
      }
      const lower = from.trim().toLowerCase();
      if (lower === 'psn') return 'poison';
      if (lower === 'tox') return 'bad poison';
      if (lower === 'brn') return 'burn';
      if (lower === 'confusion') return 'confusion';
      const weatherKey = WEATHER_ALIASES[toID(from)];
      if (weatherKey && WEATHER_INFO[weatherKey]) return WEATHER_INFO[weatherKey]!.name;
      return stripMovePrefix(from);
    }
    if (this.actionInfo?.kind === 'move') return this.actionInfo.moveName;
    return null;
  }

  /** Resolve the move's actual type at use time from anim/weather/terrain/user state. */
  private resolveMoveType(
    move: { id: string; name: string; type: string },
    rawLine: string,
    actorIdent: string,
  ): { type: string; variable: boolean } {
    const id = toID(move.id || move.name);
    const anim = /\[anim\]\s+([^|]+?)\s+([A-Za-z]+)\s*$/.exec(rawLine);
    if (anim && toID(anim[1] ?? '') === id) {
      const animType = anim[2] ?? '';
      const dexType = getDex().types.get(animType);
      if (dexType.exists) return { type: dexType.name, variable: true };
    }
    if (id === 'weatherball') {
      const rawWeather = this.projection.field.weather ?? '';
      const weather = WEATHER_ALIASES[toID(rawWeather)] ?? toID(rawWeather);
      if (weather === 'sunnyday') return { type: 'Fire', variable: true };
      if (weather === 'raindance') return { type: 'Water', variable: true };
      if (weather === 'sandstorm') return { type: 'Rock', variable: true };
      if (weather === 'snowscape') return { type: 'Ice', variable: true };
      return { type: 'Normal', variable: true };
    }
    if (id === 'terrainpulse') {
      const terrain = toID(this.projection.field.terrain ?? '');
      const map: Record<string, string> = {
        electricterrain: 'Electric',
        grassyterrain: 'Grass',
        mistyterrain: 'Fairy',
        psychicterrain: 'Psychic',
      };
      return { type: map[terrain] ?? 'Normal', variable: true };
    }
    if (id === 'revelationdance') {
      const slot = this.ensureSlot(actorIdent);
      return { type: slot?.types[0] ?? 'Normal', variable: true };
    }
    if (id === 'terablast') {
      const slot = this.ensureSlot(actorIdent);
      if (slot?.terastallized && slot.teraType) return { type: slot.teraType, variable: true };
      return { type: 'Normal', variable: true };
    }
    if (id === 'ragingbull') {
      const slot = this.ensureSlot(actorIdent);
      const species = toID(slot?.species ?? '');
      if (species.includes('blaze')) return { type: 'Fire', variable: true };
      if (species.includes('aqua')) return { type: 'Water', variable: true };
      return { type: 'Fighting', variable: true };
    }
    if (id === 'ivycudgel') return { type: move.type || 'Grass', variable: true };
    if (VARIABLE_TYPE_MOVES.has(id)) return { type: '', variable: true };
    return { type: move.type || '', variable: false };
  }

  private openMoveAction(line: LineData, event: BattleEvent): void {
    const actorIdent = line.args[0] ?? '';
    const moveNameRaw = line.args[1] ?? '';
    const move = getMove(moveNameRaw);
    const moveName = move.exists ? move.name : moveNameRaw || 'Move';
    const moveId = move.exists ? move.id : toID(moveNameRaw);
    const targetArg = line.args[2] ?? '';
    const targetIdent =
      targetArg && targetArg !== 'null' && parseIdent(targetArg) ? targetArg : null;
    const actorRef = this.sideOf(actorIdent);
    const actorSide: CardSide = actorRef?.side ?? 'field';
    this.lastMoveNameValue = moveName;

    const moveEntry = move.exists ? buildReferenceEntry('move', move.id) : null;
    const showsTarget =
      targetIdent !== null &&
      targetIdent !== actorIdent &&
      ['normal', 'any', 'adjacentFoe', 'randomNormal', 'scripted'].includes(
        move.target ?? 'normal',
      );
    const summaryBase = `${capFirst(this.subject(actorIdent))} used ${moveName}${
      showsTarget && targetIdent ? ` on ${this.subject(targetIdent)}` : ''
    }`;

    const draft = this.createCard({
      ruleId: null,
      key: 'move',
      category: 'move',
      side: actorSide,
      title: moveName,
      summaryBase,
      eventIds: [event.id],
    });

    const power = move.exists ? move.basePower : 0;
    const accuracy = move.exists ? move.accuracy : undefined;
    const priority = move.exists ? move.priority : 0;
    const category = move.exists ? move.category : '';
    const resolvedType = move.exists
      ? this.resolveMoveType(move, line.raw, actorIdent)
      : { type: '', variable: false };
    const type = resolvedType.type;
    const ignoresEffectiveness = move.exists && FIXED_DAMAGE_MOVES.has(move.id);
    const targetTypes = targetIdent ? this.typesOf(targetIdent) : [];
    const multiplier =
      type && targetTypes.length > 0 ? moveTypeMultiplier(type, targetTypes) : null;
    const effectiveness =
      category === 'Status'
        ? 'Status moves do not deal direct type damage'
        : ignoresEffectiveness
          ? 'Ignored (fixed-damage move)'
          : resolvedType.variable && !type
            ? "Depends on the move's current type"
            : targetIdent && targetTypes.length > 0
              ? effectivenessDisplay(multiplier)
              : 'Unknown';

    const detail: DetailItem[] = [
      {
        label: 'Type',
        value: type || (resolvedType.variable ? 'Varies' : 'Unknown'),
        kind: 'text',
      },
      { label: 'Category', value: category || 'Unknown', kind: 'text' },
      { label: 'Power', value: power > 0 ? `${power}` : '—', kind: power > 0 ? 'number' : 'text' },
      {
        label: 'Accuracy',
        value:
          accuracy === true ? 'Always hits' : typeof accuracy === 'number' ? `${accuracy}%` : '—',
        kind: 'text',
      },
      { label: 'Priority', value: `${priority ?? 0}`, kind: 'number' },
      { label: 'Target', value: targetText(move.target ?? 'normal'), kind: 'text' },
      { label: 'Type effectiveness', value: effectiveness, kind: 'text' },
    ];
    if (moveEntry?.description) {
      detail.push({ label: 'Move description', value: moveEntry.description, kind: 'text' });
    }
    draft.addDetail(...detail);

    draft.addClaim({
      text: `${capFirst(this.subject(actorIdent))} used ${moveName}`,
      groundedIn: 'server',
      sourceEventIds: [event.id],
      detail: line.raw,
    });
    if (move.exists) {
      const article = /^[aeiou]/i.test(type) ? 'an' : 'a';
      draft.addClaim({
        text: type
          ? `${moveName} is ${article} ${type}-type ${move.category} move`
          : `${moveName} is a ${move.category} move whose type varies`,
        groundedIn: 'dex',
        sourceEventIds: [event.id],
        detail:
          `${moveEntry?.description ?? ''} Power ${power > 0 ? power : '—'}; ` +
          `accuracy ${accuracy === true ? 'always hits' : `${accuracy}%`}; ` +
          `priority ${priority ?? 0}; target ${targetText(move.target ?? 'normal')}.`,
      });
      if (
        !ignoresEffectiveness &&
        category !== 'Status' &&
        targetIdent &&
        type &&
        targetTypes.length > 0
      ) {
        const mult = multiplier ?? 1;
        draft.addClaim({
          text: `On the type chart, ${moveName} is ${effectivenessWord(mult)} against ${this.subject(targetIdent)}'s ${targetTypes.join('/')} typing`,
          groundedIn: 'dex',
          sourceEventIds: [event.id],
          detail: `Type chart multiplier: ${mult}× (${type} attacking ${targetTypes.join('/')}).`,
        });
      }
      if (ignoresEffectiveness) {
        draft.addClaim({
          text: `${moveName} deals fixed damage that ignores type effectiveness`,
          groundedIn: 'dex',
          sourceEventIds: [event.id],
          detail: moveEntry?.description ?? null,
        });
      }
    }

    draft.addRef(referenceRef('move', move.exists ? move.id : moveName));
    if (move.exists && type) draft.addRef(referenceRef('type', type));

    this.actionInfo = {
      kind: 'move',
      draft,
      actorIdent,
      moveName,
      moveId,
      moveType: type,
      targetIdent,
    };
  }

  private dispatchRules(event: BattleEvent): boolean {
    let fired = false;
    for (const id of RULE_IDS) {
      if (id === 'generic.fallback') continue;
      const rule = RULES[id];
      this.activeRuleId = id;
      if (!rule.matches(this)) continue;
      fired = true;
      const before = this.drafts.length;
      rule.apply(this);
      const created = this.drafts.slice(before);
      this.firings.push({
        ruleId: id,
        eventId: event.id,
        turn: event.turn,
        cardIds: created.map((d) => d.id),
      });
    }
    return fired;
  }

  private emitGeneric(): void {
    const rule = RULES['generic.fallback'];
    this.activeRuleId = 'generic.fallback';
    const event = this.currentEventInternal;
    const before = this.drafts.length;
    rule.apply(this);
    const created = this.drafts.slice(before).map((d) => d.id);
    this.firings.push({
      ruleId: 'generic.fallback',
      eventId: event.id,
      turn: event.turn,
      cardIds: created,
    });
  }

  private handleMessageLine(line: LineData, event: BattleEvent): boolean {
    const text = (line.args[0] ?? '').trim();
    if (!text) {
      this.consumedLine = true;
      return true;
    }
    const endMessage = line.cmd === '-message';
    if (endMessage) {
      this.pendingReasonValue = text;
    }
    // Server notices belong in the Battle Log as visible notice cards.
    const notice = this.createCard({
      ruleId: null,
      key: 'notice',
      category: 'notice',
      side: 'field',
      title: 'Server notice',
      summaryBase: text,
      eventIds: [event.id],
      rawMessage: line.raw,
    });
    notice.addDetail({ label: 'Server message', value: text, kind: 'text' });
    notice.addClaim({
      text: 'The server sent this notice',
      groundedIn: 'server',
      sourceEventIds: [event.id],
      detail: text,
    });
    if (endMessage && /inactiv|timed out|ran out|disconnect|lost due/i.test(text)) {
      const draft = this.createCard({
        ruleId: null,
        key: 'timeout',
        category: 'turn',
        side: 'field',
        title: 'Time out',
        summaryBase: 'A player ran out of time',
        eventIds: [event.id],
      });
      draft.addDetail(
        { label: 'Server message', value: text, kind: 'text' },
        { label: 'Timing', value: 'Server-reported timeout notice', kind: 'text' },
      );
      draft.addClaim({
        text: 'The server reported a time out',
        groundedIn: 'server',
        sourceEventIds: [event.id],
        detail: text,
      });
    }
    this.consumedLine = true;
    return true;
  }

  /** Resolve a delayed attack line (`-end|target|move: Future Sight`) into a move card. */
  private openDelayedMove(targetIdent: string, moveName: string, eventId: string): void {
    this.closeAction();
    this.closeTrigger();
    this.residualMode = false;
    const move = getMove(moveName);
    const canonicalName = move.exists ? move.name : moveName;
    const moveId = move.exists ? move.id : toID(moveName);
    const targetRef = this.sideOf(targetIdent);
    const sourceSide: CardSide =
      targetRef?.side === 'self' ? 'opponent' : targetRef?.side === 'opponent' ? 'self' : 'field';
    const subject = this.subject(targetIdent);
    const moveEntry = move.exists ? buildReferenceEntry('move', move.id) : null;
    const draft = this.createCard({
      ruleId: null,
      key: 'move',
      category: 'move',
      side: sourceSide,
      title: canonicalName,
      summaryBase: `${canonicalName} struck ${subject}`,
      eventIds: [eventId],
    });
    const power = move.exists ? move.basePower : 0;
    const accuracy = move.exists ? move.accuracy : undefined;
    const priority = move.exists ? move.priority : 0;
    const category = move.exists ? move.category : '';
    const type = move.exists ? move.type : '';
    draft.addDetail(
      { label: 'Type', value: type || 'Unknown', kind: 'text' },
      { label: 'Category', value: category || 'Unknown', kind: 'text' },
      { label: 'Power', value: power > 0 ? `${power}` : '—', kind: power > 0 ? 'number' : 'text' },
      {
        label: 'Accuracy',
        value:
          accuracy === true ? 'Always hits' : typeof accuracy === 'number' ? `${accuracy}%` : '—',
        kind: 'text',
      },
      { label: 'Priority', value: `${priority ?? 0}`, kind: 'number' },
      { label: 'Target', value: targetText(move.target ?? 'normal'), kind: 'text' },
      { label: 'Delayed attack', value: 'Resolved on a later turn', kind: 'text' },
      ...(moveEntry?.description
        ? [{ label: 'Move description', value: moveEntry.description, kind: 'text' as const }]
        : []),
    );
    draft.addClaim({
      text: `${canonicalName} resolved on ${subject}`,
      groundedIn: 'server',
      sourceEventIds: [eventId],
      detail: this.currentLine.raw,
    });
    if (move.exists) {
      const article = /^[aeiou]/i.test(type) ? 'an' : 'a';
      draft.addClaim({
        text: `${canonicalName} is ${article} ${type}-type ${category} move`,
        groundedIn: 'dex',
        sourceEventIds: [eventId],
        detail: moveEntry?.description ?? null,
      });
    }
    draft.addRef(referenceRef('move', move.exists ? move.id : canonicalName));
    if (move.exists && type) draft.addRef(referenceRef('type', type));
    this.actionInfo = {
      kind: 'move',
      draft,
      actorIdent: '',
      moveName: canonicalName,
      moveId,
      moveType: type,
      targetIdent,
    };
  }

  private handleContextualLine(line: LineData, event: BattleEvent): boolean {
    const cmd = line.cmd;
    const args = line.args;
    const eventId = event.id;

    if (cmd === '-end') {
      const ident = args[0] ?? '';
      const effect = args[1] ?? '';
      if (toID(stripMovePrefix(effect)) === 'substitute') {
        if (this.actionInfo?.kind === 'move') {
          this.contributeAction({
            clause: `${this.subject(ident)}'s substitute broke`,
            detail: [{ label: 'Substitute', value: 'Broke', kind: 'text' }],
            claims: [
              {
                text: `${capFirst(this.subject(ident))}'s substitute broke`,
                groundedIn: 'server',
                sourceEventIds: [eventId],
                detail: line.raw,
              },
            ],
            eventId,
          });
        } else {
          const draft = this.createCard({
            ruleId: null,
            key: 'substitute',
            category: 'status',
            side: this.sideOf(ident)?.side ?? 'field',
            title: 'Substitute',
            summaryBase: `${capFirst(this.subject(ident))}'s substitute broke`,
            eventIds: [eventId],
          });
          draft.addDetail({ label: 'Substitute', value: 'Broke', kind: 'text' });
          draft.addClaim({
            text: `${capFirst(this.subject(ident))}'s substitute broke`,
            groundedIn: 'server',
            sourceEventIds: [eventId],
            detail: line.raw,
          });
        }
        this.consume();
        return true;
      }
      const delayed = /^move:\s*(.*)$/i.exec(effect);
      if (delayed && /^(Future Sight|Doom Desire)$/i.test((delayed[1] ?? '').trim())) {
        this.openDelayedMove(ident, (delayed[1] ?? '').trim(), eventId);
        this.consume();
        return true;
      }
    }

    if (cmd === '-singleturn') {
      const ident = args[0] ?? '';
      const effect = stripMovePrefix(args[1] ?? '');
      const id = toID(effect);
      let clause: string | null = null;
      if (PROTECT_MOVE_IDS.has(id)) {
        clause = `${this.subject(ident)} protected itself from moves${
          this.actionInfo?.kind === 'move' ? '' : ' this turn'
        }`;
      } else if (id === 'endure') {
        clause = `${this.subject(ident)} braced itself to endure the next hit`;
      } else if (id === 'roost') {
        clause = `${this.subject(ident)} lost its Flying type until the end of the turn`;
      }
      if (this.actionInfo?.kind === 'move') {
        this.contributeAction({
          clause,
          detail: [{ label: 'Turn effect', value: effect, kind: 'text' }],
          claims: [
            {
              text: `${this.subject(ident)} gained the ${effect} effect`,
              groundedIn: 'server',
              sourceEventIds: [eventId],
              detail: line.raw,
            },
          ],
          eventId,
        });
        this.consume();
        return true;
      }
      this.consume();
      return true;
    }

    if (cmd === '-activate' || cmd === '-block') {
      const ident = args[0] ?? '';
      const parsed = effectArgName(args[1]);
      if (parsed.kind === 'ability' || parsed.kind === 'item') return false;
      if (cmd === '-block' && parsed.kind === 'move') {
        const moveId = toID(parsed.name);
        if (PROTECT_MOVE_IDS.has(moveId)) return false; // handled by move.protect rule
        if (moveId === 'endure') {
          if (this.actionInfo?.kind === 'move') {
            this.contributeAction({
              clause: `${this.subject(ident)} endured the hit`,
              detail: [{ label: 'Result', value: 'Endured', kind: 'text' }],
              claims: [
                {
                  text: `${capFirst(this.subject(ident))} endured the hit`,
                  groundedIn: 'server',
                  sourceEventIds: [eventId],
                  detail: line.raw,
                },
              ],
              eventId,
            });
          }
          this.consume();
          return true;
        }
        return false;
      }
      if (parsed.kind === 'move') {
        if (/^substitute$/i.test(parsed.name)) {
          if (this.actionInfo?.kind === 'move') {
            this.contributeAction({
              clause: `${this.subject(ident)}'s substitute took the hit`,
              detail: [{ label: 'Substitute', value: 'Took the hit', kind: 'text' }],
              claims: [
                {
                  text: `${capFirst(this.subject(ident))}'s substitute took the hit`,
                  groundedIn: 'server',
                  sourceEventIds: [eventId],
                  detail: line.raw,
                },
              ],
              eventId,
            });
          }
          this.consume();
          return true;
        }
        if (this.actionInfo?.kind === 'switch') return false; // handled by switch.in
        if (this.actionInfo?.kind === 'move') {
          this.contributeAction({
            clause: `${this.subject(ident)} was affected by ${parsed.name}`,
            detail: [{ label: 'Move effect', value: parsed.name, kind: 'text' }],
            claims: [
              {
                text: `${parsed.name} affected ${capFirst(this.subject(ident))}`,
                groundedIn: 'server',
                sourceEventIds: [eventId],
                detail: line.raw,
              },
            ],
            eventId,
          });
          this.consume();
          return true;
        }
        return false;
      }
      if (/^confusion$/i.test(parsed.name)) {
        if (this.actionInfo?.kind === 'move') {
          this.contributeAction({
            clause: `${this.subject(ident)} is confused`,
            detail: [{ label: 'Condition', value: 'Confusion', kind: 'text' }],
            eventId,
          });
        }
        this.consume();
        return true;
      }
      return false;
    }

    if (cmd === '-start') {
      const ident = args[0] ?? '';
      const arg = args[1] ?? '';
      const parsed = effectArgName(arg);
      if (parsed.kind === 'ability') return false; // ability rule handles
      if (this.line.from && /^ability:\s*/i.test(this.line.from)) return false;
      if (this.actionInfo?.kind === 'move') {
        let clause: string;
        const rawName = args[2] ?? '';
        switch (arg.toLowerCase()) {
          case 'confusion':
            clause = `${this.subject(ident)} became confused`;
            break;
          case 'substitute':
            clause = `${this.subject(ident)} created a substitute`;
            break;
          case 'typechange':
            clause = `the type of ${this.subject(ident)} changed to ${rawName}`;
            break;
          case 'typeadd':
            clause = `${this.subject(ident)} gained the ${rawName} type`;
            break;
          case 'disable':
            clause = `${this.subject(ident)}'s ${rawName || 'move'} was disabled`;
            break;
          default: {
            const effectName = stripMovePrefix(arg);
            clause = `${this.subject(ident)} gained the ${effectName} effect`;
          }
        }
        this.contributeAction({
          clause,
          detail: [{ label: 'Effect started', value: stripMovePrefix(arg), kind: 'text' }],
          claims: [
            {
              text: `${capFirst(this.subject(ident))} gained the ${stripMovePrefix(arg)} effect`,
              groundedIn: 'server',
              sourceEventIds: [eventId],
              detail: line.raw,
            },
          ],
          eventId,
        });
        this.consume();
        return true;
      }
      // Non-ability -start effects outside a move (e.g. Protosynthesis/Quark Drive boosts on
      // switch-in): attach an ordered consequence to the open card, or consume silently.
      const effectKey = arg.toLowerCase();
      const protoMatch = /^(protosynthesis|quarkdrive)(spe|atk|def|spa|spd)?$/i.exec(arg);
      let effectLabel = stripMovePrefix(arg);
      let clause: string | null = null;
      if (protoMatch) {
        const drive =
          protoMatch[1]!.toLowerCase() === 'protosynthesis' ? 'Protosynthesis' : 'Quark Drive';
        const suffix = protoMatch[2];
        effectLabel = drive;
        clause = suffix
          ? `${this.subject(ident)} gained a ${drive} boost to its ${statLabel(suffix)}`
          : `${this.subject(ident)} gained a ${drive} boost`;
      } else if (effectKey === 'confusion') {
        clause = `${this.subject(ident)} became confused`;
      } else if (effectKey === 'substitute') {
        clause = `${this.subject(ident)} created a substitute`;
      } else {
        clause = `${this.subject(ident)} gained the ${effectLabel} effect`;
      }
      if (this.actionInfo) {
        this.contributeAction({
          clause,
          detail: [{ label: 'Effect started', value: effectLabel, kind: 'text' }],
          claims: [
            {
              text: `${capFirst(this.subject(ident))} gained the ${effectLabel} effect`,
              groundedIn: 'server',
              sourceEventIds: [eventId],
              detail: line.raw,
            },
          ],
          eventId,
        });
      }
      if (protoMatch) {
        const drive =
          protoMatch[1]!.toLowerCase() === 'protosynthesis' ? 'Protosynthesis' : 'Quark Drive';
        const speciesRef = referenceRef('species', this.displayName(ident));
        const draft = this.createCard({
          ruleId: null,
          key: 'protosynthesis',
          category: 'status',
          side: this.sideOf(ident)?.side ?? 'field',
          title: drive,
          summaryBase: `${capFirst(this.subject(ident))} gained a ${drive} boost${
            protoMatch[2] ? ` to its ${statLabel(protoMatch[2])}` : ''
          }`,
          eventIds: [eventId],
        });
        draft.addDetail(
          {
            label: 'Effect',
            value: `${drive} boosted a stat in the active weather or terrain.`,
            kind: 'text',
          },
          ...(protoMatch[2]
            ? [{ label: 'Boosted stat', value: statLabel(protoMatch[2]), kind: 'text' as const }]
            : []),
        );
        draft.addClaim({
          text: `${capFirst(this.subject(ident))} gained a ${drive} boost`,
          groundedIn: 'server',
          sourceEventIds: [eventId],
          detail: line.raw,
        });
        if (speciesRef) draft.addRef(speciesRef);
      }
      this.consume();
      return true;
    }

    if (cmd === 'detailschange' || cmd === '-formechange') {
      if (this.actionInfo?.kind === 'move') {
        const ident = args[0] ?? '';
        const species = (args[1] ?? '').split(',')[0]!.trim();
        const parsedForm = parseIdent(ident);
        const formKey = parsedForm?.slot ? `${parsedForm.sideId}${parsedForm.slot}` : null;
        const fromSpecies =
          this.lastFormChange && formKey && this.lastFormChange.key === formKey
            ? this.lastFormChange.fromSpecies
            : this.displayName(ident);
        const sideWord = this.sideOf(ident)?.side === 'self' ? 'your' : 'the opposing';
        const oldSubject = `${sideWord} ${fromSpecies}`;
        this.contributeAction({
          clause: `${oldSubject} changed form to ${species}`,
          detail: [{ label: 'Form', value: species, kind: 'text' }],
          claims: [
            {
              text: `${capFirst(oldSubject)} changed form to ${species}`,
              groundedIn: 'server',
              sourceEventIds: [eventId],
              detail: line.raw,
            },
          ],
          eventId,
        });
      }
      this.consume();
      return true;
    }

    if (cmd === '-transform') {
      const ident = args[0] ?? '';
      const targetIdent = args[1] ?? '';
      if (this.line.from && /^ability:\s*/i.test(this.line.from)) return false;
      if (this.actionInfo?.kind === 'move') {
        const targetName = this.displayName(targetIdent);
        this.contributeAction({
          clause: `${this.subject(ident)} transformed into ${targetName}`,
          detail: [{ label: 'Transformed into', value: targetName, kind: 'text' }],
          claims: [
            {
              text: `${capFirst(this.subject(ident))} transformed into ${targetName}`,
              groundedIn: 'server',
              sourceEventIds: [eventId],
              detail: line.raw,
            },
          ],
          refs: [referenceRef('species', targetName)],
          eventId,
        });
        this.consume();
        return true;
      }
      this.consume();
      return true;
    }

    if (cmd === '-prepare') {
      const ident = args[0] ?? '';
      const moveName = args[1] ?? this.lastMoveNameValue ?? 'move';
      if (this.actionInfo?.kind === 'move') {
        this.contributeAction({
          clause: `${this.subject(ident)} began charging ${stripMovePrefix(moveName)}`,
          detail: [{ label: 'Charging move', value: stripMovePrefix(moveName), kind: 'text' }],
          claims: [
            {
              text: `${capFirst(this.subject(ident))} began charging ${stripMovePrefix(moveName)}`,
              groundedIn: 'server',
              sourceEventIds: [eventId],
              detail: line.raw,
            },
          ],
          eventId,
        });
        this.consume();
        return true;
      }
      this.consume();
      return true;
    }

    if (cmd === '-mustrecharge') {
      const ident = args[0] ?? '';
      if (this.actionInfo?.kind === 'move') {
        this.contributeAction({
          clause: `${this.subject(ident)} must recharge on the next turn`,
          detail: [{ label: 'Recharge', value: 'Required next turn', kind: 'text' }],
          claims: [
            {
              text: `${capFirst(this.subject(ident))} must recharge on the next turn`,
              groundedIn: 'server',
              sourceEventIds: [eventId],
              detail: line.raw,
            },
          ],
          eventId,
        });
      }
      this.consume();
      return true;
    }

    if (cmd === '-terastallize') {
      const ident = args[0] ?? '';
      const type = args[1] ?? '';
      const sideRef = this.sideOf(ident);
      const draft = this.createCard({
        ruleId: null,
        key: 'terastallize',
        category: 'status',
        side: sideRef?.side ?? 'field',
        title: 'Terastallized',
        summaryBase: `${capFirst(this.subject(ident))} Terastallized into the ${type} type`,
        eventIds: [eventId],
      });
      draft.addDetail(
        { label: 'Tera type', value: type, kind: 'text' },
        {
          label: 'Effect',
          value:
            'Terastallization changes the Pokémon to its Tera type and boosts moves of that type.',
          kind: 'text',
        },
      );
      draft.addClaim({
        text: `${capFirst(this.subject(ident))} Terastallized into the ${type} type`,
        groundedIn: 'server',
        sourceEventIds: [eventId],
        detail: line.raw,
      });
      draft.addRef(referenceRef('type', type));
      draft.addRef(referenceRef('term', 'tera'));
      if (this.actionInfo?.kind === 'move' || this.actionInfo?.kind === 'switch') {
        this.contributeAction({
          clause: `${this.subject(ident)} Terastallized into the ${type} type`,
          refs: [referenceRef('type', type), referenceRef('term', 'tera')],
          eventId,
        });
      }
      this.consume();
      return true;
    }

    if (cmd === '-end') {
      const ident = args[0] ?? '';
      const effect = args[1] ?? '';
      const switchLike =
        this.actionInfo &&
        (this.actionInfo.kind === 'switch' ||
          this.actionInfo.kind === 'drag' ||
          this.actionInfo.kind === 'replace');
      if (switchLike && /Illusion/i.test(effect)) {
        this.contributeAction({
          clause: `${this.subject(ident)}'s Illusion ended`,
          detail: [{ label: 'Effect ended', value: 'Illusion', kind: 'text' }],
          eventId,
        });
      }
      this.consume();
      return true;
    }

    if (
      cmd === '-clearboost' ||
      cmd === '-clearnegativeboost' ||
      cmd === '-clearpositiveboost' ||
      cmd === '-clearallboost' ||
      cmd === '-setboost' ||
      cmd === '-invertboost' ||
      cmd === '-swapboost' ||
      cmd === '-copyboost'
    ) {
      if (this.actionInfo?.kind === 'move' && cmd === '-clearnegativeboost') {
        const itemTrigger = this.triggerInfo?.kind === 'item';
        if (itemTrigger) {
          this.triggerInfo!.draft.addClause('the lowered stat stages were reset');
        }
      }
      this.consume();
      return true;
    }

    if (
      cmd === '-hitcount' ||
      cmd === '-crit' ||
      cmd === '-supereffective' ||
      cmd === '-resisted'
    ) {
      // Outside a move context these modifiers have no open move card; consume silently so they
      // do not become noisy generic cards.
      this.consume();
      return true;
    }

    if (
      cmd === '-notarget' ||
      cmd === '-fieldactivate' ||
      cmd === '-ohko' ||
      cmd === '-center' ||
      cmd === '-combine' ||
      cmd === '-waiting' ||
      cmd === '-swapsideconditions'
    ) {
      this.consume();
      return true;
    }

    return false;
  }
}

export { RULE_IDS };
