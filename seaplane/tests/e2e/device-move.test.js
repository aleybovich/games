// Moving the progress to another device (ARCHITECTURE 4.27, PLAN 61): Settings, Saved data, Export and Import.
// The round trip runs through the real camera path: the sender's code is filmed off its canvas, some frames are
// dropped and the rest shuffled, and the receiver's browser plays that film as its camera (tests/harness/fake-camera.mjs),
// read by the game's own QR reader. Where a test needs codes that no sender shows (a newer game's, a foreign one) the
// browser's own reader (BarcodeDetector, which headless Chromium on Linux lacks) is stood in for by one that hands
// over the texts the test gives it: the game's other reading path.
// A real camera looking at a real screen cannot be tested here: light, glare, focus and distance are for real devices.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { cameraArgs, removeFilm, writeFilm } from '../harness/fake-camera.mjs';
import { launchGame } from '../harness/game.mjs';
import { ensureQrLibraries } from '../harness/library-cache.mjs';
import {
  APP_LEVEL, DEVICE_SETTING_KEYS, FRAME, LOGBOOK, RULE_SETTING_KEYS, WORDS,
} from '../../js/features/devicemove/config.js';
import { createEncoder } from '../../js/features/devicemove/fountain-model.js';
import { frameText } from '../../js/features/devicemove/frame-text-model.js';
import { movedKeys, packPayload, payloadObject } from '../../js/features/devicemove/payload-model.js';
import { whenText } from '../../js/features/devicemove/summary-model.js';
import { heavySave, lightSave } from '../unit/helpers/heavy-save.js';

const ARTIFACTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const shot = name => path.join(ARTIFACTS, name);
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };
const FILM_SIDE = 480;
const FILM_FPS = 4;
// other test runs share the machine: nothing here waits for less
const WAIT_MS = 180000;
// the menu behind a dialog needs no new frame
const SHOT = { frames: 0, timeout: WAIT_MS };
const deflate = async bytes => new Uint8Array(zlib.deflateRawSync(bytes));

/** A save as the harness puts it into localStorage before the game loads. */
function asStorage(save) {
  return Object.fromEntries(Object.entries(save).map(([key, value]) => ['ff.' + key, JSON.stringify(value)]));
}

/** The settings of a device, which must stay its own: text size Medium, Fast graphics, the stick, a large map. */
const DEVICE_STORAGE = { 'ff.set.textSize': '"medium"', 'ff.session': '{"v":1,"camera":2,"mapBig":true}', 'ff.mapr': '1500', 'ff.set.tone': '"neutral"' };

const stored = (game, keys) => game.evaluate(list => Object.fromEntries(list.map(key => [key, localStorage.getItem('ff.' + key)])), keys);
const click = (game, selector) => game.evaluate(sel => document.querySelector(sel).click(), selector);
const dialogText = game => game.evaluate(() => {
  const dialog = document.querySelector('.dlg');
  return dialog ? dialog.innerText : null;
});

async function openSettings(game) {
  await game.evaluate(() => {
    window.SeaplaneSim.ui.selectMenuTab('settings');
    document.getElementById('saved-data').scrollIntoView();
  });
}

async function openExport(game) {
  await openSettings(game);
  await click(game, '[data-saved-data="devicemove-export"]');
  await game.page.waitForFunction(() => Number(document.querySelector('.dm-code-canvas').dataset.frame) >= 0, null, { timeout: WAIT_MS });
}

async function openImport(game) {
  await openSettings(game);
  await click(game, '[data-saved-data="devicemove-import"]');
}

const pressChoice = (game, label, value) => game.evaluate(([group, pick]) => {
  document.querySelector(`.dm-tune [aria-label="${group}"] [data-value="${pick}"]`).click();
}, [label, String(value)]);

/**
 * How long the export takes to show `frames` new frames, in milliseconds, measured in the page from one change of
 * the code to a later one.
 */
function timeFrames(game, frames) {
  return game.evaluate(count => new Promise(resolve => {
    const canvas = document.querySelector('.dm-code-canvas');
    const first = Number(canvas.dataset.frame);
    let from = 0;
    const timer = setInterval(() => {
      const shown = Number(canvas.dataset.frame) - first;
      if (shown >= 1 && !from) from = performance.now();
      if (shown < 1 + count) return;
      clearInterval(timer);
      resolve(performance.now() - from);
    }, 5);
  }), frames);
}

/** The export shows `fps` frames a second: never faster, and slower only as far as a busy machine makes it. */
async function assertSpeed(game, fps) {
  const frames = fps * 2;
  const took = await timeFrames(game, frames);
  const planned = (frames / fps) * 1000;
  assert.ok(took >= planned * 0.9 && took <= planned * 2.5, `${fps} frames a second: ${frames} frames in ${Math.round(took)} ms`);
}

