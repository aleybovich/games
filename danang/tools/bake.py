# Bake OSM + DEM for Da Nang into a compact game dataset in local metres.
import json, glob, math, hashlib, base64, sys, os
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
import dem
RAW, OUT = sys.argv[1], sys.argv[2]
LAT0, LAT1, LON0, LON1 = 15.97, 16.15, 108.14, 108.34
LATC, LONC = (LAT0+LAT1)/2, (LON0+LON1)/2
KX = 111320*math.cos(math.radians(LATC)); KY = 110574
W = (LON1-LON0)*KX; H = (LAT1-LAT0)*KY
def xy(lat, lon): return ((lon-LONC)*KX, -(lat-LATC)*KY)   # x east, y = three.js z (south positive)
RES = 10.0                                                   # class-map metres per pixel
MW, MH = int(W/RES), int(H/RES)
def px(lat, lon): x, z = xy(lat, lon); return ((x+W/2)/RES, (z+H/2)/RES)

areas = json.load(open(f'{RAW}/areas.json'))['elements']
roads = json.load(open(f'{RAW}/roads.json'))['elements']
blds = {}
for f in glob.glob(f'{RAW}/b_*.json'):
    for e in json.load(open(f))['elements']: blds[e['id']] = e

def rings(e):
    """Closed rings for a way or a multipolygon relation (outer only for relations; inners returned separately)."""
    if e['type'] == 'way': return [e['geometry']], []
    out = {'outer': [], 'inner': []}
    for m in e.get('members', []):
        if m['type'] == 'way' and 'geometry' in m: out.setdefault(m.get('role') or 'outer', []).append(m['geometry'])
    def join(parts):
        parts = [list(p) for p in parts]; res = []
        key = lambda p: (round(p['lat'], 7), round(p['lon'], 7))
        while parts:
            r = parts.pop(0)
            changed = True
            while key(r[0]) != key(r[-1]) and changed:
                changed = False
                for i, p in enumerate(parts):
                    if key(p[0]) == key(r[-1]): r += p[1:]
                    elif key(p[-1]) == key(r[-1]): r += p[::-1][1:]
                    elif key(p[-1]) == key(r[0]): r = p + r[1:]
                    elif key(p[0]) == key(r[0]): r = p[::-1] + r[1:]
                    else: continue
                    parts.pop(i); changed = True; break
            res.append(r)
        return res
    return join(out['outer']), join(out['inner'])

# ---- class map: 0 land, 1 water, 2 park/grass, 3 forest, 4 beach/sand, 5 runway/apron, 6 cemetery
CLASS = {'water': 1, 'park': 2, 'forest': 3, 'beach': 4, 'aero': 5, 'cem': 6}
def cls_of(t):
    if t.get('natural') == 'water' or t.get('waterway') == 'riverbank': return 'water'
    if t.get('landuse') == 'forest' or t.get('natural') == 'wood': return 'forest'
    if t.get('natural') in ('beach', 'sand'): return 'beach'
    if t.get('aeroway') in ('runway', 'apron', 'taxiway'): return 'aero'
    if t.get('landuse') == 'cemetery': return 'cem'
    if t.get('leisure') in ('park', 'golf_course', 'water_park') or t.get('landuse') in ('grass', 'recreation_ground'): return 'park'
    return None
img = Image.new('L', (MW, MH), 0); dr = ImageDraw.Draw(img)
order = ['park', 'cem', 'forest', 'beach', 'aero', 'water']
for want in order:
    for e in areas:
        t = e.get('tags', {}); c = cls_of(t)
        if c != want: continue
        if t.get('aeroway') == 'taxiway':
            dr.line([px(p['lat'], p['lon']) for p in e['geometry']], fill=CLASS[c], width=3); continue
        outer, inner = rings(e)
        for r in outer:
            if len(r) > 2: dr.polygon([px(p['lat'], p['lon']) for p in r], fill=CLASS[c])
        for r in inner:
            if len(r) > 2: dr.polygon([px(p['lat'], p['lon']) for p in r], fill=0)
# sea: flood fill from seeds with the coastline as a wall
wall = Image.new('L', (MW, MH), 0); dw = ImageDraw.Draw(wall)
for e in areas:
    if e.get('tags', {}).get('natural') == 'coastline':
        dw.line([px(p['lat'], p['lon']) for p in e['geometry']], fill=255, width=3)
