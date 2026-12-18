// Switch rule family: switch-in cards and their visible consequences in server order
// (hazard damage, entry abilities, field triggers, item reveals, Sticky Web), per FR-022.

import type { CardClaim } from '../cards/types';
import { canonicalSpeciesName } from '../dex';
import { referenceRef } from '../reference/entries';
import { HAZARD_INFO, capFirst, stripConditionPrefix, stripMovePrefix } from '../reference/labels';
import { effectArgName, parseEffectPrefix, parseHpCondition, parseIdent } from './normalize';
import type { RuleContext, RuleDefinition } from './types';

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

function consequenceAllowed(ctx: RuleContext): boolean {
  if (!ctx.action) return false;
  if (ctx.action.kind !== 'switch' && ctx.action.kind !== 'drag' && ctx.action.kind !== 'replace') {
    return false;
  }
  return !ctx.residual;
}

const switchRule: RuleDefinition = {
  id: 'switch.in',
  description: 'a switch-in and its visible consequences',
  matches(ctx) {
    const cmd = ctx.line.cmd;
    if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') return true;
    if (!consequenceAllowed(ctx)) return false;
    if (cmd === '-damage' || cmd === '-heal') return true;
    if (cmd === '-activate') {
      const parsed = effectArgName(ctx.line.args[1]);
      return parsed.kind === 'move';
    }
    return false;
  },
  apply(ctx) {
    const cmd = ctx.line.cmd;
    if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
      const ident = ctx.line.args[0] ?? '';
      const details = ctx.line.args[1] ?? '';
      const condition = ctx.line.args[2] ?? '';
      const speciesName =
        canonicalSpeciesName(details.split(',')[0]!.trim()) || ctx.displayName(ident);
      const parsedIdent = parseIdent(ident);
      const sideRef = ctx.sideOf(ident);
      if (!sideRef) return;
      const self = ctx.sideIdOf(ident) === ctx.selfSide;
      const sideWord = self ? 'your' : 'the opposing';
      const eventId = ctx.event.id;
      const from = ctx.line.from;
      let summaryBase: string;
      let title = speciesName;
      if (cmd === 'replace') {
        const oldName = parsedIdent?.nickname || speciesName;
        summaryBase = `${capFirst(`${sideWord} ${oldName}`)} was revealed to be ${speciesName}`;
        title = 'Illusion revealed';
      } else if (cmd === 'drag') {
        summaryBase = `${capFirst(`${sideWord} ${speciesName}`)} was dragged in`;
        title = `${speciesName} dragged in`;
      } else if (from) {
        const moveName = stripMovePrefix(from);
        summaryBase = `${capFirst(`${sideWord} ${speciesName}`)} was brought in by ${moveName}`;
        title = `${speciesName} switched in`;
      } else {
        summaryBase = `${capFirst(`${sideWord} ${speciesName}`)} switched in`;
        title = `${speciesName} switched in`;
      }

      const draft = ctx.createCard({
        ruleId: 'switch.in',
        category: 'switch',
        side: sideRef.side,
        title,
        summaryBase,
      });
      const parsedHp = parseHpCondition(condition);
      draft.addDetail(
        { label: 'Pokémon', value: speciesName, kind: 'text' },
        ...(condition
          ? [{ label: 'HP on entry', value: condition.trim(), kind: 'number' as const }]
          : []),
        ...(from
          ? [{ label: 'Brought in by', value: stripMovePrefix(from), kind: 'text' as const }]
          : []),
      );
      draft.addClaim(
        claim(
          `${capFirst(`${sideWord} ${speciesName}`)} ${cmd === 'drag' ? 'was dragged in' : cmd === 'replace' ? 'was revealed' : 'switched in'}`,
          'server',
          eventId,
          ctx.line.raw,
        ),
      );
      draft.addRef(referenceRef('species', speciesName));
      void parsedHp;
      ctx.setAction({ kind: cmd, draft, ident });
      return;
    }

    const action = ctx.action;
    if (!action) return;
    const ident = ctx.line.args[0] ?? '';
    const eventId = ctx.event.id;
    const sideRef = ctx.sideOf(ident);
    const subject = ctx.subject(ident);

    if (cmd === '-damage' || cmd === '-heal') {
      const from = ctx.line.from;
      const fromParsed = parseEffectPrefix(from);
      const causeName = from
        ? fromParsed.kind === 'none'
          ? stripMovePrefix(from)
          : fromParsed.name
        : '';
      const parsedHp = parseHpCondition(ctx.line.args[1] ?? '');
      const change = ctx.hpChange;
      const max = change?.max ?? ctx.hpState(ident)?.hpMax ?? parsedHp.hpMax ?? 100;
      const after = change?.after ?? ctx.hpState(ident)?.hp ?? parsedHp.hp;
      const amount = change?.amount ?? 0;
      const pct = max > 0 ? Math.round((amount / max) * 100) : 0;
      const isDamage = cmd === '-damage';
      const clause = causeName
        ? isDamage
          ? `${subject} took damage from ${causeName} on entry`
          : `${subject} restored HP from ${causeName} on entry`
        : isDamage
          ? `${subject} took damage on entry`
          : `${subject} restored HP on entry`;
      const refs = [];
      if (causeName) {
        const hazardRef = referenceRef('hazard', causeName);
        if (
          hazardRef &&
          HAZARD_INFO[referenceRef('hazard', causeName)?.entryId.split(':')[1] ?? '']
        ) {
          refs.push(hazardRef);
        } else if (fromParsed.kind === 'item' || fromParsed.kind === 'ability') {
          const ref = referenceRef(fromParsed.kind, fromParsed.name);
          if (ref) refs.push(ref);
        }
      }
      ctx.contributeAction({
        clause,
        detail: [
          {
            label: isDamage ? 'Entry damage' : 'Entry healing',
            value: `${isDamage ? '-' : '+'}${pct}% (${after}/${max} HP)`,
            kind: 'number',
          },
          ...(causeName ? [{ label: 'Cause', value: causeName, kind: 'text' as const }] : []),
        ],
        claims: [
          claim(
            causeName
              ? `${capFirst(subject)} ${isDamage ? 'took damage' : 'restored HP'} from ${causeName} on entry`
              : `${capFirst(subject)} ${isDamage ? 'took damage' : 'restored HP'} on entry`,
            'server',
            eventId,
            ctx.line.raw,
          ),
        ],
        refs,
        eventId,
      });
      return;
    }

    if (cmd === '-activate') {
      const parsed = effectArgName(ctx.line.args[1]);
      if (parsed.kind === 'move') {
        const name = parsed.name;
        ctx.contributeAction({
          clause: `${subject} was caught in ${name}`,
          detail: [{ label: 'Entry effect', value: name, kind: 'text' }],
          claims: [
            claim(`${capFirst(subject)} was caught in ${name}`, 'server', eventId, ctx.line.raw),
          ],
          eventId,
        });
      }
    }
    void sideRef;
    void stripConditionPrefix;
  },
};

export const SWITCH_RULES: RuleDefinition[] = [switchRule];
