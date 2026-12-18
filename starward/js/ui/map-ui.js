// The galaxy map: pan, zoom, pick a destination, read what is there and what would sell there, and see who
// holds what: each power's space is tinted in its colour, and a blockaded system wears a broken ring.
import { THREE, TAU } from '../engine/three.js';
import { clamp } from '../model/rng.js';
import { GOVERNMENTS, ECONOMIES, PLANET_NAMES, STAR_COLORS, SYSTEMS_PER_GALAXY, MAP_CENTER, sysDist } from '../model/galaxy.js';
import { ownerOf, siegeAt, conditionAt, holdings, atWar, piracyAt, piracyTrend } from '../model/living.js';
import { bestCargoes } from '../model/economy.js';
import { STATION_KINDS } from '../model/station-model.js';
import { game, galaxyNow, systemNow } from '../game/state.js';
import { on } from '../game/bus.js';
import { audio } from '../game/audio.js';
import { startJump, startGalacticJump, save } from '../game/travel.js';
import { worldNow, factions, standingWith, termsOf } from '../game/living.js';
import { $, esc } from './dom.js';

const MIN_ZOOM = 3, MAX_ZOOM = 48, PICK_RADIUS = 26;
const TERRITORY_LY = 3.4;      // how far a held system colours the map around it
const TERRITORY_ALPHA = 0.16;
// vx, vy: the point on the screen that the map is centred on: the middle of what the info panel leaves uncovered
const map = { open: false, zoom: 10, cx: MAP_CENTER.x, cy: MAP_CENTER.y, vx: 0, vy: 0, pointers: new Map(), moved: false, pinch: null };
let canvas, g, W = 1, H = 1;
let wash = null;               // an offscreen canvas: one power's space is drawn solid on it, then laid over the map faintly
let onClose = () => {};

export const isMapOpen = () => map.open;

export function openMap() {
  if (game.mode === 'title' || game.mode === 'dead') return;
  map.open = true;
  $('#mapov').hidden = false;
  if (game.mode === 'flight') game.paused = true;
  game.input.fire = false; game.input.mouseFire = false;
  const here = systemNow();
  map.cx = here.x; map.cy = here.y;
  fitCanvas();
  map.zoom = clamp(Math.min(W, H) / 34, 6, 24);
  renderInfo();
  renderLegend();
  findViewCentre();
  drawMap();
}
/**
 * The info panel covers part of the map: the bottom of an upright phone, the left of one on its side. The map is
 * centred on the middle of what is left, so the system you are in is never under the panel.
 */
function findViewCentre() {
  map.vx = W / 2; map.vy = H / 2;
  const panel = $('#mInfo').getBoundingClientRect();
  if (!panel.width) return;
  if (panel.width > W * 0.7) { const top = $('#mLegend').getBoundingClientRect().bottom || 60; map.vy = (top + panel.top) / 2; }
  else if (panel.right > W / 2 - 120) map.vx = (panel.right + W) / 2;
}
export function closeMap() {
  map.open = false;
  $('#mapov').hidden = true;
  if (game.mode === 'flight' && $('#menu').hidden) game.paused = false;
  onClose();
}

function fitCanvas() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
}
const toScreen = (x, y) => [(x - map.cx) * map.zoom + map.vx, (y - map.cy) * map.zoom + map.vy];

/** Where a point of the galaxy is on the screen (tests read it). */
export const mapPoint = (x, y) => toScreen(x, y);

