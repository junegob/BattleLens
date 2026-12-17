// Move rule family: outcomes of a used move (damage/heal, status, boosts, failures, immunity,
// misses, protection) attached to the open move card in server order.

import type { CardClaim } from '../cards/types';
import type { CardDraft } from '../cards/compose';
import type { DetailItem, ReferenceEntryRef } from '../protocol/types';
import { getMove } from '../dex';
import { moveTypeMultiplier } from './effectiveness';
import {
  capFirst,
  numberWord,
  statLabel,
  statusInfo,
  stripMovePrefix,
  formatMultiplier,
  multiplierFormula,
} from '../reference/labels';
import { referenceRef } from '../reference/entries';
import type { RuleContext, RuleDefinition } from './types';
import { effectArgName, parseEffectPrefix, parseHpCondition } from './normalize';

const PROTECT_MOVES = new Set([
  'protect',
  'detect',
  'kingsshield',
  'spikyshield',
  'banefulbunker',
  'burningbulwark',
  'silktrap',
  'obstruct',
]);

interface HitTracker {
  hits: Map<string, { amount: number; count: number; eventIds: string[]; max: number }>;
}

const hitTracker = new WeakMap<CardDraft, HitTracker>();

function trackerFor(draft: CardDraft): HitTracker {
  let tracker = hitTracker.get(draft);
  if (!tracker) {
    tracker = { hits: new Map() };
    hitTracker.set(draft, tracker);
  }
  return tracker;
}

function moveAction(ctx: RuleContext) {
  return ctx.action && ctx.action.kind === 'move' ? ctx.action : null;
}

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null = null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

function isExternalSource(from: string | null): boolean {
  return !!from && /^(item|ability):\s*/i.test(from);
}

function multiplierText(mult: number): string {
  if (mult === 0) return 'Immune (0×)';
  if (mult >= 2) return `Super effective (${mult}×)`;
  if (mult === 1) return 'Neutral (1×)';
  return `Not very effective (${mult}×)`;
}

function percentOf(amount: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((amount / max) * 100)));
}

function causeDisplay(from: string | null): string {
  if (!from) return '';
  const pokemonCause = /^pokemon:\s*(.+)$/i.exec(from.trim());
  if (pokemonCause) return `the form change into ${pokemonCause[1]!.trim()}`;
  const parsed = parseEffectPrefix(from);
  if (parsed.kind === 'item') return parsed.name;
  if (parsed.kind === 'ability') return parsed.name;
  if (parsed.kind === 'move') return parsed.name;
  return stripMovePrefix(from);
}

