// Sulfur Bay Kart GP — The Ember Cup
// A pseudo-3D kart racer in one canvas: a three-race cup on a volcanic sunset coast,
// a pine ridge at dawn and a lantern-lit dune circuit at night. Seven rival drivers
// (Captain Vex, the cup champion, among them) race with real item play: Ember Boost,
// Aegis Shell, homing Seeker Spark and Tar Slick. Drift to charge a boost, grab the
// star boxes, mind the centrifugal push in the fast corners, and cross the finish
// first. Every pixel and every sound is procedural — no assets, no network.
//
// Controls: ↑/W accelerate · ←→/AD or mouse steer · ↓/S brake/reverse ·
// SHIFT drift (release for boost) · SPACE/E or click use item · P pause · M mute.

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const AUTO = params.get('auto') === '1';
const TIME_SCALE = Math.max(1, Math.min(10, Number(params.get('ts') || 1)));

const SEG = 200;                 // world length of one road segment
const RUMBLE = 3;                // segments per rumble-strip band
const ROAD_W = 2100;             // road half-width in world units
const CAM_H = 1150;              // camera height
const CAM_DEPTH = 0.84;          // 1 / tan(field-of-view / 2)
const PLAYER_Z = CAM_H * CAM_DEPTH;
const DRAW_DIST = 96;            // segments drawn ahead
const MAX_SPEED = SEG * 58;      // 11 600 world units per second
const CENTRIFUGAL = 0.31;
const LAPS = 3;
const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
const overlap = (x1, w1, x2, w2, p = 1) => {
  const h1 = (w1 * p) / 2, h2 = (w2 * p) / 2;
  return !(x1 + h1 < x2 - h2 || x1 - h1 > x2 + h2);
};
function seeded(seed) { // deterministic rng so tracks and shots never change
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const fmtTime = (t) => {
  if (!isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');

// --------------------------------------------------------------------- themes
const THEMES = [
  {
    name: 'Sulfur Bay', sub: 'Race 1 · Volcano coast at sunset', seed: 1103,
    sky: ['#2a0f4d', '#7a1e5e', '#d94f30', '#ff9a3d', '#ffd98a'],
    sun: '#fff3c4', sunY: 0.52, sea: '#14666b', seaHi: '#ffb36b',
    far: '#4a1e52', mid: '#6e2a4a', near: '#3d2b3f',
    ground: ['#8a6a35', '#7d5f2f'], groundFar: '#5e4630',
    road: ['#5b4a52', '#54434c'], rumble: ['#f3e2c2', '#c63b2e'], lane: '#ffe9b8',
    fog: 'rgba(255,150,80,', sprite: 'palm', accent: '#ffb03a', volcano: true,
  },
  {
    name: 'Pinefall Ridge', sub: 'Race 2 · Dawn over the pine ridge', seed: 2207,
    sky: ['#1d2a5e', '#4a4a8a', '#b45a7a', '#f29a6b', '#ffe3ae'],
    sun: '#fff7d6', sunY: 0.46, sea: '#3a5a7a', seaHi: '#ffd9a0',
    far: '#2c3a66', mid: '#33456b', near: '#22382f',
    ground: ['#3f6b3a', '#386233'], groundFar: '#2c4a33',
    road: ['#4c4c58', '#454552'], rumble: ['#e8e4d8', '#2e7d6b'], lane: '#fff2cf',
    fog: 'rgba(242,170,140,', sprite: 'pine', accent: '#7fe0b2', volcano: false,
  },
  {
    name: 'Lantern Dunes', sub: 'Race 3 · The night final', seed: 3313,
    sky: ['#050818', '#101638', '#25255e', '#4a2a6e', '#7a3a63'],
    sun: '#f4f0ff', sunY: 0.30, sea: '#12264d', seaHi: '#8fb7ff',
    far: '#1a1c44', mid: '#2a2150', near: '#1c1838',
    ground: ['#4a3560', '#42304f'], groundFar: '#2c2144',
    road: ['#3a3a52', '#34344a'], rumble: ['#f2c14e', '#1f7a8c'], lane: '#ffe9a8',
    fog: 'rgba(90,80,180,', sprite: 'lantern', accent: '#ffd166', volcano: false, night: true,
  },
];

// Track shapes: [enter, hold, leave, curve, climb] section recipes, eased joins.
const TRACK_RECIPES = [
  [[22, 22, 22, 0, 0], [18, 18, 18, 2, 6], [16, 16, 16, -3, 10], [14, 14, 14, 4, -4],
   [20, 20, 20, 1, 14], [14, 14, 14, -5, 2], [18, 18, 18, 3, -12], [16, 16, 16, -2, -8],
   [22, 22, 22, 0, -8]],
  [[20, 20, 20, 0, 4], [16, 16, 16, -4, 16], [14, 14, 14, 5, 8], [18, 18, 18, -2, -10],
   [14, 14, 14, 6, 12], [16, 16, 16, -6, -6], [20, 20, 20, 2, -18], [18, 18, 18, -3, -6],
   [20, 20, 20, 0, 0]],
  [[22, 22, 22, 0, 0], [16, 16, 16, 3, 8], [14, 14, 14, -5, 4], [18, 18, 18, 5, -6],
   [14, 14, 14, -4, 12], [20, 20, 20, 1, -14], [16, 16, 16, 6, 2], [18, 18, 18, -3, -6],
   [20, 20, 20, 0, 0]],
];

function buildTrack(themeIndex) {
  const theme = THEMES[themeIndex];
  const rng = seeded(theme.seed);
  const segments = [];
  let y = 0;
  const lastY = () => (segments.length ? segments[segments.length - 1].p2.y : 0);
  const addSegment = (curve, y2) => {
    const n = segments.length;
    segments.push({
      index: n, curve,
      p1: { y: lastY(), world: null, camera: null, screen: null },
      p2: { y: y2, world: null, camera: null, screen: null },
      sprites: [], boxes: [], clip: 0, fog: 0, looped: false,
    });
  };
  const addRoad = (enter, hold, leave, curve, climb) => {
    const startY = lastY(), endY = startY + climb * SEG;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
    y = endY;
  };
  for (const [e, h, l, c, cl] of TRACK_RECIPES[themeIndex]) addRoad(e, h, l, c, cl);
  // Ease the whole circuit back to start height so the loop joins cleanly.
  const drift = lastY();
  segments.forEach((s, i) => {
    const fix = (drift * i) / segments.length;
    s.p1.y -= fix; s.p2.y -= (drift * (i + 1)) / segments.length;
  });
  segments.forEach((s) => { s.p1.world = { z: s.index * SEG }; s.p2.world = { z: (s.index + 1) * SEG }; });

  // Roadside dressing: palms / pines / lanterns, rocks, chevron signs on corners,
  // grandstands and checkered flags around the start, the start gantry itself.
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (i > 6 && i % 2 === 0 && rng() < 0.82) {
      s.sprites.push({ type: theme.sprite, offset: -(1.7 + rng() * 2.6), scale: 0.85 + rng() * 0.7, seed: rng() });
    }
    if (i > 6 && i % 2 === 1 && rng() < 0.82) {
      s.sprites.push({ type: theme.sprite, offset: 1.7 + rng() * 2.6, scale: 0.85 + rng() * 0.7, seed: rng() });
    }
    if (i % 17 === 8) s.sprites.push({ type: 'rock', offset: (rng() < 0.5 ? -1 : 1) * (2.2 + rng() * 1.6), scale: 0.5 + rng() * 0.6, seed: rng() });
    if (Math.abs(s.curve) >= 3.4 && i % 6 === 0) {
      s.sprites.push({ type: 'chevron', offset: (s.curve > 0 ? -1.45 : 1.45), scale: 1, seed: s.curve > 0 ? 1 : -1 });
    }
    if (i % 9 === 4) s.sprites.push({ type: 'flag', offset: -1.55, scale: 1, seed: rng() });
    if (i % 9 === 0 && i > 0) s.sprites.push({ type: 'flag', offset: 1.55, scale: 1, seed: rng() });
  }
  const N = segments.length;
  segments[16].sprites.push({ type: 'gantry', offset: 0, scale: 1, seed: 0 });
  for (const i of [N - 8, N - 4, 6, 10, 14]) {
    segments[i % N].sprites.push({ type: 'stand', offset: -5.4, scale: 1.15, seed: i });
    segments[(i + 2) % N].sprites.push({ type: 'stand', offset: 5.4, scale: 1.15, seed: i + 40 });
  }
  // Star item boxes in rows of three, spread around the lap.
  const boxRows = [];
  for (let i = 38; i < N - 10; i += 42) boxRows.push(i);
  for (const i of boxRows) {
    for (const lane of [-0.55, 0, 0.55]) segments[i].boxes.push({ lane, takenAt: -99 });
  }
  // Minimap outline: integrate heading from curvature once, normalise to a box.
  const outline = [];
  let hx = 0, hy = 0, heading = -Math.PI / 2;
  for (const s of segments) {
    outline.push([hx, hy]);
    heading += s.curve * 0.019;
    hx += Math.cos(heading); hy += Math.sin(heading);
  }
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const [px, py] of outline) { minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py); }
  const mapPts = outline.map(([px, py]) => [(px - minX) / (maxX - minX || 1), (py - minY) / (maxY - minY || 1)]);
  return { segments, length: N * SEG, mapPts };
}

// --------------------------------------------------------------------- racers
const RIVAL_DEFS = [
  { name: 'Captain Vex', color: '#c81e3a', suit: '#1c1c26', helmet: '#f2c14e', skill: 0.968, boss: true },
  { name: 'Mira Solace', color: '#7a3fd1', suit: '#2a1a4a', helmet: '#e8e4ff', skill: 0.954 },
  { name: 'Juno Park', color: '#1f9d8c', suit: '#0f3d3a', helmet: '#ffd166', skill: 0.948 },
  { name: 'Theo Bramble', color: '#3f7a2e', suit: '#243d1a', helmet: '#f3e2c2', skill: 0.941 },
  { name: 'Sana Iqbal', color: '#e07b24', suit: '#4a2a10', helmet: '#2a6fd1', skill: 0.934 },
  { name: 'Rocco Vale', color: '#2a6fd1', suit: '#16283d', helmet: '#e8e4ff', skill: 0.928 },
  { name: 'Pippa Lark', color: '#e05299', suit: '#4a1a33', helmet: '#7fe0b2', skill: 0.921 },
];
const PLAYER_DEF = { name: 'YOU', color: '#ffb03a', suit: '#7a2a10', helmet: '#c81e3a' };
const ITEMS = {
  boost: { name: 'Ember Boost', icon: '»', color: '#ff7a2a' },
  shell: { name: 'Aegis Shell', icon: '◉', color: '#57c8ff' },
  seeker: { name: 'Seeker Spark', icon: '✦', color: '#ffd166' },
  tar: { name: 'Tar Slick', icon: '●', color: '#8a6fd1' },
};

// --------------------------------------------------------------------- state
const G = {
  mode: 'menu',           // menu | countdown | race | results | cup
  raceIndex: 0, menuPick: 0,
  track: null, theme: THEMES[0],
  position: 0, playerX: 0, speed: 0, steerVis: 0, lean: 0,
  lap: 1, raceTime: 0, lapStart: 0, lapTimes: [], bestLap: Infinity,
  countdown: 0, banner: '', bannerT: 0, subBanner: '',
  item: null, roulette: 0, boostT: 0, shieldT: 0, spinT: 0, spinAngle: 0,
  drifting: false, driftCharge: 0, driftDir: 0, offroad: false, shake: 0,
  rivals: [], projectiles: [], slicks: [], particles: [],
  cupPoints: {}, results: [], skyOff: 0, hillOff: 0, time: 0, paused: false,
  finished: false, finishPlace: 0, camKick: 0, lastPlace: 8, placeFlashT: 0,
};
const keys = {};
const mouse = { x: W / 2, y: H / 2, active: 0, down: false };

function resetCup() {
  G.cupPoints = { YOU: 0 };
  for (const r of RIVAL_DEFS) G.cupPoints[r.name] = 0;
}

