import { Game, type Player, type GameEvent } from './core/game.ts';
import { LEVELS, project } from './core/levels.ts';

// ---------- colors ----------
const HEX = ['#2f80ff', '#ff5a5f', '#ffb400', '#00c48c', '#a35cff', '#ff7ac6', '#00b8d9', '#ff8a3d', '#7bc043', '#e94f37', '#8d6e63', '#5c6bc0', '#26a69a', '#d4a017'];
type RGB = [number, number, number];
const hexRgb = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t].map(Math.round) as RGB;
const css = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const BASE = HEX.map(hexRgb);
const DARK = BASE.map((c) => mix(c, [0, 0, 0], 0.32));
const LIGHT = BASE.map((c) => mix(c, [255, 255, 255], 0.42));
const color = (id: number) => BASE[(id - 1) % BASE.length];
const dark = (id: number) => DARK[(id - 1) % DARK.length];
const light = (id: number) => LIGHT[(id - 1) % LIGHT.length];

// ---------- dom ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('game');
const ctx = cv.getContext('2d')!;
const mini = $<HTMLCanvasElement>('mini');
const mctx = mini.getContext('2d')!;
const hud = $('hud');
const menu = $('menu');
const result = $('result');
const hint = $('hint');

let dpr = 1;
let vw = 0;
let vh = 0;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  vw = innerWidth;
  vh = innerHeight;
  cv.width = Math.round(vw * dpr);
  cv.height = Math.round(vh * dpr);
  mini.width = mini.height = Math.round(110 * dpr);
}
addEventListener('resize', resize);
resize();

// ---------- saved progress ----------
const SAVE = 'terratrail.best';
const best: Record<string, number> = JSON.parse(localStorage.getItem(SAVE) || '{}');

// ---------- game state ----------
let game: Game | null = null;
let levelIdx = 0;
let countryPath = new Path2D();
let terr: HTMLCanvasElement;
let terrDark: HTMLCanvasElement;
let img: ImageData;
let imgDark: ImageData;
const cam = { x: 0, y: 0 };
let endTimer = 0;
let lastWhy = '';
/** the round waits for your first move */
let started = false;

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; c: RGB; s: number }
interface Floater { x: number; y: number; text: string; life: number; c: string }
let parts: Particle[] = [];
let floats: Floater[] = [];

function offscreen(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function startLevel(i: number) {
  levelIdx = i;
  const q = new URLSearchParams(location.search);
  game = new Game(LEVELS[i], Number(q.get('seed')) || Date.now());
  countryPath = new Path2D();
  game.poly.forEach(([x, y], k) => (k ? countryPath.lineTo(x, y) : countryPath.moveTo(x, y)));
  countryPath.closePath();
  terr = offscreen(game.W * RES, game.H * RES);
  terrDark = offscreen(game.W * RES, game.H * RES);
  img = new ImageData(game.W * RES, game.H * RES);
  imgDark = new ImageData(game.W * RES, game.H * RES);
  cam.x = game.me.x;
  cam.y = game.me.y;
  parts = [];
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

/** territory is painted at RES pixels per cell with rounded corners, then scaled up smoothly */
const RES = 4;
function paintTerritory(g: Game) {
  const { W, H, owner: o } = g;
  const PW = W * RES;
  const d = img.data;
  const dd = imgDark.data;
  d.fill(0);
  dd.fill(0);
  const put = (px: number, py: number, id: number) => {
    const k = (py * PW + px) * 4;
    const a = color(id);
    const b = dark(id);
    d[k] = a[0]; d[k + 1] = a[1]; d[k + 2] = a[2]; d[k + 3] = 255;
    dd[k] = b[0]; dd[k + 1] = b[1]; dd[k + 2] = b[2]; dd[k + 3] = 255;
  };
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : o[y * W + x]);
  const L = RES - 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const id = o[y * W + x];
      const l = at(x - 1, y), r = at(x + 1, y), u = at(x, y - 1), dn = at(x, y + 1);
      if (id) {
        // cut the outer corners round
        const tl = l !== id && u !== id, tr = r !== id && u !== id, bl = l !== id && dn !== id, br = r !== id && dn !== id;
        for (let sy = 0; sy < RES; sy++) {
          for (let sx = 0; sx < RES; sx++) {
            if ((tl && sx + sy < 2) || (tr && L - sx + sy < 2) || (bl && sx + L - sy < 2) || (br && L - sx + L - sy < 2)) continue;
            put(x * RES + sx, y * RES + sy, id);
          }
        }
      } else {
        // fill the inner corners of a neighbour's land so edges flow
        if (l && l === u) for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2 - sy; sx++) put(x * RES + sx, y * RES + sy, l);
        if (r && r === u) for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2 - sy; sx++) put(x * RES + L - sx, y * RES + sy, r);
        if (l && l === dn) for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2 - sy; sx++) put(x * RES + sx, y * RES + L - sy, l);
        if (r && r === dn) for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2 - sy; sx++) put(x * RES + L - sx, y * RES + L - sy, r);
      }
    }
  }
  terr.getContext('2d')!.putImageData(img, 0, 0);
  terrDark.getContext('2d')!.putImageData(imgDark, 0, 0);
  g.dirty = false;
}

