#!/usr/bin/env python3
"""Bakes the towns of the Donbas region (heli/data/donbas/towns.bin) and its main roads and railways (lines.json) from
OpenStreetMap. A development tool: the game never runs it. All the work is done by tools/bake-towns-kharkiv.py, which this
loads and gives another box; here stands only which small outlines are left out, and where, to keep the file under 6 MB.

Inputs, downloaded by hand into a work folder (argument 1):
  *_oblast.osm.pbf   the OpenStreetMap extracts of every oblast that touches the box: dnipropetrovsk, zaporizhia, donetsk,
              kharkiv and luhansk, from https://download.openstreetmap.fr/extracts/europe/ukraine/<name>_oblast.osm.pbf
              (data (c) OpenStreetMap contributors, ODbL; the dates are in docs/donbas/SOURCES.md)
  ms/*.csv.gz Microsoft's GlobalMLBuildingFootprints (ODbL), the files whose quadkeys touch the box, as listed in
              https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv (the release of 3 Feb 2026),
              saved as <country>_<quadkey>.csv.gz
  It also reads cover1.png and aux.png (bake-map-donbas.py, which runs first) from the output folder.
Output (argument 2, heli/data/donbas): towns.bin and lines.json, as bake-towns-kharkiv.py describes them.
The same inputs give the same bytes. What it read is kept in <work>/cache.
Run: python3 tools/bake-towns-donbas.py <work folder> data/donbas     Needs osmium, shapely, numpy, Pillow, scipy.
"""
import collections, importlib.util, json, math, multiprocessing, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location('bake_towns_kharkiv', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bake-towns-kharkiv.py'))
base = importlib.util.module_from_spec(_spec); sys.modules['bake_towns_kharkiv'] = base; _spec.loader.exec_module(base)

# The box and the grid. Keep in step with tools/bake-map-donbas.py.
base.LON0, base.LON1, base.LAT0, base.LAT1 = 34.9, 38.2, 47.55, 49.05
base.WORLD_W_M, base.WORLD_H_M = W, H = 244372.0, 166747.0
base.LON_MID, base.LAT_MID = (base.LON0 + base.LON1) / 2, (base.LAT0 + base.LAT1) / 2
base.COLS, base.ROWS = 2 * math.ceil(W / 2 / base.TILE_M), 2 * math.ceil(H / 2 / base.TILE_M)
base.MAIN_TOLERANCE_M = 4.0
LINE_PIECES_MOST, BYTES_MOST = 60000, 6000000

# Where a small plain building is left out, and under how many square metres. The cities that keep theirs longest, with the
# reach of each; then the ground within NEAR_M of the front; then the rest of ours; then what lies deep on the other side.
KEPT = [(35.03, 48.465, 15000), (35.14, 47.85, 14000), (37.56, 48.735, 8000), (37.61, 48.86, 7000), (37.18, 48.28, 7000)]    # Dnipro, Zaporizhzhia, Kramatorsk, Sloviansk, Pokrovsk
NEAR_M, DEEP_M = 25000.0, 20000.0
LEAST_M2 = {'kept': 72.0, 'near': 145.0, 'ours': 200.0, 'deep': 300.0}
STREET_TOLERANCE_M = {'kept': 2.0, 'near': 3.5, 'ours': 5.0, 'deep': 7.0}       # how true a street's line is kept between its junctions
SERVICE_WAYS = ('kept',)                  # where the ways between blocks of flats and the like are drawn at all
if os.environ.get('LEAST_M2'): LEAST_M2 = dict(zip(LEAST_M2, map(float, os.environ['LEAST_M2'].split(','))))

class Zones:
    def __init__(self, folder):
        theirs = np.asarray(Image.open(os.path.join(folder, 'aux.png')).convert('RGB'))[:, :, 2] > 127
        cell = (H / base.GRID_H, W / base.GRID_W)
        self.theirs = theirs
        self.far = np.where(theirs, ndi.distance_transform_edt(theirs, sampling=cell), ndi.distance_transform_edt(~theirs, sampling=cell))
    def at(self, x, z):
        for lon, lat, reach in KEPT:
            if math.hypot(x - base.to_x(lon), z - base.to_z(lat)) < reach: return 'kept'
        c = min(base.GRID_W - 1, max(0, int((x / W + 0.5) * base.GRID_W))); r = min(base.GRID_H - 1, max(0, int((z / H + 0.5) * base.GRID_H)))
        if self.theirs[r, c]: return 'near' if self.far[r, c] < DEEP_M else 'deep'
        return 'near' if self.far[r, c] < NEAR_M else 'ours'

def street_lines(ways, built, zones):
    """bake-towns-kharkiv.py's, with a tolerance for each zone and service ways only where SERVICE_WAYS says."""
    uses = collections.Counter()
    for highway, refs, points, ref, bridge in ways.values():
        uses.update(set(refs)); uses[refs[0]] += 1; uses[refs[-1]] += 1          # an end is always kept
    out = []
    for key in sorted(ways):
        highway, refs, points, ref, bridge = ways[key]
        cls = base.STREET[highway]; zone = zones.at(*points[0])
        if cls == 6:
            mid = points[len(points) // 2]
            if zone not in SERVICE_WAYS or float(np.hypot(*np.diff(points, axis=0).T).sum()) < base.SERVICE_MIN_M or base.settled_at(built, mid[0], mid[1]) < base.SETTLED_MIN: continue
        out.append((cls, base.simplify(points, np.array([uses[r] > 1 for r in refs]), STREET_TOLERANCE_M[zone]), bridge))
    return out

def main():
    zones = Zones(sys.argv[2])
    plain = {base.CLASSES.index(c) for c in ('other', 'house', 'garage', 'shed')}
    def leave_out_small(rows):
        pieces = collections.Counter(row[0] for row in rows); left = collections.Counter(); kept = []
        for r in rows:
            zone = zones.at(r[4], r[5])
            if r[7] * r[8] < LEAST_M2[zone] and pieces[r[0]] == 1 and r[2] in plain and r[3] <= 2: left[zone] += 1
            else: kept.append(r)
        print('small ones left out, by zone:', {z: left[z] for z in LEAST_M2}, 'under', LEAST_M2, 'm2')
        print('rectangles kept, by zone:', dict(sorted(collections.Counter(zones.at(r[4], r[5]) for r in kept).items())))
        return kept
    base.leave_out_small = leave_out_small
    base.street_lines = lambda ways, built: street_lines(ways, built, zones)
    base.main()
    lines = json.load(open(os.path.join(sys.argv[2], 'lines.json')))
    pieces = sum(len(l) - 1 for l in lines['roads'] + lines['rails']); size = os.path.getsize(os.path.join(sys.argv[2], 'towns.bin'))
    print('lines.json: %d pieces of line (at most %d); towns.bin: %d bytes (at most %d)' % (pieces, LINE_PIECES_MOST, size, BYTES_MOST))
    if pieces > LINE_PIECES_MOST or size > BYTES_MOST: raise SystemExit('too big')

if __name__ == '__main__':
    multiprocessing.set_start_method('fork')
    main()
