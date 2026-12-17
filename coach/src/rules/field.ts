// Field rule family: weather, terrain/field conditions, entry hazards, screens, and Tailwind
// (FR-021), including field changes caused by moves, abilities, and switches.

import { toID } from '@pkmn/dex';

import type { CardClaim } from '../cards/types';
import { referenceRef } from '../reference/entries';
import {
  HAZARD_INFO,
  SCREEN_INFO,
  TAILWIND_INFO,
  TERM_INFO,
  TERRAIN_INFO,
  TRICK_ROOM_INFO,
  WEATHER_ALIASES,
  WEATHER_INFO,
  capFirst,
  stripConditionPrefix,
  stripMovePrefix,
  type ConditionInfo,
} from '../reference/labels';
import type { RuleContext, RuleDefinition } from './types';

function claim(
  text: string,
  groundedIn: CardClaim['groundedIn'],
  eventId: string,
  detail: string | null,
): CardClaim {
  return { text, groundedIn, sourceEventIds: [eventId], detail };
}

function sideWordForIdent(ctx: RuleContext, ident: string): { word: string; label: string } {
  const ref = ctx.sideOf(ident);
  if (ref?.side === 'self') return { word: 'your', label: 'Your side' };
  if (ref?.side === 'opponent') return { word: "the opponent's", label: "Opponent's side" };
  return { word: 'the', label: 'Field' };
}

const weatherRule: RuleDefinition = {
  id: 'field.weather',
  description: 'weather start/end (-weather)',
  matches(ctx) {
    if (ctx.line.cmd !== '-weather') return false;
    if (ctx.line.kw.upkeep) return false;
    const raw = ctx.line.args[0] ?? '';
    return raw.length > 0;
  },
  apply(ctx) {
    const raw = ctx.line.args[0] ?? '';
    const eventId = ctx.event.id;
    if (raw === 'none') {
      const draft = ctx.createCard({
        ruleId: 'field.weather',
        category: 'field',
        side: 'field',
        title: 'Weather cleared',
        summaryBase: 'The weather cleared',
      });
      draft.addDetail({ label: 'Weather', value: 'None', kind: 'text' });
      draft.addClaim(claim('The weather cleared', 'server', eventId, ctx.line.raw));
      ctx.contributeAction({ clause: 'the weather cleared', eventId });
      return;
    }
    const key = WEATHER_ALIASES[toID(raw)] ?? toID(raw);
    const info = WEATHER_INFO[key];
    const name = info?.name ?? stripConditionPrefix(raw);
    const draft = ctx.createCard({
      ruleId: 'field.weather',
      category: 'field',
      side: 'field',
      title: name,
      summaryBase: `The weather became ${name.toLowerCase()}`,
    });
    const ref = referenceRef('weather', key);
    draft.addDetail(
      { label: 'Weather', value: name, kind: 'text' },
      ...(info
        ? [
            { label: 'Effect', value: info.description, kind: 'text' as const },
            ...(typeof info.duration === 'number'
              ? [{ label: 'Duration', value: `${info.duration} turns`, kind: 'number' as const }]
              : []),
          ]
        : []),
    );
    if (ctx.line.from) {
      draft.addDetail({ label: 'Source', value: ctx.line.from, kind: 'text' });
    }
    draft.addClaim(claim(`The weather became ${name}`, 'server', eventId, ctx.line.raw));
    if (info) {
      draft.addClaim(claim(`${name} is a weather condition`, 'dex', eventId, info.description));
    }
    draft.addRef(ref);
    ctx.contributeAction({
      clause: `the weather became ${name.toLowerCase()}`,
      refs: ref ? [ref] : [],
      eventId,
    });
  },
};

interface FieldConditionSpec {
  name: string;
  info: ConditionInfo;
  kind: 'terrain' | 'term';
}

function resolveFieldCondition(raw: string): FieldConditionSpec {
  const name = stripConditionPrefix(stripMovePrefix(raw));
  const id = toID(name);
  if (TERRAIN_INFO[id]) {
    return { name: TERRAIN_INFO[id]!.name, info: TERRAIN_INFO[id]!, kind: 'terrain' };
  }
  if (id === 'trickroom') {
    return { name: TRICK_ROOM_INFO.name, info: TRICK_ROOM_INFO, kind: 'term' };
  }
  const known = TERM_INFO[id];
  if (known) return { name: known.name, info: known, kind: 'term' };
  return {
    name,
    info: {
      id,
      name,
      description: `${name} is a field condition that applies while it remains on the field.`,
    },
    kind: 'term',
  };
}

