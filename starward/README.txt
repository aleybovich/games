STARWARD - installable app

Space trading and combat. One small ship, an endless spiral of galaxies: buy low, sell
high, shoot back.

Upload this whole folder to any HTTPS host (GitHub Pages, Netlify Drop, ...): index.html,
css/, js/, icons/, manifest.webmanifest and sw.js are what the game needs; tests/, tools/
and docs/ are for development. Open the link, then use the browser's "Install app" or
"Add to Home screen".

Keyboard and mouse on a computer; on a phone a stick under either thumb and thumb buttons,
held upright or on its side. It saves itself and
plays offline after the first visit. Three.js is loaded from a CDN on that first visit.

Development (no dependencies, no build step):
  docs/PLAN.md           where the game stands against the 1984 classic, and the roadmap
  docs/ARCHITECTURE.md   file map, layers, conventions, how to add a feature and test it
  npm run test:unit      unit tests (Node only)
  npm run test:e2e       browser tests (needs a global Playwright with Chromium)
  node tools/gen-precache.mjs
                         after adding, removing or changing any file the game loads: regenerates
                         the offline file lists and versions in sw.js and in the hub's ../sw.js
