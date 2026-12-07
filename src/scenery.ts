// The world around the game: stylized water that knows where the coast is, and a meadow ground.
import * as THREE from 'three';
import type { Game } from './core/game.ts';

/** sea cells kept around the map so waves and depth continue past the grid */
const PAD = 24;
const MAXD = 24;

/**
 * Distance (in cells) from every cell to the coast, outside the country.
 * Two-pass chamfer distance on a padded grid; stored as a small float texture.
 */
function coastDistance(g: Game) {
  const W = g.W + PAD * 2;
  const H = g.H + PAD * 2;
  const d = new Float32Array(W * H).fill(1e9);
  for (let y = 0; y < g.H; y++) for (let x = 0; x < g.W; x++) if (g.inside[y * g.W + x]) d[(y + PAD) * W + x + PAD] = 0;
  const A = 1, B = Math.SQRT2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + A);
      if (y > 0) {
        v = Math.min(v, d[i - W] + A);
        if (x > 0) v = Math.min(v, d[i - W - 1] + B);
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + B);
      }
      d[i] = v;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let v = d[i];
      if (x < W - 1) v = Math.min(v, d[i + 1] + A);
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + A);
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + B);
        if (x > 0) v = Math.min(v, d[i + W - 1] + B);
      }
      d[i] = v;
    }
  }
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = Math.min(255, Math.round((Math.min(d[i], MAXD) / MAXD) * 255));
    data[i * 4] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, W, H };
}

const waterVert = /* glsl */ `
varying vec2 vXZ;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// colors are written as display (sRGB) values; no tone mapping on the water
const waterFrag = /* glsl */ `
uniform sampler2D uDist;
uniform vec2 uOrigin;
uniform vec2 uSize;
uniform float uTime;
varying vec2 vXZ;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void main() {
  vec2 uv = (vXZ - uOrigin) / uSize;
  float dist = ${MAXD.toFixed(1)};
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) dist = texture2D(uDist, uv).r * ${MAXD.toFixed(1)};
  // wobble the distance a little so foam lines aren't perfect offsets of the coast
  float wob = noise(vXZ * 0.35 + uTime * 0.15) * 0.9 - 0.45;
  float d = max(0.0, dist + wob);

  // depth color: bright lagoon at the shore, deep blue far out
  vec3 shallow = vec3(0.50, 0.93, 0.93);
  vec3 mid = vec3(0.30, 0.80, 0.96);
  vec3 deep = vec3(0.20, 0.58, 0.93);
  vec3 col = mix(shallow, mid, smoothstep(0.5, 5.0, d));
  col = mix(col, deep, smoothstep(5.0, 18.0, d));

  // soft caustic shimmer: two drifting noise layers, bright where they line up
  float c1 = noise(vXZ * 1.1 + vec2(uTime * 0.25, uTime * 0.1));
  float c2 = noise(vXZ * 1.4 - vec2(uTime * 0.12, uTime * 0.22) + 7.0);
  float caustic = smoothstep(0.75, 0.95, 1.0 - abs(c1 - c2) * 2.5);
  col += vec3(1.0) * caustic * 0.1 * (1.0 - smoothstep(4.0, 16.0, d) * 0.6);

  // waves rolling toward the beach: bands that travel inward and fade with distance
  float w = fract(d * 0.28 + uTime * 0.32);
  float band = smoothstep(0.0, 0.06, w) * (1.0 - smoothstep(0.1, 0.22, w));
  float near = 1.0 - smoothstep(1.5, 9.0, d);
  col = mix(col, vec3(1.0), band * near * 0.7);

  // white foam hugging the coast, breathing in and out
  float edge = 0.7 + 0.25 * sin(uTime * 1.6 + noise(vXZ * 0.6) * 6.0);
  float foam = 1.0 - smoothstep(edge * 0.9, edge * 1.4, d);
  col = mix(col, vec3(1.0), foam * 0.9);

  // tiny sparkles far out
  // tiny round glints far out, twinkling
  vec2 cell = floor(vXZ * 0.8);
  float h = hash(cell);
  float tw = max(0.0, sin(uTime * 2.5 + h * 40.0));
  float dot = 1.0 - smoothstep(0.03, 0.09, length(fract(vXZ * 0.8) - 0.5));
  col += step(0.93, h) * dot * tw * 0.6 * smoothstep(3.0, 8.0, d);

  gl_FragColor = vec4(col, 1.0);
}`;

export function makeWater(g: Game, y: number) {
  const { tex, W, H } = coastDistance(g);
  const uniforms = {
    uDist: { value: tex },
    uOrigin: { value: new THREE.Vector2(-PAD, -PAD) },
    uSize: { value: new THREE.Vector2(W, H) },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: waterVert, fragmentShader: waterFrag, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(g.W / 2, y, g.H / 2);
  return { mesh, uniforms };
}

/**
 * Meadow ground for the top of the country: soft green-cream with gentle color patches,
 * little grass strokes and a sandy beach along the coast. Painted once per level.
 */
export function makeGroundTexture(g: Game): THREE.CanvasTexture {
  const R = 8; // pixels per cell
  const { W, H, poly } = g;
  const c = document.createElement('canvas');
  c.width = W * R;
  c.height = H * R;
  const x = c.getContext('2d')!;
  let seed = W * 131 + H;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.fillStyle = '#e6f3c9';
  x.fillRect(0, 0, c.width, c.height);
  // big soft patches of lighter and deeper green
  x.filter = `blur(${R * 2}px)`;
  const patches = Math.round((W * H) / 30);
  for (let i = 0; i < patches; i++) {
    const r = (3 + rnd() * 8) * R;
    x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,235,0.35)' : 'rgba(170,215,140,0.28)';
    x.beginPath();
    x.arc(rnd() * c.width, rnd() * c.height, r, 0, Math.PI * 2);
    x.fill();
  }
  x.filter = 'none';
  // little grass strokes
  x.lineCap = 'round';
  x.lineWidth = R * 0.12;
  const blades = Math.round(W * H * 1.6);
  for (let i = 0; i < blades; i++) {
    const px = rnd() * c.width;
    const py = rnd() * c.height;
    const tone = rnd();
    x.strokeStyle = tone < 0.7 ? 'rgba(120,185,105,0.35)' : 'rgba(255,255,240,0.6)';
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + (rnd() - 0.5) * R * 0.3, py - R * (0.25 + rnd() * 0.25));
    x.stroke();
  }
  // sandy beach along the coast
  x.scale(R, R);
  x.lineJoin = 'round';
  x.beginPath();
  poly.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
  x.filter = `blur(${R * 0.4}px)`;
  x.strokeStyle = '#f7e6b5';
  x.lineWidth = 3.2;
  x.stroke();
  x.filter = 'none';
  x.strokeStyle = '#fbefc9';
  x.lineWidth = 1.6;
  x.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 8;
  tex.repeat.set(1 / W, 1 / H);
  return tex;
}
