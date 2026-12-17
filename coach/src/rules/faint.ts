// Faint rule family: a faint card with side, cause (when reported) and visible consequence.

import type { CardClaim } from '../cards/types';
import { referenceRef } from '../reference/entries';
import { capFirst } from '../reference/labels';
import type { RuleDefinition } from './types';

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

const faintRule: RuleDefinition = {
  id: 'faint',
  description: 'a faint',
  matches(ctx) {
    return ctx.line.cmd === 'faint';
  },
  apply(ctx) {
    const ident = ctx.line.args[0] ?? '';
    const sideRef = ctx.sideOf(ident);
    const subject = ctx.subject(ident);
    const eventId = ctx.event.id;
    const cause = ctx.lastKnockoutCause(ident);
    const species = ctx.displayName(ident);
    const selfSide = ctx.sideIdOf(ident) === ctx.selfSide;
    const summaryBase = cause
      ? `${capFirst(subject)} fainted from ${cause}`
      : `${capFirst(subject)} fainted`;

    const draft = ctx.createCard({
      ruleId: 'faint',
      category: 'faint',
      side: sideRef?.side ?? 'field',
      title: `${species} fainted`,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Fainted Pokémon', value: species, kind: 'text' },
      { label: 'Side', value: selfSide ? 'Your side' : "Opponent's side", kind: 'text' },
      { label: 'Cause', value: cause ?? 'Not stated by the server', kind: 'text' },
    );
    draft.addClaim(claim(`${capFirst(subject)} fainted`, 'server', eventId, ctx.line.raw));
    if (cause) {
      draft.addClaim(claim(`${capFirst(subject)} fainted from ${cause}`, 'server', eventId, cause));
    }
    draft.addRef(referenceRef('species', species));

    if (ctx.action) {
      ctx.contributeAction({
        eventId,
        claims: [claim(`${capFirst(subject)} fainted`, 'server', eventId, null)],
      });
    }
  },
};

export const FAINT_RULES: RuleDefinition[] = [faintRule];
