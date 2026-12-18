// The flight HUD, painted on a canvas above the 3D view: reticle, target brackets and lead marker, the
// scanner disc, compass, status bars, speed and alerts.
import { THREE, TAU, v1, v2, v3, v4, q2, forwardOf } from '../engine/three.js';
import { gfx, IS_TOUCH } from '../engine/gfx.js';
import { clamp } from '../model/rng.js';
import { GOODS } from '../model/economy.js';
import { FUEL_TANK_LY, MISSILE_RACK, WANTED_AT, legalName } from '../model/equipment.js';
import { HEAT_DAMAGE_FROM, scannerBlip } from '../model/flight-model.js';
import { clearToEnter, PORT_OUTER_Z, MAX_DOCK_SPEED, DOCK_ALIGN, radialOf } from '../model/station-model.js';
import { isHostile } from '../model/ships.js';
import { game, stats, inTunnel, mouseAiming } from '../game/state.js';
import { leadPoint, PLAYER_BOLT_SPEED, playerAim } from '../game/weapons.js';
import { $, fmt, fmtDistance } from './dom.js';

const SCANNER_RANGE = 7000;
const BRACKET_RANGE = 14000;
const C = { hud: '#74f2e0', amber: '#ffb547', red: '#ff4f64', blue: '#69a6ff', green: '#7dffa0', ink: 'rgba(228,245,242,.9)', kryl: '#8dff5a', violet: '#c08aff' };
const FONT = { label: '600 11px "Chakra Petch",sans-serif', small: '600 10px "Chakra Petch",sans-serif', mono: '500 10.5px "IBM Plex Mono",monospace', tiny: '500 9px "IBM Plex Mono",monospace', alert: '700 13px "Chakra Petch",sans-serif' };

let canvas, g;
let W = 1, H = 1, ratio = 1;
const SAFE = { t: 0, r: 0, b: 0, l: 0 };
const camInverse = new THREE.Quaternion();
const point = new THREE.Vector3();

export function initHud() {
  canvas = $('#hud');
  g = canvas.getContext('2d');
  gfx.onResize.push(resizeHud);
  resizeHud(innerWidth, innerHeight);
}
function resizeHud(width, height) {
  ratio = Math.min(window.devicePixelRatio || 1, 2);
  W = width; H = height;
  const style = getComputedStyle($('#safeM'));
  SAFE.t = parseFloat(style.paddingTop) || 0; SAFE.r = parseFloat(style.paddingRight) || 0;
  SAFE.b = parseFloat(style.paddingBottom) || 0; SAFE.l = parseFloat(style.paddingLeft) || 0;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
}
/** The scanner's half-width in CSS pixels: the context buttons sit just above it. */
export const scannerRadius = () => Math.min(W * (IS_TOUCH ? 0.2 : 0.18), 175);

/** World point to screen pixels, or null when it is behind the camera. */
function project(world) {
  point.copy(world).sub(gfx.camera.position).applyQuaternion(camInverse);
  if (point.z > -1) return null;
  point.copy(world).project(gfx.camera);
  return { x: (point.x * 0.5 + 0.5) * W, y: (-point.y * 0.5 + 0.5) * H };
}

function edgeArrow(world, color, label) {
  point.copy(world).sub(gfx.camera.position).applyQuaternion(camInverse);
  const angle = Math.atan2(-point.y, point.x);
  const x = W / 2 + Math.cos(angle) * W * 0.42, y = H / 2 + Math.sin(angle) * H * 0.38;
  g.save(); g.translate(x, y); g.rotate(angle);
  g.fillStyle = color;
  g.beginPath(); g.moveTo(12, 0); g.lineTo(-6, -8); g.lineTo(-2, 0); g.lineTo(-6, 8); g.closePath(); g.fill();
  g.restore();
  if (label) { g.fillStyle = color; g.font = FONT.mono; g.textAlign = 'center'; g.fillText(label, x - Math.cos(angle) * 24, y - Math.sin(angle) * 24 + 4); }
}

