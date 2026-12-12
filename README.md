# Orbit Hop

A one-tap space arcade game built for [YouTube Playables](https://developers.google.com/youtube/gaming/playables).

Your comet circles a planet. Tap to launch it toward the next one. Each planet collapses after a few seconds, so keep hopping. Grab stars for bonus points. The game speeds up as your score climbs, and some planets start moving.

**Gravity hazards** appear from the 4th planet on, after the tutorial:
- **Suns** pull your comet off course and burn it up on contact.
- **Black holes** (from the 8th planet) pull harder and swallow it.

A dashed circle shows how far each one's pull reaches. Use the pull to curve your shot toward the next planet.

**Stardust** is the in-game currency. It can only be earned by playing; there are no real-money purchases.
- **Earning:** each star collected gives +1 Stardust, and you get a bonus of 1 Stardust for every 3 planets reached. It's added to your balance when the run ends.
- **Ad for Stardust (on YouTube only):** the shop has a "Watch ad: +20 Stardust" button that shows a rewarded ad (`requestRewardedAd('stardust')`). The Stardust is added only when the SDK confirms the ad was watched. Otherwise the shop shows "No ad available right now".
- **Shop** (from the menu): comet trails. Ice is free; Gold costs 30, Nebula 60, Aurora 100 and Rainbow 200. Gold and Rainbow give off sparkles, which turn off with Reduced Motion.
- **Shield boost:** costs 15 Stardust each, and you can hold up to 9. When you have any, a "Shield: On/Off" toggle appears on the menu. With it on, each run uses one shield. For the first 30 seconds it puts a bubble around the comet that saves it once from a collapse, a sun, a black hole or flying off the screen. The comet goes back to its planet with the score kept, and the bubble blinks in its last 3 seconds.
- **Revive with Stardust:** costs 20, once per run, separate from the ad revive. Like the ad revive, it puts you back on your last planet with your score kept and a fresh timer.

**Scenery** drifts past in the background with parallax against a black sky: a rotating space station, rockets, satellites, ringed planets, asteroids and shooting stars. None of it affects play.

## Screens

| Screen | What it has |
| --- | --- |
| Loading | Loading frame; `firstFrameReady()` then `gameReady()` once the save has loaded |
| Main menu | Play button, two-line instructions, best score, Music / Sounds / Motion settings |
| Tutorial | First run only: an aim line turns green when a launch would land, and planets don't collapse until you've made 3 hops |
| Gameplay | Score, pause button, collapse ring around the current planet |
| Pause | Resume, Restart, Menu, settings. YouTube's pause also opens this screen |
| Game over | Score, best score, Play again, Menu, and an optional **Revive (watch ad)** once per run |

## Project structure

No build step and no dependencies. The gameplay code never calls the SDK directly.

```
index.html          entry point; loads the Playables SDK first, then the game scripts
js/platform.js      YouTube adapter: lifecycle, cloud save, score, pause/resume, audio, language, ads, health logging
js/save.js          SaveManager: best score, tutorial progress, settings (reads v1 saves)
js/audio.js         AudioManager: synthesized music and sound effects, follows YouTube mute
js/i18n.js          Text for en, es, pt, fr, de, hi
js/game.js          Game states, level difficulty, physics, rendering, touch/mouse/keyboard input
dev/sdk-stub.html   Local test harness with a fake ytgame object (not part of the upload)
```

## Run locally

Serve the folder over HTTP. Opening the file directly can block the scripts.

```
python -m http.server 8000
```

- `http://localhost:8000/` runs the game as a plain web page. There are no ads, and the best score and settings are kept in `localStorage`.
- `http://localhost:8000/dev/sdk-stub.html` runs it against a fake SDK. From the browser console, try `ytStub.pause()`, `ytStub.resume()`, `ytStub.mute(true)`, or `ytStub.adResult = false`, and read `ytCalls` to see every SDK call.

Controls: tap or click; Space/Enter to launch; Esc or P to pause.

## YouTube Playables integration

- The SDK (`https://www.youtube.com/game_api/v1`) loads before any game code.
- `loadData()` is awaited before any `saveData()`. Saves happen on a new best score, tutorial completion, settings changes and platform pause.
- `sendScore()` runs after each run. The saved best score matches the best score sent.
- `onPause` stops the loop, the audio and the simulation. The game resumes only on `onResume`.
- `isAudioEnabled()` / `onAudioEnabledChange()` silence everything. There are separate music and sound toggles, but no master mute button.
- `getLanguage()` sets the text language.
- Ads use only the Playables SDK:
  - An interstitial (`requestInterstitialAd`) can play when you choose Play again, at most once every 5 runs and 3 minutes (none in the first 3 minutes), never during gameplay.
  - A rewarded ad (`requestRewardedAd('revive')`) is opt-in. The revive is granted only when the SDK confirms the ad was watched.
  - Play again always works without an ad.
- Errors are reported through `health.logError()` / `logWarning()`.
- The game supports touch and mouse, doesn't lock orientation, and makes no external network calls.

## Android app

The same game runs as an Android app through [Capacitor](https://capacitorjs.com). `js/platform.js` detects it and uses AdMob ads, on-device saves, app pause/resume and the back button.

**No Android Studio needed.** Every push to `main` builds the app in the cloud (`.github/workflows/android.yml`):

1. Open the repo's **Actions** tab, then the latest **Android build** run.
2. Download **orbit-hop-debug-apk** under *Artifacts* and unzip it.
3. Copy `app-debug.apk` to an Android phone and open it (allow "install unknown apps" when asked).

Editing works in VS Code as usual: change files in `js/`, test in the browser (see *Run locally*), push, and the APK rebuilds.

Before publishing on Google Play: replace the AdMob test ids in `js/platform.js` and `android/app/src/main/AndroidManifest.xml` with your own, set `ADMOB.testing` to `false`, and build a signed release bundle (AAB).

Launcher icons come from `dev/icon.html` (`?size=N`, and `?fg=1` for the adaptive-icon foreground).

## Publishing

1. Zip `index.html` and the `js/` folder, without `dev/`.
2. Check the ZIP with the [Playables SDK Test Suite](https://developers.google.com/youtube/gaming/playables/test_suite).
3. Upload it in the Playables Developer Portal and submit it for certification. Publishing access is in early access.
