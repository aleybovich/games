// A walk through every screen in a real browser (browser.mjs says how and what it needs), pressing the buttons a
// player presses: title, how to fly, settings, the mission list, a briefing, take-off and a few seconds of flight,
// the other cameras, looking around, the radar scope and the two small buttons under it (the map, the scope's range), every thumb
// button on a phone, the pause menu, a change of graphics quality in flight, the map, the rewind, a seek in the
// replay, taking over, and back to the title. It checks that each screen came up and each control did its work,
// saves a picture of each screen, and fails when the page logged an error or a warning.
//   node tests/harness/browser-walk.mjs <out folder> [--desktop] [--w 402] [--h 750] [--dpr 2] [--quality auto|high|low]
// The real-time loop is stopped: the walk asks for every frame, so it takes the same course on a slow machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openGame, parseOptions, SHOT_TIMEOUT_MS } from './browser.mjs';

const FRAME_S = 1 / 20;
const FLIGHT_S = 4;                 // long enough for the rewind to be on offer

const [outDir, ...rest] = process.argv.slice(2);
if (!outDir) throw new Error('usage: browser-walk.mjs <out folder> [options]');
fs.mkdirSync(outDir, { recursive: true });
const options = parseOptions(rest);
const game = await openGame({ ...options, frozen: true });
const { page } = game;
let shots = 0;

