#!/usr/bin/env bash
# Download the raw map data for Da Nang into $1 (default ./raw; not committed, ~25 MB).
# OpenStreetMap via Overpass (one query at a time: the public servers rate-limit and time out on big queries),
# elevation from the AWS Terrain Tiles (terrarium encoding, zoom 13).
set -euo pipefail
RAW=${1:-raw}; mkdir -p "$RAW/dem"; cd "$RAW"
OV=${OVERPASS:-https://maps.mail.ru/osm/tools/overpass/api/interpreter}
B='15.97,108.14,16.15,108.34'; AT='16.034,108.231,16.061,108.257'
q() { # q FILE QUERY: retry until the reply parses as JSON
  for try in 1 2 3 4; do
    curl -s -m 300 --data-urlencode "data=[out:json][timeout:240];$2" "$OV" -o "$1"
    python3 -I -c "import json,sys;json.load(open(sys.argv[1]))" "$1" 2>/dev/null && { echo "$1 ok"; return; }
    sleep 15
  done; echo "$1 FAILED" >&2; exit 1; }
q roads.json "(way[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|living_street)$\"]($B););out geom;"
q areas.json "(way[\"natural\"=\"water\"]($B);relation[\"natural\"=\"water\"]($B);way[\"waterway\"~\"river|riverbank\"]($B);relation[\"waterway\"=\"riverbank\"]($B);way[\"natural\"=\"coastline\"](15.8,108.0,16.3,108.5);way[\"leisure\"~\"park|golf_course\"]($B);way[\"landuse\"~\"forest|grass|recreation_ground|cemetery\"]($B);way[\"natural\"~\"wood|beach|sand\"]($B);way[\"aeroway\"~\"runway|taxiway|apron\"]($B););out geom;"
q anthuong.json "(nwr[\"amenity\"]($AT);nwr[\"shop\"]($AT);nwr[\"tourism\"]($AT);nwr[\"leisure\"]($AT);way[\"highway\"~\"^(service|footway|path|pedestrian|steps|track|cycleway)$\"]($AT);node[\"natural\"=\"tree\"]($AT);way[\"natural\"=\"tree_row\"]($AT);way[\"landuse\"]($AT);way[\"amenity\"=\"parking\"]($AT););out geom;"
for la in 15.97 16.03 16.09; do for lo in 108.14 108.21 108.28; do
  la2=$(python3 -c "print(round($la+0.06,2))"); lo2=$(python3 -c "print(round($lo+0.07,2))")
  q "b_${la}_${lo}.json" "way[\"building\"]($la,$lo,$la2,$lo2);out geom;"
done; done
for x in $(seq 6556 6561); do for y in $(seq 3723 3727); do
  curl -s -m 60 -o "dem/${x}_${y}.png" "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/$x/$y.png"
done; done
echo done