// ---------- input: drag anywhere, the direction of your finger's movement is where you go ----------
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
      game.setWant(Math.atan2(dy, dx));
      // the anchor trails the finger, so small swipes change direction right away
      anchor.x += (dx * (d - DRAG)) / d;
      anchor.y += (dy * (d - DRAG)) / d;
      hideHint();
    }
  } else if (e.pointerType === 'mouse') {
    // on a computer you can also just point: you head toward the cursor
    const dx = e.clientX - vw / 2;
    const dy = e.clientY - vh / 2;
    if (Math.hypot(dx, dy) > 20) {
      game.setWant(Math.atan2(dy, dx));
      hideHint();
    }
  }
});
const lift = () => (anchor = null);
cv.addEventListener('pointerup', lift);
cv.addEventListener('pointercancel', lift);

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
    const c = color(e.id);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 3 + Math.random() * 9;
      parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.6 + Math.random() * 0.5, c, s: 0.3 + Math.random() * 0.4 });
    }
    if (e.id === 1) {
      const killer = e.by > 1 ? g.players[e.by - 1].name : '';
      lastWhy = {
        border: 'You drove into the sea.',
        self: 'You crossed your own trail.',
        cut: `${killer} cut your trail.`,
        crash: `You bumped into ${killer} while out of your land.`,
        swallowed: `${killer} swallowed all your land.`,
      }[e.why];
    } else if (e.by === 1) {
      floats.push({ x: e.x, y: e.y - 1.5, text: `${g.players[e.id - 1].name} out!`, life: 0, c: '#fff' });
    }
  } else if (e.type === 'capture' && e.id === 1) {
    const pct = (e.gain / g.insideCount) * 100;
    if (pct >= 0.1) floats.push({ x: g.me.x, y: g.me.y - 1.8, text: `+${pct.toFixed(1)}%`, life: 0, c: '#ffe066' });
  }
}

