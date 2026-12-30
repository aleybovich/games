# Donbas region: report

30 December 2026, branch `donbas-land`, made from `kharkiv-land` at 442d017. Parts A, B, C and D are done, and the two regions are put together as modules
(`js/regions/donbas/`, `js/regions/kharkiv/`). Only files were added; nothing that was there before has changed. The last commit's message begins with "done:".

## The numbers to plug in

| | Donbas | Kharkiv |
|---|---|---|
| Box | 34.90 to 38.20 E, 47.55 to 49.05 N | 35.00 to 38.40 E, 49.55 to 50.80 N |
| Grid | 2048 x 1024, row 0 at the north edge | the same |
| World | 244,372 x 166,747 m | 242,405 x 138,956 m |
| `heightBaseM` | **10** | **66** |
| `heightStepsPerM` | **128** | **256** |
| `homeSide` | **`'west'`** | **`'west'`** |
| First base | `farp-mezhova` | `farp-tsyrkuny` |
| Heights in the files | 0.84 to 353.0 m, that is 10.8 to 363.0 m above the sea | 0.71 to 190.38 m |

A height is `(red * 256 + green) / heightStepsPerM - 32` metres, plus `heightBaseM` above the sea. The Donbas spans 352 m, so it could not keep steps of 1/256 m; no hill was flattened.
Russia holds no part of the west edge in either region.

| `data/donbas/` | Bytes | Holds |
|---|---|---|
| `height.png` | 2,169,454 | the ground and the water levels |
| `cover1.png`, `cover2.png` | 1,452,201 and 1,106,869 | water, trees, built-up; crops, wetland, bare ground |
| `aux.png` | 209,833 | near a road, near a railway, held by Russia |
| `lines.json` | 273,747 | main roads and railways, 12,707 line pieces (60,000 allowed) |
| `towns.bin` | 5,998,542 | 538,912 building rectangles, and streets |
| `heaps.json` | 3,763 | the 90 highest spoil heaps, 43 to 96 m |
| `ruined.json` | 1,288 | 18 ruined towns with the share that is ruined |

The four pictures are 4.94 MB together, under the 5 MB asked for. `supply-roads.js` is 23,827 bytes for the Donbas and 22,085 for Kharkiv.

## What was checked, and what came of it

**Land.** Checked with the game's own modules, in a copy of `multi-region` outside the repository.

| Check | Result |
|---|---|
| Rivers without a break, never uphill | 21 of 21. Siverskyi Donets 66.5 to 54.8 m, Samara 189.6 to 52.1, Vovcha 116.7 to 61.7, Kazennyi Torets 176.9 to 59.0, Konka 49.3 to 12.1, Dnipro below the dam 12.4 to 11.2. Steps of up to 10 m are the dams of ponds |
| Banks above the water beside them | 77,244 pairs, the lowest bank 0.70 m over its water |
| The dam at Zaporizhzhia | water at 51.4 m above it, a crest of land at 52 m, water at 12.5 to 14 m below it, all within a few cells |
| Known heights | **12 of 13 within 10 m. One fails:** the survey point Zor-Tau is 20.6 m low (115.0 for 135.6 m), a ridge narrower than two cells. The others are 1.8 to 8.0 m low |
| Spoil heaps | on the grid they keep 93% of their height in the middle case, 69% in the worst |
| Towns stand where they should | rectangles within 7 km: Dnipro 58,130, Zaporizhzhia 37,640, Donetsk 19,291; within 5 km: Kramatorsk 23,504, Sloviansk 20,669, Horlivka 4,989; within 4 km: Pokrovsk 12,980, Kostiantynivka 6,234, Pavlohrad 3,793. Open field: 2 |
| Main-road bridges over the drawn rivers | **35 of 37** have the road over water within 250 m. The two that do not lie side by side near Pokrovske (47.95 N, 36.21 E), probably over a side stream that is not drawn; not looked into |
| Same inputs, same bytes | baked again from the raw files in a fresh folder, the four pictures and `heaps.json` twice, `lines.json` and `towns.bin` once: all identical to the files here. Do not bake two regions' towns at once: that ran out of memory at 15 GB |
| Pictures | relief, who holds what, all buildings, the dam, Kramatorsk with Sloviansk, Kostiantynivka: all looked at |

**Places.** `node tools/check-places-donbas.mjs`: 162 things on level, dry, open ground, every distance in its range, every lorry route possible. The front is nowhere more than 33.3 km from
a rearm point. I planted four mistakes, one at a time, and it found each of them.