function roleColor(ship) {
  if (isHostile(ship)) return ship.role === 'kryl' ? C.kryl : C.red;
  if (ship.role === 'police') return C.blue;
  if (ship.role === 'hunter') return C.violet;
  if (ship.role === 'navy') return ship.tint || C.violet;       // a blockading fleet flies its power's colour
  return C.amber;
}

function bar(x, y, w, h, value, color, label, text) {
  g.fillStyle = 'rgba(116,242,224,.1)'; g.fillRect(x, y, w, h);
  g.fillStyle = color; g.fillRect(x, y, w * clamp(value, 0, 1), h);
  g.fillStyle = 'rgba(228,245,242,.75)'; g.font = FONT.small; g.textAlign = 'left'; g.fillText(label, x, y - 4);
  if (text) { g.textAlign = 'right'; g.font = FONT.mono; g.fillText(text, x + w, y - 4); }
}

function diamond(x, y, r) {
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.stroke();
}

function drawReticle(origin, facing) {
  const player = game.player;
  // the crosshair sits where the guns point: on the pointer when the mouse flies the ship, else dead ahead
  const aim = project(v4.copy(origin).addScaledVector(playerAim(v3), player.aimReach));
  if (!aim) return;
  const lock = player.onTarget;
  if (!IS_TOUCH && game.settings.mouse && !game.input.locked && !game.input.lockRefused && !game.paused) {
    g.font = FONT.small; g.textAlign = 'center'; g.fillStyle = 'rgba(116,242,224,.85)';
    g.fillText('CLICK TO FLY WITH THE MOUSE', aim.x, aim.y + 44);
  }
  if (mouseAiming()) {
    // a quiet mark for the nose, so you can see which way the ship is turning to catch up
    const nose = project(v4.copy(origin).addScaledVector(facing, player.aimReach));
    if (nose && Math.hypot(nose.x - aim.x, nose.y - aim.y) > 14) {
      g.strokeStyle = 'rgba(116,242,224,.4)'; g.lineWidth = 1.2; g.beginPath();
      g.moveTo(nose.x - 9, nose.y + 5); g.lineTo(nose.x, nose.y); g.lineTo(nose.x + 9, nose.y + 5); g.stroke();
    }
  }
  const color = player.over ? C.red : lock ? C.green : 'rgba(116,242,224,.9)';
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.5;
  const arm = 11, gap = 5 + player.kick * 5;
  g.beginPath();
  g.moveTo(aim.x - arm - gap, aim.y); g.lineTo(aim.x - gap, aim.y); g.moveTo(aim.x + gap, aim.y); g.lineTo(aim.x + arm + gap, aim.y);
  g.moveTo(aim.x, aim.y - arm - gap); g.lineTo(aim.x, aim.y - gap); g.moveTo(aim.x, aim.y + gap); g.lineTo(aim.x, aim.y + arm + gap);
  g.stroke();
  g.beginPath(); g.arc(aim.x, aim.y, 1.5, 0, TAU); g.fill();
  if (lock) { g.beginPath(); g.arc(aim.x, aim.y, 20, 0, TAU); g.stroke(); g.font = FONT.small; g.textAlign = 'center'; g.fillText('ON TARGET', aim.x, aim.y + 34); }
  if (player.hitMarker > 0) {
    // four ticks that snap outward when a shot lands
    const r = 9 + (0.16 - player.hitMarker) * 40;
    g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(aim.x + sx * r, aim.y + sy * r); g.lineTo(aim.x + sx * (r + 6), aim.y + sy * (r + 6)); }
    g.stroke();
  }
}