wa = np.asarray(wall) > 0
sea = np.zeros((MH, MW), bool)
from collections import deque
seeds = [px(16.05, 108.335), px(16.13, 108.17), px(15.98, 108.33), px(16.145, 108.30)]
q = deque()
for sx, sy in seeds:
    sx, sy = int(sx), int(sy)
    if 0 <= sx < MW and 0 <= sy < MH and not wa[sy, sx]: sea[sy, sx] = True; q.append((sx, sy))
while q:
    x, y = q.popleft()
    for nx, ny in ((x+1, y), (x-1, y), (x, y+1), (x, y-1)):
        if 0 <= nx < MW and 0 <= ny < MH and not sea[ny, nx] and not wa[ny, nx]:
            sea[ny, nx] = True; q.append((nx, ny))
cm = np.asarray(img).copy()
# the coastline wall pixels next to the sea become sea too (closes the 3px seam)
grow = sea.copy(); grow[1:, :] |= sea[:-1, :]; grow[:-1, :] |= sea[1:, :]; grow[:, 1:] |= sea[:, :-1]; grow[:, :-1] |= sea[:, 1:]
grow2 = grow.copy(); grow2[1:, :] |= grow[:-1, :]; grow2[:-1, :] |= grow[1:, :]; grow2[:, 1:] |= grow[:, :-1]; grow2[:, :-1] |= grow[:, 1:]
sea_all = sea | (grow2 & wa)
cm[sea_all] = 1
print('sea fraction', sea_all.mean().round(3), 'water fraction', (cm == 1).mean().round(3))
Image.fromarray(cm).save(f'{OUT}/classes.png', optimize=True)

# ---- heightmap at 40 m, water pushed below the sea plane, land kept above it
HS = 40.0; HW, HH = int(W/HS)+1, int(H/HS)+1
sample = dem.load(f'{RAW}/dem')
hm = np.zeros((HH, HW), np.float32)
for j in range(HH):
    for i in range(HW):
        x = -W/2+i*HS; z = -H/2+j*HS
        hm[j, i] = sample(LATC - z/KY, LONC + x/KX)
# water mask at heightmap res (any water within the cell's 4x4 class pixels)
cw = (cm == 1)
def water_at(i, j):
    cx, cy = int(i*HS/RES), int(j*HS/RES)
    return cw[max(0, cy-1):cy+2, max(0, cx-1):cx+2].mean()
for j in range(HH):
    for i in range(HW):
        f = water_at(i, j)
        if f > 0.5: hm[j, i] = -4.0 if sea_all[min(MH-1, int(j*HS/RES)), min(MW-1, int(i*HS/RES))] else -2.5
        else: hm[j, i] = max(hm[j, i], 1.2 + 0.6*(1-f))
print('height range', hm.min(), hm.max())
q16 = np.clip(np.round((hm+10)*10), 0, 65535).astype('<u2')   # decimetres, offset -10 m

# ---- buildings
def hseed(i): return int(hashlib.md5(str(i).encode()).hexdigest()[:8], 16)/0xffffffff
def bheight(e, area):
    t = e.get('tags', {})
    for k in ('height', 'building:height'):
        try: return float(t[k].split()[0].replace(',', '.'))
        except Exception: pass
    try: return float(t['building:levels'])*3.4 + 0.8
    except Exception: pass
    kind = t.get('building', 'yes'); r = hseed(e['id'])
    big = min(1.0, area/2500)                          # bigger footprints stand taller
    if kind in ('hotel', 'apartments', 'commercial', 'office'): return 3.4*round(5 + r*7 + big*22) + 1
    if kind in ('roof', 'shed', 'hut', 'garage', 'kiosk'): return 3 + r*2
    if kind in ('industrial', 'warehouse', 'hangar'): return 8 + r*4
    if kind in ('school', 'hospital', 'university', 'public', 'government', 'retail'): return 3.4*round(2 + r*3 + big*3) + 1
    if area > 900: return 3.4*round(4 + r*10 + big*10) + 1   # unknown large block: likely a hotel or apartments
    return 3.4*(2 + int(r*3.99)) + 0.6                       # tube houses, 2-5 storeys
def ring_area(pts):
    return abs(sum(pts[i][0]*pts[(i+1)%len(pts)][1]-pts[(i+1)%len(pts)][0]*pts[i][1] for i in range(len(pts))))/2
