// Boost rule family: stat-stage changes outside a move card (-boost/-unboost from
// abilities, items, switches, or end-of-turn effects), per FR-020.

import type { CardClaim } from '../cards/types';
import { referenceRef } from '../reference/entries';
import {
  capFirst,
  formatMultiplier,
  multiplierFormula,
  numberWord,
  statLabel,
} from '../reference/labels';
import type { RuleDefinition } from './types';

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

function isExternalSource(from: string | null): boolean {
  return !!from && /^(item|ability):\s*/i.test(from);
}

const boostRule: RuleDefinition = {
  id: 'boost.change',
  description: 'stat-stage change outside a move card (-boost, -unboost)',
  matches(ctx) {
    if (ctx.line.cmd !== '-boost' && ctx.line.cmd !== '-unboost') return false;
    const handledByMove = ctx.action?.kind === 'move' && !isExternalSource(ctx.line.from);
    return !handledByMove;
  },
  apply(ctx) {
    const ident = ctx.line.args[0] ?? '';
    const stat = ctx.line.args[1] ?? '';
    const rawDelta = Number.parseInt(ctx.line.args[2] ?? '0', 10);
    const isRaise = ctx.line.cmd === '-boost';
    const safeDelta = Number.isFinite(rawDelta) ? rawDelta : 0;
    const delta = isRaise ? safeDelta : -safeDelta;
    const magnitude = Math.abs(safeDelta);
    const stageWord = magnitude === 1 ? 'stage' : 'stages';
    const newStage = ctx.stage(stat, ident);
    const statName = statLabel(stat);
    const subject = ctx.subject(ident);
    const sideRef = ctx.sideOf(ident);
    const eventId = ctx.event.id;
    const success = safeDelta !== 0;
    const summaryBase = success
      ? `${capFirst(subject)}'s ${statName} ${isRaise ? 'rose' : 'fell'} by ${numberWord(magnitude)} ${stageWord}`
      : `${capFirst(subject)}'s ${statName} could not go ${isRaise ? 'higher' : 'lower'}`;
    const signedStage = `${newStage >= 0 ? '+' : ''}${newStage}`;
    const changeText = `${delta > 0 ? '+' : ''}${delta}`;
    const ref = referenceRef('boost', stat);

    const draft = ctx.createCard({
      ruleId: 'boost.change',
      category: 'boost',
      side: sideRef?.side ?? 'field',
      title: `${statName} ${isRaise ? 'rose' : 'fell'}`,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Stat', value: statName, kind: 'text' },
      { label: 'Direction', value: isRaise ? 'Raised' : 'Lowered', kind: 'text' },
      { label: 'Change', value: `${changeText} ${stageWord}`, kind: 'number' },
      { label: 'New stage', value: signedStage, kind: 'number' },
      { label: `${statName} multiplier`, value: multiplierFormula(newStage), kind: 'formula' },
    );
    if (ctx.line.from) {
      draft.addDetail({ label: 'Source', value: ctx.line.from, kind: 'text' });
    }
    draft.addClaim(
      claim(
        `${capFirst(subject)}'s ${statName} ${isRaise ? 'rose' : 'fell'} by ${numberWord(magnitude)} ${stageWord}`,
        'server',
        eventId,
        `Server-reported change ${changeText}; new stage ${signedStage}; multiplier ${formatMultiplier(newStage)}.`,
      ),
    );
    draft.addClaim(
      claim(
        `Stat stages multiply ${statName} by a standard stage multiplier`,
        'dex',
        eventId,
        `At stage ${signedStage}: ${multiplierFormula(newStage)}`,
      ),
    );
    draft.addRef(ref);

    const clause = success
      ? `${subject}'s ${statName} ${isRaise ? 'rose' : 'fell'} by ${numberWord(magnitude)} ${stageWord}`
      : `${subject}'s ${statName} could not go ${isRaise ? 'higher' : 'lower'}`;
    if (ctx.action) {
      ctx.contributeAction({
        clause,
        detail: draft.getDetail().slice(0, 4),
        refs: ref ? [ref] : [],
        eventId,
      });
    }
    if (ctx.trigger && !isExternalSource(ctx.line.from)) {
      ctx.contributeTrigger({
        clause,
        detail: draft.getDetail().filter((item) => item.label !== 'Source'),
        claims: [
          claim(
            `${capFirst(subject)}'s ${statName} ${isRaise ? 'rose' : 'fell'}`,
            'server',
            eventId,
            `Server-reported change ${changeText}; new stage ${signedStage}; multiplier ${formatMultiplier(newStage)}.`,
          ),
        ],
        refs: ref ? [ref] : [],
        eventId,
      });
    }
  },
};

export const BOOST_RULES: RuleDefinition[] = [boostRule];