export function drawMap() {
  if (!map.open) return;
  fitCanvas();
  const S = game.S, galaxy = galaxyNow(), here = galaxy.systems[S.sys];
  g.fillStyle = '#02040a'; g.fillRect(0, 0, W, H);
  const [gx, gy] = toScreen(MAP_CENTER.x, MAP_CENTER.y);
  const haze = g.createRadialGradient(gx, gy, 0, gx, gy, 55 * map.zoom);
  const hue = new THREE.Color().setHSL(galaxy.hue, 0.6, 0.5);
  haze.addColorStop(0, `rgba(${hue.r * 255 | 0},${hue.g * 255 | 0},${hue.b * 255 | 0},.16)`); haze.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = haze; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(116,242,224,.05)'; g.lineWidth = 1; g.beginPath();
  for (let x = -10; x <= 110; x += 10) { const [a] = toScreen(x, 0); g.moveTo(a, 0); g.lineTo(a, H); }
  for (let y = -10; y <= 80; y += 10) { const [, b] = toScreen(0, y); g.moveTo(0, b); g.lineTo(W, b); }
  g.stroke();
  const world = worldNow(), powers = factions();
  drawTerritory(galaxy, world, powers);
  const [hx, hy] = toScreen(here.x, here.y);
  // fuel range
  g.setLineDash([4, 5]); g.strokeStyle = 'rgba(105,166,255,.55)'; g.beginPath(); g.arc(hx, hy, Math.max(1, S.fuel * map.zoom), 0, TAU); g.stroke(); g.setLineDash([]);
  g.strokeStyle = 'rgba(116,242,224,.12)'; g.beginPath(); g.arc(hx, hy, 7 * map.zoom, 0, TAU); g.stroke();
  const target = S.target != null ? galaxy.systems[S.target] : null;
  if (target && target !== here) { const [tx, ty] = toScreen(target.x, target.y); g.strokeStyle = 'rgba(255,181,71,.8)'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(hx, hy); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]); }
  const contractSystems = new Set(S.missions.filter(m => m.gal === S.gal).map(m => m.sys));
  const labels = map.zoom >= 13;
  const names = [];
  for (const system of galaxy.systems) {
    const [x, y] = toScreen(system.x, system.y);
    if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
    const distance = sysDist(here, system), reach = distance <= S.fuel;
    const r = (system.star === 'B' || system.star === 'A' ? 2.6 : system.star === 'M' ? 1.6 : 2.1) * clamp(map.zoom / 12, 0.8, 1.6);
    g.globalAlpha = reach ? 1 : 0.5;
    const glow = g.createRadialGradient(x, y, 0, x, y, r * 4); glow.addColorStop(0, STAR_COLORS[system.star]); glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow; g.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
    g.fillStyle = STAR_COLORS[system.star]; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.globalAlpha = 1;
    if (S.visited[S.gal + ':' + system.i] && system !== here) { g.strokeStyle = 'rgba(116,242,224,.35)'; g.beginPath(); g.arc(x, y, r + 3, 0, TAU); g.stroke(); }
    if (contractSystems.has(system.i)) { g.strokeStyle = '#ffb547'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y - r - 7); g.lineTo(x + r + 7, y); g.lineTo(x, y + r + 7); g.lineTo(x - r - 7, y); g.closePath(); g.stroke(); g.lineWidth = 1; }
    // news travels: a red tick marks a system where something is happening
    const siege = siegeAt(world, system.i);
    if (siege) {
      // under blockade: a broken ring in the colour of the fleet that holds the lanes
      g.strokeStyle = powers[siege.by].color; g.lineWidth = 1.6; g.setLineDash([3, 3]); g.beginPath(); g.arc(x, y, r + 7, 0, TAU); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
    } else if (map.zoom >= 7 && conditionAt(world, galaxy, system.i, S.day)) { g.fillStyle = '#ff7a8a'; g.fillRect(x + r + 1, y - r - 5, 3, 3); }
    const owner = ownerOf(world, system.i);
    if (owner && powers[owner].capital === system.i) {
      // a capital: a small square in its power's colour
      g.strokeStyle = powers[owner].color; g.lineWidth = 1.4; g.strokeRect(x - r - 4, y - r - 4, (r + 4) * 2, (r + 4) * 2); g.lineWidth = 1;
    }
    if (system !== here && system !== target && (labels || (map.zoom >= 8 && distance <= S.fuel + 0.01))) names.push({ name: system.name, x: x + r + 5, y: y + 4, reach, distance });
  }
  // names: yours and the target's always show; the rest give way to them and to each other, nearest first
  const taken = [];
  const claim = (x, y, width, height) => {
    for (const box of taken) if (x < box.x + box.w && x + width > box.x && y < box.y + box.h && y + height > box.y) return false;
    taken.push({ x, y, w: width, h: height });
    return true;
  };
  g.font = '600 12px "Chakra Petch",sans-serif';
  claim(hx + 12, hy - 22, g.measureText(here.name.toUpperCase() + ' · YOU').width + 8, 18);
  if (target && target !== here) { const [tx, ty] = toScreen(target.x, target.y); claim(tx + 11, ty - 22, g.measureText(target.name.toUpperCase()).width + 8, 18); }
  g.font = '500 11px "IBM Plex Mono",monospace'; g.textAlign = 'left';
  names.sort((a, b) => a.distance - b.distance);
  for (const label of names) {
    if (!claim(label.x - 2, label.y - 10, g.measureText(label.name).width + 4, 13)) continue;
    g.fillStyle = label.reach ? 'rgba(228,245,242,.85)' : 'rgba(139,164,166,.7)';
    g.fillText(label.name, label.x, label.y);
  }
  g.strokeStyle = '#74f2e0'; g.lineWidth = 1.5; g.beginPath();
  g.moveTo(hx - 14, hy); g.lineTo(hx - 5, hy); g.moveTo(hx + 5, hy); g.lineTo(hx + 14, hy); g.moveTo(hx, hy - 14); g.lineTo(hx, hy - 5); g.moveTo(hx, hy + 5); g.lineTo(hx, hy + 14); g.stroke();
  g.fillStyle = '#74f2e0'; g.font = '600 12px "Chakra Petch",sans-serif'; g.textAlign = 'left'; g.fillText(here.name.toUpperCase() + ' · YOU', hx + 16, hy - 8);
  if (target && target !== here) { const [tx, ty] = toScreen(target.x, target.y); g.strokeStyle = '#ffb547'; g.lineWidth = 1.6; g.beginPath(); g.arc(tx, ty, 11, 0, TAU); g.stroke(); g.fillStyle = '#ffb547'; g.font = '600 12px "Chakra Petch",sans-serif'; g.fillText(target.name.toUpperCase(), tx + 15, ty - 8); }
  g.fillStyle = 'rgba(139,164,166,.8)'; g.font = '500 10px "IBM Plex Mono",monospace'; g.textAlign = 'right';
  const scale = 5 * map.zoom; g.fillRect(W - 20 - scale, H - 24, scale, 2); g.fillText('5 LY', W - 20, H - 30);
  $('#mGalN').textContent = `Galaxy ${galaxy.index + 1} · ${SYSTEMS_PER_GALAXY} systems`;
  $('#mGalName').textContent = galaxy.name;
}

