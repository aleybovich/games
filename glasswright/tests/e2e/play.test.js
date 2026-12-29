// Playing in a real browser: dragging, turning, flipping, hints, saving and the level list.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { levelFor } from '../../js/levels.js';
import { makeSolver } from '../../js/solver.js';
import { PHONE, dragPiece, finger, openLevel, placeAtHome, settle, solveLevel, startBrowser, startSite, state } from './harness.mjs';

const FIRST_TURNING_LEVEL = 21;
const FIRST_FLIPPING_LEVEL = 81;
let site;

before(async () => { site = await startSite(); });
after(async () => { await site.close(); });

/** Runs a test body with a fresh browser and fails it on any page error. */
async function withGame(level, body, options) {
  const session = await startBrowser(options);
  try {
    await openLevel(session.page, site.origin, level);
    await body(session.page, session);
    assert.deepEqual(session.errors, [], 'no errors on the page');
  } finally {
    await session.browser.close();
  }
}

test('level 1: dragging both pieces into the frame finishes it, and Next opens level 2', async () => {
  await withGame(1, async page => {
    assert.equal(await page.locator('#level-name').textContent(), 'Level 1');
    assert.equal(await page.locator('#tip').textContent(), 'Drag the glass into the frame.');
    const start = await state(page);
    assert.equal(start.pieces.length, 2);
    assert.ok(start.pieces.every(piece => piece.spot === null && piece.y > start.tray.y), 'pieces wait in the tray');

    await placeAtHome(page, 0);
    let now = await state(page);
    assert.ok(now.pieces[0].spot, 'the first piece is in the frame');
    assert.ok(Math.hypot(now.pieces[0].x - now.pieces[0].homeCentre[0], now.pieces[0].y - now.pieces[0].homeCentre[1]) < 1, 'and sits exactly on its spot');
    assert.equal(now.won, false);
    assert.equal(await page.locator('#done').isVisible(), false);

    await placeAtHome(page, 1);
    now = await state(page);
    assert.equal(now.won, true);
    await page.locator('#done').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#done-title').textContent(), 'Window finished');
    assert.match(await page.locator('#done-note').textContent(), /no hints/);
    assert.deepEqual(await page.evaluate(() => window.glasswright.store.solved), { 1: { hints: 0 } });

    await page.click('#next');
    await settle(page);
    assert.equal(await page.locator('#level-name').textContent(), 'Level 2');
    assert.equal(await page.locator('#done').isVisible(), false);
    assert.equal((await state(page)).won, false);
  });
});

test('a piece dropped outside the frame goes back to its place in the tray', async () => {
  await withGame(5, async page => {
    const before = (await state(page)).pieces[0];
    await dragPiece(page, 0, 12, 200);
    const afterDrop = (await state(page)).pieces[0];
    assert.equal(afterDrop.spot, null);
    assert.ok(Math.hypot(afterDrop.x - before.x, afterDrop.y - before.y) < 1);
  });
});

test('a piece cannot be dropped on top of another', async () => {
  await withGame(1, async page => {
    await placeAtHome(page, 0);
    const first = (await state(page)).pieces[0];
    // aim the second piece at the first one's spot
    await dragPiece(page, 1, first.homeCentre[0], first.homeCentre[1]);
    const { pieces } = await state(page);
    const cells = piece => JSON.stringify(piece.spot);
    assert.ok(pieces[1].spot === null || cells(pieces[1]) === JSON.stringify(pieces[1].home && { du: pieces[1].home.du, dv: pieces[1].home.dv }),
      'it either went back to the tray or slid into the only free spot');
    assert.ok(pieces[0].spot, 'the first piece did not move');
  });
});

test('clicking a piece in the frame sends it back to the tray', async () => {
  await withGame(3, async page => {
    await placeAtHome(page, 0);
    const placed = (await state(page)).pieces[0];
    assert.ok(placed.spot);
    await page.mouse.click(placed.x, placed.y);
    await settle(page);
    const back = (await state(page)).pieces[0];
    assert.equal(back.spot, null);
    assert.ok(back.y > (await state(page)).tray.y);
  });
});

