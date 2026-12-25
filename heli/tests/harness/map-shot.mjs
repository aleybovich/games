// Pictures of the tactical map and the radar scope without a browser: the real chart from data/, an invented but
// plausible moment of a mission, painted with the game's own painters on node-canvas and saved as PNGs.
//   HELI_SHOT_MODULES=<dir with node_modules/canvas and pngjs> node tests/harness/map-shot.mjs [out dir] [--smoke]
// --smoke also runs the map screen's DOM code (open, tap, steer, close) against a stand-in document.
// Development only; nothing here ships.
import { createRequire, register } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const modules = process.env.HELI_SHOT_MODULES;
if (!modules) throw new Error('Set HELI_SHOT_MODULES to a folder with node_modules/canvas and pngjs');
const require = createRequire(path.join(modules, 'noop.js'));
const { createCanvas } = require('canvas');
const { PNG } = require('pngjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const smoke = args.includes('--smoke');
const outDir = args.find(arg => !arg.startsWith('--')) || '/tmp/mapshots';
mkdirSync(outDir, { recursive: true });
const from = file => pathToFileURL(path.join(root, file)).href;

// The map screen imports the simulation for three selectors. If the simulation cannot be loaded here (it is
// being written, or needs something this script does not set up) an empty module stands in for it, and the
// screen falls back on its own stand-ins in model/map-model.js.
let simKind = 'real';
try {
  const real = await import(from('js/model/sim.js'));
  if (!real.threatRings || !real.interceptPoint || !real.rangeLeftM) simKind = 'real, some selectors missing';
} catch (error) {
  simKind = 'stand-in (' + String(error.code || error.message).slice(0, 60) + ')';
  const hook = 'export async function resolve(s, c, next) { return s.endsWith("/model/sim.js") ? { url: "data:text/javascript,export {};", shortCircuit: true } : next(s, c); }';
  register('data:text/javascript,' + encodeURIComponent(hook));
}
const { createMapData } = await import(from('js/model/mapdata.js'));
const { newState, newEntity, newShot } = await import(from('js/model/state.js'));
const { place } = await import(from('js/model/geo.js'));
const { BASES, ASSETS, ENEMY_SITES } = await import(from('js/model/places.js'));
const model = await import(from('js/model/map-model.js'));
const mapUi = await import(from('js/ui/map-ui.js'));

function loadPictures() {
  const out = {};
  for (const name of ['height', 'cover1', 'cover2', 'aux']) {
    out[name] = new Uint8Array(PNG.sync.read(readFileSync(path.join(root, 'data', name + '.png'))).data);
  }
  return out;
}
const save = (canvas, name) => {
  const file = path.join(outDir, name);
  writeFileSync(file, canvas.toBuffer('image/png'));
  console.log('saved', file);
};

// ---- the chart and the vector layers, timed
const map = createMapData(loadPictures());
const lines = JSON.parse(readFileSync(path.join(root, 'data', 'lines.json'), 'utf8'));
let t0 = performance.now();
const chart = mapUi.renderChart(map, createCanvas);
const chartMs = performance.now() - t0;
t0 = performance.now();
const layers = model.prepareLines(lines, map);
const linesMs = performance.now() - t0;
const points = chunks => chunks.reduce((sum, chunk) => sum + chunk.pts.length / 2, 0);
console.log(`simulation selectors: ${simKind}`);
console.log(`renderChart ${chartMs.toFixed(0)} ms; prepareLines ${linesMs.toFixed(0)} ms (points: roads ${points(layers.roads)}, rails ${points(layers.rails)}, front ${points(layers.front)}, rear ${points(layers.rear)}, coast ${points(layers.coast)}, coast from afar ${points(layers.coastFar)})`);
mapUi.setScopeChart(chart, layers);
mapUi.setMapFonts({ display: 'Inter', mono: 'DejaVu Sans Mono' });
save(chart, 'chart.png');

// ---- an invented moment: six and a half minutes into a night over the estuary
const DEG = Math.PI / 180;
const state = newState(7);
state.t = 392;
state.bases = BASES.map(base => ({ ...base, y: map.heightAt(base.x, base.z), closedUntil: 0 }));
state.bases.find(base => base.id === 'farp-ochakiv').closedUntil = state.t + 134;
state.assets = ASSETS.map(asset => ({ ...asset, maxHp: asset.hp }));
state.assets.find(asset => asset.id === 'mykolaiv-port').hp = 4;
state.assets.find(asset => asset.id === 'ochakiv-harbour').hp = 2;
state.mission = {
  id: 'first-watch', phase: 'fly', t: state.t, result: '', reason: '', spawnIndex: 2, flags: {},
  defended: ['mykolaiv-port', 'varvarivskyi-bridge', 'mykolaiv-power', 'ochakiv-harbour'],
  objectives: [
    { text: 'Take off from Kulbakino', done: true, failed: false },
    { text: 'Stop the drones before they reach Mykolaiv port', done: false, failed: false },
    { text: 'Land at any open base', done: false, failed: false },
  ],
};
const heli = state.heli;
Object.assign(heli, place(46.868, 31.93), { y: 180, yaw: 150 * DEG, speed: 70, landed: false, rotor: 1, fuelL: 1180, agl: 160 });

function add(kind, cls, lat, lon, more = {}) {
  const ent = newEntity(state.nextId++, kind, cls, 'ru');
  Object.assign(ent, place(lat, lon), { seen: true }, more);
  state.ents.push(ent);
  return ent;
}
const port = state.assets.find(asset => asset.id === 'mykolaiv-port');
const towards = (ent, goal) => Math.atan2(goal.x - ent.x, -(goal.z - ent.z));
const drones = [
  // the first group, over the middle of the estuary
  ['geran2', 46.585, 31.800, 420], ['geran2', 46.565, 31.775, 380], ['gerbera', 46.572, 31.830, 520],
  // the second, coming up from the delta
  ['geran2', 46.640, 32.160, 300], ['geran2armed', 46.618, 32.185, 340], ['geran2', 46.622, 32.125, 260],
];
const gerans = drones.map(([kind, lat, lon, alt]) => {
  const ent = add(kind, 'air', lat, lon, { y: alt, speed: kind === 'gerbera' ? 44 : 50, goalAsset: port.id });
  ent.yaw = towards(ent, port);
  return ent;
});
const kinburn = ENEMY_SITES.find(site => site.id === 'kinburn');
add('tor', 'ground', 0, 0, { x: kinburn.x, z: kinburn.z });
add('strela', 'ground', 46.535, 32.50);
for (let i = 0; i < 4; i++) add('boat', 'sea', 46.557 + i * 0.006, 32.345 + i * 0.022, { yaw: 300 * DEG, speed: 12 });
for (let i = 0; i < 5; i++) add('truck', 'ground', 46.598 - i * 0.0075, 32.765 + i * 0.011, { yaw: 310 * DEG, speed: 12 });
add('artillery', 'ground', 46.578, 32.63);
add('zu23', 'ground', 46.512, 31.72);
for (const ent of state.ents) {
  ent.vx = Math.sin(ent.yaw) * ent.speed;
  ent.vz = -Math.cos(ent.yaw) * ent.speed;
}
// a heat-seeker on its way to the helicopter, for the scope and the close view
const sam = newShot(state.nextId++, 'samIr', 0);
Object.assign(sam, { x: heli.x + 3400, y: 150, z: heli.z + 5200, vx: -300, vy: 0, vz: -470, target: -1 });
state.shots.push(sam);

// the last minute of flight, so every contact has its track behind it
const TRACK_S = 62, STEP_S = 0.5;
const now = state.t;
const park = gerans.map(ent => ({ x: ent.x, z: ent.z }));
for (let back = TRACK_S; back >= 0; back -= STEP_S) {
  state.t = now - back;
  gerans.forEach((ent, i) => {
    ent.x = park[i].x - Math.sin(ent.yaw) * ent.speed * back + Math.sin(back / 9 + i) * 60;
    ent.z = park[i].z + Math.cos(ent.yaw) * ent.speed * back;
  });
  mapUi.trackContacts(state);
}
state.t = now;
gerans.forEach((ent, i) => Object.assign(ent, park[i]));

const stanislav = state.bases.find(base => base.id === 'farp-stanislav');
const host = { sim: state, nav: { x: stanislav.x, z: stanislav.z, name: stanislav.name }, map };
const TIME_S = 100.25;
mapUi.noteImpact('ochakiv-harbour', TIME_S - 2.3);

// ---- the pictures
/** What the DOM puts over the canvas (title, buttons), roughly, so the picture shows what the player sees. */
function mockChrome(g, W, title) {
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.font = '600 11px "DejaVu Sans Mono"';
  g.fillStyle = '#8df0c8';
  g.fillText(title === 'First watch' ? 'TACTICAL MAP · ODESA TO KHERSON' : 'TACTICAL MAP', 16, 26);
  g.font = `600 ${W < 900 ? 20 : 26}px Inter`;
  g.fillStyle = '#e8f1f0';
  if (W > 640) g.fillText(title, 16, W < 900 ? 48 : 54);  // an upright phone has no room for it (css/map.css)
  let x = W - 16;
  for (const [word, primary] of [['CLOSE', true], ['ME', false], ['+', false], ['−', false]]) {
    g.font = '600 12px Inter';
    const w = g.measureText(word).width + 22;
    x -= w;
    g.fillStyle = primary ? 'rgba(141,240,200,.16)' : 'rgba(4,10,16,.6)';
    g.fillRect(x, 14, w, 30);
    g.strokeStyle = primary ? '#8df0c8' : 'rgba(160,204,214,.4)';
    g.lineWidth = 1;
    g.strokeRect(x + 0.5, 14.5, w - 1, 29);
    g.fillStyle = '#e8f1f0';
    g.fillText(word, x + 11, 34);
    x -= 6;
  }
}
function shot(name, W, H, ratio, setView, options = {}) {
  const canvas = createCanvas(Math.round(W * ratio), Math.round(H * ratio));
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  const view = model.createMapView();
  model.fit(view, W, H);
  if (setView) setView(view);
  mapUi.setMapChrome(W <= 640 ? 46 : W < 900 ? 56 : 64);
  mapUi.setMapSelection(options.selection || null);
  const started = performance.now();
  mapUi.paintMap(g, view, chart, options.host === undefined ? host : options.host, layers, TIME_S);
  const ms = performance.now() - started;
  mockChrome(g, W, options.host === undefined ? 'First watch' : 'Odesa · Mykolaiv · Kherson');
  save(canvas, name);
  return ms;
}
const lead = gerans[0];
const pickLead = { type: 'air', id: lead.id, x: lead.x, z: lead.z, name: 'Geran-2' };
const estuary = place(46.70, 31.98);
const times = [];
times.push(shot('map-full.png', 1366, 768, 1, null, { selection: pickLead }));
times.push(shot('map-estuary.png', 1366, 768, 1, view => {
  view.mPerPx = 62;
  model.centreOn(view, estuary.x, estuary.z);
}, { selection: pickLead }));
times.push(shot('map-close.png', 1366, 768, 1, view => {
  view.mPerPx = 30;
  model.centreOn(view, heli.x + 4000, heli.z + 3000);
}));
times.push(shot('map-phone.png', 844, 390, 2, null));
times.push(shot('map-phone-zoom.png', 844, 390, 2, view => {
  view.mPerPx = 95;
  model.centreOn(view, estuary.x, estuary.z + 9000);
}, { selection: pickLead }));
times.push(shot('map-portrait.png', 390, 844, 2, view => {
  view.mPerPx = 150;
  model.centreOn(view, estuary.x, estuary.z + 6000);
}));
times.push(shot('map-nomission.png', 1024, 600, 1, null, { host: { sim: null, nav: null } }));
console.log('paintMap ms per picture:', times.map(ms => ms.toFixed(1)).join(', '));

// the scope: alone at 200 px, then all three ranges side by side at twice the size to look at closely
function scopeShot(name, size, ratio, ranges) {
  const pad = 12;
  const canvas = createCanvas(Math.round((size + pad * 2) * ranges * ratio), Math.round((size + pad * 2) * ratio));
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  // something like dusk sky and ground behind it, since the scope sits on the flight view
  const sky = g.createLinearGradient(0, 0, 0, size + pad * 2);
  sky.addColorStop(0, '#31445c');
  sky.addColorStop(0.55, '#8b6b5a');
  sky.addColorStop(0.56, '#20281f');
  sky.addColorStop(1, '#141a14');
  g.fillStyle = sky;
  g.fillRect(0, 0, canvas.width, canvas.height);
  let ms = 0;
  for (let i = 0; i < ranges; i++) {
    const started = performance.now();
    mapUi.paintScope(g, { x: pad + i * (size + pad * 2), y: pad, w: size, h: size }, host, TIME_S + 0.1);
    ms += performance.now() - started;
    if (ranges > 1) mapUi.cycleScopeRange();
  }
  save(canvas, name);
  return ms / ranges;
}
console.log('paintScope ms:', scopeShot('scope.png', 200, 1, 1).toFixed(2));
mapUi.cycleScopeRange();
mapUi.cycleScopeRange();                                     // back to 10 km for the row of three
scopeShot('scope-ranges.png', 200, 2, 3);
// and one by the front, flying east past Kherson, to see the front line and a ring on the scope
{
  const there = structuredClone(state);
  Object.assign(there.heli, place(46.625, 32.60), { yaw: 100 * DEG });
  const canvas = createCanvas(440, 440);
  const g = canvas.getContext('2d');
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.fillStyle = '#20281f';
  g.fillRect(0, 0, 220, 220);
  mapUi.paintScope(g, { x: 10, y: 10, w: 200, h: 200 }, { sim: there, nav: host.nav, time: 0.05 });
  save(canvas, 'scope-front.png');
}
let scopeMs = performance.now();
const scratch = createCanvas(200, 200).getContext('2d');
for (let i = 0; i < 300; i++) mapUi.paintScope(scratch, { x: 0, y: 0, w: 200, h: 200 }, host, i / 60);
scopeMs = (performance.now() - scopeMs) / 300;
console.log(`paintScope average over 300 frames: ${scopeMs.toFixed(2)} ms`);

if (smoke) await smokeTest();

/** Runs the screen's DOM code against a stand-in document: open, zoom, tap a base, steer, tap the sea, close. */
async function smokeTest() {
  const { on } = await import(from('js/game/bus.js'));
  const { game } = await import(from('js/game/state.js'));
  const W = 844, H = 390;
  const handlers = {};
  const stubs = new Map();
  const stub = id => {
    if (!stubs.has(id)) {
      stubs.set(id, {
        id, hidden: true, textContent: '', innerHTML: '', dataset: {}, style: {}, onclick: null,
        classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, addEventListener() {},
        // just enough of a parser for the panel's own markup: the nodes that carry data-k
        querySelectorAll() { return [...this.innerHTML.matchAll(/data-k="(\w+)"/g)].map(match => Object.assign(stub('k:' + match[1]), { dataset: { k: match[1] } })); },
        getBoundingClientRect: () => ({ bottom: 56, top: 0, left: 0, right: W, width: W, height: 56 }),
      });
    }
    return stubs.get(id);
  };
  const screen = createCanvas(W, H);
  Object.assign(screen, {
    addEventListener: (name, handler) => { handlers[name] = handler; }, setPointerCapture() {}, style: {},
  });
  stubs.set('mapc', screen);
  globalThis.window = globalThis;
  Object.assign(globalThis, {
    innerWidth: W, innerHeight: H, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame: () => 1,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    document: { getElementById: stub, querySelector: () => stub('map-top'), createElement: () => createCanvas(1, 1), documentElement: {} },
  });
  const navs = [];
  on('cmd:nav', point => {
    navs.push(point);
    game.nav = point;
  });
  game.map = map;
  game.sim = state;
  game.nav = null;
  mapUi.initMap({ map, lines, chart });
  mapUi.setMapFonts({ display: 'Inter', mono: 'DejaVu Sans Mono' });
  mapUi.openMap();
  const view = mapUi.mapView();
  const tap = (x, y) => {
    handlers.pointerdown({ pointerId: 1, clientX: x, clientY: y });
    handlers.pointerup({ pointerId: 1, clientX: x, clientY: y, type: 'pointerup' });
  };
  const at = { x: 0, y: 0 };
  const check = (what, ok) => {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) process.exitCode = 1;
  };
  console.log('smoke test of the map screen:');
  const whole = Math.max(252289 / W, 138956 / H);
  check('opens and fits the whole map', mapUi.isMapOpen() && Math.abs(view.mPerPx - whole) < 1);
  stub('mIn').onclick();
  check('zoom button zooms in', view.mPerPx < whole - 1);
  const kulbakino = state.bases.find(base => base.id === 'kulbakino');
  model.worldToScreen(view, kulbakino.x, kulbakino.z, at);
  tap(at.x + 3, at.y - 2);
  check('a tap on a base opens the panel', stub('mInfo').hidden === false && stub('mInfo').innerHTML.includes('Kulbakino'));
  stub('miSteer').onclick();
  check('"Steer here" asks for steering to the base', navs.length === 1 && navs[0].name === 'Kulbakino' && Math.abs(navs[0].x - kulbakino.x) < 1);
  model.worldToScreen(view, lead.x, lead.z, at);
  tap(at.x, at.y);
  stub('miSteer').onclick();
  check('"Steer to intercept" steers ahead of the contact', navs.length === 2 && navs[1].ent === lead.id && Math.hypot(navs[1].x - lead.x, navs[1].z - lead.z) > 500);
  mapUi.drawMap();
  stub('miClear').onclick();
  check('"Clear steering" clears it', navs.at(-1) === null);
  // the real thing: a mission of the simulation, flown for a minute with the map and the scope painted
  if (simKind === 'real') {
    const sim = await import(from('js/model/sim.js'));
    const real = sim.createSim(map, 'first-watch', { seed: 3, threats: 'real' });
    const input = { sx: 0, sy: 1, lift: 1, fireGun: false, cmd: [] };
    const canvas = createCanvas(1366, 768), g = canvas.getContext('2d');
    const view2 = model.fit(model.createMapView(), 1366, 768);
    mapUi.setMapSelection(null);
    mapUi.clearTrails();
    for (let i = 0; i < 3600; i++) {
      sim.stepSim(real, map, input, 1 / 60);
      real.events.length = 0;
      mapUi.trackContacts(real);
    }
    const realHost = { sim: real, nav: null, map };
    model.centreOn(view2, real.heli.x, real.heli.z);
    mapUi.paintMap(g, view2, chart, realHost, layers, 10);
    mapUi.paintScope(g, { x: 20, y: 540, w: 200, h: 200 }, realHost, 10);
    save(canvas, 'map-real-mission.png');
    const seen = real.ents.filter(ent => ent.seen && ent.alive).length;
    check(`a real mission paints (${real.ents.length} units, ${seen} on the map, fuel range ${Math.round(sim.rangeLeftM(real) / 1000)} km)`, seen > 0);
    real.options.fuel = 'off';
    mapUi.paintMap(g, view2, chart, realHost, layers, 11);
    check('fuel off (an endless range) paints', true);
  }
  handlers.pointerdown({ pointerId: 1, clientX: 300, clientY: 300 });
  handlers.pointermove({ pointerId: 1, clientX: 340, clientY: 280 });
  const before = view.cx;
  handlers.pointermove({ pointerId: 1, clientX: 380, clientY: 280 });
  handlers.pointerup({ pointerId: 1, clientX: 380, clientY: 280, type: 'pointerup' });
  check('a drag pans the map', view.cx < before);
  handlers.wheel({ deltaY: -400, clientX: 200, clientY: 200, preventDefault() {} });
  stub('mMe').onclick();
  mapUi.drawMap();
  check('"Me" centres on the helicopter', Math.abs(view.cx - heli.x) < 1 && Math.abs(view.cz - heli.z) < 1);
  save(screen, 'smoke-screen.png');
  stub('mClose').onclick();
  check('Close closes', !mapUi.isMapOpen() && stub('mapov').hidden === true);
}
