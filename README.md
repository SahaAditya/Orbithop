# Orbit Hop

A one-tap space arcade game built for [YouTube Playables](https://developers.google.com/youtube/gaming/playables).

Your comet circles a planet. Tap to launch it toward the next one. Each planet collapses after a few seconds, so keep hopping. Grab stars for bonus points. The game speeds up as your score climbs, and some planets start moving.

## Play locally

Open `index.html` in any browser. There is no build step and nothing to install.

Controls: tap, click, or press Space/Enter.

## YouTube Playables integration

- Loads the Playables SDK (`https://www.youtube.com/game_api/v1`) before any game code.
- Calls `firstFrameReady()` on the loading frame and `gameReady()` once the game can be played.
- Saves the best score with `saveData()` after awaiting `loadData()`, and reports scores with `sendScore()`.
- Pauses and resumes on `onPause` / `onResume`, and follows `isAudioEnabled()` / `onAudioEnabledChange()`.
- Picks its text language with `getLanguage()` (en, es, pt, fr, de, hi).
- Supports touch and mouse, doesn't lock orientation, and makes no external network calls.
- Outside YouTube the SDK calls are skipped, and the best score is kept in `localStorage`.

## Publishing

1. Zip `index.html` (it is the whole bundle).
2. Check the ZIP with the [Playables SDK Test Suite](https://developers.google.com/youtube/gaming/playables/test_suite).
3. Upload it in the Playables Developer Portal and submit it for certification. Publishing access is in early access.
