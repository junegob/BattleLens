// Positive and negative fixture logs for every canonical rule id (Constitution V).
// Consumed by registry-coverage.test.ts and the per-family rule tests.

import type { RuleId } from '../../../coach/src/rules/registry';
import { basicBattle, makeLog, withLeads } from '../fixtures/logs';

export interface FixtureCase {
  name: string;
  log: string;
}

export interface RuleFixtures {
  positive: FixtureCase[];
  negative: FixtureCase[];
}

const DAMAGE_LOG = basicBattle(
  '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|70/100',
);
const BOOST_MOVE_LOG = basicBattle(
  '|move|p2a: Gyarados|Dragon Dance|p2a: Gyarados\n|-boost|p2a: Gyarados|atk|1\n|-boost|p2a: Gyarados|spe|1',
);
const NO_SWITCH_LOG = makeLog('|turn|1\n|move|p1a: Pikachu|Splash|p1a: Pikachu');

export const RULE_FIXTURES: Record<RuleId, RuleFixtures> = {
  'move.damage': {
    positive: [{ name: 'waterfall damage', log: DAMAGE_LOG }],
    negative: [{ name: 'dragon dance boost only', log: BOOST_MOVE_LOG }],
  },
  'move.status': {
    positive: [
      {
        name: 'thunder wave paralysis',
        log: basicBattle(
          '|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu\n|-status|p1a: Pikachu|par',
        ),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'move.boost': {
    positive: [{ name: 'dragon dance', log: BOOST_MOVE_LOG }],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'move.fail': {
    positive: [
      {
        name: 'protect fails consecutively',
        log: basicBattle('|move|p2a: Gyarados|Protect|p2a: Gyarados\n|-fail|p2a: Gyarados'),
      },
      {
        name: 'fully paralyzed cant',
        log: basicBattle('|cant|p1a: Pikachu|par'),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'move.immune': {
    positive: [
      {
        name: 'ground move vs flying type',
        log: basicBattle('|move|p1a: Pikachu|Earthquake|p2a: Gyarados\n|-immune|p2a: Gyarados'),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'move.miss': {
    positive: [
      {
        name: 'thunder miss',
        log: basicBattle(
          '|move|p1a: Pikachu|Thunder|p2a: Gyarados|[miss]\n|-miss|p1a: Pikachu|p2a: Gyarados',
        ),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'move.protect': {
    positive: [
      {
        name: 'thunderbolt blocked by protect',
        log: basicBattle(
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados\n|-activate|p2a: Gyarados|move: Protect',
        ),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'ability.trigger': {
    positive: [
      {
        name: 'intimidate announce',
        log: basicBattle('|-ability|p2a: Gyarados|Intimidate|boost\n|-unboost|p1a: Pikachu|atk|1'),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'item.trigger': {
    positive: [
      {
        name: 'air balloon reveal',
        log: basicBattle('|-item|p2a: Gyarados|Air Balloon'),
      },
      {
        name: 'sitrus berry eaten and heal',
        log: basicBattle(
          '|-enditem|p2a: Gyarados|Sitrus Berry|[eat]\n|-heal|p2a: Gyarados|75/100|[from] item: Sitrus Berry',
        ),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'boost.change': {
    positive: [
      {
        name: 'intimidate attack drop',
        log: basicBattle('|-ability|p2a: Gyarados|Intimidate|boost\n|-unboost|p1a: Pikachu|atk|1'),
      },
    ],
    negative: [{ name: 'dragon dance is a move boost', log: BOOST_MOVE_LOG }],
  },
  'field.weather': {
    positive: [
      {
        name: 'rain starts',
        log: basicBattle('|-weather|RainDance'),
      },
      {
        name: 'weather clears',
        log: basicBattle('|-weather|none'),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'field.terrain': {
    positive: [
      {
        name: 'electric terrain starts',
        log: basicBattle('|-fieldstart|move: Electric Terrain'),
      },
    ],
    negative: [{ name: 'waterfall damage only', log: DAMAGE_LOG }],
  },
  'field.hazard': {
    positive: [
      {
        name: 'stealth rock set',
        log: basicBattle('|-sidestart|p2: PlayerB|move: Stealth Rock'),
      },
      {
        name: 'spikes removed by rapid spin',
        log: basicBattle(
          '|move|p1a: Pikachu|Rapid Spin|p2a: Gyarados\n|-sideend|p1: PlayerA|Spikes|[from] move: Rapid Spin|[of] p1a: Pikachu',
        ),
      },
    ],
    negative: [
      {
        name: 'reflect is a screen not a hazard',
        log: basicBattle('|-sidestart|p1: PlayerA|move: Reflect'),
      },
    ],
  },
  'field.screen': {
    positive: [
      {
        name: 'reflect set',
        log: basicBattle('|-sidestart|p1: PlayerA|move: Reflect'),
      },
    ],
    negative: [
      {
        name: 'stealth rock is a hazard not a screen',
        log: basicBattle('|-sidestart|p2: PlayerB|move: Stealth Rock'),
      },
    ],
  },
  'field.tailwind': {
    positive: [
      {
        name: 'tailwind starts',
        log: basicBattle('|-sidestart|p1: PlayerA|move: Tailwind'),
      },
    ],
    negative: [
      {
        name: 'reflect is not tailwind',
        log: basicBattle('|-sidestart|p1: PlayerA|move: Reflect'),
      },
    ],
  },
  'status.change': {
    positive: [
      {
        name: 'burn from item outside a move',
        log: basicBattle('|-status|p1a: Pikachu|brn|[from] item: Flame Orb'),
      },
    ],
    negative: [
      {
        name: 'move-inflicted status is move.status only',
        log: basicBattle(
          '|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu\n|-status|p1a: Pikachu|par',
        ),
      },
    ],
  },
  'residual.endturn': {
    positive: [
      {
        name: 'burn residual',
        log: basicBattle(
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|70/100 brn\n|-damage|p1a: Pikachu|64/100 brn|[from] brn\n|upkeep',
        ),
      },
    ],
    negative: [
      {
        name: 'damage move without residual',
        log: basicBattle(
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|70/100\n|upkeep',
        ),
      },
    ],
  },
  'switch.in': {
    positive: [{ name: 'lead switches', log: DAMAGE_LOG }],
    negative: [{ name: 'no switch lines', log: NO_SWITCH_LOG }],
  },
  faint: {
    positive: [
      {
        name: 'pikachu faints',
        log: basicBattle(
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|0 fnt\n|faint|p1a: Pikachu',
        ),
      },
    ],
    negative: [{ name: 'non-fatal damage', log: DAMAGE_LOG }],
  },
  'turn.start': {
    positive: [{ name: 'turn one', log: DAMAGE_LOG }],
    negative: [
      {
        name: 'no turn marker',
        log: makeLog(
          '|switch|p1a: Pikachu|Pikachu, M|100/100\n|switch|p2a: Gyarados|Gyarados, M|100/100',
        ),
      },
    ],
  },
  'battle.end': {
    positive: [
      { name: 'win line', log: basicBattle('|win|PlayerA') },
      { name: 'tie line', log: basicBattle('|tie') },
    ],
    negative: [{ name: 'battle still active', log: DAMAGE_LOG }],
  },
  'generic.fallback': {
    positive: [
      {
        name: 'unknown message',
        log: basicBattle('|totallyunknown|opaque payload'),
      },
      {
        name: 'non-protocol raw line',
        log: basicBattle('this is not a protocol line'),
      },
    ],
    negative: [{ name: 'known damage move', log: DAMAGE_LOG }],
  },
};

export const ALL_RULE_FIXTURE_LOG = basicBattle(
  [
    '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
    '|-damage|p1a: Pikachu|70/100 brn',
    '|-status|p1a: Pikachu|brn|[from] item: Flame Orb',
    '|-damage|p1a: Pikachu|64/100 brn|[from] brn',
    '|upkeep',
    '|turn|2',
  ].join('\n'),
);

export { withLeads };
