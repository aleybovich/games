// The Text size setting (ARCHITECTURE 4.8): Small / Medium in Settings, saved, Medium adds 2 px to every UI font
// size (CSS through --tx on <html>, canvas text through sim.ui.textPx and the map view's fontPx), and at Medium on a
// phone in landscape the HUD, the work HUD and the pay slip stay clear of each other and of the controls.
// Also the target text: the navigation yellow with a dark halo, on a plate where it floats over the scene.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
/** CSS pixels Medium adds to every font size. */
const MEDIUM_EXTRA_PX = 2;
/** Longer than the time the aircraft has to sit at a berth before BOARD / UNLOAD (career BERTH_DWELL_S). */
const SETTLE_S = 2.5;

let game;
before(async () => {
  game = await launchGame({ size: 'phone', touch: true, storage: { 'ff.set.fuel': '"real"' } });
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** Computed font sizes (px) of text across the menu and the HUD; hidden elements are measured all the same. */
function fontSizes() {
  const selectors = [
    '.brand', '.tab', '.seg button', '#settings .lab', '.help', '.mis .h', '.mis .p', '.go',
    '.inst .lbl', '.inst .val', '.inst .sub', '.obj .t', '.obj .s', '.thr .rd .lbl', '.thr .rd .v',
    '#h-rpm', '.trim-v', '.big b', '#warn', '.wk-slip', '.toast', '.marker .k', '.btn', '.stats', '.tag',
  ];
  const out = {};
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el) out[selector] = parseFloat(getComputedStyle(el).fontSize);
  }
  return out;
}

function clickTextSize(label) {
  const row = document.querySelector('#settings [data-setting="textSize"]');
  [...row.querySelectorAll('.seg button')].find(button => button.textContent === label).click();
}

function textSizeState() {
  const sim = window.SeaplaneSim;
  const row = document.querySelector('#settings [data-setting="textSize"]');
  return {
    value: sim.ui.getSetting('textSize'),
    size: sim.ui.textSize(),
    stored: localStorage.getItem('ff.set.textSize'),
    attr: document.documentElement.dataset.textSize,
    step: getComputedStyle(document.documentElement).getPropertyValue('--tx').trim(),
    label: row.querySelector('.lab').textContent,
    buttons: [...row.querySelectorAll('.seg button')].map(button => button.textContent + ':' + button.getAttribute('aria-pressed')),
    order: [...document.querySelectorAll('#settings .setting')].map(r => r.dataset.setting).slice(0, 4),
    textPx: sim.ui.textPx(10),
  };
}

/**
 * Rectangles of the HUD's parts and of the controls nothing may cover (the stick zone is left out: the top bar,
 * and the pay slip sit over it by design), and any HUD text that is cut off.
 */
function measureHud() {
  const rect = el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const shown = el => el && !el.hidden && !el.closest('[hidden]') && el.getClientRects().length > 0;
  const selectors = {
    instruments: '.tl-row', leftSlot: '#slot-left', toast: '#toast.on', topCenter: '#slot-top-center', objective: '#obj',
    buttons: '.tr', navMap: '#nav', throttle: '#thr', power: '.thr .rd', bottomLeft: '#slot-bottom-left',
    action: '#b-act', flaps: '#b-flaps', slip: '.wk-slip',
  };
  const boxes = {};
  for (const [name, selector] of Object.entries(selectors)) {
    const el = document.querySelector(selector);
    if (shown(el)) {
      const box = rect(el);
      if (box.width > 0 && box.height > 0) boxes[name] = box;
    }
  }
  // text that spills out of its box (an instrument, chip, button or panel) or off the screen
  const BOX = '.inst, .chip, .btn, .obj, .wk-slip, .toast';
  const clipped = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!node.textContent.trim() || !el.closest('#hud, .wk-slip') || el.closest('#nav') || !shown(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    if (!text.width) continue;
    const box = el.closest(BOX);
    const room = box ? box.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    if (text.left < room.left - 0.5 || text.right > room.right + 0.5 || text.top < Math.max(0, room.top) - 0.5 || text.bottom > Math.min(innerHeight, room.bottom) + 0.5) {
      clipped.push(`"${node.textContent.trim()}" in ${box ? box.className : 'the screen'}`
        + ` (text ${Math.round(text.left)}..${Math.round(text.right)}, box ${Math.round(room.left)}..${Math.round(room.right)}: ${box ? box.innerText.replace(/\n/g, ' / ') : ''})`);
    }
  }
  return { boxes, clipped, view: { width: innerWidth, height: innerHeight } };
}

function overlaps(a, b) {
  return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
}

