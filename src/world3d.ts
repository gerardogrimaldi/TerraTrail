// 3D look: a raised island country, thick paper territory, chunky trails and bouncy blob friends.
import * as THREE from 'three';
import type { Game, Player } from './core/game.ts';

export type RGB = [number, number, number];
export const HEX = ['#4f9dff', '#ff8fa3', '#ffc24d', '#5fd68a', '#b28dff', '#ff9de2', '#4fcfe6', '#ffa25f', '#9ed46a', '#ff7a7a', '#d0a679', '#8c9eff', '#3fcfb0', '#f3cf4a'];
const hexRgb = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t].map(Math.round) as RGB;
const BASE = HEX.map(hexRgb);
// shade toward a soft plum instead of black, so shadows stay cute
const DARK = BASE.map((c) => mix(c, [70, 45, 95], 0.38));
const LIGHT = BASE.map((c) => mix(c, [255, 255, 255], 0.45));
export const color = (id: number) => BASE[(id - 1) % BASE.length];
export const dark = (id: number) => DARK[(id - 1) % DARK.length];
export const light = (id: number) => LIGHT[(id - 1) % LIGHT.length];
const three = (c: RGB) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);

const TERR_TOP = 0.72;
const TRAIL_TOP = 0.82;
const SEA_Y = -0.7;

interface Body {
  g: THREE.Group;
  inner: THREE.Group;
  feet: THREE.Mesh[];
  shadow: THREE.Mesh;
  pupils: THREE.Mesh[];
  phase: number;
  lastAng: number;
  lean: number;
}

interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; rx: number; ry: number; c: THREE.Color }

