# More than one region of the front

> As built: the made-up region is `js/regions/test/` with `data/test/`, painted by `tools/make-test-region.mjs` (this plan
> called it `fake`); it opens with `#test=1&region=test`, is not in the offline list (nor is any region's `data/<id>/`: ARCHITECTURE.md, section 10), and is checked by
> `tests/unit/second-front.mjs` (run by `region.test.js`) and `tests/harness/regions-walk.mjs`. What a region says by name
> is its `words` (`js/model/words.js` lists them). `js/model/region.js` keeps the south as what Node falls back to, so its
> small modules load on every page; its map does not.

Choose one region per page. Load only its map. To move to another front, return to
the title and start a fresh page. Keep the south as the default, including for
existing links, tools and Node imports. No new player control until a second real
front ships. This is a design, with line numbers from before the move.

## Inventory

Paths below are relative to heli/. Within a directory, a bare module name means
that name plus .js. “At import” includes work done by static dependencies before
the first statement of their importer runs.

### js/model/ — land and things standing on it

- geo:4–15 fixes BOX, 2048 × 1024, 252289 × 138956 metres, cell sizes, halves
  and midpoints at import. geo:17–37 converts degrees and tests bounds.
- mapdata:3,15,26–48,82 sizes and samples the four pictures, builds layers, roads
  and optional towns/streets. osm-data:16–44 reads its own SHT2 tile dimensions.
- roads:6–11,26,77,159,248–252 projects lines. Its separate 1024 × 512 road
  index has cell metres fixed at import and matching shader math. Keep that index
  independent of picture resolution.
- map-model:4–9,23,384–401,429–456,679 chart dimensions at import, fit, contours,
  coast, front and chart pixels. Contact mask cached by map, thresholds in cells.
- flight:9–11,41,189,249,401,562 clamps flight, checks edges and distinguishes
  rearm points. radar:8–9,38 uses heading and skips points. wingman:10,183 also
  skips points. fighter:10,27 enters from north. front-patrol:8,14–25 tests
  occupied ground inside edges. front-border:10–34 follows the occupancy mask.
- places:4–43 projects towns and landmarks at import, :57 assets, :74 bases,
  :94 point- prefix, :97 enemy sites, :116 launch sites, :132 radars and covers,
  :137 dumps and feeds, :147 batteries and shells, :154 named wave entries.
  Preserve array order, entry key order, offsets, headings, hp and hand-set km.
- guard-posts:9 posts already in world metres. :65–88 layouts and shooters
  cached by map, in post order. field:5,44–59 caches launch/dump buildings by
  map, reads built even when empty, makes ids by index and lots by coordinate.
- farps:38–71,88 pad furniture and crew side by base id, fallback to Chornobaivka.
  sites:16 projects the Antonivka ruin at import, :428 caches crossings by map,
  :443–474 fits bridge assets, builds ruin and reserves its crossing.
- plants:24,68,83–88 projects the Dnipro pine boundary at import, :285 caches
  wood cells per planter. osm-town:14,45–46,79,345–346,409 projects old centres
  at import and keeps tiles and landmark sites per town builder. osm-streets:8,
  61,179–201 keeps tile tables and derives urban density from town sizes.
- world:15–17,33–56,90,119–120,235,495 uses default lists, merges field and
  guards, caches layouts and worlds by map, wrecks by asset index, lots by
  rounded x,z and solids by cell/chunk inside each world. A fresh map isolates
  these local caches. Replacing the lists on an existing map would leave them stale.
- crew:28 matches a pad by position. crew-act:84,113–126 remembers plans by
  snapshot object and serialized crew/base data without the site layout.

### js/model/ — rules, scripts and words

- config:518 sets WORLD.FIRST_BASE to farp-chornobaivka. sim:10,21,51–98
  copies bases/assets, resolves home and script. :110–125 caches first legs by
  mission or campaign night/base only, so even two “world” starts share a key.
- missions:11–24,99–112 list, bases, summaries, campaign and world. World text
  names the Dnipro, coast, three dumps and three radars. :173–185,205,219–249,
  258–283,305–330,339–362,378–420 hard-code routes, target ids, bearings, radio
  and objectives. Projected routes and ENTRY_KEYS exist at import. :440–474
  campaign river approach and script table, :500–502 direct script indexing,
  :583–586 wave sort and route exports at import.
- campaign:9–47,55–87,114–144,156–210 south entry table, ten nights, choices,
  losses, repairs and save validation against assets. Keep this scenario intact.
- front-units:5–16,39 builds POSTS and radarOf at import. holderAt uses list
  lengths to decode a single index. ground-ai:11,145 uses that index for units.
- supply-roads:3 baked metre paths keyed by launch id. front-supply:8–9,20–39
  immediately indexes each path and builds cumulative lengths and dump indices.
  :45–54,79–94,244 names covered sites, assumes Tors/Pantsirs and two stacks in
  radio. Convoy destinations are indices. Missing paths fail before play.
- front:14,41–72,82–123 creates and mends ordered ledgers. :223–255,268–275,
  302–315 uses standing count for size and rate, names launches, samples entries,
  divides by site count. :332–335 power divided by three, bridge repairs, one
  delivery unit per two ports rounded up. :445 replacement needs a base.
- front-strikes:14,24–30,68–89 batteries by index, target base by id, eligible
  non-point FARPs and nearby sites. front-day:9,27–43 resolves daily losses by id.
- front-advice:8–13,28–55,69–87 ranks actual sites by km, guards and links,
  assumes small radar guards and says Tor for a blind dump, looks up shell target.
  front-words:4–11,87–88,114–153,171–184 gets feeder, distances, targets and
  counts from lists, with “the coast” fallback at :134.
- spawn:3,59 resolves guard: goals. guard:18,29,225–252,290 matches ledger,
  shooters and jammers by post index. guard-hunt:12–14,24–38 needs a nearest
  launch site and starts within ±2500 m on each axis. wingman:135 picks the
  coast response. chatter:20,51–52 names the coast in orders and idle radio.

### Page and rendering

- index.html:7–8,56–63,174 metadata, title cities, coast, buttons and static
  js/main.js entry. manifest.webmanifest:4, README.txt:3 and ../index.html:217
  advertise the south. Keep static descriptions true of the default game.
- js/main.js:15–20,56–88 canvas size, four data/*.png, data/lines.json and
  data/towns.bin with separate fallbacks (TOWNS import unused). :110–143 loads
  saves before map, then builds terrain, sky, scenery, world and chart once.
- js/game/title:9–11 projected estuary track and pose at import. js/game/loop:34–35 replay tape and timers,
  :120–139 mission sky, CITIES filtered at import, nearest city for lost power
  via reduce without an initial value, last hour retained.
- js/game/state:9–15 single map, sortie and campaign. js/game/views:36 live
  objects by entity/shot id. js/game/guard-view:8 draws map post layouts.
- js/engine/terrain:11–15,35,44–55,129,735–773 shared uniforms, grid/world
  literals in shader strings at import, 880 m street tiles, normals and textures.
  water:7,155–175,474 flood fill in cells and reciprocal world sizes in GLSL.
  textures:113 takes layer sizes. sky:9,22,161–174 town glows with empty slots.
- js/engine/scenery:94–112,408,586,633–638,752,819–869 retains map, planter,
  last x,z, tiles by cell, site lists, damage keys and marks. scenery-plant:283
  stores felled/ruined lots. scenery-near:40,211 and scenery-canopy:36 keep
  cells/tiles per instance. street-map:15–33,47–55 keeps streets and tile textures.
  shadow:19,62 and fx:169 keep map references. base-life:25,98 keeps bases and
  nearest, guard-crew:14 keeps post. Reload drops all of these together.
- js/ui/map-ui:9–15,67–75,130,527,717,919,1283,1333–1336,1660 lists, bounds,
  chart, hits by asset, trails, rings, closure labels, prepared lines by object,
  scope and SITE_NAMES at import. :1587–1588 south headings, :1948 second
  data/lines.json fetch. map-front:5–10,18–25 precomputes way bounds and radar
  areas at import, caches facts by front/time. map-orders:5–20,95 guards, advice
  cache and “defend the coast”.
- js/ui/menu-ui:8–9,57,74–108,184–186,492–499,565–578 Continue, list, base names,
  briefings, dated south map credits and campaign hooks. campaign-ui:4–21,127–131,192 chart bounds at
  import, names, offsets, victory text and Varvarivskyi bridge.
- js/ui/help-pages:25–31,58,246 dereferences two south missions by id, :402,
  418–441 assumes specific counts, guards, bases, jammers, Dnipro and coast.
  help-scenes:39,55–56,73,109 stages Kulbakino and Koblevo. help-ui:20 keeps pages.

### Tools, offline and test fixtures

- tools/bake-map.py:21–27,39–48,178–185 south bounds, WorldCover tiles, pictures
  and lines. tools/bake-towns.py:32–39,88–92,366,639–643 repeats geometry, writes
  towns and also lines. tools/bake-supply.mjs:8–22,35,136–166 imports the test
  realMap, grid and lists, computes routes and writes the one model module.
- tools/gen-precache.mjs:18–52 walks even dynamically loaded files outside
  skipped directories. sw.js:13–17,108–110 and ../sw.js:15,248,267,386 cache
  the shipped set. Lazy imports alone save no offline bytes.
- tests/unit/ references below omit .test.js. map-pictures.mjs:62 reads fixed
  paths, real-map.mjs:5–12 caches one map, roads:7–10 reads south lines,
  precache:26–34 requires data/height.png. sim-helpers.mjs:28,54 uses south
  sorties even on fake ground. Keep these tests on south by default.
- Bounds, real ground, pad or town assumptions in map-model:4,8,226,413,
  flight:5,165, bases:6–11,124, crew:6–21,188, buildings:16–19, canopy:5,10,
  crops:5,9, scenery-bodies:6–7,20, town:4–12,37, water:6–8,65–73, tanker:12,19,
  solid-find.mjs:3–14, solid-shapes:7–16,174, solid-world:19–31,199–205,437,
  solid-flight:6–14,49 and solid-fight:6–8,24,189.
- Mission/target fixtures in missions:6,30,82, campaign:5–13,29–56, moods:5,
  rewind:45, enemies:11–13, autopilot:13, wing:24–27, help:11,74 and
  hud-paint:155. look:11 and weapons:9 inherit the helper.
- Real front, ordered units, named objectives or saves in front:5–9,42,203–240,
  front-advice:5–9,30,55, front-border:5–9,43, front-day:4–6,25, front-strikes:
  6–10,99,138 (world-save-v2.json:1), front-supply:5–12,71,147,209, guard:4–11,26,142,
  fighter:4–7,28, jam:4–7,41, fpv:4–7,41, units:10–17,68 and wing-ground:5–9,31.
- tests/harness/ references omit .mjs. offscreen:49–53, sim-run:10,23–34,
  map-shot:37–57,76–112,142, scenery-shot:22–39 load south files or lists.
  page:133–149 and browser:22 seed settings. Page loads game-root paths and imports main directly.
  play:10, replay:24 and world-pilot:6–26,88–93 assume scripts/sites.
  cover:16–18, shot:17,31, fx-shot:32,45, models-shot:42,46, hud-shot:77–79,99,
  browser-shot:26–29 and places.steps.json:3–18 use fixed views or labels.
  browser-walk:133,297–314,348–349,424,453–458 checks the south campaign key, rows, indices, coordinates
  and campaign via commands (there is already no campaign button).

## Selection and ownership

Use (a), a live binding set once. A reload costs another startup but keeps one
decoded map and one set of GPU resources on iPhone. (b) Passing region through
map/state would support two simulations in one process, but needs factories for
import-time tables, scripts, help and shaders even where no map exists. Avoid
copying a region into saves or rewind frames. (c) Switching in place also needs
cancelling loads and frames, removing listeners, disposing textures and rebuilding
every cache above. A missed index can silently aim at the wrong place.

- js/regions/<id>/index.js and sibling files export plain records only. Treat
  them as pure model data, no imports back into consumers. Record this leaf
  dependency in ARCHITECTURE §2. Include stable id, label, box, integer metre
  and grid dimensions, game-root-relative paths for each picture, lines and
  optional towns, ordered places, entries, guards, supply paths and firstBase.
  Keep south URLs unchanged. Store lat/lon for places, lon/lat for lines, x/z
  metres for posts and paths. Include pad layouts, optional ruin, old centres,
  pine boundary, title track, regional text, ordered sortie ids and campaign flag.
- New js/model/region.js imports only south data as the default. Export a live
  region, chooseOnce(data) and current() which seals the default on first use.
  Reject a second choice or any choice after first read. All consumers call
  current() before deriving constants. Leave geo, places and guard-posts exports
  as adapters. Project exactly once. Never rebuild arrays during a sortie.
- index.html loads js/boot.js with the same failure handler. Statically import
  only the selector. Match the URL fragment against a fixed list, e.g.
  #test=1&region=fake. Require both fields for fake. Unknown ids use south.
  Await the chosen data import, validate and choose, then await import('./main.js').
  Surface load failures via cannotRun. A static main import would run too soon.
  A later title picker must set the fragment AND reload (fragment alone stays
  on-page). Fragments keep the cached document URL. No storage needed to boot.
- Keep script functions in model. Build south routes and scripts only inside
  a south factory, preserve south exports and sort order. Always provide world,
  filter both missionById and scripts, reject unavailable commands before warmup
  or save changes. Skip campaign loading, wiring and writes outside south.
- Node runs a child per region. Existing static imports seal south. A fake child
  imports selector and data only, chooses, then dynamically imports model and
  loader. Never reset modules or add query strings to individual imports.

## Saves

front-save:19–45,52–100,116–130 in js/model currently uses shahedhunter.world.v1.
Keep that exact key for south. Append .<id> elsewhere for read, write and forget.
Tag the outer envelope with region. Only a missing field means south. Reject
mismatches on read and direct resume before upgrades or even kept-ledger recovery.
Keep state v3 and existing v1/v2 upgrades, trial step and base fallback. Preserve
post/unit order and ids across releases or migrate indices before accepting state.
js/game/flow:35–36,72–98,156–166,362–389 retains save time/sim, resets front
kills on restart, books long-night and handles campaign commands. Scope career
the same way (js/model/career:3–13,25–44, including tips, best scores and
bookFront's kill baseline). Share settings and picture (career:4, quality-levels:20).
Leave campaign:13 on its old south key. Use js/game/storage:5–19 throughout.
Memory fallback cannot survive reload. Quota failure must leave other saves alone.

## Offline fixture

Generate and commit js/regions/fake/ with tools/make-fake.py using struct, zlib and json,
no network or packages. Use 512 × 256 at 125 m per cell (64 × 32 km) around
a different centre. Four noninterlaced RGB PNGs with flat runs should take a
few KiB each (2 MiB total decoded RGBA). Measure on generation. A few hundred
bytes of lines.json suffice. Set towns path null, skip fetch and use town labels.
North first, height RG = (metres + 32) × 256 high/low, B shore steps of 40 m.
Use two low terraces, flat pads, a narrow river at x = −14 km with a road across
it, cover1 water/trees/built, cover2 crop/wetland/sand, aux road/rail/occupied.
Hold x > 0. Leave over 5000 connected dry free cells and assert a visible front.
Place a size-3 city and a town, airbase, full FARP, point- pad, port, bridge and
power west, with a truck, Gepard, team and jammer. Put launchers with depots at
x = +17 and +20 km, targets near −14, FARP near −10, entry near +30. Vary z.
This meets front:200–207 and front-strikes:68–69 (25–110 km), leaves room for
patrol (config:584) and repairs (:522). Check actual distances and clear ground.
One radar covers both sites and one two-stack dump feeding both. Give each site
a dry path of at least two distinct points, built arrays and valid units. Add
one artillery battery aimed at the FARP. Use world only. Validate unique ids
within lists, links, first base, reachable goals, nonempty sites and entries.
Skip optional ruin in both crossing passes, empty pine line and empty city
reduction. Divide by total power plants, and count the radar as whole where a region has none. Keep raid gaps positive
(config:545), print numbers beyond COUNT, omit absent mission references and
hide empty Missions. Test no batteries, no guards and no city separately.

## One commit per step

Keep the default south and all existing assertions throughout. Update affected
architecture sections each time. For every runtime change regenerate js/build.js
and both workers with node tools/gen-precache.mjs and run it again with --check.
1. Pin south geometry, ordered ids, routes and a seeded trace in tests/unit/region.test.js. Keep screenshots outside the repo. Compare two runs and resume the v2 fixture.
2. Add south/index, model/region and geo adapter. Test corners, midpoints, flight limits, default and rejected late choice.
3. Add boot, index entry and main/map-ui path handling. Reject wrong picture sizes. Walk south online and offline, compare chart and test missing optional files.
4. Move places and config first base to south data. Compare projected lists, entry order, mission starts and seeded trace.
5. Move guard-posts and supply-roads data, retarget bake-supply output. Compare path arrays exactly and run guard and front-supply tests.
6. Move farps, sites, plants and osm-town local details. Compare solid-world, bases and browser-shot views at bridges and pads.
7. Scope front-save and career keys. Test alternating saves, restart, wrong tags, legacy recovery, quota failure and unchanged kill totals in shared mock storage.
8. Gate missions, campaign, main, flow and menu-ui. Run missions, campaign, rewind and browser-walk including command-only nights.
9. Move game/title, index and map-ui labels, help-pages/scenes, map-orders, chatter and front-words fallback, menu-ui credits and world briefing copy. Compare south text and phone pictures.
10. Handle small lists in front, loop, front-advice and front-supply. Test one power plant, absent optional posts and unchanged south raid timing.
11. Add generator, fake data and child tests. Check repeatable bytes, world start, chart, raids, convoy, blackout, landing and resume. Keep Python south bakes south-only.
12. Enable flagged boot and extend browser-walk. Reload south → fake → south, check distinct saves, labels, help, GPU terrain and network requests on phone.
    Check a fresh online install followed by offline reload. Both workers will include the tiny fixture. Decide download policy before shipping another full map.
    Compare south screenshots and seeded traces against step 1. Run existing unit and harness checks before release.