/** On a phone held sideways the toast stands over the left slot for the seconds it shows (css/base.css). */
const OVER_BY_DESIGN = new Set(['leftSlot+toast']);

function assertHudClear(layout, label, needed) {
  for (const name of needed) assert.ok(layout.boxes[name], `${label}: ${name} is on screen for the check`);
  const names = Object.keys(layout.boxes);
  for (const name of names) {
    const box = layout.boxes[name];
    assert.ok(box.left >= -0.5 && box.top >= -0.5 && box.right <= layout.view.width + 0.5 && box.bottom <= layout.view.height + 0.5,
      `${label}: ${name} is inside the screen (${JSON.stringify(box)})`);
    for (const other of names) {
      if (other <= name) continue;
      if (layout.view.height <= 430 && OVER_BY_DESIGN.has(`${name}+${other}`)) continue;
      assert.ok(!overlaps(box, layout.boxes[other]), `${label}: ${name} overlaps ${other}`);
    }
  }
  assert.deepEqual(layout.clipped, [], `${label}: no text is cut off`);
}

/* ---------- the tests ---------- */

test('Text size is a setting after Sound: Small by default, which is the original look', async () => {
  const state = await game.evaluate(textSizeState);
  assert.deepEqual(state.order, ['controls', 'graphics', 'sound', 'textSize']);
  assert.equal(state.label, 'Text size');
  assert.deepEqual(state.buttons, ['Small:true', 'Medium:false']);
  assert.equal(state.value, 'small');
  assert.equal(state.size, 'small');
  assert.equal(state.attr, 'small');
  assert.equal(state.step, '0px');
  assert.equal(state.textPx, 10);
  const sizes = await game.evaluate(fontSizes);
  // a few of the original sizes at 844x390 (base.css), unchanged at Small
  assert.equal(sizes['.inst .lbl'], 11);
  assert.equal(sizes['.inst .val'], 24);
  assert.equal(sizes['.toast'], 13, 'the toast is compact (13 px on a phone held sideways, 14 px on a larger screen)');
  assert.equal(sizes['.tab'], 14);
  assert.equal(sizes['#h-rpm'], 18);
});

let smallSizes;
test('Medium makes every UI text 2 px larger, the canvas text too, and Small puts it back', async () => {
  smallSizes = await game.evaluate(fontSizes);
  assert.ok(Object.keys(smallSizes).length >= 25, Object.keys(smallSizes).join(' '));
  await game.evaluate(() => {
    window.textSizeEvents = [];
    window.SeaplaneSim.on('ui:text-size', payload => window.textSizeEvents.push(payload.size));
  });
  await game.evaluate(clickTextSize, 'Medium');
  const state = await game.evaluate(textSizeState);
  assert.equal(state.value, 'medium');
  assert.equal(state.attr, 'medium');
  assert.equal(state.step, '2px');
  assert.equal(state.textPx, 12);
  assert.deepEqual(state.buttons, ['Small:false', 'Medium:true']);
  assert.deepEqual(await game.evaluate(() => window.textSizeEvents), ['medium']);
  const medium = await game.evaluate(fontSizes);
  for (const [selector, px] of Object.entries(smallSizes)) {
    assert.equal(medium[selector], px + MEDIUM_EXTRA_PX, `${selector}: ${px} -> ${medium[selector]}`);
  }

  // the nav map: layers get the size of their labels from the view
  await game.startTask('free', { seed: 1 });
  const map = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    let seen = null;
    const remove = sim.map.addLayer((g, view) => {
      seen = { unit: view.unit, fontPx: view.fontPx(11) };
    });
    await sim.debug.renderFrames(3);
    remove();
    return seen;
  });
  assert.ok(map, 'the map was drawn');
  assert.equal(map.fontPx, 13 * map.unit);
  // the core's own map fonts (compass, range ring, the target box's label, bearing and distance) and the clock chip
  const core = await game.evaluate(() => {
    /* global MAP_FONTS, mapView */
    const clock = document.querySelector('.clock-chip');
    return { info: MAP_FONTS.info, north: MAP_FONTS.north, unit: mapView.unit, clock: clock ? parseFloat(getComputedStyle(clock).fontSize) : null };
  });
  assert.ok(core.info.startsWith(`700 ${13 * core.unit}px`), core.info);
  assert.ok(core.north.startsWith(`700 ${14 * core.unit}px`), core.north);
  if (core.clock !== null) assert.equal(core.clock, 17, 'the clock chip: 15 px + 2');

  await game.evaluate(() => window.SeaplaneSim.ui.openMenu('settings'));
  await game.evaluate(clickTextSize, 'Small');
  assert.deepEqual(await game.evaluate(fontSizes), smallSizes);
  assert.equal((await game.evaluate(textSizeState)).step, '0px');
  await game.evaluate(clickTextSize, 'Medium');
});