**Lorry roads** (`tools/bake-supply-region.mjs`, a copy of `bake-supply.mjs` that takes the region's id). All 16 routes were found: 17 to 60 km in the Donbas, 14 to 50 km at Kharkiv. The copy was
changed in three ways: a way may not jump from a road on one bank to a road on the other, going round trees may no longer lead through a stream, and that search has a limit, without which one Kharkiv
route did not finish. They keep off the water except on roads that cross it. One leaves the rule: to Zaitseve a corner of the road clips a stream for 12 m, and 1.6 km of it brush trees.

**The war on both regions.** `tests/unit/second-front.mjs` in a copy of `multi-region` (1d8383a), changed to import the region and with its grid, size and place names. It says
**"every check passed"** for the Donbas and for Kharkiv, in all 14 runs, with the final lorry roads.

| | Donbas | Kharkiv |
|---|---|---|
| Three hours, nobody flying | 60 drones, 18 stopped by the guards, 11 convoys, no target lost | 64 drones, 22 stopped, 12 convoys, one target damaged |
| One hour each without guards, batteries, big towns, power stations, works, bridges | all pass. Without guards `kramatorsk-works` is destroyed within the hour | all pass |

Where that test drops the south's port, I dropped the works.

**`checkRegion`** (`tests/unit/region-checks.mjs`) says **no to both regions as it stands, for one reason**: it does not know the asset kind `'works'`. Told to take works for ports, it passes both.

**Models.** Each loads through `js/model/parts.js` and gives the same parts each time. I drew each from several sides, with faces seen from behind in a glaring colour, and looked at it.

| `js/model/buildings/` | Triangles (allowed) | Size, top | Remarks |
|---|---|---|---|
| `dnipro-dam.js` | 5,209 (8,000) | 930 x 330 m, 61 m | see below |
| `mine-headframe.js` | 1,457 (1,500) | 86 x 91 m, 58 m | no real mine |
| `steelworks.js` | 5,792 (6,000) | 390 x 320 m, 104 m | the kind that stands at Zaporizhzhia, not a copy |
| `power-cooling.js` | 5,936 (6,000) | 322 x 150 m, 250 m | cooling tower, stack, boiler and turbine houses, coal yard |
| `ruined-flats.js` | 1,470 (1,500) | 66 x 13 m, 18 m | four stairwells, one collapsed |

The dam stands on its real arc, taken from OpenStreetMap. Put its middle 72 m east and 63 m south of the spot in `places.js`, its front (+Z) looking to 213 degrees, and y = 0 at the low water: 12.4 m above
the sea, 2.4 m in the file. Its high water is then at y = 39.

**The game's own tests on this branch.** 523 of 525 pass. The two that fail are both in `precache.test.js` (the offline list does not have the new files yet), the same as for Kharkiv.

## What I decided

- **Reservoirs.** The Dnipro is full above the dam. Kakhovka is a dry floor with willow and meadow and a river in it. Kurakhove and Karlivka are rivers. Kleban-Byk is full. Four others in
  the east stay as they were in 2021, since I found no level for them. Dates are in `SOURCES.md`.
- **Broken heights.** 4,856 pixels of the source were mended. Heaps and pits that OpenStreetMap knows were left alone up to 80 m over the land round them, which is above the highest one measured.
- **Buildings left out.** All in the kept towns and near the front count from a small size up, those far behind the Russian line only when large (72 to 300 m2). Of 1,585,277 outlines
  in the sources, 538,912 rectangles are in.
- **Rivers are wider than the real ones**, so that they show on cells of 119 x 163 m. So 3,119 rectangles stand on water.
- **The front** is one line; gaps and islands under 3 km2 were removed (one hole). Russia holds 32.7% of the box.
- **Targets: 11.** The dam and two power stations, two bridges, two works and four rail yards. The dam counts as a power station, for the game has no kind for it.
- **Military places are invented**, on both sides, on open ground at distances that suit the game. No report of real positions was looked for or used.
- **Three batteries, not four**: the fourth found no spot within 20 km of a base of ours.
- **`LANDMARKS` in both `index.js`** hold only kinds the game can draw. An unknown kind (`derzhprom`, `dam`, `menorah`, `towers`, `square`) would crash `osm-town.js`. `places.js` still has them all.
- **Drones for Dnipro city** come only by the entry `southWest`; from the others it is out of their range.

## To plug it in

1. **Teach the game the kind `'works'`.** `front.js` knows it. `sites.js` (`layoutAsset`) draws nothing for it, and `region-checks.mjs` refuses it. `steelworks.js` could be its model.
2. Put the new models into `osm-town.js` and `sites.js`, then take the filter out of both `index.js`.
3. Nothing reads `heaps.json` and `ruined.json` yet. The brief says what they could do.
4. `farps.js` has its plans by the south's base ids, so the new bases get the plain plan.
5. The new files need to go into the offline list with `gen-precache.mjs`.
6. Bake again in this order: `bake-map-donbas.py`, `bake-towns-donbas.py`, then `bake-supply-region.mjs donbas`. The first two load the Kharkiv scripts beside them; the third needs the code of `multi-region`.

## What I could not check

- The region was never seen in the browser, nor were the models in the game's own renderer. The model pictures are from a small drawing program of my own.
- Speed on a phone, with a `towns.bin` of 6 MB.
- The game's tests other than those above against this region, automatic landing at the new bases among them.
- The ruined shares: reports count different things, and most were read as extracts in search results. Huliaipole's is my own estimate.
- The models against photographs. I had the map and what is generally known. On the dam everything but the arc and the outlines of the power houses is a guess.
- DeepStateMap's own terms of use for the front line; see `SOURCES.md`.
