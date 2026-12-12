// Orbit Hop: game states, world simulation, rendering and input.
// Talks to YouTube only through Platform / SaveManager / AudioManager.
(() => {
'use strict';
const Save = SaveManager, Snd = AudioManager;
const settings = Save.data;
let T = I18N.en;

// ---------- Responsive canvas ----------
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const W = 420, H = 740;                        // logical play column, letterboxed to any viewport
let scale = 1, offX = 0, offY = 0, dpr = 1, CW = 0, CH = 0;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  CW = window.innerWidth; CH = window.innerHeight;
  cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr);
  scale = Math.min(CW / W, CH / H);
  offX = (CW - W * scale) / 2; offY = (CH - H * scale) / 2;
}
window.addEventListener('resize', resize);
resize();

// ---------- State ----------
// loading | menu | play | paused | over | ad
let state = 'loading';
let loadFade = 0;                               // loading screen fading out into the menu
let score = 0, newBest = false, overReason = '', overAt = 0, adMsg = '';
let revivedAd = false, revivedCoin = false, runsSinceAd = 0, tutorialHops = 0;
// Interstitials: at most one per AD_MIN_RUNS runs AND per AD_MIN_MS of real time (counted from launch,
// so a new session starts ad-free for a while). Runs are short, so the time limit is what matters most.
const AD_MIN_RUNS = 5, AD_MIN_MS = 3 * 60 * 1000;
let lastAdAt = Date.now();
let runCoins = 0, bonusPaidIdx = 0, earnedThisRun = 0, shopMsg = '';
const REVIVE_COST = 20;
// Shield boost: a consumable bought with Stardust. Used at the start of a run, it saves
// the comet once (collapse, sun, black hole or drifting off) during the first 30 seconds.
const SHIELD_COST = 15, SHIELD_TIME = 30, SHIELD_MAX = 9;
let shieldT = 0, shieldMsgT = 0;
const AD_STARDUST = 20;                            // Stardust for one completed rewarded ad
let shopMsgGood = false;
// Comet trails sold in the shop for Stardust (cosmetic only).
const TRAILS = [
  { id: 'trail_cyan', price: 0, col: '#9fe8ff', glow: '#bff3ff' },
  { id: 'trail_gold', price: 30, col: '#ffd45a', glow: '#ffeaa0', sparkle: true },
  { id: 'trail_nebula', price: 60, col: '#ff6fb5', glow: '#ffb8dd' },
  { id: 'trail_aurora', price: 100, col: '#7cf0a0', glow: '#c8ffda' },
  { id: 'trail_rainbow', price: 200, col: null, glow: '#ffffff', sparkle: true },
];
const equippedTrail = () => TRAILS.find(t => t.id === settings.equipped) || TRAILS[0];
const trailColor = (tr, i) => tr.col || 'hsl(' + ((i * 22 + (reduceMotion() ? 0 : time * 160)) % 360) + ',95%,65%)';
let planets = [], stars = [], particles = [], trail = [], buttons = [];
let hazards = [], decor = [], cometIn = 3, hazardHint = 0, hazardHintShown = false;
let player = null, camY = 0, time = 0, shake = 0, platformPaused = false;
const PALETTE = [['#ff7a59', '#b83a1e'], ['#5ad1ff', '#1d6fa8'], ['#b98cff', '#5b34b0'], ['#7cf0a0', '#2a9a5a'], ['#ffd45a', '#c08a10'], ['#ff6fb5', '#a8286a']];
const STAR_TINTS = ['#ffffff', '#ffffff', '#ffffff', '#cfd8ff', '#ffe9c4', '#ffd2d2'];
const bgStars = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() * 0.8 + 0.2, col: STAR_TINTS[Math.floor(Math.random() * STAR_TINTS.length)] }));
const rand = (a, b) => a + Math.random() * (b - a);
const reduceMotion = () => settings.reduceMotion === true;
const inTutorial = () => !settings.tutorialDone && (state === 'play' || state === 'paused');

// ---------- World (LevelManager: progression and difficulty) ----------
function makePlanet(x, y, idx) {
  const r = idx === 0 ? 34 : rand(20, 34);
  const p = { baseX: x, x, y, r, orbit: r + 26, col: PALETTE[idx % PALETTE.length], idx,
              amp: 0, spd: 0, ph: Math.random() * 6.28, life: 0, maxLife: 0, dead: false, pulse: 0 };
  if (idx >= 6 && Math.random() < Math.min(0.25 + idx * 0.02, 0.7)) {
    p.amp = rand(30, Math.min(40 + idx * 3, 110));
    p.spd = rand(0.6, Math.min(0.9 + idx * 0.03, 1.8));
    p.baseX = Math.max(p.orbit + p.amp + 8, Math.min(W - p.orbit - p.amp - 8, x));
  }
  return p;
}
function spawnNext() {
  const last = planets[planets.length - 1];
  const idx = last.idx + 1;
  const p = makePlanet(rand(80, W - 80), last.y - rand(170, 230) - Math.min(idx * 2, 40), idx);
  planets.push(p);
  if (Math.random() < 0.55) stars.push({ x: (last.baseX + p.baseX) / 2 + rand(-40, 40), y: (last.y + p.y) / 2, got: false, t: Math.random() * 6 });
  maybeHazard(last, p);
}

// Suns and black holes sit beside the flight path; their gravity bends the comet's flight.
function maybeHazard(a, b) {
  if (!settings.tutorialDone || b.idx < 4) return;
  if (Math.random() > Math.min(0.3 + b.idx * 0.015, 0.65)) return;
  const hole = b.idx >= 8 && Math.random() < 0.5;
  const h = hole ? { type: 'hole', core: 15, reach: 210, mass: 4.6e6 } : { type: 'sun', core: 27, reach: 190, mass: 3.0e6 };
  const mx = (a.baseX + b.baseX) / 2, my = (a.y + b.y) / 2;
  for (let i = 0; i < 8; i++) {
    const x = rand(h.core + 12, W - h.core - 12), y = my + rand(-40, 40);
    if (Math.abs(x - mx) < 55) continue;                       // never directly on the path
    const clear = [a, b].every(p => Math.hypot(x - p.baseX, y - p.y) > p.orbit + p.amp + h.core + 45);
    if (clear) { hazards.push(Object.assign(h, { x, y, t: Math.random() * 6 })); return; }
  }
}
function resetWorld() {
  planets = [makePlanet(W / 2, H * 0.72, 0)];
  stars = []; particles = []; trail = []; hazards = [];
  hazardHint = 0; hazardHintShown = false;
  for (let i = 0; i < 5; i++) spawnNext();
  score = 0; newBest = false; revivedAd = false; revivedCoin = false; adMsg = ''; tutorialHops = 0;
  runCoins = 0; bonusPaidIdx = 0; earnedThisRun = 0; shieldT = 0; shieldMsgT = 0;
  player = { state: 'orbit', planet: planets[0], ang: -Math.PI / 2, dir: 1, x: 0, y: 0, vx: 0, vy: 0, flyT: 0, from: null };
  capture(planets[0], true);
  camY = planets[0].y - H * 0.68;
}
const orbitSpeed = () => 2.4 + Math.min(score * 0.05, 1.8);
const lifeFor = () => Math.max(2.4, 5.5 - score * 0.1);