const frames = count => page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) globalThis.ShahedHunter.frameOnce(dt); }, [count, FRAME_S]);
/** So many seconds of the game in few, long frames, for what only has to come about. */
const wait = seconds => page.evaluate(s => { for (let i = 0; i < s * 10; i++) globalThis.ShahedHunter.frameOnce(0.1); }, seconds);
/** Flies on for so many seconds without drawing: a machine without a graphics card is far behind after a hundred frames. */
const fly = seconds => page.evaluate(s => { for (let i = 0; i < s * 30; i++) globalThis.ShahedHunter.stepGame(1 / 30); }, seconds);
const mode = () => page.evaluate(() => globalThis.ShahedHunter.game.mode);
const paused = () => page.evaluate(() => globalThis.ShahedHunter.game.paused);
const quality = () => page.evaluate(() => globalThis.ShahedHunter.game.settings.quality);
/** The level of the picture in use, the range the Graphics setting allows, and what the engine's levers are at. */
const picture = () => page.evaluate(() => {
  const { game, gfx } = globalThis.ShahedHunter;
  const { governor, ladder } = game.picture;
  const level = ladder[governor.level];
  return {
    step: governor.level, min: governor.min, max: governor.max, top: ladder.length - 1,
    // the scenery that is built, the one the setting means, and whether the menu says that they differ
    build: game.picture.build, next: game.picture.next, saysNextStart: document.querySelector('#menu').textContent.includes('next start'),
    wanted: { ratio: Math.min(level.ratio, gfx.deviceRatio), shadowMap: level.shadows.mapSize, fxaa: level.fxaa },
    set: { ratio: gfx.dpr, shadowMap: level.shadows.mapSize && gfx.sunLight.shadow.mapSize.x, fxaa: gfx.fxaa.enabled },
  };
});
const shown = selector => page.evaluate(sel => !document.querySelector(sel).hidden, selector);
/** Presses a button the way the device does: a finger on the phone, the mouse on the desktop. */
const press = target => {
  const button = typeof target === 'string' ? page.locator(target) : target;
  return options.desktop ? button.click() : button.tap();
};
const heli = () => page.evaluate(() => {
  const h = globalThis.ShahedHunter.game.sim.heli;
  return { gun: h.gun, rockets: h.rockets, flares: h.flares };
});
const input = () => page.evaluate(() => ({ lift: globalThis.ShahedHunter.game.input.lift, fireGun: globalThis.ShahedHunter.game.input.fireGun }));
const scopeRange = () => page.evaluate(async () => (await import('./js/ui/map-ui.js')).scopeRangeM());
const finger = { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true };
const named = (within, text) => page.locator(within).getByRole('button', { name: text, exact: true });
/** The push the simulation reads, how far the view is turned, and where the camera stands round the helicopter (0: behind it). */
const looking = () => page.evaluate(() => {
  const { game, gfx } = globalThis.ShahedHunter, { heli } = game.sim, eye = gfx.camera.position;
  const from = Math.atan2(heli.x - eye.x, eye.z - heli.z);
  return { stick: game.input.stick, sx: game.input.sx, sy: game.input.sy, yaw: game.look.yaw, round: Math.atan2(Math.sin(from - heli.yaw), Math.cos(from - heli.yaw)), auto: !!heli.auto };
});
async function lookAround() {
  await page.evaluate(async () => {
    const { flyThere } = await import('./js/model/autopilot.js');
    const { sim, map } = globalThis.ShahedHunter.game, { heli } = sim;
    globalThis.before = JSON.stringify(heli);
    Object.assign(heli, { landed: false, baseId: null, agl: 200, y: map.heightAt(heli.x, heli.z) + 200, speed: 40, rotor: 1 });
    // straight ahead: in a turn the camera trails behind, and the angle below would not be the look's alone
    flyThere(sim, { x: heli.x + Math.sin(heli.yaw) * 40000, z: heli.z - Math.cos(heli.yaw) * 40000, name: 'far' });
  });
  await frames(1);
  if (options.desktop) {
    await page.mouse.move(500, 300);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(620, 300, { steps: 4 });
    await page.mouse.up({ button: 'right' });
  } else {
    const touch = await page.context().newCDPSession(page);
    const send = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
    await send('touchStart', [1, 150, 330]);
    assert.ok((await looking()).stick, 'one finger is the stick, at once');
    await send('touchStart', [1, 150, 330], [2, 250, 330]);
    const now = await looking();
    assert.deepEqual([now.stick, now.sx, now.sy], [false, 0, 0], 'the second finger takes it away');
    for (const x of [40, 80, 120]) await send('touchMove', [1, 150 + x, 330], [2, 250 + x, 330]);
    await fly(0.5);
    await send('touchEnd', [1, 270, 330]);                         // the first one lifts, the other goes on dragging
    await send('touchMove', [2, 180, 250]);
    await frames(1);
    const left = await looking();
    assert.deepEqual([left.stick, left.sx, left.sy], [false, 0, 0], 'the finger left behind steers nothing');
    await send('touchEnd');
    await touch.detach();
  }
  await frames(1);
  const turned = await looking();
  assert.ok(Math.abs(turned.yaw - 1.2) < 0.05 && Math.abs(turned.round - 1.2) < 0.1, `dragged right, the camera has gone round to the left: ${JSON.stringify(turned)}`);
  assert.ok(turned.auto, 'the autopilot flew on');
  await shot('looking-around');
  await press('#bView');
  await frames(14);
  assert.ok(Math.abs((await looking()).round) < 0.1, 'View brings it back behind the helicopter');
  assert.equal(await page.evaluate(() => globalThis.ShahedHunter.game.view), 'chase', 'and leaves the view as it is');
  await page.evaluate(() => Object.assign(globalThis.ShahedHunter.game.sim.heli, JSON.parse(globalThis.before)));
}
async function shot(name) {
  await frames(2);
  shots++;
  await page.screenshot({ path: path.join(outDir, `${String(shots).padStart(2, '0')}-${name}.png`), timeout: SHOT_TIMEOUT_MS });
  console.log('shot', name);
}

