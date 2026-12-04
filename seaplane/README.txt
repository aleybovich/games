FJORD FLOATPLANE - installable app

Upload this whole folder to any HTTPS host (GitHub Pages, Netlify Drop, ...): index.html,
css/, js/, icons/, manifest.webmanifest and sw.js are what the game needs; tests/, tools/
and docs/ are for development. Open the link in Chrome on your phone, then tap
"Install app" in the sim's menu, or Chrome's menu > "Add to Home screen" / "Install app".

Runs fullscreen in landscape, phone tilt works, and it plays offline after the first visit.

Development (no dependencies, no build step):
  docs/PLAN.md           what is being built and the rules
  docs/ARCHITECTURE.md   file map, load order, the public API, how to add a feature and test it
  npm run test:unit      unit tests (Node only)
  npm run test:e2e       browser tests (needs a global Playwright with Chromium)
  node tools/gen-precache.mjs
                         after adding, removing or changing any file the game loads: regenerates
                         the offline file lists and versions in sw.js and in the hub's ../sw.js
