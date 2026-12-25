// Paints the flight HUD without a browser and saves pictures of it, so its look can be judged and nothing collides.
// The real painter (js/ui/hud.js: paintHud) and the real layout (js/model/hud-layout.js) run against a made-up but
// plausible moment: 220 km/h at 180 m, a Geran-2 ahead with the missile lock closing, two more contacts, a missile
// coming in, a base six kilometres off, the tank low. The DOM buttons are drawn as outlines from the same layout,
// and --boxes also outlines the helicopter's own place (layout.heli), which nothing may cover.
//
//   HELI_SHOT_MODULES=<dir with node_modules/canvas> node tests/harness/hud-shot.mjs [outDir] [--boxes] [--day]
//     outDir   where the PNGs go (default /tmp/hud-shots)
//     --boxes  also outline every box of the layout, with its name
//     --day    a bright sky behind, to check the HUD reads against it
//   HELI_HUD_FONTS=<dir> holding ChakraPetch-600.ttf, IBMPlexMono-500.ttf ... makes the text match the page's fonts.
// Development only; nothing here ships.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { useThreeInNode } from './three-cache.mjs';

const modules = process.env.HELI_SHOT_MODULES;
if (!modules) throw new Error('Set HELI_SHOT_MODULES to a folder with node_modules/canvas');
const require = createRequire(path.join(modules, 'noop.js'));
const { createCanvas, registerFont } = require('canvas');
useThreeInNode();                          // js/ui/hud.js imports the engine's three.js for its vector maths

const args = process.argv.slice(2);
const outDir = args.find(arg => !arg.startsWith('--')) || '/tmp/hud-shots';
const SHOW_BOXES = args.includes('--boxes');
const DAY = args.includes('--day');
mkdirSync(outDir, { recursive: true });

const fontDir = process.env.HELI_HUD_FONTS;
if (fontDir && existsSync(fontDir)) {
  for (const file of readdirSync(fontDir)) {
    const match = /^(ChakraPetch|IBMPlexMono)-(\d+)\.ttf$/.exec(file);
    if (match) registerFont(path.join(fontDir, file), { family: match[1] === 'ChakraPetch' ? 'Chakra Petch' : 'IBM Plex Mono', weight: match[2] });
  }
}

const { paintHud, setRocketSight, setScopePainter } = await import('../../js/ui/hud.js');
const { flightLayout, layoutBoxes, boxesOverlap } = await import('../../js/model/hud-layout.js');
const { CHASE, restFovDeg, chaseLookDown } = await import('../../js/model/framing.js');
const { newState, newEntity, newShot } = await import('../../js/model/state.js');

const DEG = Math.PI / 180;
const GROUND_M = 24;
const HEADING = 80 * DEG;

/** A point `distance` metres from the helicopter, `offDeg` right of its nose, at height y. */
function ahead(heli, distance, offDeg, y) {
  const bearing = heli.yaw + offDeg * DEG;
  return { x: heli.x + Math.sin(bearing) * distance, y, z: heli.z - Math.cos(bearing) * distance };
}
function entity(sim, kind, cls, at, yawDeg, speed) {
  const e = newEntity(sim.nextId++, kind, cls, 'ru');
  Object.assign(e, at, { yaw: yawDeg * DEG, speed, seen: true, hp: 20 });
  sim.ents.push(e);
  return e;
}

