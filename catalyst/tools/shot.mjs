#!/usr/bin/env node
// Takes screenshots of the game for review: node tools/shot.mjs [outDir]
// Plays a short scripted scene in each shot so it shows something happening.
import path from 'node:path';
import { launchGame } from '../tests/harness/game.mjs';

const out = process.argv[2] || path.resolve('tests/artifacts');
const shots = [
  { name: 'intro', size: 'desktop', run: async g => { await g.advance(1.5); } },
  { name: 'wave2-drag', size: 'desktop', run: async g => {
    await g.eval(c => { document.getElementById('intro').hidden = true; c.game.start(1); });
    await g.advance(6);
    // pick the first glucose and hold it near the sugar tagger, as if being dragged
    await g.eval(c => {
      const m = c.game.state.molecules.find(x => x.kind === 'glucose') || c.game.spawn('glucose', { x: -6, y: 2, z: 0 });
      c.game.hold(m.id);
      const e = c.game.state.enzymes[0];
      c.game.moveHeld(e.pos.x + 1.6, e.pos.y + 1.4);
    });
    await g.advance(0.6);
  } },
  { name: 'wave3-catalysis', size: 'desktop', run: async g => {
    await g.eval(c => { document.getElementById('intro').hidden = true; c.game.start(2); });
    await g.advance(5);
    await g.eval(c => {
      const pdh = c.game.state.enzymes.find(e => e.kind === 'pdh');
      const s = c.game.sitePosition(pdh);
      const m = c.game.spawn('pyruvate', { x: s.x + 2, y: s.y, z: 0 });
      c.game.hold(m.id); c.game.moveHeld(s.x, s.y);
    });
    await g.advance(1.15);
  } },
  { name: 'phone', size: 'phone', run: async g => {
    await g.eval(c => { document.getElementById('intro').hidden = true; c.game.start(1); });
    await g.advance(6);
  } },
];
for (const s of shots) {
  const g = await launchGame({ size: s.size, scale: 1 });
  await s.run(g);
  const file = await g.screenshot(s.name);
  console.log(file, g.errors.length ? 'ERRORS: ' + g.errors.join(' | ') : '');
  await g.close();
}
