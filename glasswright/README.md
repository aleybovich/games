# Glasswright

A stained-glass puzzle on a grid of triangles: drag every piece of glass into the frame.
Static files, no build step and no dependencies. Open `index.html` through any web server.

## How it gets harder

Levels come in chapters of twenty (`CHAPTERS` in `js/levels.js`):

| Chapter | New |
| --- | --- |
| Transom | pieces stay as they lie; 2 to 6 pieces |
| Lancet | tap a piece to turn it |
| Tracery | bigger frames, more glass |
| Lattice | frames with gaps |
| Mirror | hold a piece to flip it |
| Rose Window | everything, up to 10 pieces |
| Cathedral, II, III... | no end; frames grow to 60 cells |

Level *n* is always the same puzzle. It is made when it is opened: a frame is drawn from a seeded
random number generator (a named figure or one grown with a symmetry), cut into pieces several
ways, and each cut is graded by counting its answers; later levels of a chapter take the cuts
with fewer answers.

## Files

- `js/tri.js` triangle grid: cells, neighbours, turning, mirroring
- `js/shapes.js` frame shapes; `js/levels.js` levels by number; `js/solver.js` the search behind grading and hints
- `js/game.js` the playfield (canvas, pointer, animation); `js/paint.js` how glass and lead are drawn
- `js/main.js` the page around it; `js/store.js` saved progress (this browser only); `js/audio.js` sounds
- `tools/make-art.mjs` photographs the game for the icons and the hub cover

## Tests

    npm run test:unit    # grid, shapes, solver, levels, hub file list
    npm run test:e2e     # plays the game in a browser (Playwright)

After changing any file here run `node ../seaplane/tools/gen-precache.mjs`, so the hub saves the
new version for offline play.
