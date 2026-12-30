#!/usr/bin/env python3
"""Bakes the towns of the Kharkiv region (heli/data/kharkiv/towns.bin) and its main roads and railways (lines.json)
from OpenStreetMap. A development tool: the game never runs it. It is tools/bake-towns.py for another box: the same
file format, the same code but for the box, the inputs and which outlines are left out to keep the file small.

Inputs, downloaded by hand into a work folder (argument 1):
  *_oblast.osm.pbf   the OpenStreetMap extracts of every oblast that touches the box: kharkiv, sumy, poltava and luhansk
              from https://download.openstreetmap.fr/extracts/europe/ukraine/<name>_oblast.osm.pbf and belgorod from
              https://download.openstreetmap.fr/extracts/russia/central_federal_district/ (data (c) OpenStreetMap
              contributors, ODbL; the dates are in docs/kharkiv/SOURCES.md)
  ms/*.csv.gz Microsoft's GlobalMLBuildingFootprints (ODbL; outlines drawn from aerial pictures by a machine), the
              Ukraine and Russia files whose quadkeys touch the box, as listed in
              https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv (the release of
              3 Feb 2026), saved as <country>_<quadkey>.csv.gz. An outline of theirs is used only where OpenStreetMap
              has none within IMAGERY_CLEAR_M of it.
  It also reads cover1.png (the land cover: bake-map-kharkiv.py, which runs first) from the output folder.
Output (argument 2, heli/data/kharkiv):
  towns.bin    every mapped building as one or more oriented rectangles, the street network, and the things the
               map marks that stand out, laid out in tiles of TILE_M. The layout is at write_towns below and in
               js/model/osm-data.js, which reads it.
  lines.json   the trunk and primary roads and the railways as longitude/latitude polylines (model/roads.js)
It prints what it made. The same inputs give the same bytes. What it read is kept in <work>/cache, so a second run
only does the geometry (delete the folder to read the extracts again).
Run: python3 tools/bake-towns-kharkiv.py <work folder> data/kharkiv     Needs osmium, shapely, numpy, Pillow.
"""
import sys, os, math, json, pickle, struct, collections, time, gzip, glob, re
from multiprocessing import Pool
import numpy as np
import shapely
from shapely.geometry import Polygon
from PIL import Image

# The box and the grid. Keep in step with tools/bake-map-kharkiv.py.
LON0, LON1, LAT0, LAT1 = 35.0, 38.4, 49.55, 50.8
GRID_W, GRID_H = 2048, 1024
WORLD_W_M, WORLD_H_M = 242405.0, 138956.0
LON_MID, LAT_MID = (LON0 + LON1) / 2, (LAT0 + LAT1) / 2

TILE_M = 880                              # the data's tiles: two of the scenery's tiles a side
COLS, ROWS = 2 * math.ceil(WORLD_W_M / 2 / TILE_M), 2 * math.ceil(WORLD_H_M / 2 / TILE_M)
POS_STEPS = 4096                          # a building's middle is good to TILE_M / POS_STEPS (0.21 m), a street's corner too
YAW_STEPS = 512
SIZE_STEP_M, SIZE_MOST = 0.5, 511         # a rectangle's sides: half metres, up to 255.5 m (a longer one is cut)
MIN_AREA_M2 = 12.0                        # nothing smaller is kept
MIN_SIDE_M = 2.5
WHOLE_FILL = 0.76                         # a footprint that fills this much of its smallest rectangle is that rectangle
PIECE_FILL = 0.90                         # a piece cut from a footprint lies this much inside it
MOST_PIECES = 10
STREET_TOLERANCE_M = 1.5                  # a street's line is kept this true between its junctions
MAIN_TOLERANCE_M = 3.0                    # the main roads and the railways of lines.json
SERVICE_MIN_M = 30.0                      # a service way shorter than this is a driveway
SETTLED_MIN = 0.12                        # the built-up share of the land cover from which ground counts as a settlement
FRONT_REACH_M = 70.0                      # a building faces the nearest street within this
IMAGERY_CLEAR_M = 6.0                     # an outline from the aerial pictures is the same building as a mapped one this near
IMAGERY_MIN_M2 = float(os.environ.get('IMAGERY_MIN_M2', 45.0))   # and smaller ones are left out: sheds, and most of what is no building
# This box has 1.05 million footprints, and the file must stay under 6 MB. So away from Kharkiv the small ones are left
# out: any footprint of one plain rectangle, mapped or from the pictures, that is only a house, a shed or a garage or
# nothing known. (Along the streets of a settlement the game stands houses of its own where none is drawn: osm-lots.js.)
CITY_LON, CITY_LAT, CITY_REACH_M = 36.25, 49.99, 20000.0
FAR_MIN_M2 = float(os.environ.get('FAR_MIN_M2', 95.0))
FAR_STREET_TOLERANCE_M = 2.5              # and the streets are thinned a little more there
SMALL_STEPS = 2048                        # a small building's middle is good to TILE_M / SMALL_STEPS (0.43 m)
SMALL_YAW_STEPS = 256
SMALL_LEAST_M, SMALL_MOST_M = 3.0, 34.0   # and its sides are whole metres between these

CLASSES = ['other', 'house', 'apartments', 'industrial', 'garage', 'shed', 'school', 'church', 'retail', 'public',
           'hospital', 'station', 'ruins']