function capture(p, first) {
  player.state = 'orbit';
  player.planet = p;
  if (!first) {
    const dx = player.x - p.x, dy = player.y - p.y;
    player.ang = Math.atan2(dy, dx);
    player.dir = (dx * player.vy - dy * player.vx) >= 0 ? 1 : -1;
  }
  p.maxLife = p.life = lifeFor();
  p.pulse = 1;
  placeOnOrbit();
}
function placeOnOrbit() {
  const p = player.planet;
  player.x = p.x + Math.cos(player.ang) * p.orbit;
  player.y = p.y + Math.sin(player.ang) * p.orbit;
}
function tangent() { return [-Math.sin(player.ang) * player.dir, Math.cos(player.ang) * player.dir]; }

function launch() {
  const p = player.planet, [tx, ty] = tangent();
  const V = 440 + Math.min(score * 3, 120);
  const pvx = p.amp ? Math.cos(time * p.spd + p.ph) * p.amp * p.spd : 0;
  player.vx = tx * V + pvx * 0.6; player.vy = ty * V;
  player.state = 'fly'; player.from = p; player.flyT = 0;
  Snd.launch();
  burst(player.x, player.y, '#ffffff', 6, 80);
}
function burst(x, y, col, n, sp) {
  if (reduceMotion()) n = Math.ceil(n / 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = Math.random() * sp;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), max: 0.9, col });
  }
}

// ---------- Run flow (GameStateManager) ----------
function startRun() {
  resetWorld(); state = 'play';
  if (settings.useBoost && settings.boosts > 0) { settings.boosts--; shieldT = SHIELD_TIME; Save.save(); }
}

function gameOver(reason) {
  if (state !== 'play') return;
  if (shieldT > 0) {                               // the shield takes the hit instead
    shieldT = 0; shieldMsgT = 2.5;
    burst(player.x, player.y, '#7fd4ff', 30, 220);
    revive();
    return;
  }
  state = 'over'; overReason = reason; overAt = time; adMsg = '';
  if (!reduceMotion()) shake = 0.4;
  Snd.die();
  burst(player.x, player.y, '#ff6b6b', 40, 260);
  const reached = player.planet.idx;                 // planets reached this run
  const bonus = Math.floor(reached / 3) - Math.floor(bonusPaidIdx / 3);   // only for planets not yet paid (after a revive)
  bonusPaidIdx = Math.max(bonusPaidIdx, reached);
  const earned = runCoins + Math.max(0, bonus);
  runCoins = 0; earnedThisRun += earned;
  const beat = score > settings.best;
  if (beat) { settings.best = score; newBest = true; }
  if (!Save.addCoins(earned) && beat) Save.save();  // addCoins saves everything when it adds
  Platform.sendScore(score);
  runsSinceAd++;
}

async function playAgain() {
  // Interstitial only at a natural break, rarely (see AD_MIN_RUNS / AD_MIN_MS), never blocking play.
  if (Platform.adsAvailable && runsSinceAd >= AD_MIN_RUNS && Date.now() - lastAdAt >= AD_MIN_MS) {
    state = 'ad'; runsSinceAd = 0; lastAdAt = Date.now();
    await Promise.race([Platform.interstitial(), new Promise(r => setTimeout(r, 15000))]);
  }
  startRun();
}

async function tryRevive() {
  if (revivedAd || !Platform.adsAvailable) return;
  state = 'ad';
  const ok = await Platform.rewarded('revive');   // RewardManager: grant only on confirmed completion
  if (!ok) { state = 'over'; overAt = time - 1; adMsg = T.noAd; return; }
  revivedAd = true;
  revive();
}

function coinRevive() {
  if (revivedCoin) return;
  if (!Save.spendCoins(REVIVE_COST)) { adMsg = T.notEnough; return; }
  revivedCoin = true;
  revive();
}

// Back on the last planet with the score kept and a fresh collapse timer.
function revive() {
  const p = player.planet;
  p.dead = false;
  if (planets.indexOf(p) < 0) planets.unshift(p);
  player.state = 'orbit';
  p.maxLife = p.life = lifeFor() + 1.5;
  placeOnOrbit();
  trail = [];
  state = 'play';
  Snd.revive();
  burst(player.x, player.y, '#9fe8ff', 30, 200);
}

// Rewarded ad in the shop: Stardust is added only when the SDK confirms the ad was watched.
async function adForStardust() {
  if (!Platform.adsAvailable) return;
  state = 'ad';
  const ok = await Platform.rewarded('stardust');
  state = 'shop';
  if (ok) { Save.addCoins(AD_STARDUST); shopMsg = T.gotStardust.replace('{n}', AD_STARDUST); shopMsgGood = true; Snd.star(); }
  else { shopMsg = T.noAd; shopMsgGood = false; }
}

function shopTap(id) {
  shopMsgGood = false;
  if (id === 'shield') {
    if (settings.boosts >= SHIELD_MAX) { shopMsg = T.maxShields; return; }
    if (!Save.spendCoins(SHIELD_COST)) { shopMsg = T.notEnough; return; }
    settings.boosts++; shopMsg = ''; Save.save(); Snd.star();
    return;
  }
  const it = TRAILS.find(t => t.id === id);
  if (!it) return;
  if (settings.unlocked.includes(id)) { settings.equipped = id; shopMsg = ''; Save.save(); return; }
  if (!Save.spendCoins(it.price)) { shopMsg = T.notEnough; return; }
  settings.unlocked.push(id); settings.equipped = id; shopMsg = '';
  Save.save(); Snd.star();
}

function toMenu() { resetWorld(); camY = planets[0].y - H * 0.62; state = 'menu'; }   // keep the demo orbit clear of the menu buttons

