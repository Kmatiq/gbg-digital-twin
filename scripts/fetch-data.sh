#!/usr/bin/env bash
# Download raw open data into data-raw/ (git-ignored). Then run:
#   npm run data:sgu    (SGU geology via WMS)
#   npm run data:build  (writes public/data/)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data-raw/baskarta data-raw/dem data-raw/osm

# Göteborgs Stad baskarta, SHP, EPSG:3007, CC0, updated daily (~700 MB)
curl -fL -C - -o data-raw/baskarta/baskarta_shp_v2.zip https://opengeodata.goteborg.se/downloads/baskarta/baskarta_shp_v2.zip
unzip -oq data-raw/baskarta/baskarta_shp_v2.zip -d data-raw/baskarta -x 'hojdkurvor.*' 'hojdtext.*' 'hojdpunkt.*'

# Göteborgs Stad höjdmodell 2022, 0.5 m GeoTIFF, 10x10 km packages 639_14 and 640_14, CC0 (~580 MB)
curl -fL -C - -o data-raw/dem/dem.zip https://opengeodata.goteborg.se/downloads/hojdmodell/2022/hojdmodell_2022_639_14.zip
unzip -oq data-raw/dem/dem.zip -d data-raw/dem '639_14/639[789]_14[6-9].*'

# Höjdmodell tiles north of 6400 km (Hisingen bank) come from package 640_14, read with range requests (~690 MB zip)
python3 -I scripts/fetch-zip-range.py https://opengeodata.goteborg.se/downloads/hojdmodell/2022/hojdmodell_2022_640_14.zip '640_14/6400_14[6-9]\.(tif|tfw)$' data-raw/dem/640_14

# OpenStreetMap via the main API (/map), tiled to stay under the node limit, ODbL
NODE_USE_ENV_PROXY=1 node scripts/fetch-osm.mjs
echo "Done. Next: npm run data:sgu && npm run data:build"