/** Tints the space each power holds. Each is drawn solid offscreen first, so overlapping systems make one even wash. */
function drawTerritory(galaxy, world, powers) {
  if (!wash) wash = document.createElement('canvas');
  if (wash.width !== canvas.width || wash.height !== canvas.height) { wash.width = canvas.width; wash.height = canvas.height; }
  const w = wash.getContext('2d'), ratio = canvas.width / W;
  const radius = TERRITORY_LY * map.zoom;
  for (const power of powers.slice(1)) {
    w.setTransform(1, 0, 0, 1, 0, 0);
    w.clearRect(0, 0, wash.width, wash.height);
    w.setTransform(ratio, 0, 0, ratio, 0, 0);
    w.fillStyle = power.color;
    w.beginPath();
    let any = false;
    for (const system of galaxy.systems) {
      if (ownerOf(world, system.i) !== power.id) continue;
      const [x, y] = toScreen(system.x, system.y);
      if (x < -radius || y < -radius || x > W + radius || y > H + radius) continue;
      w.moveTo(x + radius, y); w.arc(x, y, radius, 0, TAU);
      any = true;
    }
    if (!any) continue;
    w.fill();
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = TERRITORY_ALPHA;
    g.drawImage(wash, 0, 0);
    g.restore();
  }
}