function setupRace(raceIndex) {
  G.raceIndex = raceIndex;
  G.theme = THEMES[raceIndex];
  G.track = buildTrack(raceIndex);
  G.position = 0; G.playerX = 0.28; G.speed = 0; G.steerVis = 0; G.lean = 0;
  G.lap = 1; G.raceTime = 0; G.lapStart = 0; G.lapTimes = []; G.bestLap = Infinity;
  G.item = null; G.roulette = 0; G.boostT = 0; G.shieldT = 0; G.spinT = 0; G.spinAngle = 0;
  G.drifting = false; G.driftCharge = 0; G.offroad = false; G.shake = 0;
  G.projectiles = []; G.slicks = []; G.particles = []; G.results = [];
  G.finished = false; G.finishPlace = 0; G.lastPlace = 8; G.banner = ''; G.bannerT = 0;
  // Grid: two columns ahead of the player, champion on pole.
  G.rivals = RIVAL_DEFS.map((d, i) => ({
    ...d, isPlayer: false,
    dist: (7 - i) * SEG * 1.35 + PLAYER_Z + 500,
    lane: (i % 2 === 0 ? -0.42 : 0.42) + (i === 6 ? 0.1 : 0),
    speed: 0, item: null, itemTimer: 4 + i * 1.7, shieldT: 0, boostT: 0, spinT: 0,
    finished: false, finishTime: Infinity, wobble: i * 1.37, place: i + 1,
  }));
  G.mode = 'countdown';
  G.countdown = 3.6;
  announce(`${G.theme.name} — ${LAPS} laps. Beat Captain Vex!`);
}

function playerDist() { return (G.lap - 1) * G.track.length + G.position + PLAYER_Z; }
function segmentAt(z) {
  const N = G.track.segments.length;
  return G.track.segments[Math.floor(z / SEG) % N];
}
function announce(text) { statusEl.textContent = text; }
function showBanner(text, sub = '', t = 2.2) { G.banner = text; G.subBanner = sub; G.bannerT = t; }

// --------------------------------------------------------------------- audio
const AudioSys = {
  ctx: null, engine: null, engineGain: null, muted: false,
  init() {
    if (this.ctx || SHOT) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = this.ctx.createOscillator(); osc.type = 'sawtooth';
      const osc2 = this.ctx.createOscillator(); osc2.type = 'square';
      const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 700;
      this.engineGain = this.ctx.createGain(); this.engineGain.gain.value = 0;
      osc.connect(filter); osc2.connect(filter); filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      osc.start(); osc2.start();
      this.engine = [osc, osc2];
    } catch { /* sound is decoration */ }
  },
  engineUpdate(speedPct, racing) {
    if (!this.ctx) return;
    const f = 55 + speedPct * 190 + (G.boostT > 0 ? 40 : 0);
    this.engine[0].frequency.setTargetAtTime(f, this.ctx.currentTime, 0.05);
    this.engine[1].frequency.setTargetAtTime(f * 0.5 + 2, this.ctx.currentTime, 0.05);
    this.engineGain.gain.setTargetAtTime(this.muted || !racing ? 0 : 0.035 + speedPct * 0.03, this.ctx.currentTime, 0.08);
  },
  tone(freq, dur, type = 'sine', vol = 0.12, slide = 0, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  },
  noise(dur, vol = 0.15, freq = 900) {
    if (!this.ctx || this.muted) return;
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.ctx.destination);
    src.start();
  },
  pickup() { this.tone(880, 0.12, 'triangle', 0.14); this.tone(1318, 0.16, 'triangle', 0.14, 0, 0.08); },
  itemReady() { this.tone(1568, 0.2, 'triangle', 0.16); },
  boost() { this.noise(0.5, 0.2, 1400); this.tone(220, 0.45, 'sawtooth', 0.06, 660); },
  hit() { this.noise(0.3, 0.25, 300); this.tone(140, 0.3, 'square', 0.12, -80); },
  beep(go) { this.tone(go ? 1046 : 523, go ? 0.5 : 0.18, 'square', 0.1); },
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.34, 'triangle', 0.16, 0, i * 0.14)); },
};

// --------------------------------------------------------------------- items
function rollItem(place) {
  const r = Math.random();
  if (place <= 2) return r < 0.34 ? 'tar' : r < 0.62 ? 'shell' : r < 0.86 ? 'boost' : 'seeker';
  if (place <= 5) return r < 0.36 ? 'boost' : r < 0.6 ? 'seeker' : r < 0.82 ? 'shell' : 'tar';
  return r < 0.48 ? 'boost' : r < 0.8 ? 'seeker' : r < 0.93 ? 'shell' : 'tar';
}

function fireSeeker(from, target) {
  G.projectiles.push({
    dist: from.isPlayer ? playerDist() + SEG : from.dist + SEG,
    lane: from.isPlayer ? G.playerX : from.lane,
    target, fromPlayer: !!from.isPlayer, speed: MAX_SPEED * 1.45,
  });
  AudioSys.tone(1400, 0.35, 'sawtooth', 0.05, 900);
}

function usePlayerItem() {
  if (G.mode !== 'race' || !G.item || G.roulette > 0 || G.spinT > 0) return;
  const item = G.item; G.item = null;
  if (item === 'boost') { G.boostT = Math.max(G.boostT, 1.5); AudioSys.boost(); }
  if (item === 'shell') { G.shieldT = 6; AudioSys.tone(660, 0.25, 'sine', 0.14, 440); }
  if (item === 'tar') {
    G.slicks.push({ dist: playerDist() - SEG * 1.2, lane: G.playerX, ttl: 14, fromPlayer: true });
    AudioSys.tone(300, 0.2, 'sine', 0.12, -160);
  }
  if (item === 'seeker') {
    const ahead = G.rivals.filter((r) => !r.finished && r.dist > playerDist()).sort((a, b) => a.dist - b.dist)[0];
    if (ahead) fireSeeker({ isPlayer: true }, ahead);
    else { G.boostT = Math.max(G.boostT, 0.9); AudioSys.boost(); }
  }
}

function rivalUseItem(r) {
  const item = r.item; r.item = null;
  if (!item) return;
  if (item === 'boost') r.boostT = 1.4;
  if (item === 'shell') r.shieldT = 6;
  if (item === 'tar') G.slicks.push({ dist: r.dist - SEG * 1.2, lane: r.lane, ttl: 14, fromPlayer: false });
  if (item === 'seeker') {
    const pd = playerDist();
    if (pd > r.dist && pd - r.dist < SEG * 55) fireSeeker(r, 'player');
    else {
      const ahead = G.rivals.filter((o) => o !== r && !o.finished && o.dist > r.dist).sort((a, b) => a.dist - b.dist)[0];
      if (ahead) fireSeeker(r, ahead); else r.boostT = 1.0;
    }
  }
}

function spinRacer(r) {
  if (r === 'player') {
    if (G.shieldT > 0) { G.shieldT = 0; showBanner('AEGIS SHELL SAVED YOU!', '', 1.4); AudioSys.tone(990, 0.2, 'sine', 0.14); return; }
    G.spinT = 1.15; G.drifting = false; G.driftCharge = 0; G.shake = 0.5;
    showBanner('SPIN OUT!', '', 1.2); AudioSys.hit();
  } else {
    if (r.shieldT > 0) { r.shieldT = 0; return; }
    r.spinT = 1.2;
    if (Math.abs(r.dist - playerDist()) < SEG * 30) AudioSys.hit();
  }
}

// --------------------------------------------------------------------- update
function standings() {
  const rows = G.rivals.map((r) => ({ name: r.name, color: r.color, dist: r.dist, finished: r.finished, finishTime: r.finishTime, isPlayer: false, ref: r }));
  rows.push({ name: 'YOU', color: PLAYER_DEF.color, dist: playerDist(), finished: G.finished, finishTime: G.finished ? G.raceTime : Infinity, isPlayer: true });
  rows.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.dist - a.dist;
  });
  rows.forEach((row, i) => { row.place = i + 1; if (row.ref) row.ref.place = i + 1; });
  return rows;
}
const playerPlace = () => standings().find((r) => r.isPlayer).place;

function updatePlayer(dt) {
  const seg = segmentAt(G.position + PLAYER_Z);
  const speedPct = G.speed / MAX_SPEED;
  let steer = 0;
  if (keys.ArrowLeft || keys.KeyA) steer -= 1;
  if (keys.ArrowRight || keys.KeyD) steer += 1;
  if (steer === 0 && mouse.active > 0) steer = clamp((mouse.x - W / 2) / (W * 0.22), -1, 1);
  if (AUTO) steer = autopilotSteer(seg);
  const gas = AUTO || keys.ArrowUp || keys.KeyW;
  const brake = keys.ArrowDown || keys.KeyS;
  const wantDrift = keys.ShiftLeft || keys.ShiftRight || (AUTO && Math.abs(seg.curve) > 3.2 && speedPct > 0.6);

  if (G.spinT > 0) {
    G.spinT -= dt; G.spinAngle += dt * 11;
    G.speed = Math.max(0, G.speed - MAX_SPEED * 1.6 * dt);
    steer = 0;
  } else G.spinAngle = 0;

  // Drift: hold Shift into a corner to charge, release to fire the boost.
  if (!G.drifting && wantDrift && steer !== 0 && speedPct > 0.45 && G.spinT <= 0) {
    G.drifting = true; G.driftDir = Math.sign(steer); G.driftCharge = 0;
  }
  if (G.drifting) {
    if (!wantDrift || speedPct < 0.3) {
      if (G.driftCharge > 1.15) { G.boostT = Math.max(G.boostT, 1.35); showBanner('EMBER DRIFT BOOST!', '', 1.1); AudioSys.boost(); }
      else if (G.driftCharge > 0.5) { G.boostT = Math.max(G.boostT, 0.8); AudioSys.boost(); }
      G.drifting = false; G.driftCharge = 0;
    } else {
      G.driftCharge = Math.min(1.6, G.driftCharge + dt * (0.75 + Math.abs(seg.curve) * 0.09));
      if (Math.random() < 0.75) spawnParticle('smoke', G.playerX, 0);
      if (G.driftCharge > 0.5 && Math.random() < 0.5) spawnParticle('spark', G.playerX, 0);
    }
  }

  const dx = dt * 2.15 * speedPct * (G.drifting ? 1.65 : 1);
  G.playerX += dx * steer;
  G.playerX -= dx * speedPct * seg.curve * CENTRIFUGAL * (G.drifting ? 0.55 : 1);
  G.steerVis = lerp(G.steerVis, steer, Math.min(1, dt * 9));
  G.lean = lerp(G.lean, G.drifting ? G.driftDir * 0.5 : steer * 0.22, Math.min(1, dt * 7));
  G.playerX = clamp(G.playerX, -2.35, 2.35);
  G.offroad = Math.abs(G.playerX) > 1.02;

  const boostCap = G.boostT > 0 ? MAX_SPEED * 1.34 : MAX_SPEED;
  if (G.boostT > 0) {
    G.boostT -= dt;
    G.speed = Math.min(boostCap, G.speed + MAX_SPEED * 0.85 * dt);
    spawnParticle('flame', G.playerX, 0);
  } else if (gas && G.spinT <= 0) {
    G.speed = Math.min(MAX_SPEED, G.speed + MAX_SPEED * (G.speed < MAX_SPEED * 0.4 ? 0.52 : 0.34) * dt);
  } else if (brake) {
    G.speed = Math.max(-MAX_SPEED * 0.22, G.speed - MAX_SPEED * 0.9 * dt);
  } else {
    G.speed = Math.max(0, G.speed - MAX_SPEED * 0.16 * dt);
  }
  if (G.drifting) G.speed = Math.min(G.speed, MAX_SPEED * 0.94);
  if (G.offroad && G.speed > MAX_SPEED * 0.34) {
    G.speed = Math.max(MAX_SPEED * 0.34, G.speed - MAX_SPEED * 1.15 * dt);
    G.shake = Math.max(G.shake, 0.16);
    if (Math.random() < 0.8) spawnParticle('dust', G.playerX, 0);
  }
  if (G.shieldT > 0) G.shieldT -= dt;

  const oldPos = G.position;
  G.position += G.speed * dt;
  const trackLen = G.track.length;
  if (G.position >= trackLen) {
    G.position -= trackLen;
    const lapTime = G.raceTime - G.lapStart;
    G.lapTimes.push(lapTime);
    G.bestLap = Math.min(G.bestLap, lapTime);
    G.lapStart = G.raceTime;
    G.lap++;
    if (G.lap > LAPS) return finishRace();
    showBanner(G.lap === LAPS ? 'FINAL LAP!' : `LAP ${G.lap}`, `Lap time ${fmtTime(lapTime)} · Best ${fmtTime(G.bestLap)}`);
    AudioSys.tone(784, 0.22, 'triangle', 0.14); AudioSys.tone(1046, 0.3, 'triangle', 0.14, 0, 0.12);
    announce(`Lap ${G.lap} of ${LAPS}, position ${playerPlace()}`);
  }
  if (G.position < 0) G.position += trackLen;

  // Item boxes: crossing a row's segment in a box's lane picks it up.
  if (!G.item && G.roulette <= 0) {
    const segNow = segmentAt(G.position + PLAYER_Z);
    for (const box of segNow.boxes) {
      if (G.raceTime - box.takenAt > 6 && Math.abs(G.playerX - box.lane) < 0.34 && G.speed > MAX_SPEED * 0.2) {
        box.takenAt = G.raceTime;
        G.roulette = 0.75;
        AudioSys.pickup();
        break;
      }
    }
  }
  if (G.roulette > 0) {
    G.roulette -= dt;
    if (G.roulette <= 0) { G.item = rollItem(playerPlace()); AudioSys.itemReady(); announce(`Item: ${ITEMS[G.item].name}`); }
  }
  void oldPos;
}