/** Page side: a reload the page does by itself (after Replace, after Undo) is waited for like the harness's own. */
async function afterPageReload(game, action) {
  await Promise.all([game.page.waitForEvent('load', { timeout: 180000 }), action()]);
  await game.waitForMenu();
  await game.freeze(true);
}

/** Nothing reaches past the window's edge, and the dialog and what is in it are inside the window. */
async function assertFits(game, what) {
  const fit = await game.evaluate(() => {
    const box = node => {
      const r = node.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    };
    const body = document.querySelector('.dlg-body');
    return {
      window: [innerWidth, innerHeight], page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      dialog: box(document.querySelector('.dlg')), body: [body.scrollWidth, body.clientWidth, body.scrollHeight, body.clientHeight],
      buttons: [...document.querySelectorAll('.dlg-actions .btn')].map(box),
      inBody: [box(body)].concat([...body.querySelectorAll('button, canvas, video, table, p, li')].filter(node => node.offsetParent).map(box)),
    };
  });
  const [w, h] = fit.window;
  assert.ok(fit.page[0] <= w && fit.page[1] <= h, `${what}: the page does not scroll: ${fit.page}`);
  const inside = ([left, top, right, bottom]) => left >= 0 && top >= 0 && right <= w && bottom <= h;
  assert.ok(inside(fit.dialog), `${what}: the dialog is inside the window: ${fit.dialog}`);
  assert.ok(fit.body[0] <= fit.body[1], `${what}: no sideways scroll in the dialog: ${fit.body}`);
  assert.ok(fit.body[2] <= fit.body[3], `${what}: everything shows without scrolling: ${fit.body}`);
  assert.ok(fit.buttons.length > 0 && fit.buttons.every(inside), `${what}: the buttons are inside the window`);
  // nothing in the dialog is cut off at its side (a row of choices that is too wide would be)
  const [bodyLeft, , bodyRight] = fit.inBody[0];
  for (const [left, , right] of fit.inBody.slice(1)) assert.ok(left >= bodyLeft - 0.5 && right <= bodyRight + 0.5, `${what}: ${left}..${right} is inside ${bodyLeft}..${bodyRight}`);
}

/* ---------- filming the sender's code ---------- */

/**
 * Films `count` different frames of the export that is showing: each as it would look to a camera that sees the
 * screen in the middle of its picture, a square of grey values. -> [{ seed, grey (Buffer) }]
 */
