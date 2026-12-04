# Catalyst: architecture

How the code is laid out and the rules for adding to it. `PLAN.md` says what we are building.
If the code and this file disagree, that is a bug: fix one of them in the same change.

## 1. Principles

- **Static site, no build step.** ES modules straight from `js/`. three.js 0.160 comes from jsDelivr
  through the import map in `index.html` (`three`, `three/addons/`). Nothing to install to play.
- **The game is a pure model.** `js/model/` has no three.js and no DOM. It runs in Node, is
  deterministic (seeded RNG, fixed 1/60 s ticks) and is where every rule lives. Views only read it.
- **Views read, input asks.** Scene and HUD code reads `game.state` each frame and listens to game
  events. The only ways to change the game are its methods (`hold`, `moveHeld`, `release`,
  `start`, `nextWave`, `restart`, `pause`, `setLayout`).
- **No allocation per frame** in the render loop: pooled particles, shared geometries and
  materials, vectors reused.
- Plain-English text lives in one file (`js/model/copy.js`).

## 2. File map

```
catalyst/
  index.html            markup (HUD, overlays), import map, one module script
  css/base.css          all styles; [data-layout="portrait"] rules for tall screens
  js/main.js            boot: builds everything, runs the frame loop, exposes window.Catalyst
  js/model/             pure game logic (unit-tested in Node)
    catalog.js          molecule and enzyme kinds: shape, charge, colours, products, plain names
    fit.js              checkFit (the lock-and-key rule), sitePosition, enzymeSpeed (temp / pH)
    levels.js           the waves; LAYOUTS and placeEnzyme (landscape / portrait)
    game.js             createGame(): state, events, waves, motion, binding, catalysis, scoring
    copy.js             every sentence the game says
    rng.js              seeded random numbers
  js/scene/             three.js
    stage.js            renderer, camera framing, lights, bloom, cellular backdrop
    enzyme-view.js      procedural two-lobed protein, induced-fit hinge, active-site lock ring
    molecule-view.js    ball-and-stick molecules tinted by kind, halo, charge ring
    structures.js       atom layouts per molecule kind, pocket outlines (pure data)
    effects.js          spark bursts, shockwave rings, the drag tether
    input.js            pointer picking and dragging on a camera-facing plane
    textures.js         shared procedural textures
  js/ui/
    hud.js              meter, score, objective, banner, floating labels, overlays
    audio.js            synthesized Web Audio cues
  tests/unit/           node --test, no browser
  tests/e2e/            node --test + headless Chromium (real pointer events)
  tests/harness/        game.mjs (launch, advance, screenshot), routes.mjs, three-cache.mjs
  tools/shot.mjs        review screenshots       tools/cover.mjs   hub cover pictures
  tools/gen-precache.mjs   Catalyst's part of the hub service worker (../sw.js)
  tools/artifact-page.mjs  a claude.ai Artifact version of the page, for quick previews
```

## 3. Units and axes

World units are arbitrary ("a molecule is about 1"). +x right, +y up, +z toward the camera. The
play area is `state.bounds` half-sizes around the origin (`LAYOUTS` in `levels.js`). Enzymes are
written in landscape coordinates; `placeEnzyme` turns them a quarter turn on tall screens. Time is
seconds. Stability is 0..100.

## 4. The game API (`createGame({ seed, layout, levels })`)

State (`game.state`, read-only outside the model):

```
status     'intro' | 'playing' | 'paused' | 'cleared' | 'lost' | 'won'
wave, level, time, waveTime, stability, score, streak, bestStreak
made       { [enzymeKind]: reactions this wave }        level.goal has the targets
enzymes    [{ id, kind, pos, home, phase, phaseT, closed (0 open .. 1 shut), boundId,
              needsCofactor, cofactorLoaded, speed (0..1) }]
molecules  [{ id, kind, role, pos, vel, state, age, life, enzymeId, fade }]
           state: free | held | bounce | leaving | docking | cofactor | export
heldId, message { text, tone: info|good|warn|bad, id }, layout, bounds, speed
```

Enzyme phases: `open → binding (0.3 s) → closing (0.5 s, induced fit) → catalyzing (catalysis /
speed) → releasing (0.55 s) → open`. Products spawn at the start of `releasing`.

Methods: `start(wave)`, `restart()`, `nextWave()`, `pause(bool)`, `step(dt)` (real time, split
into ticks), `tick(dt)`, `setLayout(name)`, `hold(id)`, `moveHeld(x, y)` (snaps into a matching
pocket within `RADIUS.snap`), `release()` (binds or bounces within `RADIUS.capture`),
`preview(id)` (nearest site and whether it fits), `isPickable`, `byId`, `enzymeById`,
`sitePosition(enz)`, `goalMet()`, `spawn(kind, at, vel)` (tests / debug).

Events (`game.on(name, fn)` returns an unsubscribe): `wave-start`, `spawn`, `remove`, `hold`,
`drop`, `dock`, `cofactor`, `reject {reason}`, `phase`, `convert {products, points, streak}`,
`expire`, `streak-lost`, `message`, `wave-clear`, `won`, `lost`, `layout`. A listener that
throws is logged and the others still run.

Fit reasons (`checkFit`): `shape`, `charge`, `needs-cofactor`, `cofactor-full`, `busy`, `product`.
Shape is checked before charge.

## 5. window.Catalyst (tests and debugging)

`{ game, stage, input, hud, audio, levels, ready, debug }`. `debug.freeze(true)` stops the real-time
loop; `debug.advance(seconds, dt)` steps and renders once; `debug.toScreen(x, y, z)` gives CSS
pixels for driving the pointer. URL options: `?seed=N`, `?wave=N` (skip the intro), `?q=low`
(no bloom, fewer particles).

## 6. Adding things

- **A molecule**: `catalog.js` (role, shape, charge, colour, plain text) and its atoms in
  `structures.js`. A new pocket shape also needs `pocketOutline`.
- **An enzyme**: `catalog.js` (site, products, catalysis, gain, optimum, colours, explain).
  `enzyme-view.js` builds any enzyme from its colours; `KEY_BY_SHAPE` picks the pocket colour.
- **A wave**: `levels.js`. The catalog test checks every name exists.
- After adding or removing any file: `node tools/gen-precache.mjs` (the unit tests fail until
  you do).

## 7. Tests

`npm test` in `catalyst/`. Unit tests need nothing; e2e tests use the pre-installed Playwright
Chromium, serve the repo from disk and three.js from a cached `npm pack` (no network at run time).
Screenshots land in `tests/artifacts/` (git-ignored). `node tools/shot.mjs` takes review shots.

## 8. Gotchas

- Headless Chromium renders with SwiftShader: slow. Tests freeze the loop and use `advance`.
- The lock ring and pocket outline draw with `depthTest: false` so the lobes never hide them.
- `index.html` is also the source of the Artifact preview (`tools/artifact-page.mjs` strips the
  document skeleton); keep everything the page needs inside it or under `css/` and `js/`.