function autopilotSteer(seg) {
  // Test driver: hold the racing line, aim for item boxes when empty-handed.
  let target = clamp(-seg.curve * 0.13, -0.72, 0.72);
  if (!G.item && G.roulette <= 0) {
    const ahead = segmentAt(G.position + PLAYER_Z + SEG * 6);
    if (ahead.boxes.length) target = ahead.boxes[1].lane;
  }
  for (const r of G.rivals) {
    const gap = r.dist - playerDist();
    if (gap > 0 && gap < SEG * 4 && Math.abs(r.lane - G.playerX) < 0.4) target = r.lane + (r.lane > 0 ? -0.75 : 0.75);
  }
  if (G.item && Math.random() < 0.01) usePlayerItem();
  return clamp((target - G.playerX) * 2.4, -1, 1);
}

function updateRivals(dt) {
  const pd = playerDist();
  for (const r of G.rivals) {
    const seg = segmentAt(r.dist);
    const curveFactor = 1 - Math.min(0.16, Math.abs(seg.curve) * 0.024);
    let target = MAX_SPEED * r.skill * curveFactor;
    if (r.boss && G.raceIndex === 2) target *= 1.012;      // Vex defends the cup at home
    const gap = r.dist - pd;                                // gentle rubber-banding
    if (gap > SEG * 60) target *= 0.985;
    if (gap < -SEG * 60) target *= 1.015;
    if (r.boostT > 0) { r.boostT -= dt; target = MAX_SPEED * 1.3; }
    if (r.shieldT > 0) r.shieldT -= dt;
    if (r.spinT > 0) { r.spinT -= dt; target = MAX_SPEED * 0.12; }
    const accel = target > r.speed ? MAX_SPEED * 0.42 : MAX_SPEED * 1.1;
    r.speed += clamp(target - r.speed, -accel * dt, accel * dt);
    if (G.mode === 'race' && !r.finished) r.dist += r.speed * dt;

    // Racing line with a personal wobble; dodge slicks and each other.
    let laneTarget = clamp(-seg.curve * 0.12, -0.7, 0.7) + Math.sin(G.time * 0.35 + r.wobble) * 0.22;
    for (const s of G.slicks) {
      if (s.dist > r.dist && s.dist - r.dist < SEG * 5 && Math.abs(s.lane - r.lane) < 0.45) {
        laneTarget = s.lane + (s.lane > 0 ? -0.85 : 0.85);
      }
    }
    r.lane += clamp(laneTarget - r.lane, -dt * 0.85, dt * 0.85);
    r.lane = clamp(r.lane, -0.88, 0.88);

    // Item play: pick up from rows they cross, use on a timer with judgement.
    if (!r.item && seg.boxes.length && Math.random() < dt * 2.2) {
      const box = seg.boxes.find((b) => Math.abs(b.lane - r.lane) < 0.4 && G.raceTime - b.takenAt > 6);
      if (box) { box.takenAt = G.raceTime; r.item = rollItem(r.place || 4); r.itemTimer = 1.2 + Math.random() * 3.2; }
    }
    if (r.item) {
      r.itemTimer -= dt;
      if (r.itemTimer <= 0) rivalUseItem(r);
    }
    // Bump the player: a shove, a speed scrub, sparks.
    if (Math.abs(r.dist - pd) < SEG * 0.9 && Math.abs(r.lane - G.playerX) < 0.42 && G.spinT <= 0) {
      const push = G.playerX < r.lane ? -1 : 1;
      G.playerX = clamp(G.playerX + push * dt * 2.6, -2.35, 2.35);
      if (G.speed > r.speed) G.speed = Math.max(r.speed * 0.96, G.speed - MAX_SPEED * 0.5 * dt);
      G.shake = Math.max(G.shake, 0.12);
      if (Math.random() < 0.6) spawnParticle('spark', G.playerX, 0);
    }
    if (!r.finished && r.dist >= LAPS * G.track.length + PLAYER_Z) {
      r.finished = true; r.finishTime = G.raceTime;
    }
  }
}

function updateProjectiles(dt) {
  const pd = playerDist();
  for (const p of G.projectiles) {
    p.dist += p.speed * dt;
    const targetDist = p.target === 'player' ? pd : p.target.dist;
    const targetLane = p.target === 'player' ? G.playerX : p.target.lane;
    p.lane += clamp(targetLane - p.lane, -dt * 2.4, dt * 2.4);
    if (p.dist >= targetDist - SEG * 0.4) {
      p.dead = true;
      if (Math.abs(p.lane - targetLane) < 0.55) spinRacer(p.target);
      spawnBurst(p.lane, p.dist);
    }
    if (p.dist - pd > SEG * 160) p.dead = true;
  }
  G.projectiles = G.projectiles.filter((p) => !p.dead);
  for (const s of G.slicks) {
    s.ttl -= dt;
    if (!s.fromPlayer && Math.abs(s.dist - pd) < SEG * 0.7 && Math.abs(s.lane - G.playerX) < 0.34 && G.speed > MAX_SPEED * 0.25) {
      s.ttl = 0; spinRacer('player');
    }
    for (const r of G.rivals) {
      if (Math.abs(s.dist - r.dist) < SEG * 0.7 && Math.abs(s.lane - r.lane) < 0.34 && r.speed > MAX_SPEED * 0.25) {
        s.ttl = 0; spinRacer(r);
      }
    }
  }
  G.slicks = G.slicks.filter((s) => s.ttl > 0);
}

function spawnParticle(type, lane, distAhead) {
  G.particles.push({
    type, lane: lane + (Math.random() - 0.5) * 0.3,
    dist: playerDist() + distAhead, life: 0.55 + Math.random() * 0.4, age: 0,
    vx: (Math.random() - 0.5) * 0.7, seed: Math.random(),
  });
  if (G.particles.length > 240) G.particles.splice(0, G.particles.length - 240);
}
function spawnBurst(lane, dist) {
  for (let i = 0; i < 16; i++) {
    G.particles.push({ type: 'burst', lane: lane + (Math.random() - 0.5) * 0.4, dist, life: 0.5, age: 0, vx: (Math.random() - 0.5) * 1.6, seed: Math.random() });
  }
}

function finishRace() {
  G.finished = true;
  const rows = standings();
  G.finishPlace = rows.find((r) => r.isPlayer).place;
  G.results = rows.map((row) => ({
    name: row.name, color: row.color, isPlayer: row.isPlayer,
    time: row.finished ? row.finishTime : G.raceTime + Math.max(0, (LAPS * G.track.length + PLAYER_Z - row.dist)) / (MAX_SPEED * 0.9),
  }));
  G.results.forEach((row, i) => { G.cupPoints[row.name] += POINTS[i]; row.points = POINTS[i]; });
  G.mode = 'results';
  showBanner(G.finishPlace === 1 ? 'YOU WIN!' : `FINISHED ${ordinal(G.finishPlace).toUpperCase()}`, `${G.theme.name} · ${fmtTime(G.raceTime)} · Best lap ${fmtTime(G.bestLap)}`, 4);
  AudioSys.fanfare();
  for (let i = 0; i < 40; i++) spawnParticle('confetti', (Math.random() - 0.5) * 1.6, SEG * (2 + Math.random() * 6));
  announce(`Finished ${ordinal(G.finishPlace)} in ${G.theme.name}`);
}

function update(dt) {
  G.time += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  if (mouse.active > 0) mouse.active -= dt;
  for (const p of G.particles) { p.age += dt; p.lane += (p.vx || 0) * dt; }
  G.particles = G.particles.filter((p) => p.age < p.life);
  if (G.paused) return;

  if (G.mode === 'countdown') {
    const before = Math.ceil(G.countdown);
    G.countdown -= dt;
    const after = Math.ceil(G.countdown);
    if (after !== before && after >= 1 && after <= 3) AudioSys.beep(false);
    if (G.countdown <= 0) {
      G.mode = 'race';
      showBanner('GO!', '', 0.9);
      AudioSys.beep(true);
      announce('Go!');
    }
    return;
  }
  if (G.mode !== 'race') { AudioSys.engineUpdate(0, false); return; }

  G.raceTime += dt;
  updatePlayer(dt);
  if (G.mode !== 'race') return; // finishRace flipped the mode
  updateRivals(dt);
  updateProjectiles(dt);
  const place = playerPlace();
  if (place !== G.lastPlace) {
    if (place < G.lastPlace) { G.placeFlashT = 0.8; AudioSys.tone(1175, 0.14, 'triangle', 0.1); }
    G.lastPlace = place;
  }
  if (G.placeFlashT > 0) G.placeFlashT -= dt;
  const seg = segmentAt(G.position + PLAYER_Z);
  G.skyOff += seg.curve * (G.speed / MAX_SPEED) * dt * 14;
  G.hillOff += seg.curve * (G.speed / MAX_SPEED) * dt * 34;
  G.shake = Math.max(0, G.shake - dt * 1.6);
  G.camKick = lerp(G.camKick, G.boostT > 0 ? 1 : 0, Math.min(1, dt * 4));
  AudioSys.engineUpdate(clamp(G.speed / MAX_SPEED, 0, 1.3), true);
}

