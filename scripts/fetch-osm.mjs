// Fetch OpenStreetMap data for the study area through the main API (/map), in tiles small enough
// to stay under its 50 000-node limit. ODbL. Usage: NODE_USE_ENV_PROXY=1 node scripts/fetch-osm.mjs
import fs from 'node:fs';
import { BBOX, RAW, s3007ToWgs } from './lib/config.mjs';
const [w, s] = s3007ToWgs(BBOX[0] - 30, BBOX[1] - 30), [e, n] = s3007ToWgs(BBOX[2] + 30, BBOX[3] + 30);
const NX = Math.ceil((BBOX[2] - BBOX[0]) / 500), NY = Math.ceil((BBOX[3] - BBOX[1]) / 500), dir = RAW + 'osm/';
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (f.endsWith('.osm')) fs.unlinkSync(dir + f);
let k = 0;
for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
  const b = [w + (e - w) * i / NX, s + (n - s) * j / NY, w + (e - w) * (i + 1) / NX, s + (n - s) * (j + 1) / NY].map(v => v.toFixed(5)).join(',');
  for (let a = 0; a < 4; a++) {
    try {
      const r = await fetch('https://api.openstreetmap.org/api/0.6/map?bbox=' + b, { headers: { 'User-Agent': 'gbg-digital-twin data script' } });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 100));
      fs.writeFileSync(`${dir}t${++k}.osm`, Buffer.from(await r.arrayBuffer())); console.log('tile', k, b); break;
    } catch (err) { console.log('retry', b, err.message); if (a === 3) throw err; await new Promise(r => setTimeout(r, 5000)); }
  }
  await new Promise(r => setTimeout(r, 1000));
}
