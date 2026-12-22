// Watches the drawn picture for "flashes" with the game's own flash probe (js/core/flash-probe.js, ARCHITECTURE
// 4.4.7): the probe is switched on in the page, every drawn frame is read at its coarse grid, and on a hit the frames
// before, during and after it are saved as PNG next to what the probe logged.
//
//   const watch = await watchFlashes(game);            // probe on, clock = the watch's own (seconds of flight)
//   await watch.fly(8, { framesPerDraw: 6 });          // 8 s of flight, one drawn frame every 6 simulation frames
//   await watch.draw(0.1);                             // one more drawn frame, 0.1 s later (nothing simulated)
// Frames are drawn by the game's own renderFrame, with the simulated time as the frame time, so what the loop spreads
// over several frames (terrain joining, the water's height map upload, fades) shows as it does in play.
//   const { hits, trace } = await watch.report(dir, 'take-off');   // PNGs of each hit, the per-frame trace
//
// Software GL draws about a frame a second, so a flight is drawn at a few frames per simulated second; a flash of
// half a second still covers several of them.
import fs from 'node:fs';
import path from 'node:path';

/** Page side: keeps the last pictures and the per-frame trace, and cuts out the pictures of each hit. */
function installWatch(keepFrames) {
  setFlashProbe(true);
  const w = { t: 0, ring: [], trace: [], hits: [], keepPictures: true };
  window.__flashWatch = w;
  flashProbe.clock = () => w.t;
  flashProbe.onSample = (probe, tiles, tags, record) => {
    const frame = flashFrameStats(tiles);
    const entry = {
      t: w.t, white: frame.white, lum: frame.lum, tags,
      tiles: tiles.map(x => +x.white.toFixed(2)), spread: tiles.map(x => +x.spread.toFixed(1)), // per tile, row by row
    };
    w.trace.push(entry);
    w.ring.push({ t: w.t, white: frame.white, png: w.keepPictures ? canvas.toDataURL('image/png') : null });
    while (w.ring.length > keepFrames) w.ring.shift();
    if (!record) return;
    const hit = record.hit;
    const before = w.ring.filter(f => f.t < hit.startT).pop() || w.ring[0];
    const during = w.ring.filter(f => f.t >= hit.startT && f.t < hit.endT).sort((a, b) => b.white - a.white)[0] || before;
    const after = w.ring[w.ring.length - 1];
    w.hits.push({ line: record.line, state: record.state, events: record.events, hit, pictures: [before, during, after] });
  };
}

function savePng(file, dataUrl) {
  fs.writeFileSync(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
}

export async function watchFlashes(game, { keepFrames = 24 } = {}) {
  await game.evaluate(installWatch, keepFrames);
  let saved = 0;
  const watch = {
    /**
     * Draws one frame, `dtS` seconds after the last on the watch's clock; nothing is simulated. The frame is drawn as
     * the game's own loop draws it (renderFrame with dtS as the time since the last frame), not through
     * sim.debug.renderFrames: that lets the terrain settle and uploads the water's height map first, which the loop
     * does not do.
     */
    draw(dtS = 1 / 60) {
      return game.evaluate(dt => {
        window.__flashWatch.t += dt;
        renderFrame(dt);
      }, dtS);
    },
    /** Flies `seconds` and draws a frame every `framesPerDraw` simulation frames (1/60 s each), as the loop would. */
    async fly(seconds, { framesPerDraw = 6 } = {}) {
      const draws = Math.round(seconds * 60 / framesPerDraw);
      for (let i = 0; i < draws; i++) {
        const mode = await game.evaluate(n => {
          const debug = window.SeaplaneSim.debug;
          for (let k = 0; k < n; k++) debug.frame(1 / 60);
          window.__flashWatch.t += n / 60;
          renderFrame(n / 60);
          return window.SeaplaneSim.mode();
        }, framesPerDraw);
        if (mode !== 'fly') break;
      }
    },
    /** The hits so far (without their pictures) and the per-frame trace. With `dir`, each new hit's three pictures are saved there. */
    async report(dir, label = 'flash') {
      const { hits, trace } = await game.evaluate(() => {
        const w = window.__flashWatch;
        return { hits: w.hits, trace: w.trace };
      });
      if (dir) {
        fs.mkdirSync(dir, { recursive: true });
        for (const hit of hits.slice(saved)) {
          const stem = path.join(dir, `${label}-hit${++saved}`);
          ['before', 'during', 'after'].forEach((name, i) => {
            if (hit.pictures[i] && hit.pictures[i].png) savePng(`${stem}-${name}.png`, hit.pictures[i].png);
          });
          fs.writeFileSync(`${stem}.json`, JSON.stringify({ line: hit.line, state: hit.state, events: hit.events, hit: hit.hit }, null, 1));
        }
      }
      return { hits: hits.map(h => ({ line: h.line, state: h.state, events: h.events, hit: h.hit })), trace };
    },
    /** Saves the newest picture of the ring. */
    async savePicture(file) {
      const png = await game.evaluate(() => {
        const ring = window.__flashWatch.ring;
        return ring.length ? ring[ring.length - 1].png : null;
      });
      if (png) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        savePng(file, png);
      }
      return file;
    },
  };
  return watch;
}