function handleDamage(ctx: RuleContext, action: NonNullable<ReturnType<typeof moveAction>>): void {
  const ident = ctx.line.args[0] ?? '';
  const condition = ctx.line.args[1] ?? '';
  const from = ctx.line.from;
  const parsedHp = parseHpCondition(condition);
  const state = ctx.hpState(ident);
  const hpBefore = ctx.hpChange?.before ?? (state ? state.hp : parsedHp.hp);
  const hpAfter = ctx.hpChange?.after ?? state?.hp ?? parsedHp.hp;
  const hpMax = ctx.hpChange?.max ?? state?.hpMax ?? parsedHp.hpMax ?? 100;
  const amount = ctx.hpChange?.amount ?? Math.max(0, hpBefore - hpAfter);
  const percentAfter = ctx.hpChange?.percentAfter ?? percentOf(hpAfter, hpMax);
  const subject = ctx.subject(ident);
  const effect = parseEffectPrefix(from);
  const displayCause = causeDisplay(from);
  const move = getMove(action.moveId);
  const moveName = move.exists ? move.name : action.moveName;
  const eventId = ctx.event.id;

  const detailAmount = `${percentOf(amount, hpMax)}% of max HP (${hpAfter}/${hpMax} HP)`;
  const refs: Array<ReferenceEntryRef | null> = [];
  let clause: string;
  let claimText: string;
  let detail: string | null = detailAmount;

  if (from === 'confusion') {
    clause = `${subject} hurt itself in confusion`;
    claimText = `${capFirst(subject)} hurt itself in confusion`;
    detail = `Lost ${detailAmount}; now at ${percentAfter}%.`;
  } else if (effect.kind === 'item' || effect.kind === 'ability') {
    const ownerIdent = ctx.line.of ?? ident;
    const ownerSubject = ctx.subject(ownerIdent);
    if (from && /^(item|ability):/i.test(from)) {
      const kind = effect.kind;
      const ref = referenceRef(kind, effect.name);
      if (ref) refs.push(ref);
      const sameTarget = ownerIdent === ident;
      clause = sameTarget
        ? `${subject} took damage from ${displayCause}`
        : `${ownerSubject}'s ${displayCause} damaged ${subject}`;
      claimText = sameTarget
        ? `${capFirst(subject)} took damage from ${displayCause}`
        : `${capFirst(ownerSubject)}'s ${displayCause} damaged ${subject}`;
    } else {
      clause = `${subject} took damage from ${displayCause || 'an effect'}`;
      claimText = `${capFirst(subject)} took damage from ${displayCause || 'an effect'}`;
    }
    detail = `Lost ${detailAmount}; now at ${percentAfter}%.`;
  } else if (/^pokemon:\s*/i.test(from ?? '')) {
    const formeName = (from ?? '').replace(/^pokemon:\s*/i, '').trim();
    clause = `${subject}'s form change cost it HP`;
    claimText = `${capFirst(subject)} took damage from its form change into ${formeName}`;
    detail = `Lost ${detailAmount}; now at ${percentAfter}%.`;
  } else if (from && effect.kind === 'none' && !['', 'confusion'].includes(from)) {
    // Residual-style or named cause appearing inside a move cluster (e.g. Recoil, Spikes).
    clause =
      from === 'Recoil'
        ? `${subject} took recoil damage`
        : `${subject} took damage from ${displayCause || from}`;
    claimText = `${capFirst(subject)} took damage from ${displayCause || from}`;
  } else if (parsedHp.fainted || hpAfter <= 0) {
    clause = `it knocked out ${subject}`;
    claimText = `${moveName} knocked out ${subject}`;
  } else if (amount === 0) {
    clause = `it did not reduce ${subject}'s HP`;
    claimText = `${moveName} did not reduce ${subject}'s HP`;
  } else {
    clause = `it dealt damage to ${subject}`;
    claimText = `${moveName} dealt damage to ${subject}`;
  }

  const tracker = trackerFor(action.draft);
  const key = ident;
  const existing = tracker.hits.get(key) ?? { amount: 0, count: 0, eventIds: [], max: hpMax };
  existing.amount += amount;
  existing.count += 1;
  existing.max = hpMax;
  existing.eventIds.push(eventId);
  tracker.hits.set(key, existing);

  const contributionDetail: DetailItem[] = [
    { label: 'Damage', value: detailAmount, kind: 'number' },
    { label: 'HP after', value: `${hpAfter}/${hpMax} (${percentAfter}%)`, kind: 'number' as const },
  ];
  if (displayCause) {
    contributionDetail.push({ label: 'Damage source', value: displayCause, kind: 'text' });
  }

  ctx.contributeAction({
    clause,
    detail: contributionDetail,
    claims: [claim(claimText, 'server', eventId, detail)],
    refs,
    eventId,
  });
}

function handleHeal(ctx: RuleContext, action: NonNullable<ReturnType<typeof moveAction>>): void {
  const ident = ctx.line.args[0] ?? '';
  const from = ctx.line.from;
  const state = ctx.hpState(ident);
  const hpAfter = ctx.hpChange?.after ?? state?.hp ?? 0;
  const hpMax = ctx.hpChange?.max ?? state?.hpMax ?? 100;
  const amount = ctx.hpChange?.amount ?? 0;
  const percentAfter = ctx.hpChange?.percentAfter ?? percentOf(hpAfter, hpMax);
  const subject = ctx.subject(ident);
  const effect = parseEffectPrefix(from);
  const eventId = ctx.event.id;
  const detail = `Restored ${percentOf(amount, hpMax)}% of max HP (${hpAfter}/${hpMax} HP); now at ${percentAfter}%.`;
  const refs: Array<ReferenceEntryRef | null> = [];
  let clause: string;
  let claimText: string;

  if (from === 'drain') {
    const drainedIdent = ctx.line.of;
    const drainedName = drainedIdent ? ctx.subject(drainedIdent) : 'the target';
    clause = `${subject} restored HP by draining ${drainedName}`;
    claimText = `${capFirst(subject)} restored HP by draining ${drainedName}`;
  } else if (effect.kind === 'item') {
    const ref = referenceRef('item', effect.name);
    if (ref) refs.push(ref);
    clause = `${effect.name} restored HP to ${subject}`;
    claimText = `${effect.name} restored HP to ${subject}`;
  } else if (effect.kind === 'ability') {
    const ref = referenceRef('ability', effect.name);
    if (ref) refs.push(ref);
    clause = `${effect.name} restored HP to ${subject}`;
    claimText = `${effect.name} restored HP to ${subject}`;
  } else if (effect.kind === 'move') {
    clause = `${effect.name} restored HP to ${subject}`;
    claimText = `${effect.name} restored HP to ${subject}`;
  } else {
    clause = `${subject} restored HP`;
    claimText = `${capFirst(subject)} restored HP`;
  }

  ctx.contributeAction({
    clause,
    detail: [{ label: 'Healing', value: detail, kind: 'number' }],
    claims: [claim(claimText, 'server', eventId, detail)],
    refs,
    eventId,
  });
  void action;
}