// ---------- Update ----------
function update(dt) {
  time += dt;
  loadFade = Math.max(0, loadFade - dt * 2.5);
  Snd.update(state === 'menu' || state === 'shop' || state === 'play' || state === 'over');
  if (state === 'paused' || state === 'ad') return;   // simulation frozen

  updateDecor(dt);
  for (const h of hazards) h.t += dt;
  hazardHint = Math.max(0, hazardHint - dt);
  for (const p of planets) {
    if (p.amp) p.x = p.baseX + Math.sin(time * p.spd + p.ph) * p.amp;
    p.pulse = Math.max(0, p.pulse - dt * 2.5);
  }
  for (const pt of particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vx *= 0.96; pt.vy *= 0.96; pt.life -= dt; }
  particles = particles.filter(p => p.life > 0);
  shake = Math.max(0, shake - dt);

  if (state === 'menu' || state === 'shop' || state === 'loading') {
    player.ang += orbitSpeed() * dt * player.dir; placeOnOrbit();
    return;
  }
  if (state !== 'play') return;
  shieldT = Math.max(0, shieldT - dt);
  shieldMsgT = Math.max(0, shieldMsgT - dt);

  if (player.state === 'orbit') {
    const p = player.planet;
    player.ang += orbitSpeed() * dt * player.dir;
    placeOnOrbit();
    if (!inTutorial()) p.life -= dt;              // planets don't collapse during the tutorial
    if (p.life <= 0) { p.dead = true; burst(p.x, p.y, p.col[0], 50, 220); gameOver(T.collapsed); }
  } else {
    player.flyT += dt;
    for (const h of hazards) {                       // gravity
      const dx = h.x - player.x, dy = h.y - player.y, d2 = dx * dx + dy * dy;
      if (d2 > h.reach * h.reach) continue;
      const d = Math.sqrt(d2);
      if (d < h.core + 5) {
        burst(h.x, h.y, h.type === 'hole' ? '#b98cff' : '#ffb347', 40, 240);
        gameOver(h.type === 'hole' ? T.hole : T.burned);
        return;
      }
      const a = Math.min(h.mass / d2, 2600);
      player.vx += dx / d * a * dt; player.vy += dy / d * a * dt;
    }
    player.x += player.vx * dt; player.y += player.vy * dt;
    if (equippedTrail().sparkle && !reduceMotion() && Math.random() < 0.6)
      particles.push({ x: player.x + rand(-4, 4), y: player.y + rand(-4, 4), vx: rand(-20, 20), vy: rand(-20, 20), life: 0.5, max: 0.5, col: trailColor(equippedTrail(), Math.random() * 16) });
    for (const p of planets) {
      if (p === player.from || p.dead) continue;
      const dx = player.x - p.x, dy = player.y - p.y;
      if (dx * dx + dy * dy <= (p.orbit + 5) * (p.orbit + 5)) {
        const gained = p.idx - player.from.idx;
        capture(p, false);
        if (gained > 0) {
          score += gained;
          Snd.land(score);
          burst(player.x, player.y, p.col[0], 14, 140);
          while (planets[planets.length - 1].idx < p.idx + 5) spawnNext();
          if (!settings.tutorialDone && ++tutorialHops >= 3) { settings.tutorialDone = true; Save.save(); }
        } else Snd.land(0);
        break;
      }
    }
    for (const s of stars) {
      if (s.got) continue;
      const dx = player.x - s.x, dy = player.y - s.y;
      if (dx * dx + dy * dy < 22 * 22) { s.got = true; score += 1; runCoins += 1; Snd.star(); burst(s.x, s.y, '#ffe680', 16, 160); }
    }
    const sy = player.y - camY;
    if (player.state === 'fly' && (player.x < -15 || player.x > W + 15 || sy > H + 30 || sy < -120 || player.flyT > 2.2)) gameOver(T.over);
  }

  trail.push({ x: player.x, y: player.y });
  if (trail.length > 18) trail.shift();
  const target = (player.state === 'orbit' ? player.planet.y : Math.min(player.y, player.from.y)) - H * 0.66;
  camY += (target - camY) * Math.min(1, dt * 3);
  planets = planets.filter(p => p.y - camY < H + 200 || p === player.planet || p === player.from);
  stars = stars.filter(s => s.y - camY < H + 100);
  hazards = hazards.filter(h => h.y - camY < H + 250);
  if (!hazardHintShown && hazards.some(h => h.y - camY > 60 && h.y - camY < H)) { hazardHintShown = true; hazardHint = 3.5; }
}

// ---------- Scenery: station, rockets, satellites, ringed planets, asteroids, comets ----------
// Parallax: on-screen y = d.y - camY * d.z, so far objects drift slower than the play field.
const DECOR = ['station', 'rocket', 'satellite', 'ringed', 'asteroid', 'rocket', 'satellite', 'asteroid'];
function makeDecor(screenY, type) {
  type = type || DECOR[Math.floor(Math.random() * DECOR.length)];
  if (decor.some(d => d.type === type && (type === 'station' || type === 'ringed'))) type = 'asteroid';
  const ex = offX / scale;
  const z = { station: 0.35, rocket: 0.5, satellite: 0.45, ringed: 0.12, asteroid: 0.6 }[type];
  const d = { type, z, x: rand(-ex + 30, W + ex - 30), y: screenY + camY * z, rot: rand(0, 6.28), spin: rand(-0.5, 0.5),
              s: rand(0.8, 1.15), vx: 0, vy: 0, hue: Math.floor(rand(0, 360)), seed: Array.from({ length: 9 }, () => rand(0.7, 1.15)) };
  if (type === 'rocket') {
    const dir = Math.random() < 0.5 ? 1 : -1;
    d.x = dir > 0 ? -ex - 60 : W + ex + 60;
    d.vx = dir * rand(50, 90); d.vy = rand(-30, -8); d.rot = Math.atan2(d.vy, d.vx);
  }
  if (type === 'station') d.spin = 0.12 * (Math.random() < 0.5 ? 1 : -1);
  if (type === 'ringed') d.s = rand(0.9, 1.3);
  return d;
}
function initDecor() {
  decor = [makeDecor(H * 0.12, 'station'), makeDecor(H * 0.45, 'satellite'), makeDecor(H * 0.3, 'ringed'), makeDecor(H * 0.85, 'asteroid'), makeDecor(H * 0.6, 'rocket')];
  decor[4].x = W * 0.2;
}
function updateDecor(dt) {
  const ex = offX / scale;
  for (const d of decor) { d.rot += d.spin * dt * (d.type === 'rocket' ? 0 : 1); d.x += d.vx * dt; d.y += d.vy * dt; }
  decor = decor.filter(d => {
    const sy = d.y - camY * d.z;
    if (d.type === 'comet') return d.life > 0;
    return sy < H + 220 && sy > -500 && d.x > -ex - 200 && d.x < W + ex + 200;
  });
  while (decor.filter(d => d.type !== 'comet').length < 5) decor.push(makeDecor(rand(-320, -120)));
  cometIn -= dt;
  if (cometIn <= 0) {
    cometIn = rand(4, 9);
    const dir = Math.random() < 0.5 ? 1 : -1;
    decor.push({ type: 'comet', z: 0, x: W / 2 - dir * rand(150, 300), y: rand(0, H * 0.5), vx: dir * rand(380, 520), vy: rand(120, 220), life: 1.4, rot: 0, spin: 0 });
  }
  for (const d of decor) if (d.type === 'comet') d.life -= dt;
}

