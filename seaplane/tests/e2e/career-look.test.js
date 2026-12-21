// The aircraft's look in the running game (sim.aircraft.setLook, ARCHITECTURE 4.5) and what the work mode
// makes of it: the default look is the model exactly as built (and comes back to the last bit); the Sea Eagle is
// a model of its own on the same floats' waterline, in factory colours of its own (steel blue over white), and the
// Beaver comes back from it to the last bit; paints are bought in the hangar, worn by whichever
// aircraft is flown (laid out for it) and saved; free flight and the missions fly the standard aircraft in its original paint.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';
import { PLANES } from '../../js/features/career/hangar-config.js';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const SETTLE_S = 2.5;
const BEAVER_LOOK = { model: 'beaver', span: 1, length: 1, paint: null };
const SEA_EAGLE_LOOK = { model: 'seaeagle', span: 1, length: 1, paint: null };
const PAINT_IDS = ['classic', 'ocean', 'forest', 'sun', 'night'];
const PAINT_USD = 300;
/** The colours as modelNow lists them: 'rrggbb', sorted, each once. */
const hexes = colors => [...new Set(colors.map(color => color.toString(16).padStart(6, '0')))].sort();

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP });
  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(7));
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/**
 * The model as it is drawn: scale, offset, its box in the aircraft's own frame, and the colours it wears. The box is
 * the airframe's: the light glows (sprites) are left out, as the strobes' flash and shrink with the frame clock.
 */
function modelNow() {
  /* global plane, MO, THREE */
  const sim = window.SeaplaneSim;
  const model = plane.model;
  const root = plane.root;
  // measured with the aircraft at the origin, level: the box is then in the aircraft's own frame
  const position = root.position.clone();
  const quaternion = root.quaternion.clone();
  root.position.set(0, 0, 0);
  root.quaternion.set(0, 0, 0, 1);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const part of model.children) if (!part.isSprite) box.expandByObject(part);
  root.position.copy(position);
  root.quaternion.copy(quaternion);
  root.updateMatrixWorld(true);
  const fuselage = model.children.find(child => child.isMesh && child.geometry.attributes.win);
  const colors = fuselage.geometry.attributes.color;
  const hex = i => new THREE.Color(colors.getX(i), colors.getY(i), colors.getZ(i)).convertLinearToSRGB().getHexString();
  const seen = new Set();
  for (let i = 0; i < colors.count; i++) seen.add(hex(i));
  return {
    look: sim.aircraft.look(),
    scale: model.scale.toArray(),
    offset: [model.position.x - MO.x, model.position.y - MO.y, model.position.z - MO.z],
    spanM: box.max.x - box.min.x,
    lengthM: box.max.z - box.min.z,
    keelY: box.min.y,
    fuselageColors: [...seen].sort(),
    hangar: sim.service('career').hangar(),
    money: sim.service('career').money(),
  };
}

/** What the renderer is handed for the aircraft: all vertex and material colours and the model's matrix, as text. */
function drawnState() {
  const colors = [];
  let colorWrites = 0;
  const seen = new Set();
  plane.model.traverse(object => {
    if (!object.isMesh) return;
    const attribute = object.geometry.attributes.color;
    if (attribute && !seen.has(attribute)) {
      seen.add(attribute);
      colorWrites += attribute.version;
      colors.push(Array.from(new Uint32Array(attribute.array.buffer.slice(0))).join(','));
    }
    if (object.material.color) colors.push(object.material.color.toArray().join(','));
  });
  plane.model.updateMatrix();
  return { colors: colors.join('|'), colorWrites, matrix: plane.model.matrix.elements.join(',') };
}

/** Holds the camera off the aircraft's left bow, looking at it (the chase camera sees it from behind only). */
function lookAtAircraft([aheadM, sideM, upM]) {
  /* global camera */
  const p = window.SeaplaneSim.plane;
  const heading = (p.heading * Math.PI) / 180;
  const ahead = [Math.sin(heading), -Math.cos(heading)];
  const side = [Math.cos(heading), Math.sin(heading)];
  window.__camHold = true;
  camera.position.set(p.pos.x + ahead[0] * aheadM + side[0] * sideM, p.pos.y + upM, p.pos.z + ahead[1] * aheadM + side[1] * sideM);
  camera.up.set(0, 1, 0);
  camera.lookAt(p.pos.x + side[0] * sideM * 0.35, p.pos.y + 1, p.pos.z + side[1] * sideM * 0.35);
}