function drawShips(origin) {
  const player = game.player;
  for (const ship of game.npcs) {
    if (!ship.alive) continue;
    const distance = ship.pos.distanceTo(origin);
    if (distance > BRACKET_RANGE) continue;
    const at = project(ship.pos);
    const color = roleColor(ship);
    const isTarget = ship === player.target;
    if (!at) { if (isTarget) edgeArrow(ship.pos, color, fmtDistance(distance)); continue; }
    const s = clamp(ship.r * 900 / distance, isTarget ? 14 : 7, 60);
    g.strokeStyle = color; g.lineWidth = isTarget ? 1.8 : 1.1;
    const corner = s * 0.45;
    g.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(at.x + sx * s, at.y + sy * s - sy * corner); g.lineTo(at.x + sx * s, at.y + sy * s); g.lineTo(at.x + sx * s - sx * corner, at.y + sy * s); }
    g.stroke();
    if (!isTarget) continue;
    g.fillStyle = color; g.font = FONT.label; g.textAlign = 'left'; g.fillText(ship.name.toUpperCase(), at.x + s + 6, at.y - s + 8);
    g.font = FONT.mono; g.fillText(fmtDistance(distance), at.x + s + 6, at.y - s + 21);
    const width = s * 2;
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(at.x - s, at.y + s + 5, width, 3);
    g.fillStyle = color; g.fillRect(at.x - s, at.y + s + 5, width * clamp(ship.hp / ship.maxHp, 0, 1), 3);
    if (ship.maxShield > 0) { g.fillStyle = 'rgba(116,200,255,.9)'; g.fillRect(at.x - s, at.y + s + 10, width * clamp(ship.shield / ship.maxShield, 0, 1), 2); }
    const lead = project(leadPoint(origin, PLAYER_BOLT_SPEED, ship.pos, ship.vel, v3));
    if (lead && distance < 6000) { g.strokeStyle = color; g.lineWidth = 1.2; diamond(lead.x, lead.y, 6); }
  }
  for (const can of game.cans) {
    const distance = can.pos.distanceTo(origin);
    if (distance > 5000) continue;
    const at = project(can.pos);
    if (!at) continue;
    const color = can.kind === 'pod' ? 'rgba(255,120,110,.9)' : can.kind === 'ore' ? 'rgba(255,200,120,.85)' : 'rgba(255,255,255,.75)';
    g.strokeStyle = color; g.lineWidth = 1; g.strokeRect(at.x - 5, at.y - 5, 10, 10);
    if (distance < 1500) { g.fillStyle = color; g.font = FONT.mono; g.textAlign = 'left'; g.fillText(can.kind === 'pod' ? 'Escape pod' : GOODS[can.good].n, at.x + 9, at.y + 3); }
  }
  for (const missile of game.missiles) {
    const at = project(missile.pos);
    if (!at) continue;
    g.strokeStyle = missile.target === 'player' ? C.red : C.amber;
    g.beginPath(); g.arc(at.x, at.y, 6, 0, TAU); g.stroke();
  }
}