function handleSetHp(ctx: RuleContext): void {
  const ident = ctx.line.args[0] ?? '';
  const state = ctx.hpState(ident);
  const hpAfter = ctx.hpChange?.after ?? state?.hp ?? 0;
  const hpMax = ctx.hpChange?.max ?? state?.hpMax ?? 100;
  const percentAfter = ctx.hpChange?.percentAfter ?? percentOf(hpAfter, hpMax);
  const subject = ctx.subject(ident);
  const eventId = ctx.event.id;
  const detail = `HP set to ${hpAfter}/${hpMax} (${percentAfter}%).`;
  ctx.contributeAction({
    clause: `${subject}'s HP was set to a new value`,
    detail: [{ label: 'HP set', value: detail, kind: 'number' }],
    claims: [claim(`${capFirst(subject)}'s HP was set`, 'server', eventId, detail)],
    eventId,
  });
}

function handleCrit(ctx: RuleContext, action: NonNullable<ReturnType<typeof moveAction>>): void {
  const move = getMove(action.moveId);
  const moveName = move.exists ? move.name : action.moveName;
  const eventId = ctx.event.id;
  ctx.contributeAction({
    clause: 'it was a critical hit',
    detail: [{ label: 'Critical hit', value: 'Yes', kind: 'text' }],
    claims: [
      claim(`${moveName} was a critical hit`, 'server', eventId, 'Critical hits deal 1.5× damage.'),
    ],
    refs: [referenceRef('term', 'criticalhit')],
    eventId,
  });
}

function handleEffectiveness(ctx: RuleContext, cmd: '-supereffective' | '-resisted'): void {
  const action = moveAction(ctx);
  if (!action) return;
  const ident = ctx.line.args[0] ?? '';
  const moveType = action.moveType || getMove(action.moveId).type;
  const speciesName = ctx.displayName(ident);
  const targetTypes = ctx.typesOf(ident);
  const multiplier = moveTypeMultiplier(moveType, targetTypes);
  const subject = ctx.subject(ident);
  const eventId = ctx.event.id;
  const matchesChart =
    cmd === '-supereffective'
      ? multiplier !== null && multiplier >= 2
      : multiplier !== null && multiplier > 0 && multiplier < 1;
  const moveName = getMove(action.moveId).exists ? getMove(action.moveId).name : action.moveName;
  const detail = matchesChart
    ? `Multiplier: ${multiplier}×`
    : 'Server-reported effectiveness; the base type chart alone does not explain it.';
  const displayValue = matchesChart
    ? multiplierText(multiplier!)
    : cmd === '-supereffective'
      ? 'Super effective (server-reported)'
      : 'Not very effective (server-reported)';
  if (cmd === '-supereffective') {
    ctx.contributeAction({
      clause: 'it was super effective',
      detail: [{ label: `Effectiveness vs ${speciesName}`, value: displayValue, kind: 'text' }],
      claims: [
        claim(`${moveName} was super effective against ${subject}`, 'server', eventId, detail),
      ],
      refs: moveType ? [referenceRef('type', moveType)] : [],
      eventId,
    });
  } else {
    ctx.contributeAction({
      clause: 'it was not very effective',
      detail: [{ label: `Effectiveness vs ${speciesName}`, value: displayValue, kind: 'text' }],
      claims: [
        claim(`${moveName} was not very effective against ${subject}`, 'server', eventId, detail),
      ],
      refs: moveType ? [referenceRef('type', moveType)] : [],
      eventId,
    });
  }
}