function openHangar() {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('career');
  else sim.ui.selectMenuTab('career');
  document.querySelector('.wk-switch [data-view="hangar"]').click();
  return {
    order: [...document.querySelectorAll('.work .wk-list-title')].map(node => node.textContent),
    chips: [...document.querySelectorAll('.wk-paint')].map(chip => ({
      id: chip.dataset.item, text: chip.innerText.replace(/\s+/g, ' '), disabled: chip.disabled,
    })),
  };
}

async function screenshotBoth(name) {
  await game.screenshot(path.join(ARTIFACTS, `${name}-desktop.png`));
  await game.setSize('phone');
  await game.screenshot(path.join(ARTIFACTS, `${name}-phone.png`));
  await game.setSize(DESKTOP);
}

/* ---------- the tests ---------- */

let standard;
let untouched;
test('the default look is the model as it was built: scale 1, where it was, the original paint', async () => {
  standard = await game.evaluate(modelNow);
  assert.deepEqual(standard.look, BEAVER_LOOK);
  assert.deepEqual(standard.scale, [1, 1, 1]);
  assert.deepEqual(standard.offset, [0, 0, 0]);
  assert.deepEqual(standard.fuselageColors, ['1a283a', '9e1b1d', 'b2b6b8', 'd29a32', 'dcdeda'], 'navy, red, belly, gold, white');
  assert.ok(standard.spanM > 14.5 && standard.spanM < 15.2, `span ${standard.spanM} m`);
  game.assertNoErrors();
});

test('a look and back: the standard aircraft is exactly what it was, to the last bit', async () => {
  // (two frames of the same state are not the same bytes here: the clouds drift in real time. So what goes to the
  // GPU is compared instead: every vertex colour, every material colour and the model's matrix.)
  untouched = await game.evaluate(drawnState);
  assert.equal(untouched.colorWrites, 0, 'the default look has written no colour at all');
  const changed = await game.evaluate(() => window.SeaplaneSim.aircraft.setLook({ span: 1.16, length: 1.3, paint: { body: 0xe2b02a, accent: 0x1b1c1f } }));
  assert.deepEqual(changed, { model: 'beaver', span: 1.16, length: 1.3, paint: { body: 0xe2b02a, accent: 0x1b1c1f } });
  const painted = await game.evaluate(drawnState);
  assert.notEqual(painted.colors, untouched.colors, 'the paint shows');
  assert.notEqual(painted.matrix, untouched.matrix, 'the proportions show');
  await game.evaluate(() => window.SeaplaneSim.aircraft.setLook(null));
  const back = await game.evaluate(drawnState);
  assert.equal(back.colors, untouched.colors, 'every colour as it was built');
  assert.equal(back.matrix, untouched.matrix, 'the model where and as big as it was');
  assert.deepEqual(await game.evaluate(modelNow), standard);
  game.assertNoErrors();
});

