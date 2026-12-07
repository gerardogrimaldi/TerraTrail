import { Game, type GameEvent } from './core/game.ts';
import { LEVELS, project } from './core/levels.ts';
import { World3D, HEX, dark } from './world3d.ts';
import { KINDS, type Kind } from './characters.ts';

// ---------- dom ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('game');
const fx = $<HTMLCanvasElement>('fx');
const fctx = fx.getContext('2d')!;
const mini = $<HTMLCanvasElement>('mini');
const mctx = mini.getContext('2d')!;
const hud = $('hud');
const menu = $('menu');
const result = $('result');
const hint = $('hint');
const world = new World3D(cv);

let dpr = 1;
let vw = 0;
let vh = 0;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  vw = innerWidth;
  vh = innerHeight;
  world.resize(vw, vh);
  fx.width = Math.round(vw * dpr);
  fx.height = Math.round(vh * dpr);
  mini.width = mini.height = Math.round(110 * dpr);
}
addEventListener('resize', resize);
resize();

// ---------- saved progress ----------
const SAVE = 'terratrail.best';
const best: Record<string, number> = JSON.parse(localStorage.getItem(SAVE) || '{}');
const KIND_SAVE = 'terratrail.buddy';
world.myKind = (localStorage.getItem(KIND_SAVE) as Kind) || 'cat';

// ---------- game state ----------
let game: Game | null = null;
let levelIdx = 0;
let countryPath = new Path2D();
let endTimer = 0;
let lastWhy = '';
/** the round waits for your first move */
let started = false;

interface Floater { x: number; y: number; text: string; life: number; c: string }
let floats: Floater[] = [];

function startLevel(i: number) {
  levelIdx = i;
  const q = new URLSearchParams(location.search);
  game = new Game(LEVELS[i], Number(q.get('seed')) || Date.now());
  countryPath = new Path2D();
  game.poly.forEach(([x, y], k) => (k ? countryPath.lineTo(x, y) : countryPath.moveTo(x, y)));
  countryPath.closePath();
  world.setLevel(game);
  floats = [];
  endTimer = 0;
  $('title').textContent = `${i + 1}. ${LEVELS[i].name}`;
  $('mark').style.left = `${LEVELS[i].target * 100}%`;
  menu.hidden = true;
  result.hidden = true;
  hud.hidden = false;
  hint.classList.remove('gone');
  hintShown = performance.now();
  anchor = null;
  started = false;
}

// ---------- input: drag anywhere, the direction your finger moves is where you go ----------
let anchor: { x: number; y: number } | null = null;
let hintShown = 0;
const DRAG = 6;

cv.addEventListener('pointerdown', (e) => {
  anchor = { x: e.clientX, y: e.clientY };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (!game) return;
  if (anchor) {
    const dx = e.clientX - anchor.x;
    const dy = e.clientY - anchor.y;
    const d = Math.hypot(dx, dy);
    if (d > DRAG) {
      game.setWant(screenAngle(dx, dy));
      // the anchor trails the finger, so small swipes change direction right away
      anchor.x += (dx * (d - DRAG)) / d;
      anchor.y += (dy * (d - DRAG)) / d;
      hideHint();
    }
  } else if (e.pointerType === 'mouse') {
    // on a computer you can also just point: you head toward the cursor
    const [px, py] = world.toScreen(game.me.x, 0.5, game.me.y, vw, vh);
    const dx = e.clientX - px;
    const dy = e.clientY - py;
    if (Math.hypot(dx, dy) > 20) {
      game.setWant(screenAngle(dx, dy));
      hideHint();
    }
  }
});
const lift = () => (anchor = null);
cv.addEventListener('pointerup', lift);
cv.addEventListener('pointercancel', lift);

/** the camera looks north at a tilt, so screen up is a bit shorter than screen sideways */
function screenAngle(dx: number, dy: number) {
  return Math.atan2(dy / Math.sin(1.0), dx);
}

const keys = new Set<string>();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  steerKeys();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
function steerKeys() {
  if (!game) return;
  const x = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  const y = (keys.has('arrowdown') || keys.has('s') ? 1 : 0) - (keys.has('arrowup') || keys.has('w') ? 1 : 0);
  if (x || y) {
    game.setWant(Math.atan2(y, x));
    hideHint();
  }
}
function hideHint() {
  started = true;
  if (performance.now() - hintShown > 600) hint.classList.add('gone');
}