try {
  // the title and its two sheets
  assert.equal(await mode(), 'title');
  assert.ok(await shown('#title'));
  await frames(6);
  await shot('title');
  await press('#tHow');
  assert.ok(await shown('#menu'), 'how to fly');
  await shot('how-to-fly');
  await press(named('#mnFoot', 'Got it'));
  await press('#tSettings');
  assert.ok(await shown('#menu'), 'settings');
  await shot('settings');
  await press(named('#mnFoot', 'Done'));
  assert.ok(await shown('#title'));

  // missions, briefing, take-off
  await press('#tFly');
  assert.ok(await shown('#missions'));
  await shot('missions');
  await press(page.locator('#msList > *').first());
  assert.ok(await shown('#briefing'));
  await shot('briefing');
  await press('#brGo');
  assert.equal(await mode(), 'flight');
  await page.keyboard.down('KeyR');
  await frames(Math.round(FLIGHT_S / FRAME_S));
  await page.keyboard.up('KeyR');
  await shot('flight');
  await press('#bView');
  await shot('flight-next-camera');
  await press('#bView');

  // looking around: two fingers on the view (the right mouse button) turn it and steer nothing, and View brings it back
  await lookAround();

  // the radar scope: a tap on it opens the map, and so does MAP under it; the other small button steps its range
  for (const id of ['#bScope', '#bMapTag']) {
    await press(id);
    assert.ok(await shown('#mapov') && await paused(), `${id} opens the map`);
    await press('#mClose');
    assert.ok(!(await shown('#mapov')) && !(await paused()), 'and Close flies on');
  }
  const rangeBefore = await scopeRange();
  await press('#bRange');
  assert.notEqual(await scopeRange(), rangeBefore, 'the range button steps the range of the scope');
  // each lies over what the HUD paints for it: the scope exactly, the two small buttons on their taller patches
  const over = await page.evaluate(() => {
    const layout = globalThis.ShahedHunter.hudLayout();
    return [['#bScope', 'scope'], ['#bRange', 'rangeHit'], ['#bMapTag', 'mapTagHit']].every(([id, name]) => {
      const at = document.querySelector(id).getBoundingClientRect(), box = layout[name];
      return Math.abs(at.left - box.x) < 1 && Math.abs(at.top - box.y) < 1 && Math.abs(at.width - box.w) < 1.5 && Math.abs(at.height - box.h) < 1.5;
    });
  });
  assert.ok(over, 'the clear buttons lie over the scope and the patches of its two tags');
  // a thumb that aims for a small button and lands high (in the gap, on the scope's lower edge) or low still has the button
  const under = await page.evaluate(() => {
    const { scope, range, mapTag } = globalThis.ShahedHunter.hudLayout();
    const at = (x, y) => (document.elementFromPoint(x, y) || {}).id;
    const edge = scope.y + scope.h;
    return {
      gap: at(range.x + range.w / 2, edge + 2), high: at(range.x + range.w / 2, edge - 5), low: at(range.x + range.w / 2, range.y + range.h + 8),
      mapGap: at(mapTag.x + mapTag.w / 2, edge + 2), middle: at(scope.x + scope.w / 2, scope.y + scope.h / 2),
    };
  });
  assert.deepEqual(under, { gap: 'bRange', high: 'bRange', low: 'bRange', mapGap: 'bMapTag', middle: 'bScope' }, 'a near miss on a small button is still that button');
  if (options.desktop) {
    await page.keyboard.press('KeyN');
    assert.ok(await shown('#mapov'), 'N opens the map');
    await page.keyboard.press('KeyN');
    assert.ok(!(await shown('#mapov')), 'and closes it');
  } else {
    // the thumbs: flares and rockets go, the gun fires while held and counts down on its own button, lift lifts
    const before = await heli();
    await press('#btnFlr');
    await press('#btnRkt');
    await press('#btnTgt');
    await press('#btnMsl');             // nothing is locked: it must only do no harm
    await page.locator('#btnGun').dispatchEvent('pointerdown', finger);
    await page.locator('#liftUp').dispatchEvent('pointerdown', { ...finger, pointerId: 8, isPrimary: false });
    await frames(8);
    assert.deepEqual(await input(), { lift: 1, fireGun: true }, 'GUN and the climb button are held');
    await page.locator('#btnGun').dispatchEvent('pointerup', finger);
    await page.locator('#liftUp').dispatchEvent('pointerup', { ...finger, pointerId: 8, isPrimary: false });
    await page.locator('#liftDown').dispatchEvent('pointerdown', finger);
    await frames(2);
    assert.deepEqual(await input(), { lift: -1, fireGun: false }, 'and let go; the descend button is held');
    await page.locator('#liftDown').dispatchEvent('pointerup', finger);
    await frames(2);
    const after = await heli();
    assert.ok(after.flares < before.flares, 'FLR threw flares');
    assert.ok(after.rockets < before.rockets, 'RKT fired rockets');
    assert.ok(after.gun < before.gun, 'GUN fired');
    const counts = await page.evaluate(() => ['#gunCount', '#rktCount', '#flrCount', '#mslCount'].map(id => document.querySelector(id).textContent));
    assert.deepEqual(counts.slice(0, 3), [String(after.gun), String(after.rockets), String(after.flares)], 'the buttons carry the counts');
    assert.match(counts[3], /^\d+$/, 'MSL too');
    await shot('flight-after-firing');
  }

  // pause, a change of Graphics in flight (the level moves into the new range and every lever follows), the map
  await press('#bMenu');
  assert.ok(await shown('#menu') && await paused(), 'paused');
  await shot('pause');
  await press(named('#mnFoot', 'Settings'));
  const before = await quality();
  for (const other of ['High', 'Low']) {
    await press(named('#menu', other));
    assert.equal(await quality(), other.toLowerCase());
    const now = await picture();
    assert.ok(now.step >= now.min && now.step <= now.max, 'the level is inside the range of ' + other);
    assert.ok(other === 'High' ? now.max === now.top && now.min > 0 : now.min === now.max && now.min > 0 && now.max < now.top,
      'High is the top levels; Low is one level, the light picture, held');
    assert.equal(now.next, other === 'High' ? 'high' : 'low', 'the scenery the setting means');
    assert.equal(now.saysNextStart, now.next !== now.build, 'and the menu says so where it can only change at the next start');
    assert.deepEqual(now.set, now.wanted, 'the pixel ratio, the shadows and the smoothed edges are what the level says');
    await shot('settings-quality-' + other.toLowerCase());
  }
  await press(named('#menu', before[0].toUpperCase() + before.slice(1)));
  assert.equal(await quality(), before);
  await press(named('#mnFoot', 'Done'));
  await press(named('#menu', 'Map'));
  assert.ok(await shown('#mapov'), 'the map');
  await shot('map');
  await press('#mIn');
  await shot('map-zoomed');
  await press('#mClose');
  assert.ok(!(await shown('#mapov')));

  // rewind, seek, take over
  if (!(await shown('#menu'))) await press('#bMenu');
  await press(named('#menu', 'Rewind 30 s'));
  assert.equal(await mode(), 'replay');
  assert.ok(await shown('#replaybar'));
  await frames(6);
  await shot('replay');
  const track = await page.locator('#rpTrack').boundingBox();
  await page.mouse.click(track.x + track.width * 0.3, track.y + track.height / 2);
  await frames(4);
  await shot('replay-seek');
  await press('#rpTake');
  assert.equal(await mode(), 'flight');
  await frames(10);
  await shot('took-over');

  // and out
  await press('#bMenu');
  const quit = named('#mnFoot', 'Quit to title');
  await press(quit);
  await press(named('#mnFoot', 'Press again to quit'));
  assert.equal(await mode(), 'title');
  await shot('title-again');

  // the endless world: begin, look at a launch site on the map and fly there, lose a helicopter, take another, leave,
  // and go on where it stood; starting over asks first
  assert.equal(await page.locator('#tWorld').textContent(), 'The front');
  assert.ok(!await shown('#tWorldNew'));
  await press('#tWorld');
  assert.ok(await shown('#briefing'));
  await press('#brGo');
  assert.equal(await mode(), 'flight');
  await frames(4);
  await page.evaluate(() => {
    const { sim, map } = globalThis.ShahedHunter.game, { heli } = sim;
    Object.assign(heli, { landed: false, baseId: null, agl: 200, y: map.heightAt(heli.x, heli.z) + 200 });
  });
  await fly(30);
  await shot('world-raid');
  await press('#bMapTag');
  await frames(2);
  // Control suggests something: the bar leads to it, and Two can be told to come along there
  assert.match(await page.locator('#mAdvice').textContent(), /^Control suggests/);
  await shot('world-map-advice');
  await press('#mAdvice');
  await frames(2);
  assert.match(await page.locator('#mInfo .mi-note').textContent(), /^Control suggests it: /);
  assert.ok(!await shown('#mAdvice'));
  await press('#miWing');
  assert.equal(await page.evaluate(() => globalThis.ShahedHunter.game.sim.wing.order), 'stay');
  await press('#miX');
  const spotOf = (list, i) => page.evaluate(async ([list, i]) => {
    const { fit, worldToScreen } = await import('./js/model/map-model.js'), place = (await import('./js/model/places.js'))[list][i];
    const at = { x: 0, y: 0 };
    fit(globalThis.ShahedHunter.mapView(), innerWidth, innerHeight);      // (it keeps the zoom it was left with)
    worldToScreen(globalThis.ShahedHunter.mapView(), place.x, place.z, at);
    return at;
  }, [list, i]);
  const radar = await spotOf('RADARS', 1);
  await page.mouse.click(radar.x, radar.y);
  await frames(2);
  assert.equal(await page.locator('#mInfo h3').textContent(), 'South radar');
  assert.match(await page.locator('#mInfo .mi-note').textContent(), /^Without it the air defence of its area sees you late/);
  await shot('world-map-radar');
  const site = await spotOf('LAUNCH_SITES', 3);
  await page.mouse.click(site.x, site.y);
  await frames(2);
  assert.equal(await page.locator('#mInfo h3').textContent(), 'Nova Kakhovka');
  assert.match(await page.locator('#mInfo .mi').textContent(), /Launchers3 of 3/);
  await shot('world-map-site');
  await press('#miSteer');
  assert.ok(await page.evaluate(() => Boolean(globalThis.ShahedHunter.game.sim.heli.auto)), 'it flies there by itself');
  await page.evaluate(async () => {
    const { hurtHeli } = await import('./js/model/weapons.js');
    hurtHeli(globalThis.ShahedHunter.game.sim, 1000, 'samIr');
  });
  await wait(12);
  assert.equal(await mode(), 'debrief');
  await shot('world-lost');
  await press('#dbHeli');
  assert.equal(await mode(), 'flight');
  const stood = () => page.evaluate(() => { const { sim } = globalThis.ShahedHunter.game; return [sim.front.spares, sim.front.lost, sim.heli.alive, sim.heli.landed]; });
  assert.deepEqual(await stood(), [2, 1, true, true]);
  await fly(3);
  await frames(3);
  await press('#bMenu');
  await shot('world-pause');
  await press(named('#mnFoot', 'Quit to title'));
  await press(named('#mnFoot', 'Press again to quit'));
  assert.equal(await page.locator('#tWorld').textContent(), 'Continue');
  await shot('world-title');
  await press('#tWorldNew');
  assert.equal(await mode(), 'title', 'one press only asks');
  await press('#tWorld');
  assert.equal(await mode(), 'flight');
  assert.ok(await shown('#menu'), 'it stands still and says where things stand');
  assert.deepEqual(await stood(), [2, 1, true, true]);
  await press(named('#menu', 'Resume'));
  await frames(2);
  await press('#bMenu');
  await press(named('#mnFoot', 'Quit to title'));
  await press(named('#mnFoot', 'Press again to quit'));

  // a front falls while the player is on it, and is not to be flown on; then the war is won, and a new one begins
  const nearEnd = (n, over) => page.evaluate(async ([n, over]) => {
    const { ground } = globalThis.ShahedHunter.game.sim.front;
    ground.fronts[0].balance = n;
    if (over) ground.fronts[1].over = over;
    (await import('./js/model/ground/index.js')).stepWar(ground, 0.5, 'south');
  }, [n, over]);
  // (the flow's own clock, without the drawing: a hundred frames take a minute here)
  const frontEnds = async () => {
    await fly(1);
    await page.evaluate(async () => { const { updateFlow } = await import('./js/game/flow.js'); for (let i = 0; i < 100; i++) updateFlow(0.1); });
    await frames(1);
  };
  await press('#tWorld');
  await press(named('#menu', 'Resume'));
  await nearEnd(-105);
  await frontEnds();
  assert.equal(await mode(), 'debrief');
  assert.equal(await page.locator('#dbTitle').textContent(), 'The south has fallen');
  assert.ok(!await shown('#dbHeli') && !await shown('#dbAgain') && !await shown('#dbRewind'));
  await shot('front-fallen');
  await press('#dbMissions');
  assert.ok(!await shown('#tWorld') && await shown('#tWorldNew'));
  assert.match(await page.locator('#tFronts .seg.on').textContent(), /fallen/);
  await shot('title-fallen');
  await press('#tWorldNew');
  await press('#tWorldNew');
  await press('#brGo');
  assert.equal(await mode(), 'flight');
  assert.ok(await page.evaluate(() => globalThis.ShahedHunter.game.sim.front.ground.fronts.every(front => !front.over && front.balance === 0)), 'everything anew');
  await nearEnd(105, [0, 700]);
  await frontEnds();
  assert.equal(await page.locator('#dbTitle').textContent(), 'The war is won');
  await shot('war-won');
  await press('#dbMissions');
  assert.equal(await page.locator('#tWorld').textContent(), 'New war');
  await shot('title-won');
  await press('#tWorld');
  await press('#brGo');
  assert.ok(await page.evaluate(() => !globalThis.ShahedHunter.game.sim.front.ground.over), 'a new war');
  await frames(3);
  await press('#bMenu');
  await press(named('#mnFoot', 'Quit to title'));
  await press(named('#mnFoot', 'Press again to quit'));

  // the campaign: choose, fly, be done with the night, and the next evening remembers it
  // (no button leads there since the endless world has its place: the screens are kept working all the same)
  await page.evaluate(() => globalThis.ShahedHunter.emit('cmd:brief', 'campaign'));
  assert.ok(await shown('#campaign'));
  await shot('campaign-evening');
  await press(page.locator('#cmBody .pick:not(.on)').first());
  const chosen = await page.evaluate(() => globalThis.ShahedHunter.game.campaign.base);
  await press('#cmFly');
  assert.equal(await mode(), 'flight');
  assert.equal(await page.evaluate(() => globalThis.ShahedHunter.game.sim.heli.baseId), chosen, 'from the base that was chosen');
  await frames(6);
  const told = () => page.evaluate(() => {
    const { order, post } = globalThis.ShahedHunter.game.sim.wing;
    return [order, post && post.goal, document.querySelector('#bWingText').textContent];
  });
  assert.deepEqual(await told(), ['hunt', null, 'Two: hunt']);
  await press('#bWing');
  await frames(2);
  assert.deepEqual(await told(), ['stay', null, 'Two: stay']);
  await shot('campaign-night');
  // a contact on the map: a tap, "Fly to intercept", the map closes and the helicopter flies there by itself
  await page.evaluate(() => {
    const { game } = globalThis.ShahedHunter, { sim, map } = game, { heli } = sim;
    globalThis.onPad = JSON.stringify(heli);
    Object.assign(heli, { landed: false, baseId: null, agl: 200, y: map.heightAt(heli.x, heli.z) + 200, speed: 40 });
    game.input.cmd.length = 0;
  });
  await fly(4);
  await press('#bMapTag');
  await frames(2);
  const spot = await page.evaluate(async () => {
    const { worldToScreen } = await import('./js/model/map-model.js');
    const { game, mapView } = globalThis.ShahedHunter, at = { x: 0, y: 0 };
    const ent = game.sim.ents.find(one => one.alive && one.seen && one.cls === 'air');
    if (!ent) return null;
    worldToScreen(mapView(), ent.x, ent.z, at);
    return { ...at, id: ent.id };
  });
  assert.ok(spot, 'a drone is on the radar');
  await page.mouse.click(spot.x, spot.y);
  await frames(2);
  await shot('map-contact');
  await press('#miSteer');
  assert.ok(!(await shown('#mapov')), 'the map closes');
  assert.ok(!(await paused()) && !(await shown('#menu')), 'and the game goes on');
  const from = await page.evaluate(() => globalThis.ShahedHunter.game.sim.t);
  await fly(3);
  assert.ok(await page.evaluate(() => globalThis.ShahedHunter.game.sim.t) > from + 2);
  assert.equal(await page.evaluate(() => globalThis.ShahedHunter.game.sim.heli.auto.id), spot.id);
  await shot('autopilot');
  // the time button: four times as fast, eight times, normal
  const word = () => page.evaluate(() => document.querySelector('#bCtxText').textContent);
  await page.evaluate(() => {
    const { sim } = globalThis.ShahedHunter.game;
    sim.heli.x += 6000;                                          // clear of the base, whose Land button comes first
  });
  const speeds = [];
  for (let i = 0; i < 4; i++) {
    await frames(1);
    speeds.push([await page.evaluate(() => globalThis.ShahedHunter.game.fast), await word()]);
    if (i < 3) await press('#bCtx');
    if (i === 1) await shot('time-x8');
  }
  assert.deepEqual(speeds, [[0, 'Time ×4'], [4, 'Time ×8'], [8, 'Normal time'], [0, 'Time ×4']]);
  // a tap that comes just after a missile ended it does not start it again
  assert.deepEqual(await page.evaluate(() => {
    const { game } = globalThis.ShahedHunter;
    for (let i = 0; i < 4; i++) globalThis.ShahedHunter.frameOnce(0.5);       // (the game has eased in after the map)
    game.fast = 8;
    game.sim.heli.warn.missiles = 5;
    globalThis.ShahedHunter.frameOnce(0.02);
    document.querySelector('#bCtx').click();
    return game.fast;
  }), 0);
  // dry tanks in a field: the fuel truck comes, fills it up, and the night goes on
  await page.evaluate(async () => {
    const { place } = await import('./js/model/geo.js');
    const { game } = globalThis.ShahedHunter, { heli: h } = game.sim, at = place(47.02, 31.75);
    Object.assign(h, { x: at.x, z: at.z, y: game.map.heightAt(at.x, at.z) + 2.1, agl: 0, speed: 0, vs: 0, pitch: 0, roll: 0, landed: true, landing: null, auto: null, baseId: null, fuelL: 0, engineOut: true, dryT: 0 });
    globalThis.untilTruck = stage => {
      const { sim } = game;
      for (let i = 0; i < 6000 && !(sim.tanker && stage(sim.tanker)); i++) { sim.ents.length = 0; sim.shots.length = 0; globalThis.ShahedHunter.stepGame(1 / 30); }
    };
    globalThis.untilTruck(tanker => tanker.gotL > 200);
  });
  await frames(3);
  assert.equal(await word(), 'Time ×4', 'nothing to do but wait: time may run fast');
  await shot('fuel-truck');
  await page.evaluate(() => globalThis.untilTruck(tanker => tanker.ready));
  await frames(2);
  assert.deepEqual(await page.evaluate(() => {
    const { sim } = globalThis.ShahedHunter.game;
    return [sim.mission.result, sim.heli.alive, sim.heli.engineOut, sim.heli.fuelL > 500];
  }), ['', true, false, true]);
  await page.evaluate(() => {
    const { sim } = globalThis.ShahedHunter.game;
    Object.assign(sim.heli, JSON.parse(globalThis.onPad));       // home again: the night ends on the ground
    sim.assets[0].hp = 1;
    sim.mission.spawnIndex = sim.mission.night.groups.length;
    sim.ents.length = 0;
    sim.firstShotT = sim.t;
  });
  await wait(6.7);
  assert.equal(await mode(), 'debrief');
  await shot('campaign-debrief');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('shahedhunter.campaign.v1')).night), 2, 'the night is in the save already');
  await press('#dbMissions');
  assert.ok(await shown('#campaign'));
  const now = await page.evaluate(() => globalThis.ShahedHunter.game.campaign);
  assert.equal(now.night, 2);
  assert.equal(now.places['odesa-port'], 1, 'what was hit stays hit');
  await shot('campaign-next-evening');
  // a helicopter that is lost stays lost, also by way of Restart before the debrief is up
  await press('#cmFly');
  await frames(4);
  await page.evaluate(async () => {
    const { hurtHeli } = await import('./js/model/weapons.js');
    hurtHeli(globalThis.ShahedHunter.game.sim, 1000, 'blast');
  });
  await frames(6);
  assert.equal(await mode(), 'flight');
  await press('#bMenu');
  await press(named('#menu', 'Restart'));
  assert.ok(await shown('#campaign'), 'to the next evening');
  const after = await page.evaluate(() => globalThis.ShahedHunter.game.campaign);
  assert.deepEqual([after.night, after.helis], [3, 2]);
  await press('#cmBack');
  assert.equal(await mode(), 'title');
} finally {
  await game.close();
}
assert.deepEqual(game.problems, [], 'the page logged no error and no warning');
console.log(`walked every screen: ${shots} pictures, no error`);
