// Turn rule family: a new turn marker card (FR-016).

import type { RuleDefinition } from './types';

const turnRule: RuleDefinition = {
  id: 'turn.start',
  description: 'a new turn',
  matches(ctx) {
    return ctx.line.cmd === 'turn';
  },
  apply(ctx) {
    const parsed = Number.parseInt(ctx.line.args[0] ?? '0', 10);
    const turnNumber = Number.isFinite(parsed) && parsed > 0 ? parsed : ctx.turn;
    const eventId = ctx.event.id;
    const draft = ctx.createCard({
      ruleId: 'turn.start',
      category: 'turn',
      side: 'field',
      title: `Turn ${turnNumber}`,
      summaryBase: 'A new turn begins',
    });
    draft.addDetail({ label: 'Turn', value: `${turnNumber}`, kind: 'number' });
    draft.addClaim({
      text: 'A new turn began',
      groundedIn: 'server',
      sourceEventIds: [eventId],
      detail: `Server-reported turn number: ${turnNumber}.`,
    });
  },
};

export const TURN_RULES: RuleDefinition[] = [turnRule];