/** Who holds how much, who is fighting whom, and where the player stands with each. */
function renderLegend() {
  const world = worldNow(), powers = factions(), held = holdings(world);
  let html = '';
  for (const power of powers.slice(1)) {
    const enemies = powers.slice(1).filter(other => other.id !== power.id && atWar(world, power.id, other.id));
    const favour = standingWith(power.id);
    const mood = favour.value >= 15 ? 'good' : favour.value < -15 ? 'bad' : '';
    html += `<div class="${mood}"><i class="dot" style="background:${power.color}"></i><b><span class="full">${esc(power.name)}</span><span class="short">${esc(power.short)}</span></b><span>${held[power.id]}</span>${enemies.length ? `<u>war</u><em>at war with ${enemies.map(e => esc(e.short)).join(', ')}</em>` : ''}</div>`;
  }
  $('#mLegend').innerHTML = html;
}

const PIRACY_WORDS = [[0.2, 'Rare'], [0.45, 'Some'], [0.7, 'Common'], [2, 'Everywhere']];
const TREND_NOTES = { falling: ', falling', rising: ', rising', steady: '' };

function renderInfo() {
  const S = game.S, galaxy = galaxyNow(), here = galaxy.systems[S.sys];
  const system = S.target != null ? galaxy.systems[S.target] : here;
  const isHere = system === here, distance = sysDist(here, system), inRange = distance <= S.fuel + 1e-6;
  let actions = '';
  if (!isHere) {
    if (game.mode === 'flight') actions += `<button class="btn primary sm" id="miJump" ${inRange && !game.world.deep ? '' : 'disabled'}>${inRange ? 'Engage hyperdrive' : 'Out of fuel range'}</button>`;
    else actions += '<div class="note" style="font-size:12px">Course plotted. Launch, then tap Jump.</div>';
  }
  if (game.mode === 'flight' && S.galDrives > 0 && !game.world.deep) actions += `<button class="btn sm" id="miGal">Galactic jump (${S.galDrives})</button>`;
  const contracts = S.missions.filter(m => m.gal === S.gal && m.sys === system.i);
  const world = worldNow(), powers = factions();
  const event = conditionAt(world, galaxy, system.i, S.day);
  const holder = powers[ownerOf(world, system.i)], favour = standingWith(holder.id);
  const piracy = PIRACY_WORDS.find(([below]) => piracyAt(world, galaxy, system.i, S.day) < below)[1] + TREND_NOTES[piracyTrend(world, system.i, S.day)];
  const features = [STATION_KINDS[system.stationKind].name];
  if (system.belt) features.push('asteroid field');
  if (system.ringed) features.push('ringed world');
  if (system.moons) features.push(system.moons > 1 ? `${system.moons} moons` : 'a moon');
  // what would pay on this run, from today's prices
  let trade = '';
  if (!isHere) {
    const cargoes = bestCargoes(galaxy, here, system, S.day, 3, termsOf);
    trade = cargoes.length
      ? `<p class="trade"><span>Carry from ${esc(here.name)}</span>${cargoes.map(c => `${c.good.n} <b>+${c.margin}</b>`).join(' · ')} <i>cr/t</i></p>`
      : '<p class="trade"><span>Trade</span>Nothing sold here pays there today.</p>';
  }
  const range = isHere ? 'Current system' : inRange ? `${distance.toFixed(1)} LY · in range` : `${distance.toFixed(1)} LY · needs ${(distance - S.fuel).toFixed(1)} LY more fuel`;
  $('#mInfo').innerHTML = `<div class="eyebrow">${range}</div><h3>${esc(system.name)}</h3><div class="mi-act">${actions}</div>
  <div class="mi"><span>Economy</span><div>${ECONOMIES[system.econ].name}</div><span>Government</span><div>${GOVERNMENTS[system.gov]}${system.gov <= 1 ? ' <span class="tag bad">dangerous</span>' : system.gov >= 6 ? ' <span class="tag">safe</span>' : ''}</div><span>Held by</span><div>${holder.id ? `<i class="dot" style="background:${holder.color}"></i>${esc(holder.name)}${favour.tier.id !== 'neutral' ? ` <span class="tag${favour.value < 0 ? ' bad' : ''}">${favour.tier.name}</span>` : ''}` : 'Nobody'}</div><span>Pirates</span><div>${piracy}</div><span>Tech level</span><div>${system.tech}</div><span>Population</span><div>${system.pop} billion</div><span>World</span><div>${PLANET_NAMES[system.ptype]}, class ${system.star} star</div><span>In orbit</span><div>${features.join(', ')}</div></div>
  ${event ? `<p class="newsline"><b>${esc(event.name)}.</b> ${esc(event.desc)}</p>` : ''}
  <p>${esc(system.desc)}</p>${trade}${contracts.length ? `<p style="color:var(--amber)">Contract here: ${contracts.map(m => (m.type === 'bounty' ? 'bounty on ' + esc(m.name) : m.type === 'supply' ? `${m.tonnes} t ${esc(m.goodName)} wanted` : 'delivery')).join(', ')}.</p>` : ''}`;
  const jump = $('#miJump'); if (jump) jump.onclick = () => { closeMap(); startJump(); };
  const galactic = $('#miGal'); if (galactic) galactic.onclick = () => { closeMap(); startGalacticJump(); };
}

