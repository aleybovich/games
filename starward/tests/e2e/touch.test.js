// A phone, held either way up: every control is on the screen, none sits on another, and thumbs fly the ship.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const PHONES = [
  ['an iPhone 16 held upright', 'iphone16'],
  ['an iPhone 16 on its side', 'iphone16land'],
  ['an iPhone 16 upright inside the Claude app', 'iphone16app'],
  ['an older, shorter phone on its side', 'phone'],
];
const CONTROLS = ['#topbar', '#throttle', '#btnFire', '#btnBoost', '#btnMsl', '#btnTgt'];
/** Where the steering thumb usually rests: the corner the layout keeps clear for it. */
const stickHome = game => game.eval(() => { const s = Starward.hudLayout().controls.stick; return { x: s.x, y: s.y }; });

const games = [];
after(async () => { for (const game of games) await game.close(); });

/** The box of each named thing, or null when it is not shown. */
const boxesOf = (game, selectors) => game.eval(list => Object.fromEntries((Starward.renderOnce(), list).map(sel => {
  const node = document.querySelector(sel);
  const box = node && node.getBoundingClientRect();
  const shown = box && box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden' && getComputedStyle(node).display !== 'none';
  return [sel, shown ? { x: box.left, y: box.top, w: box.width, h: box.height } : null];
})), selectors);
const ROUND = /^#btn/;
const boxesCross = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
/** Do two things overlap? The thumb buttons are round, and sit closer than their square boxes would allow. */
function overlapOf(boxes, a, b) {
  if (ROUND.test(a) && ROUND.test(b)) {
    const p = centre(boxes[a]), q = centre(boxes[b]);
    return Math.hypot(p.x - q.x, p.y - q.y) < boxes[a].w / 2 + boxes[b].w / 2 - 0.5;
  }
  return boxesCross(boxes[a], boxes[b]);
}
const overlap = boxesCross;
const centre = box => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
const facing = game => game.eval(() => new THREE.Vector3(0, 0, -1).applyQuaternion(Starward.game.player.obj.quaternion).toArray());
const angle = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));

/** Real touches, sent through the browser, so the page sees what fingers make. */
async function fingers(game) {
  const cdp = await game.page.context().newCDPSession(game.page);
  const down = new Map();
  const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...down].map(([id, p]) => ({ x: p.x, y: p.y, id })) });
  return {
    async press(id, point) { down.set(id, point); await send('touchStart'); },
    async move(id, point) { down.set(id, point); await send('touchMove'); },
    // touchEnd names the finger that lifts; the others stay down
    async lift(id) { const point = down.get(id); down.delete(id); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: point.x, y: point.y, id }] }); },
  };
}

