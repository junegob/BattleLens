// Browser/WebView2 compatibility shim for vendored upstream code that checks for a Node-style
// `global` object (battle-tooltips references `global` when a CommonJS require shim is present).
// Must be imported before any module that pulls in the vendored team editor/tooltips.
const scope = globalThis as typeof globalThis & { global?: typeof globalThis };
if (typeof scope.global === 'undefined') {
  scope.global = scope;
}