// --------------------------------------------------------------------- render
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 800, font = 'system-ui, sans-serif') {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function outlinedText(str, x, y, size, color, align = 'center') {
  ctx.font = `900 ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size / 9); ctx.strokeStyle = 'rgba(20,8,32,0.85)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function renderSky() {
  const t = G.theme;
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  t.sky.forEach((c, i) => grad.addColorStop(i / (t.sky.length - 1), c));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  if (t.night) {
    const rng = seeded(777);
    for (let i = 0; i < 150; i++) {
      const sx = rng() * W, sy = rng() * H * 0.45, r = rng() * 1.7 + 0.4;
      ctx.fillStyle = `rgba(255,255,255,${0.35 + rng() * 0.6})`;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
    }
  }
  // Sun / moon with a painted halo.
  const sunX = W * 0.68 - (G.skyOff * 0.4 % (W * 1.4));
  const sunY = H * t.sunY;
  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 260);
  halo.addColorStop(0, t.night ? 'rgba(220,225,255,0.5)' : 'rgba(255,220,150,0.85)');
  halo.addColorStop(1, 'rgba(255,180,90,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - 280, sunY - 280, 560, 560);
  ctx.fillStyle = t.sun;
  ctx.beginPath(); ctx.arc(sunX, sunY, t.night ? 34 : 52, 0, 7); ctx.fill();
  if (t.night) {
    ctx.fillStyle = t.sky[1];
    ctx.beginPath(); ctx.arc(sunX + 16, sunY - 8, 30, 0, 7); ctx.fill();
  }
  // Painterly cloud bands.
  const rngC = seeded(t.seed + 5);
  for (let i = 0; i < 16; i++) {
    const cx = ((rngC() * (W + 500) - G.skyOff * (0.6 + rngC()) ) % (W + 500) + W + 500) % (W + 500) - 250;
    const cy = 30 + rngC() * H * 0.34, cw = 130 + rngC() * 300, ch = 13 + rngC() * 26;
    ctx.fillStyle = t.night ? 'rgba(70,70,140,0.35)' : `rgba(255,${170 + Math.floor(rngC() * 60)},150,${0.16 + rngC() * 0.2})`;
    ctx.beginPath(); ctx.ellipse(cx, cy, cw / 2, ch / 2, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + cw * 0.22, cy - ch * 0.4, cw / 3.4, ch / 1.7, 0, 0, 7); ctx.fill();
  }
  // Birds at dusk.
  if (!t.night) {
    ctx.strokeStyle = 'rgba(40,16,48,0.75)'; ctx.lineWidth = 2.4;
    for (let i = 0; i < 7; i++) {
      const bx = ((i * 190 + G.time * 12 - G.skyOff) % (W + 160) + W + 160) % (W + 160) - 80;
      const by = 90 + (i % 3) * 36 + Math.sin(G.time * 2 + i) * 5;
      const flap = Math.sin(G.time * 7 + i * 1.7) * 5;
      ctx.beginPath();
      ctx.moveTo(bx - 11, by + flap); ctx.quadraticCurveTo(bx - 3, by - 4, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 4, bx + 11, by + flap);
      ctx.stroke();
    }
  }
  // Far ridge + volcano, mid hills, near tree line — three parallax layers.
  drawRidge(t.far, H * 0.545, 120, G.skyOff * 0.55, 41);
  if (t.volcano) drawVolcano(W * 0.24 - (G.skyOff * 0.5 % (W * 1.2)), H * 0.545);
  drawRidge(t.mid, H * 0.575, 74, G.hillOff * 0.7, 97);
  // Sea / lake glint band on the left of the horizon.
  ctx.fillStyle = t.sea;
  ctx.fillRect(0, H * 0.545, W * 0.34, H * 0.045);
  const rngS = seeded(31);
  ctx.fillStyle = t.seaHi;
  for (let i = 0; i < 42; i++) {
    const sx = rngS() * W * 0.33, sy = H * 0.55 + rngS() * H * 0.036;
    ctx.globalAlpha = 0.25 + rngS() * 0.55;
    ctx.fillRect(sx, sy, 8 + rngS() * 26, 2);
  }
  ctx.globalAlpha = 1;
  drawRidge(t.near, H * 0.6, 40, G.hillOff * 1.5, 53);
}

function drawRidge(color, baseY, amp, off, seedBase) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, baseY + 30);
  for (let x = 0; x <= W; x += 32) {
    const u = (x + off) / 210;
    const y = baseY - amp * (0.45 + 0.32 * Math.sin(u * 1.7 + seedBase) + 0.23 * Math.sin(u * 4.3 + seedBase * 2));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, baseY + 30);
  ctx.closePath(); ctx.fill();
}

function drawVolcano(x, baseY) {
  const w = 430, h = 215;
  const grad = ctx.createLinearGradient(x, baseY - h, x, baseY);
  grad.addColorStop(0, '#5e2450'); grad.addColorStop(1, '#3a1a44');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, baseY);
  ctx.quadraticCurveTo(x - w * 0.16, baseY - h * 0.82, x - 34, baseY - h);
  ctx.lineTo(x + 34, baseY - h);
  ctx.quadraticCurveTo(x + w * 0.16, baseY - h * 0.82, x + w / 2, baseY);
  ctx.closePath(); ctx.fill();
  // Lava cap and runnels, smoke plume.
  ctx.fillStyle = '#ff6a2a';
  ctx.beginPath(); ctx.ellipse(x, baseY - h + 4, 36, 9, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,110,40,0.85)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (const dx of [-16, 4, 20]) {
    ctx.beginPath();
    ctx.moveTo(x + dx, baseY - h + 8);
    ctx.quadraticCurveTo(x + dx * 2.2, baseY - h * 0.55, x + dx * 3.4, baseY - h * 0.22);
    ctx.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const py = baseY - h - 18 - i * 26;
    const px = x + Math.sin(G.time * 0.4 + i) * 10 + i * 13;
    ctx.fillStyle = `rgba(240,200,190,${0.34 - i * 0.045})`;
    ctx.beginPath(); ctx.ellipse(px, py, 30 + i * 15, 15 + i * 5, 0, 0, 7); ctx.fill();
  }
}

function project(p, camX, camY, camZ) {
  const dz = p.world.z - camZ;
  p.camera = { x: (p.world.x || 0) - camX, y: p.y - camY, z: dz };
  p.screen = { scale: CAM_DEPTH / Math.max(1, dz) };
  p.screen.x = Math.round(W / 2 + (p.screen.scale * p.camera.x * W) / 2);
  p.screen.y = Math.round(H / 2 - (p.screen.scale * p.camera.y * H) / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}

function renderSegment(seg) {
  const t = G.theme;
  const band = Math.floor(seg.index / RUMBLE) % 2;
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  // Ground with a few painterly strokes seeded by segment.
  ctx.fillStyle = t.ground[band];
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  const rng = seeded(seg.index * 131 + t.seed);
  ctx.globalAlpha = 0.07;
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = rng() < 0.5 ? '#ffffff' : '#000000';
    const sx = rng() * W, sy = p2.y + rng() * Math.max(1, p1.y - p2.y);
    ctx.fillRect(sx, sy, 14 + rng() * 40, Math.max(1, (p1.y - p2.y) * 0.16));
  }
  ctx.globalAlpha = 1;
  const r1 = p1.w / 7.5, r2 = p2.w / 7.5;
  poly(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, t.rumble[band]);
  poly(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, t.rumble[band]);
  poly(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, t.road[band]);
  // Start/finish checker band.
  if (seg.index === 16 || seg.index === 17) {
    const cols = 8;
    for (let c = 0; c < cols; c++) {
      const fx1 = p1.x - p1.w + (2 * p1.w * c) / cols, fx2 = p1.x - p1.w + (2 * p1.w * (c + 1)) / cols;
      const gx1 = p2.x - p2.w + (2 * p2.w * c) / cols, gx2 = p2.x - p2.w + (2 * p2.w * (c + 1)) / cols;
      poly(fx1, p1.y, fx2, p1.y, gx2, p2.y, gx1, p2.y, (c + seg.index) % 2 ? '#181820' : '#f4f0e6');
    }
  }
  // Lane dashes.
  if (band === 0) {
    for (const laneX of [-1 / 3, 1 / 3]) {
      const lw1 = p1.w * 0.018, lw2 = p2.w * 0.018;
      poly(p1.x + p1.w * laneX - lw1, p1.y, p1.x + p1.w * laneX + lw1, p1.y,
           p2.x + p2.w * laneX + lw2, p2.y, p2.x + p2.w * laneX - lw2, p2.y, t.lane);
    }
  }
  if (seg.fog > 0.02) {
    ctx.fillStyle = `${t.fog}${Math.min(0.92, seg.fog)})`;
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  }
}

// ------------------------------------------------------------- roadside art
function drawPalm(x, y, h, seed, night) {
  const lean = (seed - 0.5) * h * 0.24;
  ctx.strokeStyle = night ? '#241c38' : '#5e4030';
  ctx.lineWidth = Math.max(2, h * 0.045); ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + lean * 0.3, y - h * 0.6, x + lean, y - h);
  ctx.stroke();
  const tx = x + lean, ty = y - h;
  ctx.strokeStyle = night ? '#1d2c3a' : '#2e6b3a';
  ctx.lineWidth = Math.max(2.2, h * 0.05);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + seed * 3;
    const fx = tx + Math.cos(a) * h * 0.42, fy = ty + Math.sin(a) * h * 0.13 + h * 0.16;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx + Math.cos(a) * h * 0.26, ty - h * 0.13, fx, fy);
    ctx.stroke();
  }
  ctx.fillStyle = night ? '#3a2c1c' : '#8a6a35';
  ctx.beginPath(); ctx.arc(tx - h * 0.04, ty + h * 0.05, h * 0.045, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(tx + h * 0.05, ty + h * 0.06, h * 0.04, 0, 7); ctx.fill();
}
function drawPine(x, y, h, seed) {
  ctx.fillStyle = '#4a3220';
  ctx.fillRect(x - h * 0.03, y - h * 0.18, h * 0.06, h * 0.18);
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const ly = y - h * (0.14 + i * 0.21), lw = h * (0.52 - i * 0.1);
    const grad = ctx.createLinearGradient(x - lw / 2, ly, x + lw / 2, ly);
    grad.addColorStop(0, '#1d4630'); grad.addColorStop(0.55, '#2e6b45'); grad.addColorStop(1, '#173a28');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x - lw / 2, ly);
    ctx.quadraticCurveTo(x - lw * 0.18, ly - h * 0.1, x + (seed - 0.5) * h * 0.05, ly - h * 0.3);
    ctx.quadraticCurveTo(x + lw * 0.18, ly - h * 0.1, x + lw / 2, ly);
    ctx.quadraticCurveTo(x, ly + h * 0.05, x - lw / 2, ly);
    ctx.fill();
  }
}
function drawLantern(x, y, h, seed) {
  ctx.strokeStyle = '#1c1830'; ctx.lineWidth = Math.max(2, h * 0.035); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
  const sway = Math.sin(G.time * 1.6 + seed * 9) * h * 0.03;
  const lx = x + sway, ly = y - h * 0.92;
  const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, h * 0.55);
  glow.addColorStop(0, 'rgba(255,190,90,0.75)'); glow.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(lx - h * 0.55, ly - h * 0.55, h * 1.1, h * 1.1);
  ctx.fillStyle = seed < 0.5 ? '#ff9a3d' : '#ff5e7a';
  ctx.beginPath(); ctx.ellipse(lx, ly, h * 0.11, h * 0.15, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(60,20,20,0.6)'; ctx.lineWidth = Math.max(1, h * 0.012);
  for (const f of [-0.55, 0, 0.55]) {
    ctx.beginPath(); ctx.ellipse(lx, ly, h * 0.11 * Math.abs(f || 0.18), h * 0.15, 0, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(lx - h * 0.05, ly - h * 0.19, h * 0.1, h * 0.045);
  ctx.fillRect(lx - h * 0.05, ly + h * 0.15, h * 0.1, h * 0.045);
}
function drawRock(x, y, h, seed) {
  const w = h * 1.5;
  const grad = ctx.createLinearGradient(x, y - h, x, y);
  grad.addColorStop(0, '#7a7086'); grad.addColorStop(1, '#453d52');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x - w * 0.3, y - h * (0.6 + seed * 0.3));
  ctx.lineTo(x + w * 0.05, y - h);
  ctx.lineTo(x + w * 0.38, y - h * 0.55);
  ctx.lineTo(x + w / 2, y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.05, y - h); ctx.lineTo(x + w * 0.38, y - h * 0.55); ctx.lineTo(x + w * 0.1, y - h * 0.4);
  ctx.closePath(); ctx.fill();
}
function drawChevron(x, y, h, dir) {
  ctx.fillStyle = '#33333f';
  ctx.fillRect(x - h * 0.03, y - h * 0.62, h * 0.06, h * 0.62);
  const bw = h * 0.95, bh = h * 0.42, by = y - h;
  ctx.fillStyle = '#f4f0e6';
  roundRect(x - bw / 2, by, bw, bh, h * 0.05); ctx.fill();
  ctx.strokeStyle = '#c63b2e'; ctx.lineWidth = Math.max(2, h * 0.045);
  for (let i = 0; i < 3; i++) {
    const cx = x + dir * (i - 1) * bw * 0.27;
    ctx.beginPath();
    ctx.moveTo(cx - dir * bw * 0.09, by + bh * 0.2);
    ctx.lineTo(cx + dir * bw * 0.09, by + bh * 0.5);
    ctx.lineTo(cx - dir * bw * 0.09, by + bh * 0.8);
    ctx.stroke();
  }
}
function drawFlag(x, y, h, seed) {
  ctx.strokeStyle = '#2c2c38'; ctx.lineWidth = Math.max(1.6, h * 0.025);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
  const wave = Math.sin(G.time * 6 + seed * 12) * h * 0.05;
  const fw = h * 0.52, fh = h * 0.3, fy = y - h;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    ctx.fillStyle = (r + c) % 2 ? '#181820' : '#f4f0e6';
    const fx = x + (c * fw) / 4, fyy = fy + (r * fh) / 3 + Math.sin(c * 1.2 + G.time * 6 + seed * 12) * h * 0.018;
    ctx.fillRect(fx, fyy, fw / 4 + 1, fh / 3 + 1);
  }
  void wave;
}
function drawStand(x, y, h, seed) {
  const w = h * 2.5;
  // Roof and banner.
  ctx.fillStyle = '#7a1e3a';
  poly(x - w * 0.56, y - h * 1.04, x + w * 0.56, y - h * 1.04, x + w * 0.48, y - h * 0.9, x - w * 0.48, y - h * 0.9, '#7a1e3a');
  ctx.fillStyle = '#f4f0e6';
  ctx.fillRect(x - w * 0.48, y - h * 0.9, w * 0.96, h * 0.13);
  if (h > 46) text('EMBER CUP', x, y - h * 0.835, h * 0.1, '#7a1e3a');
  // Tiered crowd, bobbing.
  const rng = seeded(Math.floor(seed * 997) + 7);
  const crowd = ['#ffd166', '#57c8ff', '#ff7a9a', '#7fe0b2', '#f4f0e6', '#ff9a3d', '#b49aff'];
  for (let row = 0; row < 4; row++) {
    const ry = y - h * (0.72 - row * 0.17);
    ctx.fillStyle = row % 2 ? '#4a3a52' : '#55445e';
    ctx.fillRect(x - w * (0.47 - row * 0.012), ry, w * (0.94 - row * 0.024), h * 0.17);
    const n = Math.floor(w / Math.max(7, h * 0.11));
    for (let i = 0; i < n; i++) {
      const cx = x - w * 0.45 + (i + 0.5) * ((w * 0.9) / n) + (rng() - 0.5) * 3;
      const bob = Math.abs(Math.sin(G.time * 5 + rng() * 9)) * h * 0.035;
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.beginPath(); ctx.arc(cx, ry + h * 0.075 - bob, Math.max(1.6, h * 0.042), 0, 7); ctx.fill();
    }
  }
  ctx.fillStyle = '#3a2f44';
  ctx.fillRect(x - w * 0.47, y - h * 0.06, w * 0.94, h * 0.06);
}
function drawGantry(x, y, roadHalfW, h) {
  const topY = y - h;
  ctx.fillStyle = '#26263a';
  ctx.fillRect(x - roadHalfW - h * 0.09, topY, h * 0.13, h);
  ctx.fillRect(x + roadHalfW - h * 0.04, topY, h * 0.13, h);
  // Truss beam.
  ctx.fillStyle = '#33334d';
  ctx.fillRect(x - roadHalfW - h * 0.09, topY, roadHalfW * 2 + h * 0.22, h * 0.3);
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = Math.max(1.4, h * 0.02);
  const spans = 10;
  for (let i = 0; i < spans; i++) {
    const x1 = x - roadHalfW + (roadHalfW * 2 * i) / spans;
    const x2 = x - roadHalfW + (roadHalfW * 2 * (i + 1)) / spans;
    ctx.beginPath(); ctx.moveTo(x1, topY + h * 0.3); ctx.lineTo(x2, topY); ctx.stroke();
  }
  // Banner with checkered ends.
  const bw = roadHalfW * 1.5, bh = h * 0.34, by = topY + h * 0.3;
  ctx.fillStyle = '#f7ead2';
  ctx.fillRect(x - bw / 2, by, bw, bh);
  for (const side of [-1, 1]) {
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#181820' : '#f4f0e6';
      const fx = side < 0 ? x - bw / 2 + c * bh * 0.5 : x + bw / 2 - (c + 1) * bh * 0.5;
      ctx.fillRect(fx, by + r * bh * 0.5, bh * 0.5, bh * 0.5);
    }
  }
  if (h > 40) text(`${G.theme.name.toUpperCase()} · EMBER CUP`, x, by + bh / 2, Math.min(bh * 0.52, bw / 13), '#7a1e3a');
  // Start lights.
  if (G.mode === 'countdown' || G.mode === 'menu') {
    const lit = G.mode === 'menu' ? 0 : clamp(3 - Math.floor(G.countdown - 0.6), 0, 3);
    for (let i = 0; i < 3; i++) {
      const lx = x + (i - 1) * h * 0.24, ly = by + bh + h * 0.16;
      ctx.fillStyle = '#181820';
      ctx.beginPath(); ctx.arc(lx, ly, h * 0.11, 0, 7); ctx.fill();
      ctx.fillStyle = i < lit ? '#ff3b30' : '#4a2a30';
      ctx.beginPath(); ctx.arc(lx, ly, h * 0.085, 0, 7); ctx.fill();
    }
  }
}
function drawItemBox(x, y, size) {
  const bob = Math.sin(G.time * 3.4 + x * 0.01) * size * 0.1;
  const cy = y - size * 0.75 + bob;
  const glow = ctx.createRadialGradient(x, cy, 2, x, cy, size * 1.5);
  glow.addColorStop(0, 'rgba(255,209,102,0.65)'); glow.addColorStop(1, 'rgba(255,170,60,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - size * 1.5, cy - size * 1.5, size * 3, size * 3);
  ctx.save();
  ctx.translate(x, cy);
  ctx.rotate(Math.sin(G.time * 2.2 + x * 0.01) * 0.16);
  const grad = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#ffe9a8'); grad.addColorStop(0.5, '#ffb03a'); grad.addColorStop(1, '#e07b24');
  ctx.fillStyle = grad;
  roundRect(-size / 2, -size / 2, size, size, size * 0.16); ctx.fill();
  ctx.strokeStyle = 'rgba(122,58,16,0.8)'; ctx.lineWidth = Math.max(1.5, size * 0.05); ctx.stroke();
  text('★', 0, size * 0.04, size * 0.66, '#7a1e3a');
  ctx.restore();
}

// --------------------------------------------------------------------- karts
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// A kart from behind-three-quarter: fat rear tyres, tapered body, spoiler, exhausts,
// and a driver leaning with the steering — helmet, visor, arms on the wheel.
function drawKart(x, y, w, def, opts = {}) {
  const h = w * 0.72;
  const lean = opts.lean || 0, steer = opts.steer || 0;
  ctx.save();
  ctx.translate(x, y);
  if (opts.spin) ctx.rotate(Math.sin(opts.spin) * 0.5);
  ctx.rotate(lean * 0.1);
  // Shadow.
  ctx.fillStyle = 'rgba(10,5,20,0.42)';
  ctx.beginPath(); ctx.ellipse(0, -h * 0.02, w * 0.52, h * 0.1, 0, 0, 7); ctx.fill();
  // Boost flames.
  if (opts.flame) {
    for (const side of [-1, 1]) {
      const fx = side * w * 0.16, fy = -h * 0.16;
      const fl = h * (0.34 + Math.random() * 0.22);
      const grad = ctx.createLinearGradient(fx, fy, fx, fy + fl);
      grad.addColorStop(0, 'rgba(255,240,190,0.95)');
      grad.addColorStop(0.4, 'rgba(255,140,40,0.9)');
      grad.addColorStop(1, 'rgba(220,50,30,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(fx - w * 0.055, fy); ctx.lineTo(fx + w * 0.055, fy); ctx.lineTo(fx + (Math.random() - 0.5) * w * 0.05, fy + fl);
      ctx.closePath(); ctx.fill();
    }
  }
  // Rear tyres with hubs and tread shading.
  for (const side of [-1, 1]) {
    const tx = side * w * 0.4, tw = w * 0.21, th = h * 0.52;
    const grad = ctx.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0);
    grad.addColorStop(0, '#101016'); grad.addColorStop(0.5, '#2c2c38'); grad.addColorStop(1, '#0c0c12');
    ctx.fillStyle = grad;
    roundRect(tx - tw / 2, -th, tw, th, tw * 0.32); ctx.fill();
    ctx.fillStyle = shade(def.color, 0.85);
    ctx.beginPath(); ctx.arc(tx, -th * 0.42, tw * 0.3, 0, 7); ctx.fill();
    ctx.fillStyle = '#e8e4da';
    ctx.beginPath(); ctx.arc(tx, -th * 0.42, tw * 0.13, 0, 7); ctx.fill();
    // Front tyres peeking out.
    ctx.fillStyle = '#17171f';
    roundRect(side * w * 0.47 - w * 0.055, -h * 0.62, w * 0.11, h * 0.3, w * 0.04); ctx.fill();
  }
  // Body: nose cone, side pods, rear deck with racing stripe.
  const bodyGrad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  bodyGrad.addColorStop(0, shade(def.color, 0.62));
  bodyGrad.addColorStop(0.42, def.color);
  bodyGrad.addColorStop(0.62, shade(def.color, 1.22));
  bodyGrad.addColorStop(1, shade(def.color, 0.7));
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-w * 0.34, -h * 0.1);
  ctx.quadraticCurveTo(-w * 0.4, -h * 0.52, -w * 0.2, -h * 0.66);
  ctx.lineTo(w * 0.2, -h * 0.66);
  ctx.quadraticCurveTo(w * 0.4, -h * 0.52, w * 0.34, -h * 0.1);
  ctx.quadraticCurveTo(0, h * 0.02, -w * 0.34, -h * 0.1);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillRect(-w * 0.045, -h * 0.66, w * 0.09, h * 0.52);
  // Number plate.
  if (w > 54) {
    ctx.fillStyle = '#f7ead2';
    roundRect(-w * 0.13, -h * 0.4, w * 0.26, h * 0.24, w * 0.03); ctx.fill();
    text(def.boss ? 'V' : def.name === 'YOU' ? '7' : String(def.name.charCodeAt(0) % 9 + 1), 0, -h * 0.275, h * 0.2, '#26263a');
  }
  // Exhausts.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#8a8a96';
    ctx.beginPath(); ctx.ellipse(side * w * 0.16, -h * 0.13, w * 0.045, h * 0.045, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#26262e';
    ctx.beginPath(); ctx.ellipse(side * w * 0.16, -h * 0.13, w * 0.028, h * 0.028, 0, 0, 7); ctx.fill();
  }
  // Spoiler on struts.
  ctx.fillStyle = shade(def.color, 0.55);
  ctx.fillRect(-w * 0.3, -h * 0.72, w * 0.05, h * 0.2);
  ctx.fillRect(w * 0.25, -h * 0.72, w * 0.05, h * 0.2);
  const spoilGrad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  spoilGrad.addColorStop(0, shade(def.color, 0.7));
  spoilGrad.addColorStop(0.5, shade(def.color, 1.3));
  spoilGrad.addColorStop(1, shade(def.color, 0.75));
  ctx.fillStyle = spoilGrad;
  roundRect(-w * 0.4, -h * 0.8, w * 0.8, h * 0.13, h * 0.05); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-w * 0.4, -h * 0.735, w * 0.8, h * 0.03);
  // Seat + driver: suit torso leaning into the corner, arms to the wheel.
  const dx = lean * w * 0.09 + steer * w * 0.02;
  ctx.fillStyle = '#1c1c26';
  roundRect(-w * 0.19 + dx * 0.4, -h * 0.78, w * 0.38, h * 0.34, w * 0.08); ctx.fill();
  ctx.fillStyle = def.suit;
  ctx.beginPath();
  ctx.moveTo(-w * 0.17 + dx, -h * 0.52);
  ctx.quadraticCurveTo(-w * 0.19 + dx, -h * 0.86, -w * 0.08 + dx, -h * 0.92);
  ctx.lineTo(w * 0.08 + dx, -h * 0.92);
  ctx.quadraticCurveTo(w * 0.19 + dx, -h * 0.86, w * 0.17 + dx, -h * 0.52);
  ctx.quadraticCurveTo(0 + dx, -h * 0.44, -w * 0.17 + dx, -h * 0.52);
  ctx.fill();
  ctx.fillStyle = def.color;
  ctx.fillRect(-w * 0.17 + dx, -h * 0.66, w * 0.34, h * 0.07);
  // Arms.
  ctx.strokeStyle = def.suit; ctx.lineWidth = w * 0.058; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * w * 0.15 + dx, -h * 0.84);
    ctx.quadraticCurveTo(side * w * 0.26 + dx, -h * 0.74, side * w * 0.13 + steer * w * 0.05, -h * 0.66);
    ctx.stroke();
    ctx.fillStyle = def.helmet;
    ctx.beginPath(); ctx.arc(side * w * 0.13 + steer * w * 0.05, -h * 0.66, w * 0.045, 0, 7); ctx.fill();
  }
  // Steering wheel.
  ctx.strokeStyle = '#26262e'; ctx.lineWidth = Math.max(2, w * 0.028);
  ctx.beginPath(); ctx.ellipse(steer * w * 0.05, -h * 0.67, w * 0.14, h * 0.075, steer * 0.4, 0, 7); ctx.stroke();
  // Helmet: shell, stripe, visor shadow, highlight.
  const hx = dx * 1.25, hy = -h * 1.0, hr = w * 0.142;
  const helmGrad = ctx.createRadialGradient(hx - hr * 0.4, hy - hr * 0.5, hr * 0.2, hx, hy, hr * 1.25);
  helmGrad.addColorStop(0, shade(def.helmet, 1.25));
  helmGrad.addColorStop(0.6, def.helmet);
  helmGrad.addColorStop(1, shade(def.helmet, 0.6));
  ctx.fillStyle = helmGrad;
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.clip();
  ctx.fillStyle = def.color;
  ctx.fillRect(hx - hr * 0.24, hy - hr, hr * 0.48, hr * 2);
  ctx.fillStyle = 'rgba(20,20,40,0.55)';
  ctx.fillRect(hx - hr, hy + hr * 0.34, hr * 2, hr * 0.3);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.ellipse(hx - hr * 0.42, hy - hr * 0.5, hr * 0.3, hr * 0.16, -0.6, 0, 7); ctx.fill();
  ctx.restore();
  // Aegis shield bubble.
  if (opts.shield) {
    const pulse = 1 + Math.sin(G.time * 6) * 0.03;
    ctx.strokeStyle = 'rgba(110,210,255,0.85)';
    ctx.lineWidth = Math.max(2, w * 0.022);
    ctx.fillStyle = 'rgba(110,210,255,0.13)';
    ctx.beginPath(); ctx.ellipse(0, -h * 0.55, w * 0.58 * pulse, h * 0.72 * pulse, 0, 0, 7);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(220,245,255,0.7)';
    ctx.beginPath(); ctx.ellipse(-w * 0.2, -h * 0.85, w * 0.16, h * 0.2, -0.5, Math.PI * 0.9, Math.PI * 1.6); ctx.stroke();
  }
  ctx.restore();
  // Name tag for rivals close enough to read.
  if (opts.name && w > 88) {
    ctx.font = `800 ${clamp(w * 0.11, 13, 24)}px system-ui, sans-serif`;
    const tw = ctx.measureText(opts.name).width + 18;
    ctx.fillStyle = 'rgba(18,8,32,0.66)';
    roundRect(x - tw / 2, y - h * 1.52, tw, clamp(w * 0.16, 20, 32), 9); ctx.fill();
    ctx.fillStyle = def.color;
    ctx.beginPath(); ctx.arc(x - tw / 2 + 12, y - h * 1.52 + clamp(w * 0.08, 10, 16), 5, 0, 7); ctx.fill();
    text(opts.name, x + 6, y - h * 1.52 + clamp(w * 0.08, 10, 16), clamp(w * 0.11, 13, 24), '#fff7e8');
  }
}

function renderWorld() {
  renderSky();
  const segments = G.track.segments, N = segments.length;
  const baseSeg = segmentAt(G.position);
  const basePct = (G.position % SEG) / SEG;
  const playerSeg = segmentAt(G.position + PLAYER_Z);
  const playerPct = ((G.position + PLAYER_Z) % SEG) / SEG;
  const playerY = lerp(playerSeg.p1.y, playerSeg.p2.y, playerPct);
  let maxy = H;
  let x = 0, dx = -(baseSeg.curve * basePct);
  const shakeX = G.shake ? (Math.random() - 0.5) * G.shake * 26 : 0;
  const shakeY = G.shake ? (Math.random() - 0.5) * G.shake * 18 : 0;
  ctx.save();
  ctx.translate(shakeX, shakeY);
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = segments[(baseSeg.index + n) % N];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2.1) * 0.94;
    seg.clip = maxy;
    const camZ = G.position - (seg.looped ? G.track.length : 0);
    project(seg.p1, G.playerX * ROAD_W - x, playerY + CAM_H - G.camKick * 60, camZ);
    project(seg.p2, G.playerX * ROAD_W - x - dx, playerY + CAM_H - G.camKick * 60, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) continue;
    renderSegment(seg);
    maxy = seg.p1.screen.y;
  }
  // Sprites, boxes, slicks, projectiles, rivals — back to front.
  const pd = playerDist();
  for (let n = DRAW_DIST - 1; n >= 0; n--) {
    const seg = segments[(baseSeg.index + n) % N];
    const p1 = seg.p1.screen, p2 = seg.p2.screen;
    if (!p1 || seg.p1.camera.z <= CAM_DEPTH) continue;
    const clipH = seg.clip;
    const drawClipped = (fn) => {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, clipH); ctx.clip();
      fn();
      ctx.restore();
    };
    for (const spr of seg.sprites) {
      const sx = p1.x + spr.offset * p1.w;
      if (sx < -700 || sx > W + 700) continue;
      const hgt = p1.w * 1.05 * spr.scale;
      if (hgt < 3) continue;
      drawClipped(() => {
        if (spr.type === 'palm') drawPalm(sx, p1.y, hgt, spr.seed, G.theme.night);
        else if (spr.type === 'pine') drawPine(sx, p1.y, hgt * 1.15, spr.seed);
        else if (spr.type === 'lantern') drawLantern(sx, p1.y, hgt * 0.92, spr.seed);
        else if (spr.type === 'rock') drawRock(sx, p1.y, hgt * 0.42, spr.seed);
        else if (spr.type === 'chevron') drawChevron(sx, p1.y, hgt * 0.32, spr.seed);
        else if (spr.type === 'flag') drawFlag(sx, p1.y, hgt * 0.44, spr.seed);
        else if (spr.type === 'stand') drawStand(sx, p1.y, hgt * 0.34, spr.seed);
        else if (spr.type === 'gantry') drawGantry(p1.x, p1.y, p1.w, p1.w * 0.52);
      });
    }
    for (const box of seg.boxes) {
      if (G.raceTime - box.takenAt <= 6 && G.mode === 'race') continue;
      const sx = p1.x + box.lane * p1.w;
      drawClipped(() => drawItemBox(sx, p1.y, Math.max(6, p1.w * 0.21)));
    }
    for (const s of G.slicks) {
      if (Math.floor(((s.dist % G.track.length) + G.track.length) % G.track.length / SEG) !== seg.index) continue;
      if (s.dist < pd - SEG * 2) continue;
      const sx = p1.x + s.lane * p1.w;
      drawClipped(() => {
        ctx.fillStyle = 'rgba(24,16,40,0.88)';
        ctx.beginPath(); ctx.ellipse(sx, p1.y, p1.w * 0.24, p1.w * 0.07, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(150,120,255,0.5)';
        ctx.beginPath(); ctx.ellipse(sx - p1.w * 0.07, p1.y - p1.w * 0.015, p1.w * 0.09, p1.w * 0.025, 0, 0, 7); ctx.fill();
      });
    }
    for (const r of G.rivals) {
      const rSegIdx = Math.floor(((r.dist % G.track.length) + G.track.length) % G.track.length / SEG);
      if (rSegIdx !== seg.index) continue;
      const pct = ((r.dist % SEG) + SEG) % SEG / SEG;
      const sx = lerp(p1.x, p2.x, pct) + r.lane * lerp(p1.w, p2.w, pct);
      const sy = lerp(p1.y, p2.y, pct);
      const kw = lerp(p1.w, p2.w, pct) * 0.3;
      if (kw < 7 || r.dist < pd - SEG * 1.5) continue;
      drawClipped(() => drawKart(sx, sy, kw, r, {
        lean: clamp(-seg.curve * 0.09, -0.45, 0.45) + Math.sin(G.time * 3 + r.wobble) * 0.05,
        steer: clamp(-seg.curve * 0.14, -1, 1),
        shield: r.shieldT > 0, flame: r.boostT > 0,
        spin: r.spinT > 0 ? G.time * 12 : 0,
        name: kw > 125 ? r.name : null,
      }));
    }
    for (const p of G.projectiles) {
      const pSegIdx = Math.floor(((p.dist % G.track.length) + G.track.length) % G.track.length / SEG);
      if (pSegIdx !== seg.index) continue;
      const pct = ((p.dist % SEG) + SEG) % SEG / SEG;
      const sx = lerp(p1.x, p2.x, pct) + p.lane * lerp(p1.w, p2.w, pct);
      const sy = lerp(p1.y, p2.y, pct) - lerp(p1.w, p2.w, pct) * 0.34;
      const r = Math.max(4, lerp(p1.w, p2.w, pct) * 0.075);
      drawClipped(() => {
        const glow = ctx.createRadialGradient(sx, sy, 1, sx, sy, r * 3.4);
        glow.addColorStop(0, 'rgba(255,240,190,0.95)');
        glow.addColorStop(0.4, 'rgba(255,170,50,0.75)');
        glow.addColorStop(1, 'rgba(255,120,40,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(sx - r * 3.4, sy - r * 3.4, r * 6.8, r * 6.8);
        text('✦', sx, sy, r * 2.1, '#fff3c4');
      });
    }
    // Particles near the player.
    for (const p of G.particles) {
      const pSegIdx = Math.floor(((p.dist % G.track.length) + G.track.length) % G.track.length / SEG);
      if (pSegIdx !== seg.index) continue;
      const pct = ((p.dist % SEG) + SEG) % SEG / SEG;
      const sx = lerp(p1.x, p2.x, pct) + p.lane * lerp(p1.w, p2.w, pct);
      const sy = lerp(p1.y, p2.y, pct);
      const size = lerp(p1.w, p2.w, pct);
      const lifePct = 1 - p.age / p.life;
      drawClipped(() => {
        if (p.type === 'smoke' || p.type === 'dust') {
          ctx.fillStyle = p.type === 'smoke' ? `rgba(235,230,240,${0.3 * lifePct})` : `rgba(190,150,100,${0.45 * lifePct})`;
          ctx.beginPath();
          ctx.arc(sx + (p.seed - 0.5) * size * 0.34, sy - size * 0.06 - p.age * size * 0.26, size * (0.085 + p.age * 0.11), 0, 7);
          ctx.fill();
        } else if (p.type === 'spark' || p.type === 'burst') {
          ctx.fillStyle = p.seed < 0.5 ? '#ffd166' : '#ff9a3d';
          ctx.globalAlpha = lifePct;
          ctx.fillRect(sx + (p.seed - 0.5) * size * 0.4, sy - size * (0.06 + p.age * 0.5), Math.max(2, size * 0.02), Math.max(2, size * 0.02));
          ctx.globalAlpha = 1;
        } else if (p.type === 'confetti') {
          ctx.fillStyle = ['#ffd166', '#57c8ff', '#ff7a9a', '#7fe0b2'][Math.floor(p.seed * 4)];
          ctx.save();
          ctx.translate(sx, sy - size * (0.3 + p.age * 0.7));
          ctx.rotate(G.time * 7 + p.seed * 9);
          ctx.fillRect(-size * 0.03, -size * 0.015, size * 0.06, size * 0.03);
          ctx.restore();
        }
      });
    }
  }
  ctx.restore();
  // Speed lines at boost.
  if (G.camKick > 0.25) {
    ctx.strokeStyle = `rgba(255,255,255,${0.16 * G.camKick})`;
    ctx.lineWidth = 3;
    const rng = seeded(Math.floor(G.time * 24));
    for (let i = 0; i < 14; i++) {
      const a = rng() * Math.PI * 2;
      const r1 = 380 + rng() * 160, r2 = r1 + 70 + rng() * 90;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1 * 0.62);
      ctx.lineTo(W / 2 + Math.cos(a) * r2, H / 2 + Math.sin(a) * r2 * 0.62);
      ctx.stroke();
    }
  }
  // The player's kart, big at the bottom of the frame.
  const bounce = Math.sin(G.time * (6 + G.speed / MAX_SPEED * 16)) * (G.offroad ? 4.5 : 1.6) * (G.speed / MAX_SPEED);
  const playerW = 372 + G.camKick * 16;
  drawKart(W / 2 + G.steerVis * 26, H - 26 + bounce, playerW, PLAYER_DEF, {
    lean: G.lean, steer: G.steerVis, shield: G.shieldT > 0,
    flame: G.boostT > 0, spin: G.spinT > 0 ? G.spinAngle : 0,
  });
}

// --------------------------------------------------------------------- HUD
function panel(x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(18,8,32,${alpha})`;
  roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,170,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
}

