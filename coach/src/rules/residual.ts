// Residual rule family: end-of-turn damage and healing (weather, status, binding moves,
// terrain, held items, abilities), per FR-012/FR-021.

import { toID } from '@pkmn/dex';

import type { CardClaim } from '../cards/types';
import { getMove } from '../dex';
import { referenceRef } from '../reference/entries';
import {
  STATUS_INFO,
  WEATHER_ALIASES,
  WEATHER_INFO,
  capFirst,
  statusInfo,
} from '../reference/labels';
import { parseEffectPrefix } from './normalize';
import type { RuleContext, RuleDefinition } from './types';

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

interface ResidualCause {
  label: string;
  category: 'status' | 'field';
  description: string | null;
}

function describeResidualCause(from: string | null): ResidualCause {
  if (!from) return { label: 'an end-of-turn effect', category: 'field', description: null };
  const parsed = parseEffectPrefix(from);
  const lower = from.trim().toLowerCase();
  if (STATUS_INFO[lower]) {
    const info = statusInfo(lower);
    return {
      label: lower === 'tox' ? 'bad poison' : lower === 'psn' ? 'poison' : info.name.toLowerCase(),
      category: 'status',
      description: info.description,
    };
  }
  if (parsed.kind === 'item') {
    return { label: parsed.name, category: 'field', description: null };
  }
  if (parsed.kind === 'ability') {
    return { label: parsed.name, category: 'field', description: null };
  }
  if (parsed.kind === 'move') {
    return { label: parsed.name, category: 'field', description: null };
  }
  try {
    const move = getMove(from);
    if (move.exists) return { label: move.name, category: 'field', description: null };
  } catch {
    // Fall through to the weather/terrain/raw-cause handling below.
  }
  const weatherKey = WEATHER_ALIASES[toID(from)];
  if (weatherKey && WEATHER_INFO[weatherKey]) {
    return {
      label: WEATHER_INFO[weatherKey]!.name,
      category: 'field',
      description: WEATHER_INFO[weatherKey]!.description,
    };
  }
  if (toID(from) === 'grassyterrain') {
    return { label: 'Grassy Terrain', category: 'field', description: null };
  }
  return { label: from, category: 'field', description: null };
}

function refForCause(ctx: RuleContext, cause: ResidualCause): ReturnType<typeof referenceRef> {
  const from = ctx.line.from;
  if (!from) return null;
  const parsed = parseEffectPrefix(from);
  if (parsed.kind === 'item') return referenceRef('item', parsed.name);
  if (parsed.kind === 'ability') return referenceRef('ability', parsed.name);
  if (parsed.kind === 'move') return referenceRef('move', parsed.name);
  try {
    const move = getMove(from);
    if (move.exists) return referenceRef('move', move.name);
  } catch {
    // Fall through to the remaining reference lookups.
  }
  if (STATUS_INFO[from.trim().toLowerCase()])
    return referenceRef('status', from.trim().toLowerCase());
  if (WEATHER_ALIASES[toID(from)]) return referenceRef('weather', from);
  if (toID(from) === 'grassyterrain') return referenceRef('terrain', 'grassyterrain');
  void cause;
  return null;
}

const residualRule: RuleDefinition = {
  id: 'residual.endturn',
  description: 'end-of-turn residual damage/heal',
  matches(ctx) {
    if (!ctx.residual) return false;
    return ctx.line.cmd === '-damage' || ctx.line.cmd === '-heal';
  },
  apply(ctx) {
    const isDamage = ctx.line.cmd === '-damage';
    const ident = ctx.line.args[0] ?? '';
    const cause = describeResidualCause(ctx.line.from);
    const change = ctx.hpChange;
    const state = ctx.hpState(ident);
    const max = change?.max ?? state?.hpMax ?? 100;
    const after = change?.after ?? state?.hp ?? 0;
    const amount = change?.amount ?? 0;
    const pct = change?.percentAfter ?? (max > 0 ? Math.round((after / max) * 100) : 0);
    const amountPct = max > 0 ? Math.round((amount / max) * 100) : 0;
    const subject = ctx.subject(ident);
    const eventId = ctx.event.id;
    const sideRef = ctx.sideOf(ident);
    const summaryBase = isDamage
      ? `${capFirst(subject)} took damage from ${cause.label}`
      : `${capFirst(subject)} restored HP from ${cause.label}`;
    const title = cause.label.charAt(0).toUpperCase() + cause.label.slice(1);
    const ref = refForCause(ctx, cause);

    // A residual heal/damage caused by a held item or ability already has its trigger card;
    // keep one entry for it and just attach the end-of-turn timing context.
    const causeParsed = parseEffectPrefix(ctx.line.from);
    const trigger = ctx.trigger;
    const sideId = ctx.sideIdOf(ident);
    const attachToTrigger = Boolean(
      trigger &&
      sideId &&
      trigger.sideId === sideId &&
      ((trigger.kind === 'item' && causeParsed.kind === 'item') ||
        (trigger.kind === 'ability' && causeParsed.kind === 'ability')) &&
      toID(trigger.name) === toID(causeParsed.name),
    );
    if (attachToTrigger && trigger) {
      ctx.contributeTrigger({
        detail: [{ label: 'Timing', value: 'End of turn', kind: 'text' }],
        refs: [ref],
        eventId,
      });
      trigger.draft.addEventId(eventId);
      return;
    }

    const draft = ctx.createCard({
      ruleId: 'residual.endturn',
      category: cause.category,
      side: sideRef?.side ?? 'field',
      title,
      summaryBase,
    });
    draft.addDetail(
      {
        label: isDamage ? 'Residual damage' : 'Residual healing',
        value: `${isDamage ? '-' : '+'}${amountPct}% (${after}/${max} HP)`,
        kind: 'number',
      },
      { label: 'HP after', value: `${pct}%`, kind: 'number' },
      { label: 'Cause', value: cause.label, kind: 'text' },
      { label: 'Timing', value: 'End of turn', kind: 'text' },
      ...(cause.description
        ? [{ label: 'Effect', value: cause.description, kind: 'text' as const }]
        : []),
    );
    draft.addClaim(
      claim(
        `${capFirst(subject)} ${isDamage ? 'took damage' : 'restored HP'} from ${cause.label} at the end of the turn`,
        'server',
        eventId,
        ctx.line.raw,
      ),
    );
    if (cause.description) {
      draft.addClaim(
        claim(`${cause.label} is an end-of-turn effect`, 'dex', eventId, cause.description),
      );
    }
    draft.addRef(ref);
  },
};

export const RESIDUAL_RULES: RuleDefinition[] = [residualRule];