function drawPlaces(origin, facing, small) {
  const { world, player } = game;
  const station = world.station;
  if (station) {
    const distance = origin.distanceTo(station.pos);
    const at = project(station.pos);
    if (at && distance > 1800) {
      g.strokeStyle = C.green; g.lineWidth = 1.3; diamond(at.x, at.y, 9);
      g.fillStyle = C.green; g.font = FONT.label; g.textAlign = 'center'; g.fillText('STATION', at.x, at.y - 15);
      g.font = FONT.mono; g.fillText(fmtDistance(distance), at.x, at.y + 22);
    }
    if (distance < 5000) {
      // docking guide: a ring on the port, and one line that says what to fix
      const port = v3.copy(station.pos).addScaledVector(station.axis, PORT_OUTER_Z + 2);
      const local = v2.copy(origin).sub(station.pos).applyQuaternion(station.qInv);
      const align = facing.dot(station.axis);
      const ok = clearToEnter(local, player.speed, align);
      const portAt = project(port);
      if (portAt && local.z > 0) {
        const s = clamp(70 * 900 / Math.max(200, port.distanceTo(origin)), 10, 120);
        g.strokeStyle = ok || game.guided ? C.green : C.amber; g.lineWidth = 2; g.beginPath(); g.arc(portAt.x, portAt.y, s, 0, TAU); g.stroke();
      }
      const lined = align < DOCK_ALIGN && radialOf(local) < 70 && local.z > 0;
      const tip = game.autopilot ? 'DOCKING COMPUTER ACTIVE' : game.guided ? 'GUIDANCE BEAM HAS YOU · FLY IN' : ok ? 'CLEAR TO ENTER' : local.z < 0 ? 'PORT IS ON THE FAR SIDE' : !lined ? 'LINE UP WITH THE PORT' : `SLOW DOWN · UNDER ${MAX_DOCK_SPEED} M/S`;
      g.textAlign = 'center'; g.font = '600 12px "Chakra Petch",sans-serif'; g.fillStyle = ok || game.guided ? C.green : C.amber;
      g.fillText(tip, W / 2, H * 0.22 + (small ? 30 : 0));
    }
  }
  if (world.belt) {
    const distance = origin.distanceTo(world.belt.centre);
    const at = project(world.belt.centre);
    if (at && distance > world.belt.radius * 1.2) {
      g.strokeStyle = 'rgba(255,200,120,.8)'; g.lineWidth = 1.2; g.strokeRect(at.x - 7, at.y - 7, 14, 14);
      g.fillStyle = 'rgba(255,200,120,.85)'; g.font = FONT.label; g.textAlign = 'center'; g.fillText('ASTEROID FIELD', at.x, at.y - 14);
      g.font = FONT.mono; g.fillText(fmtDistance(distance), at.x, at.y + 22);
    }
  }
  if (world.planet && (!station || origin.distanceTo(station.pos) > 60000)) {
    const at = project(v3.set(0, 0, 0));
    if (at) { g.fillStyle = 'rgba(116,242,224,.75)'; g.font = FONT.label; g.textAlign = 'center'; g.fillText((world.sys ? world.sys.name : '').toUpperCase(), at.x, at.y); }
  }
}

