// Aerial photo of the study area for the ground and roof textures.
// Input: data-raw/orto/*.tif, Göteborgs Stad ortofoto 2021, 0.25 m, 1x1 km GeoTIFF tiles, EPSG:3007 (CC0).
// Output: public/data/ortho.jpg, 4096 x 4096 pixels (about 0.73 m/pixel, box-filtered), north up.
import fs from 'node:fs';
import { fromFile } from 'geotiff';
import jpeg from 'jpeg-js';
import { BBOX, SIZE, RAW, OUT } from './lib/config.mjs';

const SRC = 0.25, N = Math.round(SIZE / SRC), M = 4096; // power of two: mipmaps and filtering are cheapest
const acc = new Float32Array(M * M * 3), cnt = new Uint16Array(M * M);
const dir = RAW + 'orto/';
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.tif'))) {
  const [nKm, eKm] = f.split('_').map(Number); // e.g. 6398_147_2021.tif
  const e0 = eKm * 1000, n1 = nKm * 1000 + 1000; // tile's west edge and north edge
  if (e0 >= BBOX[2] || e0 + 1000 <= BBOX[0] || n1 - 1000 >= BBOX[3] || n1 <= BBOX[1]) continue;
  const img = await (await fromFile(dir + f)).getImage();
  const [r, g, b] = await img.readRasters();
  const w = img.getWidth();
  for (let row = 0; row < w; row++) {
    const n = n1 - (row + 0.5) * SRC; const py = Math.floor((BBOX[3] - n) / SRC); if (py < 0 || py >= N) continue;
    for (let col = 0; col < w; col++) {
      const e = e0 + (col + 0.5) * SRC; const px = Math.floor((e - BBOX[0]) / SRC); if (px < 0 || px >= N) continue;
      const cell = Math.floor(py * M / N) * M + Math.floor(px * M / N), k = cell * 3, s = row * w + col;
      acc[k] += r[s]; acc[k + 1] += g[s]; acc[k + 2] += b[s]; cnt[cell]++;
    }
  }
  console.log('tile', f);
}
const data = Buffer.alloc(M * M * 4);
for (let i = 0; i < M * M; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(acc[i * 3 + c] / Math.max(1, cnt[i])); data[i * 4 + 3] = 255; }
const out = jpeg.encode({ data, width: M, height: M }, 82);
fs.writeFileSync(OUT + 'ortho.jpg', out.data);
console.log('ortho.jpg', M, 'px', (SIZE / M).toFixed(2), 'm/px', (out.data.length / 1e6).toFixed(2), 'MB');
// Half-size version for phones: a quarter of the download and GPU memory.
{
  const H = M / 2, d2 = Buffer.alloc(H * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) for (let c = 0; c < 4; c++) {
    const i = (2 * y * M + 2 * x) * 4 + c;
    d2[(y * H + x) * 4 + c] = (data[i] + data[i + 4] + data[i + M * 4] + data[i + M * 4 + 4] + 2) >> 2;
  }
  const o2 = jpeg.encode({ data: d2, width: H, height: H }, 82);
  fs.writeFileSync(OUT + 'ortho_2k.jpg', o2.data);
  console.log('ortho_2k.jpg', H, 'px', (o2.data.length / 1e6).toFixed(2), 'MB');
}
