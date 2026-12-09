// Aerial photo of the study area for the ground and roof textures.
// Input: data-raw/orto/*.tif, Göteborgs Stad ortofoto 2021, 0.25 m, 1x1 km GeoTIFF tiles, EPSG:3007 (CC0).
// Output (north up, box-filtered):
//   public/data/ortho.jpg       overview of the whole area, 4096 px (2048 px in ortho_2k.jpg for phones)
//   public/data/tiles/{k}.jpg   one per detail tile, 2048 px per TILE (about 0.5 m/pixel); {k}_s.jpg 1024 px for phones
import fs from 'node:fs';
import { fromFile } from 'geotiff';
import jpeg from 'jpeg-js';
import { BBOX, SIZE, TILE, RAW, OUT } from './lib/config.mjs';

const SRC = 0.25, G = 4096, T = 2048, TNX = Math.round(SIZE / TILE);
const dir = RAW + 'orto/';
const sources = fs.readdirSync(dir).filter(f => f.endsWith('.tif')).map(f => { const [n, e] = f.split('_').map(Number); return { f, e0: e * 1000, n1: n * 1000 + 1000 }; });
fs.mkdirSync(OUT + 'tiles', { recursive: true });

// Decoded source rasters, a few at a time (each is 4000 x 4000 x 3 bytes).
const cache = new Map();
async function raster(src) {
  if (cache.has(src.f)) return cache.get(src.f);
  const img = await (await fromFile(dir + src.f)).getImage();
  const [r, g, b] = await img.readRasters(); const v = { r, g, b, w: img.getWidth() };
  cache.set(src.f, v); while (cache.size > 6) cache.delete(cache.keys().next().value);
  return v;
}
function encode(acc, cnt, M, file) {
  const data = Buffer.alloc(M * M * 4);
  for (let i = 0; i < M * M; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(acc[i * 3 + c] / Math.max(1, cnt[i])); data[i * 4 + 3] = 255; }
  const out = jpeg.encode({ data, width: M, height: M }, 82); fs.writeFileSync(file, out.data); return { data, bytes: out.data.length };
}
function half(data, M, file) {
  const H = M / 2, d2 = Buffer.alloc(H * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) for (let c = 0; c < 4; c++) {
    const i = (2 * y * M + 2 * x) * 4 + c; d2[(y * H + x) * 4 + c] = (data[i] + data[i + 4] + data[i + M * 4] + data[i + M * 4 + 4] + 2) >> 2;
  }
  const o = jpeg.encode({ data: d2, width: H, height: H }, 82); fs.writeFileSync(file, o.data); return o.data.length;
}

const gAcc = new Float32Array(G * G * 3), gCnt = new Uint32Array(G * G);
let tileBytes = 0;
for (let j = 0; j < TNX; j++) for (let i = 0; i < TNX; i++) {
  const e0 = BBOX[0] + i * TILE, n1 = BBOX[3] - j * TILE; // tile's west and north edges
  const acc = new Float32Array(T * T * 3), cnt = new Uint16Array(T * T);
  for (const src of sources) {
    if (src.e0 >= e0 + TILE || src.e0 + 1000 <= e0 || src.n1 - 1000 >= n1 || src.n1 <= n1 - TILE) continue;
    const { r, g, b, w } = await raster(src);
    // only the rows and columns of the source that fall inside this tile
    const c0 = Math.max(0, Math.floor((e0 - src.e0) / SRC)), c1 = Math.min(w, Math.ceil((e0 + TILE - src.e0) / SRC));
    const r0 = Math.max(0, Math.floor((src.n1 - n1) / SRC)), r1 = Math.min(w, Math.ceil((src.n1 - (n1 - TILE)) / SRC));
    for (let row = r0; row < r1; row++) {
      const n = src.n1 - (row + 0.5) * SRC;
      const ty = Math.floor((n1 - n) / TILE * T); if (ty < 0 || ty >= T) continue;
      const gy = Math.floor((BBOX[3] - n) / SIZE * G);
      for (let col = c0; col < c1; col++) {
        const e = src.e0 + (col + 0.5) * SRC;
        const tx = Math.floor((e - e0) / TILE * T); if (tx < 0 || tx >= T) continue;
        const s = row * w + col, cell = ty * T + tx, k = cell * 3;
        acc[k] += r[s]; acc[k + 1] += g[s]; acc[k + 2] += b[s]; cnt[cell]++;
        const gx = Math.floor((e - BBOX[0]) / SIZE * G), gc = gy * G + gx, gk = gc * 3;
        gAcc[gk] += r[s]; gAcc[gk + 1] += g[s]; gAcc[gk + 2] += b[s]; gCnt[gc]++;
      }
    }
  }
  const k = j * TNX + i;
  const { data, bytes } = encode(acc, cnt, T, `${OUT}tiles/${k}.jpg`);
  tileBytes += bytes + half(data, T, `${OUT}tiles/${k}_s.jpg`);
  console.log('tile', k, (bytes / 1e6).toFixed(2), 'MB');
}
const { data, bytes } = encode(gAcc, gCnt, G, OUT + 'ortho.jpg');
const b2 = half(data, G, OUT + 'ortho_2k.jpg');
console.log('ortho.jpg', G, 'px', (SIZE / G).toFixed(2), 'm/px', (bytes / 1e6).toFixed(2), 'MB; ortho_2k.jpg', (b2 / 1e6).toFixed(2), 'MB; tiles', (tileBytes / 1e6).toFixed(1), 'MB');