function pick(x, y) {
  const S = game.S;
  let best = null, bestDistance = PICK_RADIUS;
  for (const system of galaxyNow().systems) { const [sx, sy] = toScreen(system.x, system.y); const d = Math.hypot(sx - x, sy - y); if (d < bestDistance) { bestDistance = d; best = system; } }
  if (!best) return;
  S.target = best.i === S.sys ? null : best.i;
  audio.beep();
  drawMap(); renderInfo();
  if (game.mode === 'docked') save();
}

/** `whenClosed` runs after the map closes (the station screen refreshes its course hint). */
export function initMap(whenClosed) {
  onClose = whenClosed || onClose;
  canvas = $('#mapc');
  g = canvas.getContext('2d');
  on('openMap', openMap);
  addEventListener('resize', () => { if (map.open) { fitCanvas(); findViewCentre(); drawMap(); } });
  const zoomBy = factor => { map.zoom = clamp(map.zoom * factor, MIN_ZOOM, MAX_ZOOM); drawMap(); };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    map.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    map.moved = false;
    if (map.pointers.size === 2) { const [a, b] = [...map.pointers.values()]; map.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: map.zoom }; }
  });
  canvas.addEventListener('pointermove', e => {
    const p = map.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (map.pointers.size === 1) {
      map.cx -= dx / map.zoom; map.cy -= dy / map.zoom;
      if (Math.abs(dx) + Math.abs(dy) > 2) map.moved = true;
      drawMap();
    } else if (map.pointers.size === 2 && map.pinch) {
      const [a, b] = [...map.pointers.values()];
      map.zoom = clamp(map.pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / map.pinch.d, MIN_ZOOM, MAX_ZOOM);
      map.moved = true;
      drawMap();
    }
  });
  canvas.addEventListener('pointerup', e => {
    const had = map.pointers.has(e.pointerId);
    map.pointers.delete(e.pointerId);
    if (map.pointers.size < 2) map.pinch = null;
    if (had && !map.moved && map.pointers.size === 0) pick(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointercancel', e => { map.pointers.delete(e.pointerId); map.pinch = null; });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const before = map.zoom;
    map.zoom = clamp(map.zoom * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
    const mx = e.clientX - map.vx, my = e.clientY - map.vy;
    map.cx += mx / before - mx / map.zoom; map.cy += my / before - my / map.zoom;
    drawMap();
  }, { passive: false });
  $('#mIn').onclick = () => zoomBy(1.4);
  $('#mOut').onclick = () => zoomBy(1 / 1.4);
  $('#mHome').onclick = () => { const here = systemNow(); map.cx = here.x; map.cy = here.y; drawMap(); };
  $('#mClose').onclick = closeMap;
}
