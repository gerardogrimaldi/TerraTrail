// The whole game, no drawing: a grid of cells, players that leave trails, loops that claim land.
import { project, type Level } from './levels.ts';

/** cells per second */
export const SPEED = 9;
/** radians per second */
export const TURN = 6.5;
/** movement is checked in steps this small (cells) */
const STEP = 0.35;
const START_R = 3;

export type Why = 'border' | 'self' | 'cut' | 'crash' | 'swallowed';
export type Mode = 'home' | 'out' | 'back' | 'hunt';

export interface Player {
  id: number;
  name: string;
  human: boolean;
  x: number;
  y: number;
  ang: number;
  /** heading the player wants; the body turns toward it */
  want: number;
  speed: number;
  alive: boolean;
  cell: number;
  /** cells of the open trail, in order */
  trail: number[];
  /** trail points for drawing: x0, y0, x1, y1... */
  pts: number[];
  kills: number;
  respawn: number;
  // bot brain
  aggro: number;
  mode: Mode;
  planned: boolean;
  a: number;
  side: number;
  l1: number;
  l2: number;
  dist: number;
  ex: number;
  ey: number;
  tx: number;
  ty: number;
  victim: number;
  tc: number;
  urgent: boolean;
  think: number;
}

export type GameEvent =
  | { type: 'die'; id: number; x: number; y: number; by: number; why: Why }
  | { type: 'capture'; id: number; gain: number; x: number; y: number };

