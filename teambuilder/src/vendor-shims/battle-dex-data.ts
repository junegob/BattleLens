// Additive shim wiring the vendored Showdown `battle-teams` parser/serializer to shared coach dex
// natures and stat labels. No hand-typed game data is introduced.

import { getDex } from '@battle-lens/coach/dex';
import type { Stat } from '../types';

export type ID = string;
export type StatName = Stat;
export type StatNameExceptHP = Exclude<Stat, 'hp'>;

export interface NatureInfo {
  name: string;
  plus: StatNameExceptHP | null;
  minus: StatNameExceptHP | null;
}

const shared = getDex();

export const BattleNatures: Record<string, NatureInfo> = {};
for (const nature of shared.natures.all()) {
  if (!nature.exists) continue;
  BattleNatures[nature.name] = {
    name: nature.name,
    plus: (nature.plus || null) as StatNameExceptHP | null,
    minus: (nature.minus || null) as StatNameExceptHP | null,
  };
}

export const BattleStatNames: Record<Stat, string> = {
  hp: 'HP',
  atk: 'Atk',
  def: 'Def',
  spa: 'SpA',
  spd: 'SpD',
  spe: 'Spe',
};

export const BattleStatIDs: Record<string, Stat> = {
  HP: 'hp',
  Hp: 'hp',
  hp: 'hp',
  Atk: 'atk',
  atk: 'atk',
  Def: 'def',
  def: 'def',
  SpA: 'spa',
  spa: 'spa',
  SpD: 'spd',
  spd: 'spd',
  Spe: 'spe',
  spe: 'spe',
};
