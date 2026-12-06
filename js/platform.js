// Platform adapter: the only file that talks to the host.
//  - YouTube Playables: the ytgame SDK.
//  - Android app (Capacitor): AdMob ads, on-device save, app pause/resume, back button.
//  - Plain web page (local testing, GitHub Pages): localStorage, no ads.
window.Platform = (() => {
  'use strict';
  const S = (typeof ytgame !== 'undefined') ? ytgame : null;
  const inYT = !!(S && S.IN_PLAYABLES_ENV);
  const Cap = window.Capacitor;
  const native = !inYT && !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const plugin = name => native ? (Cap.Plugins && Cap.Plugins[name]) || (Cap.registerPlugin && Cap.registerPlugin(name)) : null;
  const App = plugin('App'), Prefs = plugin('Preferences'), AdMob = plugin('AdMob');
  const LOCAL_KEY = 'orbithop';
  const call = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } };

  // AdMob ad units. These are Google's public TEST units: replace them with your own
  // AdMob ad unit ids before publishing (and the app id in AndroidManifest.xml).
  const ADMOB = {
    testing: true,
    interstitial: 'ca-app-pub-3940256099942544/1033173712',
    rewarded: 'ca-app-pub-3940256099942544/5224354917',
  };
  let adsReady = false;          // AdMob initialised and the player's consent allows ad requests

  const api = {
    inYT,
    native,
    get adsAvailable() { return inYT ? !!S.ads : adsReady; },

    // Lifecycle
    firstFrameReady() { call(() => S && S.game.firstFrameReady()); },
    gameReady() {
      call(() => S && S.game.gameReady());
      if (native) api.initAds();
    },

    // Save: YouTube cloud save, the device on Android, localStorage on the web
    async loadData() {
      if (inYT) return await S.game.loadData();
      if (Prefs) { try { return (await Prefs.get({ key: LOCAL_KEY })).value || ''; } catch (e) { return ''; } }
      return call(() => localStorage.getItem(LOCAL_KEY) || '', '');
    },
    async saveData(str) {
      if (inYT) return await S.game.saveData(str);
      if (Prefs) return await Prefs.set({ key: LOCAL_KEY, value: str });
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
    onPause(cb) {
      if (inYT) call(() => S.system.onPause(cb));
      else if (App) App.addListener('pause', () => cb());          // app sent to the background
    },
    onResume(cb) {
      if (inYT) call(() => S.system.onResume(cb));
      else if (App) App.addListener('resume', () => cb());
    },
    // Android back button. The handler returns false when the game wants the app to close.
    onBack(cb) {
      if (App) App.addListener('backButton', () => { if (cb() === false) call(() => App.exitApp()); });
    },
    async getLanguage() {
      if (inYT) { try { return await S.system.getLanguage(); } catch (e) { api.logWarning(); } }
      return navigator.language || 'en';
    },

    // Ads: the host decides whether one is shown; the game never depends on it.
    async initAds() {
      if (!AdMob || adsReady) return;
      try {
        await AdMob.initialize({ initializeForTesting: ADMOB.testing });
        let info = await AdMob.requestConsentInfo();          // GDPR consent (EU/UK) through Google's form
        if (info.isConsentFormAvailable && info.status === 'REQUIRED') info = await AdMob.showConsentForm();
        adsReady = info.canRequestAds !== false;
      } catch (e) { adsReady = false; }
    },
    async interstitial() {
      if (inYT) { if (S.ads) try { await S.ads.requestInterstitialAd(); } catch (e) { /* no ad: carry on */ } return; }
      if (!adsReady) return;
      try {
        await AdMob.prepareInterstitial({ adId: ADMOB.interstitial, isTesting: ADMOB.testing });
        await new Promise(resolve => {
          const hs = [];
          const done = () => { hs.forEach(h => h.then(x => x.remove())); resolve(); };
          hs.push(AdMob.addListener('interstitialAdDismissed', done), AdMob.addListener('interstitialAdFailedToShow', done));
          AdMob.showInterstitial().catch(done);
        });
      } catch (e) { /* no ad: carry on */ }
    },
    // Resolves true only when the player watched the ad to the reward.
    async rewarded(rewardId) {
      if (inYT) {
        if (!S.ads) return false;
        try { return (await S.ads.requestRewardedAd(rewardId)) === true; } catch (e) { return false; }
      }
      if (!adsReady) return false;
      try {
        await AdMob.prepareRewardVideoAd({ adId: ADMOB.rewarded, isTesting: ADMOB.testing });
        return await new Promise(resolve => {
          let earned = false; const hs = [];
          const done = () => { hs.forEach(h => h.then(x => x.remove())); resolve(earned); };
          hs.push(AdMob.addListener('onRewardedVideoAdReward', () => { earned = true; }),
                  AdMob.addListener('onRewardedVideoAdDismissed', done),
                  AdMob.addListener('onRewardedVideoAdFailedToShow', done));
          AdMob.showRewardVideoAd().catch(done);
          setTimeout(done, 120000);                         // never leave the game stuck waiting
        });
      } catch (e) { return false; }
    },

    // Diagnostics
    logError() { call(() => S && S.health.logError()); },
    logWarning() { call(() => S && S.health.logWarning()); },
  };

  window.addEventListener('error', () => api.logError());
  window.addEventListener('unhandledrejection', () => api.logWarning());
  return api;
})();