test('the Sea Eagle is a model of its own: a 19.8 m wing, two propellers, its floats on the same waterline', async () => {
  await game.evaluate(() => window.SeaplaneSim.service('career').earn(20000, 'test'));
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').buy('seaeagle')), null);
  const seaEagle = await game.evaluate(modelNow);
  assert.deepEqual(seaEagle.look, SEA_EAGLE_LOOK);
  assert.deepEqual(seaEagle.scale, [1, 1, 1], 'at its own size, not a stretched Beaver');
  assert.ok(seaEagle.spanM > 19.6 && seaEagle.spanM < 20.1, `span ${seaEagle.spanM} m`);
  assert.ok(seaEagle.lengthM > standard.lengthM * 1.4 && seaEagle.lengthM < 17.5, `length ${seaEagle.lengthM} m`);
  assert.ok(Math.abs(seaEagle.keelY - standard.keelY) < 0.01, `the keel is where the Beaver's is: ${seaEagle.keelY} against ${standard.keelY}`);
  assert.deepEqual(seaEagle.fuselageColors, hexes(Object.values(PLANES.seaeagle.factory.colors)),
    'its factory colours, as the hangar names and shows them: white, steel blue, the light line, the dark radome');
  // the parts of a paint scheme are found on it by those colours: all four, on the fuselage, wing, tail and nacelles
  const found = await game.evaluate(() => {
    /* global aircraftPaintwork */
    const count = [0, 0, 0, 0];
    for (const entry of aircraftPaintwork.geometries) for (const part of entry.parts) if (part >= 0) count[part]++;
    for (const entry of aircraftPaintwork.materials) count[entry.part]++;
    return { count, basePaint: plane.model.userData.basePaint };
  });
  assert.deepEqual(found.basePaint, PLANES.seaeagle.factory.colors, 'the model is built in the colours the hangar shows');
  assert.ok(found.count.every(n => n > 0), `every part of a scheme is found: ${found.count}`);
  const repainted = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.aircraft.setLook({ model: 'seaeagle', paint: { accent: 0x24573b } });
    return sim.aircraft.look();
  });
  assert.deepEqual(repainted.paint, { accent: 0x24573b });
  const factory = PLANES.seaeagle.factory.colors;
  assert.deepEqual((await game.evaluate(modelNow)).fuselageColors, hexes([factory.body, 0x24573b, factory.trim, factory.nose]),
    'another accent takes the steel blue\'s place only');
  await game.evaluate(() => window.SeaplaneSim.aircraft.setLook({ model: 'seaeagle' }));
  assert.deepEqual((await game.evaluate(modelNow)).fuselageColors, seaEagle.fuselageColors, 'and back to the factory colours');
  const parts = await game.evaluate(() => ({
    id: plane.id, props: plane.props.length, discs: plane.discs.length, strobes: plane.strobes.length,
    surfaces: [plane.sFL, plane.sFR, plane.sAL, plane.sAR, plane.elevP, plane.rudP].every(part => part && part.isObject3D),
    shown: plane.root.children.filter(child => child === plane.model).length, airframe: window.SeaplaneSim.aircraft.airframe,
    shape: window.SeaplaneSim.aircraft.shape().id,
  }));
  assert.deepEqual(parts, { id: 'seaeagle', props: 2, discs: 2, strobes: 2, surfaces: true, shown: 1, airframe: 'seaeagle', shape: 'seaeagle' });

  // both propellers turn, the flaps and the rudder move with the controls
  const moved = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const turn = () => plane.props.map(prop => prop.rotation.z);
    const before = { props: turn(), flap: plane.sFL.rotation.x, rudder: plane.rudP.rotation.y };
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 1, throttle: 0.4, flaps: 2 });
    sim.debug.advance(3);
    await sim.debug.renderFrames(2);
    const after = { props: turn(), flap: plane.sFL.rotation.x, rudder: plane.rudP.rotation.y };
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
    return { props: after.props.map((angle, i) => angle !== before.props[i]), flap: after.flap !== before.flap, rudder: after.rudder !== before.rudder };
  });
  assert.deepEqual(moved, { props: [true, true], flap: true, rudder: true });

  // side by side for the screenshot: a copy of the Beaver's model, 19 m to the left
  await game.evaluate(() => {
    /* global AIRCRAFT_MODELS */
    const sim = window.SeaplaneSim;
    const beaver = new THREE.Group();
    beaver.position.copy(plane.root.position);
    beaver.quaternion.copy(plane.root.quaternion);
    beaver.add(AIRCRAFT_MODELS.beaver.model.clone());
    const heading = (sim.plane.heading * Math.PI) / 180;
    beaver.position.x -= Math.cos(heading) * 19;
    beaver.position.z -= Math.sin(heading) * 19;
    sim.world.scene.add(beaver);
    window.__beaver = beaver;
  });
  await game.evaluate(lookAtAircraft, [20, -9.5, 13]);
  await screenshotBoth('career-sea-eagle-beside-beaver');
  await game.evaluate(() => {
    window.SeaplaneSim.world.scene.remove(window.__beaver);
  });

  // a water reset restores the standard aircraft; the work mode puts its own back at once
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: window.SeaplaneSim.world.home.x, z: window.SeaplaneSim.world.home.z, headingDeg: window.SeaplaneSim.world.home.heading * 180 / Math.PI }));
  await game.advance(SETTLE_S);
  assert.deepEqual((await game.evaluate(modelNow)).look, SEA_EAGLE_LOOK);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').fly('beaver')), null);
  assert.deepEqual(await game.evaluate(modelNow).then(now => now.look), BEAVER_LOOK, 'Fly changes back to the Beaver');
  // ... which is the model it was, to the last bit: nothing of the Sea Eagle's stay is left on it
  const back = await game.evaluate(drawnState);
  assert.equal(back.colors, untouched.colors, 'every colour as it was built');
  assert.equal(back.matrix, untouched.matrix, 'the model where and as big as it was');
  const beaver = await game.evaluate(modelNow);
  const drawn = now => [now.look, now.scale, now.offset, now.spanM, now.lengthM, now.keelY, now.fuselageColors];
  assert.deepEqual(drawn(beaver), drawn(standard));
  game.assertNoErrors();
});

