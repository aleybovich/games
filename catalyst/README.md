# Catalyst: Cellular Balance

A 3D enzyme puzzle in the browser. Drag molecules into the enzyme pockets they fit, keep the cell's
energy up, clear the toxic waste. Static site, no build: open `index.html` through any web server.

- `docs/PLAN.md`: what we are building, decisions, what is next
- `docs/ARCHITECTURE.md`: code layout, the game API, how to add molecules, enzymes and waves
- `npm test`: unit tests (Node) and e2e tests (headless Chromium)
- `node tools/gen-precache.mjs`: after adding or removing files (hub offline list)