async function filmCode(game, count) {
  const frames = await game.evaluate(async ([wanted, side]) => {
    const code = document.querySelector('.dm-code-canvas');
    const picture = document.createElement('canvas');
    picture.width = side;
    picture.height = side;
    const g = picture.getContext('2d', { willReadFrequently: true });
    const out = [];
    let last = null;
    while (out.length < wanted) {
      await new Promise(resolve => setTimeout(resolve, 15));
      if (code.dataset.frame === last) continue;
      last = code.dataset.frame;
      // a grey room, and the screen with the code filling 70 % of the picture, scaled as a lens would (smoothed)
      g.fillStyle = '#6a6f72';
      g.fillRect(0, 0, side, side);
      g.imageSmoothingEnabled = true;
      g.drawImage(code, side * 0.15, side * 0.15, side * 0.7, side * 0.7);
      const rgba = g.getImageData(0, 0, side, side).data;
      let grey = '';
      for (let i = 0; i < rgba.length; i += 4) grey += String.fromCharCode((rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8);
      out.push({ seed: Number(last), grey: btoa(grey) });
    }
    return out;
  }, [count, FILM_SIDE]);
  return frames.map(frame => ({ seed: frame.seed, grey: Buffer.from(frame.grey, 'base64') }));
}

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Drops about `share` of the items and shuffles the rest. */
function lossy(items, share, seed) {
  const next = random(seed);
  const kept = items.filter(() => next() >= share);
  for (let i = kept.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [kept[i], kept[j]] = [kept[j], kept[i]];
  }
  return kept;
}

/* ---------- codes that no sender shows ---------- */

/** Page side, before the game loads: the browser's own QR reader, handing over the texts the test puts in window.__codes. */
function fakeBarcodeDetector() {
  window.__codes = [];
  window.BarcodeDetector = class {
    static async getSupportedFormats() {
      return ['qr_code'];
    }

    async detect() {
      return window.__codes.length ? [{ rawValue: window.__codes.shift() }] : [];
    }
  };
}

async function launchWithReader(options) {
  const game = await launchGame(Object.assign({ boot: false, launchArgs: cameraArgs(null), permissions: ['camera'] }, options));
  await game.context.addInitScript(fakeBarcodeDetector);
  await game.boot();
  return game;
}

/**
 * Shows the texts to the reader, one at each of its looks, and waits until it has seen them all or has stopped
 * looking (the export was whole, or refused).
 */
async function showCodes(game, texts) {
  await game.evaluate(list => window.__codes.push(...list), texts);
  await game.page.waitForFunction(() => window.__codes.length === 0 || !document.querySelector('.dm-finder') || document.querySelector('.dm-finder').hidden, null, { timeout: WAIT_MS });
  await game.evaluate(() => window.__codes.splice(0));
}

/** The QR texts of an export of `object` (a payload object), frames 0 .. count - 1, at the default code size. */
async function textsOf(object, count) {
  const bytes = await packPayload(object, deflate);
  const encoder = createEncoder(bytes, FRAME.SIZES.find(size => size.id === FRAME.SIZE_DEFAULT).blockBytes);
  const frames = count || encoder.k + 3;
  return Array.from({ length: frames }, (unused, seed) => frameText(encoder.frame(seed), FRAME.FORMAT));
}

async function startCamera(game) {
  await click(game, '.dlg-actions [data-action="start"]');
  await game.page.waitForFunction(() => !document.querySelector('.dm-finder').hidden, null, { timeout: WAIT_MS });
}

const waitForError = game => game.page.waitForFunction(() => document.querySelector('.dm-status').dataset.kind === 'error', null, { timeout: WAIT_MS });

const waitForTitle = (game, title) => game.page.waitForFunction(
  wanted => document.querySelector('.dlg-title') && document.querySelector('.dlg-title').textContent === wanted, title, { timeout: WAIT_MS },
);

/* ---------- the tests ---------- */

test('the export: a large code on white that changes, what is sent, what to do on the other device; it fits a phone and a desktop', async () => {
  const save = heavySave();
  for (const [name, size, touch] of [['phone', PHONE, true], ['desktop', DESKTOP, false]]) {
    const game = await launchGame({ size, touch, scale: touch ? 2 : 1, storage: asStorage(save) });
    try {
      await openSettings(game);
      const buttons = await game.evaluate(() => [...document.querySelectorAll('#saved-data button')].filter(b => b.offsetParent).map(b => b.textContent));
      assert.deepEqual(buttons, [WORDS.exportButton, WORDS.importButton, 'Reset settings…', 'Reset saved data…'], 'no Undo without a backup');
      await openExport(game);
      const text = await dialogText(game);
      for (const step of WORDS.exportSteps) assert.ok(text.includes(step), step);
      assert.match(text, /This sends: \$48,350 · 4 aircraft · 2 captains · 150 docks found · \d+\.\d hours flown/);
      assert.ok(text.includes(WORDS.exportLogbookCut(LOGBOOK.KEEP_ENTRIES)), 'the logbook is cut, and it says so');
      assert.ok(!/load from phone/i.test(text));
      await assertFits(game, `export, ${name}`);

      // the code: black on white with its quiet zone, as large as the window lets it be
      const code = await game.evaluate(() => {
        const canvas = document.querySelector('.dm-code-canvas');
        const g = canvas.getContext('2d');
        const px = (x, y) => [...g.getImageData(x, y, 1, 1).data];
        const rect = canvas.getBoundingClientRect();
        const modulePx = canvas.width / (Number(canvas.dataset.modules) + 8);
        return {
          modules: Number(canvas.dataset.modules), side: rect.width, corner: px(1, 1), quiet: px(Math.floor(modulePx * 3.5), Math.floor(modulePx * 3.5)),
          finder: px(Math.floor(modulePx * 4.5), Math.floor(modulePx * 4.5)), modulePx, ratio: devicePixelRatio,
        };
      });
      assert.equal(code.modules, 77, 'the default code is QR version 15');
      assert.deepEqual(code.corner, [255, 255, 255, 255], 'white around the code');
      assert.deepEqual(code.quiet, [255, 255, 255, 255], 'a quiet zone of four modules');
      assert.deepEqual(code.finder, [0, 0, 0, 255], 'black on white');
      assert.equal(code.modulePx % 1, 0, 'every module a whole number of device pixels');
      assert.ok(code.side >= Math.min(size.width, size.height) * 0.68, `${name}: the code is large: ${code.side} px`);
      await game.screenshot(shot(`device-move-export-${name}.png`), SHOT);

      // it changes: about two frames a second
      await assertSpeed(game, FRAME.SPEED_DEFAULT);
      assert.equal(FRAME.SPEED_DEFAULT, 2);

      // Close stops it
      await click(game, '.dlg-actions [data-action="close"]');
      assert.equal(await dialogText(game), null);
      game.assertNoErrors();
    } finally {
      await game.close();
    }
  }
});

test('speed and code size on the export: the stream follows at once, the device remembers, the choices never travel', async () => {
  const game = await launchGame({ size: DESKTOP, storage: asStorage(heavySave()) });
  try {
    await openExport(game);
    const modules = () => game.evaluate(() => Number(document.querySelector('.dm-code-canvas').dataset.modules));
    const frame = () => game.evaluate(() => Number(document.querySelector('.dm-code-canvas').dataset.frame));
    const sizes = {};
    for (const size of FRAME.SIZES) {
      await game.page.waitForTimeout(600); // some frames of the cut before
      await pressChoice(game, WORDS.sizeLabel, size.id);
      sizes[size.id] = await modules();
      assert.equal(await frame(), 0, `${size.id}: a new cut starts at its first frame, at once`);
    }
    // the payload is cut into blocks of one length, so a code can be a version under its size's largest
    assert.equal(sizes.small, 57, 'Small: QR version 10');
    assert.equal(sizes.medium, 77, 'Medium: QR version 15');
    assert.ok(sizes.large === 93 || sizes.large === 97, `Large: QR version 19 or 20: ${sizes.large} modules`);
    await assertFits(game, 'export with the large code');

    await pressChoice(game, WORDS.speedLabel, 4);
    await assertSpeed(game, 4);
    const before = await frame();
    await pressChoice(game, WORDS.speedLabel, 1);
    assert.ok((await frame()) > before, 'a new speed goes on with the next frame, at once: the cut is not started again');
    await assertSpeed(game, 1);
    assert.deepEqual(await stored(game, [FRAME.SIZE_KEY, FRAME.SPEED_KEY]), { [FRAME.SIZE_KEY]: '"large"', [FRAME.SPEED_KEY]: '1' });
    for (const key of [FRAME.SIZE_KEY, FRAME.SPEED_KEY]) assert.ok(!movedKeys().includes(key) && DEVICE_SETTING_KEYS.includes(key), `${key} is a device setting`);

    // the device remembers
    await game.reload();
    await openExport(game);
    const pressed = await game.evaluate(() => [...document.querySelectorAll('.dm-tune [aria-pressed="true"]')].map(b => b.dataset.value));
    assert.deepEqual(pressed, ['1', 'large']);
    assert.equal(await modules(), sizes.large);

    // Escape closes the dialog and reaches nothing under it
    await game.page.keyboard.press('Escape');
    assert.equal(await dialogText(game), null);
    assert.equal(await game.evaluate(() => window.SeaplaneSim.mode()), 'menu');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('every setting of the Settings tab is either a rule of play that moves or a setting of the device that stays', async () => {
  const game = await launchGame();
  try {
    const keys = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      const before = new Set(sim.store.keys());
      // press another choice of every setting: each then saves under its key
      for (const row of document.querySelectorAll('#settings [data-setting]')) {
        const other = [...row.querySelectorAll('.seg button')].find(button => button.getAttribute('aria-pressed') !== 'true');
        if (other) other.click();
      }
      return { rows: document.querySelectorAll('#settings [data-setting]').length, saved: sim.store.keys().filter(key => !before.has(key) || key.indexOf('set.') === 0) };
    });
    assert.ok(keys.rows >= 20, `the settings were found: ${keys.rows}`);
    const settings = keys.saved.filter(key => key.indexOf('set.') === 0 || ['ctl', 'q', 'snd', 'res'].includes(key));
    assert.ok(settings.length >= keys.rows - 4, `their keys were saved: ${settings}`);
    for (const key of settings) {
      const lists = Number(RULE_SETTING_KEYS.includes(key)) + Number(DEVICE_SETTING_KEYS.includes(key));
      assert.equal(lists, 1, `${key} is on exactly one of the two lists (js/features/devicemove/config.js)`);
    }
    for (const key of RULE_SETTING_KEYS) assert.ok(settings.includes(key), `${key} is a setting the game has`);
  } finally {
    await game.close();
  }
});

test('the round trip through the camera: the question shows both saves, Cancel changes nothing, Replace gives the sender\'s progress, Undo brings the own one back', async () => {
  const sent = Object.assign(heavySave({ logEntries: 12 }), { 'set.wind': 'real', 'set.workLevel': 'normal' });
  const own = Object.assign(lightSave(), { 'set.wind': 'easy' });
  const sender = await launchGame({ size: DESKTOP, storage: asStorage(sent) });
  let film = null;
  let receiver = null;
  try {
    // the sender shows its code; it is filmed, 30 % of the frames are lost and the rest come in any order
    await openExport(sender);
    await pressChoice(sender, WORDS.speedLabel, 4);
    const sentStore = await stored(sender, movedKeys());
    const filmed = await filmCode(sender, 30);
    assert.equal(new Set(filmed.map(frame => frame.seed)).size, 30, 'thirty different frames');
    const kept = lossy(filmed, 0.3, 61);
    assert.ok(kept.length <= 24 && kept.length >= 16, `frames kept: ${kept.length}`);
    film = writeFilm(kept.map(frame => frame.grey), FILM_SIDE, FILM_FPS);
    await click(sender, '.dlg-actions [data-action="close"]');
    sender.assertNoErrors();

    // the receiver: a phone held upright, with its own progress and its own device settings
    receiver = await launchGame({
      size: PHONE, touch: true, scale: 2, storage: Object.assign(asStorage(own), DEVICE_STORAGE), launchArgs: cameraArgs(film), permissions: ['camera'],
    });
    // a rule of play the sender never set (put in here and not at the launch: the harness puts those back at every load)
    await receiver.evaluate(() => localStorage.setItem('ff.set.trim', '"manual"'));
    await receiver.reload();
    const deviceKeys = ['q', 'ctl', 'snd', 'set.textSize', 'set.tone', 'session', 'mapr'];
    const deviceBefore = await stored(receiver, deviceKeys);
    const ownStore = await stored(receiver, movedKeys().concat('backup'));
    assert.equal(ownStore.backup, null);

    await openImport(receiver);
    const intro = await dialogText(receiver);
    for (const step of WORDS.importSteps) assert.ok(intro.includes(step), step);
    assert.ok(intro.indexOf(WORDS.importSteps[0]) < intro.indexOf(WORDS.startCamera.toUpperCase()), 'what to do on the other device comes first');
    await assertFits(receiver, 'import, phone');
    await receiver.screenshot(shot('device-move-import-phone.png'), SHOT);

    await startCamera(receiver);
    assert.equal(await receiver.evaluate(() => document.querySelector('.dm-video').videoWidth), FILM_SIDE, 'the camera shows the film');
    await receiver.page.waitForFunction(() => /^Reading: \d+ of \d+$/.test(document.querySelector('.dm-status').textContent), null, { timeout: WAIT_MS });
    await assertFits(receiver, 'import with the camera, phone');
    await receiver.evaluate(() => { window.__camera = document.querySelector('.dm-video').srcObject.getVideoTracks()[0]; });
    assert.equal(await receiver.evaluate(() => window.__camera.readyState), 'live');
    await receiver.screenshot(shot('device-move-import-camera-phone.png'), SHOT);

    // everything read: the camera stops and the question is put, the two saves side by side
    await waitForTitle(receiver, WORDS.confirmTitle);
    assert.equal(await receiver.evaluate(() => window.__camera.readyState), 'ended', 'the camera is off');
    const table = await receiver.evaluate(() => [...document.querySelectorAll('.dm-table tr')].map(row => [...row.children].map(cell => cell.textContent)));
    assert.deepEqual(table[0], ['', WORDS.confirmHere, WORDS.confirmThere]);
    assert.deepEqual(table[1], ['Money', '$470', '$48,350']);
    assert.equal(table[2][1], '1 Beaver');
    assert.match(table[2][2], /2 Sea Eagle/);
    assert.deepEqual(table[3], ['Upgrades', '0 of 5', '5 of 5']);
    assert.deepEqual(table[4], ['Captains', '0', '2']);
    assert.deepEqual(table[5], ['Docks found', '1', '150']);
    assert.deepEqual(table[6], ['Jobs done', '1', '96']);
    assert.match(table[7].join('|'), /^Hours flown\|\d+\.\d h\|\d+\.\d h$/);
    assert.equal(table[8][0], 'Last played');
    assert.match(table[8][2], /^\d{1,2} Dec 2026, \d\d:\d\d$/, 'the newest of its flights and finds');
    assert.notEqual(table[8][1], table[8][2]);
    const question = await dialogText(receiver);
    assert.ok(question.includes(WORDS.confirmWarn), 'the warning that this device is overwritten');
    assert.ok(question.includes(WORDS.confirmBackup));
    assert.ok(!question.includes('Careful'), 'the other device is ahead: no stronger warning');
    const focus = await receiver.evaluate(() => document.activeElement.textContent);
    assert.equal(focus, WORDS.cancel, 'Cancel is the default');
    const actions = await receiver.evaluate(() => [...document.querySelectorAll('.dlg-actions .btn')].map(b => [b.textContent, b.classList.contains('dlg-warn')]));
    assert.deepEqual(actions, [[WORDS.cancel, false], [WORDS.replace, true]]);
    await assertFits(receiver, 'the question, phone');
    await receiver.screenshot(shot('device-move-confirm-phone.png'), SHOT);

    // Cancel: nothing changes
    await click(receiver, '.dlg-actions [data-action="cancel"]');
    assert.equal(await dialogText(receiver), null);
    assert.deepEqual(await stored(receiver, movedKeys().concat('backup')), ownStore);

    // again, and Replace: the sender's progress after the game loaded again, the device's settings its own
    await openImport(receiver);
    await startCamera(receiver);
    await waitForTitle(receiver, WORDS.confirmTitle);
    const replacedAt = Date.now();
    await afterPageReload(receiver, () => click(receiver, '.dlg-actions [data-action="replace"]'));
    await receiver.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
    const after = await stored(receiver, movedKeys());
    for (const key of ['career', 'landmarks', 'atmosphere', 'best.rings', 'set.wind', 'set.workLevel']) {
      assert.deepEqual(JSON.parse(after[key]), JSON.parse(sentStore[key]), `${key} is the sender's`);
    }
    assert.deepEqual(JSON.parse(after.flightlog), JSON.parse(sentStore.flightlog), 'the logbook, whole (it was within the budget)');
    assert.equal(ownStore['set.trim'], '"manual"');
    assert.equal(sentStore['set.trim'], null);
    assert.equal(after['set.trim'], null, 'a rule the sender had not set is not kept from before: replaced, not merged');
    const played = await receiver.evaluate(() => {
      const career = window.SeaplaneSim.service('career');
      return { money: career.money(), fleet: career.hangar().fleet.length, jobs: career.jobsDone(), start: document.getElementById('b-go').textContent, wind: window.SeaplaneSim.ui.getSetting('wind') };
    });
    assert.equal(played.money, 48350, 'the game plays on with the sender\'s money');
    assert.equal(played.jobs, 96);
    assert.ok(played.fleet >= 4, 'and its fleet');
    assert.equal(played.start, 'Continue');
    assert.equal(played.wind, 'real', 'and its rules of play');
    assert.deepEqual(await stored(receiver, deviceKeys), deviceBefore, 'controls, graphics, sound, text size, colour and the view are the device\'s own');
    assert.equal(await receiver.evaluate(() => document.documentElement.dataset.textSize), 'medium');

    // the backup, and Undo in Settings
    const backup = JSON.parse((await stored(receiver, ['backup'])).backup);
    assert.ok(backup.at >= replacedAt - 60000 && backup.at <= Date.now());
    for (const key of Object.keys(own)) assert.deepEqual(backup.keys[key], JSON.parse(ownStore[key]), `the backup holds this device's ${key}`);
    await openSettings(receiver);
    const undoLabel = WORDS.undoButton(whenText(backup.at));
    const undoShown = await receiver.evaluate(() => {
      const button = document.querySelector('[data-saved-data="devicemove-undo"]');
      return { text: button.textContent, hidden: button.hidden };
    });
    assert.deepEqual(undoShown, { text: undoLabel, hidden: false });
    await receiver.screenshot(shot('device-move-undo-phone.png'), SHOT);
    await receiver.setSize(DESKTOP);
    await openSettings(receiver);
    await receiver.screenshot(shot('device-move-undo-desktop.png'), SHOT);
    await receiver.setSize(PHONE);

    await click(receiver, '[data-saved-data="devicemove-undo"]');
    const undoText = await dialogText(receiver);
    assert.ok(undoText.includes(WORDS.undoText(whenText(backup.at))));
    assert.equal(await receiver.evaluate(() => document.activeElement.textContent), WORDS.cancel);
    await assertFits(receiver, 'the undo question, phone');
    await click(receiver, '.dlg-actions [data-action="cancel"]');
    assert.deepEqual(await stored(receiver, movedKeys()), after, 'Cancel: the imported progress stays');
    await click(receiver, '[data-saved-data="devicemove-undo"]');
    await afterPageReload(receiver, () => click(receiver, '.dlg-actions [data-action="undo"]'));
    assert.deepEqual(await stored(receiver, movedKeys().concat('backup')), ownStore, 'exactly this device\'s progress of before, and no backup left');
    assert.deepEqual(await stored(receiver, deviceKeys), deviceBefore);
    assert.equal(await receiver.evaluate(() => window.SeaplaneSim.service('career').money()), 470);
    await openSettings(receiver);
    assert.equal(await receiver.evaluate(() => document.querySelector('[data-saved-data="devicemove-undo"]').hidden), true, 'Undo is gone');
    receiver.assertNoErrors();
  } finally {
    await sender.close();
    if (receiver) await receiver.close();
    if (film) removeFilm(film);
  }
});

test('codes that are refused: a foreign one, a newer game\'s frames, a newer game\'s save; nothing changes', async () => {
  const own = lightSave();
  const game = await launchWithReader({ size: DESKTOP, storage: asStorage(own) });
  try {
    const before = await stored(game, movedKeys().concat('backup'));
    const keys = heavySave({ logEntries: 8 });

    // a QR code that is no export: said, and the reading goes on
    await openImport(game);
    await assertFits(game, 'import, desktop');
    await game.screenshot(shot('device-move-import-desktop.png'), SHOT);
    await startCamera(game);
    assert.equal(await game.evaluate(() => document.querySelector('.dm-status').textContent), WORDS.noCode);
    await showCodes(game, ['https://example.com/menu']);
    assert.equal(await game.evaluate(() => document.querySelector('.dm-status').textContent), WORDS.foreign);
    assert.equal(await game.evaluate(() => document.querySelector('.dm-finder').hidden), false, 'the camera stays on');

    // frames of a later format: the camera stops, "update first", Reload
    await showCodes(game, ['FF2:' + (await textsOf(payloadObject(keys, Date.now()), 1))[0].slice(4)]);
    await waitForError(game);
    assert.equal(await game.evaluate(() => document.querySelector('.dm-status').textContent), WORDS.newer);
    assert.deepEqual(await game.evaluate(() => [...document.querySelectorAll('.dlg-actions .btn')].map(b => b.textContent)), [WORDS.reload, WORDS.cancel]);
    assert.equal(await game.evaluate(() => document.querySelector('.dm-video').srcObject), null, 'the camera is off');
    await assertFits(game, 'newer game, desktop');
    await game.screenshot(shot('device-move-newer-desktop.png'), SHOT);
    await click(game, '.dlg-actions [data-action="cancel"]');

    // a whole export of a game with a later save level, and one whose career record is of a later version
    const laterLevel = Object.assign(payloadObject(keys, Date.now()), { app: APP_LEVEL + 1 });
    const laterRecord = payloadObject(Object.assign({}, keys, { career: Object.assign({}, keys.career, { v: 99 }) }), Date.now());
    for (const [what, object] of [['a later save level', laterLevel], ['a later career record', laterRecord]]) {
      await openImport(game);
      await startCamera(game);
      await showCodes(game, await textsOf(object));
      await waitForError(game);
      assert.equal(await game.evaluate(() => document.querySelector('.dm-status').textContent), WORDS.newer, what);
      assert.equal(await game.evaluate(() => document.querySelector('.dlg-title').textContent), WORDS.importTitle, `${what}: no question is put`);
      await click(game, '.dlg-actions [data-action="cancel"]');
    }

    // an export with no progress in it
    await openImport(game);
    await startCamera(game);
    await showCodes(game, await textsOf({ f: 1, app: APP_LEVEL, at: 1, keys: { 'set.wind': 'real' } }));
    await waitForError(game);
    assert.equal(await game.evaluate(() => document.querySelector('.dm-status').textContent), WORDS.badSave);
    assert.deepEqual(await game.evaluate(() => [...document.querySelectorAll('.dlg-actions .btn')].map(b => b.textContent)), [WORDS.tryAgain, WORDS.cancel]);
    await click(game, '.dlg-actions [data-action="cancel"]');

    // Reload on "update first" loads the game again
    await openImport(game);
    await startCamera(game);
    await showCodes(game, ['FF3:ABC']);
    await waitForError(game);
    await afterPageReload(game, () => click(game, '.dlg-actions [data-action="reload"]'));
    assert.deepEqual(await stored(game, movedKeys().concat('backup')), before, 'nothing was changed by any of it');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('the question on a desktop, read by the browser\'s own reader: progress as frames come, a stronger warning when this device is ahead', async () => {
  // this device has the heavy save and was played last; the other device sends a light one
  const game = await launchWithReader({ size: DESKTOP, storage: asStorage(heavySave()) });
  try {
    const before = await stored(game, movedKeys().concat('backup'));
    const texts = await textsOf(payloadObject(heavySave({ logEntries: 30 }), Date.now()), 0);
    const light = await textsOf(payloadObject(lightSave(), Date.now()), 30);
    assert.ok(texts.length >= 10, `an export of some frames: ${texts.length}`);
    await openImport(game);
    await startCamera(game);
    // half of another export: the bar is half way, and it says how far
    const half = Math.floor((texts.length - 3) / 2);
    await showCodes(game, texts.slice(0, half));
    const progress = await game.evaluate(() => ({
      status: document.querySelector('.dm-status').textContent, bar: document.querySelector('.dm-bar').getAttribute('aria-valuenow'),
      width: document.querySelector('.dm-bar b').style.width,
    }));
    assert.equal(progress.status, WORDS.reading(half, texts.length - 3));
    assert.equal(progress.bar, String(Math.round((half / (texts.length - 3)) * 100)));
    assert.equal(progress.width, progress.bar + '%');
    await assertFits(game, 'import with the camera, desktop');
    await game.screenshot(shot('device-move-import-camera-desktop.png'), SHOT);

    // the sender starts another export: after a few of its frames the reading follows it, and completes
    await showCodes(game, light);
    await waitForTitle(game, WORDS.confirmTitle);
    const question = await dialogText(game);
    assert.match(question, /Careful: this device has more money, aircraft, upgrades, captains, docks found, jobs done and hours flown and was played more recently than the other device\./);
    assert.ok(question.includes(WORDS.aheadLoss));
    assert.equal(await game.evaluate(() => document.querySelectorAll('.dm-strong').length), 1);
    assert.equal(await game.evaluate(() => document.activeElement.textContent), WORDS.cancel);
    await assertFits(game, 'the question, desktop');
    await game.screenshot(shot('device-move-confirm-desktop.png'), SHOT);

    // Tab stays in the dialog; Escape is Cancel
    await game.page.keyboard.press('Tab');
    assert.equal(await game.evaluate(() => document.activeElement.textContent), WORDS.replace);
    await game.page.keyboard.press('Tab');
    assert.equal(await game.evaluate(() => document.activeElement.textContent), WORDS.cancel);
    await game.page.keyboard.press('Escape');
    assert.equal(await dialogText(game), null);
    assert.deepEqual(await stored(game, movedKeys().concat('backup')), before);
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('a camera that is blocked says so, and the import can be tried again', async () => {
  const game = await launchGame({ size: PHONE, touch: true, storage: asStorage(lightSave()) });
  try {
    await game.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
    });
    await openImport(game);
    await click(game, '.dlg-actions [data-action="start"]');
    await waitForError(game);
    assert.equal(await game.evaluate(() => document.querySelector('.dm-status').textContent), WORDS.cameraDenied);
    assert.deepEqual(await game.evaluate(() => [...document.querySelectorAll('.dlg-actions .btn')].map(b => b.textContent)), [WORDS.tryAgain, WORDS.cancel]);
    await assertFits(game, 'camera blocked, phone');
    await game.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotFoundError'));
    });
    await click(game, '.dlg-actions [data-action="start"]');
    await game.page.waitForFunction(text => document.querySelector('.dm-status').textContent === text, WORDS.cameraMissing, { timeout: WAIT_MS });
    await click(game, '.dlg-actions [data-action="cancel"]');
    assert.equal(await dialogText(game), null);
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('the QR texts the game makes are read back by the reader library, at every code size', () => {
  const require = createRequire(import.meta.url);
  const libraries = ensureQrLibraries();
  const makeQr = require(libraries.maker);
  const jsQR = require(libraries.reader);
  for (const size of FRAME.SIZES) {
    // a payload of whole blocks: the largest frame this size makes
    const bytes = Uint8Array.from({ length: size.blockBytes * 11 }, (unused, i) => (i * 131 + 7) & 255);
    const text = frameText(createEncoder(bytes, size.blockBytes).frame(1), FRAME.FORMAT);
    const qr = makeQr(0, FRAME.QR_LEVEL);
    qr.addData(text, 'Alphanumeric');
    qr.make();
    const modules = qr.getModuleCount();
    assert.equal((modules - 17) / 4, size.qrVersion, `${size.id}: QR version ${size.qrVersion} at level ${FRAME.QR_LEVEL}`);
    const scale = 3;
    const side = (modules + 2 * FRAME.QUIET_MODULES) * scale;
    const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const row = Math.floor(y / scale) - FRAME.QUIET_MODULES;
        const column = Math.floor(x / scale) - FRAME.QUIET_MODULES;
        if (row >= 0 && column >= 0 && row < modules && column < modules && qr.isDark(row, column)) rgba.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
      }
    }
    const read = jsQR(rgba, side, side, { inversionAttempts: 'dontInvert' });
    assert.equal(read && read.data, text, `${size.id}: read back`);
    // and the block is the largest that fits: one byte more needs the next version
    const longer = makeQr(0, FRAME.QR_LEVEL);
    longer.addData(text + 'AA', 'Alphanumeric');
    longer.make();
    assert.ok(longer.getModuleCount() > modules, `${size.id}: ${size.blockBytes} bytes a block fill version ${size.qrVersion}`);
  }
});
