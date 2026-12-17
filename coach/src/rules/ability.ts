// Ability rule family: announcements and visibly triggered abilities, with owner, plain-language
// effect, and what changed as a result (FR-019).

import { toID } from '@pkmn/dex';

import type { CardClaim } from '../cards/types';
import { getAbility } from '../dex';
import { referenceRef } from '../reference/entries';
import {
  WEATHER_ALIASES,
  WEATHER_INFO,
  capFirst,
  formatMultiplier,
  numberWord,
  statLabel,
  statusInfo,
  stripConditionPrefix,
  stripMovePrefix,
} from '../reference/labels';
import { effectArgName, parseEffectPrefix, parseHpCondition } from './normalize';
import type { RuleContext, RuleDefinition } from './types';

interface AbilityTriggerInfo {
  name: string;
  ownerIdent: string;
  mode: 'ability' | 'endability' | 'activate' | 'block' | 'start' | 'transform' | 'from';
}

function extractAbilityNameFromFrom(from: string | null): string | null {
  if (!from) return null;
  const parsed = parseEffectPrefix(from);
  if (parsed.kind === 'ability' && parsed.name) return parsed.name;
  if (/^ability:\s*/i.test(from)) return from.replace(/^ability:\s*/i, '').trim();
  return null;
}

function identifyAbilityEvent(ctx: RuleContext): AbilityTriggerInfo | null {
  const { cmd, args, from, of } = ctx.line;
  if (cmd === '-ability') {
    const ownerIdent = args[0] ?? '';
    const name = args[1] ?? '';
    if (!ownerIdent || !name) return null;
    return { name, ownerIdent, mode: 'ability' };
  }
  if (cmd === '-endability') {
    const ownerIdent = args[0] ?? '';
    const name = args[1] ?? '';
    if (!ownerIdent || !name || name === 'none') return null;
    return { name, ownerIdent, mode: 'endability' };
  }
  if (cmd === '-activate' || cmd === '-block') {
    const parsed = effectArgName(args[1]);
    if (parsed.kind !== 'ability' || !parsed.name) return null;
    return {
      name: parsed.name,
      ownerIdent: args[0] ?? '',
      mode: cmd === '-block' ? 'block' : 'activate',
    };
  }
  if (cmd === '-start') {
    const parsed = effectArgName(args[1]);
    if (parsed.kind === 'ability' && parsed.name) {
      return { name: parsed.name, ownerIdent: args[0] ?? '', mode: 'start' };
    }
    const fromName = extractAbilityNameFromFrom(from);
    if (fromName) {
      return { name: fromName, ownerIdent: of ?? args[0] ?? '', mode: 'from' };
    }
    return null;
  }
  if (cmd === '-transform') {
    const fromName = extractAbilityNameFromFrom(from);
    if (fromName) return { name: fromName, ownerIdent: of ?? args[0] ?? '', mode: 'transform' };
    return null;
  }
  const fromName = extractAbilityNameFromFrom(from);
  if (fromName) {
    const ownerIdent = of ?? args[0] ?? '';
    if (!ownerIdent) return null;
    return { name: fromName, ownerIdent, mode: 'from' };
  }
  return null;
}

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

function actionContributionAllowed(ctx: RuleContext, info: AbilityTriggerInfo): boolean {
  if (!ctx.action) return false;
  const cmd = ctx.line.cmd;
  if (info.mode === 'ability' || info.mode === 'endability') return true;
  if (info.mode === 'activate' || info.mode === 'block' || info.mode === 'start') return true;
  if (info.mode === 'transform') return true;
  if (
    info.mode === 'from' &&
    [
      '-weather',
      '-fieldstart',
      '-fieldend',
      '-sidestart',
      '-sideend',
      '-item',
      '-enditem',
    ].includes(cmd)
  ) {
    return true;
  }
  return false;
}