function drawScanner(origin, hidden) {
  const { player, S, world } = game;
  const rx = scannerRadius(), ry = rx * 0.34;
  const cx = W / 2, cy = H - ry - (IS_TOUCH ? 30 : 44) - SAFE.b;
  const fill = g.createRadialGradient(cx, cy, 0, cx, cy, rx);
  fill.addColorStop(0, 'rgba(10,34,44,.62)'); fill.addColorStop(1, 'rgba(4,12,18,.5)');
  g.fillStyle = fill; g.strokeStyle = 'rgba(116,242,224,.55)'; g.lineWidth = 1;
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(116,242,224,.16)';
  g.beginPath();
  g.ellipse(cx, cy, rx * 0.66, ry * 0.66, 0, 0, TAU);
  g.moveTo(cx + rx * 0.33, cy); g.ellipse(cx, cy, rx * 0.33, ry * 0.33, 0, 0, TAU);
  g.moveTo(cx - rx, cy); g.lineTo(cx + rx, cy); g.moveTo(cx, cy - ry); g.lineTo(cx, cy + ry);
  // the cone you are looking down
  g.moveTo(cx, cy); g.lineTo(cx - rx * 0.7, cy - ry * 0.7); g.moveTo(cx, cy); g.lineTo(cx + rx * 0.7, cy - ry * 0.7);
  g.stroke();
  const inverse = q2.copy(player.obj.quaternion).invert();
  const blip = (pos, color, size) => {
    const spot = scannerBlip(v1.copy(pos).sub(origin).applyQuaternion(inverse), SCANNER_RANGE);
    if (!spot) return;
    const bx = cx + spot.x * rx, by = cy + spot.y * ry, top = by - spot.lift * ry * 1.7;
    g.strokeStyle = color; g.lineWidth = 1; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx, top); g.stroke();
    g.fillStyle = color; g.fillRect(bx - size / 2, top - size / 2, size, size * 0.75);
  };
  if (!hidden) {
    if (world.belt) for (const rock of world.belt.rocks) if (rock.alive && rock.r > 60) blip(rock.pos, 'rgba(190,170,150,.55)', 2);
    for (const ship of game.npcs) if (ship.alive) blip(ship.pos, roleColor(ship), ship === player.target ? 6 : 4);
    for (const can of game.cans) blip(can.pos, can.kind === 'pod' ? '#ff8070' : '#ffffff', 3);
    for (const missile of game.missiles) blip(missile.pos, C.amber, 3);
    if (world.station) blip(world.station.pos, C.green, 7);
  }
  // compass: where the station is, filled when ahead, hollow when behind
  if (world.station && !hidden) {
    const kx = cx - rx - 34, kr = 20;
    g.strokeStyle = 'rgba(116,242,224,.5)'; g.beginPath(); g.arc(kx, cy, kr, 0, TAU); g.stroke();
    const dir = v1.copy(world.station.pos).sub(origin).applyQuaternion(inverse).normalize();
    g.fillStyle = C.green; g.strokeStyle = C.green;
    g.beginPath(); g.arc(kx + dir.x * kr * 0.85, cy - dir.y * kr * 0.85, 3.5, 0, TAU);
    if (dir.z < 0) g.fill(); else g.stroke();
    g.font = FONT.tiny; g.textAlign = 'center'; g.fillStyle = 'rgba(125,255,160,.8)'; g.fillText('STN', kx, cy + kr + 12);
  }
  // missile rack
  const mx = cx + rx + 22, my = cy - 10;
  for (let i = 0; i < MISSILE_RACK; i++) { g.fillStyle = i < S.missiles ? C.amber : 'rgba(255,181,71,.18)'; g.fillRect(mx, my + i * 7, 14, 4); }
  g.font = FONT.tiny; g.fillStyle = 'rgba(255,181,71,.8)'; g.textAlign = 'left'; g.fillText('MSL', mx - 2, my + 38);
  // speed line
  const speed = Math.round(Math.abs(player.speed));
  g.textAlign = 'center'; g.font = '600 12px "IBM Plex Mono",monospace';
  g.fillStyle = game.cruise ? C.blue : player.boosting ? C.amber : C.ink;
  let line = (game.cruise ? 'CRUISE ' : player.boosting ? 'BURN ' : '') + (speed >= 10000 ? (speed / 1000).toFixed(1) + ' km/s' : speed + ' m/s');
  if (inTunnel()) { line = 'HYPERSPACE'; g.fillStyle = C.blue; }
  else if (world.planet) line += '  ·  ALT ' + fmtDistance(origin.length() - world.planet.R);
  g.fillText(line, cx, cy + ry + 16);
  // throttle and afterburner gauges (touch has its own throttle bar)
  const tx = cx + rx + 50, th = ry * 2;
  if (!IS_TOUCH) {
    g.strokeStyle = 'rgba(116,242,224,.4)'; g.strokeRect(tx, cy - ry, 8, th);
    g.fillStyle = 'rgba(116,242,224,.75)'; g.fillRect(tx, cy + ry - th * player.throttle, 8, th * player.throttle);
    g.font = FONT.tiny; g.textAlign = 'left'; g.fillText('THR', tx - 4, cy + ry + 12);
  }
  const bx = IS_TOUCH ? tx - 22 : tx + 18;
  g.strokeStyle = 'rgba(255,181,71,.4)'; g.strokeRect(bx, cy - ry, 5, th);
  g.fillStyle = player.boost < 0.2 ? 'rgba(255,79,100,.8)' : 'rgba(255,181,71,.8)'; g.fillRect(bx, cy + ry - th * player.boost, 5, th * player.boost);
  g.font = FONT.tiny; g.textAlign = 'left'; g.fillStyle = 'rgba(255,181,71,.8)'; g.fillText('AB', bx - 3, cy + ry + 12);
}