// ---------- events ----------
function handle(e: GameEvent, g: Game) {
  if (e.type === 'die') {
    world.burst(e.x, e.y, e.id, 50);
    if (e.id === 1) {
      const killer = e.by > 1 ? g.players[e.by - 1].name : '';
      lastWhy = {
        border: 'You fell into the sea.',
        self: 'You crossed your own trail.',
        cut: `${killer} cut your trail.`,
        crash: `You bumped into ${killer} while out of your land.`,
        swallowed: `${killer} swallowed all your land.`,
      }[e.why];
    } else if (e.by === 1) {
      floats.push({ x: e.x, y: e.y, text: `${g.players[e.id - 1].name} out!`, life: 0, c: '#ffffff' });
    }
  } else if (e.type === 'capture') {
    const pct = (e.gain / g.insideCount) * 100;
    if (e.id === 1) {
      world.burst(g.me.x, g.me.y, 1, Math.min(60, 12 + Math.round(pct * 10)), 0.8);
      if (pct >= 0.1) floats.push({ x: g.me.x, y: g.me.y, text: `+${pct.toFixed(1)}%`, life: 0, c: '#ffe066' });
    }
  }
}

// ---------- names and floating text over the 3D view ----------
function drawOverlay(g: Game, dt: number) {
  const W = fx.width;
  const H = fx.height;
  fctx.setTransform(1, 0, 0, 1, 0, 0);
  fctx.clearRect(0, 0, W, H);
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  fctx.textAlign = 'center';
  fctx.textBaseline = 'middle';
  fctx.lineJoin = 'round';
  fctx.font = '900 19px system-ui, sans-serif';
  for (const p of g.players) {
    if (!p.alive) continue;
    const [x, y, ok] = world.toScreen(p.x, 4.4, p.y, vw, vh);
    if (!ok || x < -60 || y < -60 || x > vw + 60 || y > vh + 60) continue;
    // chunky name: thick white outline, a soft drop shadow, filled with the player's deep color
    const c = dark(p.id);
    fctx.lineWidth = 7;
    fctx.strokeStyle = 'rgba(60,40,90,0.25)';
    fctx.strokeText(p.name, x, y + 2.5);
    fctx.strokeStyle = '#ffffff';
    fctx.strokeText(p.name, x, y);
    fctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
    fctx.fillText(p.name, x, y);
  }
  fctx.font = '900 22px system-ui, sans-serif';
  for (const f of floats) {
    f.life += dt;
    const [x, y] = world.toScreen(f.x, 3.6 + f.life * 2.2, f.y, vw, vh);
    fctx.globalAlpha = Math.max(0, 1 - f.life / 1.3);
    fctx.lineWidth = 5;
    fctx.strokeStyle = 'rgba(60,40,90,0.6)';
    fctx.strokeText(f.text, x, y);
    fctx.fillStyle = f.c;
    fctx.fillText(f.text, x, y);
  }
  fctx.globalAlpha = 1;
  floats = floats.filter((f) => f.life < 1.3);
}

// ---------- hud ----------
let hudT = 0;
function updateHud(g: Game) {
  const pct = g.share(1) * 100;
  $('pct').textContent = `${pct < 10 ? pct.toFixed(1) : pct.toFixed(0)}%`;
  $('fill').style.width = `${Math.min(100, pct)}%`;
  const ranked = g.players.filter((p) => p.alive).sort((a, b) => g.count[b.id] - g.count[a.id]);
  const top = ranked.slice(0, 5);
  if (g.me.alive && !top.includes(g.me)) top.push(g.me);
  $('board').innerHTML = top
    .map((p) => `<li class="${p.human ? 'me' : ''}"><i style="background:${HEX[(p.id - 1) % HEX.length]}"></i><span>${ranked.indexOf(p) + 1}. ${p.name}</span>${(g.share(p.id) * 100).toFixed(1)}%</li>`)
    .join('');
  // minimap
  const m = mini.width;
  const k = (m - 8 * dpr) / Math.max(g.W, g.H);
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.clearRect(0, 0, m, m);
  mctx.setTransform(k, 0, 0, k, (m - g.W * k) / 2, (m - g.H * k) / 2);
  mctx.fillStyle = '#f4f7e4';
  mctx.fill(countryPath);
  mctx.imageSmoothingEnabled = true;
  mctx.drawImage(world.minimapSource(), 0, 0, g.W, g.H);
  if (g.me.alive) {
    mctx.fillStyle = '#fff';
    mctx.strokeStyle = '#3c2a5a';
    mctx.lineWidth = 1 / k;
    mctx.beginPath();
    mctx.arc(g.me.x, g.me.y, (3 * dpr) / k, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
  }
}

// ---------- screens ----------
function showMenu() {
  game = null;
  hud.hidden = true;
  result.hidden = true;
  menu.hidden = false;
  fctx.clearRect(0, 0, fx.width, fx.height);
  const pick = $('buddies');
  pick.innerHTML = '';
  for (const k of KINDS) {
    const b = document.createElement('button');
    b.className = 'buddy' + (k.id === world.myKind ? ' on' : '');
    b.innerHTML = `<span>${k.icon}</span><small>${k.name}</small>`;
    b.onclick = () => {
      world.myKind = k.id;
      localStorage.setItem(KIND_SAVE, k.id);
      pick.querySelectorAll('.buddy').forEach((e) => e.classList.remove('on'));
      b.classList.add('on');
    };
    pick.appendChild(b);
  }
  const box = $('levels');
  box.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const b = document.createElement('button');
    b.className = 'lvl';
    const got = best[lv.name];
    b.innerHTML = `<span class="num">${i + 1}</span>${got !== undefined && got >= lv.target ? '<span class="done">✓</span>' : ''}<canvas></canvas><b>${lv.name}</b><small>Claim ${Math.round(lv.target * 100)}% · ${lv.bots} rivals</small>`;
    box.appendChild(b);
    const c = b.querySelector('canvas')!;
    requestAnimationFrame(() => drawShape(c, i));
    b.onclick = () => startLevel(i);
  });
}

