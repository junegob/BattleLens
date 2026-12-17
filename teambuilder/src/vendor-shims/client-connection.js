// Local additive shim for the vendored upstream editor's network helpers.
// Offline team building must not contact the network; online-team helpers reject cleanly.
function unavailable() {
  return Promise.reject(new Error('Online Showdown client services are not available offline.'));
}

export function Net() {
  return { get: unavailable, post: unavailable, put: unavailable, delete: unavailable };
}

export const PSLoginServer = {
  query: unavailable,
};