function handleHitCount(
  ctx: RuleContext,
  action: NonNullable<ReturnType<typeof moveAction>>,
): void {
  const ident = ctx.line.args[0] ?? '';
  const count = Number.parseInt(ctx.line.args[1] ?? '1', 10);
  const eventId = ctx.event.id;
  const safeCount = Number.isFinite(count) && count > 0 ? count : 1;
  const tracker = trackerFor(action.draft);
  const hitList = [...tracker.hits.entries()];
  const totalAmount = hitList.reduce((sum, [, entry]) => sum + entry.amount, 0);
  const totalMax = hitList[0]?.[1].max ?? 100;
  const subject = ctx.subject(ident);
  const totalPct = percentOf(totalAmount, totalMax);
  const multi = safeCount > 1 || hitList.some(([, entry]) => entry.count > 1);
  const hitEventIds = hitList.flatMap(([, entry]) => entry.eventIds);

  if (!multi) {
    ctx.contributeAction({
      detail: [
        { label: 'Hit count', value: `${safeCount}`, kind: 'number' },
        { label: 'Total damage', value: `${totalPct}%`, kind: 'number' },
      ],
      claims: [
        {
          text: 'The server reported the hit count',
          groundedIn: 'server',
          sourceEventIds: [eventId],
          detail: `Hit count: ${safeCount}.`,
        },
      ],
      eventId,
    });
    return;
  }

  ctx.contributeAction({
    clause: `it hit ${numberWord(safeCount)} times`,
    detail: [
      { label: 'Hit count', value: `${safeCount}`, kind: 'number' },
      { label: 'Total damage', value: `${totalPct}%`, kind: 'number' },
    ],
    claims: [
      {
        text: `${action.moveName} hit ${subject} multiple times`,
        groundedIn: 'inferred',
        sourceEventIds: [eventId, ...hitEventIds],
        detail:
          `Total damage across ${safeCount} hits (${totalPct}% of max HP) was summed from ` +
          `server-reported damage values.`,
      },
      {
        text: 'The server reported the hit count',
        groundedIn: 'server',
        sourceEventIds: [eventId],
        detail: `Hit count: ${safeCount}.`,
      },
    ],
    refs: [],
    inferred: true,
    eventId,
  });
}

const damageRule: RuleDefinition = {
  id: 'move.damage',
  description: 'a damaging move together with its reported damage/heal totals',
  matches(ctx) {
    if (!moveAction(ctx)) return false;
    const cmd = ctx.line.cmd;
    if (cmd === '-damage' || cmd === '-heal' || cmd === '-sethp') {
      // External item/ability effects are still move outcomes (recoil/contact/berries); they
      // belong on the move card as observable interactions.
      return true;
    }
    return (
      cmd === '-crit' || cmd === '-supereffective' || cmd === '-resisted' || cmd === '-hitcount'
    );
  },
  apply(ctx) {
    const action = moveAction(ctx);
    if (!action) return;
    switch (ctx.line.cmd) {
      case '-damage':
        handleDamage(ctx, action);
        break;
      case '-heal':
        handleHeal(ctx, action);
        break;
      case '-sethp':
        handleSetHp(ctx);
        break;
      case '-crit':
        handleCrit(ctx, action);
        break;
      case '-supereffective':
        handleEffectiveness(ctx, '-supereffective');
        break;
      case '-resisted':
        handleEffectiveness(ctx, '-resisted');
        break;
      case '-hitcount':
        handleHitCount(ctx, action);
        break;
      default:
        break;
    }
  },
};