// ---------- Rendering ----------
function font(size, weight) { return weight + ' ' + size + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'; }
function text(s, x, y, size, weight, col, glow, maxW) {
  ctx.font = font(size, weight);
  if (maxW) { const w = ctx.measureText(s).width; if (w > maxW) ctx.font = font(Math.floor(size * maxW / w), weight); }
  ctx.fillStyle = col || '#fff';
  if (glow) { ctx.shadowColor = 'rgba(140,200,255,0.8)'; ctx.shadowBlur = 18; }
  ctx.fillText(s, x, y);
  ctx.shadowBlur = 0;
}
function rrect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
// Buttons are drawn each frame and recorded for hit-testing (logical coordinates).
function button(id, label, cx, cy, w, h, kind) {
  const x = cx - w / 2, y = cy - h / 2;
  buttons.push({ id, x, y, w, h });
  rrect(x, y, w, h, h / 2);
  if (kind === 'primary') { ctx.fillStyle = '#ffffff'; ctx.fill(); text(label, cx, cy + 7, 21, 800, '#141a3a', false, w - 24); }
  else if (kind === 'shield') { ctx.fillStyle = 'rgba(127,212,255,0.18)'; ctx.fill(); ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = 1.5; ctx.stroke(); text(label, cx, cy + 6, 16, 700, '#ffffff', false, w - 16); }
  else if (kind === 'coin' || kind === 'coinoff') {
    ctx.globalAlpha = kind === 'coin' ? 1 : 0.45;
    ctx.fillStyle = '#7a5cff'; ctx.fill(); text(label, cx, cy + 6, 17, 800, '#ffffff', false, w - 24);
    ctx.globalAlpha = 1;
  }
  else if (kind === 'ad') { ctx.fillStyle = '#ffd45a'; ctx.fill(); text(label, cx, cy + 6, 17, 800, '#3a2a00', false, w - 24); }
  else { ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke(); text(label, cx, cy + 6, 16, 700, '#ffffff', false, w - 16); }
}
function settingsRow(cy) {
  const onOff = v => v ? T.on : T.off;
  button('music', T.music + ': ' + onOff(settings.music), W / 2 - 132, cy, 124, 44);
  button('sfx', T.sounds + ': ' + onOff(settings.sfx), W / 2, cy, 124, 44);
  button('motion', T.motion + ': ' + (reduceMotion() ? T.reduced : T.full), W / 2 + 132, cy, 124, 44);
}
function dim(a) { ctx.fillStyle = 'rgba(5,8,25,' + a + ')'; ctx.fillRect(-offX / scale, -offY / scale, CW / scale, CH / scale); }
function blink() { return 'rgba(255,255,255,' + (reduceMotion() ? 0.8 : 0.6 + Math.sin(time * 4) * 0.3) + ')'; }

function drawStar(x, y, r, col) {
  ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 14;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
}

// ---------- Scenery drawing ----------
function drawDecor() {
  for (const d of decor) {
    const sy = d.y - camY * d.z;
    ctx.save();
    ctx.translate(d.x, sy);
    if (d.type === 'comet') {
      const a = Math.max(0, Math.min(1, d.life / 0.4));
      const len = 0.18, g = ctx.createLinearGradient(0, 0, -d.vx * len, -d.vy * len);
      g.addColorStop(0, 'rgba(255,255,255,' + 0.9 * a + ')'); g.addColorStop(1, 'rgba(160,210,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-d.vx * len, -d.vy * len); ctx.stroke();
      ctx.restore(); continue;
    }
    ctx.rotate(d.rot); ctx.scale(d.s, d.s);
    ctx.globalAlpha = d.type === 'ringed' ? 0.32 : 0.72;   // scenery stays behind the play field
    DRAW[d.type](d);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
const DRAW = {
  station(d) {
    // rotating ring station with a hub, spokes, docking module and solar wings
    ctx.strokeStyle = '#8b93a7'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(0, 0, 46, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = '#c9cfdc'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 49, 0, 6.283); ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = '#8b93a7';
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10); ctx.lineTo(Math.cos(a) * 43, Math.sin(a) * 43); ctx.stroke(); }
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; ctx.fillStyle = i % 3 ? '#ffe7a3' : '#7fd4ff'; ctx.fillRect(Math.cos(a) * 46 - 1.5, Math.sin(a) * 46 - 1.5, 3, 3); }
    ctx.fillStyle = '#d7dce6'; ctx.beginPath(); ctx.arc(0, 0, 12, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#9aa2b5'; ctx.fillRect(-4, -30, 8, 18);
    ctx.fillStyle = '#9aa2b5'; ctx.fillRect(-70, -2, 140, 4);
    for (const sx of [-1, 1]) {
      ctx.fillStyle = '#1f4fa8'; ctx.fillRect(sx > 0 ? 54 : -84, -14, 30, 28);
      ctx.strokeStyle = '#6fa0ff'; ctx.lineWidth = 1;
      for (let k = 1; k < 3; k++) { const x0 = sx > 0 ? 54 + k * 10 : -84 + k * 10; ctx.beginPath(); ctx.moveTo(x0, -14); ctx.lineTo(x0, 14); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(sx > 0 ? 54 : -84, 0); ctx.lineTo(sx > 0 ? 84 : -54, 0); ctx.stroke();
    }
    const blink = Math.sin(time * 4) > 0.3;
    ctx.fillStyle = blink ? '#ff4d4d' : '#5a1a1a'; ctx.beginPath(); ctx.arc(-84, -16, 2.5, 0, 6.283); ctx.fill();
    ctx.fillStyle = !blink ? '#4dff88' : '#1a5a2a'; ctx.beginPath(); ctx.arc(84, -16, 2.5, 0, 6.283); ctx.fill();
  },
  rocket(d) {
    const fl = 10 + Math.random() * 8;
    const g = ctx.createLinearGradient(-22, 0, -22 - fl, 0);
    g.addColorStop(0, '#fff3b0'); g.addColorStop(0.4, '#ff9a3c'); g.addColorStop(1, 'rgba(255,60,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(-20, -5); ctx.lineTo(-22 - fl, 0); ctx.lineTo(-20, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8ecf4';
    ctx.beginPath(); ctx.moveTo(-20, -7); ctx.lineTo(10, -7); ctx.quadraticCurveTo(26, -5, 30, 0); ctx.quadraticCurveTo(26, 5, 10, 7); ctx.lineTo(-20, 7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e2453c';
    ctx.beginPath(); ctx.moveTo(14, -6.5); ctx.quadraticCurveTo(26, -5, 30, 0); ctx.quadraticCurveTo(26, 5, 14, 6.5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-20, -7); ctx.lineTo(-26, -14); ctx.lineTo(-12, -7); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-20, 7); ctx.lineTo(-26, 14); ctx.lineTo(-12, 7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5ad1ff'; ctx.beginPath(); ctx.arc(2, 0, 3.5, 0, 6.283); ctx.fill();
  },
  satellite(d) {
    ctx.fillStyle = '#d9a640'; ctx.fillRect(-9, -9, 18, 18);
    ctx.strokeStyle = '#8a6a20'; ctx.lineWidth = 1; ctx.strokeRect(-9, -9, 18, 18);
    ctx.fillStyle = '#9aa2b5'; ctx.fillRect(-36, -1.5, 72, 3);
    for (const x0 of [-36, 13]) {
      ctx.fillStyle = '#2459b8'; ctx.fillRect(x0, -8, 23, 16);
      ctx.strokeStyle = '#7fb0ff'; ctx.beginPath(); ctx.moveTo(x0 + 11.5, -8); ctx.lineTo(x0 + 11.5, 8); ctx.stroke();
    }
    ctx.strokeStyle = '#c9cfdc'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, -16); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -19, 6, 0.2, Math.PI - 0.2); ctx.stroke();
  },
  ringed(d) {
    const r = 42, col = 'hsl(' + d.hue + ',45%,55%)', dark = 'hsl(' + d.hue + ',45%,22%)';
    ctx.rotate(-d.rot + 0.35);
    ctx.strokeStyle = 'hsla(' + (d.hue + 30) + ',50%,75%,0.7)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.9, r * 0.45, 0, Math.PI, 6.283); ctx.stroke();
    const g = ctx.createRadialGradient(-r * 0.4, -r * 0.4, r * 0.1, 0, 0, r);
    g.addColorStop(0, col); g.addColorStop(1, dark);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.9, r * 0.45, 0, 0, Math.PI); ctx.stroke();
  },
  asteroid(d) {
    ctx.fillStyle = '#6b6560'; ctx.beginPath();
    d.seed.forEach((k, i) => { const a = i / d.seed.length * 6.283; ctx.lineTo(Math.cos(a) * 16 * k, Math.sin(a) * 16 * k); });
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4a4541';
    ctx.beginPath(); ctx.arc(4, -3, 3.5, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(-5, 5, 2.5, 0, 6.283); ctx.fill();
  },
};

// Red giant: a big, dim red star with a slowly boiling surface. Motion stops with Reduced Motion.
function drawSun(h) {
  const r = h.core, t = reduceMotion() ? 0 : h.t, x = h.x, y = h.y;
  let g = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 2.6);
  g.addColorStop(0, 'rgba(255,80,40,' + (0.35 + 0.05 * Math.sin(t * 1.2)) + ')'); g.addColorStop(1, 'rgba(255,80,40,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, 6.283); ctx.fill();
  g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.05, x, y, r);
  g.addColorStop(0, '#ffb38a'); g.addColorStop(0.55, '#ff6a3a'); g.addColorStop(1, '#b8240f');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.clip();
  ctx.fillStyle = 'rgba(120,10,0,0.25)';
  for (let i = 0; i < 7; i++) {                     // dark convection cells drifting
    const a = i * 0.9 + t * 0.3;
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.5, y + Math.sin(a * 1.2) * r * 0.5, r * (0.22 + 0.05 * Math.sin(t + i)), 0, 6.283); ctx.fill();
  }
  ctx.restore();
}

// Star eater: streaks of starlight spiral in, stretching and speeding up as they fall.
// Motion stops with Reduced Motion.
function drawHole(h) {
  const r = h.core, t = reduceMotion() ? 0 : h.t, x = h.x, y = h.y;
  const g = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 3.4);
  g.addColorStop(0, 'rgba(120,100,200,0.32)'); g.addColorStop(1, 'rgba(120,100,200,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.4, 0, 6.283); ctx.fill();
  ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const f = ((i / 16) + t * 0.15) % 1, d = r * (3.2 - f * 2.15), a = i * 2.4 + t * (0.5 + f * 2), len = 0.15 + f * 0.6;
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.3 + f * 0.6) + ')';
    ctx.beginPath(); ctx.arc(x, y, d, a, a + len); ctx.stroke();
  }
  ctx.lineCap = 'butt';
  ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(200,180,255,0.85)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(x, y, r + 1, 0, 6.283); ctx.stroke();
}