B = []
for e in blds.values():
    g = e.get('geometry')
    if not g or len(g) < 4: continue
    pts = [xy(p['lat'], p['lon']) for p in g[:-1]]
    if any(abs(x) > W/2 or abs(z) > H/2 for x, z in pts): continue
    t = e.get('tags', {})
    flat = []
    for x, z in pts: flat += [round(x, 1), round(z, 1)]
    rec = [round(bheight(e, ring_area(pts)), 1), flat]
    if t.get('name'): rec.append(t['name'])
    B.append(rec)
print('buildings', len(B))

# ---- roads
RCLS = {'motorway': 0, 'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 3, 'motorway_link': 2, 'trunk_link': 2,
        'primary_link': 2, 'secondary_link': 3, 'residential': 4, 'unclassified': 4, 'living_street': 5}
R = []
for e in roads:
    t = e.get('tags', {}); c = RCLS.get(t.get('highway'))
    if c is None or 'geometry' not in e: continue
    flat = []
    for p in e['geometry']:
        x, z = xy(p['lat'], p['lon']); flat += [round(x, 1), round(z, 1)]
    rec = [c, 1 if t.get('bridge') in ('yes', 'viaduct') else 0, flat]
    if t.get('name'): rec.append(t['name'].replace('Đường ', ''))
    R.append(rec)
print('roads', len(R), 'bridges', sum(r[1] for r in R))

# ---- landmarks (named, hand-picked from real coordinates)
LM = [['Dragon Bridge', *xy(16.0612, 108.2270)], ['Lady Buddha, Linh Ung Pagoda', *xy(16.1003, 108.2778)],
      ['Marble Mountains', *xy(16.0036, 108.2638)], ['Da Nang Airport', *xy(16.0439, 108.1993)],
      ['My Khe Beach', *xy(16.0617, 108.2471)], ['Son Tra Peninsula', *xy(16.118, 108.275)],
      ['Han River Bridge', *xy(16.0721, 108.2266)], ['An Thuong', *xy(16.0465, 108.2448)]]
LM = [[n, round(x), round(z)] for n, x, z in LM]

# ---- An Thuong detail zone: every street with a width, alleys, footways, POIs, trees, small areas
ZLAT, ZLON, ZH = 16.047, 108.2445, 1200.0
zx, zz = xy(ZLAT, ZLON)
def inzone(x, z, pad=0): return abs(x-zx) <= ZH+pad and abs(z-zz) <= ZH+pad
at = json.load(open(f'{RAW}/anthuong.json'))['elements']
WID = {'motorway': 24, 'trunk': 24, 'primary': 22, 'secondary': 14, 'tertiary': 10, 'unclassified': 7, 'residential': 7.5,
       'living_street': 5, 'service': 4.5, 'pedestrian': 5, 'footway': 2.2, 'cycleway': 2, 'path': 1.6, 'steps': 2, 'track': 3,
       'motorway_link': 8, 'trunk_link': 8, 'primary_link': 8, 'secondary_link': 7}
KIND = {'motorway': 0, 'trunk': 0, 'primary': 0, 'secondary': 1, 'tertiary': 1, 'unclassified': 2, 'residential': 2,
        'living_street': 3, 'service': 3, 'track': 3, 'pedestrian': 4, 'footway': 4, 'cycleway': 4, 'path': 4, 'steps': 4}
def width(t):
    try: return float(t['width'].split()[0])
    except Exception: pass
    try: return max(WID.get(t['highway'], 6), float(t['lanes'])*3.3)
    except Exception: return WID.get(t.get('highway'), 6)
DR = []
for e in roads + [a for a in at if 'highway' in a.get('tags', {})]:
    t = e.get('tags', {}); hw = t.get('highway')
    if hw not in KIND or 'geometry' not in e: continue
    pts = [xy(p['lat'], p['lon']) for p in e['geometry']]
    if not any(inzone(x, z, 150) for x, z in pts): continue
    flat = []
    for x, z in pts: flat += [round(x, 1), round(z, 1)]
    DR.append([KIND[hw], round(width(t), 1), 1 if t.get('oneway') == 'yes' else 0, flat, t.get('name', '')])