// ---------- drawing ----------
function draw(g: Game, dt: number) {
  const S = Math.max(9, Math.min(22, Math.min(vw, vh) / 36)) * dpr;
  const me = g.me;
  if (me.alive) {
    const k = Math.min(1, dt * 7);
    cam.x += (me.x - cam.x) * k;
    cam.y += (me.y - cam.y) * k;
  }
  const W = cv.width;
  const H = cv.height;
  const x0 = cam.x - W / 2 / S;
  const y0 = cam.y - H / 2 / S;
  const x1 = cam.x + W / 2 / S;
  const y1 = cam.y + H / 2 / S;

  // sea
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sea = ctx.createLinearGradient(0, 0, 0, H);
  sea.addColorStop(0, '#4fa8e6');
  sea.addColorStop(1, '#3184c8');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, W, H);

  ctx.setTransform(S, 0, 0, S, W / 2 - cam.x * S, H / 2 - cam.y * S);

  // little waves
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 0.18;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const t = g.time;
  for (let gy = Math.floor(y0 / 7) * 7; gy < y1 + 7; gy += 7) {
    const off = (gy / 7) % 2 ? 3.5 : 0;
    for (let gx = Math.floor(x0 / 7) * 7 - 7; gx < x1 + 7; gx += 7) {
      const x = gx + off + Math.sin(t * 0.8 + gy * 0.3) * 0.8;
      ctx.moveTo(x - 1, gy);
      ctx.quadraticCurveTo(x - 0.5, gy - 0.5, x, gy);
      ctx.quadraticCurveTo(x + 0.5, gy + 0.5, x + 1, gy);
    }
  }
  ctx.stroke();

  // the country: foam, a paper-thick edge, then the land
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2.2 + Math.sin(t * 1.5) * 0.3;
  ctx.stroke(countryPath);
  ctx.save();
  ctx.translate(0, 0.9);
  ctx.fillStyle = '#c8b78f';
  ctx.fill(countryPath);
  ctx.restore();
  ctx.fillStyle = '#f7f1e3';
  ctx.fill(countryPath);

  // faint paper grid on the land
  ctx.save();
  ctx.clip(countryPath);
  ctx.strokeStyle = 'rgba(140,110,60,0.09)';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  for (let x = Math.floor(x0 / 2) * 2; x < x1; x += 2) {
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
  }
  for (let y = Math.floor(y0 / 2) * 2; y < y1; y += 2) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();
  ctx.restore();

  // territory, with a darker edge underneath so it looks like cut paper
  if (g.dirty) paintTerritory(g);
  const sx = Math.max(0, Math.floor(x0) - 1);
  const sy = Math.max(0, Math.floor(y0) - 1);
  const sw = Math.min(g.W, Math.ceil(x1) + 2) - sx;
  const sh = Math.min(g.H, Math.ceil(y1) + 2) - sy;
  if (sw > 0 && sh > 0) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(terrDark, sx * RES, sy * RES, sw * RES, sh * RES, sx, sy + 0.45, sw, sh);
    ctx.drawImage(terr, sx * RES, sy * RES, sw * RES, sh * RES, sx, sy, sw, sh);
  }

  // trails
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of g.players) {
    if (!p.alive || p.pts.length < 2) continue;
    const path = new Path2D();
    path.moveTo(p.pts[0], p.pts[1]);
    for (let i = 2; i < p.pts.length; i += 2) path.lineTo(p.pts[i], p.pts[i + 1]);
    path.lineTo(p.x, p.y);
    ctx.save();
    ctx.translate(0, 0.25);
    ctx.strokeStyle = css(dark(p.id), 0.55);
    ctx.lineWidth = 0.8;
    ctx.stroke(path);
    ctx.restore();
    ctx.strokeStyle = css(light(p.id), 0.95);
    ctx.lineWidth = 0.8;
    ctx.stroke(path);
  }

  // players
  const alive = g.players.filter((p) => p.alive && p.x > x0 - 3 && p.x < x1 + 3 && p.y > y0 - 3 && p.y < y1 + 3);
  alive.sort((a, b) => a.y - b.y);
  for (const p of alive) drawBody(p);

  // particles
  for (const q of parts) {
    q.life += dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.vx *= 0.92;
    q.vy *= 0.92;
    const k = 1 - q.life / q.max;
    if (k <= 0) continue;
    ctx.fillStyle = css(q.c, k);
    ctx.fillRect(q.x - q.s / 2, q.y - q.s / 2, q.s, q.s);
  }
  parts = parts.filter((q) => q.life < q.max);

  // names and floating text, in screen pixels so they stay crisp
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.font = `800 ${12 * dpr}px system-ui, sans-serif`;
  const scr = (x: number, y: number) => [W / 2 + (x - cam.x) * S, H / 2 + (y - cam.y) * S];
  for (const p of alive) {
    const [px, py] = scr(p.x, p.y - 1.9);
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = 'rgba(20,30,45,0.55)';
    ctx.strokeText(p.name, px, py);
    ctx.fillStyle = '#fff';
    ctx.fillText(p.name, px, py);
  }
  ctx.font = `900 ${20 * dpr}px system-ui, sans-serif`;
  for (const f of floats) {
    f.life += dt;
    const [px, py] = scr(f.x, f.y - f.life * 1.6);
    const a = Math.max(0, 1 - f.life / 1.2);
    ctx.globalAlpha = a;
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = 'rgba(20,30,45,0.6)';
    ctx.strokeText(f.text, px, py);
    ctx.fillStyle = f.c;
    ctx.fillText(f.text, px, py);
  }
  ctx.globalAlpha = 1;
  floats = floats.filter((f) => f.life < 1.2);
}

