// Fetch the 1x1 km raster tiles (höjdmodell 2022 and ortofoto 2021, Göteborgs Stad, CC0) that cover BBOX,
// reading only the needed members of the 10x10 km zip packages with HTTP range requests.
// Usage: node scripts/fetch-rasters.mjs [dem|orto]
import { execFileSync } from 'node:child_process';
import { BBOX, RAW } from './lib/config.mjs';
const kinds = process.argv[2] ? [process.argv[2]] : ['dem', 'orto'];
const nKm = [], eKm = [];
for (let n = Math.floor(BBOX[1] / 1000); n * 1000 < BBOX[3]; n++) nKm.push(n);
for (let e = Math.floor(BBOX[0] / 1000); e * 1000 < BBOX[2]; e++) eKm.push(e);
const pkgs = new Map(); // "639_14" -> [[n, e], ...]
for (const n of nKm) for (const e of eKm) { const k = `${Math.floor(n / 10)}_${Math.floor(e / 10)}`; (pkgs.get(k) ?? pkgs.set(k, []).get(k)).push([n, e]); }
for (const kind of kinds) for (const [pkg, tiles] of pkgs) {
  const url = kind === 'dem' ? `https://opengeodata.goteborg.se/downloads/hojdmodell/2022/hojdmodell_2022_${pkg}.zip`
    : `https://opengeodata.goteborg.se/downloads/ortofoto/2021/ortofoto_2021_${pkg}.zip`;
  const re = `${pkg}/(${tiles.map(([n, e]) => `${n}_${e}`).join('|')})${kind === 'orto' ? '_2021' : ''}\\.(tif|tfw)$`;
  console.log(kind, pkg, tiles.length, 'tiles');
  execFileSync('python3', ['-I', new URL('./fetch-zip-range.py', import.meta.url).pathname, url, re, RAW + (kind === 'dem' ? 'dem/' + pkg : 'orto')], { stdio: 'inherit' });
}
