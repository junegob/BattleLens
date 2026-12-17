// Generic fallback rule family: unrecognised/unclassifiable server messages become a generic card
// containing the raw message, without throwing or affecting state (FR-028).

import type { RuleDefinition } from './types';

const genericRule: RuleDefinition = {
  id: 'generic.fallback',
  description: 'any unrecognised/unclassifiable message',
  matches() {
    // The engine invokes generic.fallback after all specific rules decline and the line was not
    // consumed as metadata/cosmetic/contextual content.
    return false;
  },
  apply(ctx) {
    const raw = ctx.line.raw;
    const draft = ctx.createCard({
      ruleId: 'generic.fallback',
      category: 'generic',
      side: 'field',
      title: 'Unrecognised event',
      summaryBase: 'The server reported an event the coach does not classify yet',
      rawMessage: raw,
    });
    draft.addDetail({ label: 'Server message', value: raw, kind: 'text' });
    draft.addClaim({
      text: 'The server sent an unrecognised message',
      groundedIn: 'server',
      sourceEventIds: [ctx.event.id],
      detail: raw,
    });
  },
};

export const GENERIC_RULES: RuleDefinition[] = [genericRule];