const NAMES = ['Pixel', 'Mango', 'Rocket', 'Nova', 'Biscuit', 'Ziggy', 'Luna', 'Taco', 'Bolt', 'Pepper', 'Kiwi', 'Waffle', 'Orbit', 'Noodle', 'Comet', 'Pebble', 'Sprout', 'Jelly', 'Dash', 'Mochi', 'Blip', 'Turbo', 'Fizz', 'Clover', 'Rex', 'Tiki', 'Echo', 'Muffin', 'Zap', 'Poppy'];

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function angDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class Game {
  readonly W: number;
  readonly H: number;
  readonly poly: [number, number][];
  /** 1 where the cell is land */
  readonly inside: Uint8Array;
  readonly insideCount: number;
  /** who owns each cell (player id, 0 = nobody) */
  readonly owner: Uint8Array;
  /** whose open trail runs through each cell */
  readonly trail: Uint8Array;
  /** cells owned per player id */
  readonly count: number[];
  players: Player[] = [];
  events: GameEvent[] = [];
  status: 'playing' | 'won' | 'lost' = 'playing';
  time = 0;
  /** set when the map colors changed */
  dirty = true;
  private rng: () => number;
  private seen: Uint8Array;
  private queue: Int32Array;
  private names: string[];

  readonly level: Level;
  /** let the bot brain drive the human too (balance checks) */
  readonly auto: boolean;

  constructor(level: Level, seed = Date.now(), auto = false) {
    this.level = level;
    this.auto = auto;
    this.rng = mulberry32(seed);
    const { W, H, poly } = project(level);
    this.W = W;
    this.H = H;
    this.poly = poly;
    this.inside = new Uint8Array(W * H);
    this.owner = new Uint8Array(W * H);
    this.trail = new Uint8Array(W * H);
    this.seen = new Uint8Array(W * H);
    this.queue = new Int32Array(W * H);
    // scanline fill of the outline
    let n = 0;
    for (let y = 0; y < H; y++) {
      const yc = y + 0.5;
      const xs: number[] = [];
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if (yi > yc !== yj > yc) xs.push(xi + ((yc - yi) * (xj - xi)) / (yj - yi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x + 0.5 <= xs[k + 1] && x < W; x++) {
          this.inside[y * W + x] = 1;
          n++;
        }
      }
    }
    this.insideCount = n;
    this.count = new Array(level.bots + 2).fill(0);
    this.names = [...NAMES].sort(() => this.rng() - 0.5);
    this.players.push(this.makePlayer(1, 'You', true));
    for (let i = 0; i < level.bots; i++) this.players.push(this.makePlayer(i + 2, this.names[i], false));
    for (const p of this.players) this.spawn(p);
  }

  get me(): Player {
    return this.players[0];
  }

  share(id: number): number {
    return this.count[id] / this.insideCount;
  }

  setWant(a: number): void {
    this.me.want = a;
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  step(dt: number): void {
    if (this.status !== 'playing') return;
    this.time += dt;
    for (const p of this.players) {
      if (!p.alive) {
        if (!p.human) {
          p.respawn -= dt;
          if (p.respawn <= 0) this.respawnBot(p);
        }
        continue;
      }
      if (!p.human || this.auto) this.think(p, dt);
      this.move(p, dt);
    }
    this.headsCheck();
    if (!this.me.alive) this.status = 'lost';
    else if (this.share(1) >= this.level.target) this.status = 'won';
  }

  // ---------- setup ----------

  private makePlayer(id: number, name: string, human: boolean): Player {
    const lv = this.level;
    return {
      id, name, human, x: 0, y: 0, ang: 0, want: 0,
      speed: SPEED * (human ? 1 : lv.botSpeed),
      alive: false, cell: -1, trail: [], pts: [], kills: 0, respawn: 0,
      aggro: human ? 0.4 : lv.aggro * (0.7 + this.rng() * 0.6),
      mode: 'home', planned: false, a: 0, side: 1, l1: 0, l2: 0, dist: 0,
      ex: 0, ey: 0, tx: 0, ty: 0, victim: 0, tc: -1, urgent: false, think: 0,
    };
  }

  private free(cx: number, cy: number, r: number): boolean {
    const { W, H } = this;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const c = y * W + x;
        if (!this.inside[c] || this.owner[c] || this.trail[c]) return false;
      }
    }
    return true;
  }

  private findSpot(): [number, number] | null {
    for (let t = 0; t < 500; t++) {
      const minD = t < 200 ? 18 : t < 350 ? 10 : 4;
      const cx = Math.floor(this.rng() * this.W);
      const cy = Math.floor(this.rng() * this.H);
      if (!this.free(cx, cy, START_R + 2)) continue;
      let ok = true;
      for (const o of this.players) {
        if (o.alive && Math.hypot(o.x - cx, o.y - cy) < minD) ok = false;
      }
      if (ok) return [cx, cy];
    }
    return null;
  }

  private spawn(p: Player): boolean {
    const spot = this.findSpot();
    if (!spot) return false;
    const [cx, cy] = spot;
    const { W } = this;
    for (let dy = -START_R; dy <= START_R; dy++) {
      for (let dx = -START_R; dx <= START_R; dx++) {
        if (dx * dx + dy * dy > START_R * START_R + START_R) continue;
        const c = (cy + dy) * W + cx + dx;
        this.owner[c] = p.id;
        this.count[p.id]++;
      }
    }
    p.x = cx + 0.5;
    p.y = cy + 0.5;
    p.cell = cy * W + cx;
    p.ang = p.want = this.rng() * Math.PI * 2;
    p.alive = true;
    p.trail = [];
    p.pts = [];
    p.mode = 'home';
    p.planned = false;
    p.think = 0.3 + this.rng() * 0.6;
    this.dirty = true;
    return true;
  }

  private respawnBot(p: Player): void {
    p.name = this.names[(this.names.indexOf(p.name) + this.level.bots) % this.names.length];
    if (!this.spawn(p)) p.respawn = 1;
  }

  // ---------- movement and rules ----------

  private move(p: Player, dt: number): void {
    const d = angDiff(p.want, p.ang);
    const mt = TURN * dt;
    p.ang += Math.max(-mt, Math.min(mt, d));
    const dist = p.speed * dt;
    const n = Math.max(1, Math.ceil(dist / STEP));
    const sx = (Math.cos(p.ang) * dist) / n;
    const sy = (Math.sin(p.ang) * dist) / n;
    const step = dist / n;
    for (let i = 0; i < n; i++) {
      // the coast is a wall: if the next step would leave the land, run along the shore instead
      let mx = sx;
      let my = sy;
      if (!this.land(p.x + mx, p.y + my)) {
        const slideX = Math.sign(sx) * Math.max(Math.abs(sx), step * 0.7);
        const slideY = Math.sign(sy) * Math.max(Math.abs(sy), step * 0.7);
        // prefer the direction you're mostly heading
        const tryX = Math.abs(sx) >= Math.abs(sy);
        if (tryX && sx && this.land(p.x + slideX, p.y)) { mx = slideX; my = 0; }
        else if (sy && this.land(p.x, p.y + slideY)) { mx = 0; my = slideY; }
        else if (!tryX && sx && this.land(p.x + slideX, p.y)) { mx = slideX; my = 0; }
        else break; // pushing straight into the shore: just wait there
      }
      p.x += mx;
      p.y += my;
      const cx = Math.floor(p.x);
      const cy = Math.floor(p.y);
      const c = cy * this.W + cx;
      if (c !== p.cell) {
        p.cell = c;
        this.enter(p, c);
        if (!p.alive) return;
      }
    }
  }

  /** is (x, y) on the country? */
  private land(x: number, y: number): boolean {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    return cx >= 0 && cy >= 0 && cx < this.W && cy < this.H && this.inside[cy * this.W + cx] === 1;
  }

  private recent(p: Player, c: number): boolean {
    const n = p.trail.length;
    for (let i = Math.max(0, n - 4); i < n; i++) if (p.trail[i] === c) return true;
    return false;
  }

  private enter(p: Player, c: number): void {
    if (!this.inside[c]) {
      this.kill(p, 0, 'border');
      return;
    }
    const t = this.trail[c];
    if (t) {
      if (t === p.id) {
        if (!this.recent(p, c)) {
          this.kill(p, p.id, 'self');
          return;
        }
      } else {
        this.kill(this.players[t - 1], p.id, 'cut');
      }
    }
    if (this.owner[c] === p.id) {
      if (p.trail.length) this.capture(p);
    } else if (this.trail[c] !== p.id) {
      this.trail[c] = p.id;
      p.trail.push(c);
      p.pts.push(p.x, p.y);
    }
  }

  /** closing a loop: everything the trail and your land wall off becomes yours */
  private capture(p: Player): void {
    const { W, H, owner, trail, seen, queue: q } = this;
    const id = p.id;
    seen.fill(0);
    let head = 0;
    let tail = 0;
    const push = (c: number) => {
      if (!seen[c] && owner[c] !== id && trail[c] !== id) {
        seen[c] = 1;
        q[tail++] = c;
      }
    };
    for (let x = 0; x < W; x++) {
      push(x);
      push((H - 1) * W + x);
    }
    for (let y = 0; y < H; y++) {
      push(y * W);
      push(y * W + W - 1);
    }
    while (head < tail) {
      const c = q[head++];
      const x = c % W;
      if (x > 0) push(c - 1);
      if (x < W - 1) push(c + 1);
      if (c >= W) push(c - W);
      if (c < W * (H - 1)) push(c + W);
    }
    let gain = 0;
    let sx = 0;
    let sy = 0;
    for (let c = 0; c < W * H; c++) {
      if (!seen[c] && this.inside[c] && owner[c] !== id) {
        const o = owner[c];
        if (o) this.count[o]--;
        owner[c] = id;
        gain++;
        sx += c % W;
        sy += (c / W) | 0;
      }
    }
    this.count[id] += gain;
    for (const c of p.trail) if (trail[c] === id) trail[c] = 0;
    p.trail = [];
    p.pts = [];
    this.dirty = true;
    if (gain) this.events.push({ type: 'capture', id, gain, x: sx / gain + 0.5, y: sy / gain + 0.5 });
    for (const o of this.players) {
      if (o.alive && o !== p && this.count[o.id] <= 0) this.kill(o, id, 'swallowed');
    }
  }

  private kill(v: Player, by: number, why: Why): void {
    if (!v.alive) return;
    v.alive = false;
    for (const c of v.trail) if (this.trail[c] === v.id) this.trail[c] = 0;
    if (this.count[v.id] > 0) {
      const o = this.owner;
      for (let c = 0; c < o.length; c++) if (o[c] === v.id) o[c] = 0;
      this.count[v.id] = 0;
    }
    v.trail = [];
    v.pts = [];
    this.dirty = true;
    this.events.push({ type: 'die', id: v.id, x: v.x, y: v.y, by, why });
    if (by && by !== v.id) this.players[by - 1].kills++;
    if (!v.human) v.respawn = 2.5;
  }

  /** two heads bump: whoever is out on a trail loses (both, if both are out) */
  private headsCheck(): void {
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        if (!b.alive || Math.abs(a.x - b.x) > 1.3 || Math.hypot(a.x - b.x, a.y - b.y) > 1.3) continue;
        const aOut = a.trail.length > 0;
        const bOut = b.trail.length > 0;
        if (aOut && !bOut) this.kill(a, b.id, 'crash');
        else if (bOut && !aOut) this.kill(b, a.id, 'crash');
        else if (aOut && bOut) {
          this.kill(a, b.id, 'crash');
          this.kill(b, a.id, 'crash');
        }
      }
    }
  }

  // ---------- bot brain ----------

  private cellAt(x: number, y: number): number {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= this.W || cy >= this.H) return -1;
    return cy * this.W + cx;
  }

  /** nothing deadly straight ahead? */
  private safeAhead(p: Player, a: number, dist: number): boolean {
    return this.clearLine(p, p.x + Math.cos(a) * dist, p.y + Math.sin(a) * dist);
  }

  /** how far a straight line stays on land (up to max cells) */
  private landRun(x: number, y: number, a: number, max: number): number {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let k = 1; k <= max; k++) {
      const c = this.cellAt(x + ca * k, y + sa * k);
      if (c < 0 || !this.inside[c]) return k - 1;
    }
    return max;
  }

  private plan(p: Player): void {
    const legMax = 6 + p.aggro * 16;
    let best = -Infinity;
    for (let i = 0; i < 10; i++) {
      const a = this.rng() * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      let k = 0;
      while (k < 50) {
        const c = this.cellAt(p.x + ca * k, p.y + sa * k);
        if (c < 0 || this.owner[c] !== p.id) break;
        k++;
      }
      const l1 = 4 + this.rng() * legMax;
      const l2 = 4 + this.rng() * legMax;
      const side = this.rng() < 0.5 ? 1 : -1;
      const ox = p.x + ca * k;
      const oy = p.y + sa * k;
      let score = this.rng() * 4 - k * 0.3;
      if (this.landRun(ox, oy, a, l1 + 4) < l1 + 4) score -= 20;
      const a2 = a + (side * Math.PI) / 2;
      if (this.landRun(ox + ca * l1, oy + sa * l1, a2, l2 + 4) < l2 + 4) score -= 20;
      if (score > best) {
        best = score;
        p.a = a;
        p.l1 = l1;
        p.l2 = l2;
        p.side = side;
      }
    }
    p.planned = true;
  }

  private threatened(p: Player): boolean {
    const r = 9 - p.aggro * 4;
    for (const o of this.players) {
      if (!o.alive || o === p) continue;
      if (Math.abs(o.x - p.x) < r && Math.abs(o.y - p.y) < r) return true;
      const pts = p.pts;
      for (let i = 0; i < pts.length; i += 6) {
        if (Math.abs(o.x - pts[i]) < r * 0.7 && Math.abs(o.y - pts[i + 1]) < r * 0.7) return true;
      }
    }
    return false;
  }

  /** closest own cell you can drive to in a straight line without touching your trail */
  private nearestOwn(p: Player, maxR: number): number {
    const cx = Math.floor(p.x);
    const cy = Math.floor(p.y);
    let tests = 0;
    let fallback = -1;
    for (let r = 1; r <= maxR; r++) {
      const ring: [number, number][] = [];
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
          const c = y * this.W + x;
          if (this.owner[c] === p.id) ring.push([dx * dx + dy * dy, c]);
        }
      }
      if (!ring.length) continue;
      ring.sort((a, b) => a[0] - b[0]);
      if (fallback < 0) fallback = ring[0][1];
      // a few candidates per ring is plenty: neighbours share the same line of sight
      for (let i = 0; i < ring.length; i += Math.max(1, Math.floor(ring.length / 6))) {
        const c = ring[i][1];
        if (this.clearLine(p, (c % this.W) + 0.5, Math.floor(c / this.W) + 0.5)) return c;
        if (++tests > 40) return fallback;
      }
    }
    return fallback;
  }

  /** straight path to (x, y) doesn't touch your own trail or the sea (checked a body-width wide) */
  private clearLine(p: Player, x: number, y: number): boolean {
    const d = Math.hypot(x - p.x, y - p.y) || 1;
    const nx = (-(y - p.y) / d) * 0.45;
    const ny = ((x - p.x) / d) * 0.45;
    const n = Math.ceil(d / 0.3);
    for (let i = 1; i <= n; i++) {
      const bx = p.x + ((x - p.x) * i) / n;
      const by = p.y + ((y - p.y) * i) / n;
      for (const o of [-1, 0, 1]) {
        const c = this.cellAt(bx + nx * o, by + ny * o);
        if (c < 0 || !this.inside[c]) return false;
        if (this.trail[c] === p.id && !this.recent(p, c)) return false;
      }
    }
    return true;
  }

  /** look for an enemy trail close enough to cut */
  private findPrey(p: Player): boolean {
    const r = 5 + p.aggro * 12;
    for (const o of this.players) {
      if (!o.alive || o === p || o.pts.length < 8) continue;
      for (let i = 0; i < o.pts.length; i += 4) {
        const x = o.pts[i];
        const y = o.pts[i + 1];
        if (Math.hypot(x - p.x, y - p.y) < r && Math.hypot(x - o.x, y - o.y) > 3) {
          p.mode = 'hunt';
          p.victim = o.id;
          p.tx = x;
          p.ty = y;
          p.tc = this.cellAt(x, y);
          return true;
        }
      }
    }
    return false;
  }

  private think(p: Player, dt: number): void {
    const out = p.trail.length > 0;
    p.think -= dt;
    const tick = p.think <= 0;
    if (tick) p.think = 0.2;

    if (!out) {
      if (p.mode !== 'home' && p.mode !== 'hunt') {
        p.mode = 'home';
        p.planned = false;
      }
      if (p.mode === 'hunt' && (p.tc < 0 || this.trail[p.tc] !== p.victim)) p.mode = 'home';
      if (tick && p.mode === 'home' && this.rng() < p.aggro * 0.5) this.findPrey(p);
      if (p.mode === 'home') {
        if (!p.planned) this.plan(p);
        p.want = p.a;
      }
    } else {
      if (p.mode === 'home') {
        p.mode = 'out';
        p.dist = 0;
        // aim a little back inside home from where we left, so the way back never crosses the trail's start
        const n = p.pts.length;
        const dx = n >= 4 ? p.pts[n - 2] - p.pts[0] : Math.cos(p.ang);
        const dy = n >= 4 ? p.pts[n - 1] - p.pts[1] : Math.sin(p.ang);
        const dl = Math.hypot(dx, dy) || 1;
        p.ex = p.pts[0] - (dx / dl) * 3;
        p.ey = p.pts[1] - (dy / dl) * 3;
        p.urgent = false;
      }
      p.dist += p.speed * dt;
      if (p.mode !== 'back' && (p.trail.length > 16 + p.aggro * 30 || (tick && this.threatened(p)))) {
        p.mode = 'back';
        p.urgent = true;
      }
      if (p.mode === 'out') {
        if (tick && p.dist < p.l1 * 0.5 && this.rng() < p.aggro * 0.3 && this.findPrey(p)) {
          // switched to hunting
        } else if (p.dist < p.l1) p.want = p.a;
        else if (p.dist < p.l1 + p.l2) p.want = p.a + (p.side * Math.PI) / 2;
        else p.mode = 'back';
      }
      if (p.mode === 'hunt') {
        if (p.tc < 0 || this.trail[p.tc] !== p.victim) {
          p.mode = 'back';
          p.urgent = true;
        } else p.want = Math.atan2(p.ty - p.y, p.tx - p.x);
      }
      if (p.mode === 'back') {
        p.urgent = true;
        if (p.urgent) {
          if (tick) {
            const c = this.nearestOwn(p, 45);
            if (c >= 0) {
              p.tx = (c % this.W) + 0.5;
              p.ty = Math.floor(c / this.W) + 0.5;
            } else {
              p.tx = p.ex;
              p.ty = p.ey;
            }
          }
          p.want = Math.atan2(p.ty - p.y, p.tx - p.x);
        } else p.want = Math.atan2(p.ey - p.y, p.ex - p.x);
      }
    }

    // don't drive into the sea or your own trail
    let look = 3.2;
    if (p.mode === 'back' || p.mode === 'hunt') {
      const tx = p.mode === 'back' && !p.urgent ? p.ex : p.tx;
      const ty = p.mode === 'back' && !p.urgent ? p.ey : p.ty;
      look = Math.max(0.8, Math.min(look, Math.hypot(tx - p.x, ty - p.y)));
    }
    if (!this.safeAhead(p, p.want, look)) {
      for (let k = 1; k <= 8; k++) {
        const a1 = p.want + k * 0.4;
        const a2 = p.want - k * 0.4;
        if (this.safeAhead(p, a1, 3.2)) {
          p.want = a1;
          break;
        }
        if (this.safeAhead(p, a2, 3.2)) {
          p.want = a2;
          break;
        }
      }
      if (p.mode === 'home') p.planned = false;
    }
  }
}
