// Status rule family: status conditions starting, being cured, or changing outside a move card.

import type { CardClaim } from '../cards/types';
import { referenceRef } from '../reference/entries';
import { capFirst, statusInfo } from '../reference/labels';
import { parseEffectPrefix } from './normalize';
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

const statusRule: RuleDefinition = {
  id: 'status.change',
  description: 'status condition started, cured, or changed outside a move card',
  matches(ctx) {
    if (ctx.line.cmd !== '-status' && ctx.line.cmd !== '-curestatus') return false;
    const handledByMove = ctx.action?.kind === 'move' && !isExternalSource(ctx.line.from);
    return !handledByMove;
  },
  apply(ctx) {
    const ident = ctx.line.args[0] ?? '';
    const status = ctx.line.args[1] ?? '';
    const info = statusInfo(status);
    const subject = ctx.subject(ident);
    const sideRef = ctx.sideOf(ident);
    const eventId = ctx.event.id;
    const from = ctx.line.from;
    const fromParsed = parseEffectPrefix(from);
    const sourceLabel =
      fromParsed.kind === 'item' || fromParsed.kind === 'ability' || fromParsed.kind === 'move'
        ? fromParsed.name
        : (from ?? '');

    const isCure = ctx.line.cmd === '-curestatus';
    const summaryBase = isCure
      ? `${capFirst(subject)} was cured of ${info.name.toLowerCase()}`
      : `${capFirst(subject)} was ${info.adjective}`;

    const draft = ctx.createCard({
      ruleId: 'status.change',
      category: 'status',
      side: sideRef?.side ?? 'field',
      title: info.name,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Status', value: info.name, kind: 'text' },
      { label: 'Effect', value: info.description, kind: 'text' },
      ...(sourceLabel ? [{ label: 'Source', value: sourceLabel, kind: 'text' as const }] : []),
    );
    draft.addClaim(
      claim(
        isCure
          ? `${capFirst(subject)} was cured of ${info.name}`
          : `${capFirst(subject)} was ${info.adjective}`,
        'server',
        eventId,
        ctx.line.raw,
      ),
    );
    draft.addClaim(claim(`${info.name} is a status condition`, 'dex', eventId, info.description));
    const ref = referenceRef('status', status);
    draft.addRef(ref);

    const clause = isCure
      ? `${subject} was cured of ${info.name.toLowerCase()}`
      : `${subject} was ${info.adjective}`;
    if (ctx.action) {
      ctx.contributeAction({
        clause,
        refs: ref ? [ref] : [],
        eventId,
      });
    }
    if (ctx.trigger && !isExternalSource(from)) {
      ctx.contributeTrigger({
        clause,
        refs: ref ? [ref] : [],
        eventId,
      });
    }
    if (fromParsed.kind === 'ability' || fromParsed.kind === 'item') {
      draft.addRef(referenceRef(fromParsed.kind, fromParsed.name));
    }
  },
};

export const STATUS_RULES: RuleDefinition[] = [statusRule];
