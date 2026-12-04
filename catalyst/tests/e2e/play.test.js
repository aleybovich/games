// Plays the real game in headless Chromium with real pointer events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

test('boots to the intro with no errors, Start begins wave 1', async () => {
  const g = await launchGame();
  try {
    const s = await g.state();
    assert.equal(s.status, 'intro');
    assert.equal(await g.page.isVisible('#intro'), true);
    await g.page.click('#btn-start');
    assert.equal((await g.state()).status, 'playing');
    assert.equal(await g.page.isVisible('#intro'), false);
    await g.advance(1);
    g.assertNoErrors();
  } finally { await g.close(); }
});

test('dragging a sugar into the pocket with the mouse converts it and scores', async () => {
  const g = await launchGame();
  try {
    await g.page.click('#btn-start');
    // a still glucose well clear of the enzyme, so the test does not chase a moving target
    const target = await g.eval(c => {
      const m = c.game.spawn('glucose', { x: -5, y: 2.5, z: 0 });
      m.life = 1e9;
      const e = c.game.state.enzymes[0];
      const site = c.game.sitePosition(e);
      return { id: m.id, from: c.debug.toScreen(-5, 2.5, 0), to: c.debug.toScreen(site.x, site.y, 0.9) };
    });
    await g.advance(0.3);
    const from = await g.eval((c, id) => { const m = c.game.byId(id); return c.debug.toScreen(m.pos.x, m.pos.y, m.pos.z); }, target.id);
    await g.page.mouse.move(from.x, from.y);
    await g.page.mouse.down();
    assert.equal((await g.state()).heldId, target.id, 'the molecule is in hand');
    await g.page.mouse.move(target.to.x, target.to.y, { steps: 12 });
    await g.page.mouse.up();
    await g.advance(3);
    const s = await g.state();
    assert.equal(s.made.hexokinase, 1);
    assert.ok(s.score >= 100);
    assert.match(await g.page.textContent('#banner-text'), /Bound and converted/);
    assert.equal(await g.page.textContent('#goals li b'), '1 / 3');
    await g.screenshot('e2e-converted');
    g.assertNoErrors();
  } finally { await g.close(); }
});

test('a wrong molecule bounces off with an explanation', async () => {
  const g = await launchGame();
  try {
    await g.page.click('#btn-start');
    const r = await g.eval(c => {
      const e = c.game.state.enzymes[0];
      const site = c.game.sitePosition(e);
      const m = c.game.spawn('ribose', { x: site.x + 3, y: site.y, z: 0 });
      c.game.hold(m.id);
      c.game.moveHeld(site.x + 1, site.y);
      return c.game.release();
    });
    assert.equal(r.reason, 'shape');
    await g.advance(0.5);
    assert.match(await g.page.textContent('#banner-text'), /Shape mismatch/);
    g.assertNoErrors();
  } finally { await g.close(); }
});

test('running out of energy shows the result card; Play again restarts', async () => {
  const g = await launchGame();
  try {
    await g.page.click('#btn-start');
    await g.eval(c => { c.game.state.stability = 0.5; });
    await g.advance(1.5);
    assert.equal((await g.state()).status, 'lost');
    await g.page.waitForSelector('#result:not([hidden])');
    assert.match(await g.page.textContent('#result-title'), /collapsed/);
    await g.page.click('#result-go');
    const s = await g.state();
    assert.equal(s.status, 'playing');
    assert.equal(s.wave, 0);
    g.assertNoErrors();
  } finally { await g.close(); }
});

test('fits a phone screen in portrait and landscape', async () => {
  for (const size of ['phone', 'portrait']) {
    const g = await launchGame({ size });
    try {
      await g.page.click('#btn-start');
      await g.advance(2);
      const overflow = await g.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `${size}: no sideways scroll`);
      // every enzyme is on screen
      const inView = await g.eval(c => c.game.state.enzymes.every(e => {
        const p = c.debug.toScreen(e.pos.x, e.pos.y, e.pos.z);
        return p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < innerHeight;
      }));
      assert.ok(inView, `${size}: enzymes visible`);
      await g.screenshot('e2e-' + size);
      g.assertNoErrors();
    } finally { await g.close(); }
  }
});
