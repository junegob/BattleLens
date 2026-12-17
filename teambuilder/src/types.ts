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
  /** Optional Showdown export fields preserved so import/export stays lossless. */
  happiness?: number;
  pokeball?: string;
  hpType?: string;
  dynamaxLevel?: number;
  gigantamax?: boolean;
}

export interface Team {
  id: string;
  name: string;
  /** Showdown format id, for example gen9monotype or gen9ou. */
  format: string;
  /** Monotype shared type; empty string for non-Monotype formats. */
  sharedType: string;
  sets: PokemonSet[];
  validation: ValidationResult;
  draft: boolean;
  updatedAt: string;
  showdownText: string;
  /** Derived static type-chart summary; never stored in team files. */
  studySummary?: TeamStudyView;
}
