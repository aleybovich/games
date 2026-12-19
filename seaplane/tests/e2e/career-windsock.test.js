// Windsocks at the cabin docks in the running game: every cabin dock near the aircraft carries one of the
// wind feature's windsocks (through its service), standing on the dock head and turned by the wind there;
// it goes when the terrain around it is unloaded, there are never more than a handful, and with the wind
// off none is drawn.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
/** DOCK_SOCK.max in the career's config.js. */
const MAX_DOCK_SOCKS = 6;
const DECK_Y = 1.1;
const FAR_M = 14000;

let game;
let cabin;
before(async () => {
  game = await launchGame({ size: DESKTOP, storage: { 'ff.set.wind': '"easy"' } });
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** Parks at the berth of the cabin nearest to home, lets the terrain stream in and the sim run a moment. -> its record. */
async function parkAtNearestCabin() {
  const sim = window.SeaplaneSim;
  const record = (await sim.world.cabinsWithin(sim.world.home.x, sim.world.home.z, 4000))[0];
  sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
  await sim.debug.renderFrames(2); // the terrain streams in first
  sim.debug.advance(3);
  return record;
}

/** The windsocks on posts (the docks'), and the cabins of the detailed chunks loaded now. */
function dockSocks() {
  const sim = window.SeaplaneSim;
  return {
    socks: sim.service('wind').windsocks().filter(sock => !sock.floating),
    floating: sim.service('wind').windsocks().filter(sock => sock.floating).length,
    near: sim.world.cabins(64).map(c => ({ id: c.id, dockX: c.dockX, dockZ: c.dockZ })),
    all: sim.world.cabins().length,
  };
}

const awayFrom = (sock, c) => Math.hypot(sock.x - c.dockX, sock.z - c.dockZ);

/* ---------- the tests ---------- */

test('the dock of a cabin near the aircraft carries a windsock, on the dock head', async () => {
  cabin = await game.evaluate(parkAtNearestCabin);
  const seen = await game.evaluate(dockSocks);
  const here = seen.socks.filter(sock => awayFrom(sock, cabin) < 4);
  assert.equal(here.length, 1, `one windsock on this dock: ${JSON.stringify(seen.socks)}`);
  assert.equal(here[0].y, DECK_Y, 'its post stands on the deck');
  assert.equal(here[0].shown, true);
  const fromBerthM = Math.hypot(here[0].x - cabin.berthX, here[0].z - cabin.berthZ);
  assert.ok(fromBerthM > 6 && fromBerthM < 12, `beside the berth, not in it: ${fromBerthM} m`);
  assert.equal(seen.floating, 1, 'the one beside the start is the wind feature\'s own');
  // the dock itself must be drawn: a cabin that joined the scene with its chunk used to stay on the upload layer
  const dockDrawn = await game.evaluate(c => {
    /* global chunks, chunkKey */
    const model = chunks.get(chunkKey(c.cx, c.cz)).group.children.find(child => child.isGroup);
    return !!model && model.children.every(mesh => mesh.layers.mask === 1);
  }, cabin);
  assert.equal(dockDrawn, true, 'the cabin and its dock are on the drawn layer');
  game.assertNoErrors();
});

test('one windsock per near cabin and never more than a handful', async () => {
  const seen = await game.evaluate(dockSocks);
  assert.equal(seen.socks.length, Math.min(seen.near.length, MAX_DOCK_SOCKS));
  assert.ok(seen.all >= seen.near.length, 'cabins of far chunks get none');
  for (const sock of seen.socks) {
    assert.ok(seen.near.some(c => awayFrom(sock, c) < 4), 'each stands on a dock');
  }
});

test('it turns with the wind where it stands', async () => {
  const seen = await game.evaluate(async c => {
    const sim = window.SeaplaneSim;
    const wind = sim.service('wind');
    const mine = () => wind.windsocks().find(sock => !sock.floating && Math.hypot(sock.x - c.dockX, sock.z - c.dockZ) < 4);
    const out = [];
    for (const fromDeg of [270, 90]) {
      wind.override({ speedKt: 14, fromDeg });
      sim.debug.advance(6);
      out.push({ fromDeg, towardDeg: mine().towardDeg, speedKt: mine().speedKt });
    }
    return out;
  }, cabin);
  const turn = Math.abs(((seen[0].towardDeg - seen[1].towardDeg + 540) % 360) - 180);
  assert.ok(turn > 90, `it swung round with the wind: ${JSON.stringify(seen)}`);
  for (const sock of seen) assert.ok(sock.speedKt > 1, `it fills: ${sock.speedKt} kt`);
});

test('screenshots: the windsock on the dock, desktop and phone', async () => {
  await game.evaluate(c => {
    /* global camera */
    const sim = window.SeaplaneSim;
    sim.service('wind').override({ speedKt: 12, fromDeg: (c.dockHeadingDeg + 90) % 360 });
    sim.debug.advance(4);
    // the chase camera looks out to sea from the berth: hold it out on the water instead, looking back at the dock
    const out = (c.dockHeadingDeg * Math.PI) / 180;
    const across = out + Math.PI / 2;
    window.__camHold = true;
    camera.position.set(c.berthX + 8 * Math.sin(out) + 30 * Math.sin(across), 5, c.berthZ - 8 * Math.cos(out) - 30 * Math.cos(across));
    camera.up.set(0, 1, 0);
    camera.lookAt(c.dockX, 3, c.dockZ);
  }, cabin);
  await game.screenshot(path.join(ARTIFACTS, 'career-dock-windsock-desktop.png'));
  await game.setSize('phone');
  await game.screenshot(path.join(ARTIFACTS, 'career-dock-windsock-phone.png'));
  await game.setSize(DESKTOP);
  await game.evaluate(() => {
    window.__camHold = false;
  });
  game.assertNoErrors();
});

test('on a floating head (a pontoon) the windsock rides the head up and down', async () => {
  const seen = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const record = (await sim.world.cabinsWithin(sim.world.home.x, sim.world.home.z, 9000)).find(c => c.deckFloats);
    if (!record) return null;
    sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
    await sim.debug.renderFrames(2);
    sim.debug.advance(1);
    const samples = [];
    for (let i = 0; i < 8; i++) {
      sim.debug.advance(0.7);
      await sim.debug.renderFrames(1);
      const cab = sim.world.cabins(64).find(c => c.id === record.id);
      const sock = sim.service('wind').windsocks().find(s => !s.floating && Math.hypot(s.x - record.dockX, s.z - record.dockZ) < 4);
      let drawn = null;
      sim.world.scene.traverse(o => {
        if (o.name === 'windsock-sock' && drawn === null) {
          const top = o.parent;
          if (top && Math.hypot(top.position.x - sock.x, top.position.z - sock.z) < 1e-6) drawn = top.position.y;
        }
      });
      samples.push({ heave: sim.world.dockHeave(cab), sockY: sock.y, deckY: cab.deckY, drawn });
    }
    return { samples, fixed: sim.world.dockHeave(Object.assign({}, record, { deckFloats: false })) };
  });
  assert.ok(seen, 'a pontoon within 9 km of home');
  assert.equal(seen.fixed, 0, 'a fixed head does not move');
  for (const s of seen.samples) {
    assert.ok(Math.abs(s.sockY - (s.deckY + s.heave)) < 1e-9, `the post on the deck as it rides: ${JSON.stringify(s)}`);
    if (s.drawn !== null) assert.ok(Math.abs(s.drawn - s.sockY) < 1e-9, 'drawn where it is listed');
  }
  const heaves = seen.samples.map(s => s.heave);
  assert.ok(Math.max(...heaves) - Math.min(...heaves) > 0.02, `the head moves with the waves: ${heaves}`);
  game.assertNoErrors();
});

