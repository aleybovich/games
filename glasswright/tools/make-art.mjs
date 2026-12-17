#!/usr/bin/env node
// Makes the pictures that are not drawn at run time: the app icons and the cover on the games hub.
//   node tools/make-art.mjs
// Both are photographs of the game itself (tools/icon.html, and a level half way through), so they
// follow the game's look. Run it again after changing how glass is painted.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dragPiece, openLevel, placeAtHome, poseForHome, settle, startBrowser, startSite, state } from '../tests/e2e/harness.mjs';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ICONS = [
  { file: 'icons/icon-192.png', size: 192, fill: 0.86 },
  { file: 'icons/icon-512.png', size: 512, fill: 0.86 },
  { file: 'icons/apple-touch-icon.png', size: 180, fill: 0.8 },
  // maskable icons are cropped to a circle or squircle: keep the window inside the safe middle
  { file: 'icons/maskable-512.png', size: 512, fill: 0.62 },
];
const COVER = { level: 106, width: 1280, height: 720, placed: 4, quality: 90 };
const COVERS = [{ file: 'cover.jpg', scale: 1 }, { file: 'cover-640.jpg', scale: 0.5 }];

const site = await startSite();
try {
  for (const icon of ICONS) {
    const session = await startBrowser({ viewport: { width: icon.size, height: icon.size } });
    await session.page.goto(`${site.origin}/glasswright/tools/icon.html?size=${icon.size}&fill=${icon.fill}`);
    await session.page.waitForFunction(() => document.title === 'ready');
    await session.page.locator('#icon').screenshot({ path: path.join(GAME_DIR, icon.file) });
    await session.browser.close();
    console.log('wrote', icon.file);
  }
  for (const cover of COVERS) {
    const session = await startBrowser({ viewport: { width: COVER.width, height: COVER.height }, deviceScaleFactor: cover.scale });
    const { page } = session;
    await openLevel(page, site.origin, COVER.level);
    // the picture is of the playfield only
    await page.addStyleTag({ content: '.bar,.tip{display:none!important}' });
    await settle(page);
    const { pieces } = await state(page);
    for (const piece of pieces.slice(0, COVER.placed)) await placeAtHome(page, piece.id);
    // one more piece caught in the air, about to drop into its place
    const next = pieces[COVER.placed];
    await poseForHome(page, next.id);
    const held = (await state(page)).pieces[next.id];
    await page.mouse.move(held.x, held.y);
    await page.mouse.down();
    await page.mouse.move(held.x - 10, held.y - 10, { steps: 2 });
    await page.mouse.move(held.homeCentre[0] + 26, held.homeCentre[1] + 30, { steps: 6 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(GAME_DIR, cover.file), type: 'jpeg', quality: COVER.quality });
    await page.mouse.up();
    await session.browser.close();
    console.log('wrote', cover.file, `${fs.statSync(path.join(GAME_DIR, cover.file)).size >> 10} KB`);
  }
} finally {
  await site.close();
}
