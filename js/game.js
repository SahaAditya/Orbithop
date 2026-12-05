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
let score = 0, newBest = false, overReason = '', overAt = 0, adMsg = '';
let revived = false, runsSinceAd = 0, tutorialHops = 0;
let planets = [], stars = [], particles = [], trail = [], buttons = [];
let player = null, camY = 0, time = 0, shake = 0, platformPaused = false;
const PALETTE = [['#ff7a59', '#b83a1e'], ['#5ad1ff', '#1d6fa8'], ['#b98cff', '#5b34b0'], ['#7cf0a0', '#2a9a5a'], ['#ffd45a', '#c08a10'], ['#ff6fb5', '#a8286a']];
const bgStars = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() * 0.8 + 0.2 }));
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
}
function resetWorld() {
  planets = [makePlanet(W / 2, H * 0.72, 0)];
  stars = []; particles = []; trail = [];
  for (let i = 0; i < 5; i++) spawnNext();
  score = 0; newBest = false; revived = false; adMsg = ''; tutorialHops = 0;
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
function startRun() { resetWorld(); state = 'play'; }

function gameOver(reason) {
  if (state !== 'play') return;
  state = 'over'; overReason = reason; overAt = time; adMsg = '';
  if (!reduceMotion()) shake = 0.4;
  Snd.die();
  burst(player.x, player.y, '#ff6b6b', 40, 260);
  if (score > settings.best) { settings.best = score; newBest = true; Save.save(); }
  Platform.sendScore(score);
  runsSinceAd++;
}

async function playAgain() {
  // Interstitial only at a natural break, at most every third run, never blocking play.
  if (Platform.adsAvailable && runsSinceAd >= 3) {
    state = 'ad'; runsSinceAd = 0;
    await Promise.race([Platform.interstitial(), new Promise(r => setTimeout(r, 15000))]);
  }
  startRun();
}

async function tryRevive() {
  if (revived || !Platform.adsAvailable) return;
  state = 'ad';
  const ok = await Platform.rewarded('revive');   // RewardManager: grant only on confirmed completion
  if (!ok) { state = 'over'; overAt = time - 1; adMsg = T.noAd; return; }
  revived = true;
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

function toMenu() { resetWorld(); camY = planets[0].y - H * 0.62; state = 'menu'; }   // keep the demo orbit clear of the menu buttons

// ---------- Update ----------
function update(dt) {
  time += dt;
  Snd.update(state === 'menu' || state === 'play' || state === 'over');
  if (state === 'paused' || state === 'ad') return;   // simulation frozen

  for (const p of planets) {
    if (p.amp) p.x = p.baseX + Math.sin(time * p.spd + p.ph) * p.amp;
    p.pulse = Math.max(0, p.pulse - dt * 2.5);
  }
  for (const pt of particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vx *= 0.96; pt.vy *= 0.96; pt.life -= dt; }
  particles = particles.filter(p => p.life > 0);
  shake = Math.max(0, shake - dt);

  if (state === 'menu' || state === 'loading') {
    player.ang += orbitSpeed() * dt * player.dir; placeOnOrbit();
    return;
  }
  if (state !== 'play') return;

  if (player.state === 'orbit') {
    const p = player.planet;
    player.ang += orbitSpeed() * dt * player.dir;
    placeOnOrbit();
    if (!inTutorial()) p.life -= dt;              // planets don't collapse during the tutorial
    if (p.life <= 0) { p.dead = true; burst(p.x, p.y, p.col[0], 50, 220); gameOver(T.collapsed); }
  } else {
    player.flyT += dt;
    player.x += player.vx * dt; player.y += player.vy * dt;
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
      if (dx * dx + dy * dy < 22 * 22) { s.got = true; score += 1; Snd.star(); burst(s.x, s.y, '#ffe680', 16, 160); }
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

function drawWorld() {
  ctx.save();
  ctx.translate(0, -camY);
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
    for (let i = 0; i < trail.length; i++) {
      const t = trail[i], a = i / trail.length;
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = '#9fe8ff';
      ctx.beginPath(); ctx.arc(t.x, t.y, 6 * a, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = '#bff3ff'; ctx.shadowBlur = 20; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(player.x, player.y, 8, 0, 6.283); ctx.fill();
    ctx.shadowBlur = 0;
  }
  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.max); ctx.fillStyle = pt.col;
    ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawUI() {
  ctx.textAlign = 'center';
  if (state === 'loading') { text(T.loading, W / 2, H / 2, 22, 600); return; }

  if (state === 'menu') {
    text('ORBIT HOP', W / 2, H * 0.19, 52, 900, '#fff', true);
    text(T.best + '  ' + settings.best, W / 2, H * 0.25, 18, 700, 'rgba(255,255,255,0.7)');
    button('play', T.play, W / 2, H * 0.8, 220, 60, 'primary');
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
    if (time - overAt > 0.6) {
      let y = H * 0.56;
      if (Platform.adsAvailable && !revived) { button('revive', T.revive, W / 2, y, 280, 52, 'ad'); y += 70; }
      button('again', T.again, W / 2, y, 240, 58, 'primary');
      button('menu', T.menu, W / 2, y + 66, 240, 46);
    }
    if (adMsg) text(adMsg, W / 2, H * 0.92, 15, 600, 'rgba(255,255,255,0.75)', false, W - 30);
  }

  if (state === 'ad') { dim(0.7); text(T.wait, W / 2, H / 2, 22, 700, '#fff'); }
}

function draw() {
  buttons = [];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, CH);
  g.addColorStop(0, '#0b1030'); g.addColorStop(1, '#170a2c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
  const px = Math.max(1, scale);
  for (const s of bgStars) {
    const y = ((s.y * CH - camY * s.z * 0.15 * scale) % CH + CH) % CH;
    ctx.globalAlpha = 0.25 + s.z * 0.6; ctx.fillStyle = '#cfd8ff';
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
  drawWorld();
  drawUI();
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
  if (esc) { if (state === 'play') state = 'paused'; else if (state === 'paused') state = 'play'; return; }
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

// Read-only state for the local test harness (dev/sdk-stub.html); never present on YouTube.
if (window.ytStub) window.ytStub.game = () => ({ state, score, revived, runsSinceAd, tutorialDone: settings.tutorialDone, player: player.state });

// ---------- Boot ----------
(async function boot() {
  resetWorld();
  draw();                                       // loading frame
  Platform.firstFrameReady();
  startLoop();
  try { const lang = String(await Platform.getLanguage() || 'en').toLowerCase().split('-')[0]; T = I18N[lang] || I18N.en; } catch (e) {}
  await Save.load();
  if (settings.reduceMotion === null) settings.reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  Snd.setMusic(settings.music); Snd.setSfx(settings.sfx);
  toMenu();
  Platform.gameReady();
})();
})();
