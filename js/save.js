// SaveManager: best score, tutorial progress and settings, through the platform's cloud save.
window.SaveManager = (() => {
  'use strict';
  const data = { v: 2, best: 0, tutorialDone: false, music: true, sfx: true, reduceMotion: null };
  let loaded = false;

  return {
    data,
    async load() {
      try {
        const raw = await Platform.loadData();
        if (raw) {
          const d = JSON.parse(raw);           // v1 saves only had { best }
          if (d && typeof d === 'object') {
            if (typeof d.best === 'number' && isFinite(d.best)) data.best = Math.max(0, Math.floor(d.best));
            for (const k of ['tutorialDone', 'music', 'sfx', 'reduceMotion']) if (typeof d[k] === 'boolean') data[k] = d[k];
          }
        }
      } catch (e) { Platform.logWarning(); }
      loaded = true;                           // saving is only allowed after the load finished
    },
    save() {
      if (!loaded) return;
      Promise.resolve().then(() => Platform.saveData(JSON.stringify(data))).catch(() => Platform.logWarning());
    },
  };
})();