const terrainRule: RuleDefinition = {
  id: 'field.terrain',
  description: 'terrain/field condition start/end (-fieldstart, -fieldend)',
  matches(ctx) {
    return ctx.line.cmd === '-fieldstart' || ctx.line.cmd === '-fieldend';
  },
  apply(ctx) {
    const start = ctx.line.cmd === '-fieldstart';
    const raw = ctx.line.args[0] ?? '';
    const spec = resolveFieldCondition(raw);
    const eventId = ctx.event.id;
    const summaryBase =
      spec.kind === 'terrain'
        ? start
          ? `${spec.name} covered the field`
          : `${spec.name} ended`
        : start
          ? `${spec.name} started`
          : `${spec.name} ended`;
    const draft = ctx.createCard({
      ruleId: 'field.terrain',
      category: 'field',
      side: 'field',
      title: spec.name,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Field condition', value: spec.name, kind: 'text' },
      { label: 'Effect', value: spec.info.description, kind: 'text' },
      ...(typeof spec.info.duration === 'number'
        ? [{ label: 'Duration', value: `${spec.info.duration} turns`, kind: 'number' as const }]
        : []),
    );
    if (ctx.line.from) draft.addDetail({ label: 'Source', value: ctx.line.from, kind: 'text' });
    draft.addClaim(
      claim(`${spec.name} ${start ? 'started' : 'ended'}`, 'server', eventId, ctx.line.raw),
    );
    draft.addClaim(
      claim(`${spec.name} is a field condition`, 'dex', eventId, spec.info.description),
    );
    const ref =
      spec.kind === 'terrain'
        ? referenceRef('terrain', spec.name)
        : referenceRef('term', spec.info.id === 'trickroom' ? 'trickroom' : spec.info.id);
    draft.addRef(ref);
    ctx.contributeAction({
      clause: `${spec.name} ${start ? 'started' : 'ended'}`,
      refs: ref ? [ref] : [],
      eventId,
    });
  },
};

function isTailwind(raw: string): boolean {
  return toID(stripConditionPrefix(stripMovePrefix(raw))) === 'tailwind';
}

function screenOrHazardId(raw: string): string {
  return toID(stripConditionPrefix(stripMovePrefix(raw)));
}

const screenRule: RuleDefinition = {
  id: 'field.screen',
  description: 'screen set/ended (-sidestart/-sideend Reflect, Light Screen, Aurora Veil)',
  matches(ctx) {
    if (ctx.line.cmd !== '-sidestart' && ctx.line.cmd !== '-sideend') return false;
    const raw = ctx.line.args[1] ?? '';
    return screenOrHazardId(raw) in SCREEN_INFO;
  },
  apply(ctx) {
    const start = ctx.line.cmd === '-sidestart';
    const sideIdent = ctx.line.args[0] ?? '';
    const raw = ctx.line.args[1] ?? '';
    const id = screenOrHazardId(raw);
    const info = SCREEN_INFO[id]!;
    const { word, label } = sideWordForIdent(ctx, sideIdent);
    const eventId = ctx.event.id;
    const be = info.name.endsWith('s') ? 'were' : 'was';
    const summaryBase = start
      ? `${info.name} ${be} set on ${word} side of the field`
      : `${info.name} ended on ${word} side of the field`;
    const draft = ctx.createCard({
      ruleId: 'field.screen',
      category: 'field',
      side: 'field',
      title: info.name,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Screen', value: info.name, kind: 'text' },
      { label: 'Affected side', value: label, kind: 'text' },
      { label: 'Effect', value: info.description, kind: 'text' },
      ...(typeof info.duration === 'number'
        ? [{ label: 'Duration', value: `${info.duration} turns`, kind: 'number' as const }]
        : []),
    );
    draft.addClaim(
      claim(
        `${info.name} ${start ? `${be} set` : 'ended'} on ${word} side`,
        'server',
        eventId,
        ctx.line.raw,
      ),
    );
    draft.addClaim(claim(`${info.name} is a screen`, 'dex', eventId, info.description));
    const ref = referenceRef('screen', info.name);
    draft.addRef(ref);
    ctx.contributeAction({
      clause: `${info.name} ${start ? `${be} set` : 'ended'} on ${word} side`,
      refs: ref ? [ref] : [],
      eventId,
    });
  },
};

const tailwindRule: RuleDefinition = {
  id: 'field.tailwind',
  description: 'Tailwind started/ended (-sidestart/-sideend Tailwind)',
  matches(ctx) {
    if (ctx.line.cmd !== '-sidestart' && ctx.line.cmd !== '-sideend') return false;
    return isTailwind(ctx.line.args[1] ?? '');
  },
  apply(ctx) {
    const start = ctx.line.cmd === '-sidestart';
    const sideIdent = ctx.line.args[0] ?? '';
    const { word, label } = sideWordForIdent(ctx, sideIdent);
    const eventId = ctx.event.id;
    const info = TAILWIND_INFO;
    const summaryBase = start
      ? `${info.name} started on ${word} side of the field`
      : `${info.name} ended on ${word} side of the field`;
    const draft = ctx.createCard({
      ruleId: 'field.tailwind',
      category: 'field',
      side: 'field',
      title: info.name,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Effect', value: info.name, kind: 'text' },
      { label: 'Affected side', value: label, kind: 'text' },
      { label: 'Description', value: info.description, kind: 'text' },
      { label: 'Duration', value: `${info.duration ?? 4} turns`, kind: 'number' },
    );
    draft.addClaim(
      claim(
        `${info.name} ${start ? 'started' : 'ended'} on ${word} side`,
        'server',
        eventId,
        ctx.line.raw,
      ),
    );
    draft.addClaim(claim(`${info.name} doubles Speed`, 'dex', eventId, info.description));
    const ref = referenceRef('term', 'tailwind');
    draft.addRef(ref);
    ctx.contributeAction({
      clause: `${info.name} ${start ? 'started' : 'ended'} on ${word} side`,
      refs: ref ? [ref] : [],
      eventId,
    });
  },
};

const hazardRule: RuleDefinition = {
  id: 'field.hazard',
  description: 'entry hazard added/removed (-sidestart/-sideend hazards)',
  matches(ctx) {
    if (ctx.line.cmd !== '-sidestart' && ctx.line.cmd !== '-sideend') return false;
    const raw = ctx.line.args[1] ?? '';
    if (!raw) return false;
    if (isTailwind(raw)) return false;
    return !(screenOrHazardId(raw) in SCREEN_INFO);
  },
  apply(ctx) {
    const start = ctx.line.cmd === '-sidestart';
    const sideIdent = ctx.line.args[0] ?? '';
    const raw = ctx.line.args[1] ?? '';
    const id = screenOrHazardId(raw);
    const info = HAZARD_INFO[id] ?? {
      id,
      name: stripConditionPrefix(stripMovePrefix(raw)),
      description: `${stripConditionPrefix(stripMovePrefix(raw))} is a hazard that affects switching Pokémon.`,
    };
    const { word, label } = sideWordForIdent(ctx, sideIdent);
    const eventId = ctx.event.id;
    const be = info.name.endsWith('s') ? 'were' : 'was';
    const summaryBase = start
      ? `${info.name} ${be} set on ${word} side of the field`
      : `${info.name} ${be} removed from ${word} side of the field`;
    const draft = ctx.createCard({
      ruleId: 'field.hazard',
      category: 'field',
      side: 'field',
      title: info.name,
      summaryBase,
    });
    draft.addDetail(
      { label: 'Hazard', value: info.name, kind: 'text' },
      { label: 'Affected side', value: label, kind: 'text' },
      { label: 'Effect', value: info.description, kind: 'text' },
    );
    if (!start && ctx.line.from) {
      draft.addDetail({ label: 'Removed by', value: stripMovePrefix(ctx.line.from), kind: 'text' });
    }
    draft.addClaim(
      claim(
        `${info.name} ${start ? `${be} set` : `${be} removed`} on ${word} side`,
        'server',
        eventId,
        ctx.line.raw,
      ),
    );
    draft.addClaim(claim(`${info.name} is an entry hazard`, 'dex', eventId, info.description));
    const ref = referenceRef('hazard', info.name);
    draft.addRef(ref);
    ctx.contributeAction({
      clause: `${info.name} ${start ? `${be} set` : `${be} removed`} on ${word} side`,
      refs: ref ? [ref] : [],
      eventId,
    });
    if (!start && ctx.line.of && !ctx.line.from) {
      // Toxic Spikes absorbed by a Poison-type switching in (no move removal source).
      const absorber = ctx.subject(ctx.line.of);
      draft.addClause(`${absorber} absorbed it`);
      ctx.contributeAction({ clause: `${absorber} absorbed it`, eventId });
    }
    void capFirst;
  },
};

export const FIELD_RULES: RuleDefinition[] = [
  weatherRule,
  terrainRule,
  hazardRule,
  screenRule,
  tailwindRule,
];
