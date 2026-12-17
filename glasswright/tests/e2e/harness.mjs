// Shared by the browser tests: a static server for the whole site and helpers that play the game.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Playwright is installed for the whole machine, which only `require` can find
const { chromium } = createRequire(import.meta.url)('playwright');

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

/** Serves the site folder (the hub and every game) on a free port. Set `down` to cut the network. */
export async function startSite() {
  const site = { down: false };
  const server = http.createServer((request, response) => {
    // "no network": the connection drops, as it would with the server out of reach
    if (site.down) { request.socket.destroy(); return; }
    const url = new URL(request.url, 'http://localhost');
    let file = path.join(SITE, decodeURIComponent(url.pathname));
    if (!file.startsWith(SITE)) { response.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    fs.readFile(file, (error, data) => {
      if (error) { response.writeHead(404).end('not found'); return; }
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      response.end(data);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  site.origin = `http://127.0.0.1:${server.address().port}`;
  site.close = () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
  return site;
}

export const PHONE = { width: 390, height: 780 };

/**
 * A browser with one page; page errors are collected in `errors`.
 * @param {{viewport?: {width:number,height:number}, deviceScaleFactor?: number, offlineWorker?: boolean}} [options]
 */
export async function startBrowser(options = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: options.viewport || PHONE,
    deviceScaleFactor: options.deviceScaleFactor || 1,
    serviceWorkers: options.offlineWorker ? 'allow' : 'block',
  });
  // web fonts are decoration; tests must not wait for the network
  await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
  return { browser, context, page, errors };
}

export async function openLevel(page, origin, level) {
  await page.goto(`${origin}/glasswright/?level=${level}`);
  await page.waitForFunction(() => window.glasswright && window.glasswright.game.debug().pieces.length > 0);
  await settle(page);
}

/** Waits until pieces have stopped moving and the layout matches the window. */
export async function settle(page) {
  const read = () => page.evaluate(() => {
    const game = window.glasswright.game.debug();
    const canvas = document.getElementById('board').getBoundingClientRect();
    return JSON.stringify([Math.round(canvas.width) === Math.round(game.view.w), game.pieces.map(piece => [piece.x, piece.y, piece.scale])]);
  });
  let before = await read();
  for (let i = 0; i < 80; i++) {
    await page.waitForTimeout(90);
    const now = await read();
    if (now === before && now.startsWith('[true')) return;
    before = now;
  }
  throw new Error('the pieces never came to rest');
}

/** The game's own view of things, with positions in page coordinates. */
export async function state(page) {
  const box = await page.locator('#board').boundingBox();
  const data = await page.evaluate(() => window.glasswright.game.debug());
  for (const piece of data.pieces) {
    piece.x += box.x;
    piece.y += box.y;
    piece.homeCentre = [piece.homeCentre[0] + box.x, piece.homeCentre[1] + box.y];
  }
  return data;
}

export async function dragPiece(page, id, toX, toY) {
  const piece = (await state(page)).pieces[id];
  await page.mouse.move(piece.x, piece.y);
  await page.mouse.down();
  await page.mouse.move(piece.x + 8, piece.y - 8, { steps: 2 });
  await page.mouse.move(toX, toY, { steps: 5 });
  await page.waitForTimeout(140);
  await page.mouse.move(toX, toY);
  await page.mouse.up();
  await settle(page);
}

/** Turns and flips a tray piece with the keyboard until it is in the pose of the level's own answer. */
export async function poseForHome(page, id) {
  for (let i = 0; i < 14; i++) {
    const piece = (await state(page)).pieces[id];
    if (piece.pose === piece.home.pose) return;
    await page.mouse.move(piece.x, piece.y);
    await page.keyboard.press(i === 6 ? 'f' : 'r');
    await settle(page);
  }
  throw new Error(`piece ${id} never reached its home pose`);
}

export async function placeAtHome(page, id) {
  await poseForHome(page, id);
  const piece = (await state(page)).pieces[id];
  await dragPiece(page, id, piece.homeCentre[0], piece.homeCentre[1]);
}

export async function solveLevel(page) {
  const { pieces } = await state(page);
  for (const piece of pieces) await placeAtHome(page, piece.id);
}

/** A finger on the canvas, as pointer events (the test browser has no touch screen). */
export function finger(page, id = 7) {
  const send = (type, x, y) => page.evaluate(([kind, px, py, pointerId]) => {
    const canvas = document.getElementById('board');
    canvas.dispatchEvent(new PointerEvent(kind, {
      pointerId, pointerType: 'touch', isPrimary: true, clientX: px, clientY: py, button: 0, bubbles: true, cancelable: true,
    }));
  }, [type, x, y, id]);
  return {
    down: (x, y) => send('pointerdown', x, y),
    move: (x, y) => send('pointermove', x, y),
    up: (x, y) => send('pointerup', x, y),
  };
}