CLASS_OF = {}
for name, values in {
    'house': 'house detached residential semidetached_house bungalow cabin farm terrace allotment_house dacha static_caravan houseboat villa',
    'apartments': 'apartments dormitory hotel',
    'industrial': 'industrial warehouse manufacture hangar factory farm_auxiliary barn cowshed stable sty storage_tank silo depot',
    'garage': 'garage garages carport parking',
    'shed': 'shed greenhouse roof hut outbuilding kiosk toilets container service transformer_tower bunker',
    'school': 'school kindergarten college university',
    'church': 'church chapel cathedral mosque synagogue temple monastery religious shrine',
    'retail': 'retail commercial supermarket shop mall',
    'public': 'public civic office government townhall community_centre library museum fire_station police sports_centre sports_hall stadium grandstand',
    'hospital': 'hospital clinic',
    'station': 'train_station transportation',
    'ruins': 'ruins collapsed destroyed damaged abandoned',
}.items():
    for value in values.split(): CLASS_OF[value] = CLASSES.index(name)
AMENITY_CLASS = {'school': 'school', 'kindergarten': 'school', 'college': 'school', 'university': 'school',
                 'place_of_worship': 'church', 'hospital': 'hospital', 'clinic': 'hospital', 'townhall': 'public',
                 'community_centre': 'public', 'library': 'public', 'arts_centre': 'public', 'theatre': 'public',
                 'cinema': 'public', 'police': 'public', 'fire_station': 'public', 'courthouse': 'public',
                 'marketplace': 'retail', 'fuel': 'retail', 'bank': 'retail', 'pharmacy': 'retail', 'cafe': 'retail',
                 'restaurant': 'retail'}
# the streets' classes: what the game paints and how wide
STREET = {'trunk': 1, 'primary': 1, 'secondary': 2, 'tertiary': 3, 'unclassified': 4, 'residential': 5, 'living_street': 5,
          'service': 6, 'pedestrian': 6, 'trunk_link': 2, 'primary_link': 2, 'secondary_link': 3, 'tertiary_link': 3}
MARKS = ['', 'cathedral', 'theatre', 'station', 'mast', 'waterTower', 'elevator', 'chimney', 'church']

def to_x(lon): return (lon - LON_MID) / (LON1 - LON0) * WORLD_W_M
def to_z(lat): return -(lat - LAT_MID) / (LAT1 - LAT0) * WORLD_H_M
def to_lon(x): return LON_MID + x / WORLD_W_M * (LON1 - LON0)
def to_lat(z): return LAT_MID - z / WORLD_H_M * (LAT1 - LAT0)
def in_box(x, z, pad=0.0): return abs(x) <= WORLD_W_M / 2 + pad and abs(z) <= WORLD_H_M / 2 + pad

# ---------------------------------------------------------------- reading the extracts

def number(text, least=0.0):
    try: return max(least, float(str(text).replace(',', '.').split()[0].split(';')[0]))
    except (ValueError, IndexError): return 0.0

def class_of(tags):
    """A building's class from its tags: what it is used for where the map says, else what it was mapped as."""
    amenity = tags.get('amenity')
    if amenity in AMENITY_CLASS: return CLASSES.index(AMENITY_CLASS[amenity])
    if tags.get('ruins') == 'yes' or tags.get('abandoned') == 'yes' or 'ruins:building' in tags: return CLASSES.index('ruins')
    if tags.get('railway') == 'station': return CLASSES.index('station')
    found = CLASS_OF.get(tags.get('building'), 0)
    if found == 0 and 'shop' in tags: return CLASSES.index('retail')
    if found == 0 and (tags.get('office') or tags.get('tourism') == 'museum'): return CLASSES.index('public')
    return found

def mark_of(tags, is_building):
    """What a thing the map marks stands out as (MARKS), and how high it says it is (m, 0 unknown)."""
    man = tags.get('man_made'); height = number(tags.get('height', 0))
    building = tags.get('building')
    if man in ('tower', 'mast', 'communications_tower'):
        kind = tags.get('tower:type', '')
        if man == 'communications_tower' or (kind in ('communication', 'radio', 'television', 'broadcast') and height >= 90): return 'mast', height
        return None, 0
    if man == 'water_tower' or building == 'water_tower': return 'waterTower', height
    if man == 'silo' and is_building is not None: return 'elevator', height
    if man == 'chimney': return ('chimney', height) if height >= 40 or height == 0 else (None, 0)
    if is_building:
        if tags.get('amenity') == 'theatre' or building == 'theatre': return 'theatre', height
        if tags.get('railway') == 'station' or (building == 'train_station' and tags.get('railway') != 'funicular' and 'funicular' not in tags.get('name', '').lower()): return 'station', height
        if building == 'cathedral': return 'cathedral', height
        if tags.get('amenity') == 'place_of_worship' or building in ('church', 'chapel', 'mosque', 'synagogue'): return 'church', height
    return None, 0

