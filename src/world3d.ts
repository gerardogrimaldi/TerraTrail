// 3D look: a raised island country, thick paper territory, chunky trails and bouncy blob friends.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Game, Player } from './core/game.ts';
import { buildModel, crown, KINDS, type Kind, type Model } from './characters.ts';
import { patternTexture, TILE } from './patterns.ts';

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
const SEA_Y = -0.7;

interface Body {
  m: Model;
  crown: THREE.Group | null;
  shadow: THREE.Mesh;
  phase: number;
  lastAng: number;
  lean: number;
  kind: Kind;
}

interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; rx: number; ry: number; c: THREE.Color }

export class World3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.5, 600);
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
  private trailMats = new Map<number, THREE.Material>();
  /** smooth path of each open trail, sampled from the real movement (x, z pairs) */
  private paths = new Map<number, number[]>();
  private caps = new Map<number, THREE.Mesh>();
  private glitter = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95 }), 200);
  private glitterN = 0;
  private bodies = new Map<number, Body>();
  private foam!: THREE.Mesh;
  private sparkles!: THREE.InstancedMesh;
  private sparkleSeeds: number[] = [];
  private confetti: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private tmp = new THREE.Object3D();
  private time = 0;
  readonly cam = new THREE.Vector3();
  private sun!: THREE.DirectionalLight;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color('#6fd0ff');
    this.scene.fog = new THREE.Fog('#6fd0ff', 160, 400);
    // film-like color response and soft real shadows
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // environment light: what gives plastic its reflections and bright edges
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#ffe6f0', 0.35));
    const sun = new THREE.DirectionalLight('#fff3e2', 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 120;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    sun.shadow.radius = 3;
    this.sun = sun;
    this.scene.add(sun, sun.target);
    this.scene.add(this.level);

    // the sea: a big soft plane
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshBasicMaterial({ color: '#6fd0ff' }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = SEA_Y;
    this.scene.add(sea);

    const cg = new THREE.BoxGeometry(0.28, 0.06, 0.18);
    this.confetti = new THREE.InstancedMesh(cg, new THREE.MeshLambertMaterial(), 500);
    this.confetti.count = 0;
    this.confetti.frustumCulled = false;
    this.scene.add(this.confetti);
    this.glitter.frustumCulled = false;
    this.glitter.count = 0;
    this.scene.add(this.glitter);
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
    this.paths.clear();
    this.caps.clear();
    this.bodies.clear();
    this.bits = [];
    const { W, H, poly } = g;

    // island: the country extruded, with a soft bevel
    const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.45, bevelSegments: 3, curveSegments: 1 });
    const check = document.createElement('canvas');
    check.width = check.height = 64;
    const cx = check.getContext('2d')!;
    cx.fillStyle = '#fbf5e2';
    cx.fillRect(0, 0, 64, 64);
    cx.fillStyle = '#f3f5dc';
    cx.fillRect(0, 0, 32, 32);
    cx.fillRect(32, 32, 32, 32);
    const checkTex = new THREE.CanvasTexture(check);
    checkTex.wrapS = checkTex.wrapT = THREE.RepeatWrapping;
    checkTex.repeat.set(0.25, 0.25);
    checkTex.colorSpace = THREE.SRGBColorSpace;
    const island = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: '#f6c98a', roughness: 0.8 })]);
    island.receiveShadow = true;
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
    shadeMesh.visible = false; // real shadows now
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
    this.trees = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), this.treeCells.length);
    this.trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.18, 0.7, 6), new THREE.MeshStandardMaterial({ color: '#b98a64', roughness: 0.7 }), this.treeCells.length);
    this.flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 6, 5), new THREE.MeshStandardMaterial({ roughness: 0.5 }), this.flowerCells.length);
    const petal = ['#ff9fb6', '#ffe07a', '#ffffff', '#c7a6ff'];
    this.flowerCells.forEach((_, i) => this.flowers.setColorAt(i, new THREE.Color(petal[i % petal.length])));
    const greens = ['#9be3a8', '#b2e89a', '#8fdcbc'];
    this.treeCells.forEach((_, i) => this.trees.setColorAt(i, new THREE.Color(greens[i % 3])));
    for (const m of [this.trees, this.trunks]) { m.castShadow = true; m.receiveShadow = true; }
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
      // marching squares; contour points are pulled in a little at the top so the edge can curve down (bevel)
      const top: number[] = [];
      const uv: number[] = [];
      const wall: number[] = [];
      const wallNor: number[] = [];
      const wallCol: number[] = [];
      const yTop = TERR_TOP + id * 0.004;
      const yBot = 0.03;
      const BEV = 0.2; // bevel radius
      const ARC = 5; // steps around the curve
      const ct = three(dark(id));
      const cb = three(mix(dark(id), [70, 45, 95], 0.35));
      const cr = three(mix(color(id), [255, 255, 255], 0.28)); // rim highlight, where it meets the top
      const cm = three(color(id));
      // inward direction at a contour point: the field's gradient (points toward the inside)
      const fat = (ii: number, jj: number) => f[Math.max(0, Math.min(GH - 1, jj)) * GW + Math.max(0, Math.min(GW - 1, ii))];
      const gradAt = (x: number, z: number): [number, number] => {
        const u = (x - X0) * S, w = (z - Y0) * S;
        const i0 = Math.floor(u), j0 = Math.floor(w);
        const fu = u - i0, fw = w - j0;
        let gx = 0, gz = 0;
        for (const [di, dj, wt] of [[0, 0, (1 - fu) * (1 - fw)], [1, 0, fu * (1 - fw)], [0, 1, (1 - fu) * fw], [1, 1, fu * fw]] as const) {
          const ii = i0 + di, jj = j0 + dj;
          gx += wt * (fat(ii + 1, jj) - fat(ii - 1, jj));
          gz += wt * (fat(ii, jj + 1) - fat(ii, jj - 1));
        }
        const l = Math.hypot(gx, gz) || 1;
        return [gx / l, gz / l];
      };
      const px: number[] = [], pz: number[] = [], edge: boolean[] = [];
      const tx: number[] = [], tz: number[] = [];
      for (let j = 0; j < GH - 1; j++) {
        for (let i = 0; i < GW - 1; i++) {
          const v = [f[j * GW + i], f[j * GW + i + 1], f[(j + 1) * GW + i + 1], f[(j + 1) * GW + i]];
          const ins = v.map((q) => q >= 0.5);
          if (!ins[0] && !ins[1] && !ins[2] && !ins[3]) continue;
          const cx = [i, i + 1, i + 1, i], cz = [j, j, j + 1, j + 1];
          px.length = pz.length = edge.length = tx.length = tz.length = 0;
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
          for (let k = 0; k < m; k++) {
            if (edge[k]) {
              const [gx, gz] = gradAt(px[k], pz[k]);
              tx.push(px[k] + gx * BEV);
              tz.push(pz[k] + gz * BEV);
            } else {
              tx.push(px[k]);
              tz.push(pz[k]);
            }
          }
          for (let k = 1; k < m - 1; k++) {
            top.push(tx[0], yTop, tz[0], tx[k], yTop, tz[k], tx[k + 1], yTop, tz[k + 1]);
            uv.push(tx[0] / TILE, -tz[0] / TILE, tx[k] / TILE, -tz[k] / TILE, tx[k + 1] / TILE, -tz[k + 1] / TILE);
          }
          for (let k = 0; k < m; k++) {
            const k2 = (k + 1) % m;
            if (!edge[k] || !edge[k2]) continue;
            // profile for both ends: straight wall, then a quarter circle curving in to the top
            const prof = (x: number, z: number) => {
              const [gx, gz] = gradAt(x, z);
              const rows: number[][] = [[x, yBot, z, -gx, 0, -gz, cb.r, cb.g, cb.b]];
              for (let q = 0; q <= ARC; q++) {
                const th = (q / ARC) * (Math.PI / 2);
                const inn = BEV * (1 - Math.cos(th));
                const y = yTop - BEV + BEV * Math.sin(th);
                const c = (q < 2 ? ct.clone().lerp(cm, q / 2) : cm.clone().lerp(cr, (q - 2) / (ARC - 2)));
                rows.push([x + gx * inn, y, z + gz * inn, -gx * Math.cos(th), Math.sin(th), -gz * Math.cos(th), c.r, c.g, c.b]);
              }
              return rows;
            };
            const A = prof(px[k], pz[k]);
            const B = prof(px[k2], pz[k2]);
            for (let r = 0; r < A.length - 1; r++) {
              for (const vtx of [A[r], B[r], A[r + 1], B[r], B[r + 1], A[r + 1]]) {
                wall.push(vtx[0], vtx[1], vtx[2]);
                wallNor.push(vtx[3], vtx[4], vtx[5]);
                wallCol.push(vtx[6], vtx[7], vtx[8]);
              }
            }
          }
        }
      }
      if (top.length) {
        const tg = new THREE.BufferGeometry();
        tg.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
        tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        tg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(top.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
        const tm = new THREE.Mesh(tg, this.topMat(id));
        tm.receiveShadow = true;
        tm.castShadow = true;
        this.terrGroup.add(tm);
      }
      if (wall.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
        wg.setAttribute('normal', new THREE.Float32BufferAttribute(wallNor, 3));
        wg.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));
        const wm = new THREE.Mesh(wg, this.wallMat);
        wm.castShadow = true;
        wm.receiveShadow = true;
        this.terrGroup.add(wm);
      }
    }
  }

  private topMats = new Map<string, THREE.Material>();
  private wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: '#2a1a3a', emissiveIntensity: 0.2, side: THREE.DoubleSide });
  /** land shows its owner's pattern: paw prints, sprinkles, snowflakes... */
  private topMat(id: number) {
    const p = this.game?.players[id - 1];
    const kind = p ? this.kindOf(p) : 'cat';
    const key = `${id}:${kind}`;
    let m = this.topMats.get(key);
    if (!m) {
      const tex = patternTexture(kind, color(id));
      // a little self-glow in its own colors keeps the land candy-bright under realistic light
      m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.6, side: THREE.DoubleSide });
      this.topMats.set(key, m);
    }
    return m;
  }

  // ---------- characters ----------

  /** which character each player is: yours from the picker, rivals get the rest */
  kindOf(p: Player): Kind {
    if (p.human) return this.myKind;
    const others = KINDS.map((k) => k.id).filter((k) => k !== this.myKind);
    return others[(p.id - 2 + this.kindShift) % others.length];
  }
  myKind: Kind = 'cat';
  private kindShift = 0;

  private makeBody(p: Player): Body {
    const kind = this.kindOf(p);
    const m = buildModel(kind, three(color(p.id)), three(light(p.id)), three(dark(p.id)));
    m.root.scale.setScalar(1.0);
    this.level.add(m.root);
    let cr: THREE.Group | null = null;
    if (p.human) {
      cr = crown();
      m.root.add(cr);
    }
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 24), new THREE.MeshBasicMaterial({ color: '#3a2f5a', transparent: true, opacity: 0.22, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    this.level.add(shadow);
    return { m, crown: cr, shadow, phase: Math.random() * 6, lastAng: p.ang, lean: 0, kind };
  }

  private updateBody(p: Player, b: Body, dt: number) {
    if (b.kind !== this.kindOf(p)) {
      // a respawned rival may be someone new
      this.level.remove(b.m.root, b.shadow);
      Object.assign(b, this.makeBody(p));
    }
    b.m.root.visible = p.alive;
    b.shadow.visible = false;
    if (!p.alive) return;
    // stand on top of everything: land, territory and trails
    const ground = 0.78;
    b.phase += dt * 13;
    const hop = Math.abs(Math.sin(b.phase));
    let turn = p.ang - b.lastAng;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    b.lastAng = p.ang;
    b.lean += (Math.max(-0.35, Math.min(0.35, (turn / Math.max(dt, 1e-3)) * 0.05)) - b.lean) * Math.min(1, dt * 8);
    const { root, body, feet, wiggle } = b.m;
    root.position.set(p.x, ground, p.y);
    root.rotation.set(0, -p.ang, 0);
    body.position.y = hop * 0.45;
    body.rotation.set(-b.lean, 0, -0.1);
    const squash = 1 + (hop < 0.25 ? (0.25 - hop) * 0.6 : 0);
    body.scale.set(squash, 1 / squash, squash);
    feet[0].position.x = 0.1 + Math.sin(b.phase) * 0.3;
    feet[1].position.x = 0.1 - Math.sin(b.phase) * 0.3;
    wiggle.forEach((w, i) => (w.rotation.z = Math.sin(b.phase * 0.5 + i * 1.7) * 0.12));
    if (b.crown) {
      b.crown.position.set(0, 2.85 + body.position.y + Math.sin(this.time * 3) * 0.08, 0);
      b.crown.rotation.y = this.time * 1.2;
    }
    const onLand = this.game && this.game.owner[p.cell] ? TERR_TOP + 0.03 : 0.03;
    b.shadow.position.set(p.x + 0.15, onLand, p.y + 0.3);
    b.shadow.scale.setScalar(1 - hop * 0.2);
  }

  // ---------- trails: chunky ribbons ----------

  private updateTrail(p: Player) {
    let mesh = this.trailMeshes.get(p.id);
    const sh = this.trailShadows.get(p.id);
    const cap = this.caps.get(p.id);
    let path = this.paths.get(p.id);
    if (!p.alive || p.pts.length < 2) {
      if (mesh) mesh.visible = false;
      if (sh) sh.visible = false;
      if (cap) cap.visible = false;
      if (path) path.length = 0;
      return;
    }
    // record where the character really goes, densely, so curves stay curves
    if (!path) this.paths.set(p.id, (path = []));
    if (!path.length) path.push(p.pts[0], p.pts[1]);
    const lx = path[path.length - 2], lz = path[path.length - 1];
    if (Math.hypot(p.x - lx, p.y - lz) > 0.22) path.push(p.x, p.y);

    let xs: number[] = [], zs: number[] = [];
    for (let i = 0; i < path.length; i += 2) {
      xs.push(path[i]);
      zs.push(path[i + 1]);
    }
    xs.push(p.x);
    zs.push(p.y);
    // one gentle smoothing pass, ends kept
    if (xs.length > 3) {
      const nx = [xs[0]], nz = [zs[0]];
      for (let i = 1; i < xs.length - 1; i++) {
        nx.push((xs[i - 1] + xs[i] * 2 + xs[i + 1]) / 4);
        nz.push((zs[i - 1] + zs[i] * 2 + zs[i + 1]) / 4);
      }
      nx.push(xs[xs.length - 1]);
      nz.push(zs[zs.length - 1]);
      xs = nx;
      zs = nz;
    }
    const n = xs.length;
    if (n < 2) return;

    // a soft, rounded tube: half-oval profile, cel shaded
    const SEG = 10;
    const hw = 0.42; // half width
    const ht = 0.34; // height
    const base = 0.04;
    const pos = new Float32Array(n * (SEG + 1) * 3);
    const nor = new Float32Array(n * (SEG + 1) * 3);
    const col = new Float32Array(n * (SEG + 1) * 4);
    // distance of each point from the head, to blend color and size where the trail leaves the character
    const fromHead = new Float32Array(n);
    for (let i = n - 2; i >= 0; i--) fromHead[i] = fromHead[i + 1] + Math.hypot(xs[i + 1] - xs[i], zs[i + 1] - zs[i]);
    const cHead = new THREE.Color('#ffffff');
    const cTail = three(mix(color(p.id), [255, 255, 255], 0.38));
    const tmpC = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const d = fromHead[i];
      // swells from thin under the body to full size over ~1.6 cells
      const grow = Math.min(1, 0.8 + (d / 1.6) * 0.2);
      const g2 = grow * grow * (3 - 2 * grow);
      // full character color at the body, easing to the soft trail color over ~4 cells
      // right behind the character it's a soft white glow, fading into the trail color over ~5 cells
      const blend = Math.min(1, d / 5);
      const e = blend * blend * (3 - 2 * blend);
      tmpC.copy(cHead).lerp(cTail, e);
      const alpha = 0.12 + 0.88 * e;
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      let tx = xs[b] - xs[a];
      let tz = zs[b] - zs[a];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const sx = -tz, sz = tx; // sideways
      for (let k = 0; k <= SEG; k++) {
        const th = (k / SEG) * Math.PI;
        const c = Math.cos(th), sn = Math.sin(th);
        const o = (i * (SEG + 1) + k) * 3;
        pos[o] = xs[i] + sx * c * hw * g2;
        pos[o + 1] = base + sn * ht * g2;
        pos[o + 2] = zs[i] + sz * c * hw * g2;
        const q = (i * (SEG + 1) + k) * 4;
        col[q] = tmpC.r; col[q + 1] = tmpC.g; col[q + 2] = tmpC.b; col[q + 3] = alpha;
        let nx = (sx * c) / hw, ny = sn / ht, nz = (sz * c) / hw;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < SEG; k++) {
        const a = i * (SEG + 1) + k;
        const b = a + SEG + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setIndex(idx);
    if (!this.trailMats.has(p.id)) {
      this.trailMats.set(p.id, new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, transparent: true, roughness: 0.35, side: THREE.DoubleSide }));
    }
    const mat = this.trailMats.get(p.id)!;
    if (!mesh) {
      mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.level.add(mesh);
      this.trailMeshes.set(p.id, mesh);
    } else {
      mesh.geometry.dispose();
      mesh.geometry = geo;
    }
    mesh.visible = true;
    // little sparkles twinkling in the glow right behind the character
    for (let k = 0; k < 7 && this.glitterN < 200; k++) {
      const seed = p.id * 31 + k * 7.7;
      const life = (this.time * 1.3 + k / 7) % 1;
      const d = life * 3.2;
      // find the point d cells back from the head
      let i = n - 1;
      while (i > 0 && fromHead[i] < d) i--;
      const t = this.tmp;
      const side = Math.sin(seed * 12.9 + Math.floor(this.time * 1.3 + k / 7) * 3.1) * 0.45;
      t.position.set(xs[i] + side * 0.8, base + ht + 0.1 + life * 0.5, zs[i] + Math.cos(seed * 7.3) * 0.3);
      const sc = Math.sin(life * Math.PI);
      t.scale.set(sc, sc * 1.6, sc);
      t.rotation.set(0, this.time * 3 + k, 0);
      t.updateMatrix();
      this.glitter.setMatrixAt(this.glitterN++, t.matrix);
    }

    // rounded start cap
    let cp = cap;
    if (!cp) {
      cp = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: cTail, roughness: 0.35 }));
      cp.scale.set(hw, ht, hw);
      this.level.add(cp);
      this.caps.set(p.id, cp);
    }
    cp.position.set(xs[0], base, zs[0]);
    cp.visible = true;

    // soft shadow strip on the ground
    const spos = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      let tx = xs[b] - xs[a];
      let tz = zs[b] - zs[a];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      spos.set([xs[i] - tz * 0.55 + 0.18, 0.02, zs[i] + tx * 0.55 + 0.35, xs[i] + tz * 0.55 + 0.18, 0.02, zs[i] - tx * 0.55 + 0.35], i * 6);
    }
    const sidx: number[] = [];
    for (let i = 0; i < n - 1; i++) sidx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3));
    sgeo.setIndex(sidx);
    let shm = sh;
    if (!shm) {
      this.trailShadowMat.side = THREE.DoubleSide;
      shm = new THREE.Mesh(sgeo, this.trailShadowMat);
      shm.frustumCulled = false;
      this.level.add(shm);
      this.trailShadows.set(p.id, shm);
    } else {
      shm.geometry.dispose();
      shm.geometry = sgeo;
    }
    shm.visible = true;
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
    const span = 22;
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = span / (2 * Math.tan(fov / 2) * Math.min(aspect, 1));
    const tilt = 1.0; // radians above the horizon
    this.camera.position.set(this.cam.x, Math.sin(tilt) * dist, this.cam.z + Math.cos(tilt) * dist);
    this.camera.lookAt(this.cam.x, 0, this.cam.z);
    // the shadow box follows you, so shadows stay sharp wherever you are
    this.sun.target.position.set(this.cam.x, 0, this.cam.z - 4);
    this.sun.position.set(this.cam.x - 18, 40, this.cam.z - 16);

    this.glitterN = 0;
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

    this.glitter.count = this.glitterN;
    this.glitter.instanceMatrix.needsUpdate = true;
    this.updateBits(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** model sheet: every character in a row, for checking the art (?sheet) */
  showcase() {
    this.level.clear();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.MeshBasicMaterial({ color: '#fbf7e6' }));
    ground.rotation.x = -Math.PI / 2;
    this.level.add(ground);
    KINDS.forEach((k, i) => {
      const id = i + 2;
      const m = buildModel(k.id, three(color(id)), three(light(id)), three(dark(id)));
      m.root.position.set((i % 4) * 3.6 - 5.4, 0, Math.floor(i / 4) * 4.2 - 2.1);
      m.root.rotation.y = -Math.PI / 2 + 0.5; // face the camera, a little turned
      this.level.add(m.root);
    });
    this.camera.position.set(0, 9, 11);
    this.camera.lookAt(0, 0.6, 0);
  }

  renderShowcase() {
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