const statusRule: RuleDefinition = {
  id: 'move.status',
  description: 'a move that inflicts or cures a status condition',
  matches(ctx) {
    if (!moveAction(ctx)) return false;
    if (ctx.line.cmd !== '-status' && ctx.line.cmd !== '-curestatus') return false;
    return !isExternalSource(ctx.line.from);
  },
  apply(ctx) {
    const action = moveAction(ctx);
    if (!action) return;
    const ident = ctx.line.args[0] ?? '';
    const status = ctx.line.args[1] ?? '';
    const info = statusInfo(status);
    const subject = ctx.subject(ident);
    const eventId = ctx.event.id;
    const isSelfTarget = action.actorIdent === ident;
    const ref = referenceRef('status', status);

    if (ctx.line.cmd === '-status') {
      let clause: string;
      if (isSelfTarget) {
        clause = status === 'slp' ? 'it fell asleep' : `it was ${info.adjective}`;
      } else if (status === 'slp') {
        clause = `it put ${subject} to sleep`;
      } else {
        clause = `it ${info.verb} ${subject}`;
      }
      ctx.contributeAction({
        clause,
        detail: [
          { label: 'Status', value: info.name, kind: 'text' },
          { label: 'Status condition', value: info.description, kind: 'text' },
        ],
        claims: [
          claim(
            `${capFirst(subject)} was ${info.adjective}`,
            'server',
            eventId,
            `Status: ${status}`,
          ),
          claim(`${action.moveName} inflicted ${info.name}`, 'server', eventId, null),
        ],
        refs: ref ? [ref] : [],
        eventId,
      });
    } else {
      ctx.contributeAction({
        clause: `it cured ${subject}'s ${info.name.toLowerCase()}`,
        detail: [{ label: 'Status cured', value: info.name, kind: 'text' }],
        claims: [
          claim(
            `${capFirst(subject)} was cured of ${info.name}`,
            'server',
            eventId,
            `Status: ${status}`,
          ),
        ],
        refs: ref ? [ref] : [],
        eventId,
      });
    }
  },
};

const boostRule: RuleDefinition = {
  id: 'move.boost',
  description: 'a move that changes stat stages',
  matches(ctx) {
    if (!moveAction(ctx)) return false;
    if (ctx.line.cmd !== '-boost' && ctx.line.cmd !== '-unboost') return false;
    return !isExternalSource(ctx.line.from);
  },
  apply(ctx) {
    const action = moveAction(ctx);
    if (!action) return;
    const ident = ctx.line.args[0] ?? '';
    const stat = ctx.line.args[1] ?? '';
    const rawDelta = Number.parseInt(ctx.line.args[2] ?? '0', 10);
    const isRaise = ctx.line.cmd === '-boost';
    const magnitude = Math.abs(Number.isFinite(rawDelta) ? rawDelta : 0);
    const delta = isRaise ? magnitude : -magnitude;
    const success = magnitude !== 0;
    const newStage = ctx.stage(stat, ident);
    const statName = statLabel(stat);
    const subject = ctx.subject(ident);
    const eventId = ctx.event.id;
    const isUser = ident === action.actorIdent;
    const stageWord = magnitude === 1 ? 'stage' : 'stages';
    const ownerPhrase = isUser ? 'its' : `${subject}'s`;
    const direction = isRaise ? 'raised' : 'lowered';
    const clause = success
      ? `it ${direction} ${ownerPhrase} ${statName} by ${numberWord(magnitude)} ${stageWord}`
      : `it could not ${isRaise ? 'raise' : 'lower'} ${ownerPhrase} ${statName} any further`;
    const changeText = `${delta > 0 ? '+' : ''}${delta}`;
    const signedStage = `${newStage >= 0 ? '+' : ''}${newStage}`;
    const ref = referenceRef('boost', stat);
    const detail = [
      { label: 'Stat', value: statName, kind: 'text' as const },
      { label: 'Change', value: `${changeText} ${stageWord}`, kind: 'number' as const },
      { label: 'New stage', value: signedStage, kind: 'number' as const },
      {
        label: `${statName} multiplier`,
        value: `${formatMultiplier(newStage)} (${multiplierFormula(newStage)})`,
        kind: 'formula' as const,
      },
    ];
    const claims = [
      claim(
        `${capFirst(subject)}'s ${statName} ${isRaise ? 'rose' : 'fell'} by ${numberWord(magnitude)} ${stageWord}`,
        'server',
        eventId,
        `Server-reported change ${changeText}; tracked new stage ${signedStage}; multiplier ${formatMultiplier(newStage)}.`,
      ),
      claim(
        `Stat stages multiply ${statName} by a standard stage multiplier`,
        'dex',
        eventId,
        `At stage ${signedStage}: (2 + stage) / 2 above zero or 2 / (2 - stage) below zero = ${formatMultiplier(newStage)}.`,
      ),
    ];
    ctx.contributeAction({
      clause,
      detail,
      claims,
      refs: ref ? [ref] : [],
      eventId,
    });
    // A boost/unboost immediately after an ability announcement (Weak Armor, Intimidate) is
    // that trigger's visible consequence; attach it to the open ability card too.
    if (ctx.trigger && !isExternalSource(ctx.line.from)) {
      ctx.contributeTrigger({
        clause,
        detail,
        claims: [claims[0]!],
        refs: ref ? [ref] : [],
        eventId,
      });
    }
  },
};