function describeAbilityLineChange(
  ctx: RuleContext,
  draft: import('../cards/compose').CardDraft,
  info: AbilityTriggerInfo,
  display: string,
): void {
  const { cmd, args, from, of } = ctx.line;
  const eventId = ctx.event.id;
  const ownerSubject = ctx.subject(info.ownerIdent);

  switch (cmd) {
    case '-weather': {
      const raw = args[0] ?? '';
      if (raw === 'none') {
        draft.addClause('the weather cleared');
        draft.addDetail({ label: 'Weather', value: 'Cleared', kind: 'text' });
      } else {
        const key = WEATHER_ALIASES[toID(raw)] ?? toID(raw);
        const weatherInfo = WEATHER_INFO[key];
        const weatherName = weatherInfo?.name ?? stripConditionPrefix(raw);
        draft.addClause(`the weather became ${weatherName.toLowerCase()}`);
        draft.addDetail(
          { label: 'Weather', value: weatherName, kind: 'text' },
          ...(weatherInfo
            ? [{ label: 'Weather effect', value: weatherInfo.description, kind: 'text' as const }]
            : []),
        );
        const ref = referenceRef('weather', key);
        draft.addRef(ref);
        draft.addClaim(claim(`The weather became ${weatherName}`, 'server', eventId, null));
      }
      return;
    }
    case '-fieldstart': {
      const condition = stripConditionPrefix(stripMovePrefix(args[0] ?? ''));
      draft.addClause(`${condition} started on the field`);
      draft.addDetail({ label: 'Field condition', value: condition, kind: 'text' });
      draft.addClaim(claim(`${condition} started`, 'server', eventId, null));
      return;
    }
    case '-sidestart': {
      const raw = args[1] ?? '';
      const condition = stripConditionPrefix(stripMovePrefix(raw));
      const sideIdent = args[0] ?? '';
      const sideRef = ctx.sideOf(sideIdent);
      const sideWord = sideRef?.side === 'self' ? 'your' : "the opponent's";
      draft.addClause(`${condition} was set on ${sideWord} side of the field`);
      draft.addDetail({ label: 'Hazard or condition', value: condition, kind: 'text' });
      draft.addClaim(claim(`${condition} was set on ${sideWord} side`, 'server', eventId, null));
      return;
    }
    case '-immune': {
      const targetIdent = args[0] ?? info.ownerIdent;
      draft.addClause(`it made ${ctx.subject(targetIdent)} immune to the move`);
      draft.addDetail({ label: 'Result', value: 'Immune', kind: 'text' });
      draft.addClaim(
        claim(
          `${display} made ${capFirst(ctx.subject(targetIdent))} immune`,
          'server',
          eventId,
          null,
        ),
      );
      return;
    }
    case '-damage': {
      const ident = args[0] ?? '';
      const hp = parseHpCondition(args[1] ?? '');
      const change = ctx.hpChange;
      const max = change?.max ?? ctx.hpState(ident)?.hpMax ?? hp.hpMax ?? 100;
      const after = change?.after ?? ctx.hpState(ident)?.hp ?? hp.hp;
      const amount = change?.amount ?? 0;
      const pct = max > 0 ? Math.round((amount / max) * 100) : 0;
      const targetSubject = ctx.subject(ident);
      if (ident === info.ownerIdent) {
        draft.addClause(`it cost ${targetSubject} HP`);
      } else {
        draft.addClause(`it damaged ${targetSubject}`);
      }
      draft.addDetail({
        label: 'HP change',
        value: `-${pct}% (${after}/${max} HP)`,
        kind: 'number',
      });
      draft.addClaim(
        claim(
          `${display} caused ${capFirst(targetSubject)} to lose HP`,
          'server',
          eventId,
          `Lost ${pct}% of max HP.`,
        ),
      );
      return;
    }
    case '-heal': {
      const ident = args[0] ?? '';
      const change = ctx.hpChange;
      const max = change?.max ?? ctx.hpState(ident)?.hpMax ?? 100;
      const after = change?.after ?? ctx.hpState(ident)?.hp ?? 0;
      const amount = change?.amount ?? 0;
      const pct = max > 0 ? Math.round((amount / max) * 100) : 0;
      const targetSubject = ctx.subject(ident);
      draft.addClause(`it restored HP to ${targetSubject}`);
      draft.addDetail({
        label: 'HP change',
        value: `+${pct}% (${after}/${max} HP)`,
        kind: 'number',
      });
      draft.addClaim(
        claim(
          `${display} restored HP to ${capFirst(targetSubject)}`,
          'server',
          eventId,
          `Restored ${pct}% of max HP.`,
        ),
      );
      return;
    }
    case '-boost':
    case '-unboost': {
      const ident = args[0] ?? '';
      const stat = args[1] ?? '';
      const rawDelta = Number.parseInt(args[2] ?? '0', 10);
      const delta = cmd === '-boost' ? rawDelta : -rawDelta;
      const newStage = ctx.stage(stat, ident);
      const statName = statLabel(stat);
      const verb = cmd === '-boost' ? 'raised' : 'lowered';
      const magnitude = Math.abs(Number.isFinite(delta) ? delta : 0);
      draft.addClause(
        `it ${verb} ${ctx.subject(ident)}'s ${statName} by ${numberWord(magnitude)} ${magnitude === 1 ? 'stage' : 'stages'}`,
      );
      draft.addDetail(
        { label: 'Stat', value: statName, kind: 'text' },
        { label: 'Change', value: `${delta > 0 ? '+' : ''}${delta} stage(s)`, kind: 'number' },
        { label: 'New stage', value: `${newStage >= 0 ? '+' : ''}${newStage}`, kind: 'number' },
        { label: `${statName} multiplier`, value: formatMultiplier(newStage), kind: 'formula' },
      );
      draft.addClaim(
        claim(
          `${capFirst(ctx.subject(ident))}'s ${statName} ${cmd === '-boost' ? 'rose' : 'fell'}`,
          'server',
          eventId,
          `Server-reported change ${delta > 0 ? '+' : ''}${delta}; new stage ${newStage}; multiplier ${formatMultiplier(newStage)}.`,
        ),
      );
      draft.addRef(referenceRef('boost', stat));
      return;
    }
    case '-status': {
      const ident = args[0] ?? '';
      const status = args[1] ?? '';
      const infoStatus = statusInfo(status);
      draft.addClause(`${ctx.subject(ident)} was ${infoStatus.adjective}`);
      draft.addDetail({ label: 'Status', value: infoStatus.name, kind: 'text' });
      draft.addClaim(
        claim(
          `${capFirst(ctx.subject(ident))} was ${infoStatus.adjective}`,
          'server',
          eventId,
          `Status: ${status}`,
        ),
      );
      draft.addRef(referenceRef('status', status));
      return;
    }
    case '-curestatus': {
      const ident = args[0] ?? '';
      const status = args[1] ?? '';
      const infoStatus = statusInfo(status);
      draft.addClause(`${ctx.subject(ident)} was cured of ${infoStatus.name.toLowerCase()}`);
      draft.addClaim(
        claim(
          `${capFirst(ctx.subject(ident))} was cured of ${infoStatus.name}`,
          'server',
          eventId,
          `Status: ${status}`,
        ),
      );
      draft.addRef(referenceRef('status', status));
      return;
    }
    case '-start': {
      const arg = args[1] ?? '';
      const parsed = effectArgName(arg);
      if (parsed.kind === 'ability') {
        // Flash Fire and similar `-start ... ability: X` lines: the base sentence already
        // states that the ability activated; add the effect detail only.
        draft.addDetail({ label: 'Effect started', value: display, kind: 'text' });
        draft.addClaim(claim(`${display} took effect`, 'server', eventId, ctx.line.raw));
        return;
      }
      if (/^typechange$/i.test(arg) || /^typeadd$/i.test(arg)) {
        const type = args[2] ?? '';
        draft.addClause(`${ctx.subject(args[0] ?? '')}'s type changed to ${type}`);
        draft.addDetail({ label: 'New type', value: type, kind: 'text' });
        draft.addClaim(
          claim(`${display} changed the Pokémon's type to ${type}`, 'server', eventId, null),
        );
        draft.addRef(referenceRef('type', type));
        return;
      }
      draft.addClause(`${display} took effect`);
      draft.addClaim(claim(`${display} took effect`, 'server', eventId, null));
      return;
    }
    case '-transform': {
      const target = args[1] ?? '';
      const targetName = ctx.displayName(target);
      draft.addClause(`it transformed into ${targetName}`);
      draft.addDetail({ label: 'Transformed into', value: targetName, kind: 'text' });
      draft.addClaim(
        claim(`${display} transformed the Pokémon into ${targetName}`, 'server', eventId, null),
      );
      draft.addRef(referenceRef('species', targetName));
      return;
    }
    case '-block': {
      draft.addClause('it blocked the incoming move');
      draft.addDetail({ label: 'Result', value: 'Move blocked', kind: 'text' });
      draft.addClaim(claim(`${display} blocked a move`, 'server', eventId, null));
      return;
    }
    case '-activate': {
      // Plain activation (e.g. Cud Chew, Protosynthesis): summary already states activation.
      const extra = args[2] ?? '';
      if (extra) {
        draft.addDetail({ label: 'Activation detail', value: extra, kind: 'text' });
      }
      return;
    }
    case '-endability': {
      draft.addClause('the ability stopped applying');
      draft.addClaim(claim(`${display} stopped applying`, 'server', eventId, null));
      return;
    }
    default: {
      if (from) {
        draft.addClause(`${display} took effect`);
        draft.addClaim(claim(`${display} took effect`, 'server', eventId, ctx.line.raw));
      }
      void ownerSubject;
      void of;
      return;
    }
  }
}