test('pieces stay as they lie in the first chapter, and turn on a click from the second', async () => {
  await withGame(4, async page => {
    const piece = (await state(page)).pieces[0];
    await page.mouse.click(piece.x, piece.y);
    await settle(page);
    assert.equal((await state(page)).pieces[0].pose, piece.pose, 'no turning in chapter one');
  });
  await withGame(FIRST_TURNING_LEVEL, async page => {
    assert.match(await page.locator('#tip').textContent(), /tap a piece to turn it/);
    const { pieces } = await state(page);
    const made = levelFor(FIRST_TURNING_LEVEL);
    const turnable = pieces.find(piece => made.pieces[piece.id].poses.length > 1);
    await page.mouse.click(turnable.x, turnable.y);
    await settle(page);
    assert.notEqual((await state(page)).pieces[turnable.id].pose, turnable.pose, 'a click turns the piece');
    await solveLevel(page);
    assert.equal((await state(page)).won, true);
  });
});

test('touch: a tap turns, a long press flips, and a carried piece rides above the finger', async () => {
  await withGame(FIRST_FLIPPING_LEVEL, async page => {
    assert.match(await page.locator('#tip').textContent(), /press and hold/);
    const made = levelFor(FIRST_FLIPPING_LEVEL);
    const { pieces, tray } = await state(page);
    // a piece without symmetry has twelve poses: turning and flipping are then told apart by the pose
    const lopsided = pieces.find(piece => made.pieces[piece.id].poses.length === 12);
    assert.ok(lopsided, 'the level has a piece without symmetry');
    const touch = finger(page);

    await touch.down(lopsided.x, lopsided.y);
    await touch.up(lopsided.x, lopsided.y);
    await settle(page);
    const turned = (await state(page)).pieces[lopsided.id];
    assert.notEqual(turned.pose, lopsided.pose, 'a tap turns');

    await touch.down(turned.x, turned.y);
    await page.waitForTimeout(650);
    const held = (await state(page)).pieces[lopsided.id];
    assert.notEqual(held.pose, turned.pose, 'a long press flips');
    // some phones also open the context menu on a long press: that must not flip the piece back
    await page.locator('#board').dispatchEvent('contextmenu', { clientX: turned.x, clientY: turned.y });
    await touch.up(turned.x, turned.y);
    await settle(page);
    assert.equal((await state(page)).pieces[lopsided.id].pose, held.pose, 'letting go after a flip does not also turn');
    const mirror = signatureOf(made, lopsided.id, held.pose);
    assert.notEqual(mirror, signatureOf(made, lopsided.id, turned.pose));

    await touch.down(turned.x, turned.y);
    await touch.move(turned.x, turned.y - 40);
    await touch.move(200, tray.y - 60);
    await page.waitForTimeout(350);
    const carried = (await state(page)).pieces[lopsided.id];
    const box = await page.locator('#board').boundingBox();
    assert.ok(carried.y < box.y + tray.y - 60 - 26, `the piece (${carried.y.toFixed(0)}) is above the finger (${(box.y + tray.y - 60).toFixed(0)})`);
    assert.ok(carried.scale > turned.scale, 'and has grown to the size of the frame');
    await touch.up(200, tray.y - 60);
    await settle(page);
  });
});

const signatureOf = (made, id, pose) => JSON.stringify(made.pieces[id].poses[pose]);

test('mouse: the wheel turns and a right click flips the piece under the pointer', async () => {
  await withGame(FIRST_FLIPPING_LEVEL, async page => {
    const made = levelFor(FIRST_FLIPPING_LEVEL);
    const piece = (await state(page)).pieces.find(entry => made.pieces[entry.id].poses.length === 12);
    await page.mouse.move(piece.x, piece.y);
    await page.mouse.wheel(0, 100);
    await settle(page);
    const turned = (await state(page)).pieces[piece.id].pose;
    assert.notEqual(turned, piece.pose);
    await page.mouse.click(piece.x, piece.y, { button: 'right' });
    await settle(page);
    const flipped = (await state(page)).pieces[piece.id].pose;
    assert.notEqual(flipped, turned);
    assert.notEqual(signatureOf(made, piece.id, flipped), signatureOf(made, piece.id, piece.pose));
  });
});

