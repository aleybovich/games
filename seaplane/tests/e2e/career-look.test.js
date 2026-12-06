// The aircraft's look in the running game (sim.aircraft.setLook, ARCHITECTURE 4.5) and what the work mode
// makes of it: the default look is the model exactly as built (and comes back to the last bit); the Otter is
// drawn wider and longer on the same floats' waterline; paints are bought in the hangar, worn by whichever
// aircraft is flown and saved; free flight and the missions fly the standard aircraft in its original paint.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
const SETTLE_S = 2.5;
const OTTER_LOOK = { span: 1.16, length: 1.3 };
const PAINT_IDS = ['classic', 'ocean', 'forest', 'sun', 'night'];
const PAINT_USD = 300;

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
test('the default look is the model as it was built: scale 1, where it was, the original paint', async () => {
  standard = await game.evaluate(modelNow);
  assert.deepEqual(standard.look, { span: 1, length: 1, paint: null });
  assert.deepEqual(standard.scale, [1, 1, 1]);
  assert.deepEqual(standard.offset, [0, 0, 0]);
  assert.deepEqual(standard.fuselageColors, ['1a283a', '9e1b1d', 'b2b6b8', 'd29a32', 'dcdeda'], 'navy, red, belly, gold, white');
  assert.ok(standard.spanM > 14.5 && standard.spanM < 15.2, `span ${standard.spanM} m`);
  game.assertNoErrors();
});

test('a look and back: the standard aircraft is exactly what it was, to the last bit', async () => {
  // (two frames of the same state are not the same bytes here: the clouds drift in real time. So what goes to the
  // GPU is compared instead: every vertex colour, every material colour and the model's matrix.)
  const untouched = await game.evaluate(drawnState);
  assert.equal(untouched.colorWrites, 0, 'the default look has written no colour at all');
  const changed = await game.evaluate(() => window.SeaplaneSim.aircraft.setLook({ span: 1.16, length: 1.3, paint: { body: 0xe2b02a, accent: 0x1b1c1f } }));
  assert.deepEqual(changed, { span: 1.16, length: 1.3, paint: { body: 0xe2b02a, accent: 0x1b1c1f } });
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

test('the Otter is drawn wider and longer, its floats on the same waterline', async () => {
  await game.evaluate(() => window.SeaplaneSim.service('career').earn(20000, 'test'));
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').buy('otter')), null);
  const otter = await game.evaluate(modelNow);
  assert.deepEqual(otter.look, { span: OTTER_LOOK.span, length: OTTER_LOOK.length, paint: null });
  assert.ok(Math.abs(otter.spanM / standard.spanM - OTTER_LOOK.span) < 0.01, `span ${otter.spanM} m`);
  assert.ok(Math.abs(otter.lengthM / standard.lengthM - OTTER_LOOK.length) < 0.01, `length ${otter.lengthM} m`);
  assert.ok(Math.abs(otter.keelY - standard.keelY) < 0.01, `the keel stays where it was: ${otter.keelY} against ${standard.keelY}`);
  assert.deepEqual(otter.fuselageColors, standard.fuselageColors, 'the same paint');

  // side by side for the screenshot: a copy of the model as the Beaver wears it, 19 m to the left
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const beaver = plane.root.clone();
    beaver.children[0].scale.set(1, 1, 1);
    beaver.children[0].position.copy(MO);
    const heading = (sim.plane.heading * Math.PI) / 180;
    beaver.position.x -= Math.cos(heading) * 19;
    beaver.position.z -= Math.sin(heading) * 19;
    sim.world.scene.add(beaver);
    window.__beaver = beaver;
  });
  await game.evaluate(lookAtAircraft, [20, -9.5, 13]);
  await screenshotBoth('career-otter-beside-beaver');
  await game.evaluate(() => {
    window.SeaplaneSim.world.scene.remove(window.__beaver);
  });

  // a water reset restores the standard aircraft; the work mode puts its own back at once
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: window.SeaplaneSim.world.home.x, z: window.SeaplaneSim.world.home.z, headingDeg: window.SeaplaneSim.world.home.heading * 180 / Math.PI }));
  await game.advance(SETTLE_S);
  assert.deepEqual((await game.evaluate(modelNow)).look.span, OTTER_LOOK.span);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').fly('beaver')), null);
  assert.deepEqual(await game.evaluate(modelNow).then(now => now.look), { span: 1, length: 1, paint: null }, 'Fly changes back to the Beaver');
  game.assertNoErrors();
});

test('the hangar: aircraft first, then the upgrades, then the paints as chips', async () => {
  const hangar = await game.evaluate(openHangar);
  assert.deepEqual(hangar.order, ['Aircraft', 'Upgrades', 'Paint']);
  assert.deepEqual(hangar.chips.map(chip => chip.id), PAINT_IDS);
  assert.match(hangar.chips[0].text, /^Red & white On$/i);
  assert.equal(hangar.chips[0].disabled, true, 'the paint worn is not a button');
  for (const chip of hangar.chips.slice(1)) {
    assert.match(chip.text, /\$300$/, chip.text);
    assert.equal(chip.disabled, false);
  }
  const fits = await game.evaluate(() => {
    const pane = document.querySelector('.work');
    const otter = document.querySelector('.wk-card[data-item="otter"]').getBoundingClientRect();
    return { overflowX: pane.scrollWidth > pane.clientWidth + 1, otterBottom: otter.bottom, viewport: window.innerHeight };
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
    const bottom = id => document.querySelector('.wk-card[data-item="' + id + '"]').getBoundingClientRect().bottom;
    const pane = document.querySelector('.work').parentElement.getBoundingClientRect();
    const buttons = document.getElementById('b-resume').getBoundingClientRect();
    return { otter: bottom('otter'), pod: bottom('pod'), fold: Math.min(pane.bottom, buttons.top) };
  });
  await game.setSize(DESKTOP);
  assert.ok(phone.otter <= phone.fold, `on a phone the Otter shows without scrolling: ${JSON.stringify(phone)}`);
  assert.ok(phone.pod <= phone.fold + 1, `and the first upgrades: ${JSON.stringify(phone)}`);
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

  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('career').fly('otter')), null);
  const otter = await game.evaluate(modelNow);
  assert.deepEqual(otter.look, { span: OTTER_LOOK.span, length: OTTER_LOOK.length, paint: sun.look.paint }, 'the Otter wears it too');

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
  assert.deepEqual((await game.evaluate(modelNow)).look, { span: 1, length: 1, paint: null }, 'behind the menu: the standard aircraft');
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
  const resumed = await game.evaluate(modelNow);
  assert.equal(resumed.hangar.paint, 'forest');
  assert.equal(resumed.hangar.plane, 'otter');
  assert.deepEqual(resumed.look, { span: OTTER_LOOK.span, length: OTTER_LOOK.length, paint: { body: 0xe4dcc2, accent: 0x24573b, trim: 0xc9a24a, nose: 0x1c3024 } });

  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  await game.advance(1);
  const free = await game.evaluate(modelNow);
  assert.deepEqual([free.look, free.scale, free.offset, free.fuselageColors], [standard.look, standard.scale, standard.offset, standard.fuselageColors]);
  assert.ok(Math.abs(free.keelY - standard.keelY) < 1e-9 && Math.abs(free.spanM - standard.spanM) < 1e-9);
  game.assertNoErrors();
});