def centroid(e):
    if e['type'] == 'node': return xy(e['lat'], e['lon'])
    g = e.get('geometry') or [m for mm in e.get('members', []) for m in mm.get('geometry', [])]
    if not g: return None
    pts = [xy(p['lat'], p['lon']) for p in g]
    return (sum(p[0] for p in pts)/len(pts), sum(p[1] for p in pts)/len(pts))
def poi_kind(t):
    a, tour = t.get('amenity'), t.get('tourism')
    if a == 'cafe': return 'cafe'
    if a in ('restaurant', 'fast_food', 'food_court', 'ice_cream'): return 'food'
    if a in ('bar', 'pub', 'nightclub', 'biergarten'): return 'bar'
    if tour in ('hotel', 'hostel', 'guest_house', 'apartment', 'motel'): return 'stay'
    if 'shop' in t: return 'shop'
    if a in ('pharmacy', 'atm', 'bank', 'clinic', 'hospital', 'dentist'): return 'service'
    if t.get('leisure') in ('fitness_centre', 'sports_centre') or a in ('gym',): return 'gym'
    return None
POI = []; seen = set()
for e in at:
    t = e.get('tags', {}); k = poi_kind(t); c = centroid(e)
    if not k or not c or not inzone(*c): continue
    n = t.get('name:en') or t.get('name') or ''
    key = (k, n, round(c[0]/5), round(c[1]/5))
    if key in seen: continue
    seen.add(key); POI.append([k, n, round(c[0], 1), round(c[1], 1)])
TREES = []
for e in at:
    t = e.get('tags', {})
    if t.get('natural') == 'tree' and e['type'] == 'node':
        x, z = xy(e['lat'], e['lon'])
        if inzone(x, z): TREES += [round(x, 1), round(z, 1)]
    if t.get('natural') == 'tree_row' and 'geometry' in e:
        pts = [xy(p['lat'], p['lon']) for p in e['geometry']]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            L = math.hypot(x1-x0, z1-z0); n = max(1, int(L/9))
            for i in range(n):
                x, z = x0+(x1-x0)*i/n, z0+(z1-z0)*i/n
                if inzone(x, z): TREES += [round(x, 1), round(z, 1)]
AKIND = {'grass': 'grass', 'park': 'grass', 'garden': 'grass', 'pitch': 'pitch', 'swimming_pool': 'pool', 'parking': 'paved',
         'school': 'paved', 'beach': 'sand', 'playground': 'grass', 'recreation_ground': 'grass', 'farmland': 'grass'}
AREAS = []
for e in at + [a for a in areas if a.get('tags', {}).get('natural') == 'beach']:
    t = e.get('tags', {}); k = AKIND.get(t.get('leisure')) or AKIND.get(t.get('landuse')) or AKIND.get(t.get('amenity')) or AKIND.get(t.get('natural'))
    if not k or e['type'] != 'way' or 'geometry' not in e: continue
    pts = [xy(p['lat'], p['lon']) for p in e['geometry']]
    if not any(inzone(x, z, 300) for x, z in pts): continue
    flat = []
    for x, z in pts: flat += [round(x, 1), round(z, 1)]
    AREAS.append([k, flat])
detail = dict(name='An Thuong', center=[round(zx, 1), round(zz, 1)], half=ZH, roads=DR, pois=POI, trees=TREES, areas=AREAS)
json.dump(detail, open(f'{OUT}/anthuong.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print('An Thuong: roads', len(DR), 'pois', len(POI), 'trees', len(TREES)//2, 'areas', len(AREAS),
      'KB', os.path.getsize(f'{OUT}/anthuong.json')//1000)

meta = dict(name='Da Nang', source='OpenStreetMap contributors (ODbL); elevation: AWS Terrain Tiles (Mapzen/USGS SRTM)',
            bbox=[LAT0, LON0, LAT1, LON1], center=[LATC, LONC], size=[round(W, 1), round(H, 1)],
            classRes=RES, classSize=[MW, MH], heightStep=HS, heightSize=[HW, HH],
            heights=base64.b64encode(q16.tobytes()).decode(), buildings=B, roads=R, landmarks=LM)
json.dump(meta, open(f'{OUT}/danang.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print('json MB', round(os.path.getsize(f'{OUT}/danang.json')/1e6, 2), 'classes KB', os.path.getsize(f'{OUT}/classes.png')//1000)
