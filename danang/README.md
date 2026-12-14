# Da Nang Moto

Ride a scooter around the real Da Nang, built from open map data, starting in An Thuong (the expat quarter by
My Khe beach). `index.html` is the game, `map.html` the same city as a map you fly over. Open either through any
static server; they load three.js r128 from the CDN, like the seaplane.

## The game

- Controls: W / Up for gas, S / Down / Space to brake (hold it while stopped to roll back), A / D to steer, H horn,
  C camera (chase, far, first person), R back onto the nearest street, Esc or P for the menu. Drag to look around,
  mouse wheel to zoom. On a phone: steering pad on the left, gas and brake on the right. Gamepads work too.
- The garage (from the title or the menu) paints the bike and dresses the rider: paint, seat, helmet, shirt and its
  pattern, shorts, skin, and the number plate. It is all saved in the browser, along with where you were.
- The menu also takes you to My Khe beach road, the Dragon Bridge, the Han River, Son Tra and the Marble Mountains.
- Scooters and cars ride the real street network and honk when you block them. Shop signs show the real names
  of the cafés, bars and restaurants nearby, and the HUD shows the street you are on and a minimap.
- Bridges are drivable, water and buildings stop you, sand and grass slow you down.

Code (all classic scripts on `window.DN`): `js/world.js` builds the city and answers questions about it (height,
surface, collisions, nearest street, the road graph), `js/sky.js` sky, sun and shadows, `js/bike-physics.js` the ride
model (pure, tested in Node), `js/bike-model.js` scooter and rider, `js/traffic.js`, `js/signs.js`, `js/hud.js`,
`js/input.js`, `js/audio.js` (all synthesised) and `js/game.js` the loop. `js/map.js` is the map viewer.

Tests: `node --test danang/tests/*.test.mjs`.

## The city

- Whole city, about 21 x 20 km: 20,618 building footprints, 11,461 roads and the bridges (the Dragon Bridge in gold),
  the Han River, the coastline, SRTM elevation (Son Tra, Marble Mountains), the Lady Buddha at Linh Ung.
- An Thuong, a 2.4 km square: every street and alley at its real width with pavements and markings, ~1,000 named
  cafés, bars, restaurants, hotels and shops, street trees, palms on Vo Nguyen Giap, umbrellas on the beach,
  shopfront ground floors, rooftop water tanks. Outside it every road is still real asphalt at its class width.
- Map viewer: `map.html?view=` picks the start view: `anthuong`, `street`, `beach`, `hanriver`, `dragonbridge`,
  `sontra`, `wholecity`.

What is guessed: most buildings have no height in OpenStreetMap, so tube houses get 2-5 storeys and hotels and
large blocks a height from their footprint. Facades are generic. Hills are green by elevation (OSM has no land cover there).
Road widths come from the road class, not from measurements.

## Rebuilding the data

```
danang/tools/fetch.sh /tmp/danang-raw          # ~25 MB from Overpass and the AWS Terrain Tiles (not committed)
python3 -I danang/tools/bake.py /tmp/danang-raw danang/data
```

`bake.py` writes `data/danang.json` (heights, buildings, roads, landmarks), `data/classes.png` (land classes at 10 m:
0 land, 1 water, 2 park, 3 forest, 4 sand, 5 airport, 6 cemetery; the sea is flood-filled from the OSM coastline,
since the elevation data has no bathymetry) and `data/anthuong.json` (the street-level zone).
Coordinates are metres from the centre of the city box, x east and z south, as three.js uses them.

Map data © OpenStreetMap contributors (ODbL). Elevation: AWS Terrain Tiles (SRTM and others).