test('the hangar: the aircraft owned first, then those to buy, the upgrades, then the paints as chips', async () => {
  const hangar = await game.evaluate(openHangar);
  assert.deepEqual(hangar.order, ['Your aircraft · 2 of 5', 'Buy an aircraft', 'Upgrades', 'Paint']);
  assert.deepEqual(hangar.chips.map(chip => chip.id), PAINT_IDS);
  assert.match(hangar.chips[0].text, /^Red & white On$/i);
  assert.equal(hangar.chips[0].disabled, true, 'the paint worn is not a button');
  for (const chip of hangar.chips.slice(1)) {
    assert.match(chip.text, /\$300$/, chip.text);
    assert.equal(chip.disabled, false);
  }
  const fits = await game.evaluate(() => {
    const pane = document.querySelector('.work');
    const seaEagle = document.querySelector('.wk-fleet[data-type="seaeagle"]').getBoundingClientRect();
    return { overflowX: pane.scrollWidth > pane.clientWidth + 1, seaEagleBottom: seaEagle.bottom, viewport: window.innerHeight };
  });
  assert.equal(fits.overflowX, false);
  await screenshotBoth('career-hangar-paint');
  // the paints are at the foot of the hangar: scroll to them for a second pair
  for (const size of [DESKTOP, 'phone']) {
    await game.setSize(size);
    await game.evaluate(() => document.querySelector('.wk-paints').scrollIntoView({ block: 'end' }));
    await game.screenshot(path.join(ARTIFACTS, `career-hangar-paint-chips-${size === DESKTOP ? 'desktop' : 'phone'}.png`));
  }
  await game.setSize(DESKTOP);
  await game.evaluate(() => document.querySelector('.wk-head').scrollIntoView({ block: 'start' }));

  await game.setSize('phone');
  const phone = await game.evaluate(() => {
    const bottom = selector => document.querySelector(selector).getBoundingClientRect().bottom;
    const pane = document.querySelector('.work').parentElement.getBoundingClientRect();
    const buttons = document.getElementById('b-resume').getBoundingClientRect();
    const upgrades = [...document.querySelectorAll('.work .wk-list-title')].find(node => node.textContent === 'Upgrades');
    return {
      seaEagle: bottom('.wk-fleet[data-type="seaeagle"]'), buySeaEagle: bottom('.wk-card[data-item="seaeagle"]'),
      upgrades: upgrades.getBoundingClientRect().bottom, fold: Math.min(pane.bottom, buttons.top),
    };
  });
  await game.setSize(DESKTOP);
  assert.ok(phone.seaEagle <= phone.fold, `on a phone the Sea Eagle owned shows without scrolling: ${JSON.stringify(phone)}`);
  assert.ok(phone.buySeaEagle <= phone.fold + 1, `and the aircraft to buy: ${JSON.stringify(phone)}`);
  assert.ok(phone.upgrades <= phone.fold + 1, `the upgrades begin above the fold: ${JSON.stringify(phone)}`);
  game.assertNoErrors();
});