function drawBody(p: Player) {
  const r = 0.95;
  const { x, y } = p;
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(x, y + 0.75, r * 0.95, r * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  // body: a squishy blob with a darker base
  ctx.fillStyle = css(dark(p.id));
  ctx.beginPath();
  ctx.arc(x, y + 0.3, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = css(color(p.id));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(x - 0.3, y - 0.45, 0.35, 0.2, -0.5, 0, Math.PI * 2);
  ctx.fill();
  if (p.human) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // eyes look where it's going
  const ca = Math.cos(p.ang);
  const sa = Math.sin(p.ang);
  for (const s of [-1, 1]) {
    const ex = x + ca * 0.32 - sa * 0.34 * s;
    const ey = y + sa * 0.25 + ca * 0.34 * s - 0.1;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(ex, ey, 0.27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d2b3a';
    ctx.beginPath();
    ctx.arc(ex + ca * 0.1, ey + sa * 0.1, 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- hud ----------
let hudT = 0;
function updateHud(g: Game) {
  const pct = g.share(1) * 100;
  $('pct').textContent = `${pct < 10 ? pct.toFixed(1) : pct.toFixed(0)}%`;
  $("fill").style.width = `${Math.min(100, pct)}%`;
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
  mctx.fillStyle = '#f7f1e3';
  mctx.fill(countryPath);
  mctx.imageSmoothingEnabled = true;
  mctx.drawImage(terr, 0, 0, g.W, g.H);
  if (g.me.alive) {
    mctx.fillStyle = '#fff';
    mctx.strokeStyle = '#1d2b3a';
    mctx.lineWidth = 1 / k;
    mctx.beginPath();
    mctx.arc(g.me.x, g.me.y, 3 * dpr / k, 0, Math.PI * 2);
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
  const { W, H, poly } = project(LEVELS[i], 100, 2);
  const k = Math.min(w / W, h / H) * 0.95;
  const g = c.getContext('2d')!;
  g.setTransform(k, 0, 0, k, (w - W * k) / 2, (h - H * k) / 2);
  const path = new Path2D();
  poly.forEach(([x, y], j) => (j ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  g.save();
  g.translate(0, 2.5);
  g.fillStyle = '#1f5e96';
  g.fill(path);
  g.restore();
  g.fillStyle = HEX[(i + 1) % HEX.length];
  g.fill(path);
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
  $('rTitle').textContent = won ? (last ? 'World conquered! 🌍' : `${lv.name} is yours!`) : 'Out!';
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
    draw(g, dt);
    hudT -= dt;
    if (hudT <= 0) {
      hudT = 0.2;
      updateHud(g);
    }
    if (g.status !== 'playing') {
      endTimer += dt;
      if (endTimer > 0.9 && result.hidden) {
        updateHud(g);
        showResult(g);
      }
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const startAt = Number(new URLSearchParams(location.search).get('level'));
if (startAt >= 1 && startAt <= LEVELS.length) startLevel(startAt - 1);
else showMenu();
