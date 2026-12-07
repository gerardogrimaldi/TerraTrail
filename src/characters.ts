// The cast: little 3D toys built from simple shapes, cel-shaded with a dark outline.
// Every model faces +x, stands on y = 0, and is about 2 units tall.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type Kind = 'cat' | 'frog' | 'bunny' | 'penguin' | 'donut' | 'onigiri' | 'robot' | 'paint';
export const KINDS: { id: Kind; name: string; icon: string }[] = [
  { id: 'cat', name: 'Cat', icon: '🐱' },
  { id: 'frog', name: 'Frog', icon: '🐸' },
  { id: 'bunny', name: 'Bunny', icon: '🐰' },
  { id: 'penguin', name: 'Penguin', icon: '🐧' },
  { id: 'donut', name: 'Donut', icon: '🍩' },
  { id: 'onigiri', name: 'Rice ball', icon: '🍙' },
  { id: 'robot', name: 'Robot', icon: '🤖' },
  { id: 'paint', name: 'Paint pot', icon: '🎨' },
];

export interface Model {
  root: THREE.Group;
  /** bobs and squashes */
  body: THREE.Group;
  feet: THREE.Object3D[];
  /** wiggly bits (ears, antenna, tail) */
  wiggle: THREE.Object3D[];
}

// 3-step toon ramp: soft shadow, mid, full light
export const ramp = (() => {
  const t = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]), 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const INK = new THREE.MeshBasicMaterial({ color: '#3a2752', side: THREE.BackSide });
const mats = new Map<string, THREE.Material>();
function toon(c: THREE.ColorRepresentation): THREE.Material {
  const key = new THREE.Color(c).getHexString();
  let m = mats.get(key);
  if (!m) {
    // shiny toy plastic: lit by the environment, soft clear coat on top
    m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.42, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.28 });
    mats.set(key, m);
  }
  return m;
}
const flat = (c: THREE.ColorRepresentation) => new THREE.MeshBasicMaterial({ color: c });

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, ink = 0.06): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (ink > 0) {
    // outline: the same shape, a bit bigger, inside-out and dark
    const o = new THREE.Mesh(geo, INK);
    o.scale.setScalar(1 + ink);
    m.add(o);
  }
  return m;
}
const sphere = (r: number, w = 24, h = 18) => new THREE.SphereGeometry(r, w, h);

/** big shiny cartoon eyes, looking forward (+x) */
function eyes(parent: THREE.Object3D, x: number, y: number, gap: number, size = 1) {
  for (const s of [-1, 1]) {
    const white = mesh(sphere(0.25 * size, 18, 14), flat('#ffffff'), x, y, gap * s, 0.12);
    white.scale.set(0.55, 1.12, 0.95);
    parent.add(white);
    const pupil = mesh(sphere(0.17 * size, 16, 12), flat('#2a1d40'), x + 0.1 * size, y - 0.02, gap * s, 0);
    pupil.scale.set(0.5, 1.15, 0.95);
    parent.add(pupil);
    const shine = mesh(sphere(0.055 * size, 8, 6), flat('#ffffff'), x + 0.2 * size, y + 0.08 * size, gap * s + 0.05 * size * s, 0);
    parent.add(shine);
  }
}
function blush(parent: THREE.Object3D, x: number, y: number, gap: number) {
  for (const s of [-1, 1]) {
    const b = mesh(sphere(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: '#ff7fa8', transparent: true, opacity: 0.8 }), x, y, gap * s, 0);
    b.scale.set(0.25, 0.55, 1);
    parent.add(b);
  }
}
function smile(parent: THREE.Object3D, x: number, y: number, r = 0.12) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.032, 6, 16, Math.PI), flat('#2a1d40'));
  m.position.set(x, y, 0);
  m.rotation.set(0, Math.PI / 2, Math.PI);
  parent.add(m);
}
function feet(root: THREE.Group, c: THREE.ColorRepresentation, spread = 0.42, size = 0.27): THREE.Object3D[] {
  return [-1, 1].map((s) => {
    const f = mesh(sphere(size, 14, 10), toon(c), 0.1, size * 0.55, spread * s, 0.1);
    f.scale.set(1.35, 0.6, 1);
    root.add(f);
    return f;
  });
}