export class World3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.5, 600);
  private scene = new THREE.Scene();
  private level = new THREE.Group();
  private game: Game | null = null;
  private terr!: HTMLCanvasElement;
  private img!: ImageData;
  private terrGroup = new THREE.Group();
  private shade!: HTMLCanvasElement;
  private texShade!: THREE.CanvasTexture;
  private trailShadows = new Map<number, THREE.Mesh>();
  private trailShadowMat = new THREE.MeshBasicMaterial({ color: '#4a3a6a', transparent: true, opacity: 0.16, depthWrite: false });
  private trees!: THREE.InstancedMesh;
  private trunks!: THREE.InstancedMesh;
  private flowers!: THREE.InstancedMesh;
  private treeCells: number[] = [];
  private flowerCells: number[] = [];
  private trailMeshes = new Map<number, THREE.Mesh>();
  private trailMats = new Map<number, THREE.Material[]>();
  private bodies = new Map<number, Body>();
  private foam!: THREE.Mesh;
  private sparkles!: THREE.InstancedMesh;
  private sparkleSeeds: number[] = [];
  private confetti: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private tmp = new THREE.Object3D();
  private time = 0;
  readonly cam = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color('#8fd6f2');
    this.scene.fog = new THREE.Fog('#8fd6f2', 160, 400);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#9fc3e6', 1.6));
    const sun = new THREE.DirectionalLight('#fff4e0', 1.5);
    sun.position.set(-30, 60, -20);
    this.scene.add(sun);
    this.scene.add(this.level);

    // the sea: a big soft plane
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshBasicMaterial({ color: '#8fd6f2' }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = SEA_Y;
    this.scene.add(sea);

    const cg = new THREE.BoxGeometry(0.28, 0.06, 0.18);
    this.confetti = new THREE.InstancedMesh(cg, new THREE.MeshLambertMaterial(), 500);
    this.confetti.count = 0;
    this.confetti.frustumCulled = false;
    this.scene.add(this.confetti);
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------- level setup ----------

  setLevel(g: Game) {
    this.game = g;
    this.level.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.level.clear();
    this.trailMeshes.clear();
    this.trailShadows.clear();
    this.bodies.clear();
    this.bits = [];
    const { W, H, poly } = g;

    // island: the country extruded, with a soft bevel
    const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.45, bevelSegments: 3, curveSegments: 1 });
    const check = document.createElement('canvas');
    check.width = check.height = 64;
    const cx = check.getContext('2d')!;
    cx.fillStyle = '#f4f7e4';
    cx.fillRect(0, 0, 64, 64);
    cx.fillStyle = '#ebf1d6';
    cx.fillRect(0, 0, 32, 32);
    cx.fillRect(32, 32, 32, 32);
    const checkTex = new THREE.CanvasTexture(check);
    checkTex.wrapS = checkTex.wrapT = THREE.RepeatWrapping;
    checkTex.repeat.set(0.25, 0.25);
    checkTex.colorSpace = THREE.SRGBColorSpace;
    const island = new THREE.Mesh(geo, [new THREE.MeshLambertMaterial({ map: checkTex }), new THREE.MeshLambertMaterial({ color: '#f0cf9c' })]);
    island.rotation.x = Math.PI / 2;
    island.position.y = -0.35;
    this.level.add(island);

    // foam ring along the coast
    const fc = document.createElement('canvas');
    const FR = 3;
    fc.width = W * FR;
    fc.height = H * FR;
    const fx = fc.getContext('2d')!;
    fx.scale(FR, FR);
    fx.lineJoin = 'round';
    fx.beginPath();
    poly.forEach(([x, y], i) => (i ? fx.lineTo(x, y) : fx.moveTo(x, y)));
    fx.closePath();
    fx.strokeStyle = 'rgba(255,255,255,0.35)';
    fx.lineWidth = 5;
    fx.stroke();
    fx.strokeStyle = 'rgba(255,255,255,0.8)';
    fx.lineWidth = 2.2;
    fx.stroke();
    const foamTex = new THREE.CanvasTexture(fc);
    this.foam = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, depthWrite: false }));
    this.foam.rotation.x = -Math.PI / 2;
    this.foam.position.set(W / 2, SEA_Y + 0.02, H / 2);
    this.level.add(this.foam);

    // sea sparkles
    const sg = new THREE.OctahedronGeometry(0.25, 0);
    this.sparkles = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }), 160);
    this.sparkleSeeds = [];
    for (let i = 0; i < 160; i++) this.sparkleSeeds.push(Math.random() * 1000);
    this.sparkles.frustumCulled = false;
    this.level.add(this.sparkles);

    // territory: real 3D slabs rebuilt from smooth outlines (see buildTerritory)
    this.terr = document.createElement('canvas');
    this.terr.width = W;
    this.terr.height = H;
    this.img = new ImageData(W, H);
    this.terrGroup = new THREE.Group();
    this.level.add(this.terrGroup);
    // soft shadow the territory casts on the ground, so it sits in the world instead of floating
    this.shade = document.createElement('canvas');
    this.shade.width = W * 4;
    this.shade.height = H * 4;
    this.texShade = new THREE.CanvasTexture(this.shade);
    const shadeMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: this.texShade, transparent: true, depthWrite: false }));
    shadeMesh.rotation.x = -Math.PI / 2;
    shadeMesh.position.set(W / 2 + 0.25, 0.015, H / 2 + 0.6);
    this.level.add(shadeMesh);

    // little trees and flowers on free land
    this.treeCells = [];
    this.flowerCells = [];
    let seed = poly.length * 977;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let c = 0; c < W * H; c++) {
      if (!g.inside[c]) continue;
      const r = rnd();
      if (r < 0.012) this.treeCells.push(c);
      else if (r < 0.03) this.flowerCells.push(c);
    }
    const crown = new THREE.SphereGeometry(0.75, 10, 8);
    this.trees = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: '#ffffff' }), this.treeCells.length);
    this.trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.18, 0.7, 6), new THREE.MeshLambertMaterial({ color: '#b98a64' }), this.treeCells.length);
    this.flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 6, 5), new THREE.MeshLambertMaterial(), this.flowerCells.length);
    const petal = ['#ff9fb6', '#ffe07a', '#ffffff', '#c7a6ff'];
    this.flowerCells.forEach((_, i) => this.flowers.setColorAt(i, new THREE.Color(petal[i % petal.length])));
    const greens = ['#9be3a8', '#b2e89a', '#8fdcbc'];
    this.treeCells.forEach((_, i) => this.trees.setColorAt(i, new THREE.Color(greens[i % 3])));
    this.level.add(this.trees, this.trunks, this.flowers);

    for (const p of g.players) this.bodies.set(p.id, this.makeBody(p));
    this.cam.set(g.me.x, 0, g.me.y);
    g.dirty = true;
  }

  // ---------- territory painting ----------

  private paint(g: Game) {
    const { W, owner: o } = g;
    // flat 1-pixel-per-cell picture: minimap and shadow
    const d = this.img.data;
    for (let c = 0; c < o.length; c++) {
      const id = o[c];
      const k = c * 4;
      if (id) {
        const a = color(id);
        d[k] = a[0]; d[k + 1] = a[1]; d[k + 2] = a[2]; d[k + 3] = 255;
      } else d[k + 3] = 0;
    }
    this.terr.getContext('2d')!.putImageData(this.img, 0, 0);
    const sc = this.shade.getContext('2d')!;
    sc.globalCompositeOperation = 'source-over';
    sc.clearRect(0, 0, this.shade.width, this.shade.height);
    sc.filter = 'blur(4px)';
    sc.imageSmoothingEnabled = true;
    sc.drawImage(this.terr, 0, 0, this.shade.width, this.shade.height);
    sc.filter = 'none';
    sc.globalCompositeOperation = 'source-in';
    sc.fillStyle = 'rgba(70,50,110,0.3)';
    sc.fillRect(0, 0, this.shade.width, this.shade.height);
    this.texShade.needsUpdate = true;
    this.buildTerritory(g);

    // trees and flowers only grow on free land
    const t = this.tmp;
    this.treeCells.forEach((c, i) => {
      const free = !o[c];
      const x = (c % W) + 0.5;
      const z = Math.floor(c / W) + 0.5;
      const s = free ? 0.8 + ((c * 37) % 10) / 25 : 0;
      t.position.set(x, 1.05 * s, z);
      t.scale.set(s, s * 0.95, s);
      t.rotation.set(0, 0, 0);
      t.updateMatrix();
      this.trees.setMatrixAt(i, t.matrix);
      t.position.set(x, 0.35 * s, z);
      t.updateMatrix();
      this.trunks.setMatrixAt(i, t.matrix);
    });
    this.flowerCells.forEach((c, i) => {
      const s = o[c] ? 0 : 1;
      t.position.set((c % W) + 0.3 + ((c * 13) % 5) / 10, 0.12, Math.floor(c / W) + 0.3 + ((c * 7) % 5) / 10);
      t.scale.set(s, s * 0.7, s);
      t.updateMatrix();
      this.flowers.setMatrixAt(i, t.matrix);
    });
    this.trees.instanceMatrix.needsUpdate = true;
    this.trunks.instanceMatrix.needsUpdate = true;
    this.flowers.instanceMatrix.needsUpdate = true;
    g.dirty = false;
  }

  /**
   * Every owner's land becomes a smooth solid: blur the cells into a soft field,
   * trace the 0.5 level with marching squares (2 samples per cell, interpolated),
   * then fill the top and drop walls down from the outline.
   */
  private buildTerritory(g: Game) {
    for (const c of this.terrGroup.children) (c as THREE.Mesh).geometry.dispose();
    this.terrGroup.clear();
    const { W, H, owner: o } = g;
    const n = g.count.length;
    const bx0 = new Array(n).fill(1e9), by0 = new Array(n).fill(1e9), bx1 = new Array(n).fill(-1), by1 = new Array(n).fill(-1);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const id = o[y * W + x];
        if (!id) continue;
        if (x < bx0[id]) bx0[id] = x;
        if (x > bx1[id]) bx1[id] = x;
        if (y < by0[id]) by0[id] = y;
        if (y > by1[id]) by1[id] = y;
      }
    }
    const S = 2;
    const SIG = 0.62;
    const wgt = (dd: number) => Math.exp(-(dd * dd) / (2 * SIG * SIG));
    for (let id = 1; id < n; id++) {
      if (bx1[id] < 0) continue;
      const X0 = bx0[id] - 2, Y0 = by0[id] - 2;
      const CW = bx1[id] - bx0[id] + 5, CH = by1[id] - by0[id] + 5;
      // horizontal pass: cell rows -> sample columns
      const GW = CW * S + 1, GH = CH * S + 1;
      const hp = new Float32Array(CH * GW);
      for (let r = 0; r < CH; r++) {
        const cy = Y0 + r;
        if (cy < 0 || cy >= H) continue;
        for (let i = 0; i < GW; i++) {
          const sx = X0 + i / S;
          let acc = 0, ws = 0;
          for (let c = Math.floor(sx - 2.5); c <= Math.ceil(sx + 1.5); c++) {
            const w = wgt(c + 0.5 - sx);
            ws += w;
            if (c >= 0 && c < W && o[cy * W + c] === id) acc += w;
          }
          hp[r * GW + i] = acc / ws;
        }
      }
      // vertical pass: field at sample points
      const f = new Float32Array(GH * GW);
      for (let j = 0; j < GH; j++) {
        const sy = Y0 + j / S;
        const r0 = Math.floor(sy - 2.5) - Y0, r1 = Math.ceil(sy + 1.5) - Y0;
        for (let i = 0; i < GW; i++) {
          let acc = 0, ws = 0;
          for (let r = r0; r <= r1; r++) {
            const w = wgt(Y0 + r + 0.5 - sy);
            ws += w;
            if (r >= 0 && r < CH) acc += w * hp[r * GW + i];
          }
          f[j * GW + i] = acc / ws;
        }
      }
      // marching squares
      const top: number[] = [];
      const wall: number[] = [];
      const wallCol: number[] = [];
      const yTop = TERR_TOP + id * 0.004;
      const yBot = 0.03;
      const ct = three(dark(id));
      const cb = three(mix(dark(id), [70, 45, 95], 0.35));
      const cTop = [ct.r, ct.g, ct.b];
      const cBot = [cb.r, cb.g, cb.b];
      const px: number[] = [], pz: number[] = [], edge: boolean[] = [];
      for (let j = 0; j < GH - 1; j++) {
        for (let i = 0; i < GW - 1; i++) {
          const v = [f[j * GW + i], f[j * GW + i + 1], f[(j + 1) * GW + i + 1], f[(j + 1) * GW + i]];
          const ins = v.map((q) => q >= 0.5);
          if (!ins[0] && !ins[1] && !ins[2] && !ins[3]) continue;
          const cx = [i, i + 1, i + 1, i], cz = [j, j, j + 1, j + 1];
          px.length = pz.length = edge.length = 0;
          for (let k = 0; k < 4; k++) {
            const k2 = (k + 1) % 4;
            if (ins[k]) {
              px.push(X0 + cx[k] / S); pz.push(Y0 + cz[k] / S); edge.push(false);
            }
            if (ins[k] !== ins[k2]) {
              const t = (0.5 - v[k]) / (v[k2] - v[k]);
              px.push(X0 + (cx[k] + (cx[k2] - cx[k]) * t) / S);
              pz.push(Y0 + (cz[k] + (cz[k2] - cz[k]) * t) / S);
              edge.push(true);
            }
          }
          const m = px.length;
          for (let k = 1; k < m - 1; k++) top.push(px[0], yTop, pz[0], px[k], yTop, pz[k], px[k + 1], yTop, pz[k + 1]);
          for (let k = 0; k < m; k++) {
            const k2 = (k + 1) % m;
            if (!edge[k] || !edge[k2]) continue;
            const ax = px[k], az = pz[k], bx = px[k2], bz = pz[k2];
            wall.push(ax, yTop, az, bx, yTop, bz, ax, yBot, az, bx, yTop, bz, bx, yBot, bz, ax, yBot, az);
            wallCol.push(...cTop, ...cTop, ...cBot, ...cTop, ...cBot, ...cBot);
          }
        }
      }
      if (top.length) {
        const tg = new THREE.BufferGeometry();
        tg.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
        const tm = new THREE.Mesh(tg, this.topMat(id));
        this.terrGroup.add(tm);
      }
      if (wall.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
        wg.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));
        this.terrGroup.add(new THREE.Mesh(wg, this.wallMat));
      }
    }
  }

  private topMats = new Map<number, THREE.Material>();
  private wallMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private topMat(id: number) {
    let m = this.topMats.get(id);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: three(color(id)), side: THREE.DoubleSide });
      this.topMats.set(id, m);
    }
    return m;
  }

  // ---------- characters ----------

  private makeBody(p: Player): Body {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    g.add(inner);
    const col = three(color(p.id));
    const toon = (c: THREE.Color | string) => new THREE.MeshLambertMaterial({ color: c });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), new THREE.MeshStandardMaterial({ color: col, roughness: 0.45, metalness: 0 }));
    body.scale.set(1, 0.9, 1);
    body.position.y = 0.95;
    inner.add(body);
    // tummy patch
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 12), toon(three(light(p.id))));
    belly.scale.set(0.5, 0.75, 0.85);
    belly.position.set(0.62, 0.72, 0);
    inner.add(belly);
    // eyes
    const white = toon('#ffffff');
    const black = new THREE.MeshBasicMaterial({ color: '#2b2140' });
    const pupils: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 10), white);
      eye.position.set(0.74, 1.18, 0.33 * s);
      eye.scale.set(0.6, 1.15, 1);
      inner.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), black);
      pupil.position.set(0.86, 1.15, 0.33 * s);
      pupil.scale.set(0.6, 1.2, 1);
      inner.add(pupil);
      pupils.push(pupil);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      shine.position.set(0.95, 1.24, 0.33 * s + 0.05);
      inner.add(shine);
      const blush = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 6), new THREE.MeshBasicMaterial({ color: '#ff8fb0', transparent: true, opacity: 0.75 }));
      blush.scale.set(0.3, 0.6, 1);
      blush.position.set(0.82, 0.9, 0.6 * s);
      inner.add(blush);
    }
    // smile
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 6, 14, Math.PI), black);
    smile.position.set(0.93, 0.93, 0);
    smile.rotation.set(0, Math.PI / 2, Math.PI);
    inner.add(smile);
    // feet
    const feet: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), toon(three(dark(p.id))));
      f.scale.set(1.3, 0.6, 1);
      f.position.set(0.15, 0.12, 0.42 * s);
      g.add(f);
      feet.push(f);
    }
    this.accessory(p, inner);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.05, 24), new THREE.MeshBasicMaterial({ color: '#3a2f5a', transparent: true, opacity: 0.18, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    this.level.add(shadow);
    g.scale.setScalar(0.95);
    this.level.add(g);
    return { g, inner, feet, shadow, pupils, phase: Math.random() * 6, lastAng: p.ang, lean: 0 };
  }

  /** every friend wears something different; you get a crown */
  private accessory(p: Player, inner: THREE.Group) {
    const m = (c: string) => new THREE.MeshLambertMaterial({ color: c });
    const kind = p.human ? -1 : (p.id - 2) % 6;
    if (kind === -1) {
      const gold = m('#ffd34d');
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.22, 16, 1, true), gold);
      band.material.side = THREE.DoubleSide;
      band.position.y = 1.86;
      inner.add(band);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.26, 6), gold);
        spike.position.set(Math.cos(a) * 0.42, 2.07, Math.sin(a) * 0.42);
        inner.add(spike);
        const gem = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), m(i % 2 ? '#ff6f91' : '#6fc3ff'));
        gem.position.set(Math.cos(a) * 0.45, 1.86, Math.sin(a) * 0.45);
        inner.add(gem);
      }
    } else if (kind === 0) {
      // leaf sprout
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 5), m('#5aa86a'));
      stem.position.y = 1.95;
      inner.add(stem);
      for (const s of [-1, 1]) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 6), m('#7fd67a'));
        leaf.scale.set(1, 0.3, 0.5);
        leaf.position.set(0.12 * s, 2.13, 0);
        leaf.rotation.z = -0.5 * s;
        inner.add(leaf);
      }
    } else if (kind === 1) {
      // bow
      for (const s of [-1, 1]) {
        const loop = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.36, 10), m('#ff6f91'));
        loop.rotation.x = (Math.PI / 2) * s;
        loop.position.set(-0.1, 1.82, 0.2 * s);
        inner.add(loop);
      }
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), m('#ff4f7b'));
      knot.position.set(-0.1, 1.82, 0);
      inner.add(knot);
    } else if (kind === 2) {
      // party hat
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.7, 14), m('#8fd3ff'));
      hat.position.y = 2.05;
      hat.rotation.z = 0.2;
      inner.add(hat);
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), m('#fff27a'));
      pom.position.set(-0.07, 2.42, 0);
      inner.add(pom);
    } else if (kind === 3) {
      // cat ears
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.38, 4), m('#' + three(dark(p.id)).getHexString()));
        ear.position.set(-0.05, 1.82, 0.45 * s);
        ear.rotation.x = 0.35 * s;
        inner.add(ear);
      }
    } else if (kind === 4) {
      // antenna
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5), m('#6b5b8a'));
      rod.position.y = 2.05;
      inner.add(rod);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), m('#ffdd55'));
      ball.position.y = 2.35;
      inner.add(ball);
    } else {
      // headphones
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.06, 6, 20, Math.PI), m('#5b4a7a'));
      band.position.y = 1.15;
      band.rotation.y = Math.PI / 2;
      inner.add(band);
      for (const s of [-1, 1]) {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12), m('#ff9de2'));
        cup.rotation.x = Math.PI / 2;
        cup.position.set(0, 1.15, 0.86 * s);
        inner.add(cup);
      }
    }
  }

  private updateBody(p: Player, b: Body, dt: number) {
    b.g.visible = p.alive;
    b.shadow.visible = p.alive;
    if (!p.alive) return;
    const ground = 0.6;
    b.phase += dt * 13;
    const hop = Math.abs(Math.sin(b.phase));
    // lean into turns
    let turn = p.ang - b.lastAng;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    b.lastAng = p.ang;
    b.lean += (Math.max(-0.4, Math.min(0.4, turn / Math.max(dt, 1e-3) * 0.06)) - b.lean) * Math.min(1, dt * 8);
    b.g.position.set(p.x, ground, p.y);
    b.g.rotation.set(0, -p.ang, 0);
    b.inner.position.y = hop * 0.28;
    b.inner.rotation.set(-b.lean, 0, -0.12);
    const squash = 1 + (hop < 0.25 ? (0.25 - hop) * 0.5 : 0);
    b.inner.scale.set(squash, 1 / squash, squash);
    b.feet[0].position.x = 0.15 + Math.sin(b.phase) * 0.22;
    b.feet[1].position.x = 0.15 - Math.sin(b.phase) * 0.22;
    b.shadow.position.set(p.x, ground + 0.02, p.y);
    b.shadow.scale.setScalar(1 - hop * 0.15);
  }

  // ---------- trails: chunky ribbons ----------

  private updateTrail(p: Player) {
    let mesh = this.trailMeshes.get(p.id);
    const pts = p.pts;
    const sh = this.trailShadows.get(p.id);
    if (!p.alive || pts.length < 2) {
      if (mesh) mesh.visible = false;
      if (sh) sh.visible = false;
      return;
    }
    if (!this.trailMats.has(p.id)) {
      this.trailMats.set(p.id, [
        new THREE.MeshBasicMaterial({ color: three(light(p.id)), side: THREE.DoubleSide }),
        new THREE.MeshBasicMaterial({ color: three(mix(color(p.id), [70, 45, 95], 0.15)), side: THREE.DoubleSide }),
      ]);
    }
    const xs: number[] = [];
    const zs: number[] = [];
    for (let i = 0; i < pts.length; i += 2) {
      xs.push(pts[i]);
      zs.push(pts[i + 1]);
    }
    xs.push(p.x);
    zs.push(p.y);
    // round off the corners (two Chaikin passes), keeping both ends in place
    let X = xs, Z = zs;
    for (let pass = 0; pass < 2 && X.length > 2; pass++) {
      const nx: number[] = [X[0]], nz: number[] = [Z[0]];
      for (let i = 0; i < X.length - 1; i++) {
        nx.push(X[i] * 0.75 + X[i + 1] * 0.25, X[i] * 0.25 + X[i + 1] * 0.75);
        nz.push(Z[i] * 0.75 + Z[i + 1] * 0.25, Z[i] * 0.25 + Z[i + 1] * 0.75);
      }
      nx.push(X[X.length - 1]);
      nz.push(Z[Z.length - 1]);
      X = nx;
      Z = nz;
    }
    xs.length = 0; zs.length = 0;
    xs.push(...X); zs.push(...Z);
    const n = xs.length;
    const pos = new Float32Array(n * 4 * 3);
    const hw = 0.42;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      let tx = xs[b] - xs[a];
      let tz = zs[b] - zs[a];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const nx = -tz * hw;
      const nz = tx * hw;
      const o = i * 12;
      pos.set([xs[i] + nx, TRAIL_TOP, zs[i] + nz, xs[i] - nx, TRAIL_TOP, zs[i] - nz, xs[i] + nx, 0.05, zs[i] + nz, xs[i] - nx, 0.05, zs[i] - nz], o);
    }
    // flat soft shadow strip on the ground, a bit wider and offset like the sun
    const spos = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      let tx = xs[b] - xs[a];
      let tz = zs[b] - zs[a];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      spos.set([xs[i] - tz * 0.65 + 0.2, 0.02, zs[i] + tx * 0.65 + 0.45, xs[i] + tz * 0.65 + 0.2, 0.02, zs[i] - tx * 0.65 + 0.45], i * 6);
    }
    const sidx: number[] = [];
    for (let i = 0; i < n - 1; i++) sidx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3));
    sgeo.setIndex(sidx);
    let shm = sh;
    if (!shm) {
      shm = new THREE.Mesh(sgeo, this.trailShadowMat);
      this.trailShadowMat.side = THREE.DoubleSide;
      shm.frustumCulled = false;
      this.level.add(shm);
      this.trailShadows.set(p.id, shm);
    } else {
      shm.geometry.dispose();
      shm.geometry = sgeo;
    }
    shm.visible = true;
    const top: number[] = [];
    const side: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 4;
      const b = (i + 1) * 4;
      top.push(a, b, a + 1, a + 1, b, b + 1);
      side.push(a, a + 2, b, b, a + 2, b + 2, a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex([...top, ...side]);
    geo.addGroup(0, top.length, 0);
    geo.addGroup(top.length, side.length, 1);
    if (!mesh) {
      mesh = new THREE.Mesh(geo, this.trailMats.get(p.id)!);
      mesh.frustumCulled = false;
      this.level.add(mesh);
      this.trailMeshes.set(p.id, mesh);
    } else {
      mesh.geometry.dispose();
      mesh.geometry = geo;
    }
    mesh.visible = true;
  }

  // ---------- effects ----------

  burst(x: number, z: number, id: number, n = 40, up = 1) {
    const c = three(color(id));
    const cl = three(light(id));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 2 + Math.random() * 6;
      this.bits.push({ x, y: 1, z, vx: Math.cos(a) * v, vy: (4 + Math.random() * 6) * up, vz: Math.sin(a) * v, life: 0, max: 0.9 + Math.random() * 0.6, rx: Math.random() * 6, ry: Math.random() * 6, c: i % 3 ? c : i % 2 ? cl : new THREE.Color('#ffffff') });
    }
  }

  private updateBits(dt: number) {
    const t = this.tmp;
    let k = 0;
    for (const b of this.bits) {
      b.life += dt;
      b.vy -= 18 * dt;
      b.x += b.vx * dt;
      b.y = Math.max(0.55, b.y + b.vy * dt);
      b.z += b.vz * dt;
      b.vx *= 0.97;
      b.vz *= 0.97;
      b.rx += dt * 8;
      b.ry += dt * 6;
      if (b.life >= b.max || k >= 500) continue;
      const s = Math.min(1, (b.max - b.life) * 3);
      t.position.set(b.x, b.y, b.z);
      t.rotation.set(b.rx, b.ry, 0);
      t.scale.setScalar(s);
      t.updateMatrix();
      this.confetti.setMatrixAt(k, t.matrix);
      this.confetti.setColorAt(k, b.c);
      k++;
    }
    this.bits = this.bits.filter((b) => b.life < b.max);
    this.confetti.count = k;
    this.confetti.instanceMatrix.needsUpdate = true;
    if (this.confetti.instanceColor) this.confetti.instanceColor.needsUpdate = true;
  }

  // ---------- frame ----------

  render(dt: number) {
    const g = this.game;
    if (!g) return;
    this.time += dt;
    if (g.dirty) this.paint(g);
    const me = g.me;
    if (me.alive) {
      const k = Math.min(1, dt * 6);
      this.cam.x += (me.x - this.cam.x) * k;
      this.cam.z += (me.y - this.cam.z) * k;
    }
    // frame about 30 cells across the narrow side of the screen
    const aspect = this.camera.aspect;
    const span = 19;
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = span / (2 * Math.tan(fov / 2) * Math.min(aspect, 1));
    const tilt = 0.95; // radians above the horizon
    this.camera.position.set(this.cam.x, Math.sin(tilt) * dist, this.cam.z + Math.cos(tilt) * dist);
    this.camera.lookAt(this.cam.x, 0, this.cam.z);

    for (const p of g.players) {
      this.updateTrail(p);
      let b = this.bodies.get(p.id);
      if (!b) {
        b = this.makeBody(p);
        this.bodies.set(p.id, b);
      }
      this.updateBody(p, b, dt);
    }

    // sparkles twinkle around the camera
    const t = this.tmp;
    this.sparkleSeeds.forEach((s, i) => {
      const x = this.cam.x + ((s * 7.13) % 90) - 45;
      const z = this.cam.z + ((s * 3.71) % 90) - 45;
      const tw = Math.max(0, Math.sin(this.time * 1.6 + s));
      t.position.set(x, SEA_Y + 0.05, z);
      t.rotation.set(0, this.time + s, 0);
      t.scale.set(tw, 0.15, tw * 0.5);
      t.updateMatrix();
      this.sparkles.setMatrixAt(i, t.matrix);
    });
    this.sparkles.instanceMatrix.needsUpdate = true;
    (this.foam.material as THREE.MeshBasicMaterial).opacity = 0.75 + Math.sin(this.time * 1.4) * 0.25;

    this.updateBits(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** world point to CSS pixels (for names and floating text) */
  toScreen(x: number, y: number, z: number, w: number, h: number): [number, number, boolean] {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h, v.z < 1];
  }

  minimapSource(): HTMLCanvasElement {
    return this.terr;
  }
}