def read_extract(path):
    """Everything the bake wants of one extract, in the game's metres: buildings, highways, railways, marks, places."""
    import osmium
    keys = osmium.filter.KeyFilter('building', 'highway', 'railway', 'man_made', 'amenity', 'place')
    out = {'buildings': {}, 'ways': {}, 'rails': {}, 'marks': {}, 'places': {}}
    for o in osmium.FileProcessor(path).with_locations().with_areas().with_filter(keys):
        tags = {t.k: t.v for t in o.tags}
        if o.is_area():
            building = tags.get('building')
            mark, height = mark_of(tags, bool(building))
            if (not building or building == 'no') and not mark: continue
            if tags.get('location') == 'underground': continue
            key = ('w' if o.from_way() else 'r', o.orig_id())
            polygons = []
            for outer in o.outer_rings():
                rings = [np.array([(to_x(n.lon), to_z(n.lat)) for n in outer])]
                for inner in o.inner_rings(outer): rings.append(np.array([(to_x(n.lon), to_z(n.lat)) for n in inner]))
                if len(rings[0]) >= 4: polygons.append(rings)
            if not polygons: continue
            mid = polygons[0][0].mean(axis=0)
            if not in_box(mid[0], mid[1]): continue
            if building and building != 'no':
                out['buildings'][key] = (class_of(tags), int(min(31, number(tags.get('building:levels', 0)))), polygons)
            if mark: out['marks'][key] = (mark, height, tags.get('name:en') or tags.get('name', ''), polygons[0][0])
        elif o.is_way():
            try: points = np.array([(to_x(n.lon), to_z(n.lat)) for n in o.nodes])
            except osmium.InvalidLocationError: continue
            if len(points) < 2: continue
            if not any(in_box(p[0], p[1], 2000) for p in (points[0], points[-1], points[len(points) // 2])): continue
            refs = [n.ref for n in o.nodes]
            highway, railway = tags.get('highway'), tags.get('railway')
            if highway in STREET and tags.get('area') != 'yes':
                if highway == 'service' and tags.get('service') in ('parking_aisle', 'driveway', 'drive-through', 'emergency_access'): continue
                out['ways'][o.id] = (highway, refs, points, tags.get('ref', ''), 1 if tags.get('bridge', 'no') != 'no' else 0)
            elif railway == 'rail' and tags.get('service') not in ('yard', 'siding', 'spur', 'crossover') and tags.get('usage') not in ('industrial', 'military', 'tourism'):
                out['rails'][o.id] = (refs, points)
            elif tags.get('man_made') and not o.is_closed():
                pass
        elif o.is_node():
            x, z = to_x(o.location.lon), to_z(o.location.lat)
            if not in_box(x, z): continue
            mark, height = mark_of(tags, None)
            if mark: out['marks'][('n', o.id)] = (mark, height, tags.get('name:en') or tags.get('name', ''), np.array([(x, z)]))
            if tags.get('place') in ('city', 'town', 'village'):
                out['places'][o.id] = (tags.get('name:en') or tags.get('int_name') or tags.get('name', '?'), tags['place'], int(number(tags.get('population', 0))), x, z)
    return out

def read_all(work):
    cache = os.path.join(work, 'cache')
    os.makedirs(cache, exist_ok=True)
    merged = {'buildings': {}, 'ways': {}, 'rails': {}, 'marks': {}, 'places': {}}
    for name in sorted(os.listdir(work)):
        if not name.endswith('.osm.pbf'): continue
        kept = os.path.join(cache, name + '.pickle')
        if os.path.exists(kept) and os.path.getmtime(kept) > max(os.path.getmtime(os.path.join(work, name)), os.path.getmtime(__file__) if os.environ.get('BAKE_STRICT') else 0):
            part = pickle.load(open(kept, 'rb'))
        else:
            part = read_extract(os.path.join(work, name))
            pickle.dump(part, open(kept, 'wb'), protocol=4)
        for group in merged: merged[group].update(part[group])      # (a thing on a border is in two extracts: once here)
        print('read', name, {group: len(part[group]) for group in part}, flush=True)
    return merged

def read_imagery(work):
    """The outlines drawn from aerial pictures that lie in the box, as rings in the game's metres (kept in the cache)."""
    files = sorted(glob.glob(os.path.join(work, 'ms', '*.csv.gz')))
    if not files: return []
    kept = os.path.join(work, 'cache', 'imagery.pickle')
    if os.path.exists(kept) and os.path.getmtime(kept) > max(os.path.getmtime(f) for f in files): return pickle.load(open(kept, 'rb'))
    first = re.compile(rb'\[\[\[([-\d.]+), ([-\d.]+)\]')
    rings = []
    for name in files:
        for line in gzip.open(name):
            m = first.search(line)
            if not m or not (LON0 <= float(m.group(1)) <= LON1 and LAT0 <= float(m.group(2)) <= LAT1): continue
            geometry = json.loads(line)['geometry']
            if geometry['type'] != 'Polygon': continue
            ring = np.array(geometry['coordinates'][0])
            rings.append(np.column_stack([to_x(ring[:, 0]), to_z(ring[:, 1])]))
        print('read', os.path.basename(name), len(rings), flush=True)
    pickle.dump(rings, open(kept, 'wb'), protocol=4)
    return rings

def unmapped(rings, buildings):
    """Of the outlines from the pictures, the ones OpenStreetMap has no building near: { key: (class, levels, [[ring]]) }."""
    mapped = shapely.STRtree([Polygon(polygons[0][0]) for key in sorted(buildings) for polygons in [buildings[key][2]]])
    out = {}
    step = 100000
    for start in range(0, len(rings), step):
        part = rings[start:start + step]
        shapes = shapely.polygons([shapely.linearrings(r) for r in part])
        area = shapely.area(shapes)
        near = np.zeros(len(part), bool)
        near[mapped.query(shapes, predicate='dwithin', distance=IMAGERY_CLEAR_M)[0]] = True
        for at in np.flatnonzero(~near & (area >= IMAGERY_MIN_M2)): out[('i', start + int(at))] = (0, 0, [[part[at]]])
    return out

# ---------------------------------------------------------------- footprints into rectangles

def box_of(rectangle):
    """A shapely rectangle as (cx, cz, angle of its long side, length, width)."""
    c = np.asarray(rectangle.exterior.coords)[:4]
    a, b = c[1] - c[0], c[2] - c[1]
    la, lb = float(np.hypot(*a)), float(np.hypot(*b))
    mid = (c[0] + c[2]) / 2
    if la >= lb: return (float(mid[0]), float(mid[1]), math.atan2(a[1], a[0]), la, lb)
    return (float(mid[0]), float(mid[1]), math.atan2(b[1], b[0]), lb, la)

def whole(polygon, fill):
    """The smallest rectangle round a footprint, drawn in so that it has the footprint's area."""
    cx, cz, angle, length, width = box_of(shapely.oriented_envelope(polygon))
    shrink = math.sqrt(min(1.0, fill))
    return (cx, cz, angle, length * shrink, width * shrink)

def best_piece(piece):
    """The largest rectangle that stands on one edge of a polygon and lies inside it: (area, shapely polygon) or None."""
    rings = [np.asarray(piece.exterior.coords)] + [np.asarray(r.coords) for r in piece.interiors]
    points = np.vstack([r[:-1] for r in rings])
    quads = []
    for ring in rings:
        a, b = ring[:-1], ring[1:]
        d = b - a
        length = np.hypot(d[:, 0], d[:, 1])
        for k in np.flatnonzero(length >= 3.0):
            u = d[k] / length[k]
            for n in (np.array([-u[1], u[0]]), np.array([u[1], -u[0]])):
                # how deep it may go: to each corner of the polygon that lies on that side of the edge
                depth = (points - a[k]) @ n
                depths = np.unique(np.round(depth[depth >= MIN_SIDE_M] * 2) / 2)[:14]
                for t in depths: quads.append((a[k], b[k], b[k] + n * t, a[k] + n * t, a[k]))
    if not quads: return None
    candidates = shapely.polygons(np.array(quads))
    area = shapely.area(candidates)
    inside = shapely.area(shapely.intersection(candidates, piece))
    good = inside >= PIECE_FILL * area
    if not good.any(): return None
    k = int(np.argmax(np.where(good, inside, 0)))
    return float(inside[k]), candidates[k]

def rectangles_of(rings, plain=False):
    """
    A footprint (outer ring, then holes) as rectangles: [(cx, cz, angle, length, width)], and flags (row, odd).
    plain: a small one is its rectangle whatever its shape (the outlines from the pictures: a house is a house).
    """
    try:
        polygon = Polygon(rings[0], rings[1:])
        if not polygon.is_valid: polygon = polygon.buffer(0)
        if polygon.geom_type == 'MultiPolygon': polygon = max(polygon.geoms, key=lambda g: g.area)
    except Exception:
        return [], 0
    area = polygon.area
    if polygon.is_empty or area < MIN_AREA_M2: return [], 0
    polygon = polygon.simplify(0.4)
    if polygon.geom_type != 'Polygon' or polygon.is_empty: return [], 0
    fill = area / max(1e-6, shapely.oriented_envelope(polygon).area)
    ring = len(polygon.interiors) > 0 and sum(Polygon(r).area for r in polygon.interiors) > 40
    if (fill >= WHOLE_FILL and not ring) or (plain and area < 160): return [whole(polygon, fill)], 0
    # cut along its edges: the largest rectangle that stands on an edge and stays inside, again and again
    rest, out, covered = polygon, [], 0.0
    for _ in range(MOST_PIECES):
        best = None
        for piece in (rest.geoms if rest.geom_type == 'MultiPolygon' else [rest]):
            if piece.geom_type != 'Polygon' or piece.area < MIN_AREA_M2: continue
            found = best_piece(piece)
            if found and (best is None or found[0] > best[0]): best = found
        if best is None: break
        box = box_of(best[1])
        if box[4] >= MIN_SIDE_M and box[3] * box[4] >= MIN_AREA_M2:
            out.append(box)
            covered += best[0]
        rest = rest.difference(best[1].buffer(0.05))
        if rest.is_empty or rest.area < max(MIN_AREA_M2, 0.06 * area): break
    if covered < 0.6 * area:
        return [whole(polygon, fill)], 2          # a shape that will not be cut (round, ragged): its rectangle, marked odd
    return out, (1 if ring else 0)

def cut_long(box):
    """A rectangle too long for the file's numbers as several."""
    cx, cz, angle, length, width = box
    most = SIZE_MOST * SIZE_STEP_M
    nl, nw = math.ceil(length / most), math.ceil(width / most)
    if nl == 1 and nw == 1: return [box]
    ux, uz = math.cos(angle), math.sin(angle)
    out = []
    for i in range(nl):
        for j in range(nw):
            du, dv = (i + 0.5) / nl * length - length / 2, (j + 0.5) / nw * width - width / 2
            out.append((cx + ux * du - uz * dv, cz + uz * du + ux * dv, angle, length / nl, width / nw))
    return out

def far_from_city(x, z): return math.hypot(x - to_x(CITY_LON), z - to_z(CITY_LAT)) > CITY_REACH_M

def leave_out_small(rows):
    """The rows without the small plain buildings away from the city (FAR_MIN_M2)."""
    pieces = collections.Counter(row[0] for row in rows)
    plain = {CLASSES.index(c) for c in ('other', 'house', 'garage', 'shed')}
    return [r for r in rows if not (r[7] * r[8] < FAR_MIN_M2 and pieces[r[0]] == 1 and r[2] in plain and r[3] <= 2 and far_from_city(r[4], r[5]))]

def rectangles_of_many(job):
    return [(key, cls, levels, *rectangles_of(rings, key[0] == 'i')) for key, cls, levels, rings in job]

def all_rectangles(buildings):
    """Every building as rows (key, piece, class, levels, cx, cz, angle, length, width, flags), in the order of the keys."""
    jobs, job = [], []
    for key in sorted(buildings):
        cls, levels, polygons = buildings[key]
        for at, rings in enumerate(polygons):
            job.append(((key[0], key[1], at), cls, levels, rings))
            if len(job) == 2000: jobs.append(job); job = []
    if job: jobs.append(job)
    rows = []
    with Pool() as pool:
        for done in pool.imap(rectangles_of_many, jobs, chunksize=1):
            for key, cls, levels, boxes, flags in done:
                piece = 0
                for box in boxes:
                    for part in cut_long(box):
                        rows.append((key, piece, cls, levels, *part, flags))
                        piece += 1
    return rows

# ---------------------------------------------------------------- streets

def simplify(points, keep, tolerance):
    """Douglas and Peucker's thinning of a line, with the points marked in `keep` (its junctions) never dropped."""
    n = len(points)
    kept = np.zeros(n, bool)
    kept[0] = kept[-1] = True
    kept |= keep
    fixed = np.flatnonzero(kept)
    stack = [(fixed[i], fixed[i + 1]) for i in range(len(fixed) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        d = points[b] - points[a]
        length = math.hypot(d[0], d[1])
        rel = points[a + 1:b] - points[a]
        dist = np.abs(rel[:, 0] * d[1] - rel[:, 1] * d[0]) / length if length > 1e-6 else np.hypot(rel[:, 0], rel[:, 1])
        k = int(np.argmax(dist))
        if dist[k] > tolerance:
            kept[a + 1 + k] = True
            stack.append((a, a + 1 + k)); stack.append((a + 1 + k, b))
    return points[kept]

def settled_at(built, x, z):
    col = int((x / WORLD_W_M + 0.5) * GRID_W); row = int((z / WORLD_H_M + 0.5) * GRID_H)
    if col < 0 or row < 0 or col >= GRID_W or row >= GRID_H: return 0.0
    return built[row, col]

def street_lines(ways, built):
    """The streets as [(class, points, bridge)], thinned, their junctions kept; service ways only inside settlements."""
    uses = collections.Counter()
    for highway, refs, points, ref, bridge in ways.values():
        for r in set(refs): uses[r] += 1
        uses[refs[0]] += 1; uses[refs[-1]] += 1          # an end is always kept
    out = []
    for key in sorted(ways):
        highway, refs, points, ref, bridge = ways[key]
        cls = STREET[highway]
        if cls == 6:
            length = float(np.hypot(*np.diff(points, axis=0).T).sum())
            mid = points[len(points) // 2]
            if length < SERVICE_MIN_M or settled_at(built, mid[0], mid[1]) < SETTLED_MIN: continue
        keep = np.array([uses[r] > 1 for r in refs])
        out.append((cls, simplify(points, keep, FAR_STREET_TOLERANCE_M if far_from_city(*points[0]) else STREET_TOLERANCE_M), bridge))
    return out

def clip_to_tiles(lines):
    """Each line cut at the tiles' borders: { tile: [(class, [(qx, qz), ...], bridge)] }, corners in steps of TILE_M / POS_STEPS."""
    tiles = collections.defaultdict(list)
    for cls, points, bridge in lines:
        run, run_tile = [], None
        def flush():
            nonlocal run
            if run_tile is not None and len(run) >= 2: tiles[run_tile].append((cls, run, bridge))
            run = []
        for i in range(len(points) - 1):
            ax, az = points[i]; bx, bz = points[i + 1]
            # where this piece crosses a border, in order along it
            cuts = [0.0, 1.0]
            for lo, hi in ((ax, bx), (az, bz)):
                if lo == hi: continue
                for g in range(math.floor(min(lo, hi) / TILE_M) + 1, math.floor(max(lo, hi) / TILE_M) + 1):
                    t = (g * TILE_M - lo) / (hi - lo)
                    if 0 < t < 1: cuts.append(t)
            cuts.sort()
            for t0, t1 in zip(cuts, cuts[1:]):
                if t1 - t0 < 1e-9: continue
                tm = (t0 + t1) / 2
                tile = (math.floor((ax + (bx - ax) * tm) / TILE_M), math.floor((az + (bz - az) * tm) / TILE_M))
                if not (-COLS // 2 <= tile[0] < COLS // 2 and -ROWS // 2 <= tile[1] < ROWS // 2):
                    flush(); run_tile = None
                    continue
                def q(t):
                    return (min(POS_STEPS, max(0, round(((ax + (bx - ax) * t) / TILE_M - tile[0]) * POS_STEPS))),
                            min(POS_STEPS, max(0, round(((az + (bz - az) * t) / TILE_M - tile[1]) * POS_STEPS))))
                if tile != run_tile:
                    flush(); run_tile = tile; run = [q(t0)]
                p = q(t1)
                if p != run[-1]: run.append(p)
        flush()
    return tiles

def join_lines(lines, tolerance):
    """Ways that meet end to end as long lines ([points]), then thinned: for the roads and railways of lines.json."""
    ends = collections.defaultdict(list)
    for at, (refs, points) in enumerate(lines):
        ends[refs[0]].append(at); ends[refs[-1]].append(at)
    used = [False] * len(lines)
    out = []
    for at in range(len(lines)):
        if used[at]: continue
        used[at] = True
        refs, points = list(lines[at][0]), [tuple(p) for p in lines[at][1]]
        for back in (False, True):
            while True:
                end = refs[0] if back else refs[-1]
                # go on only where exactly one other way goes on: at a fork a line ends
                others = [k for k in ends[end] if not used[k]]
                if len(ends[end]) != 2 or len(others) != 1: break
                k = others[0]; used[k] = True
                r, p = list(lines[k][0]), [tuple(q) for q in lines[k][1]]
                if (r[-1] if back else r[0]) != end: r.reverse(); p.reverse()
                if back: refs = r[:-1] + refs; points = p[:-1] + points
                else: refs += r[1:]; points += p[1:]
        pts = np.array(points)
        out.append(simplify(pts, np.zeros(len(pts), bool), tolerance))
    return out

# ---------------------------------------------------------------- which way a building faces

def fronts(rows, lines):
    """For each rectangle the turn (the game's yaw: its front looks along its own -z) and its sides (along the front, deep)."""
    tree = shapely.STRtree([shapely.LineString(points) for cls, points, bridge in lines if len(points) >= 2])
    geoms = tree.geometries
    mids = shapely.points([(r[4], r[5]) for r in rows])
    near, dist = tree.query_nearest(mids, max_distance=FRONT_REACH_M, return_distance=True, all_matches=False)
    toward = np.full((len(rows), 2), np.nan)
    if len(near[0]):
        link = shapely.shortest_line(mids[near[0]], geoms[near[1]])
        ends = shapely.get_coordinates(link).reshape(-1, 2, 2)
        toward[near[0]] = ends[:, 1] - ends[:, 0]
    out = []
    for at, row in enumerate(rows):
        cx, cz, angle, length, width = row[4:9]
        ux, uz = math.cos(angle), math.sin(angle)
        # the sides it could face: across its width (either long side), and for a near-square one its ends too
        faces = [(-uz, ux, length, width), (uz, -ux, length, width)]
        if length < 1.35 * width: faces += [(ux, uz, width, length), (-ux, -uz, width, length)]
        tx, tz = toward[at]
        if tx != tx or (tx == 0 and tz == 0): tx, tz = 0.26, 0.97       # no street near: toward the south, a little east
        fx, fz, along, deep = max(faces, key=lambda f: (round(f[0] * tx + f[1] * tz, 6), f[0], f[1]))
        out.append((math.atan2(-fx, -fz), along, deep))
    return out

# ---------------------------------------------------------------- writing

def write_towns(path, rows, turns, tiles_of_streets, marks):
    """
    towns.bin, little-endian, every part but the last starting on a multiple of four bytes:
      header, 40 bytes: 'SHT2'; u16 TILE_M, COLS, ROWS, POS_STEPS; u32 tiles, buildings, small buildings, street
        corners, marks; u16 the most of each (buildings, small buildings, corners) in one tile; u16 0
      one entry a tile that holds anything, 12 bytes, by tile number: u32 tile = (row + ROWS/2) * COLS + (col + COLS/2)
        (col = floor(x / TILE_M)); u16 buildings; u16 small buildings; u16 street corners; u16 0. A tile's
        buildings and corners follow the tiles' before it in the lists below.
      buildings, two u32 each: a = x | z << 12 | (turn & 255) << 24, b = turn >> 8 | wide << 1 | deep << 10 |
        class << 19 | levels << 23 | joined << 28 | row << 29 | odd << 30.  x, z: the middle, steps of
        TILE_M / POS_STEPS from the tile's north-west corner; turn: steps of a full turn / 512 (the game's yaw: the
        front looks along its own -z); wide (along the front), deep: half metres; class: CLASSES; levels: 0 when
        the map does not say; joined: it is another piece of the same footprint as the one before; row: its
        footprint has a courtyard; odd: its footprint could not be cut into rectangles and this is the box round it
      street corners, two u16 each: x | class << 13, z | bridge << 13; x and z 0..POS_STEPS from the tile's corner;
        class is 0 on every corner but a line's first (1 trunk and primary, 2 secondary, 3 tertiary,
        4 unclassified, 5 residential, 6 service and pedestrian), where bridge is 1 for a way the map calls a
        bridge. A line that leaves a tile ends on its border and starts again in the next.
      marks, 12 bytes each: f32 x, f32 z (metres), u8 kind (MARKS), u8 height (2 m steps, 0 unknown), u16 size (m)
      small buildings, 5 bytes each (most of them: a whole footprint of one rectangle, no side over SMALL_MOST_M,
        nothing known of it but its outline): 40 bits, low byte first: x (11 bits, steps of TILE_M / SMALL_STEPS),
        z (11), turn (8, steps of a full turn / 256), wide - SMALL_LEAST_M (5, whole metres), deep - SMALL_LEAST_M (5)
    """
    pieces = collections.Counter(row[0] for row in rows)
    by_tile = collections.defaultdict(lambda: ([], []))
    for at, row in enumerate(rows):
        tile = (math.floor(row[4] / TILE_M), math.floor(row[5] / TILE_M))
        if not (-COLS // 2 <= tile[0] < COLS // 2 and -ROWS // 2 <= tile[1] < ROWS // 2): continue
        # (a house of one storey is drawn as an outline of its size with nothing known is: it needs no long record)
        small = CLASSES[row[2]] in ('other', 'house') and row[3] <= 1 and row[9] == 0 and pieces[row[0]] == 1 and max(row[7], row[8]) <= SMALL_MOST_M + 0.49
        by_tile[tile][1 if small else 0].append(at)
    number_of = lambda tile: (tile[1] + ROWS // 2) * COLS + (tile[0] + COLS // 2)
    tiles = sorted(set(by_tile) | set(tiles_of_streets), key=number_of)
    table, buildings, smalls, corners = bytearray(), bytearray(), bytearray(), bytearray()
    most = [0, 0, 0]; count = [0, 0, 0]
    for tile in tiles:
        big, small = by_tile[tile] if tile in by_tile else ([], [])
        last = None
        for at in big:
            key, piece, cls, levels, cx, cz = rows[at][:6]
            flags = rows[at][9]
            turn, along, deep = turns[at]
            x = min(POS_STEPS - 1, max(0, int((cx / TILE_M - tile[0]) * POS_STEPS)))
            z = min(POS_STEPS - 1, max(0, int((cz / TILE_M - tile[1]) * POS_STEPS)))
            t = round(turn / (2 * math.pi) * YAW_STEPS) % YAW_STEPS
            w = min(SIZE_MOST, max(1, round(along / SIZE_STEP_M))); d = min(SIZE_MOST, max(1, round(deep / SIZE_STEP_M)))
            joined = 1 if last == key else 0
            last = key
            a = x | z << 12 | (t & 255) << 24
            b = t >> 8 | w << 1 | d << 10 | cls << 19 | levels << 23 | joined << 28 | (flags & 1) << 29 | (flags >> 1 & 1) << 30
            buildings += struct.pack('<II', a, b)
        for at in small:
            cx, cz = rows[at][4:6]
            turn, along, deep = turns[at]
            x = min(SMALL_STEPS - 1, max(0, int((cx / TILE_M - tile[0]) * SMALL_STEPS)))
            z = min(SMALL_STEPS - 1, max(0, int((cz / TILE_M - tile[1]) * SMALL_STEPS)))
            t = round(turn / (2 * math.pi) * SMALL_YAW_STEPS) % SMALL_YAW_STEPS
            w = min(31, max(0, round(along - SMALL_LEAST_M))); d = min(31, max(0, round(deep - SMALL_LEAST_M)))
            smalls += (x | z << 11 | t << 22 | w << 30 | d << 35).to_bytes(5, 'little')
        n_corners = 0
        for cls, run, bridge in tiles_of_streets.get(tile, []):
            for k, (qx, qz) in enumerate(run):
                corners += struct.pack('<HH', qx | (cls << 13 if k == 0 else 0), qz | (bridge << 13 if k == 0 else 0))
            n_corners += len(run)
        ns = (len(big), len(small), n_corners)
        if max(ns) > 65535: raise SystemExit('a tile holds more than the file can say')
        table += struct.pack('<IHHHH', number_of(tile), *ns, 0)
        for k in range(3): most[k] = max(most[k], ns[k]); count[k] += ns[k]
    packed = bytearray()
    for kind, height, size, x, z in marks:
        packed += struct.pack('<ffBBH', x, z, MARKS.index(kind), min(255, round(height / 2)), min(65535, round(size)))
    header = struct.pack('<4sHHHHIIIIIHHHH', b'SHT2', TILE_M, COLS, ROWS, POS_STEPS, len(tiles), count[0], count[1], count[2], len(marks), *most, 0)
    assert len(header) == 40
    parts = (header, table, buildings, corners, packed, smalls)
    with open(path, 'wb') as f:
        for part in parts: f.write(part)
    return {'tiles': len(tiles), 'buildings': count[0], 'small': count[1], 'corners': count[2], 'marks': len(marks), 'most': most,
            'bytes': sum(map(len, parts)), 'table_bytes': len(table), 'building_bytes': len(buildings), 'small_bytes': len(smalls), 'street_bytes': len(corners)}

def lon_lat(lines):
    out = []
    for points in lines:
        if len(points) < 2: continue
        # only what comes near the box
        if not any(in_box(p[0], p[1], 3000) for p in points): continue
        out.append([[round(to_lon(p[0]), 5), round(to_lat(p[1]), 5)] for p in points])
    out.sort()
    return out

# ---------------------------------------------------------------- what the map marks

def marks_of(marks):
    """The things that stand out: [(kind, height m, size m, x, z)], one for each, nearest duplicates of a kind dropped."""
    out = []
    for key in sorted(marks, key=str):
        kind, height, name, points = marks[key]
        mid = (points.min(axis=0) + points.max(axis=0)) / 2
        span = points.max(axis=0) - points.min(axis=0)
        size = float(max(span)) if len(points) > 1 else 0.0
        out.append((kind, height, size, float(mid[0]), float(mid[1]), name))
    kept = []
    for m in out:
        if any(k[0] == m[0] and math.hypot(k[3] - m[3], k[4] - m[4]) < 25 for k in kept[-400:]): continue
        kept.append(m)
    return kept

# ---------------------------------------------------------------- the report

def report(rows, lines, places, built, marks, made, mapped, pictured):
    print('towns.bin: %.2f MB (tile table %.0f kB, buildings %.2f MB at 8 bytes, small buildings %.2f MB at 5, streets %.2f MB at 4 bytes a corner)' % (
        made['bytes'] / 1e6, made['table_bytes'] / 1e3, made['building_bytes'] / 1e6, made['small_bytes'] / 1e6, made['street_bytes'] / 1e6))
    print('  %d tiles hold something; %d rectangles (%d of them small) of %d footprints: %d mapped, %d from the pictures; the busiest tile %d + %d rectangles, %d street corners' % (
        made['tiles'], made['buildings'] + made['small'], made['small'], len({r[0] for r in rows}), mapped, pictured, *made['most']))
    by_class = collections.Counter(CLASSES[r[2]] for r in rows if r[1] == 0 and r[0][0] != 'i')
    print('  mapped footprints by class:', dict(by_class.most_common()))
    print('  with levels: %d; cut into more than one rectangle: %d; round a courtyard: %d; odd: %d' % (
        sum(1 for r in rows if r[1] == 0 and r[3] > 0), sum(1 for r in rows if r[1] == 1),
        len({r[0] for r in rows if r[9] & 1}), sum(1 for r in rows if r[9] & 2)))
    km = collections.Counter()
    for cls, points, bridge in lines: km[cls] += float(np.hypot(*np.diff(points, axis=0).T).sum()) / 1000
    print('  streets, km by class (1 main .. 6 service):', {k: round(v) for k, v in sorted(km.items())}, 'corners', sum(len(l[1]) for l in lines))
    print('  marks:', dict(collections.Counter(m[0] for m in marks)))
    first = [r for r in rows if r[1] == 0]
    xs = np.array([r[4] for r in first]); zs = np.array([r[5] for r in first]); own = np.array([r[0][0] != 'i' for r in first])
    rank = sorted(places.values(), key=lambda p: (-p[2], p[0]))[:20]
    print('  buildings within 2.5 km (a town) or 7 km (a city) of the twenty biggest places: mapped, from the pictures')
    for name, kind, population, x, z in rank:
        reach = 7000 if kind == 'city' else 2500
        near = (xs - x) ** 2 + (zs - z) ** 2 < reach * reach
        print('    %-24s %-5s pop %7d  %6d %6d' % (name, kind, population, int((near & own).sum()), int((near & ~own).sum())))
    # built-up cells of the land cover with no building, and of those the ones a street runs through
    col = np.clip(((xs / WORLD_W_M + 0.5) * GRID_W).astype(int), 0, GRID_W - 1); row = np.clip(((zs / WORLD_H_M + 0.5) * GRID_H).astype(int), 0, GRID_H - 1)
    has_mapped = np.zeros((GRID_H, GRID_W), bool); has_mapped[row[own], col[own]] = True
    has = np.zeros((GRID_H, GRID_W), bool); has[row, col] = True
    street = np.zeros((GRID_H, GRID_W), bool)
    for cls, points, bridge in lines:
        for a, b in zip(points[:-1], points[1:]):
            n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 60))
            for k in range(n + 1):
                x, z = a + (b - a) * k / n
                c, r = int((x / WORLD_W_M + 0.5) * GRID_W), int((z / WORLD_H_M + 0.5) * GRID_H)
                if 0 <= c < GRID_W and 0 <= r < GRID_H: street[r, c] = True
    town = built >= 0.5
    print('  land-cover cells that are half built-up or more: %d; with no mapped building: %d (%.0f%%); with no building from either source: %d (%.0f%%); of those with a street: %d' % (
        town.sum(), (town & ~has_mapped).sum(), 100.0 * (town & ~has_mapped).sum() / max(1, town.sum()),
        (town & ~has).sum(), 100.0 * (town & ~has).sum() / max(1, town.sum()), (town & ~has & street).sum()))

def main():
    work, out = sys.argv[1], sys.argv[2]
    start = time.time()
    data = read_all(work)
    built = np.asarray(Image.open(os.path.join(out, 'cover1.png')).convert('RGB'))[:, :, 2] / 255.0
    lines = street_lines(data['ways'], built)
    print('streets thinned', round(time.time() - start), 's', flush=True)
    mapped = len(data['buildings'])
    pictured = unmapped(read_imagery(work), data['buildings'])
    print('outlines from the pictures with no mapped building near:', len(pictured), round(time.time() - start), 's', flush=True)
    data['buildings'].update(pictured)
    kept = os.path.join(work, 'cache', 'rows.pickle')
    if os.path.exists(kept) and os.path.getmtime(kept) > max(os.path.getmtime(f) for f in glob.glob(os.path.join(work, 'cache', '*.pbf.pickle')) + [os.path.join(work, 'cache', 'imagery.pickle')]):
        rows = pickle.load(open(kept, 'rb'))
    else:
        rows = all_rectangles(data['buildings'])
        pickle.dump(rows, open(kept, 'wb'), protocol=4)
    whole = len({r[0] for r in rows})
    rows = leave_out_small(rows)
    print('footprints: %d, of them drawn %d' % (whole, len({r[0] for r in rows})))
    print('footprints cut', round(time.time() - start), 's', flush=True)
    turns = fronts(rows, lines)
    marks = marks_of(data['marks'])
    made = write_towns(os.path.join(out, 'towns.bin'), rows, turns, clip_to_tiles(lines), [m[:5] for m in marks])
    main_roads = join_lines([(w[1], w[2]) for k, w in sorted(data['ways'].items()) if w[0] in ('trunk', 'primary')], MAIN_TOLERANCE_M)
    rails = join_lines([data['rails'][k] for k in sorted(data['rails'])], MAIN_TOLERANCE_M)
    roads_out, rails_out = lon_lat(main_roads), lon_lat(rails)
    json.dump({'roads': roads_out, 'rails': rails_out}, open(os.path.join(out, 'lines.json'), 'w'), separators=(',', ':'))
    print('lines.json: %d roads with %d corners, %d railways with %d corners, %.0f kB' % (
        len(roads_out), sum(map(len, roads_out)), len(rails_out), sum(map(len, rails_out)), os.path.getsize(os.path.join(out, 'lines.json')) / 1e3))
    report(rows, lines, data['places'], built, marks, made, mapped, len(pictured))
    # for whoever wants to look at it (the plots, the landmark list): the marks with their names, beside the cache
    json.dump([{'kind': m[0], 'height': m[1], 'size': round(m[2]), 'lat': round(to_lat(m[4]), 5), 'lon': round(to_lon(m[3]), 5), 'name': m[5]} for m in marks],
              open(os.path.join(work, 'cache', 'marks.json'), 'w'), ensure_ascii=False, indent=0)
    print('done in', round(time.time() - start), 's')

if __name__ == '__main__':
    main()
