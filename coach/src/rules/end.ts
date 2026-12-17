// Battle end rule family: result from the player's perspective plus the server-reported reason
// (forfeit, inactivity/timeout, or no reason message), per FR-013/FR-022.

import { toID } from '@pkmn/dex';

import type { CardClaim } from '../cards/types';
import type { RuleContext, RuleDefinition } from './types';

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

type Winner = 'self' | 'opponent' | 'tie' | 'none';

function determineWinner(ctx: RuleContext): Winner {
  if (ctx.line.cmd === 'tie') return 'tie';
  const arg = toID(ctx.line.args[0] ?? '');
  const p1 = toID(ctx.players.p1 ?? '');
  const p2 = toID(ctx.players.p2 ?? '');
  let sideId: 'p1' | 'p2' | null = null;
  if (p1 && arg === p1) sideId = 'p1';
  else if (p2 && arg === p2) sideId = 'p2';
  else if (arg === 'playera') sideId = 'p1';
  else if (arg === 'playerb') sideId = 'p2';
  if (!sideId) return 'none';
  return sideId === ctx.selfSide ? 'self' : 'opponent';
}

function sideIdForName(ctx: RuleContext, name: string): 'p1' | 'p2' | null {
  const id = toID(name);
  if (!id) return null;
  if (toID(ctx.players.p1 ?? '') === id) return 'p1';
  if (toID(ctx.players.p2 ?? '') === id) return 'p2';
  return null;
}

function reasonClause(ctx: RuleContext, reason: string): string | null {
  const forfeit = /^(.*?)\s+forfeited\.?$/i.exec(reason.trim());
  if (forfeit) {
    const sideId = sideIdForName(ctx, forfeit[1] ?? '');
    if (sideId) {
      return sideId === ctx.selfSide ? 'you forfeited' : 'the opponent forfeited';
    }
    return 'a player forfeited';
  }
  if (/inactiv|time|timed out|ran out of time/i.test(reason)) {
    const nameMatch = /^(.*?)(?:'s| has| lost| ran| timed)/i.exec(reason.trim());
    const sideId = nameMatch ? sideIdForName(ctx, nameMatch[1] ?? '') : null;
    if (sideId) {
      return sideId === ctx.selfSide ? 'you ran out of time' : 'the opponent ran out of time';
    }
    return 'a player ran out of time';
  }
  if (/disconnect/i.test(reason)) {
    return 'a player disconnected';
  }
  return null;
}

const endRule: RuleDefinition = {
  id: 'battle.end',
  description: 'battle end with winner and reason',
  matches(ctx) {
    return ctx.line.cmd === 'win' || ctx.line.cmd === 'tie';
  },
  apply(ctx) {
    const winner = determineWinner(ctx);
    const eventId = ctx.event.id;
    const reason = ctx.pendingReason;
    const reasonText = reason ? reason.trim() : null;
    const clause = reasonText ? reasonClause(ctx, reasonText) : null;

    let title: string;
    let summaryBase: string;
    let resultLabel: string;
    if (winner === 'tie') {
      title = 'Tie';
      summaryBase = 'The battle ended in a tie';
      resultLabel = 'Tie';
    } else if (winner === 'self') {
      title = 'Victory';
      summaryBase = 'You won the battle';
      resultLabel = 'Win';
    } else if (winner === 'opponent') {
      title = 'Defeat';
      summaryBase = 'You lost the battle';
      resultLabel = 'Loss';
    } else {
      title = 'Battle ended';
      summaryBase = 'The battle ended';
      resultLabel = 'Unknown';
    }
    if (clause && winner !== 'tie') summaryBase = `${summaryBase} because ${clause}`;

    const winnerName =
      winner === 'self'
        ? ((ctx.selfSide === 'p1' ? ctx.players.p1 : ctx.players.p2) ?? null)
        : winner === 'opponent'
          ? ((ctx.selfSide === 'p1' ? ctx.players.p2 : ctx.players.p1) ?? null)
          : null;

    const draft = ctx.createCard({
      ruleId: 'battle.end',
      category: 'end',
      side: 'field',
      title,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Result', value: resultLabel, kind: 'text' },
      {
        label: 'Winner',
        value: winnerName ?? (winner === 'tie' ? 'Tie' : 'Not reported'),
        kind: 'text',
      },
      {
        label: 'Reason',
        value: reasonText ?? 'No forfeit or timeout message was reported',
        kind: 'text',
      },
    );
    draft.addClaim(
      claim(
        winner === 'self'
          ? 'You won the battle'
          : winner === 'opponent'
            ? 'You lost the battle'
            : winner === 'tie'
              ? 'The battle ended in a tie'
              : 'The battle ended',
        'server',
        eventId,
        ctx.line.raw,
      ),
    );
    if (reasonText) {
      draft.addClaim(claim('The server reported the end reason', 'server', eventId, reasonText));
    }
  },
};

export const END_RULES: RuleDefinition[] = [endRule];
