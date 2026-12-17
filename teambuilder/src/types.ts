import type { TeamStudyView, ValidationResult } from '@showdown-enhanced/coach/dex';

export type { TeamStudyView, ValidationResult };

export type Stat = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';

export type TypeName = string;

export interface PokemonSet {
  species: string;
  nickname: string;
  gender: 'M' | 'F' | 'N' | '';
  shiny: boolean;
  level: number;
  teraType: string | null;
  ability: string;
  item: string;
  moves: string[];
  nature: string;
  evs: Record<Stat, number>;
  ivs: Record<Stat, number>;
  derivedStats: Record<Stat, number>;
}

export interface Team {
  id: string;
  name: string;
  format: 'gen9monotype';
  sharedType: string;
  sets: PokemonSet[];
  validation: ValidationResult;
  draft: boolean;
  updatedAt: string;
  showdownText: string;
  /** Derived static type-chart summary; never stored in team files. */
  studySummary?: TeamStudyView;
}
