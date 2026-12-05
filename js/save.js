// SaveManager: best score, tutorial progress, settings, Stardust and cosmetics,
// through the platform's cloud save (localStorage only when testing outside YouTube).
window.SaveManager = (() => {
  'use strict';
  const DEFAULT_TRAIL = 'trail_cyan';
  const MAX_COINS = 999999999;
  const data = { v: 3, best: 0, tutorialDone: false, music: true, sfx: true, reduceMotion: null,
                 coins: 0, unlocked: [DEFAULT_TRAIL], equipped: DEFAULT_TRAIL, boosts: 0, useBoost: true };
  let loaded = false;

  const api = {
    data,
    async load() {
      try {
        const raw = await Platform.loadData();
        if (raw) {
          const d = JSON.parse(raw);           // v1 saves only had { best }; v2 had no Stardust
          if (d && typeof d === 'object') {
            if (typeof d.best === 'number' && isFinite(d.best)) data.best = Math.max(0, Math.floor(d.best));
            for (const k of ['tutorialDone', 'music', 'sfx', 'reduceMotion', 'useBoost']) if (typeof d[k] === 'boolean') data[k] = d[k];
            if (typeof d.coins === 'number' && isFinite(d.coins)) data.coins = Math.min(MAX_COINS, Math.max(0, Math.floor(d.coins)));
            if (typeof d.boosts === 'number' && isFinite(d.boosts)) data.boosts = Math.min(9, Math.max(0, Math.floor(d.boosts)));
            if (Array.isArray(d.unlocked)) {
              const ids = d.unlocked.filter(x => typeof x === 'string' && x.length < 40).slice(0, 50);
              data.unlocked = Array.from(new Set([DEFAULT_TRAIL, ...ids]));
            }
            if (typeof d.equipped === 'string' && data.unlocked.includes(d.equipped)) data.equipped = d.equipped;
          }
        }
      } catch (e) { Platform.logWarning(); }
      loaded = true;                           // saving is only allowed after the load finished
    },
    save() {
      if (!loaded) return;
      Promise.resolve().then(() => Platform.saveData(JSON.stringify(data))).catch(() => Platform.logWarning());
    },

    // The only places the Stardust balance changes.
    addCoins(amount) {
      amount = Math.floor(amount);
      if (!(amount > 0)) return 0;
      data.coins = Math.min(MAX_COINS, data.coins + amount);
      api.save();
      return amount;
    },
    spendCoins(cost) {
      cost = Math.floor(cost);
      if (!(cost > 0) || data.coins < cost) return false;
      data.coins -= cost;
      api.save();
      return true;
    },
  };
  return api;
})();
