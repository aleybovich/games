#!/usr/bin/env python3
"""Picks the names of the towns and villages near the front out of OpenStreetMap, for tools/bake-lanes.mjs: they are what the
radio can call a place that changes hands. A development tool: the game never runs it. Only names and places are taken,
nothing military; the data is (c) OpenStreetMap contributors, ODbL.

Inputs, downloaded by hand into a work folder (argument 1): *.pbf, the extracts of every oblast that touches the box,
              from https://download.openstreetmap.fr/extracts/ (the same ones tools/bake-towns*.py take).
Output (argument 3): JSON, [[name, x, z, size], ...] in whole world metres, size 4 city, 3 town, 2 village, 1 hamlet.
Argument 2 is the region's id: its box is read from js/regions/<id>/index.js.
Run: python3 tools/pick-villages.py <work folder> <region> tools/villages/<region>.json        Needs nothing but Python.
"""
import glob, json, os, re, struct, sys, unicodedata, zlib

SIZES = {'city': 4, 'town': 3, 'village': 2, 'hamlet': 1}
HERE = os.path.dirname(os.path.abspath(__file__))
# Russian names without an English one: plain letters, as the English names of the others are written
LETTERS = dict(zip('абвгдеёжзийклмнопрстуфхцчшщъыьэюя', ['a', 'b', 'v', 'g', 'd', 'e', 'yo', 'zh', 'z', 'i', 'y', 'k', 'l', 'm', 'n', 'o', 'p', 'r', 's', 't',
    'u', 'f', 'kh', 'ts', 'ch', 'sh', 'shch', '', 'y', '', 'e', 'yu', 'ya']))


# ---- the PBF file, as much of it as is needed ----
def varint(data, i):
    value = shift = 0
    while True:
        byte = data[i]; i += 1
        value |= (byte & 127) << shift
        if byte < 128: return value, i
        shift += 7

def fields(data):
    i = 0
    while i < len(data):
        key, i = varint(data, i)
        kind = key & 7
        if kind == 0: value, i = varint(data, i)
        elif kind == 2:
            length, i = varint(data, i)
            value = data[i:i + length]; i += length
        elif kind in (1, 5):
            length = 8 if kind == 1 else 4
            value = data[i:i + length]; i += length
        else: raise ValueError('not a PBF file')
        yield key >> 3, value

def packed(data):
    out, i = [], 0
    while i < len(data):
        value, i = varint(data, i)
        out.append(value)
    return out

signed = lambda v: (v >> 1) ^ -(v & 1)

def places_in(path):
    """(lat, lon, tags) of every node of the file that is a settlement."""
    with open(path, 'rb') as file:
        while True:
            head = file.read(4)
            if len(head) < 4: return
            header = dict(fields(file.read(struct.unpack('>I', head)[0])))
            blob = file.read(header[3])
            if header[1] != b'OSMData': continue
            body = dict(fields(blob))
            raw = zlib.decompress(body[3]) if 3 in body else body[1]
            if b'place' not in raw: continue
            words, groups, step, lat0, lon0 = [], [], 100, 0, 0
            for key, value in fields(raw):
                if key == 1: words = [word for _, word in fields(value)]
                elif key == 2: groups.append(value)
                elif key == 17: step = value
                elif key == 19: lat0 = value
                elif key == 20: lon0 = value
            for group in groups:
                for key, value in fields(group):
                    if key != 2: continue
                    dense = dict(fields(value))
                    if 10 not in dense: continue
                    tags = packed(dense[10])
                    lat = lon = at = 0
                    for dlat, dlon in zip(packed(dense[8]), packed(dense[9])):
                        lat += signed(dlat); lon += signed(dlon)
                        own = {}
                        while tags[at]:
                            own[words[tags[at]].decode()] = words[tags[at + 1]].decode()
                            at += 2
                        at += 1
                        if own.get('place') in SIZES: yield (lat0 + step * lat) * 1e-9, (lon0 + step * lon) * 1e-9, own


def plain(name):
    out = ''
    for letter in name:
        small = LETTERS.get(letter.lower())
        out += letter if small is None else small.capitalize() if letter != letter.lower() else small
    return unicodedata.normalize('NFKD', out).encode('ascii', 'ignore').decode().strip()

def box_of(region):
    with open(os.path.join(HERE, '..', 'js', 'regions', region, 'index.js')) as file: text = file.read()
    number = lambda name: float(re.search(name + r':\s*([-\d.]+)', text).group(1))
    return [number(name) for name in ('lon0', 'lon1', 'lat0', 'lat1', 'worldWM', 'worldHM')]

def main():
    work, region, out = sys.argv[1:4]
    lon0, lon1, lat0, lat1, width, height = box_of(region)
    found = {}
    for path in sorted(glob.glob(os.path.join(work, '*.pbf'))):
        for lat, lon, tags in places_in(path):
            if not (lon0 < lon < lon1 and lat0 < lat < lat1): continue
            name = plain(tags.get('name:en') or tags.get('name', '')).replace("'", '').replace('`', '')
            x = round((lon - (lon0 + lon1) / 2) / (lon1 - lon0) * width)
            z = round(-(lat - (lat0 + lat1) / 2) / (lat1 - lat0) * height)
            if name: found[(x, z)] = [name, x, z, SIZES[tags['place']]]
    rows = sorted(found.values(), key=lambda row: (row[1], row[2]))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as file: file.write('[\n' + ',\n'.join(json.dumps(row) for row in rows) + '\n]\n')
    print(region, len(rows), 'places')

main()
