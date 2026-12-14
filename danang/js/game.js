// Da Nang Moto: ride a scooter around the real Da Nang, starting in An Thuong.
// Loads after three.js and js/{world,sky,bike-physics,bike-model,traffic,signs,hud,input,audio}.js.
(async function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = t => { $('loadmsg').textContent = t; };
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('dnmoto.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('dnmoto.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const coarse = matchMedia('(pointer: coarse)').matches;
  document.body.classList.toggle('touch', coarse);
  addEventListener('pointerdown', e => { if (e.pointerType === 'touch') document.body.classList.add('touch'); }, { capture: true });

  status('Loading the map of Da Nang…');
  let data;
  try { data = await DN.loadWorldData('data/'); } catch (e) { status('Could not load the map. Check your connection and reload.'); throw e; }

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(coarse ? 1.5 : 1.75, devicePixelRatio || 1));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $('game').appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcfe3ee, 250, 4300);
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.08, 5000);
  const sky = DN.createSky(renderer, scene, { shadowSize: coarse ? 1536 : 2048, shadowRange: 42 });
  scene.environment = sky.env;

  status('Building the city…'); await nextFrame();
  const world = DN.buildWorld({ renderer, scene, data });
  status('Bringing out your scooter…'); await nextFrame();
  const look = Object.assign({}, DN.DEFAULT_LOOK, store.get('look', {}));
  const bike = DN.createBike(look); scene.add(bike.root);
  const audio = DN.createAudio();
  const S = DN.BikePhysics.create();
  const traffic = DN.createTraffic(world, scene, {
    count: coarse ? 32 : 46,
    onHonk(x, z, car) { const dx = x - S.x, dz = z - S.z, d = Math.hypot(dx, dz), rx = -Math.cos(S.yaw), rz = Math.sin(S.yaw);
      audio.honk(d, Math.max(-1, Math.min(1, (dx * rx + dz * rz) / (d || 1))), car); },
  });
  const signs = DN.createSigns(world, scene);
  const hud = DN.createHud(world, { speed: $('speed'), gauge: $('gauge'), street: $('street'), place: $('place'), map: $('minimap') });
  const input = DN.createInput({ pad: $('pad'), knob: $('knob'), gas: $('gas'), brake: $('brake'), horn: $('horn') });

  // ---------- places to ride from
  function onRoad(x, z, r = 80) { const p = world.nearestRoad(x, z, r, false, true); return p ? { x: p.x, z: p.z, yaw: Math.atan2(p.dx, p.dz) } : { x, z, yaw: 0 }; }
  const lm = name => { const l = world.landmarks.find(l => l[0].includes(name)); return l ? [l[1], l[2]] : [0, 0]; };
  const dragon = world.bridges.find(b => /Rồng/.test(b.name));
  const PLACES = [
    ['An Thuong', () => {   // the busiest stretch of an An Thượng street: most buildings close by
      let best = null, bestN = -1;
      for (const w of world.ways) {
        if (!/^An Thượng/.test(w.name)) continue;
        for (let i = 0; i < w.n - 1; i++) {
          const x = (w.p[2 * i] + w.p[2 * i + 2]) / 2, z = (w.p[2 * i + 1] + w.p[2 * i + 3]) / 2; let n = 0;
          for (let a = -24; a <= 24; a += 6) for (let b = -24; b <= 24; b += 6) n += world.inBuilding(x + a, z + b) ? 1 : 0;
          if (n > bestN) { bestN = n; best = { x, z, yaw: Math.atan2(w.p[2 * i + 2] - w.p[2 * i], w.p[2 * i + 3] - w.p[2 * i + 1]) }; }
        }
      }
      return best || onRoad(world.zone.x, world.zone.z); }],
    ['My Khe beach road', () => { const [x, z] = lm('My Khe'); const p = onRoad(x + 40, z, 120); return p; }],
    ['Dragon Bridge', () => { if (!dragon) return onRoad(...lm('Dragon')); const n = dragon.p.length, ex = dragon.p[n - 2], ez = dragon.p[n - 1], wx = dragon.p[0], wz = dragon.p[1];
      const east = ex > wx ? [ex, ez, wx, wz] : [wx, wz, ex, ez]; const p = onRoad(east[0] + (east[0] - east[2]) * 0.06, east[1] + (east[1] - east[3]) * 0.06, 60);
      p.yaw = Math.atan2(east[2] - east[0], east[3] - east[1]); return p; }],
    ['Han River, Bach Dang', () => { const [x, z] = lm('Han River Bridge'); return onRoad(x - 110, z + 60, 120); }],
    ['Son Tra, Lady Buddha', () => { const [x, z] = lm('Lady Buddha'); return onRoad(x, z, 300); }],
    ['Marble Mountains', () => { const [x, z] = lm('Marble'); return onRoad(x, z, 300); }],
  ];
  function rideFrom(p) {
    Object.assign(S, DN.BikePhysics.create({ x: p.x, z: p.z, yaw: p.yaw }));
    S.y = world.surfaceAt(S.x, S.z, world.heightAt(S.x, S.z)).y; S.onBridge = false; S.pitch = 0; S.accel = 0;
    cam.yaw = S.yaw; cam.snap = true;
  }

  // ---------- camera
  const cam = { mode: store.get('camera', 'chase'), yaw: 0, orbitYaw: 0, orbitPitch: 0, dragging: false, idle: 9, shake: 0, snap: true, pos: new THREE.Vector3() };
  const MODES = ['chase', 'far', 'fpv'], MODE_NAME = { chase: 'Chase', far: 'Far', fpv: 'First person' };
  const cv = renderer.domElement; let lastX = 0, lastY = 0;
  cv.addEventListener('pointerdown', e => { cam.dragging = true; lastX = e.clientX; lastY = e.clientY; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (!cam.dragging) return; cam.orbitYaw -= (e.clientX - lastX) * 0.008; cam.orbitPitch = Math.max(-0.3, Math.min(0.9, cam.orbitPitch + (e.clientY - lastY) * 0.005)); lastX = e.clientX; lastY = e.clientY; cam.idle = 0; });
  const endDrag = () => { cam.dragging = false; }; cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('wheel', e => { cam.zoom = Math.max(0.6, Math.min(2.2, (cam.zoom || 1) * (e.deltaY > 0 ? 1.1 : 0.9))); e.preventDefault(); }, { passive: false });
  const tv = new THREE.Vector3(), tl = new THREE.Vector3(), head = new THREE.Vector3();
  function updateCamera(dt, showroom) {
    const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw);
    if (!cam.dragging) { cam.idle += dt; if (cam.idle > 1.6) { const k = 1 - Math.exp(-2.5 * dt); cam.orbitYaw *= 1 - k; cam.orbitPitch *= 1 - k; } }
    cam.shake *= Math.exp(-6 * dt);
    if (showroom) {
      cam.orbitYaw += dt * 0.25;
      const a = S.yaw + 2.2 + cam.orbitYaw, d = 3.4;
      camera.position.set(S.x + Math.sin(a) * d, S.y + 1.2, S.z + Math.cos(a) * d); camera.lookAt(S.x, S.y + 0.7, S.z);
      camera.fov = 42; camera.updateProjectionMatrix(); bike.setFirstPerson(false); return;
    }
    const fpv = cam.mode === 'fpv'; bike.setFirstPerson(fpv);
    const fov = fpv ? 72 : 60 + Math.min(1, Math.abs(S.speed) / 20) * 8;
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-3 * dt)); camera.updateProjectionMatrix(); }
    if (fpv) {
      bike.root.updateMatrixWorld(true); bike.headPosition(head);
      camera.position.copy(head);
      tl.set(head.x + Math.sin(S.yaw + cam.orbitYaw) * 10, head.y - 1.75 + cam.orbitPitch * -6, head.z + Math.cos(S.yaw + cam.orbitYaw) * 10);
      camera.up.set(0, 1, 0); camera.lookAt(tl); camera.rotateZ(-S.lean * 0.75);
      return;
    }
    const want = S.yaw + (S.speed < -0.2 ? 0 : 0);
    let dy = want - cam.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    cam.yaw += cam.snap ? dy : dy * (1 - Math.exp(-(Math.abs(S.speed) > 1 ? 3.2 : 1.5) * dt));
    const z = cam.zoom || 1, d = (cam.mode === 'far' ? 7.2 : 3.9) * z, h = (cam.mode === 'far' ? 2.7 : 1.6) * (0.75 + 0.25 * z) + cam.orbitPitch * d * 0.8;
    const a = cam.yaw + cam.orbitYaw;
    tv.set(S.x - Math.sin(a) * d, S.y + h, S.z - Math.cos(a) * d);
    // keep the camera out of buildings: pull in along the line from the rider
    const bx = S.x, by = S.y + 1.3, bz = S.z;
    for (let k = 1; k <= 8; k++) {
      const t = k / 8, px = bx + (tv.x - bx) * t, py = by + (tv.y - by) * t, pz = bz + (tv.z - bz) * t;
      if (world.collide(px, pz, 0.3, py).hit) { const t2 = Math.max(0.15, (k - 1) / 8); tv.set(bx + (tv.x - bx) * t2, by + (tv.y - by) * t2, bz + (tv.z - bz) * t2); break; }
    }
    tv.y = Math.max(tv.y, world.surfaceAt(tv.x, tv.z, tv.y).y + 0.35);
    if (cam.snap) { cam.pos.copy(tv); cam.snap = false; } else cam.pos.lerp(tv, 1 - Math.exp(-14 * dt));
    camera.position.copy(cam.pos);
    if (cam.shake > 0.01) camera.position.add(tl.set((Math.random() - .5) * cam.shake, (Math.random() - .5) * cam.shake, (Math.random() - .5) * cam.shake));
    tl.set(S.x + fx * 1.6, S.y + 0.95, S.z + fz * 1.6);
    camera.up.set(0, 1, 0); camera.lookAt(tl); camera.rotateZ(-S.lean * 0.16);
  }
  function setCamera(mode) { cam.mode = mode; store.set('camera', mode); cam.snap = true; $('camname').textContent = MODE_NAME[mode]; flash(MODE_NAME[mode] + ' camera'); }

  // ---------- riding
  const STEP = 1 / 120, P = DN.BikePhysics;
  const idle = { throttle: 0, brake: 0, steer: 0 };
  let mode = 'title';   // title | ride | menu | garage
  function bumped(impact) { audio.bump(impact); cam.shake = Math.min(0.35, impact * 0.04); if (navigator.vibrate && impact > 4) navigator.vibrate(30); }
  function physics(h) {
    const ox = S.x, oz = S.z, wasBridge = S.onBridge, v0 = S.speed;
    const c = world.classAt(S.x, S.z);
    const surface = c === world.CLS.SAND ? { drag: 2.2, vmax: 9 } : (c === world.CLS.PARK || c === world.CLS.FOREST) ? { drag: 0.5, vmax: 16 } : {};
    P.step(S, mode === 'ride' ? input.state : idle, h, surface);
    let surf = world.surfaceAt(S.x, S.z, S.y);
    if ((surf.water && !surf.bridge) || (wasBridge && !surf.bridge && S.y - surf.y > 1.0)) {   // the river, the sea, a bridge railing
      S.x = ox; S.z = oz; const imp = Math.abs(S.speed); S.speed = 0; S.yawRate = 0; if (imp > 2) bumped(imp);
      surf = world.surfaceAt(S.x, S.z, S.y);
    }
    const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw);
    for (const off of [0.62, -0.55]) {
      const cx = S.x + fx * off, cz = S.z + fz * off;
      const r = world.collide(cx, cz, 0.36, S.y);
      if (r.hit) { S.x += r.x - cx; S.z += r.z - cz; const imp = P.hit(S, r.nx, r.nz); if (imp > 2.5) bumped(imp); }
      const t = traffic.collide(S.x + fx * off, S.z + fz * off, 0.42);
      if (t.hit) { S.x += t.x - (S.x + fx * off); S.z += t.z - (S.z + fz * off); const imp = P.hit(S, t.nx, t.nz); if (imp > 1.5) { bumped(imp); if (t.other) t.other.honked = 0, t.other.blocked = 5; } }
    }
    surf = world.surfaceAt(S.x, S.z, S.y);
    if (!surf.bridge && surf.y < S.y - 0.3) { S.vy -= 9.81 * h; S.y += S.vy * h; if (S.y <= surf.y) { if (S.vy < -4) bumped(-S.vy); S.y = surf.y; S.vy = 0; } }
    else { S.y += (surf.y - S.y) * (1 - Math.exp(-30 * h)); S.vy = 0; }
    S.onBridge = !!surf.bridge;
    const hf = world.surfaceAt(S.x + fx * 0.64, S.z + fz * 0.64, S.y).y, hr = world.surfaceAt(S.x - fx * 0.64, S.z - fz * 0.64, S.y).y;
    S.pitch += (-Math.atan2(hf - hr, 1.28) - S.pitch) * (1 - Math.exp(-12 * h));
    S.accel += ((S.speed - v0) / h - S.accel) * (1 - Math.exp(-4 * h));
  }

  // ---------- UI: title, menu, garage
  let flashT = 0;
  function flash(t) { const f = $('flash'); f.textContent = t; f.classList.add('show'); flashT = 1.6; }
  function show(id, on) { $(id).classList.toggle('show', on); }
  function setMode(m) {
    mode = m;
    show('title', m === 'title'); show('menu', m === 'menu'); show('garage', m === 'garage');
    document.body.classList.toggle('riding', m === 'ride');
    if (m !== 'ride') { input.state.throttle = 0; audio.horn(false); }
  }
  input.on('menu', () => { if (mode === 'ride') setMode('menu'); else if (mode === 'menu' || mode === 'garage') { saveLook(); setMode('ride'); } });
  input.on('camera', () => { if (mode === 'ride') setCamera(MODES[(MODES.indexOf(cam.mode) + 1) % MODES.length]); });
  input.on('horn', on => { if (mode === 'ride') audio.horn(on); });
  input.on('reset', () => { if (mode === 'ride') { const p = onRoad(S.x, S.z, 150); rideFrom(p); flash('Back on the road'); } });
  const startRiding = () => { audio.start(); setMode('ride'); };
  $('ride').onclick = startRiding;
  let garageFrom = 'title';
  $('titlegarage').onclick = () => { audio.start(); garageFrom = 'title'; setMode('garage'); };
  $('menubtn').onclick = () => setMode(mode === 'ride' ? 'menu' : 'ride');
  $('cambtn').onclick = () => setCamera(MODES[(MODES.indexOf(cam.mode) + 1) % MODES.length]);
  $('resume').onclick = () => setMode('ride');
  $('togarage').onclick = () => { garageFrom = 'ride'; setMode('garage'); };
  $('garagedone').onclick = () => { saveLook(); setMode(garageFrom); };
  $('sound').onclick = () => { audio.muted = !audio.muted; $('sound').textContent = audio.muted ? 'Sound: off' : 'Sound: on'; };
  $('sound').textContent = audio.muted ? 'Sound: off' : 'Sound: on';
  $('cammenu').onclick = () => setCamera(MODES[(MODES.indexOf(cam.mode) + 1) % MODES.length]);
  $('camname').textContent = MODE_NAME[cam.mode];
  const placesEl = $('places');
  for (const [name, f] of PLACES) { const b = document.createElement('button'); b.textContent = name; b.onclick = () => { rideFrom(f()); setMode('ride'); flash(name); }; placesEl.appendChild(b); }

  const SW = {
    paint: ['#f3f1ec', '#1d1f22', '#b8202a', '#2d5fa8', '#7fc4c0', '#f0c419', '#9aa3ab', '#6b2a3a', '#e9dcc0', '#2f5e3a'],
    seat: ['#2b2522', '#5a3a26', '#7a1f1f', '#20324e'],
    helmet: ['#d33b32', '#ffffff', '#1b1b1b', '#f2c230', '#2f6fb5', '#ff7fae', '#5d6b3a', '#8fd1c4'],
    shirt: ['#2f6fb5', '#ffffff', '#1d1f22', '#d94b3d', '#f2c230', '#3e8e5e', '#ff8fb1', '#9fb9d0', 'hawaiian', 'stripes'],
    shorts: ['#c8b48a', '#20324e', '#1d1f22', '#7d8288', '#e9e4d8', '#4e6b3a'],
    skin: ['#f1cfb4', '#e2b896', '#c9976d', '#a87048', '#7a4c2e', '#4f3020'],
  };
  const LABEL = { paint: 'Scooter paint', seat: 'Seat', helmet: 'Helmet', shirt: 'Shirt', shorts: 'Shorts', skin: 'Skin' };
  const gEl = $('swatches');
  function renderGarage() {
    gEl.textContent = '';
    for (const key of Object.keys(SW)) {
      const row = document.createElement('div'); row.className = 'row';
      const lab = document.createElement('span'); lab.textContent = LABEL[key]; row.appendChild(lab);
      const box = document.createElement('div'); box.className = 'sw';
      for (const v of SW[key]) {
        const b = document.createElement('button'); b.setAttribute('aria-label', LABEL[key] + ' ' + v);
        const isPattern = v === 'hawaiian' || v === 'stripes';
        b.className = 'swatch' + (isPattern ? ' ' + v : '');
        if (!isPattern) b.style.background = v;
        const cur = bike.look; const on = key === 'shirt' ? (isPattern ? cur.shirtPattern === v : cur.shirtPattern === 'plain' && cur.shirt === v) : cur[key] === v;
        b.classList.toggle('on', on);
        b.onclick = () => { if (key === 'shirt') bike.setLook(isPattern ? { shirtPattern: v } : { shirt: v, shirtPattern: 'plain' }); else bike.setLook({ [key]: v }); renderGarage(); };
        box.appendChild(b);
      }
      row.appendChild(box); gEl.appendChild(row);
    }
    $('plate').value = bike.look.plate;
  }
  $('plate').addEventListener('input', e => bike.setLook({ plate: e.target.value.slice(0, 12) }));
  function saveLook() { store.set('look', bike.look); }
  renderGarage();

  // ---------- start
  const saved = store.get('pos', null);
  rideFrom(saved && isFinite(saved.x) && Math.abs(saved.x) < world.W / 2 && Math.abs(saved.z) < world.H / 2 ? saved : PLACES[0][1]());
  if (saved) $('ride').textContent = 'Keep riding';
  setMode('title');
  $('loading').remove();

  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  let last = performance.now(), acc = 0, saveT = 0, fpsT = 0, frames = 0;
  function frame(now) {
    requestAnimationFrame(frame);   // first, so one bad frame cannot stop the game
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    input.update(dt);
    acc += dt; while (acc >= STEP) { physics(STEP); acc -= STEP; }
    traffic.update(dt, S, cam);
    bike.update(S, dt);
    updateCamera(dt, mode === 'garage' || mode === 'title');
    sky.follow(S.x, S.y, S.z); world.updateLod(camera.position);
    signs.update(S.x, S.z);
    hud.update(S, dt);
    audio.engine(S.rpm, mode === 'ride' ? input.state.throttle : 0, Math.abs(S.speed));
    if (flashT > 0 && (flashT -= dt) <= 0) $('flash').classList.remove('show');
    if ((saveT += dt) > 3 && mode === 'ride') { saveT = 0; store.set('pos', { x: S.x, z: S.z, yaw: S.yaw }); store.set('rodeOnce', true); }
    renderer.render(scene, camera);
    frames++; if ((fpsT += dt) > 1) { window.FPS = frames / fpsT; frames = 0; fpsT = 0; }
  }
  requestAnimationFrame(frame);
  // for tests and the curious
  window.game = { S, world, traffic, bike, cam, input, renderer, scene, camera, setMode, rideFrom, PLACES, get mode() { return mode; } };
  window.READY = true;
})();
