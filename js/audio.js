// AudioManager: synthesized sound effects and music, gated by YouTube's audio setting.
// No master mute button in-game (Playables rule); separate music and sound toggles instead.
window.AudioManager = (() => {
  'use strict';
  let ctx = null, master = null, sfxBus = null, musicBus = null;
  let platformOn = Platform.isAudioEnabled();
  let musicOn = true, sfxOn = true;
  let nextNote = 0, step = 0;

  const SCALE = [0, 3, 5, 7, 10, 12, 15];            // minor pentatonic-ish
  const CHORDS = [57, 53, 60, 55];                   // A, F, C, G roots (MIDI)
  const midi = n => 440 * Math.pow(2, (n - 69) / 12);

  function apply() {
    if (!ctx) return;
    master.gain.value = platformOn ? 0.55 : 0;
    sfxBus.gain.value = sfxOn ? 1 : 0;
    musicBus.gain.value = musicOn ? 0.35 : 0;
  }

  function tone(bus, freq, dur, type, vol, slide, at) {
    if (!ctx || !platformOn) return;
    const t = at || ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
  }

  Platform.onAudioEnabledChange(on => { platformOn = on; apply(); });

  return {
    init() {                                          // call from a user gesture
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.connect(master);
      apply();
      nextNote = ctx.currentTime + 0.1;
    },
    setMusic(on) { musicOn = on; apply(); },
    setSfx(on) { sfxOn = on; apply(); },
    suspend() { if (ctx) ctx.suspend(); },
    resume() { if (ctx) { ctx.resume(); nextNote = ctx.currentTime + 0.1; } },

    // Called every frame while music should play; schedules a little ahead.
    update(active) {
      if (!ctx || !active || !musicOn || !platformOn || ctx.state !== 'running') { if (ctx) nextNote = Math.max(nextNote, ctx.currentTime + 0.05); return; }
      while (nextNote < ctx.currentTime + 0.12) {
        const root = CHORDS[Math.floor(step / 16) % CHORDS.length];
        if (step % 8 === 0) tone(musicBus, midi(root - 12), 1.6, 'sine', 0.22, 0, nextNote);
        if (step % 2 === 0) {
          const n = root + SCALE[(step * 5 + Math.floor(step / 8)) % SCALE.length];
          tone(musicBus, midi(n), 0.35, 'triangle', 0.09, 0, nextNote);
        }
        nextNote += 0.2; step++;
      }
    },

    launch() { tone(sfxBus, 320, 0.18, 'triangle', 0.25, 380); },
    land(n) { const f = 440 * Math.pow(2, (n % 8) / 12); tone(sfxBus, f, 0.22, 'sine', 0.3); tone(sfxBus, f * 1.5, 0.3, 'sine', 0.12); },
    star() { tone(sfxBus, 990, 0.12, 'square', 0.07); if (ctx) tone(sfxBus, 1320, 0.16, 'square', 0.07, 0, ctx.currentTime + 0.07); },
    die() { tone(sfxBus, 220, 0.6, 'sawtooth', 0.2, -180); },
    click() { tone(sfxBus, 660, 0.06, 'sine', 0.15); },
    revive() { [523, 659, 784, 1047].forEach((f, i) => ctx && tone(sfxBus, f, 0.25, 'triangle', 0.18, 0, ctx.currentTime + i * 0.08)); },
  };
})();