test('starting again asks twice once there is glass in the frame', async () => {
  await withGame(6, async page => {
    await placeAtHome(page, 0);
    await page.click('#restart');
    assert.match(await page.locator('#toast').textContent(), /again/);
    assert.ok((await state(page)).pieces[0].spot, 'one tap clears nothing');
    await page.click('#restart');
    await settle(page);
    assert.ok((await state(page)).pieces.every(piece => piece.spot === null), 'the second tap clears the frame');
  });
});

test('keyboard: R turns and F flips the piece under the pointer', async () => {
  await withGame(FIRST_FLIPPING_LEVEL, async page => {
    const made = levelFor(FIRST_FLIPPING_LEVEL);
    const piece = (await state(page)).pieces.find(entry => made.pieces[entry.id].poses.length === 12);
    await page.mouse.move(piece.x, piece.y);
    await page.keyboard.press('r');
    await settle(page);
    const turned = (await state(page)).pieces[piece.id].pose;
    assert.notEqual(turned, piece.pose);
    await page.keyboard.press('f');
    await settle(page);
    assert.notEqual((await state(page)).pieces[piece.id].pose, turned);
  });
});

test('hints place one piece at a time until the level is done, and the card says how many were used', async () => {
  await withGame(33, async page => {
    const count = (await state(page)).pieces.length;
    for (let i = 0; i < count; i++) {
      assert.equal((await state(page)).pieces.filter(piece => piece.spot).length, i);
      await page.click('#hint');
      await settle(page);
    }
    assert.equal((await state(page)).won, true);
    await page.locator('#done').waitFor({ state: 'visible' });
    assert.match(await page.locator('#done-note').textContent(), new RegExp(`${count} hints`));
  });
});

test('a hint takes back a piece that makes the level impossible', async () => {
  const LEVEL = 14;
  const made = levelFor(LEVEL);
  const solver = makeSolver(made.cells, made.pieces.map(piece => ({ poses: piece.poses, group: piece.group })));
  await withGame(LEVEL, async page => {
    // drop pieces on other pieces' spots until one lands somewhere that leaves no answer
    let wrong = null;
    const { pieces } = await state(page);
    search: for (const piece of pieces) {
      for (const other of pieces) {
        if (other.id === piece.id) continue;
        await dragPiece(page, piece.id, other.homeCentre[0], other.homeCentre[1]);
        const now = (await state(page)).pieces[piece.id];
        if (!now.spot) continue;
        const placed = pieces.map(entry => (entry.id === piece.id ? { pose: now.pose, du: now.spot.du, dv: now.spot.dv } : null));
        if (solver.solve({ placed }).count === 0) { wrong = piece.id; break search; }
        await page.mouse.click(now.x, now.y);
        await settle(page);
      }
    }
    assert.notEqual(wrong, null, 'found a wrong spot that still fits');
    await page.click('#hint');
    await settle(page);
    assert.equal((await state(page)).pieces[wrong].spot, null, 'the piece is back in the tray');
    assert.match(await page.locator('#toast').textContent(), /in the way/);
    assert.ok(await page.locator('#toast.on').isVisible());
  });
});

test('pieces in the frame are still there after closing and opening the page', async () => {
  await withGame(3, async (page, session) => {
    await placeAtHome(page, 0);
    await placeAtHome(page, 2);
    const before = (await state(page)).pieces.map(piece => piece.spot);
    await page.goto(`${site.origin}/glasswright/`);
    await page.waitForFunction(() => window.glasswright && window.glasswright.game.debug().pieces.length > 0);
    await settle(page);
    assert.equal(await page.locator('#level-name').textContent(), 'Level 3');
    assert.deepEqual((await state(page)).pieces.map(piece => piece.spot), before);
    // starting again empties the frame, and that is remembered too
    await page.click('#restart');
    await page.click('#restart');
    await settle(page);
    assert.ok((await state(page)).pieces.every(piece => piece.spot === null));
    await page.reload();
    await page.waitForFunction(() => window.glasswright && window.glasswright.game.debug().pieces.length > 0);
    assert.ok((await state(page)).pieces.every(piece => piece.spot === null));
    assert.deepEqual(session.errors, []);
  });
});

