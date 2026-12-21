// How large the export's code and the import's camera picture are drawn, and the two choices of the export
// (js/features/devicemove/layout-model.js, ARCHITECTURE 4.27).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODE, FRAME, LIBS, VIEWFINDER } from '../../js/features/devicemove/config.js';
import { FRAME_HEADER_BYTES } from '../../js/features/devicemove/fountain-model.js';
import { codeRaster, codeSidePx, isWide, sizeChoice, speedChoice, viewfinderSidePx } from '../../js/features/devicemove/layout-model.js';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the code is as large as the window lets it be: beside the words in a wide window, above them in a tall one', () => {
  assert.equal(isWide(1280, 720), true);
  assert.equal(isWide(390, 844), false);
  assert.equal(codeSidePx(390, 844), 390 - CODE.COLUMN_CHROME_PX, 'a phone held upright: the width of the dialog');
  assert.equal(codeSidePx(844, 390), 390 - CODE.ROW_CHROME_PX, 'a phone held sideways: the height left under the title');
  assert.equal(codeSidePx(1280, 720), CODE.MAX_SIDE_PX, 'a desktop: the largest');
  assert.equal(codeSidePx(1100, 620), 620 - CODE.ROW_CHROME_PX);
  assert.equal(codeSidePx(700, 600), 700 - CODE.TEXT_WIDTH_PX - CODE.ROW_SIDE_CHROME_PX, 'a narrow wide window: the words keep their width');
  assert.equal(codeSidePx(200, 200), CODE.MIN_SIDE_PX, 'never smaller than the smallest');
  assert.equal(codeSidePx(360, 500), 500 - CODE.COLUMN_TEXT_PX < CODE.MIN_SIDE_PX ? CODE.MIN_SIDE_PX : 500 - CODE.COLUMN_TEXT_PX);
  assert.equal(codeSidePx(390.6, 844.2) % 1, 0, 'whole pixels');
});

test('the camera picture is a square as wide as the dialog, and leaves room for the words and the buttons', () => {
  assert.equal(viewfinderSidePx(390, 844), 390 - CODE.COLUMN_CHROME_PX);
  assert.equal(viewfinderSidePx(1280, 720), VIEWFINDER.MAX_SIDE_PX);
  assert.equal(viewfinderSidePx(844, 390), VIEWFINDER.MIN_SIDE_PX, 'a phone held sideways: small, but there');
  assert.equal(viewfinderSidePx(1100, 620), 620 - VIEWFINDER.CHROME_PX);
});

test('every module of the code is a whole number of device pixels, with the quiet zone around it', () => {
  // Medium (77 modules), a phone of 3 device pixels a CSS pixel, 352 CSS pixels: 85 modules across, 12 px each
  const phone = codeRaster(77, 352, 3);
  assert.deepEqual(phone, { modulePx: 12, canvasPx: 85 * 12, cssPx: (85 * 12) / 3 });
  assert.ok(phone.cssPx <= 352);
  // a desktop at 1: 560 px, 6 px a module
  assert.deepEqual(codeRaster(77, 560, 1), { modulePx: 6, canvasPx: 510, cssPx: 510 });
  assert.deepEqual(codeRaster(97, 560, 1), { modulePx: 5, canvasPx: 525, cssPx: 525 }, 'Large on a desktop');
  assert.deepEqual(codeRaster(57, 560, 2), { modulePx: 17, canvasPx: 65 * 17, cssPx: (65 * 17) / 2 });
  // never less than a pixel a module, also with a pixel ratio that is no number
  assert.equal(codeRaster(97, 60, 1).modulePx, 1);
  assert.equal(codeRaster(77, 352, 0).modulePx, 4);
  assert.equal(codeRaster(77, 352, NaN).modulePx, 4);
  assert.equal(FRAME.QUIET_MODULES, 4, 'the quiet zone the QR standard asks for');
});

test('the smallest module on a phone held upright is large enough for a camera at every code size', () => {
  // 390 CSS pixels wide at 2 or 3 device pixels: Large (97 modules) still has 3 CSS pixels a module
  for (const size of FRAME.SIZES) {
    const modules = 17 + 4 * size.qrVersion;
    for (const ratio of [2, 3]) {
      const raster = codeRaster(modules, codeSidePx(390, 844), ratio);
      assert.ok(raster.modulePx / ratio >= 3, `${size.id} at ${ratio}x: ${raster.modulePx / ratio} CSS px a module`);
    }
  }
});

test('the choices of the export: three code sizes and three speeds; anything else is the default', () => {
  assert.deepEqual(FRAME.SIZES.map(size => [size.id, size.label, size.qrVersion]), [['small', 'Small', 10], ['medium', 'Medium', 15], ['large', 'Large', 20]]);
  assert.deepEqual(FRAME.SPEEDS, [1, 2, 4]);
  assert.equal(FRAME.SPEED_DEFAULT, 2, 'two frames a second: a laptop camera reads them');
  assert.equal(sizeChoice('small').blockBytes, 189);
  assert.equal(sizeChoice('large').blockBytes, 629);
  for (const unknown of [null, undefined, 'huge', 3, {}]) assert.equal(sizeChoice(unknown).id, 'medium');
  assert.equal(sizeChoice('medium').qrVersion, 15, 'the default: QR version 15, 77 modules a side');
  assert.equal(speedChoice(1), 1);
  assert.equal(speedChoice(4), 4);
  for (const unknown of [null, undefined, 6, '2', 0, NaN]) assert.equal(speedChoice(unknown), 2);
});

test('a full frame of each size fills its QR version at level M and no more', () => {
  // QR alphanumeric capacity at level M (ISO 18004, table 7) of versions 10, 15 and 20
  const capacity = { 10: 311, 15: 600, 20: 970 };
  const PREFIX_CHARS = 4; // 'FF1:'
  const chars = bytes => Math.floor(bytes / 2) * 3 + (bytes % 2) * 2; // base45
  for (const size of FRAME.SIZES) {
    const frame = FRAME_HEADER_BYTES + size.blockBytes;
    assert.ok(PREFIX_CHARS + chars(frame) <= capacity[size.qrVersion], `${size.id} fits version ${size.qrVersion}`);
    assert.ok(PREFIX_CHARS + chars(frame + 1) > capacity[size.qrVersion], `${size.id}: one byte more does not`);
  }
});

test('the two QR libraries are saved for offline play by both service workers', () => {
  for (const file of ['sw.js', path.join('..', 'sw.js')]) {
    const source = fs.readFileSync(path.join(GAME_DIR, file), 'utf8');
    const libs = source.slice(source.indexOf('const LIBS = ['), source.indexOf('];', source.indexOf('const LIBS = [')));
    for (const url of Object.values(LIBS)) assert.ok(libs.includes(JSON.stringify(url)), `${file} saves ${url}`);
  }
  for (const url of Object.values(LIBS)) assert.match(url, /^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/[a-z-]+\/\d+\.\d+\.\d+\//, 'an exact version from cdnjs');
});