for (const [name, size] of PHONES) {
  let game, viewport;

  test(`${name}: every flight control is on the screen and none overlaps another`, async () => {
    game = await launchGame({ size, touch: true });
    games.push(game);
    viewport = await game.eval(() => ({ w: innerWidth, h: innerHeight }));
    // a full load-out, so every button that can appear does: cruise, auto-dock, jump, ECM and shock
    await game.newCareer({ missiles: 3, shocks: 1, up: { ecm: 1 } });
    await game.eval(() => {
      const { game } = Starward, galaxy = Starward.genGalaxy(0), here = galaxy.systems[game.S.sys];
      let best = -1, near = Infinity;
      galaxy.systems.forEach((s, i) => { const d = Math.hypot(s.x - here.x, s.y - here.y); if (i !== game.S.sys && d < near) { near = d; best = i; } });
      game.S.target = best;
    });
    await game.launch();
    await game.advance(1);
    await game.screenshot();

    const boxes = await boxesOf(game, [...CONTROLS, '#ctx', '#log', ...['#bCruise', '#bDock', '#bJump', '#bEcm', '#bShock', '#bView', '#bRear', '#bMap', '#bMenu']]);
    for (const [sel, box] of Object.entries(boxes)) {
      assert.ok(box, `${sel} is shown`);
      assert.ok(box.x >= -0.5 && box.y >= -0.5 && box.x + box.w <= viewport.w + 0.5 && box.y + box.h <= viewport.h + 0.5, `${sel} is inside the screen: ${JSON.stringify(box)}`);
    }
    const solid = [...CONTROLS, '#ctx', '#log'];
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
      assert.ok(!overlapOf(boxes, solid[i], solid[j]), `${solid[i]} and ${solid[j]} do not overlap`);
    }
    // the scanner is drawn, not an element: its place comes from the same layout
    const scanner = await game.eval(() => { const s = Starward.hudLayout().scanner; return { x: s.cx - s.rx, y: s.cy - s.ry, w: s.rx * 2, h: s.ry * 2 }; });
    assert.ok(scanner.x >= 0 && scanner.x + scanner.w <= viewport.w && scanner.y >= 0 && scanner.y + scanner.h <= viewport.h, 'the scanner is inside the screen');
    for (const sel of solid) assert.ok(!overlap(scanner, boxes[sel]), `the scanner and ${sel} do not overlap`);
    // nothing sits on the crosshair
    const cross = { x: viewport.w / 2 - 30, y: viewport.h / 2 - 30, w: 60, h: 60 };
    for (const sel of solid) assert.ok(!overlap(cross, boxes[sel]), `${sel} is clear of the crosshair`);
    assert.ok(!overlap(cross, scanner), 'the scanner is clear of the crosshair');
    // fat-finger sized
    for (const sel of ['#btnFire', '#btnBoost', '#btnMsl', '#btnTgt']) assert.ok(boxes[sel].w >= 44 && boxes[sel].h >= 44, `${sel} is big enough for a thumb`);
    game.assertNoErrors();
  });

  test(`${name}: a thumb anywhere on the view is the stick, and Fire shoots while it steers`, async () => {
    const touch = await fingers(game);
    const boxes = await boxesOf(game, CONTROLS);
    // three places a thumb might land: low on the left, the middle of the view, and the far side
    const spots = [
      await stickHome(game),
      { x: viewport.w / 2, y: viewport.h / 2 },
      viewport.h > viewport.w ? { x: viewport.w * 0.8, y: viewport.h * 0.45 } : { x: viewport.w * 0.3, y: viewport.h * 0.3 },
    ];
    // most of the glass is stick: only the buttons themselves are not
    const share = await game.eval(() => {
      let stick = 0, all = 0;
      for (let x = 10; x < innerWidth; x += 20) for (let y = 10; y < innerHeight; y += 20) { all++; if (document.elementFromPoint(x, y)?.id === 'stickZone') stick++; }
      return stick / all;
    });
    assert.ok(share > 0.6, `${Math.round(share * 100)}% of the screen takes a steering thumb`);
    for (const spot of spots) {
      const before = await facing(game);
      await touch.press(1, spot);
      const ring = (await boxesOf(game, ['#stickLive']))['#stickLive'];
      assert.ok(ring, 'the stick appears');
      assert.ok(Math.hypot(centre(ring).x - spot.x, centre(ring).y - spot.y) < 3, 'right under the thumb');
      await touch.move(1, { x: spot.x + 50, y: spot.y });
      await game.advance(0.8);
      const turned = angle(before, await facing(game));
      assert.ok(turned > 0.15, `from (${Math.round(spot.x)}, ${Math.round(spot.y)}) the ship turned ${turned.toFixed(2)} rad`);
      await touch.lift(1);
      assert.equal((await boxesOf(game, ['#stickLive']))['#stickLive'], null, 'the stick goes when the thumb lifts');
      assert.equal(await game.eval(() => Starward.game.input.stick), false);
    }

    // both thumbs at once: one steers, the other shoots
    const before = await facing(game);
    await touch.press(1, spots[0]);
    await touch.move(1, { x: spots[0].x, y: spots[0].y - 50 });
    await touch.press(2, centre(boxes['#btnFire']));
    await game.advance(0.6);
    assert.ok((await game.snapshot()).bolts > 0, 'bolts are flying');
    assert.ok(angle(before, await facing(game)) > 0.1, 'and the ship is still turning');
    await touch.lift(2);
    await touch.lift(1);
    assert.equal(await game.eval(() => Starward.game.input.fire), false, 'lifting the thumb stops the guns');
    game.assertNoErrors();
  });

  test(`${name}: while one thumb steers, the other fires lasers, launches a missile, burns and picks targets`, async () => {
    const touch = await fingers(game);
    const boxes = await boxesOf(game, CONTROLS);
    // a pirate dead ahead, inside missile range
    await game.eval(() => {
      const { game, npc } = Starward, p = game.player;
      game.spawnTimer = 1e9; p.grace = 99;
      const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(p.obj.quaternion).multiplyScalar(1800).add(p.obj.position);
      const ship = npc.spawnShip('jackal', 'pirate', ahead, p.obj.position);
      ship.dmg = 0; p.target = null; game.testPirate = ship;
    });
    const stick = await stickHome(game);
    const steering = () => game.eval(() => { const i = Starward.game.input; return i.stick && Math.hypot(i.sx, i.sy) > 0.05; });
    await touch.press(1, stick);
    await touch.move(1, { x: stick.x + 12, y: stick.y });
    assert.ok(await steering(), 'the stick is held');

    await touch.press(2, centre(boxes['#btnTgt']));
    await touch.lift(2);
    assert.ok(await game.eval(() => !!Starward.game.player.target), 'Tgt picks a target');
    assert.ok(await steering(), 'and the stick is still held');

    // Tgt cycles through everything in range: lock the one that is ahead
    await game.eval(() => { Starward.game.player.target = Starward.game.testPirate; });
    const loaded = (await game.snapshot()).career.missiles;
    await touch.press(2, centre(boxes['#btnMsl']));
    await touch.lift(2);
    assert.equal((await game.snapshot()).career.missiles, loaded - 1, 'Msl launches a missile');
    assert.ok(await game.eval(() => Starward.game.missiles.length > 0), 'and it is flying');
    assert.ok(await steering(), 'and the stick is still held');

    // a third finger: guns held with the thumb, a missile with a fingertip
    await touch.press(2, centre(boxes['#btnFire']));
    await touch.press(3, centre(boxes['#btnMsl']));
    await touch.lift(3);
    await game.advance(0.4);
    assert.equal((await game.snapshot()).career.missiles, loaded - 2, 'a second missile goes while the guns are held');
    assert.ok((await game.snapshot()).bolts > 0, 'the guns keep firing');
    assert.ok(await game.eval(() => Starward.game.input.fire), 'Fire is still held');
    assert.ok(await steering(), 'and the stick is still held');
    await touch.lift(2);

    await touch.press(2, centre(boxes['#btnBoost']));
    await game.advance(0.5);
    assert.ok(await game.eval(() => Starward.game.player.boosting), 'Burn lights the afterburner');
    assert.ok(await steering(), 'and the stick is still held');
    await touch.lift(2);
    await touch.lift(1);
    assert.equal(await game.eval(() => Starward.game.input.stick), false);
    // put things back for the tests that follow
    await game.eval(() => { const { game } = Starward; for (const ship of [...game.npcs]) if (ship.role === 'pirate') ship.alive = false, ship.hp = 0; game.S.missiles = 3; game.player.boost = 1; game.player.target = null; });
    await game.advance(0.2);
    game.assertNoErrors();
  });

  test(`${name}: aim help draws the nose onto a pirate near the middle of the view, and can be switched off`, async () => {
    const touch = await fingers(game);
    const boxes = await boxesOf(game, CONTROLS);
    // a pirate parked a quarter of a radian off the nose; returns how far off it is now
    const park = () => game.eval(() => {
      const { game, npc } = Starward, p = game.player;
      game.spawnTimer = 1e9; p.grace = 99;
      for (const ship of [...game.npcs]) if (ship.role === 'pirate') npc.removeShip(ship);
      const at = new THREE.Vector3(Math.sin(0.25) * 1500, 0, -Math.cos(0.25) * 1500).applyQuaternion(p.obj.quaternion).add(p.obj.position);
      const ship = npc.spawnShip('jackal', 'pirate', at, p.obj.position);
      ship.maxSpeed = 0; ship.speed = 0; ship.turn = 0; ship.dmg = 0; ship.missiles = 0;
      p.target = ship; game.testPirate = ship;
      p.throttle = 0; p.speed = 0;        // parked too, so only turning changes the angle
    });
    const off = () => game.eval(() => {
      const { game } = Starward, p = game.player;
      const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(p.obj.quaternion);
      return nose.angleTo(game.testPirate.pos.clone().sub(p.obj.position));
    });
    const stick = await stickHome(game);

    await park();
    assert.ok(Math.abs(await off() - 0.25) < 0.01);
    await game.advance(1.5);
    assert.ok(Math.abs(await off() - 0.25) < 0.02, 'hands off, the ship flies straight: no help without a thumb down');

    await touch.press(1, stick);                 // a thumb resting on the stick, not pushing
    await game.advance(1.5);
    const helped = await off();
    assert.ok(helped < 0.08, `with a thumb on the stick the nose comes onto the pirate (${helped.toFixed(3)} rad off)`);
    assert.ok(await game.eval(() => Starward.game.player.helped), 'and the game knows it is helping');

    // a full push the other way still turns the ship away
    await touch.move(1, { x: stick.x - 55, y: stick.y });
    await game.advance(1.2);
    assert.ok(await off() > 0.5, 'the pilot can always pull off the target');
    await touch.lift(1);

    // switched off in the menu, the ship leaves the nose alone
    await game.page.tap('#bMenu');   // straight after a flick of the stick: the tap must still count
    await game.page.locator('[data-set="aimHelp"]').scrollIntoViewIfNeeded();
    await game.page.tap('[data-set="aimHelp"]');
    await game.page.locator('[data-m="resume"]').scrollIntoViewIfNeeded();
    await game.page.tap('[data-m="resume"]');
    assert.equal(await game.eval(() => Starward.game.settings.aimHelp), false);
    await game.advance(0.8);                     // let the turn from that push die away
    await park();
    await touch.press(1, stick);
    await game.advance(1.5);
    assert.ok(Math.abs(await off() - 0.25) < 0.02, 'no pull with aim help off');
    await touch.lift(1);

    // back on for whoever plays next, and the sky cleared
    await game.eval(() => { const { game, npc } = Starward; game.settings.aimHelp = true; for (const ship of [...game.npcs]) if (ship.role === 'pirate') npc.removeShip(ship); game.player.target = null; });
    game.assertNoErrors();
  });

  test(`${name}: the throttle bar, the missile button and the burn button work under a thumb`, async () => {
    const touch = await fingers(game);
    const boxes = await boxesOf(game, CONTROLS);
    const bar = boxes['#throttle'];
    await touch.press(1, { x: bar.x + bar.w / 2, y: bar.y + bar.h * 0.1 });
    await touch.lift(1);
    assert.ok((await game.snapshot()).throttle > 0.8, 'the top of the bar is full speed');
    await touch.press(1, { x: bar.x + bar.w / 2, y: bar.y + bar.h * 0.5 });
    await touch.lift(1);
    const half = (await game.snapshot()).throttle;
    assert.ok(half > 0.35 && half < 0.65, `the middle is half speed (${half.toFixed(2)})`);

    assert.equal(await game.eval(() => document.querySelector('#mslCount').textContent), '3', 'the missile button shows how many are loaded');
    await touch.press(1, centre(boxes['#btnBoost']));
    await game.advance(1.5);
    assert.ok(await game.eval(() => Starward.game.player.boosting), 'holding Burn lights the afterburner');
    await game.eval(() => Starward.renderOnce());
    const tank = await game.eval(() => parseFloat(getComputedStyle(document.querySelector('#btnBoost')).getPropertyValue('--tank')));
    assert.ok(tank < 100, `the button empties as the tank does (${tank}%)`);
    await touch.lift(1);
    game.assertNoErrors();
  });

  test(`${name}: fire is under the left thumb by default, and the Fire buttons setting moves it right for a left-handed pilot`, async () => {
    const before = await boxesOf(game, CONTROLS);
    assert.ok(centre(before['#btnFire']).x < viewport.w / 2, 'fire starts on the left');
    assert.ok(centre(before['#throttle']).x < viewport.w / 2, 'with the throttle');
    assert.ok((await stickHome(game)).x > viewport.w / 2, 'leaving the right side to steer');
    assert.equal(await game.eval(() => document.querySelector('#stickRest')), null, 'and no ring drawn there: the stick is wherever the thumb lands');
    await game.page.tap('#bMenu');
    const menu = await boxesOf(game, ['[data-m="resume"]', '[data-set="fireSide:right"]']);
    assert.ok(menu['[data-m="resume"]'] && menu['[data-m="resume"]'].y + menu['[data-m="resume"]'].h <= viewport.h, 'Resume is on the screen without scrolling');
    assert.match(await game.eval(() => document.querySelector('.app-version').textContent), /^Version /, 'the menu says which version runs');
    await game.page.locator('[data-set="fireSide:right"]').scrollIntoViewIfNeeded();
    await game.page.tap('[data-set="fireSide:right"]');
    await game.page.locator('[data-m="resume"]').scrollIntoViewIfNeeded();
    await game.page.tap('[data-m="resume"]');
    const mirrored = await boxesOf(game, [...CONTROLS, '#ctx', '#log']);
    assert.ok(centre(mirrored['#btnFire']).x > viewport.w / 2, 'fire is on the right now');
    assert.ok(centre(mirrored['#throttle']).x > viewport.w / 2);
    assert.ok((await stickHome(game)).x < viewport.w / 2, 'and the steering corner on the left');
    const names = Object.keys(mirrored);
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      assert.ok(!overlapOf(mirrored, names[i], names[j]), `mirrored, ${names[i]} and ${names[j]} do not overlap`);
    }
    assert.equal(await game.eval(() => JSON.parse(localStorage.getItem('starward.settings.v1')).fireSide), 'right', 'and it is remembered');
    game.assertNoErrors();
  });

  test(`${name}: the galaxy map shows where you are, and Jump needs no scrolling`, async () => {
    await game.page.tap('#bMap');
    await game.page.waitForTimeout(50);
    const boxes = await boxesOf(game, ['#mInfo', '#mLegend', '#mClose', '.mi-act button']);
    const jump = boxes['.mi-act button'], info = boxes['#mInfo'];
    assert.ok(jump, 'the jump button is there');
    assert.ok(jump.y >= info.y && jump.y + jump.h <= Math.min(viewport.h, info.y + info.h) + 0.5, 'inside the panel, in view');
    assert.ok(boxes['#mClose'].x + boxes['#mClose'].w <= viewport.w + 0.5, 'Close is on the screen');
    assert.ok(info.h <= viewport.h * 0.9 && info.w * info.h < viewport.w * viewport.h * 0.55, 'the panel leaves room for the map');
    // the system you are in is drawn clear of the panel and the legend
    const here = await game.eval(() => {
      const { game } = Starward, sys = Starward.genGalaxy(game.S.galaxy || 0).systems[game.S.sys];
      return Starward.mapPoint(sys.x, sys.y);
    });
    const dot = { x: here[0] - 6, y: here[1] - 6, w: 12, h: 12 };
    assert.ok(here[0] > 0 && here[0] < viewport.w && here[1] > 0 && here[1] < viewport.h, 'the current system is on the screen');
    assert.ok(!overlap(dot, info), 'not under the panel');
    assert.ok(!overlap(dot, boxes['#mLegend']), 'not under the legend');
    await game.page.tap('#mClose');
    game.assertNoErrors();
  });

  test(`${name}: at a station every tab can be seen and tapped`, async () => {
    await game.eval(() => Starward.travel.dock());
    await game.page.waitForTimeout(50);
    const tabs = ['market', 'outfit', 'contracts', 'news', 'commander', 'map'].map(tab => `#stTabs [data-tab="${tab}"]`);
    const boxes = await boxesOf(game, [...tabs, '#btnLaunch', '#stBody']);
    for (const sel of [...tabs, '#btnLaunch']) {
      const box = boxes[sel];
      assert.ok(box, `${sel} is shown`);
      assert.ok(box.x >= -0.5 && box.x + box.w <= viewport.w + 0.5 && box.y >= 0 && box.y + box.h <= viewport.h + 0.5, `${sel} is inside the screen`);
    }
    assert.ok(boxes['#stBody'].h >= viewport.h * 0.3, `the list gets a fair share of the height (${Math.round(boxes['#stBody'].h)} of ${viewport.h})`);
    for (const tab of ['outfit', 'contracts', 'news', 'commander', 'market']) {
      await game.page.tap(`#stTabs [data-tab="${tab}"]`);
      const wide = await game.eval(() => { const body = document.querySelector('#stBody'); return body.scrollWidth - body.clientWidth; });
      assert.ok(wide <= 1, `the ${tab} tab does not scroll sideways`);
    }
    await game.screenshot();
    game.assertNoErrors();
  });
}

