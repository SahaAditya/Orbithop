// YouTube adapter: the only file that talks to the Playables SDK.
// Outside YouTube (local testing) every call degrades safely.
window.Platform = (() => {
  'use strict';
  const S = (typeof ytgame !== 'undefined') ? ytgame : null;
  const inYT = !!(S && S.IN_PLAYABLES_ENV);
  const LOCAL_KEY = 'orbithop';
  const call = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } };

  const api = {
    inYT,
    adsAvailable: inYT && !!(S && S.ads),

    // Lifecycle
    firstFrameReady() { call(() => S && S.game.firstFrameReady()); },
    gameReady() { call(() => S && S.game.gameReady()); },

    // Cloud save (localStorage only when running outside YouTube)
    async loadData() {
      if (inYT) return await S.game.loadData();
      return call(() => localStorage.getItem(LOCAL_KEY) || '', '');
    },
    async saveData(str) {
      if (inYT) return await S.game.saveData(str);
      call(() => localStorage.setItem(LOCAL_KEY, str));
    },

    // Score
    sendScore(value) {
      if (!inYT) return;
      call(() => S.engagement.sendScore({ value: Math.floor(value) }).catch(api.logWarning));
    },

    // System
    isAudioEnabled() { return inYT ? call(() => S.system.isAudioEnabled(), true) : true; },
    onAudioEnabledChange(cb) { if (inYT) call(() => S.system.onAudioEnabledChange(cb)); },
    onPause(cb) { if (inYT) call(() => S.system.onPause(cb)); },
    onResume(cb) { if (inYT) call(() => S.system.onResume(cb)); },
    async getLanguage() {
      if (inYT) { try { return await S.system.getLanguage(); } catch (e) { api.logWarning(); } }
      return navigator.language || 'en';
    },

    // Ads: the platform decides whether one is shown; the game never depends on it.
    async interstitial() {
      if (!api.adsAvailable) return;
      try { await S.ads.requestInterstitialAd(); } catch (e) { /* no ad: carry on */ }
    },
    async rewarded(rewardId) {
      if (!api.adsAvailable) return false;
      try { return (await S.ads.requestRewardedAd(rewardId)) === true; } catch (e) { return false; }
    },

    // Diagnostics
    logError() { call(() => S && S.health.logError()); },
    logWarning() { call(() => S && S.health.logWarning()); },
  };

  window.addEventListener('error', () => api.logError());
  window.addEventListener('unhandledrejection', () => api.logWarning());
  return api;
})();