function handleCant(ctx: RuleContext): void {
  const ident = ctx.line.args[0] ?? '';
  const reasonRaw = ctx.line.args[1] ?? '';
  const moveArg = ctx.line.args[2] ?? '';
  const subject = ctx.subject(ident);
  const sideRef = ctx.sideOf(ident);
  const eventId = ctx.event.id;
  const reason = reasonRaw.trim();
  const lower = reason.toLowerCase();
  const isTimeout = /time|inactiv/.test(lower);
  const parsedReason = parseEffectPrefix(reasonRaw);
  const statusMap: Record<string, string> = {
    slp: 'slp',
    par: 'par',
    frz: 'frz',
    brn: 'brn',
    psn: 'psn',
    tox: 'tox',
  };
  let summaryBase: string;
  let title = moveArg || 'Could not move';
  let category: 'move' | 'turn' = 'move';
  let detailReason = reasonRaw || 'unknown';
  const refs: Array<ReferenceEntryRef | null> = [];

  if (isTimeout) {
    category = 'turn';
    title = 'Time out';
    summaryBase = `${capFirst(subject)}'s action timed out`;
    detailReason = reasonRaw || 'Time out';
  } else if (lower === 'flinch') {
    summaryBase = `${capFirst(subject)} flinched and could not move`;
    title = moveArg || 'Flinched';
    detailReason = 'Flinch';
  } else if (lower === 'nopp') {
    summaryBase = `${capFirst(subject)} had no PP left${moveArg ? ` for ${moveArg}` : ''}`;
    title = moveArg || 'No PP';
    detailReason = 'No PP remaining';
  } else if (lower === 'recharge') {
    summaryBase = `${capFirst(subject)} had to recharge and could not move`;
    title = 'Recharge';
    detailReason = 'Must recharge after a previous move';
  } else if (lower === 'partiallytrapped') {
    summaryBase = `${capFirst(subject)} is trapped and could not move`;
    title = 'Trapped';
    detailReason = 'Partially trapped';
  } else if (lower === 'confusion') {
    summaryBase = `${capFirst(subject)} hurt itself in confusion`;
    title = 'Confusion';
    detailReason = 'Hurt itself in confusion';
    const ref = referenceRef('status', 'confusion');
    void ref;
  } else if (statusMap[lower]) {
    const info = statusInfo(statusMap[lower]!);
    summaryBase =
      lower === 'slp'
        ? `${capFirst(subject)} is fast asleep and could not move`
        : lower === 'par'
          ? `${capFirst(subject)} is fully paralyzed and could not move`
          : lower === 'frz'
            ? `${capFirst(subject)} is frozen solid and could not move`
            : `${capFirst(subject)} could not move because of ${info.name.toLowerCase()}`;
    title = moveArg || info.name;
    detailReason = info.name;
    const ref = referenceRef('status', statusMap[lower]!);
    if (ref) refs.push(ref);
  } else if (parsedReason.kind === 'ability' || parsedReason.kind === 'move') {
    summaryBase = `${capFirst(subject)} could not move because of ${parsedReason.name}`;
    title = moveArg || parsedReason.name;
    detailReason = parsedReason.name;
  } else {
    summaryBase = `${capFirst(subject)} could not move because of ${reason || 'an effect'}`;
    detailReason = reason || 'Unknown reason';
  }

  const draft = ctx.createCard({
    ruleId: 'move.fail',
    key: 'fail',
    category,
    side: sideRef?.side ?? 'field',
    title,
    summaryBase,
  });
  draft.addDetail(
    { label: 'Reason', value: detailReason, kind: 'text' },
    ...(moveArg ? [{ label: 'Move', value: moveArg, kind: 'text' as const }] : []),
  );
  draft.addClaim(
    claim(`${capFirst(subject)} could not move (${detailReason})`, 'server', eventId, ctx.line.raw),
  );
  for (const ref of refs) draft.addRef(ref);
  if (category === 'move') {
    ctx.setAction({ kind: 'cant', draft, ident });
  }
}

