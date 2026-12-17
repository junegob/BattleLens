// Local additive shim for the vendored upstream editor/tooltips battle model imports.
// The team builder only uses offline stat helpers; full battle simulation types are not needed.
export class Pokemon {
  getBaseSpecies() {
    return { baseSpecies: '' };
  }
  effectiveAbility() {
    return '';
  }
}
export class Battle {}
export class ServerPokemon {}
export class PPState {}