/** The moment the pictures show. `variant` picks what is going on. */
function makeGame(variant, layout) {
  const sim = newState(7);
  const heli = sim.heli;
  Object.assign(heli, {
    x: 1200, z: -800, y: GROUND_M + 180 + 2.1, agl: 180, yaw: HEADING, speed: 220 / 3.6, vs: 1.6, pitch: -0.07, roll: 0.08,
    landed: false, rotor: 1, hp: 72, fuelL: 262, gun: 1180, aam: 3, atgm: 4, rockets: 32, flares: 176,
    gunHeat: 0.46, flareCover: 1.5, lock: 0.7, lockKind: 'aam',
  });
  const geran = entity(sim, 'geran2', 'air', ahead(heli, 1400, -7, heli.y + 55), 255, 50);
  entity(sim, 'gerbera', 'air', ahead(heli, 3300, 15, heli.y + 260), 262, 44);
  entity(sim, 'geran2', 'air', ahead(heli, 4700, -19, heli.y + 150), 250, 50);
  const strela = entity(sim, 'strela', 'ground', ahead(heli, 3900, 6, GROUND_M + 2), 0, 0);
  heli.targetId = geran.id;
  const missile = newShot(sim.nextId++, 'samIr', strela.id);
  Object.assign(missile, ahead(heli, 2100, 23, heli.y - 40), { target: -1 });
  sim.shots.push(missile);
  heli.warn = { radar: 1, missiles: 1, bearing: heli.yaw + 23 * DEG };
  const base = { id: 'farp-koblevo', name: 'FARP Koblevo', kind: 'farp', ...ahead(heli, 6000, 12, GROUND_M), headingDeg: 120, closedUntil: 0 };
  sim.bases.push(base, { id: 'kulbakino', name: 'Kulbakino', kind: 'airbase', ...ahead(heli, 9800, -26, GROUND_M), headingDeg: 60, closedUntil: 0 });
  sim.mission = { id: 'm1', phase: 1, t: 252, objectives: [{ text: 'Shoot down every Geran before it reaches Odesa port', done: false, failed: false }], result: '' };
  sim.t = 252;
  sim.score = 1240;
  const game = {
    mode: 'flight', paused: false, time: 10.1, sim, map: { heightAt: () => GROUND_M, lineOfSight: () => true }, settings: { fuel: 'game', leftHand: false },
    nav: { x: base.x, z: base.z, name: base.name },
    input: { stick: false, stickX: 0, stickY: 0, knobX: 0, knobY: 0 },
    replay: { t: 239.6, from: 222, to: 252, playing: true },
  };
  if (layout.touch && layout.rest) {
    const rest = layout.rest;
    Object.assign(game.input, { stick: true, stickX: rest.x + rest.w / 2, stickY: rest.y + rest.h / 2 - 4, knobX: rest.x + rest.w / 2 + 22, knobY: rest.y + rest.h / 2 - 30 });
  }
  if (variant === 'ground') {
    // going for the launcher with a Shturm: locked, rockets' pipper on the ground short of it, no fuel worry
    Object.assign(heli, { targetId: strela.id, lock: 1, lockKind: 'atgm', fuelL: 1310, gunHeat: 1, gunJam: true, flareCover: 0, vs: -9, agl: 22, y: GROUND_M + 24 });
    heli.warn = { radar: 2, missiles: 0, bearing: heli.yaw - 70 * DEG };
    sim.shots.length = 0;
    game.nav = null;
  } else if (variant === 'landed') {
    Object.assign(heli, { landed: true, baseId: 'farp-koblevo', serviceOn: true, service: 0.4, speed: 0, vs: 0, agl: 0, y: GROUND_M + 2.1, pitch: 0, roll: 0, targetId: 0, lock: 0, lockKind: '', gunHeat: 0, flareCover: 0, fuelL: 900 });
    heli.warn = { radar: 0, missiles: 0, bearing: 0 };
    sim.shots.length = 0;
    sim.ents.length = 0;
    game.input.stick = false;
  } else if (variant === 'replay') {
    game.mode = 'replay';
  } else if (variant === 'behind') {
    // the target has gone past: an arrow on the ring says where
    Object.assign(geran, ahead(heli, 900, 150, heli.y + 30));
    heli.lock = 0;
  }
  return game;
}

/** The chase camera as the game aims it (game/camera.js): behind and above, the helicopter at its place on the screen. */
function makeCamera(game, W, H, heliShare) {
  const heli = game.sim.heli;
  const fov = restFovDeg(W, H);
  const yaw = heli.yaw, pitch = -chaseLookDown(Math.atan2(CHASE.UP_M, CHASE.BACK_M), fov, heliShare);
  const eye = { x: heli.x - Math.sin(yaw) * CHASE.BACK_M, y: heli.y + CHASE.UP_M, z: heli.z + Math.cos(yaw) * CHASE.BACK_M };
  const f = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  const r = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  const aspect = W / H;
  const tan = Math.tan(fov * DEG / 2);
  return function project(x, y, z, out) {
    const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
    const depth = dx * f.x + dy * f.y + dz * f.z;
    const sx = dx * r.x + dy * r.y + dz * r.z, sy = dx * u.x + dy * u.y + dz * u.z;
    const w = Math.abs(depth) < 1e-6 ? 1e-6 : depth;      // dividing by a negative depth mirrors the point, as three.js does
    out.x = (sx / (w * tan * aspect) * 0.5 + 0.5) * W;
    out.y = (-sy / (w * tan) * 0.5 + 0.5) * H;
    out.behind = depth < 1;
    return out;
  };
}