const failRule: RuleDefinition = {
  id: 'move.fail',
  description: 'a move failure (-fail, cant)',
  matches(ctx) {
    return ctx.line.cmd === '-fail' || ctx.line.cmd === 'cant';
  },
  apply(ctx) {
    const cmd = ctx.line.cmd;
    if (cmd === 'cant') {
      handleCant(ctx);
      return;
    }
    const ident = ctx.line.args[0] ?? '';
    const action = moveAction(ctx);
    const eventId = ctx.event.id;
    const subject = ctx.subject(ident);
    const sideRef = ctx.sideOf(ident);
    if (action) {
      const extra = ctx.line.args[1] ?? '';
      let clause = 'the move failed';
      if (extra.startsWith('unboost')) {
        const stat = ctx.line.args[2] ?? '';
        clause = `the move failed to lower ${subject}'s ${statLabel(stat)}`;
      } else if (extra && !extra.startsWith('move:') && !extra.startsWith('ability:')) {
        const parsed = parseEffectPrefix(extra);
        clause =
          parsed.kind === 'none'
            ? `the move failed (${extra})`
            : `the move failed because of ${parsed.name}`;
      }
      const detailText = extra
        ? `Server-reported failure: ${extra}`
        : 'The server reported that the move failed.';
      ctx.contributeAction({
        clause,
        detail: [{ label: 'Result', value: 'Failed', kind: 'text' }],
        claims: [claim(`${action.moveName} failed`, 'server', eventId, detailText)],
        eventId,
      });
    } else {
      const draft = ctx.createCard({
        ruleId: 'move.fail',
        key: 'fail',
        category: 'move',
        side: sideRef?.side ?? 'field',
        title: ctx.lastMoveName() ?? 'Move failed',
        summaryBase: `${capFirst(subject)}'s move failed`,
      });
      draft.addDetail({ label: 'Result', value: 'Failed', kind: 'text' });
      draft.addClaim(claim(`${capFirst(subject)}'s move failed`, 'server', eventId, ctx.line.raw));
    }
  },
};

const immuneRule: RuleDefinition = {
  id: 'move.immune',
  description: 'an immunity (-immune)',
  matches(ctx) {
    return ctx.line.cmd === '-immune';
  },
  apply(ctx) {
    const ident = ctx.line.args[0] ?? '';
    const eventId = ctx.event.id;
    const subject = ctx.subject(ident);
    const action = moveAction(ctx);
    const from = ctx.line.from ?? '';
    const effect = parseEffectPrefix(from);
    const abilityName = effect.kind === 'ability' ? effect.name : null;
    const moveName = action
      ? getMove(action.moveId).exists
        ? getMove(action.moveId).name
        : action.moveName
      : (ctx.lastMoveName() ?? 'The move');
    const moveType =
      action?.moveType || (action ? getMove(action.moveId).type : getMove(moveName).type);
    const typeMultiplier = moveType ? moveTypeMultiplier(moveType, ctx.typesOf(ident)) : null;
    const typeImmunity = typeMultiplier === 0;
    const refs: Array<ReferenceEntryRef | null> = [];
    if (abilityName) {
      const ref = referenceRef('ability', abilityName);
      if (ref) refs.push(ref);
    }
    const clause = abilityName
      ? `it had no effect because of ${abilityName}`
      : `${subject} was immune`;
    const causeLabel = abilityName ?? (typeImmunity ? 'Type immunity' : 'Not stated by the server');
    const detailText = abilityName
      ? `Immune due to the ability ${abilityName}.`
      : typeImmunity
        ? 'Immune due to type matchup.'
        : 'The server reported immunity without naming a cause.';
    if (action) {
      ctx.contributeAction({
        clause,
        detail: [
          { label: 'Result', value: 'Immune', kind: 'text' },
          { label: 'Cause', value: causeLabel, kind: 'text' },
        ],
        claims: [
          claim(`${capFirst(subject)} was immune to ${moveName}`, 'server', eventId, detailText),
        ],
        refs,
        eventId,
      });
    } else {
      const draft = ctx.createCard({
        ruleId: 'move.immune',
        key: 'immune',
        category: 'move',
        side: ctx.sideOf(ident)?.side ?? 'field',
        title: abilityName ?? 'Immune',
        summaryBase: `${capFirst(subject)} was immune to the move`,
      });
      draft.addDetail(
        { label: 'Result', value: 'Immune', kind: 'text' },
        { label: 'Cause', value: causeLabel, kind: 'text' },
      );
      draft.addClaim(
        claim(`${capFirst(subject)} was immune to ${moveName}`, 'server', eventId, detailText),
      );
      for (const ref of refs) draft.addRef(ref);
    }
  },
};