function drawHazard(h) {
  // gravity field outline
  ctx.setLineDash([3, 9]); ctx.lineWidth = 1;
  ctx.strokeStyle = h.type === 'hole' ? 'rgba(185,140,255,0.18)' : 'rgba(255,170,60,0.16)';
  ctx.beginPath(); ctx.arc(h.x, h.y, h.reach, 0, 6.283); ctx.stroke();
  ctx.setLineDash([]);
  if (h.type === 'sun') drawSun(h);
  else drawHole(h);
}

function drawWorld() {
  ctx.save();
  ctx.translate(0, -camY);
  for (const h of hazards) drawHazard(h);
  for (const s of stars) if (!s.got) drawStar(s.x, s.y, 10 * (1 + (reduceMotion() ? 0 : Math.sin(time * 5 + s.t) * 0.15)), '#ffe066');

  // tutorial aim line: green when a launch now would reach the next planet
  if (inTutorial() && player.state === 'orbit') {
    const [tx, ty] = tangent();
    const next = planets.find(q => q.idx === player.planet.idx + 1);
    let good = false;
    if (next) { const dx = next.x - player.x, dy = next.y - player.y; good = dx * tx + dy * ty > 0 && Math.abs(dx * ty - dy * tx) < next.orbit * 0.7; }
    ctx.setLineDash([6, 8]); ctx.lineWidth = 3;
    ctx.strokeStyle = good ? '#7cf0a0' : 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.moveTo(player.x, player.y); ctx.lineTo(player.x + tx * 150, player.y + ty * 150); ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const p of planets) {
    if (p.dead) continue;
    const active = player.planet === p && player.state === 'orbit' && (state === 'play' || state === 'paused');
    ctx.setLineDash([4, 7]);
    ctx.strokeStyle = active ? 'rgba(255,255,255,0.35)' : 'rgba(180,200,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.orbit, 0, 6.283); ctx.stroke();
    ctx.setLineDash([]);
    const f = Math.max(0, p.life / p.maxLife);
    if (active) {
      ctx.strokeStyle = f < 0.35 ? '#ff5d5d' : 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 8, -Math.PI / 2, -Math.PI / 2 + 6.283 * f); ctx.stroke();
    }
    const wob = active && f < 0.35 && !reduceMotion() ? Math.sin(time * 40) * 1.5 : 0;
    const rr = p.r * (1 + p.pulse * 0.15);
    const pg = ctx.createRadialGradient(p.x - rr * 0.35 + wob, p.y - rr * 0.35, rr * 0.1, p.x, p.y, rr);
    pg.addColorStop(0, p.col[0]); pg.addColorStop(1, p.col[1]);
    ctx.fillStyle = pg; ctx.shadowColor = p.col[0]; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(p.x + wob, p.y, rr, 0, 6.283); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    ctx.beginPath(); ctx.arc(p.x + rr * 0.3 + wob, p.y + rr * 0.2, rr * 0.22, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(p.x - rr * 0.25 + wob, p.y + rr * 0.45, rr * 0.12, 0, 6.283); ctx.fill();
  }

  if (state !== 'over' && !(state === 'ad' && player.state === 'fly')) {
    const tr = equippedTrail();
    for (let i = 0; i < trail.length; i++) {
      const t = trail[i], a = i / trail.length;
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = trailColor(tr, i);
      ctx.beginPath(); ctx.arc(t.x, t.y, 6 * a, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = tr.glow; ctx.shadowBlur = 20; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(player.x, player.y, 8, 0, 6.283); ctx.fill();
    ctx.shadowBlur = 0;
    if (shieldT > 0) {                             // shield bubble; blinks in its last 3 seconds
      const a = shieldT > 3 || reduceMotion() ? 0.85 : (Math.sin(time * 14) > 0 ? 0.85 : 0.25);
      ctx.strokeStyle = 'rgba(127,212,255,' + a + ')'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(player.x, player.y, 15, 0, 6.283); ctx.stroke();
      ctx.fillStyle = 'rgba(127,212,255,' + a * 0.15 + ')'; ctx.fill();
      ctx.strokeStyle = 'rgba(127,212,255,0.9)'; ctx.lineWidth = 2;  // time left
      ctx.beginPath(); ctx.arc(player.x, player.y, 19, -Math.PI / 2, -Math.PI / 2 + 6.283 * shieldT / SHIELD_TIME); ctx.stroke();
    }
  }
  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.max); ctx.fillStyle = pt.col;
    ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// Loading screen: title, the icon's planet with a comet circling it as a spinner, and the loading text.
function drawLoading() {
  const cx = W / 2, cy = H * 0.47, R = 26, OR = 52, a = time * 2.6;
  ctx.textAlign = 'center';
  text('ORBIT HOP', cx, H * 0.19, 52, 900, '#fff', true);   // same spot as the menu title
  let g = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.8);
  g.addColorStop(0, 'rgba(90,170,255,0.35)'); g.addColorStop(1, 'rgba(90,170,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.8, 0, 6.283); ctx.fill();
  g = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.1, cx, cy, R);
  g.addColorStop(0, '#a6ddff'); g.addColorStop(0.55, '#3f7fe0'); g.addColorStop(1, '#16348a');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.fill();
  ctx.setLineDash([4, 7]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(127,227,255,0.45)';
  ctx.beginPath(); ctx.arc(cx, cy, OR, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
  ctx.lineCap = 'round';
  for (let i = 0; i < 24; i++) {                  // fading trail behind the comet
    const f = i / 24, b = a - f * 1.6;
    ctx.strokeStyle = 'rgba(127,227,255,' + 0.7 * (1 - f) + ')'; ctx.lineWidth = 7 * (1 - f * 0.8);
    ctx.beginPath(); ctx.arc(cx, cy, OR, b - 0.08, b); ctx.stroke();
  }
  ctx.lineCap = 'butt';
  const kx = cx + Math.cos(a) * OR, ky = cy + Math.sin(a) * OR;
  ctx.shadowColor = '#7fe3ff'; ctx.shadowBlur = 20; ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(kx, ky, 7, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
  text(T.loading, cx, H * 0.6, 18, 600, 'rgba(255,255,255,0.7)');
}

function drawUI() {
  ctx.textAlign = 'center';
  if (state === 'loading') { drawLoading(); return; }

  if (state === 'menu') {
    text('ORBIT HOP', W / 2, H * 0.19, 52, 900, '#fff', true);
    text(T.best + '  ' + settings.best, W / 2, H * 0.25, 18, 700, 'rgba(255,255,255,0.7)');
    balance(20, 44);
    button('shop', T.shop, W - 68, 40, 108, 44);
    button('play', T.play, W / 2, H * 0.8, 220, 60, 'primary');
    if (settings.boosts > 0)
      button('boost', (settings.useBoost ? T.shieldOn : T.shieldOff).replace('{n}', settings.boosts), W / 2, H * 0.725, 230, 40, settings.useBoost ? 'shield' : undefined);
    text(T.how1, W / 2, H * 0.875, 15, 500, 'rgba(255,255,255,0.8)', false, W - 40);
    text(T.how2, W / 2, H * 0.875 + 21, 15, 500, 'rgba(255,255,255,0.8)', false, W - 40);
    settingsRow(H - 36);
    return;
  }

  if (state === 'play' || state === 'paused') {
    text(String(score), W / 2, 74, 56, 900, '#fff', true);
    if (state === 'play') {                       // pause button (44px target)
      buttons.push({ id: 'pause', x: 12, y: 18, w: 48, h: 48 });
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; rrect(12, 18, 48, 48, 24); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(28, 32, 5, 20); ctx.fillRect(39, 32, 5, 20);
    }
    if (shieldMsgT > 0) {
      ctx.globalAlpha = Math.min(1, shieldMsgT);
      text(T.shieldSaved, W / 2, 140, 18, 800, '#7fd4ff', false, W - 30);
      ctx.globalAlpha = 1;
    }
    if (runCoins > 0) {
      drawStar(W - 58, 38, 7, '#ffe066');
      ctx.textAlign = 'left'; text('+' + runCoins, W - 46, 44, 17, 800, '#ffe066'); ctx.textAlign = 'center';
    }
    if (hazardHint > 0 && state === 'play') {
      ctx.globalAlpha = Math.min(1, hazardHint);
      text(T.gravity, W / 2, 112, 17, 700, '#ffcf70', false, W - 30);
      ctx.globalAlpha = 1;
    }
    if (inTutorial() && state === 'play') {
      text(T.tut1, W / 2, H * 0.9, 17, 700, '#7cf0a0', false, W - 30);
      text(T.tut2, W / 2, H * 0.9 + 24, 14, 500, 'rgba(255,255,255,0.7)', false, W - 30);
    }
  }

  if (state === 'paused') {
    dim(0.6);
    text(T.paused, W / 2, H * 0.3, 40, 900, '#fff', true);
    button('resume', T.resume, W / 2, H * 0.42, 240, 58, 'primary');
    button('restart', T.restart, W / 2, H * 0.52, 240, 48);
    button('menu', T.menu, W / 2, H * 0.6, 240, 48);
    settingsRow(H * 0.74);
  }

  if (state === 'over') {
    dim(0.55);
    text(overReason, W / 2, H * 0.24, 26, 800, '#ff8f8f', false, W - 30);
    text(String(score), W / 2, H * 0.37, 96, 900, '#fff', true);
    if (newBest) text(T.newBest, W / 2, H * 0.44, 24, 800, '#ffe066');
    else text(T.best + '  ' + settings.best, W / 2, H * 0.44, 20, 700, 'rgba(255,255,255,0.7)');
    if (earnedThisRun > 0) text(T.earned.replace('{n}', earnedThisRun), W / 2, H * 0.49, 17, 700, '#ffe066');
    balance(20, 44);
    if (time - overAt > 0.6) {
      let y = H * 0.555;
      if (Platform.adsAvailable && !revivedAd) { button('revive', T.revive, W / 2, y, 280, 50, 'ad'); y += 60; }
      if (!revivedCoin) { button('coinrevive', T.reviveCoins.replace('{n}', REVIVE_COST), W / 2, y, 280, 50, settings.coins >= REVIVE_COST ? 'coin' : 'coinoff'); y += 60; }
      button('again', T.again, W / 2, y + 4, 240, 56, 'primary');
      button('menu', T.menu, W / 2, y + 66, 240, 44);
    }
    if (adMsg) text(adMsg, W / 2, H * 0.92, 15, 600, 'rgba(255,255,255,0.75)', false, W - 30);
  }

  if (state === 'shop') drawShop();

  if (state === 'ad') { dim(0.7); text(T.wait, W / 2, H / 2, 22, 700, '#fff'); }
}

function balance(x, y) {
  drawStar(x + 8, y - 6, 9, '#ffe066');
  ctx.textAlign = 'left'; text(String(settings.coins), x + 24, y, 19, 800, '#ffe066'); ctx.textAlign = 'center';
}

function drawShop() {
  dim(0.88);
  text(T.shop, W / 2, 84, 36, 900, '#fff', true);
  ctx.font = font(19, 800);
  const bw = ctx.measureText(String(settings.coins)).width + 24;
  balance(W / 2 - bw / 2 - 4, 124);
  TRAILS.forEach((it, i) => {
    const x = 24, w = W - 48, h = 58, y = 146 + i * 66;
    const owned = settings.unlocked.includes(it.id), on = settings.equipped === it.id;
    buttons.push({ id: 'item:' + it.id, x, y, w, h });
    rrect(x, y, w, h, 16);
    ctx.fillStyle = on ? 'rgba(124,240,160,0.12)' : 'rgba(255,255,255,0.06)'; ctx.fill();
    ctx.strokeStyle = on ? '#7cf0a0' : 'rgba(255,255,255,0.2)'; ctx.lineWidth = 1.5; ctx.stroke();
    for (let k = 0; k < 8; k++) {                 // trail preview
      ctx.globalAlpha = (k + 1) / 8 * 0.6; ctx.fillStyle = trailColor(it, k);
      ctx.beginPath(); ctx.arc(x + 22 + k * 7, y + h / 2, 2 + k * 0.5, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = it.glow; ctx.shadowBlur = 14; ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x + 82, y + h / 2, 7, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
    text(T['n_' + it.id], x + 104, y + h / 2 + 7, 19, 700, '#fff', false, 150);
    ctx.textAlign = 'right';
    if (on) text(T.equipped, x + w - 18, y + h / 2 + 6, 16, 800, '#7cf0a0', false, 120);
    else if (owned) text(T.equip, x + w - 18, y + h / 2 + 6, 16, 700, '#fff', false, 120);
    else {
      const afford = settings.coins >= it.price, c = afford ? '#ffe066' : 'rgba(255,224,102,0.45)';
      text(String(it.price), x + w - 18, y + h / 2 + 7, 19, 800, c);
      drawStar(x + w - 30 - ctx.measureText(String(it.price)).width, y + h / 2, 8, c);
    }
    ctx.textAlign = 'center';
  });
  {                                                // Shield boost row
    const x = 24, w = W - 48, h = 66, y = 146 + TRAILS.length * 66 + 10;
    buttons.push({ id: 'item:shield', x, y, w, h });
    rrect(x, y, w, h, 16);
    ctx.fillStyle = 'rgba(127,212,255,0.08)'; ctx.fill();
    ctx.strokeStyle = 'rgba(127,212,255,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + 50, y + h / 2, 6, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x + 50, y + h / 2, 14, 0, 6.283); ctx.stroke();
    ctx.textAlign = 'left';
    text(T.n_shield + '  ×' + settings.boosts, x + 104, y + 28, 19, 700, '#fff', false, 150);
    text(T.shieldDesc, x + 104, y + 49, 12, 500, 'rgba(255,255,255,0.65)', false, 170);
    ctx.textAlign = 'right';
    const afford = settings.coins >= SHIELD_COST && settings.boosts < SHIELD_MAX, c = afford ? '#ffe066' : 'rgba(255,224,102,0.45)';
    text(String(SHIELD_COST), x + w - 18, y + h / 2 + 7, 19, 800, c);
    drawStar(x + w - 30 - ctx.measureText(String(SHIELD_COST)).width, y + h / 2, 8, c);
    ctx.textAlign = 'center';
  }
  if (Platform.adsAvailable) button('adstardust', T.adStardust.replace('{n}', AD_STARDUST), W / 2, 590, 280, 44, 'ad');
  if (shopMsg) text(shopMsg, W / 2, 636, 16, 700, shopMsgGood ? '#7cf0a0' : '#ff8f8f', false, W - 30);
  button('close', T.close, W / 2, H - 70, 220, 54, 'primary');
}

function draw() {
  buttons = [];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#000';                       // deep space
  ctx.fillRect(0, 0, CW, CH);
  const px = Math.max(1, scale);
  for (const s of bgStars) {
    const y = ((s.y * CH - camY * s.z * 0.15 * scale) % CH + CH) % CH;
    const tw = reduceMotion() ? 1 : 0.75 + Math.sin(time * (1 + s.z * 2) + s.x * 50) * 0.25;
    ctx.globalAlpha = (0.2 + s.z * 0.6) * tw; ctx.fillStyle = s.col;
    ctx.fillRect(s.x * CW, y, s.z * 2 * px, s.z * 2 * px);
  }
  ctx.globalAlpha = 1;
  const sx = shake > 0 ? (Math.random() - 0.5) * 12 * shake : 0;
  const sy = shake > 0 ? (Math.random() - 0.5) * 12 * shake : 0;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (offX + sx), dpr * (offY + sy));
  if (offX > 4) {
    ctx.strokeStyle = 'rgba(140,160,255,0.12)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -offY / scale); ctx.lineTo(0, H + offY / scale);
    ctx.moveTo(W, -offY / scale); ctx.lineTo(W, H + offY / scale); ctx.stroke();
  }
  if (state !== 'loading') { drawDecor(); drawWorld(); }
  drawUI();
  if (loadFade > 0) {                           // fade the loading screen out over the menu
    ctx.globalAlpha = loadFade; ctx.fillStyle = '#000';
    ctx.fillRect(-offX / scale, -offY / scale, W + 2 * offX / scale, H + 2 * offY / scale);
    drawLoading(); ctx.globalAlpha = 1;
  }
}

// ---------- Input (InputManager: touch, mouse, keyboard) ----------
function handle(id) {
  Snd.click();
  switch (id) {
    case 'play': case 'restart': startRun(); break;
    case 'pause': state = 'paused'; break;
    case 'resume': state = 'play'; break;
    case 'menu': toMenu(); break;
    case 'again': playAgain(); break;
    case 'revive': tryRevive(); break;
    case 'coinrevive': coinRevive(); break;
    case 'adstardust': adForStardust(); break;
    case 'boost': settings.useBoost = !settings.useBoost; Save.save(); break;
    case 'shop': shopMsg = ''; shopMsgGood = false; state = 'shop'; break;
    case 'close': state = 'menu'; break;
    default: if (id.startsWith('item:')) shopTap(id.slice(5)); break;
    case 'music': settings.music = !settings.music; Snd.setMusic(settings.music); Save.save(); break;
    case 'sfx': settings.sfx = !settings.sfx; Snd.setSfx(settings.sfx); Save.save(); break;
    case 'motion': settings.reduceMotion = !reduceMotion(); Save.save(); break;
  }
}
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (platformPaused || state === 'loading' || state === 'ad') return;
  Snd.init();
  const lx = (e.clientX - offX) / scale, ly = (e.clientY - offY) / scale;
  for (let i = buttons.length - 1; i >= 0; i--) {
    const b = buttons[i];
    if (lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h) { handle(b.id); return; }
  }
  if (state === 'play' && player.state === 'orbit') launch();
}, { passive: false });
window.addEventListener('keydown', e => {
  if (platformPaused || e.repeat || state === 'loading' || state === 'ad') return;
  const go = e.code === 'Space' || e.code === 'Enter';
  const esc = e.code === 'Escape' || e.code === 'KeyP';
  if (!go && !esc) return;
  e.preventDefault(); Snd.init();
  if (esc) { if (state === 'play') state = 'paused'; else if (state === 'paused') state = 'play'; else if (state === 'shop') state = 'menu'; return; }
  if (state === 'menu') startRun();
  else if (state === 'play' && player.state === 'orbit') launch();
  else if (state === 'paused') state = 'play';
  else if (state === 'over' && time - overAt > 0.6) playAgain();
});

// ---------- Loop + platform pause/resume ----------
let last = 0, raf = 0;
function frame(ts) {
  const dt = Math.min(0.033, (ts - last) / 1000 || 0);
  last = ts;
  update(dt); draw();
  raf = requestAnimationFrame(frame);
}
function startLoop() { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); }
Platform.onPause(() => {
  platformPaused = true;
  if (state === 'play') state = 'paused';     // player resumes deliberately afterwards
  draw();
  cancelAnimationFrame(raf);
  Snd.suspend();
  Save.save();
});
Platform.onResume(() => { platformPaused = false; Snd.resume(); startLoop(); });
// Android back button: step back one screen; on the main menu it closes the app.
Platform.onBack(() => {
  if (platformPaused || state === 'loading' || state === 'ad') return true;
  if (state === 'play') { state = 'paused'; return true; }
  if (state === 'paused') { state = 'play'; return true; }
  if (state === 'shop') { state = 'menu'; return true; }
  if (state === 'over') { toMenu(); return true; }
  return false;
});

// Read-only state for the local test harness (dev/sdk-stub.html); never present on YouTube.
if (window.ytStub) window.ytStub.game = () => ({ state, score, revivedAd, revivedCoin, runCoins, coins: settings.coins, unlocked: settings.unlocked, equipped: settings.equipped, earnedThisRun, boosts: settings.boosts, useBoost: settings.useBoost, shieldT, runsSinceAd, tutorialDone: settings.tutorialDone, player: player.state,
  overReason, decor: decor.map(d => d.type), hazards: hazards.map(h => h.type), world: { player, planets, hazards } });

// ---------- Boot ----------
(async function boot() {
  resetWorld();
  initDecor();
  draw();                                       // loading frame
  Platform.firstFrameReady();
  startLoop();
  try { const lang = String(await Platform.getLanguage() || 'en').toLowerCase().split('-')[0]; T = Object.prototype.hasOwnProperty.call(I18N, lang) ? I18N[lang] : I18N.en; } catch (e) {}
  await Save.load();
  if (settings.reduceMotion === null) settings.reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  Snd.setMusic(settings.music); Snd.setSfx(settings.sfx);
  toMenu();
  if (!reduceMotion()) loadFade = 1;
  Platform.gameReady();
})();
})();
