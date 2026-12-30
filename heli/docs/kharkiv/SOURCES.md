# Kharkiv region: where the data comes from

Everything here is free to download without a key or an account. All of it was downloaded on 30 December 2026. The raw files are not in the repository; the
bake scripts say in their headers how they must be named, and the checksums below say which copies were used.

## Data that is baked into the files

| What | Used for | From | Date of the data | Licence |
|---|---|---|---|---|
| Terrain tiles ("terrarium", zoom 11, 252 tiles) | `height.png` | `s3.amazonaws.com/elevation-tiles-prod/terrarium/` (Mapzen, now Tilezen Joerd; here mostly NASA SRTM) | surveys of about 2000 to 2016 | open, with attribution: the list at `github.com/tilezen/joerd/blob/master/docs/attribution.md` |
| ESA WorldCover 10 m, v200, tiles N48E033 and N48E036 | `cover1.png`, `cover2.png` | `esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/` | 2021 | CC BY 4.0. © ESA WorldCover project / contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium |
| OpenStreetMap extracts: Kharkiv, Sumy, Poltava, Luhansk, Belgorod oblasts | rivers and lakes, state border, roads, railways, streets, buildings, place names, building blocks of the landmark models | `download.openstreetmap.fr/extracts/` | Kharkiv 23 December 2026; Poltava, Luhansk 17 December; Sumy, Belgorod 29 December 2026 | ODbL 1.0. © OpenStreetMap contributors |
| Microsoft Global ML Building Footprints, 34 files (the listed quadkeys of Ukraine and Russia that touch the box) | buildings that OpenStreetMap lacks | `minedbuildings.z5.web.core.windows.net/global-buildings/` | release of 3 February 2026 (the pictures behind it are older and mixed) | ODbL 1.0 |
| DeepStateMap, occupied territory, one day's polygon | the Russian-held share in `aux.png` | `github.com/cyterat/deepstate-map-data`, `data/deepstatemap_data_20261230.geojson` | 30 December 2026 | that repository is under GPL-3.0; the line itself is DeepStateMap's (deepstatemap.live), credit them. See the note below |

Oblasts: these five are all that touch the box 35.00 to 38.40 E, 49.55 to 50.80 N. Kursk oblast ends 0.08 degrees and Voronezh oblast 0.25 degrees outside it.

**Note on DeepStateMap.** It is the source the south already uses, taken the same way. The licence of the copy on GitHub covers that repository; I did not find a
separate licence for the line itself and did not ask its makers. If the game is ever sold or the data given away by itself, ask them first.

**Credits.** The credits text in the game's menu already names all five sources, so the second region adds no new name to it. The date of the front line there will differ.

## Facts that were looked up

| Fact | Source and date |
|---|---|
| Oskil reservoir has been empty since 2022, so the Oskil is drawn as a river | Wikipedia, "Oskil Reservoir"; Rubryka, rubryka.com |
| Pechenihy reservoir stands, so it is drawn full | 73% full in December 2025: objectiv.tv, 19 December 2025. Over 90% in April 2026: objectiv.tv, 29 April 2026. Dam not damaged: slovoidilo.ua, 14 April 2026. The road at the dam was hit on 21 November 2026 (espreso.tv); that report says nothing of the water, and I found nothing later |
| Belgorod reservoir ran out after its dam broke in July 2026, so the Siverskyi Donets is drawn as a river there | theins.ru, 2 August 2026; fonar.tv, 3 August 2026; ecovestnik.info, 16 September 2026, which calls it "shallowed, not emptied" |
| Heights of the airports of Kharkiv (155 m) and Belgorod (224 m), for the check | Wikipedia |
| Heights of six survey points and hills, for the check | OpenStreetMap, tag `ele` |
| Derzhprom, the cathedral, the station, the opera: heights, years, what they are built of | OpenStreetMap and Wikipedia |
| The television tower: 240.7 m, roof of the lattice at 139.9 m, a six-sided foot about 19 m across, flat panels that turn from section to section | Wikipedia, "Kharkiv TV Tower"; OpenStreetMap; obozrevatel.com, "how the tower at Kharkiv was built" (read 30 December 2026) |
| The television tower's upper half fell on 22 April 2024 | Wikipedia; news of that day |

The brief (`BRIEF.md`) has its own list of reports, with dates.

## What was not used

No source was searched for or read for the present positions of air defence, launch sites, ammunition stores, units, command posts or helicopter pads. Every such
place in `js/regions/kharkiv/` is invented: open, level ground at a distance that suits the game.

## Checksums of the raw files (SHA-256, first 16 digits)

| File | Checksum |
|---|---|
| `kharkiv_oblast.osm.pbf` | b00c8ca7fc7599a7 |
| `belgorod_oblast.osm.pbf` | 795b6b650222faa7 |
| `luhansk_oblast.osm.pbf` | 2f394f574c396f86 |
| `poltava_oblast.osm.pbf` | 4d8d1653bdd766d8 |
| `sumy_oblast.osm.pbf` | 3b79e8f08bacd439 |
| `ds.geojson` | c2266ba328e9b4fd |
| `wc_N48E033.tif` | 926f26ca93744c89 |
| `wc_N48E036.tif` | a3a76cb6df9f2b6f |
| all of `ms/`, joined in order of name | f4f4ed2826be47ed |
| all of `terr/`, joined in order of name | d0d43dadea45a2cf |

The extracts are replaced every day and the front-line file is one of a series, so a new download gives slightly different towns and a different front.
