// Local additive shim for the vendored upstream editor/tooltips battle text parser helpers.
export class BattleTextParser {
  static ui(text) {
    return String(text ?? '');
  }
  static defaultText(key, data = {}) {
    if (typeof data === 'object' && data && 'SPECIES' in data) return String(data.SPECIES ?? key);
    return String(key ?? '');
  }
  static parse() {
    return [];
  }
}
