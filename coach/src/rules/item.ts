// Item rule family: held item announcements, consumption, and visible triggers with owner,
// plain-language effect, and what changed (FR-019).

import { toID } from '@pkmn/dex';

import type { CardDraft } from '../cards/compose';
import type { CardClaim } from '../cards/types';
import { getItem } from '../dex';
import { referenceRef } from '../reference/entries';
import {
  capFirst,
  formatMultiplier,
  lowerFirst,
  numberWord,
  statLabel,
  statusInfo,
} from '../reference/labels';
import { effectArgName, parseEffectPrefix } from './normalize';
import type { RuleContext, RuleDefinition } from './types';

interface ItemTriggerInfo {
  name: string;
  ownerIdent: string;
  mode: 'item' | 'enditem' | 'activate' | 'from';
}

export function extractItemNameFromFrom(from: string | null): string | null {
  if (!from) return null;
  if (!/^item:\s*/i.test(from)) return null;
  const parsed = parseEffectPrefix(from);
  return parsed.kind === 'item' && parsed.name
    ? parsed.name
    : from.replace(/^item:\s*/i, '').trim();
}

function identifyItemEvent(ctx: RuleContext): ItemTriggerInfo | null {
  const { cmd, args, from, of } = ctx.line;
  if (cmd === '-item') {
    const ownerIdent = args[0] ?? '';
    const name = args[1] ?? '';
    if (!ownerIdent || !name) return null;
    return { name, ownerIdent, mode: 'item' };
  }
  if (cmd === '-enditem') {
    const ownerIdent = args[0] ?? '';
    const name = args[1] ?? '';
    if (!ownerIdent || !name) return null;
    return { name, ownerIdent, mode: 'enditem' };
  }
  if (cmd === '-activate' || cmd === '-block') {
    const parsed = effectArgName(args[1]);
    if (parsed.kind !== 'item' || !parsed.name) return null;
    return { name: parsed.name, ownerIdent: args[0] ?? '', mode: 'activate' };
  }
  const fromName = extractItemNameFromFrom(from);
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

function actionContributionAllowed(ctx: RuleContext, info: ItemTriggerInfo): boolean {
  if (!ctx.action) return false;
  const cmd = ctx.line.cmd;
  if (info.mode === 'item' || info.mode === 'enditem') return true;
  if (info.mode === 'activate') return true;
  if (info.mode === 'from') {
    return ['-weather', '-fieldstart', '-sidestart', '-fieldend', '-sideend'].includes(cmd);
  }
  return false;
}

function describeItemLineChange(
  ctx: RuleContext,
  draft: CardDraft,
  info: ItemTriggerInfo,
  display: string,
): void {
  const { cmd, args } = ctx.line;
  const eventId = ctx.event.id;
  const ownerSubject = ctx.subject(info.ownerIdent);

  switch (cmd) {
    case '-item': {
      if (ctx.line.from) {
        draft.addClause(`it was acquired through ${ctx.line.from.replace(/^move:\s*/i, '')}`);
        draft.addClaim(
          claim(`${capFirst(ownerSubject)} acquired ${display}`, 'server', eventId, ctx.line.raw),
        );
      }
      return;
    }
    case '-enditem': {
      const from = ctx.line.from ?? '';
      if (/^move:\s*Knock Off/i.test(from) || /^Knock Off$/i.test(from)) {
        draft.addDetail({ label: 'Cause', value: 'Knock Off', kind: 'text' });
        draft.addClaim(claim(`${display} was knocked off`, 'server', eventId, ctx.line.raw));
      } else if (ctx.line.kw.eat) {
        draft.addDetail({ label: 'Cause', value: 'Eaten', kind: 'text' });
        draft.addClaim(claim(`${display} was eaten`, 'server', eventId, ctx.line.raw));
      } else {
        draft.addDetail({ label: 'Cause', value: 'Consumed or removed', kind: 'text' });
        draft.addClaim(claim(`${display} was used up`, 'server', eventId, ctx.line.raw));
      }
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
    case '-damage': {
      const ident = args[0] ?? '';
      const change = ctx.hpChange;
      const max = change?.max ?? ctx.hpState(ident)?.hpMax ?? 100;
      const after = change?.after ?? ctx.hpState(ident)?.hp ?? 0;
      const amount = change?.amount ?? 0;
      const pct = max > 0 ? Math.round((amount / max) * 100) : 0;
      const targetSubject = ctx.subject(ident);
      draft.addClause(`it damaged ${targetSubject}`);
      draft.addDetail({
        label: 'HP change',
        value: `-${pct}% (${after}/${max} HP)`,
        kind: 'number',
      });
      draft.addClaim(
        claim(
          `${display} damaged ${capFirst(targetSubject)}`,
          'server',
          eventId,
          `Lost ${pct}% of max HP.`,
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
          null,
        ),
      );
      draft.addRef(referenceRef('status', status));
      return;
    }
    case '-activate': {
      draft.addClaim(claim(`${display} activated`, 'server', eventId, ctx.line.raw));
      return;
    }
    default:
      return;
  }
  void info;
}

function inferItemSummary(ctx: RuleContext, info: ItemTriggerInfo, display: string): string {
  const ownerSubject = capFirst(ctx.subject(info.ownerIdent));
  const cmd = ctx.line.cmd;
  if (cmd === '-item') {
    if (ctx.line.from) return `${ownerSubject} received ${display}`;
    return `${ownerSubject} revealed ${display}`;
  }
  if (cmd === '-enditem') {
    const from = ctx.line.from ?? '';
    if (/^move:\s*Knock Off/i.test(from) || /^Knock Off$/i.test(from)) {
      return `${ownerSubject}'s ${display} was knocked off`;
    }
    if (ctx.line.kw.eat) return `${ownerSubject}'s ${display} was eaten`;
    return `${ownerSubject}'s ${display} was used up`;
  }
  if (cmd === '-activate') {
    return `${ownerSubject}'s ${display} activated`;
  }
  return `${ownerSubject}'s ${display} triggered`;
  void info;
}

const itemRule: RuleDefinition = {
  id: 'item.trigger',
  description: 'an item announcement/trigger (-item, -enditem, -activate item:, -from item:)',
  matches(ctx) {
    return identifyItemEvent(ctx) !== null;
  },
  apply(ctx) {
    const info = identifyItemEvent(ctx);
    if (!info) return;
    const ownerRef = ctx.sideOf(info.ownerIdent);
    if (!ownerRef) return;
    const ownerSide = ctx.sideIdOf(info.ownerIdent);
    if (!ownerSide) return;
    const dexItem = getItem(info.name);
    const display = dexItem.exists ? dexItem.name : info.name;
    const description = dexItem.exists
      ? dexItem.shortDesc || dexItem.desc || `${display} is a held item.`
      : `${display} is a held item.`;
    const nameId = toID(display);
    const eventId = ctx.event.id;

    const existing = ctx.trigger;
    if (
      existing &&
      existing.kind === 'item' &&
      existing.sideId === ownerSide &&
      existing.nameId === nameId &&
      info.mode === 'from'
    ) {
      describeItemLineChange(ctx, existing.draft, info, display);
      existing.draft.addEventId(eventId);
      return;
    }

    const summaryBase = inferItemSummary(ctx, info, display);
    const draft = ctx.createCard({
      ruleId: 'item.trigger',
      category: 'item',
      side: ownerRef.side,
      title: display,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Owner', value: ctx.displayName(info.ownerIdent), kind: 'text' },
      { label: 'Effect', value: description, kind: 'text' },
    );
    draft.addClaim(claim(`${display} triggered`, 'server', eventId, ctx.line.raw));
    draft.addClaim(claim(`${display} is a held item`, 'dex', eventId, description));
    draft.addRef(referenceRef('item', display));
    ctx.beginTrigger({ kind: 'item', sideId: ownerSide, nameId, name: display, draft });

    describeItemLineChange(ctx, draft, info, display);

    if (actionContributionAllowed(ctx, info)) {
      ctx.contributeAction({
        clause: lowerFirst(inferItemSummary(ctx, info, display)),
        claims: [claim(`${display} triggered`, 'server', eventId, ctx.line.raw)],
        refs: [referenceRef('item', display)],
        eventId,
      });
    }
  },
};

export const ITEM_RULES: RuleDefinition[] = [itemRule];