test('a paint is bought with a press, put on at once and worn by whichever aircraft is flown', async () => {
  const before = await game.evaluate(modelNow);
  await game.evaluate(() => document.querySelector('.wk-paint[data-item="sun"]').click());
  const chips = (await game.evaluate(openHangar)).chips;
  assert.match(chips.find(chip => chip.id === 'sun').text, /^Bush yellow On$/i);
  assert.match(chips.find(chip => chip.id === 'classic').text, /^Red & white Owned$/i);
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  const sun = await game.evaluate(modelNow);
  assert.equal(sun.money, before.money - PAINT_USD);
  assert.deepEqual([sun.hangar.paint, sun.hangar.paints], ['sun', ['classic', 'sun']]);
  assert.deepEqual(sun.look.paint, { body: 0xe2b02a, accent: 0x1b1c1f, trim: 0xf2f0ea, nose: 0x1b1c1f });
  assert.deepEqual(sun.fuselageColors, ['1b1c1f', 'b2b6b8', 'e2b02a', 'f2f0ea'], 'black, belly, yellow, the pale line');
  assert.deepEqual(sun.scale, [1, 1, 1], 'a paint changes no proportion');

  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').fly('seaeagle')), null);
  const seaEagle = await game.evaluate(modelNow);
  const sunOnSeaEagle = { body: 0xe2b02a, accent: 0xe2b02a, trim: 0x1b1c1f, nose: 0x1b1c1f };
  assert.deepEqual(seaEagle.look, Object.assign({}, SEA_EAGLE_LOOK, { paint: sunOnSeaEagle }), 'the Sea Eagle wears it too, laid out for it');
  assert.deepEqual(seaEagle.fuselageColors, ['1b1c1f', 'e2b02a'], 'yellow all over, a black line and radome');
  const named = (await game.evaluate(openHangar)).chips;
  assert.match(named.find(chip => chip.id === 'classic').text, /^Steel blue & white Owned$/i, 'the factory chip names the Sea Eagle\'s colours');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());

  // every scheme, for the screenshots; the ones owned change for nothing
  for (const id of PAINT_IDS) {
    const result = await game.evaluate(paint => {
      const career = window.SeaplaneSim.service('career');
      return career.hangar().paints.includes(paint) ? career.paint(paint) : career.buy(paint);
    }, id);
    assert.ok(result === null || result === 'on', `${id}: ${result}`);
    await game.evaluate(lookAtAircraft, [19, -10, 4]);
    await game.screenshot(path.join(ARTIFACTS, `career-paint-${id}-desktop.png`));
  }
  await game.setSize('phone');
  await game.screenshot(path.join(ARTIFACTS, 'career-paint-night-phone.png'));
  await game.setSize(DESKTOP);
  const all = await game.evaluate(modelNow);
  assert.equal(all.money, before.money - PAINT_USD * 4);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').paint('pink')), 'unknown');
  await game.evaluate(() => {
    window.__camHold = false;
  });
  game.assertNoErrors();
});

test('the paint and the aircraft are saved; free flight flies the standard aircraft in its original paint', async () => {
  await game.evaluate(() => window.SeaplaneSim.service('career').paint('forest'));
  await game.reload();
  const forestSeaEagle = Object.assign({}, SEA_EAGLE_LOOK, { paint: { body: 0xe4dcc2, accent: 0x24573b, trim: 0xc9a24a, nose: 0x1c3024 } });
  assert.deepEqual((await game.evaluate(modelNow)).look, forestSeaEagle, 'behind the menu: the aircraft flown, in its paint');
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
  const resumed = await game.evaluate(modelNow);
  assert.equal(resumed.hangar.paint, 'forest');
  assert.equal(resumed.hangar.plane, 'seaeagle');
  assert.deepEqual(resumed.look, forestSeaEagle);
  assert.deepEqual(resumed.fuselageColors, ['1c3024', '24573b', 'c9a24a', 'e4dcc2'], 'green over cream, the gold line, a dark radome');

  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  await game.advance(1);
  const free = await game.evaluate(modelNow);
  assert.deepEqual([free.look, free.scale, free.offset, free.fuselageColors], [standard.look, standard.scale, standard.offset, standard.fuselageColors]);
  assert.ok(Math.abs(free.keelY - standard.keelY) < 1e-9 && Math.abs(free.spanM - standard.spanM) < 1e-9);
  game.assertNoErrors();
});
