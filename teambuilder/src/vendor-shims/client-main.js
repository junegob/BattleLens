// Local additive shim for the vendored upstream editor's PS/Config globals.
// No network client is provided: upstream online-team features stay unavailable offline.
export const Config = {
  routes: { client: 'play.pokemonshowdown.com', dex: 'dex.pokemonshowdown.com' },
};

const prefListeners = new Set();

export const PS = {
  user: null,
  room: null,
  teams: {
    list: [],
    spliceIn(index, teams) {
      this.list.splice(index, 0, ...teams);
    },
  },
  prefs: {
    teameditorspacious: null,
    teameditorzoomoutforms: false,
    teameditorzoomoutsearch: false,
    formattextboxes: true,
    noanim: false,
    set(key, value) {
      this[key] = value;
      for (const listener of [...prefListeners]) listener(key);
    },
    subscribe(listener) {
      prefListeners.add(listener);
      return { unsubscribe: () => prefListeners.delete(listener) };
    },
  },
  update() {},
  alert() {},
};
