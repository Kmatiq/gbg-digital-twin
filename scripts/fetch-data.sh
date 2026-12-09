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

# Höjdmodell 2022 (0.5 m) and ortofoto 2021: only the 1x1 km tiles covering BBOX, read with range requests
# from the 10x10 km packages (CC0).
node scripts/fetch-rasters.mjs

# OpenStreetMap via the main API (/map), tiled to stay under the node limit, ODbL
NODE_USE_ENV_PROXY=1 node scripts/fetch-osm.mjs
echo "Done. Next: npm run data:sgu && npm run data:build"