function drawStatus(small) {
  const { player, S } = game;
  const st = stats();
  const x = 16 + SAFE.l, y = 26 + SAFE.t, w = small ? 96 : 128;
  bar(x, y, w, 5, S.shield / st.maxShield, C.hud, 'SHIELD', Math.round(S.shield) + '');
  bar(x, y + 24, w, 5, S.hull / st.maxHull, S.hull / st.maxHull < 0.3 ? C.red : '#e4f5f2', 'HULL', Math.round(S.hull) + '');
  bar(x, y + 48, w, 5, player.heat / 100, player.over ? C.red : C.amber, 'LASER HEAT', '');
  bar(x, y + 72, w, 5, S.fuel / FUEL_TANK_LY, C.blue, 'FUEL', S.fuel.toFixed(1) + ' LY');
  let ty = y + 94;
  g.font = FONT.mono; g.textAlign = 'left';
  g.fillStyle = 'rgba(228,245,242,.75)'; g.fillText(fmt(S.credits) + ' CR', x, ty); ty += 15;
  if (S.legal > 0) { g.fillStyle = S.legal >= WANTED_AT ? C.red : C.amber; g.fillText(legalName(S.legal).toUpperCase(), x, ty); ty += 15; }
  if (player.temp > 0.35) {
    g.fillStyle = player.temp > HEAT_DAMAGE_FROM ? C.red : C.amber;
    g.fillText('CABIN TEMP ' + Math.round(player.temp * 100) + '%' + (S.up.scoop && S.fuel < FUEL_TANK_LY ? ' · SCOOPING' : ''), x, ty); ty += 15;
  }
  if (S.shocks > 0) { g.fillStyle = C.blue; g.fillText('SHOCK CHARGE READY', x, ty); }
}

function drawAlerts() {
  const { player, S, world, hyper } = game;
  const alerts = [];
  if (player.view === 'rear') alerts.push(['REAR VIEW' + (S.up.aft ? '' : ' · NO AFT LASER'), C.hud]);
  if (hyper && hyper.phase === 'count') alerts.push(['HYPERSPACE IN ' + Math.ceil(hyper.t), C.blue]);
  if (game.missiles.some(m => m.target === 'player')) alerts.push(['MISSILE INBOUND' + (S.up.ecm ? ' · ECM READY' : ''), C.red]);
  if (S.hull / stats().maxHull < 0.3) alerts.push(['HULL CRITICAL', C.red]);
  if (player.lowAltitude && !inTunnel()) alerts.push(['LOW ALTITUDE', C.amber]);
  if (world.deep && game.deepRecharge > 0) alerts.push(['HYPERDRIVE RECHARGE ' + Math.ceil(game.deepRecharge) + ' S', C.kryl]);
  else if (world.deep && !hyper) alerts.push(['HYPERDRIVE READY · RESUME JUMP', C.kryl]);
  alerts.forEach(([text, color], i) => { g.font = FONT.alert; g.textAlign = 'center'; g.fillStyle = color; g.fillText(text, W / 2, H * 0.3 + i * 18); });
}

let pointerHidden = false;
export function drawHud() {
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, W, H);
  // while the pointer is the crosshair the system's arrow is hidden: the crosshair is drawn in its place
  const aiming = game.mode === 'flight' && !game.paused && mouseAiming() && !inTunnel();
  if (aiming !== pointerHidden) { pointerHidden = aiming; document.body.classList.toggle('aiming', aiming); }
  if (game.mode !== 'flight') return;
  camInverse.copy(gfx.camera.quaternion).invert();
  const player = game.player;
  const origin = player.obj.position;
  const facing = forwardOf(player.obj.quaternion, new THREE.Vector3());
  if (player.view === 'rear') facing.negate();
  const tunnel = inTunnel();
  const small = W < 560;
  if (!tunnel) drawReticle(origin, facing);
  if (!tunnel) { drawShips(origin); drawPlaces(origin, forwardOf(player.obj.quaternion, v4.clone()), small); }
  drawScanner(origin, tunnel);
  drawStatus(small);
  drawAlerts();
}