const missRule: RuleDefinition = {
  id: 'move.miss',
  description: 'a miss (-miss)',
  matches(ctx) {
    return ctx.line.cmd === '-miss';
  },
  apply(ctx) {
    const ident = ctx.line.args[0] ?? '';
    const targetIdent = ctx.line.args[1] ?? '';
    const eventId = ctx.event.id;
    const action = moveAction(ctx);
    const actorSubject = ctx.subject(ident);
    const refs: Array<ReferenceEntryRef | null> = [];
    if (action) {
      const move = getMove(action.moveId);
      const moveName = move.exists ? move.name : action.moveName;
      const targetPart = targetIdent ? ` on ${ctx.subject(targetIdent)}` : '';
      ctx.contributeAction({
        clause: 'it missed',
        detail: [{ label: 'Result', value: 'Missed', kind: 'text' }],
        claims: [
          claim(
            `${moveName} missed${targetPart}`,
            'server',
            eventId,
            'The server reported a miss.',
          ),
        ],
        eventId,
      });
    } else {
      const draft = ctx.createCard({
        ruleId: 'move.miss',
        key: 'miss',
        category: 'move',
        side: ctx.sideOf(ident)?.side ?? 'field',
        title: ctx.lastMoveName() ?? 'Missed',
        summaryBase: `${capFirst(actorSubject)}'s move missed`,
      });
      draft.addDetail({ label: 'Result', value: 'Missed', kind: 'text' });
      draft.addClaim(
        claim(`${capFirst(actorSubject)}'s move missed`, 'server', eventId, ctx.line.raw),
      );
      for (const ref of refs) draft.addRef(ref);
    }
  },
};

const protectRule: RuleDefinition = {
  id: 'move.protect',
  description: 'a move blocked by Protect/Detect or similar',
  matches(ctx) {
    if (ctx.line.cmd !== '-block' && ctx.line.cmd !== '-activate') return false;
    const arg = ctx.line.args[1] ?? '';
    const parsed = effectArgName(arg);
    if (parsed.kind !== 'move') return false;
    return PROTECT_MOVES.has(parsed.name.toLowerCase().replace(/[^a-z]/g, ''));
  },
  apply(ctx) {
    const ident = ctx.line.args[0] ?? '';
    const parsed = effectArgName(ctx.line.args[1] ?? '');
    const protectName = parsed.name;
    const eventId = ctx.event.id;
    const subject = ctx.subject(ident);
    const action = moveAction(ctx);
    const moveName = action
      ? getMove(action.moveId).exists
        ? getMove(action.moveId).name
        : action.moveName
      : (ctx.lastMoveName() ?? 'The move');
    const clause = `${subject} was protected by ${protectName}`;
    if (action) {
      ctx.contributeAction({
        clause,
        detail: [
          { label: 'Result', value: `Blocked by ${protectName}`, kind: 'text' },
          { label: 'Protecting move', value: protectName, kind: 'text' },
        ],
        claims: [
          claim(
            `${protectName} blocked ${moveName}`,
            'server',
            eventId,
            `${capFirst(subject)} was protected.`,
          ),
        ],
        refs: [referenceRef('move', protectName)],
        eventId,
      });
    } else {
      const draft = ctx.createCard({
        ruleId: 'move.protect',
        key: 'protect',
        category: 'move',
        side: ctx.sideOf(ident)?.side ?? 'field',
        title: protectName,
        summaryBase: `${capFirst(subject)} was protected by ${protectName}`,
      });
      draft.addDetail(
        { label: 'Result', value: `Blocked by ${protectName}`, kind: 'text' },
        { label: 'Protecting move', value: protectName, kind: 'text' },
      );
      draft.addClaim(claim(`${protectName} blocked ${moveName}`, 'server', eventId, null));
      draft.addRef(referenceRef('move', protectName));
    }
  },
};

export const MOVE_EFFECTIVENESS_HELPERS = { moveTypeMultiplier, multiplierText };

export const MOVE_RULES: RuleDefinition[] = [
  damageRule,
  statusRule,
  boostRule,
  failRule,
  immuneRule,
  missRule,
  protectRule,
];
