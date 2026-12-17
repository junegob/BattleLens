// Additive shim wiring vendored Showdown client `battle-dex-data` imports to the shared coach dex.
// No hand-typed game data is introduced: natures and stat labels come from the shared dex.

import { getDex } from '@showdown-enhanced/coach/dex';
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

/** Minimal Move shape for the vendored tooltip helpers; full move data lives in the shared dex. */
export class Move {
  id: string;
  name: string;
  [key: string]: unknown;
  constructor(id: string, name = '', data: Record<string, unknown> = {}) {
    this.id = id;
    this.name = name;
    Object.assign(this, data);
  }
}
