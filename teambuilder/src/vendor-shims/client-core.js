// Local additive shim for the vendored upstream editor's PSModel subscription base class.
export class PSModel {
  constructor() {
    this._psListeners = new Set();
  }
  subscribe(listener) {
    this._psListeners.add(listener);
    return { unsubscribe: () => this._psListeners.delete(listener) };
  }
  update(...args) {
    for (const listener of [...this._psListeners]) listener(...args);
  }
}
