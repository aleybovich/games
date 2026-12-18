// Textures painted on canvases at start-up: the soft glow used by every light, hull plating
// (colour, bump and roughness from one panel layout), and the rings of a shock wave.
import { THREE } from './three.js';
import { mulberry32 } from '../model/rng.js';

function canvasOf(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas;
}

function radialTexture(stops, size = 128) {
  const canvas = canvasOf(size);
  const g = canvas.getContext('2d');
  const half = size / 2;
  const gradient = g.createRadialGradient(half, half, 0, half, half, half);
  for (const [at, colour] of stops) gradient.addColorStop(at, colour);
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

let glow = null;
export function glowTexture() {
  return glow || (glow = radialTexture([[0, 'rgba(255,255,255,1)'], [0.16, 'rgba(255,255,255,.8)'], [0.42, 'rgba(255,255,255,.2)'], [1, 'rgba(255,255,255,0)']]));
}
let ring = null;
export function ringTexture() {
  return ring || (ring = radialTexture([[0, 'rgba(255,255,255,0)'], [0.8, 'rgba(255,255,255,0)'], [0.9, 'rgba(255,255,255,.3)'], [0.94, 'rgba(255,255,255,.9)'], [0.97, 'rgba(255,255,255,.25)'], [1, 'rgba(255,255,255,0)']], 256));
}
let streak = null;
/** A horizontal lens streak. */
export function streakTexture() {
  if (streak) return streak;
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 32;
  const g = canvas.getContext('2d');
  const image = g.createImageData(256, 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 256; x++) {
    const dx = (x - 127.5) / 127.5, dy = (y - 15.5) / 15.5;
    const a = Math.max(0, 1 - Math.abs(dx)) ** 2.2 * Math.exp(-dy * dy * 9);
    const i = (y * 256 + x) * 4;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
    image.data[i + 3] = a * 255;
  }
  g.putImageData(image, 0, 0);
  return (streak = new THREE.CanvasTexture(canvas));
}

/** An additive glow sprite; colours above 1 bloom. */
export function glowSprite(color, scale, opacity = 1) {
  const material = new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

const PLATING_SIZE = 512;
const platings = new Map();
/**
 * Hull plating: { map, bumpMap, roughnessMap }, tiling. One panel layout drives all three, so seams are
 * dark, recessed and rough in the same places. `style`: 'ship' (small panels, stripes) or 'station' (large plates).
 */
export function plating(style = 'ship') {
  if (platings.has(style)) return platings.get(style);
  const rand = mulberry32(style === 'ship' ? 71 : 1913);
  const size = PLATING_SIZE;
  const colour = canvasOf(size), bump = canvasOf(size), rough = canvasOf(size);
  const c = colour.getContext('2d'), b = bump.getContext('2d'), r = rough.getContext('2d');
  c.fillStyle = '#c9c9c9'; c.fillRect(0, 0, size, size);
  b.fillStyle = '#808080'; b.fillRect(0, 0, size, size);
  r.fillStyle = '#6a6a6a'; r.fillRect(0, 0, size, size);

  // panels: recursive splits of the square, each a slightly different shade, height and finish
  const minPanel = style === 'ship' ? 34 : 60;
  const panels = [];
  (function split(x, y, w, h, depth) {
    const canSplit = (w > minPanel * 2 || h > minPanel * 2) && depth < 7;
    if (canSplit && (depth < 2 || rand() < 0.82)) {
      const vertical = w > h ? rand() < 0.8 : rand() < 0.2;
      if (vertical && w > minPanel * 2) { const cut = Math.round(w * (0.3 + rand() * 0.4)); split(x, y, cut, h, depth + 1); split(x + cut, y, w - cut, h, depth + 1); return; }
      if (h > minPanel * 2) { const cut = Math.round(h * (0.3 + rand() * 0.4)); split(x, y, w, cut, depth + 1); split(x, y + cut, w, h - cut, depth + 1); return; }
    }
    panels.push([x, y, w, h]);
  })(0, 0, size, size, 0);

  for (const [x, y, w, h] of panels) {
    const shade = style === 'ship' ? 168 + Math.floor(rand() * 70) : 186 + Math.floor(rand() * 40);
    c.fillStyle = `rgb(${shade},${shade},${shade})`; c.fillRect(x, y, w, h);
    const lift = 118 + Math.floor(rand() * 30);
    b.fillStyle = `rgb(${lift},${lift},${lift})`; b.fillRect(x, y, w, h);
    const finish = 70 + Math.floor(rand() * 90);
    r.fillStyle = `rgb(${finish},${finish},${finish})`; r.fillRect(x, y, w, h);
    // seams
    c.strokeStyle = 'rgba(20,22,26,.85)'; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2);
    b.strokeStyle = '#202020'; b.lineWidth = 3; b.strokeRect(x + 1, y + 1, w - 2, h - 2);
    r.strokeStyle = '#d0d0d0'; r.lineWidth = 3; r.strokeRect(x + 1, y + 1, w - 2, h - 2);
    // details: vents, hatches, rivet rows
    const detail = rand();
    if (detail < 0.22 && w > 40 && h > 26) {
      const slats = 3 + Math.floor(rand() * 4);
      for (let k = 0; k < slats; k++) {
        const sy = y + 8 + k * ((h - 16) / slats);
        c.fillStyle = 'rgba(15,16,20,.8)'; c.fillRect(x + 8, sy, w - 16, 3);
        b.fillStyle = '#303030'; b.fillRect(x + 8, sy, w - 16, 3);
      }
    } else if (detail < 0.4 && w > 30 && h > 30) {
      const inset = 7;
      c.strokeStyle = 'rgba(30,32,38,.7)'; c.lineWidth = 1.5; c.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
      b.strokeStyle = '#505050'; b.lineWidth = 2; b.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
    } else if (detail < 0.6) {
      c.fillStyle = 'rgba(40,42,48,.75)';
      for (let rx = x + 6; rx < x + w - 4; rx += 9) { c.fillRect(rx, y + 5, 2, 2); c.fillRect(rx, y + h - 7, 2, 2); }
    }
  }
  // wear: streaks and blotches, darker and rougher
  for (let k = 0; k < (style === 'ship' ? 90 : 60); k++) {
    const x = rand() * size, y = rand() * size, w = 2 + rand() * 5, h = 14 + rand() * 70;
    const alpha = 0.03 + rand() * 0.09;
    c.fillStyle = `rgba(0,0,0,${alpha})`; c.fillRect(x, y, w, h);
    r.fillStyle = `rgba(255,255,255,${alpha * 1.6})`; r.fillRect(x, y, w, h);
  }
  const make = (canvas, srgb) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    if (srgb) texture.encoding = THREE.sRGBEncoding;
    return texture;
  };
  const set = { map: make(colour, true), bumpMap: make(bump, false), roughnessMap: make(rough, false) };
  platings.set(style, set);
  return set;
}

/**
 * Gives a geometry box-projected UVs so plating tiles without stretching: each triangle is mapped along
 * the axis its face points down. Returns a non-indexed geometry, with flat normals unless `smooth` keeps the originals.
 */
export function boxUV(geometry, scale = 0.02, smooth = false) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.attributes.position;
  const uv = new Float32Array(position.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i); b.fromBufferAttribute(position, i + 1); c.fromBufferAttribute(position, i + 2);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c;
      let u, v;
      if (ay >= ax && ay >= az) { u = p.x; v = p.z; } else if (ax >= az) { u = p.z; v = p.y; } else { u = p.x; v = p.y; }
      uv[(i + k) * 2] = u * scale; uv[(i + k) * 2 + 1] = v * scale;
    }
  }
  flat.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (!smooth || !flat.attributes.normal) flat.computeVertexNormals();
  return flat;
}