/** Sky over ground, with the horizon where the camera puts it and a helicopter-sized smudge to fly. */
function paintWorld(g, W, H, game, project) {
  const heli = game.sim.heli, p = { x: 0, y: 0, behind: false };
  project(heli.x + Math.sin(heli.yaw) * 60000, GROUND_M, heli.z - Math.cos(heli.yaw) * 60000, p);
  const horizon = Math.max(0, Math.min(H, p.y));
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  const land = g.createLinearGradient(0, horizon, 0, H);
  if (DAY) {
    sky.addColorStop(0, '#5d8fc4'); sky.addColorStop(1, '#cfe1ee');
    land.addColorStop(0, '#9aa58a'); land.addColorStop(1, '#5d6b45');
  } else {
    sky.addColorStop(0, '#0b1424'); sky.addColorStop(0.7, '#3a3550'); sky.addColorStop(1, '#b0683f');
    land.addColorStop(0, '#2a2722'); land.addColorStop(0.25, '#1b211a'); land.addColorStop(1, '#0d130e');
  }
  g.fillStyle = sky; g.fillRect(0, 0, W, horizon);
  g.fillStyle = land; g.fillRect(0, horizon, W, H - horizon);
  // field edges running away, so the ground reads as ground
  g.strokeStyle = DAY ? 'rgba(60,80,40,.35)' : 'rgba(120,140,110,.12)';
  g.lineWidth = 1;
  for (let i = -8; i <= 8; i++) {
    g.beginPath(); g.moveTo(W / 2 + i * W * 0.02, horizon); g.lineTo(W / 2 + i * W * 0.42, H); g.stroke();
  }
  for (let i = 1; i < 7; i++) {
    const y = horizon + (H - horizon) * (i * i) / 49;
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }
  // the helicopter from behind
  if (game.mode !== 'flight') return;
  project(heli.x, heli.y, heli.z, p);
  g.fillStyle = DAY ? '#3b4636' : '#141b15';
  g.beginPath(); g.ellipse(p.x, p.y, 15, 10, 0, 0, Math.PI * 2); g.fill();
  g.fillRect(p.x - 2, p.y - 22, 4, 14);
  g.strokeStyle = DAY ? 'rgba(40,50,40,.6)' : 'rgba(170,190,170,.25)'; g.lineWidth = 2;
  g.beginPath(); g.ellipse(p.x, p.y - 22, 62, 5, heli.roll, 0, Math.PI * 2); g.stroke();
}

const BUTTONS = {
  bView: ['VIEW', 'top'], bMenu: ['MENU', 'top'], ctx: ['LAND', 'ctx'],
  liftUp: ['▲', 'lift'], liftDown: ['▼', 'lift'], gun: ['GUN', 'gun'], msl: ['MSL', 'amber'], rkt: ['RKT', 'amber'], flr: ['FLR', 'blue'], tgt: ['TGT', 'plain'],
};
/** The DOM buttons as the page's CSS draws them, near enough to judge the whole screen. */
function paintButtons(g, layout, game) {
  for (const name of Object.keys(BUTTONS)) {
    const b = layout[name];
    if (!b) continue;
    const [word, look] = BUTTONS[name];
    const round = !!b.round;
    g.beginPath();
    if (round) g.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, Math.PI * 2);
    else if (g.roundRect) g.roundRect(b.x, b.y, b.w, b.h, look === 'lift' ? 14 : 4);
    else g.rect(b.x, b.y, b.w, b.h);
    const stroke = look === 'gun' ? '#ff5a4d' : look === 'amber' ? '#ffc04d' : look === 'blue' ? '#9cd2ff' : 'rgba(141,255,154,.5)';
    g.fillStyle = look === 'gun' ? 'rgba(255,90,77,.1)' : look === 'amber' ? 'rgba(255,192,77,.07)' : 'rgba(5,12,8,.22)';
    g.fill();
    g.lineWidth = look === 'gun' ? 2 : 1;
    g.strokeStyle = stroke;
    g.stroke();
    g.fillStyle = look === 'gun' ? '#ffd9d4' : look === 'amber' ? '#ffc04d' : look === 'blue' ? '#9cd2ff' : '#8dff9a';
    g.textAlign = 'center';
    g.font = `600 ${look === 'gun' ? 15 : look === 'lift' ? 22 : 11}px "Chakra Petch",sans-serif`;
    const counted = name === 'gun' ? game.sim.heli.gun : name === 'msl' ? game.sim.heli.aam : name === 'rkt' ? game.sim.heli.rockets : name === 'flr' ? game.sim.heli.flares : null;
    g.fillText(name === 'ctx' && game.sim.heli.landed ? 'REARMING 40%' : word, b.x + b.w / 2, b.y + b.h / 2 + (look === 'lift' ? 8 : counted != null ? -1 : 4));
    if (counted != null) {
      g.font = '600 12px "IBM Plex Mono",monospace';
      g.fillText(String(counted), b.x + b.w / 2, b.y + b.h / 2 + 13);
    }
  }
}
function paintBoxes(g, layout) {
  g.font = '500 9px "IBM Plex Mono",monospace';
  g.textAlign = 'left';
  for (const b of layoutBoxes(layout)) {
    g.strokeStyle = 'rgba(255,0,255,.8)';
    g.lineWidth = 1;
    g.setLineDash([3, 3]);
    g.beginPath();
    if (b.round) g.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, Math.PI * 2);
    else g.rect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(255,120,255,.95)';
    g.fillText(b.name, b.x + 3, b.y + b.h - 3);
  }
  const heli = layout.heli;
  g.strokeStyle = 'rgba(255,255,0,.8)';
  g.strokeRect(heli.x + 0.5, heli.y + 0.5, heli.w - 1, heli.h - 1);
}