export function buildModel(kind: Kind, main: THREE.Color, light: THREE.Color, shade: THREE.Color): Model {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const wiggle: THREE.Object3D[] = [];
  let f: THREE.Object3D[];

  if (kind === 'cat') {
    const b = mesh(sphere(1), toon(main), 0, 1, 0);
    b.scale.set(0.95, 0.9, 1);
    body.add(b);
    const belly = mesh(sphere(0.6), toon(light), 0.5, 0.82, 0, 0);
    belly.scale.set(0.55, 0.8, 0.85);
    body.add(belly);
    for (const s of [-1, 1]) {
      const ear = mesh(new THREE.ConeGeometry(0.3, 0.5, 4), toon(main), -0.05, 1.82, 0.48 * s);
      ear.rotation.set(0.3 * s, Math.PI / 4, 0);
      body.add(ear);
      const inner = mesh(new THREE.ConeGeometry(0.16, 0.3, 4), toon('#ffb3c8'), 0.08, 1.8, 0.46 * s, 0);
      inner.rotation.set(0.3 * s, Math.PI / 4, 0);
      body.add(inner);
      wiggle.push(ear);
      for (const k of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 4), flat('#3a2752'));
        w.rotation.set(Math.PI / 2 + 0.15 * k, 0, 0);
        w.position.set(0.88, 0.95 + 0.05 * k, 0.5 * s);
        body.add(w);
      }
    }
    const nose = mesh(sphere(0.07, 8, 6), toon('#ff8fb0'), 0.95, 1.02, 0, 0);
    body.add(nose);
    eyes(body, 0.78, 1.22, 0.33);
    blush(body, 0.84, 0.95, 0.58);
    smile(body, 0.95, 0.92, 0.09);
    const tail = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.8, 0.6, 0), new THREE.Vector3(-1.25, 0.9, 0), new THREE.Vector3(-1.2, 1.5, 0.15)]), 12, 0.12, 8), toon(main), 0, 0, 0, 0);
    body.add(tail);
    wiggle.push(tail);
    f = feet(root, shade);
  } else if (kind === 'frog') {
    const b = mesh(sphere(1), toon(main), 0, 0.78, 0);
    b.scale.set(1.05, 0.72, 1.12);
    body.add(b);
    const belly = mesh(sphere(0.6), toon(light), 0.55, 0.62, 0, 0);
    belly.scale.set(0.55, 0.65, 1.1);
    body.add(belly);
    for (const s of [-1, 1]) {
      const bump = mesh(sphere(0.38), toon(main), 0.3, 1.38, 0.42 * s);
      body.add(bump);
      wiggle.push(bump);
    }
    eyes(body, 0.62, 1.42, 0.42, 1.05);
    blush(body, 0.9, 0.85, 0.62);
    smile(body, 0.98, 0.84, 0.3);
    f = feet(root, shade, 0.55, 0.32);
  } else if (kind === 'bunny') {
    const b = mesh(sphere(1), toon(light.clone().lerp(new THREE.Color('#ffffff'), 0.4)), 0, 1, 0);
    b.scale.set(0.95, 0.95, 0.95);
    body.add(b);
    for (const s of [-1, 1]) {
      const ear = mesh(new THREE.CapsuleGeometry(0.17, 0.75, 6, 12), toon(main), -0.1, 2.1, 0.3 * s);
      ear.rotation.set(0.25 * s, 0, 0.15);
      body.add(ear);
      const inner = mesh(new THREE.CapsuleGeometry(0.08, 0.5, 4, 8), toon('#ffb3c8'), 0.05, 2.1, 0.3 * s, 0);
      inner.rotation.set(0.25 * s, 0, 0.15);
      body.add(inner);
      wiggle.push(ear);
    }
    const nose = mesh(sphere(0.08, 8, 6), toon('#ff8fb0'), 0.95, 1.0, 0, 0);
    body.add(nose);
    const teeth = mesh(new THREE.BoxGeometry(0.04, 0.14, 0.14), flat('#ffffff'), 0.94, 0.82, 0, 0.15);
    body.add(teeth);
    eyes(body, 0.78, 1.22, 0.33);
    blush(body, 0.82, 0.95, 0.6);
    const tail = mesh(sphere(0.25, 12, 10), toon('#ffffff'), -0.95, 0.75, 0);
    body.add(tail);
    f = feet(root, main, 0.4, 0.3);
  } else if (kind === 'penguin') {
    const b = mesh(sphere(1), toon(main), 0, 1.05, 0);
    b.scale.set(0.88, 1.08, 0.92);
    body.add(b);
    const belly = mesh(sphere(0.8), toon('#ffffff'), 0.3, 0.95, 0, 0);
    belly.scale.set(0.75, 1.05, 0.95);
    body.add(belly);
    const beak = mesh(new THREE.ConeGeometry(0.13, 0.3, 10), toon('#ffb347'), 0.98, 1.05, 0, 0.1);
    beak.rotation.z = -Math.PI / 2;
    body.add(beak);
    for (const s of [-1, 1]) {
      const fl = mesh(sphere(0.35), toon(main), -0.05, 0.95, 0.85 * s);
      fl.scale.set(0.5, 1, 0.25);
      fl.rotation.x = -0.4 * s;
      body.add(fl);
      wiggle.push(fl);
    }
    eyes(body, 0.74, 1.35, 0.3, 0.9);
    blush(body, 0.8, 1.05, 0.52);
    f = feet(root, '#ffb347', 0.35, 0.26);
  } else if (kind === 'donut') {
    const dough = mesh(new THREE.TorusGeometry(0.72, 0.42, 16, 32), toon('#e8b27a'), 0, 1.15, 0);
    dough.rotation.y = Math.PI / 2;
    body.add(dough);
    const icing = mesh(new THREE.TorusGeometry(0.72, 0.36, 16, 32), toon(main), 0.13, 1.15, 0, 0.04);
    icing.rotation.y = Math.PI / 2;
    icing.scale.set(1.04, 1.04, 0.85);
    body.add(icing);
    const sprinkle = ['#ffffff', '#ff6f91', '#ffe066', '#7ad7ff', '#9be37a'];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      if (a > 0.9 && a < 2.2) continue; // leave the face area clear
      const r = 0.72 + (i % 3 - 1) * 0.15;
      const sp = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.12, 2, 4), flat(sprinkle[i % sprinkle.length]));
      sp.position.set(0.5, 1.15 + Math.sin(a) * r, Math.cos(a) * r);
      sp.rotation.set(i, i * 2, i * 3);
      body.add(sp);
    }
    eyes(body, 0.52, 1.92, 0.27, 0.85);
    blush(body, 0.5, 1.68, 0.52);
    smile(body, 0.55, 1.68, 0.08);
    f = feet(root, '#c98a50', 0.38, 0.24);
  } else if (kind === 'onigiri') {
    const tri = new THREE.Shape();
    const R = 0.95;
    const pts = [0, 1, 2].map((i) => {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      return new THREE.Vector2(Math.cos(a) * R, Math.sin(a) * R);
    });
    tri.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((p) => tri.lineTo(p.x, p.y));
    tri.closePath();
    const geo = new THREE.ExtrudeGeometry(tri, { depth: 0.55, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.38, bevelSegments: 6, curveSegments: 4 });
    geo.center();
    const rice = mesh(geo, toon('#ffffff'), 0, 1.05, 0, 0.05);
    rice.rotation.y = Math.PI / 2;
    body.add(rice);
    const nori = mesh(new THREE.BoxGeometry(0.2, 0.62, 0.95), toon('#2f4a3a'), 0.55, 0.52, 0, 0.06);
    body.add(nori);
    // team-colored bandana knot on top
    const band = mesh(new THREE.TorusGeometry(0.35, 0.09, 8, 20), toon(main), 0, 1.85, 0, 0.12);
    band.rotation.x = Math.PI / 2;
    body.add(band);
    const knot = mesh(sphere(0.16, 10, 8), toon(main), -0.35, 1.85, 0);
    body.add(knot);
    wiggle.push(knot);
    eyes(body, 0.6, 1.22, 0.28, 0.85);
    blush(body, 0.62, 1.0, 0.52);
    smile(body, 0.66, 0.98, 0.08);
    f = feet(root, '#e0d6c6', 0.36, 0.24);
  } else if (kind === 'robot') {
    const b = mesh(new RoundedBoxGeometry(1.6, 1.5, 1.6, 4, 0.35), toon(main), 0, 1.0, 0);
    body.add(b);
    const screen = mesh(new RoundedBoxGeometry(0.1, 0.85, 1.15, 2, 0.04), flat('#25324a'), 0.8, 1.08, 0, 0.08);
    body.add(screen);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.14, 4, 8), flat('#7ffcff'));
      eye.position.set(0.87, 1.15, 0.27 * s);
      body.add(eye);
      const arm = mesh(new THREE.CapsuleGeometry(0.12, 0.35, 4, 8), toon(shade), 0, 0.9, 0.9 * s);
      arm.rotation.x = 0.4 * s;
      body.add(arm);
      wiggle.push(arm);
    }
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 4, 12, Math.PI), flat('#7ffcff'));
    mouth.position.set(0.87, 0.9, 0);
    mouth.rotation.set(0, Math.PI / 2, Math.PI);
    body.add(mouth);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 6), toon('#8a7aa8'));
    rod.position.y = 1.95;
    body.add(rod);
    const ball = mesh(sphere(0.15, 12, 10), toon('#ffdd55'), 0, 2.2, 0);
    body.add(ball);
    wiggle.push(ball);
    f = [-1, 1].map((s) => {
      const ft = mesh(new RoundedBoxGeometry(0.5, 0.25, 0.4, 2, 0.08), toon(shade), 0.1, 0.12, 0.42 * s);
      root.add(ft);
      return ft;
    });
  } else {
    // paint pot
    const can = mesh(new THREE.CylinderGeometry(0.85, 0.8, 1.4, 28), toon('#eef0f6'), 0, 0.95, 0);
    body.add(can);
    const label = mesh(new THREE.CylinderGeometry(0.865, 0.815, 0.7, 28, 1, true), toon(main), 0, 0.85, 0, 0);
    body.add(label);
    const paint = mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.12, 28), toon(main), 0, 1.68, 0, 0.04);
    body.add(paint);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      if (Math.cos(a) > 0.5) continue; // no drips over the face
      const drip = mesh(new THREE.CapsuleGeometry(0.1, 0.25 + (i % 2) * 0.2, 4, 8), toon(main), Math.cos(a) * 0.86, 1.48 - (i % 2) * 0.1, Math.sin(a) * 0.86, 0);
      body.add(drip);
    }
    const handle = mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.1, 8), toon('#c58b5c'), -0.3, 2.2, 0.2);
    handle.rotation.set(0.3, 0, 0.35);
    body.add(handle);
    const tip = mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.3, 10), toon(main), -0.12, 1.75, 0.06);
    tip.rotation.set(0.3, 0, 0.35);
    body.add(tip);
    wiggle.push(handle);
    eyes(body, 0.88, 1.15, 0.3, 0.9);
    blush(body, 0.9, 0.9, 0.52);
    smile(body, 0.93, 0.88, 0.09);
    f = feet(root, shade, 0.4, 0.26);
  }
  return { root, body, feet: f, wiggle };
}

/** your crown, to tell you apart */
export function crown(): THREE.Group {
  const g = new THREE.Group();
  const gold = toon('#ffd34d');
  const band = mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.2, 18, 1, true), gold, 0, 0, 0, 0.08);
  (band.material as THREE.Material).side = THREE.DoubleSide;
  g.add(band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.add(mesh(new THREE.ConeGeometry(0.09, 0.24, 6), gold, Math.cos(a) * 0.36, 0.2, Math.sin(a) * 0.36, 0.1));
    g.add(mesh(sphere(0.05, 6, 4), flat(i % 2 ? '#ff6f91' : '#6fc3ff'), Math.cos(a) * 0.39, 0, Math.sin(a) * 0.39, 0));
  }
  return g;
}