function renderHUD() {
  const rows = standings();
  const place = rows.find((r) => r.isPlayer).place;
  // Position + lap, top left.
  panel(22, 20, 252, 104);
  const flash = G.placeFlashT > 0 ? 1 + G.placeFlashT * 0.14 : 1;
  outlinedText(ordinal(place), 92, 62, 58 * flash, place === 1 ? '#ffd166' : '#fff7e8');
  text(`/ 8`, 168, 74, 24, 'rgba(255,240,220,0.75)', 'left');
  text(`LAP ${Math.min(G.lap, LAPS)}/${LAPS}`, 40, 104, 25, G.lap === LAPS ? '#ffb03a' : '#ffe9c4', 'left');
  // Race clock + best lap, top centre.
  panel(W / 2 - 150, 20, 300, 76);
  text(fmtTime(G.raceTime), W / 2, 46, 36, '#fff7e8');
  text(`BEST LAP ${fmtTime(G.bestLap)}`, W / 2, 78, 17, 'rgba(255,233,196,0.85)');
  // Standings strip, top right.
  panel(W - 246, 20, 224, 8 * 27 + 34);
  text('STANDINGS', W - 134, 38, 16, '#ffd166');
  rows.forEach((row, i) => {
    const y = 66 + i * 27;
    if (row.isPlayer) {
      ctx.fillStyle = 'rgba(255,176,58,0.28)';
      roundRect(W - 238, y - 12, 208, 24, 7); ctx.fill();
    }
    text(`${i + 1}`, W - 222, y, 17, 'rgba(255,240,220,0.8)', 'left');
    ctx.fillStyle = row.color;
    ctx.beginPath(); ctx.arc(W - 198, y, 7, 0, 7); ctx.fill();
    text(row.name, W - 184, y, 17, row.isPlayer ? '#ffd166' : '#fff7e8', 'left', row.isPlayer ? 900 : 700);
    if (row.name === 'Captain Vex') text('♛', W - 44, y, 17, '#ffd166');
  });
  // Minimap, bottom left.
  const mx = 26, my = H - 196, mw = 196, mh = 168;
  panel(mx - 8, my - 8, mw + 16, mh + 16, 0.55);
  ctx.strokeStyle = 'rgba(255,240,220,0.9)'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
  ctx.beginPath();
  G.track.mapPts.forEach(([px, py], i) => {
    const sx = mx + px * mw, sy = my + py * mh;
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  });
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = 'rgba(40,20,60,0.9)'; ctx.lineWidth = 2.4; ctx.stroke();
  const dot = (dist, color, r, ring) => {
    const idx = Math.floor(((dist % G.track.length) + G.track.length) % G.track.length / SEG) % G.track.mapPts.length;
    const [px, py] = G.track.mapPts[idx];
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(mx + px * mw, my + py * mh, r, 0, 7); ctx.fill();
    if (ring) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
  };
  for (const r of G.rivals) dot(r.dist, r.color, 5, false);
  dot(playerDist(), '#ffb03a', 7.5, true);
  text(G.theme.name.toUpperCase(), mx + mw / 2, my + mh + 2, 14, 'rgba(255,233,196,0.9)');
  // Speedometer, bottom right.
  const sx = W - 128, sy = H - 108;
  panel(sx - 92, sy - 78, 184, 148, 0.55);
  const kmh = Math.round(Math.abs(G.speed) / MAX_SPEED * 148);
  ctx.strokeStyle = 'rgba(255,240,220,0.25)'; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(sx, sy + 12, 62, Math.PI * 0.78, Math.PI * 2.22); ctx.stroke();
  ctx.strokeStyle = G.boostT > 0 ? '#ff7a2a' : '#ffd166';
  ctx.beginPath(); ctx.arc(sx, sy + 12, 62, Math.PI * 0.78, Math.PI * (0.78 + 1.44 * clamp(Math.abs(G.speed) / (MAX_SPEED * 1.34), 0, 1))); ctx.stroke();
  outlinedText(String(kmh), sx, sy + 4, 46, '#fff7e8');
  text('km/h', sx, sy + 38, 16, 'rgba(255,233,196,0.85)');
  // Item slot above the speedometer.
  const ix = W - 128, iy = H - 272;
  panel(ix - 62, iy - 52, 124, 104, 0.62);
  if (G.roulette > 0) {
    const spinItems = Object.values(ITEMS);
    const cur = spinItems[Math.floor(G.time * 14) % spinItems.length];
    text(cur.icon, ix, iy - 12, 52, cur.color);
    text('···', ix, iy + 30, 22, '#ffe9c4');
  } else if (G.item) {
    const item = ITEMS[G.item];
    const pulse = 1 + Math.sin(G.time * 5) * 0.06;
    text(item.icon, ix, iy - 14, 54 * pulse, item.color);
    text(item.name.toUpperCase(), ix, iy + 28, 14.5, '#fff7e8');
  } else {
    text('★', ix, iy - 12, 44, 'rgba(255,233,196,0.35)');
    text('NO ITEM', ix, iy + 28, 14.5, 'rgba(255,233,196,0.55)');
  }
  // Drift charge bar under the kart.
  if (G.drifting || G.driftCharge > 0) {
    const bw = 300, bx = W / 2 - bw / 2, by = H - 34;
    panel(bx - 8, by - 44, bw + 16, 62, 0.72);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    roundRect(bx, by - 7, bw, 14, 7); ctx.fill();
    const frac = clamp(G.driftCharge / 1.15, 0, 1);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, '#57c8ff'); grad.addColorStop(0.55, '#ffd166'); grad.addColorStop(1, '#ff7a2a');
    ctx.fillStyle = grad;
    if (frac > 0.01) { roundRect(bx, by - 7, bw * frac, 14, 7); ctx.fill(); }
    text(G.driftCharge > 1.15 ? 'RELEASE FOR EMBER BOOST!' : G.driftCharge > 0.5 ? 'BOOST READY — RELEASE!' : 'DRIFTING…', W / 2, by - 30, 17, '#ffd166');
  }
  // Countdown lights, centre.
  if (G.mode === 'countdown') {
    const lit = clamp(3 - Math.floor(G.countdown - 0.6), 0, 3);
    panel(W / 2 - 150, 150, 300, 118, 0.66);
    text(G.theme.name.toUpperCase(), W / 2, 178, 26, '#ffd166');
    for (let i = 0; i < 3; i++) {
      const lx = W / 2 + (i - 1) * 76, ly = 228;
      ctx.fillStyle = '#181820';
      ctx.beginPath(); ctx.arc(lx, ly, 30, 0, 7); ctx.fill();
      ctx.fillStyle = i < lit ? '#ff3b30' : '#4a2a30';
      ctx.beginPath(); ctx.arc(lx, ly, 24, 0, 7); ctx.fill();
      if (i < lit) {
        ctx.fillStyle = 'rgba(255,90,80,0.35)';
        ctx.beginPath(); ctx.arc(lx, ly, 36, 0, 7); ctx.fill();
      }
    }
  }
  // Banner.
  if (G.bannerT > 0 && G.banner) {
    const a = clamp(G.bannerT / 0.4, 0, 1);
    ctx.globalAlpha = a;
    outlinedText(G.banner, W / 2, 196, G.banner.length > 14 ? 54 : 72, '#ffd166');
    if (G.subBanner) outlinedText(G.subBanner, W / 2, 248, 26, '#fff7e8');
    ctx.globalAlpha = 1;
  }
  if (G.paused) {
    ctx.fillStyle = 'rgba(10,5,24,0.55)'; ctx.fillRect(0, 0, W, H);
    outlinedText('PAUSED', W / 2, H / 2 - 30, 64, '#fff7e8');
    text('P resume · R restart race · M mute', W / 2, H / 2 + 30, 22, '#ffe9c4');
  }
}