/** A stand-in for the radar scope another module paints: range rings and a few blips, to see the box filled. */
function fakeScope(g, b, game) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = b.w / 2 - 1;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = 'rgba(4,10,7,.55)'; g.fill();
  g.strokeStyle = 'rgba(141,255,154,.6)'; g.lineWidth = 1; g.stroke();
  g.strokeStyle = 'rgba(141,255,154,.16)';
  g.beginPath(); g.arc(cx, cy, r * 0.5, 0, Math.PI * 2); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.stroke();
  g.fillStyle = '#8dff9a';
  g.beginPath(); g.moveTo(cx, cy - 5); g.lineTo(cx + 4, cy + 4); g.lineTo(cx - 4, cy + 4); g.closePath(); g.fill();
  const heli = game.sim.heli;
  for (const e of game.sim.ents) {
    const dx = e.x - heli.x, dz = e.z - heli.z;
    const range = Math.hypot(dx, dz) / 8000, bearing = Math.atan2(dx, -dz) - heli.yaw;
    if (range > 1) continue;
    g.fillStyle = '#ff5a4d';
    g.fillRect(cx + Math.sin(bearing) * range * r - 2, cy - Math.cos(bearing) * range * r - 2, 4, 4);
  }
}

const SHOTS = [
  { name: 'desktop', W: 1366, H: 768, ratio: 1 },
  { name: 'phone-side', W: 844, H: 390, ratio: 2, touch: true, safe: { left: 47, right: 47, bottom: 21 } },
  { name: 'phone-upright', W: 390, H: 844, ratio: 2, touch: true, safe: { top: 47, bottom: 34 } },
  { name: 'phone-small-side', W: 667, H: 375, ratio: 2, touch: true },
  { name: 'phone-side-lefthand', W: 844, H: 390, ratio: 2, touch: true, leftHand: true, safe: { left: 47, right: 47, bottom: 21 } },
  { name: 'tablet', W: 1024, H: 768, ratio: 1, touch: true },
  { name: 'desktop-big', W: 1920, H: 1080, ratio: 1 },
  { name: 'desktop-ground', W: 1366, H: 768, ratio: 1, variant: 'ground' },
  { name: 'phone-side-ground', W: 844, H: 390, ratio: 2, touch: true, variant: 'ground' },
  { name: 'phone-side-landed', W: 844, H: 390, ratio: 2, touch: true, variant: 'landed' },
  { name: 'desktop-behind', W: 1366, H: 768, ratio: 1, variant: 'behind' },
  { name: 'phone-side-replay', W: 844, H: 390, ratio: 2, touch: true, variant: 'replay' },
];

setScopePainter(args.includes('--plain-scope') ? null : fakeScope);
const only = args.find(arg => arg.startsWith('--only='));
for (const shot of SHOTS) {
  if (only && !only.slice(7).split(',').includes(shot.name)) continue;
  const layout = flightLayout({ W: shot.W, H: shot.H, safe: shot.safe, touch: !!shot.touch, leftHand: !!shot.leftHand });
  const game = makeGame(shot.variant || '', layout);
  const project = makeCamera(game, shot.W, shot.H, layout.heliShare);
  // the rockets' sight: a spot on the ground along the nose, as the weapons model would work out
  setRocketSight(state => ({ ...ahead(state.heli, 950, 0, GROUND_M), ok: true }));
  const canvas = createCanvas(Math.round(shot.W * shot.ratio), Math.round(shot.H * shot.ratio));
  const g = canvas.getContext('2d');
  g.setTransform(shot.ratio, 0, 0, shot.ratio, 0, 0);
  paintWorld(g, shot.W, shot.H, game, project);
  paintHud(g, layout, game, project, game.time);
  if (game.mode === 'flight') paintButtons(g, layout, game);
  if (SHOW_BOXES) paintBoxes(g, layout);
  const file = path.join(outDir, `hud-${shot.name}${DAY ? '-day' : ''}${SHOW_BOXES ? '-boxes' : ''}.png`);
  writeFileSync(file, canvas.toBuffer('image/png'));
  // the same check the unit test makes, here for the sizes that were just painted
  const boxes = layoutBoxes(layout);
  let clashes = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (boxesOverlap(boxes[i], boxes[j])) clashes++;
  console.log('saved', file, `${shot.W}x${shot.H}`, layout.shape, clashes ? `OVERLAPS: ${clashes}` : 'no overlaps');
}
