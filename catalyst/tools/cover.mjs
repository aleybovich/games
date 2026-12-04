#!/usr/bin/env node
// Renders the hub cover pictures (cover.jpg 1280x720, cover-640.jpg 640x360): a posed moment of
// play with the HUD hidden. node tools/cover.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../tests/harness/game.mjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const [file, scale] of [['cover.jpg', 1], ['cover-640.jpg', 0.5]]) {
  const g = await launchGame({ size: { width: 1280, height: 720 }, scale });
  await g.eval(c => {
    document.getElementById('hud').style.display = 'none';
    c.game.start(2);
  });
  await g.advance(4);
  await g.eval(c => {
    const [hk, pdh, cat] = ['hexokinase', 'pdh', 'catalase'].map(k => c.game.state.enzymes.find(e => e.kind === k));
    const put = (enz, kind) => { const s = c.game.sitePosition(enz); const m = c.game.spawn(kind, { x: s.x + 1.5, y: s.y + 1, z: 0 }); c.game.hold(m.id); c.game.moveHeld(s.x, s.y); };
    put(pdh, 'pyruvate');
    put(cat, 'peroxide');
    // a sugar on its way in, held near the tagger
    const m = c.game.spawn('glucose', { x: -1.6, y: 2.4, z: 0 });
    c.game.hold(m.id);
    const s = c.game.sitePosition(hk);
    c.game.moveHeld(s.x + 1.3, s.y + 1.5);
  });
  await g.advance(1.45);
  await g.page.screenshot({ path: path.join(GAME, file), type: 'jpeg', quality: 86 });
  console.log(file, g.errors.join(' | '));
  await g.close();
}