test('the windsock goes when its terrain is unloaded', async () => {
  const seen = await game.evaluate(async ([c, farM]) => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: c.berthX + farM, z: c.berthZ, y: 900, speed: 50, headingDeg: 90 });
    await sim.debug.renderFrames(2); // the terrain streams in first
    sim.debug.advance(1);
    const socks = sim.service('wind').windsocks().filter(sock => !sock.floating);
    let inScene = 0;
    sim.world.scene.traverse(object => {
      if (object.name === 'windsock-sock') inScene++;
    });
    return { socks, inScene, near: sim.world.cabins(64).length, total: sim.service('wind').windsocks().length };
  }, [cabin, FAR_M]);
  assert.equal(seen.socks.some(sock => awayFrom(sock, cabin) < 4), false, 'taken down');
  assert.equal(seen.socks.length, Math.min(seen.near, MAX_DOCK_SOCKS), 'only the docks around the aircraft now');
  assert.equal(seen.inScene, seen.total, 'nothing of it is left in the scene');
  game.assertNoErrors();
});

test('free flight has them too; with the wind off none is drawn', async () => {
  await game.evaluate(() => window.SeaplaneSim.startTask('free'));
  cabin = await game.evaluate(parkAtNearestCabin);
  const free = await game.evaluate(dockSocks);
  assert.equal(free.socks.filter(sock => awayFrom(sock, cabin) < 4).length, 1);
  const off = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.ui.openMenu('settings');
    const buttons = [...document.querySelectorAll('#settings [data-setting="wind"] .seg button')];
    buttons.find(button => button.textContent === 'Off').click();
    sim.ui.closeMenu();
    sim.debug.advance(1);
    let visible = 0;
    sim.world.scene.traverseVisible(object => {
      if (object.name === 'windsock-sock') visible++;
    });
    return { visible, shown: sim.service('wind').windsocks().filter(sock => sock.shown).length };
  });
  assert.deepEqual(off, { visible: 0, shown: 0 });
  game.assertNoErrors();
});