test('turning the phone keeps every piece where it belongs', async () => {
  await withGame(9, async page => {
    await placeAtHome(page, 1);
    await page.setViewportSize({ width: 844, height: 390 });
    await settle(page);
    const { pieces, board, tray, view } = await state(page);
    assert.ok(Math.hypot(pieces[1].x - pieces[1].homeCentre[0], pieces[1].y - pieces[1].homeCentre[1]) < 1, 'the placed piece is on its spot');
    assert.ok(tray.x > view.w / 2, 'the tray moved to the side');
    for (const piece of pieces) {
      if (piece.spot) continue;
      const local = piece.x - (await page.locator('#board').boundingBox()).x;
      assert.ok(local > tray.x && local < tray.x + tray.w, 'loose pieces are in the tray');
    }
    assert.ok(board.unit > 10);
    await solveLevel(page);
    assert.equal((await state(page)).won, true);
  });
});

test('the level list: finished levels are lit, levels far ahead are locked, a click opens a level', async () => {
  await withGame(1, async page => {
    await solveLevel(page);
    await page.locator('#done').waitFor({ state: 'visible' });
    await page.click('#done-levels');
    await page.locator('.tile[data-level="20"]').waitFor();
    assert.equal(await page.locator('.chapter-block').count(), 1, 'only the chapter reached so far');
    assert.equal(await page.locator('.tile').count(), 20);
    assert.ok(await page.locator('.tile[data-level="1"].solved').isVisible());
    assert.equal(await page.locator('.tally').textContent(), '1 / 20');
    assert.equal(await page.locator('.tile[data-level="4"]').isDisabled(), false, 'three levels ahead are open');
    assert.equal(await page.locator('.tile[data-level="5"]').isDisabled(), true);
    assert.match(await page.locator('#coming').textContent(), /Lancet/);
    // every tile is the same size whatever its frame looks like
    const sizes = await page.locator('.tile').evaluateAll(tiles => tiles.map(tile => Math.round(tile.getBoundingClientRect().height)));
    assert.equal(new Set(sizes).size, 1, `tile heights ${[...new Set(sizes)]}`);

    await page.click('.tile[data-level="3"]');
    await settle(page);
    assert.equal(await page.locator('#menu').isVisible(), false);
    assert.equal(await page.locator('#level-name').textContent(), 'Level 3');
  });
});

test('the sound button remembers its setting', async () => {
  await withGame(1, async page => {
    assert.equal(await page.locator('#sound').getAttribute('aria-pressed'), 'true');
    await page.click('#sound');
    assert.equal(await page.locator('#sound').getAttribute('aria-pressed'), 'false');
    await page.reload();
    await page.waitForFunction(() => window.glasswright);
    assert.equal(await page.locator('#sound').getAttribute('aria-pressed'), 'false');
  });
});

test('big late levels fit a phone screen: frame and tray inside the canvas, pieces apart', async () => {
  for (const level of [80, 120, 170]) {
    await withGame(level, async page => {
      const { pieces, tray, view, board } = await state(page);
      const made = levelFor(level);
      assert.equal(pieces.length, made.pieces.length);
      assert.ok(board.unit >= 20, `level ${level}: frame cells are ${board.unit.toFixed(0)} px`);
      assert.ok(tray.unit >= 14, `level ${level}: tray cells are ${tray.unit.toFixed(0)} px`);
      assert.ok(tray.y + tray.h <= view.h + 1 && view.w === PHONE.width);
      const box = await page.locator('#board').boundingBox();
      for (const piece of pieces) {
        assert.ok(piece.y - box.y > tray.y && piece.y - box.y < tray.y + tray.h, `level ${level}: piece ${piece.id} is in the tray`);
      }
    });
  }
});
