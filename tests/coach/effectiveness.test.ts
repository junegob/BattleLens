import { describe, expect, it } from 'vitest';

import { statusMoveImmunity } from '../../coach/src/rules/effectiveness';

describe('status move immunity hints', () => {
  it('warns when a status move is blocked by the target type chart', () => {
    expect(statusMoveImmunity('Thunder Wave', { types: ['Ground'] })).toBe(true);
    expect(statusMoveImmunity('Thunder Wave', { types: ['Rock', 'Ground'] })).toBe(true);
    expect(statusMoveImmunity('Thunder Wave', { types: ['Water'] })).toBe(false);
    expect(statusMoveImmunity('Thunder Wave', { types: ['Electric'] })).toBe(true);
    expect(statusMoveImmunity('Will-O-Wisp', { types: ['Fire'] })).toBe(true);
    expect(statusMoveImmunity('Will-O-Wisp', { types: ['Water'] })).toBe(false);
    expect(statusMoveImmunity('Toxic', { types: ['Steel'] })).toBe(true);
    expect(statusMoveImmunity('Toxic', { types: ['Poison'] })).toBe(true);
    expect(statusMoveImmunity('Toxic', { types: ['Water'] })).toBe(false);
    expect(statusMoveImmunity('Spore', { types: ['Grass'] })).toBe(true);
    expect(statusMoveImmunity('Spore', { types: ['Water'] })).toBe(false);
    expect(statusMoveImmunity('Leech Seed', { types: ['Grass'] })).toBe(true);
    expect(statusMoveImmunity('Leech Seed', { types: ['Water'] })).toBe(false);
  });

  it('warns for revealed abilities and items that block status moves', () => {
    expect(statusMoveImmunity('Thunder Wave', { types: ['Water'], ability: 'Good as Gold' })).toBe(
      true,
    );
    expect(statusMoveImmunity('Thunder Wave', { types: ['Normal'], ability: 'Limber' })).toBe(true);
    expect(statusMoveImmunity('Will-O-Wisp', { types: ['Water'], ability: 'Water Veil' })).toBe(
      true,
    );
    expect(statusMoveImmunity('Spore', { types: ['Water'], ability: 'Insomnia' })).toBe(true);
    expect(statusMoveImmunity('Toxic', { types: ['Water'], ability: 'Purifying Salt' })).toBe(true);
    expect(statusMoveImmunity('Thunder Wave', { types: ['Water'], ability: 'Volt Absorb' })).toBe(
      true,
    );
    expect(statusMoveImmunity('Confuse Ray', { types: ['Water'], ability: 'Own Tempo' })).toBe(
      true,
    );
    expect(statusMoveImmunity('Taunt', { types: ['Water'], ability: 'Oblivious' })).toBe(true);
    expect(statusMoveImmunity('Sing', { types: ['Water'], ability: 'Soundproof' })).toBe(true);
    expect(statusMoveImmunity('Will-O-Wisp', { types: ['Water'], ability: 'Flash Fire' })).toBe(
      true,
    );
    expect(statusMoveImmunity('Spore', { types: ['Water'], ability: 'Overcoat' })).toBe(true);
    expect(statusMoveImmunity('Spore', { types: ['Water'], ability: 'Sap Sipper' })).toBe(true);
    expect(statusMoveImmunity('Spore', { types: ['Water'], item: 'Safety Goggles' })).toBe(true);
    expect(statusMoveImmunity('Thunder Wave', { types: ['Water'], item: 'Leftovers' })).toBe(false);
  });

  it('ignores self/field moves, damaging moves, and hidden abilities', () => {
    expect(statusMoveImmunity('Morning Sun', { types: ['Water'] })).toBe(false);
    expect(statusMoveImmunity('Swords Dance', { types: ['Water'], ability: 'Good as Gold' })).toBe(
      false,
    );
    expect(statusMoveImmunity('Thunderbolt', { types: ['Water'], ability: 'Volt Absorb' })).toBe(
      false,
    );
    expect(statusMoveImmunity('Thunder Wave', { types: ['Water'] })).toBe(false);
    expect(statusMoveImmunity('Taunt', { types: ['Dark'] }, { ability: 'Prankster' })).toBe(true);
    expect(statusMoveImmunity('Taunt', { types: ['Dark'] })).toBe(false);
  });
});