function drawShape(c: HTMLCanvasElement, i: number) {
  const w = (c.width = c.clientWidth * dpr);
  const h = (c.height = c.clientHeight * dpr);
  const { W, H, poly } = project(LEVELS[i], 100, 3);
  const k = Math.min(w / W, h / H) * 0.92;
  const g = c.getContext('2d')!;
  g.setTransform(k, 0, 0, k, (w - W * k) / 2, (h - H * k) / 2);
  const path = new Path2D();
  poly.forEach(([x, y], j) => (j ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  g.lineJoin = 'round';
  g.save();
  g.translate(0, 3);
  g.fillStyle = '#e2b77d';
  g.fill(path);
  g.restore();
  g.fillStyle = HEX[(i + 1) % HEX.length];
  g.fill(path);
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 1.2;
  g.stroke(path);
}

function showResult(g: Game) {
  const lv = g.level;
  const pct = g.share(1) * 100;
  const prev = best[lv.name] ?? 0;
  if (g.status === 'won' || pct / 100 > prev) {
    best[lv.name] = Math.max(prev, g.status === 'won' ? lv.target : pct / 100);
    localStorage.setItem(SAVE, JSON.stringify(best));
  }
  const won = g.status === 'won';
  const last = levelIdx === LEVELS.length - 1;
  $('rTitle').textContent = won ? (last ? 'World conquered! 🌍' : `${lv.name} is yours!`) : 'Oops!';
  $('rText').innerHTML = won
    ? `You claimed ${pct.toFixed(1)}% in ${Math.round(g.time)}s` + (g.me.kills ? ` and knocked out ${g.me.kills} rival${g.me.kills > 1 ? 's' : ''}.` : '.')
    : `${lastWhy}<br>You had ${pct.toFixed(1)}% of ${Math.round(lv.target * 100)}%.`;
  $('rNext').hidden = !won || last;
  $('rRetry').textContent = won ? 'Play again' : 'Try again';
  result.hidden = false;
}

$('rNext').onclick = () => startLevel(levelIdx + 1);
$('rRetry').onclick = () => startLevel(levelIdx);
$('rMenu').onclick = showMenu;
$('back').onclick = showMenu;

// ---------- loop ----------
let last = performance.now();
let acc = 0;
const FIXED = 1 / 60;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const g = game;
  if (g) {
    if (started) acc += dt;
    while (acc >= FIXED) {
      g.step(FIXED);
      for (const e of g.drainEvents()) handle(e, g);
      acc -= FIXED;
    }
    world.render(dt);
    drawOverlay(g, dt);
    hudT -= dt;
    if (hudT <= 0) {
      hudT = 0.2;
      updateHud(g);
    }
    if (g.status !== 'playing') {
      endTimer += dt;
      if (endTimer > 1 && result.hidden) {
        updateHud(g);
        showResult(g);
      }
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const startAt = Number(new URLSearchParams(location.search).get('level'));
if (new URLSearchParams(location.search).has('sheet')) {
  menu.hidden = true;
  world.showcase();
  const spin = () => {
    world.renderShowcase();
    requestAnimationFrame(spin);
  };
  spin();
} else if (startAt >= 1 && startAt <= LEVELS.length) startLevel(startAt - 1);
else showMenu();