test('the setting survives a reload and is on the page before the menu shows', async () => {
  await game.reload();
  const state = await game.evaluate(textSizeState);
  assert.equal(state.value, 'medium');
  assert.equal(state.stored, '"medium"');
  assert.equal(state.attr, 'medium');
  assert.equal(state.step, '2px');
  const sizes = await game.evaluate(fontSizes);
  for (const [selector, px] of Object.entries(smallSizes)) assert.equal(sizes[selector], px + MEDIUM_EXTRA_PX, selector);
  await game.screenshot(path.join(ARTIFACTS, 'text-size-medium-phone-settings.png'), { frames: 1 });

  // the menu at Medium: the tab row stays one line, the panel and its Start button stay on the screen
  // and a phone in portrait: the tabs and the rows may wrap there, but no choice runs off the side of the screen
  for (const size of ['phone', { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    const portrait = typeof size !== 'string' && size.width < size.height;
    await game.setSize(size);
    for (const tab of ['settings', 'career', 'logbook', 'help']) {
      const menu = await game.evaluate(id => {
        window.SeaplaneSim.ui.selectMenuTab(id);
        const box = el => el.getBoundingClientRect();
        const tops = [...document.querySelectorAll('#menu-tabs .tab')].map(t => Math.round(box(t).top));
        const panel = box(document.querySelector('.menu-panel'));
        const go = document.getElementById('b-go');
        // a settings row keeps its label and buttons on one line
        const wrapped = [...document.querySelectorAll('#settings .setting')]
          .filter(row => box(row.querySelector('.seg')).left < box(row.querySelector('.lab')).right)
          .map(row => row.dataset.setting);
        const offside = [...document.querySelectorAll('.menu-panel button')]
          .filter(b => b.getClientRects().length && (box(b).left < -0.5 || box(b).right > innerWidth + 0.5))
          .map(b => b.textContent);
        return { tops, wrapped, offside, panelTop: panel.top, panelBottom: panel.bottom, goBottom: go.hidden ? 0 : box(go).bottom, height: innerHeight };
      }, tab);
      const label = `${typeof size === 'string' ? size : portrait ? 'portrait' : 'desktop'} / ${tab}`;
      if (!portrait) {
        assert.equal(new Set(menu.tops).size, 1, `${label}: the tabs are one row (${menu.tops})`);
        assert.deepEqual(menu.wrapped, [], `${label}: settings rows on one line`);
      }
      assert.deepEqual(menu.offside, [], `${label}: every button is on the screen`);
      assert.ok(menu.panelTop >= 0 && menu.panelBottom <= menu.height + 0.5, `${label}: the menu is inside the screen`);
      assert.ok(menu.goBottom <= menu.height, `${label}: the Start button is on the screen`);
    }
  }
  await game.setSize('phone');
});

test('at Medium on a phone the HUD stays clear of itself and the controls: a mission with an objective and a target', async () => {
  // the water bomber: objective panel, the in-world marker and the action button
  await game.startTask('fire', { seed: 7 });
  await game.evaluate(() => window.SeaplaneSim.ui.action('UNLOAD', () => {}, 'test'));
  await game.advance(1);
  assertHudClear(await game.evaluate(measureHud), 'fire', ['instruments', 'objective', 'buttons', 'navMap', 'throttle', 'power', 'action', 'flaps']);
  await game.evaluate(() => window.SeaplaneSim.ui.toast('Engine off: press START (or I) to start it', 30));
  assertHudClear(await game.evaluate(measureHud), 'fire with a toast', ['toast', 'leftSlot', 'objective', 'throttle', 'power']);
  await game.screenshot(path.join(ARTIFACTS, 'text-size-medium-phone-toast.png'));
  await game.evaluate(() => document.getElementById('toast').classList.remove('on'));
  // the longest kind of message that used to sit in the middle of the view: a landing grade
  await game.evaluate(() => window.SeaplaneSim.ui.toast('Poor landing · F\u00a035\u00a0· Nose-down touchdown (-3°): the float bows can dig in.', 30, 'bad'));
  assertHudClear(await game.evaluate(measureHud), 'fire with a landing grade', ['toast', 'leftSlot', 'objective', 'throttle', 'power']);
  await game.screenshot(path.join(ARTIFACTS, 'text-size-medium-phone-fire.png'));
  await game.evaluate(() => {
    window.SeaplaneSim.ui.toast(null);
    window.SeaplaneSim.ui.action(null, null, 'test');
  });
});

test('at Small too: the action label stays inside its button (a pill) and the throttle read-outs have a halo', async () => {
  await game.evaluate(() => {
    window.SeaplaneSim.ui.setTextSize('small');
    window.SeaplaneSim.ui.action('UNLOAD', () => {}, 'test');
  });
  await game.advance(0.1);
  const layout = await game.evaluate(measureHud);
  assert.deepEqual(layout.clipped.filter(text => /UNLOAD|ACTION/i.test(text)), [], 'the action label is inside its button');
  const { action, flaps } = layout.boxes;
  assert.ok(action.right <= flaps.left && action.left > layout.view.width / 2, 'the pill stays beside the flaps button');
  const look = await game.evaluate(() => ({
    power: getComputedStyle(document.querySelector('.thr .rd > .lbl')).textShadow,
    trim: getComputedStyle(document.getElementById('h-trim')).textShadow,
  }));
  assert.match(look.power, /rgba\(0, 0, 0, 0\.9\)/);
  assert.match(look.trim, /rgba\(0, 0, 0, 0\.9\)/);
  await game.screenshot(path.join(ARTIFACTS, 'text-size-small-phone-fire.png'));
  await game.evaluate(() => {
    window.SeaplaneSim.ui.action(null, null, 'test');
    window.SeaplaneSim.ui.setTextSize('medium');
  });
});

test('the target text: yellow with a dark halo, on a plate under the marker', async () => {
  const look = await game.evaluate(() => {
    const style = selector => getComputedStyle(document.querySelector(selector));
    const pick = selector => ({ color: style(selector).color, shadow: style(selector).textShadow, plate: style(selector).backgroundColor });
    return { marker: pick('#mk-k'), objective: pick('#obj-t'), action: pick('#b-act-l') };
  });
  for (const [name, item] of Object.entries(look)) {
    assert.equal(item.color, 'rgb(253, 231, 76)', `${name}: the navigation yellow`);
    assert.match(item.shadow, /rgba\(0, 0, 0, 0\.9\)/, `${name}: a dark halo`);
  }
  assert.equal(look.marker.plate, 'rgba(8, 14, 18, 0.72)');
});

test('at Medium on a phone the work HUD, the aircraft panel and the pay slip stay clear', async () => {
  await game.evaluate(() => {
    window.SeaplaneSim.debug.setTaskSeed(7);
    window.SeaplaneSim.ui.openMenu('career');
  });
  await game.evaluate(() => window.SeaplaneSim.ui.selectMenuTab('career'));
  await game.evaluate(() => document.getElementById('b-go').click());
  await game.advance(SETTLE_S);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.ui.pressAction()), true, 'BOARD');
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  await game.screenshot(path.join(ARTIFACTS, 'text-size-medium-phone-board.png'), { frames: 1 });
  await game.evaluate(() => document.querySelector('.wk-accept').click());

  // on the way: objective, distance, the money chip
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const dest = sim.service('career').job().dest;
    const x = dest.x / 2;
    const z = dest.z / 2;
    let ground = 0;
    for (let i = 0; i <= 20; i++) ground = Math.max(ground, sim.world.heightAt(x + (dest.x - x) * i / 20, z + (dest.z - z) * i / 20));
    const headingDeg = (Math.atan2(dest.x - x, -(dest.z - z)) * 180 / Math.PI + 360) % 360;
    sim.debug.reset({ x, z, y: ground + 250, speed: 50, headingDeg });
    sim.debug.setThrottle(0.6);
  });
  await game.advance(1);
  assertHudClear(await game.evaluate(measureHud), 'work, in flight', ['objective', 'bottomLeft', 'leftSlot']);
  await game.screenshot(path.join(ARTIFACTS, 'text-size-medium-phone-work.png'));

  // at the destination's berth: the aircraft panel shows fuel and load, then the pay slip
  await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const [cx, cz] = sim.service('career').job().dest.id.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
    sim.service('aircraft').setFuel(240);
  });
  await game.advance(SETTLE_S);
  const berth = await game.evaluate(measureHud);
  assertHudClear(berth, 'work, at the berth', ['action', 'leftSlot']);
  assert.ok(berth.boxes.leftSlot.bottom < berth.boxes.power.top, 'the aircraft panel stays one row above the power read-out');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.ui.pressAction()), true, 'UNLOAD');
  await game.advance(0.1);
  assertHudClear(await game.evaluate(measureHud), 'the pay slip', ['slip', 'action']);
  await game.screenshot(path.join(ARTIFACTS, 'text-size-medium-phone-slip.png'));
  game.assertNoErrors();
});