test('an iPhone is shown how to add the game to its Home Screen; a computer is not', async () => {
  const chromeOnIphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
  const phone = await launchGame({ size: 'iphone16', touch: true, userAgent: chromeOnIphone });
  games.push(phone);
  const button = (await boxesOf(phone, ['#tInstall']))['#tInstall'];
  assert.ok(button, 'the button is on the title screen');
  assert.ok(button.x >= 0 && button.x + button.w <= 393 && button.y + button.h <= 852, 'inside the screen');
  assert.equal(await phone.eval(() => document.querySelector('#tInstall').textContent), 'Add to Home Screen');
  await phone.page.tap('#tInstall');
  const text = await phone.eval(() => document.querySelector('#menu').hidden ? '' : document.querySelector('#menuBody').textContent);
  assert.match(text, /Share/, 'it names the Share button');
  assert.match(text, /address bar/, 'where Chrome keeps it');
  assert.match(text, /Add to Home Screen/);
  const panel = await boxesOf(phone, ['#menuBody', '[data-m="close"]']);
  assert.ok(panel['[data-m="close"]'].y + panel['[data-m="close"]'].h <= 852, 'Got it is on the screen without scrolling');
  await phone.screenshot();
  await phone.page.tap('[data-m="close"]');
  assert.ok(await phone.eval(() => document.querySelector('#menu').hidden), 'and it closes');
  phone.assertNoErrors();

  const desk = await launchGame({ size: 'hd' });
  games.push(desk);
  assert.equal((await boxesOf(desk, ['#tInstall']))['#tInstall'], null, 'no such button on a computer until the browser offers an install');
  desk.assertNoErrors();
});
