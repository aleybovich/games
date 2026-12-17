// The game as part of the games hub: its card on the hub page, and playing with no network.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { settle, solveLevel, startBrowser, startSite, state } from './harness.mjs';

let site;
before(async () => { site = await startSite(); });
after(async () => { await site.close(); });

test('the hub page has a card that opens the game', async () => {
  const { browser, page, errors } = await startBrowser({ viewport: { width: 1100, height: 800 } });
  try {
    await page.goto(`${site.origin}/`);
    const card = page.locator('.card', { hasText: 'Glasswright' });
    await card.waitFor();
    assert.equal(await page.locator('#count').textContent(), '2 games');
    assert.ok(await card.locator('img').evaluate(image => image.complete && image.naturalWidth > 0), 'the cover picture loads');
    await card.locator('.play').click();
    await page.waitForFunction(() => window.glasswright && window.glasswright.game.debug().pieces.length > 0);
    assert.equal(await page.locator('#level-name').textContent(), 'Level 1');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('once the hub has been opened, the game starts and plays with no network', async () => {
  const { browser, page, errors } = await startBrowser({ offlineWorker: true });
  try {
    await page.goto(`${site.origin}/`);
    // the hub's worker saves every game; wait until this one's page is in its cache
    await page.waitForFunction(async () => Boolean(await caches.match('glasswright/index.html')), null, { timeout: 60000 });
    await page.waitForFunction(async () => Boolean(await caches.match('glasswright/js/levels.js')));
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    site.down = true;
    await page.goto(`${site.origin}/glasswright/`);
    await page.waitForFunction(() => window.glasswright && window.glasswright.game.debug().pieces.length > 0);
    await settle(page);
    await solveLevel(page);
    assert.equal((await state(page)).won, true);
    assert.deepEqual(errors, []);
  } finally {
    site.down = false;
    await browser.close();
  }
});
