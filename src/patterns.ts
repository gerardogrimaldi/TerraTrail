// Each character stamps its own little pattern on the land it owns.
import * as THREE from 'three';
import type { Kind } from './characters.ts';

type RGB = [number, number, number];
const rgb = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t].map(Math.round) as RGB;

/** world cells covered by one tile of the pattern */
export const TILE = 5;
const SIZE = 256;

function paw(g: CanvasRenderingContext2D) {
  g.beginPath();
  g.ellipse(0, 8, 15, 12, 0, 0, Math.PI * 2);
  g.fill();
  for (const [x, y] of [[-15, -8], [-5, -16], [6, -16], [16, -8]]) {
    g.beginPath();
    g.ellipse(x, y, 5.5, 7, x * 0.02, 0, Math.PI * 2);
    g.fill();
  }
}
function lily(g: CanvasRenderingContext2D, flower: string) {
  g.beginPath();
  g.moveTo(0, 0);
  g.arc(0, 0, 18, 0.35, Math.PI * 2 - 0.05);
  g.closePath();
  g.fill();
  g.fillStyle = flower;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.beginPath();
    g.ellipse(Math.cos(a) * 5 - 4, Math.sin(a) * 5 - 4, 4, 2.5, a, 0, Math.PI * 2);
    g.fill();
  }
}
function carrot(g: CanvasRenderingContext2D, leaf: string) {
  g.beginPath();
  g.moveTo(-7, -12);
  g.quadraticCurveTo(0, -16, 7, -12);
  g.lineTo(1, 18);
  g.quadraticCurveTo(0, 20, -1, 18);
  g.closePath();
  g.fill();
  g.fillStyle = leaf;
  for (const a of [-0.5, 0, 0.5]) {
    g.save();
    g.translate(0, -14);
    g.rotate(a);
    g.beginPath();
    g.ellipse(0, -7, 3, 8, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}
function flake(g: CanvasRenderingContext2D) {
  g.lineCap = 'round';
  g.lineWidth = 3.5;
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i / 6) * Math.PI * 2);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -18);
    g.moveTo(0, -10);
    g.lineTo(-5, -15);
    g.moveTo(0, -10);
    g.lineTo(5, -15);
    g.stroke();
    g.restore();
  }
}
function splat(g: CanvasRenderingContext2D, seed: number) {
  g.beginPath();
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 13 + Math.sin(i * 2.7 + seed) * 4 + (i % 3 === 0 ? 4 : 0);
    if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  for (let i = 0; i < 4; i++) {
    const a = seed + i * 1.7;
    g.beginPath();
    g.arc(Math.cos(a) * 24, Math.sin(a) * 24, 3 + (i % 2) * 2, 0, Math.PI * 2);
    g.fill();
  }
}
function bolt(g: CanvasRenderingContext2D, hole: string) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    if (i) g.lineTo(Math.cos(a) * 13, Math.sin(a) * 13);
    else g.moveTo(Math.cos(a) * 13, Math.sin(a) * 13);
  }
  g.closePath();
  g.fill();
  g.fillStyle = hole;
  g.beginPath();
  g.arc(0, 0, 5.5, 0, Math.PI * 2);
  g.fill();
}

const cache = new Map<string, THREE.CanvasTexture>();

export function patternTexture(kind: Kind, base: RGB): THREE.CanvasTexture {
  const key = kind + base.join(',');
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  g.fillStyle = rgb(base);
  g.fillRect(0, 0, SIZE, SIZE);
  const soft = rgb(mix(base, [255, 255, 255], 0.3));
  const deep = rgb(mix(base, [70, 45, 95], 0.18));
  g.fillStyle = soft;
  g.strokeStyle = soft;
  // staggered grid of motifs, each a little rotated; drawn wrapped so the tile repeats seamlessly
  const spots: [number, number, number][] = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) spots.push([(i + (j % 2) * 0.5) * (SIZE / 3) + 20, j * (SIZE / 3) + 30, (i * 7 + j * 3) % 5]);
  for (const [sx, sy, r] of spots) {
    for (const ox of [-SIZE, 0, SIZE]) {
      for (const oy of [-SIZE, 0, SIZE]) {
        g.save();
        g.translate(sx + ox, sy + oy);
        g.rotate((r - 2) * 0.35);
        g.scale(1.25, 1.25);
        g.fillStyle = soft;
        g.strokeStyle = soft;
        if (kind === 'cat') paw(g);
        else if (kind === 'frog') lily(g, '#ffffff');
        else if (kind === 'bunny') carrot(g, deep);
        else if (kind === 'penguin') flake(g);
        else if (kind === 'paint') splat(g, r * 1.3);
        else if (kind === 'robot') bolt(g, deep);
        else if (kind === 'donut') {
          const sp = ['#ffffff', '#ff6f91', '#ffe066', '#7ad7ff', '#9be37a'];
          for (let k = 0; k < 7; k++) {
            g.save();
            g.fillStyle = sp[(k + r) % sp.length];
            g.translate(Math.cos(k * 2.4 + r) * 20, Math.sin(k * 1.9 + r) * 20);
            g.rotate(k * 1.3 + r);
            g.beginPath();
            g.roundRect(-6, -2, 12, 4, 2);
            g.fill();
            g.restore();
          }
        } else {
          // rice ball: grains and a few sesame seeds
          g.fillStyle = '#ffffff';
          for (let k = 0; k < 6; k++) {
            g.save();
            g.translate(Math.cos(k * 2.1 + r) * 16, Math.sin(k * 1.7 + r) * 16);
            g.rotate(k + r);
            g.beginPath();
            g.ellipse(0, 0, 6, 3.2, 0, 0, Math.PI * 2);
            g.fill();
            g.restore();
          }
          g.fillStyle = deep;
          for (let k = 0; k < 3; k++) {
            g.beginPath();
            g.ellipse(Math.cos(k * 2 + r) * 6, Math.sin(k * 2 + r) * 6, 2.2, 1.3, k, 0, Math.PI * 2);
            g.fill();
          }
        }
        g.restore();
      }
    }
  }
  // robots also get circuit traces between bolts
  if (kind === 'robot') {
    g.strokeStyle = soft;
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    for (const [sx, sy] of spots) {
      g.moveTo(sx + 18, sy);
      g.lineTo(sx + 40, sy);
      g.lineTo(sx + 52, sy + 14);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}
