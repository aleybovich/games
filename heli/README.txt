SHAHED HUNTER - installable app

A Mi-24V over the real coast of Odesa, Mykolaiv and Kherson. Find the drones, bring them down,
land to rearm, stay out of the way of the missiles.

Upload this whole folder to any HTTPS host (GitHub Pages, Netlify Drop, ...): index.html, css/,
js/, data/, icons/, manifest.webmanifest and sw.js are what the game needs; tests/, tools/ and
docs/ are for development. Open the link, then use the browser's "Install app" or "Add to Home
screen".

Keyboard and mouse on a computer; on a phone one thumb stick anywhere on the view and thumb
buttons, best held on its side. It plays offline after the first visit. Three.js is loaded from
a CDN on that first visit.

Development (no dependencies, no build step):
  docs/PLAN.md           what the game is, the research behind it, what comes next
  docs/ARCHITECTURE.md   file map, layers, conventions, how to test and draw pictures
  npm run test:unit      unit tests (Node only)
  tools/bake-map.py      bakes data/ from open geodata (Python 3 with numpy, Pillow, scipy)
  node tools/gen-precache.mjs
                         after adding, removing or changing any file the game loads: regenerates
                         the offline file lists and versions in sw.js and in the hub's ../sw.js

Map data: elevation from Mapzen/Tilezen terrain tiles (SRTM, GMTED2010, ETOPO1); land cover
(c) ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by
the ESA WorldCover consortium (CC BY 4.0); front line of 24 December 2026 from DeepStateMap;
roads and railways from Natural Earth.