// --------------------------------------------------------------------- screens
function renderMenu() {
  renderWorld();
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(16,6,36,0.42)');
  grad.addColorStop(0.55, 'rgba(16,6,36,0.18)');
  grad.addColorStop(1, 'rgba(16,6,36,0.66)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  outlinedText('SULFUR BAY', W / 2, 92, 92, '#ffd166');
  outlinedText('KART GP', W / 2, 172, 92, '#fff7e8');
  text('— THE EMBER CUP —', W / 2, 228, 30, '#ffb03a');
  text('Three races · seven rivals · one champion to dethrone: Captain Vex ♛', W / 2, 264, 21, '#ffe9c4');
  // Race cards.
  THEMES.forEach((t, i) => {
    const cw = 356, ch = 128, cx = W / 2 + (i - 1) * (cw + 22) - cw / 2, cy = 300;
    const picked = G.menuPick === i;
    panel(cx, cy, cw, ch, picked ? 0.82 : 0.58);
    if (picked) { ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3.4; roundRect(cx, cy, cw, ch, 14); ctx.stroke(); }
    const skyGrad = ctx.createLinearGradient(cx, cy + 12, cx, cy + 62);
    t.sky.forEach((c, j) => skyGrad.addColorStop(j / (t.sky.length - 1), c));
    ctx.fillStyle = skyGrad;
    roundRect(cx + 14, cy + 12, cw - 28, 50, 9); ctx.fill();
    ctx.fillStyle = t.sun;
    ctx.beginPath(); ctx.arc(cx + cw - 64, cy + 44, t.night ? 11 : 15, 0, 7); ctx.fill();
    text(`${i + 1} · ${t.name}`, cx + cw / 2, cy + 86, 27, picked ? '#ffd166' : '#fff7e8');
    text(t.sub, cx + cw / 2, cy + 112, 16.5, 'rgba(255,233,196,0.85)');
  });
  // Start button.
  const bw = 430, bh = 72, bx = W / 2 - bw / 2, by = 462;
  const hover = mouse.x > bx && mouse.x < bx + bw && mouse.y > by && mouse.y < by + bh;
  const btnGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
  btnGrad.addColorStop(0, hover ? '#ffb03a' : '#f28c28');
  btnGrad.addColorStop(1, '#c63b2e');
  ctx.fillStyle = btnGrad;
  roundRect(bx, by, bw, bh, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,210,0.8)'; ctx.lineWidth = 2.4; ctx.stroke();
  text('▶  START THE CUP', W / 2, by + bh / 2 + 2, 34, '#fff7e8');
  panel(W / 2 - 520, 558, 1040, 118, 0.6);
  text('↑/W accelerate · ←→/AD or mouse steer · ↓/S brake · SHIFT drift → release for boost · SPACE/click item', W / 2, 588, 20.5, '#ffe9c4');
  text('Grab ★ star boxes: Ember Boost » · Aegis Shell ◉ · Seeker Spark ✦ · Tar Slick ● — rivals fire back!', W / 2, 620, 20.5, '#ffe9c4');
  text('Pick a starting race with 1·2·3 or a click, then ENTER. P pause · M mute', W / 2, 650, 18, 'rgba(255,233,196,0.75)');
}

function cupTable() {
  return Object.entries(G.cupPoints)
    .map(([name, pts]) => ({
      name, pts,
      color: name === 'YOU' ? PLAYER_DEF.color : RIVAL_DEFS.find((r) => r.name === name).color,
      isPlayer: name === 'YOU',
    }))
    .sort((a, b) => b.pts - a.pts);
}

function renderResults() {
  renderWorld();
  ctx.fillStyle = 'rgba(12,5,28,0.58)';
  ctx.fillRect(0, 0, W, H);
  outlinedText(G.finishPlace === 1 ? '🏆 YOU WIN!' : `FINISHED ${ordinal(G.finishPlace).toUpperCase()}`, W / 2, 84, 62, G.finishPlace === 1 ? '#ffd166' : '#fff7e8');
  text(`${G.theme.name} · your time ${fmtTime(G.raceTime)} · best lap ${fmtTime(G.bestLap)}`, W / 2, 132, 22, '#ffe9c4');
  // Race results left, cup standings right.
  const drawTable = (title, rows, x, fmt) => {
    panel(x, 168, 470, 8 * 40 + 64, 0.72);
    text(title, x + 235, 196, 24, '#ffd166');
    rows.forEach((row, i) => {
      const y = 238 + i * 40;
      if (row.isPlayer) {
        ctx.fillStyle = 'rgba(255,176,58,0.26)';
        roundRect(x + 12, y - 17, 446, 34, 9); ctx.fill();
      }
      text(ordinal(i + 1), x + 44, y, 21, 'rgba(255,240,220,0.85)');
      ctx.fillStyle = row.color;
      ctx.beginPath(); ctx.arc(x + 92, y, 9, 0, 7); ctx.fill();
      text(row.name + (row.name === 'Captain Vex' ? ' ♛' : ''), x + 114, y, 21, row.isPlayer ? '#ffd166' : '#fff7e8', 'left', row.isPlayer ? 900 : 700);
      text(fmt(row), x + 446, y, 20, '#ffe9c4', 'right');
    });
  };
  drawTable(`${G.theme.name.toUpperCase()} RESULT`, G.results, 110, (r) => `${fmtTime(r.time)}  +${r.points}`);
  drawTable('EMBER CUP STANDINGS', cupTable(), W - 580, (r) => `${r.pts} pts`);
  const last = G.raceIndex >= THEMES.length - 1;
  text(last ? 'ENTER — cup ceremony' : `ENTER / click — next race: ${THEMES[G.raceIndex + 1].name}`, W / 2, H - 52, 26, '#ffd166');
}

function renderCup() {
  renderWorld();
  ctx.fillStyle = 'rgba(12,5,28,0.6)';
  ctx.fillRect(0, 0, W, H);
  const table = cupTable();
  const champ = table[0];
  outlinedText(champ.isPlayer ? '🏆 EMBER CUP CHAMPION!' : `${champ.name.toUpperCase()} TAKES THE CUP`, W / 2, 96, champ.isPlayer ? 64 : 52, '#ffd166');
  text(champ.isPlayer ? 'Captain Vex dethroned — the bay is yours.' : 'Vex keeps the crown… this time. Run it back!', W / 2, 150, 23, '#ffe9c4');
  panel(W / 2 - 300, 190, 600, 8 * 44 + 56, 0.74);
  table.forEach((row, i) => {
    const y = 238 + i * 44;
    if (row.isPlayer) {
      ctx.fillStyle = 'rgba(255,176,58,0.26)';
      roundRect(W / 2 - 284, y - 19, 568, 38, 9); ctx.fill();
    }
    text(i === 0 ? '🏆' : ordinal(i + 1), W / 2 - 238, y, 24, '#ffd166');
    ctx.fillStyle = row.color;
    ctx.beginPath(); ctx.arc(W / 2 - 178, y, 10, 0, 7); ctx.fill();
    text(row.name + (row.name === 'Captain Vex' ? ' ♛' : ''), W / 2 - 152, y, 24, row.isPlayer ? '#ffd166' : '#fff7e8', 'left', row.isPlayer ? 900 : 700);
    text(`${row.pts} pts`, W / 2 + 262, y, 23, '#ffe9c4', 'right');
  });
  text('ENTER / click — race the cup again', W / 2, H - 48, 26, '#ffd166');
}

function render() {
  if (G.mode === 'menu') renderMenu();
  else if (G.mode === 'results') renderResults();
  else if (G.mode === 'cup') renderCup();
  else { renderWorld(); renderHUD(); }
  if (G.mode !== 'menu' && G.mode !== 'results' && G.mode !== 'cup' && G.bannerT > 0 && G.mode === 'race') { /* banner in HUD */ }
}

// --------------------------------------------------------------------- input
function startCup(fromRace) {
  resetCup();
  setupRace(fromRace);
}
function advance() {
  if (G.mode === 'menu') startCup(G.menuPick);
  else if (G.mode === 'results') {
    if (G.raceIndex >= THEMES.length - 1) { G.mode = 'cup'; AudioSys.fanfare(); }
    else setupRace(G.raceIndex + 1);
  } else if (G.mode === 'cup') { G.mode = 'menu'; setupRace(G.menuPick); G.mode = 'menu'; }
}

addEventListener('keydown', (e) => {
  AudioSys.init();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'KeyE') {
    if (G.mode === 'race') usePlayerItem();
    else advance();
  }
  if (e.code === 'Enter') advance();
  if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
    if (G.mode === 'menu') { G.menuPick = Number(e.code.slice(-1)) - 1; setupRace(G.menuPick); G.mode = 'menu'; }
  }
  if (e.code === 'KeyP' && (G.mode === 'race' || G.mode === 'countdown')) G.paused = !G.paused;
  if (e.code === 'KeyM') { AudioSys.muted = !AudioSys.muted; showBanner(AudioSys.muted ? 'SOUND OFF' : 'SOUND ON', '', 0.9); }
  if (e.code === 'KeyR' && G.mode !== 'menu') setupRace(G.raceIndex);
  if (e.code === 'Escape' && G.mode !== 'menu') { setupRace(G.menuPick); G.mode = 'menu'; }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}