const abilityRule: RuleDefinition = {
  id: 'ability.trigger',
  description: 'an ability announcement/trigger (-ability, -activate ability:, -from ability:)',
  matches(ctx) {
    return identifyAbilityEvent(ctx) !== null;
  },
  apply(ctx) {
    const info = identifyAbilityEvent(ctx);
    if (!info) return;
    const ownerRef = ctx.sideOf(info.ownerIdent);
    if (!ownerRef) return;
    const ownerSide = ctx.sideIdOf(info.ownerIdent);
    if (!ownerSide) return;
    const dexAbility = getAbility(info.name);
    const display = dexAbility.exists ? dexAbility.name : info.name;
    const description = dexAbility.exists
      ? dexAbility.shortDesc || dexAbility.desc || `${display} is a Pokémon ability.`
      : `${display} is a Pokémon ability.`;
    const nameId = toID(display);
    const eventId = ctx.event.id;
    const ownerSubject = ctx.subject(info.ownerIdent);

    const existing = ctx.trigger;
    if (
      existing &&
      existing.kind === 'ability' &&
      existing.sideId === ownerSide &&
      existing.nameId === nameId &&
      info.mode === 'from'
    ) {
      describeAbilityLineChange(ctx, existing.draft, info, display);
      existing.draft.addEventId(eventId);
      return;
    }

    const verb = info.mode === 'endability' ? 'ended' : 'activated';
    const draft = ctx.createCard({
      ruleId: 'ability.trigger',
      category: 'ability',
      side: ownerRef.side,
      title: display,
      summaryBase: `${capFirst(ownerSubject)}'s ${display} ${verb}`,
    });
    draft.addDetail(
      { label: 'Owner', value: ctx.displayName(info.ownerIdent), kind: 'text' },
      { label: 'Effect', value: description, kind: 'text' },
    );
    draft.addClaim(claim(`${display} ${verb}`, 'server', eventId, ctx.line.raw));
    draft.addClaim(claim(`${display} is a Pokémon ability`, 'dex', eventId, description));
    draft.addRef(referenceRef('ability', display));
    ctx.beginTrigger({ kind: 'ability', sideId: ownerSide, nameId, name: display, draft });

    describeAbilityLineChange(ctx, draft, info, display);

    if (actionContributionAllowed(ctx, info)) {
      ctx.contributeAction({
        clause: `${ownerSubject}'s ${display} ${verb}`,
        claims: [claim(`${display} ${verb}`, 'server', eventId, ctx.line.raw)],
        refs: [referenceRef('ability', display)],
        eventId,
      });
    }
  },
};

export const ABILITY_RULES: RuleDefinition[] = [abilityRule];
export { stripMovePrefix };