canvas.addEventListener('pointermove', (e) => {
  const p = canvasPos(e);
  mouse.x = p.x; mouse.y = p.y; mouse.active = 2.5;
});
canvas.addEventListener('pointerdown', (e) => {
  AudioSys.init();
  const p = canvasPos(e);
  mouse.x = p.x; mouse.y = p.y; mouse.down = true; mouse.active = 2.5;
  if (G.mode === 'menu') {
    // Race cards pick the starting race; the big button starts.
    let picked = -1;
    THEMES.forEach((t, i) => {
      const cw = 356, cx = W / 2 + (i - 1) * (cw + 22) - cw / 2;
      if (p.x > cx && p.x < cx + cw && p.y > 300 && p.y < 428) picked = i;
    });
    if (picked >= 0) { G.menuPick = picked; setupRace(picked); G.mode = 'menu'; return; }
    advance();
  } else if (G.mode === 'race') usePlayerItem();
  else advance();
});
addEventListener('pointerup', () => { mouse.down = false; });

// --------------------------------------------------------------------- shots
// Deterministic staged scenes for the entry screenshots (?shot=grid|item|drift|
// finish): real game state, real rendering — the same code a player sees.
function stageShot(name) {
  resetCup();
  if (name === 'grid') {
    setupRace(0);
    G.mode = 'countdown'; G.countdown = 1.4; // two red lights lit
    G.raceTime = 0;
  } else if (name === 'item') {
    setupRace(0);
    G.mode = 'race';
    G.lap = 2; G.raceTime = 41.26; G.bestLap = 38.94; G.lapStart = 38.94;
    G.position = SEG * 26; G.playerX = -0.1; G.speed = MAX_SPEED * 0.93;
    G.item = 'seeker';
    const pd = playerDist();
    const lanes = [-0.08, -0.58, 0.62, 0.7, -0.75, 0.2, -0.4];
    const gaps = [15, 9.5, 5, -7, -13, -19, -26];
    G.rivals.forEach((r, i) => { r.dist = pd + SEG * gaps[i]; r.lane = lanes[i]; r.speed = MAX_SPEED * 0.9; });
    G.rivals[0].shieldT = 5; // Vex ahead, shielded
    showBanner('LAP 2', 'Seeker Spark ready — SPACE to fire!', 99);
    G.bannerT = 99;
  } else if (name === 'drift') {
    setupRace(1);
    G.mode = 'race';
    G.lap = 2; G.raceTime = 57.83; G.bestLap = 40.12; G.lapStart = 40.12;
    // Park on a fast left-hander of Pinefall Ridge.
    const segIdx = G.track.segments.findIndex((s, i) => i > 60 && s.curve < -4.2);
    G.position = (segIdx > 0 ? segIdx : 80) * SEG;
    G.playerX = 0.34; G.speed = MAX_SPEED * 0.9;
    G.drifting = true; G.driftDir = -1; G.driftCharge = 1.28; G.lean = -0.5; G.steerVis = -1;
    G.item = 'boost';
    const pd = playerDist();
    const gaps = [6.5, 12, -6, -12, -18, -24, -30];
    G.rivals.forEach((r, i) => { r.dist = pd + SEG * gaps[i]; r.lane = [-0.55, 0.4, -0.2, 0.65, -0.7, 0.15, -0.35][i]; r.speed = MAX_SPEED * 0.88; });
    for (let i = 0; i < 20; i++) spawnParticle(i % 3 ? 'smoke' : 'spark', G.playerX + (i % 2 ? 0.34 : -0.3) - i * 0.008, SEG * (0.4 + i * 0.09));
    showBanner('EMBER DRIFT!', 'Release SHIFT for the boost', 99);
    G.bannerT = 99;
  } else if (name === 'finish') {
    setupRace(2);
    G.mode = 'race';
    G.lap = 3; G.raceTime = 118.42; G.bestLap = 39.57; G.lapStart = 79.1;
    G.position = SEG * 1;
    G.playerX = 0.12; G.speed = MAX_SPEED * 1.24;
    G.boostT = 1.1; G.shieldT = 4; G.camKick = 1; G.item = 'shell';
    const pd = playerDist();
    const gaps = [7, 3.6, -6, -11, -16, -21, -27];
    G.rivals.forEach((r, i) => { r.dist = pd + SEG * gaps[i]; r.lane = [0.55, -0.6, 0.65, -0.3, 0.45, -0.75, 0.25][i]; r.speed = MAX_SPEED * 0.94; });
    G.rivals[0].boostT = 1;
    showBanner('FINAL LAP!', 'The gantry is in sight — catch Vex!', 99);
    G.bannerT = 99;
  }
  // Freeze the staged moment: render only, with a breath of ambient time.
  G.frozen = true;
}

// --------------------------------------------------------------------- boot
resetCup();
setupRace(0);
G.mode = 'menu';
if (SHOT) stageShot(SHOT);
if (AUTO) { startCup(0); }

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (G.frozen) {
    G.time += dt * 0.25; // flags wave, crowd bobs, boxes glow — the race holds still
    render();
    return;
  }
  const steps = Math.max(1, Math.round(TIME_SCALE));
  for (let i = 0; i < steps; i++) update(dt);
  render();
}
requestAnimationFrame(frame);

// Test hook: lets a headless play-test read the race state (not used in play).
window.__kart = { G, standings, playerPlace, setupRace, startCup, usePlayerItem, MAX_SPEED };
