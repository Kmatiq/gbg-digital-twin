// Trädgårdsföreningen: park outline, footpaths and entrances from OpenStreetMap, for the simulated
// visitors. Writes public/data/park.json in scene coordinates (x east, z = -north, metres; heights
// are taken from the terrain at runtime).
//   node scripts/build-park.mjs
import fs from 'node:fs';
import { ORIGIN, RAW, OUT, wgsTo3007 } from './lib/config.mjs';
import { loadOsm, areas } from './lib/osm.mjs';

const osm = loadOsm(fs.readdirSync(RAW + 'osm').filter(f => f.endsWith('.osm')).map(f => RAW + 'osm/' + f));
const xy = id => { const n = osm.nodes.get(id); return n ? wgsTo3007(n.lon, n.lat) : null; };
const r1 = v => Math.round(v * 10) / 10;
const toScene = ([e, n]) => [r1(e - ORIGIN[0]), r1(-(n - ORIGIN[1]))];
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const park = areas(osm, t => t.name === 'Trädgårdsföreningen' && t.leisure === 'park')[0];
if (!park) throw new Error('park not found');
const outline = park.outer[0].map(xy).filter(Boolean);
const inPark = ([x, y], m = 0) => inRing(x, y, outline) || (m > 0 && outline.some(([a, b]) => Math.hypot(a - x, b - y) < m));

// Paths: footways, paths, pedestrian streets and cycleways inside the park, split at the outline.
const KINDS = ['footway', 'path', 'pedestrian', 'cycleway', 'steps', 'service'];
const paths = [];
for (const w of osm.ways.values()) {
  if (!KINDS.includes(w.tags.highway) || w.tags.area === 'yes') continue;
  const pts = w.nodes.map(xy);
  if (pts.some(p => !p)) continue;
  let cur = [];
  for (const p of pts) {
    if (inPark(p, 4)) cur.push(p);
    else { if (cur.length > 1) paths.push(cur); cur = []; }
  }
  if (cur.length > 1) paths.push(cur);
}
// Entrances: gates or path ends on the outline.
const gates = [];
for (const n of osm.nodes.values()) {
  if (n.tags?.barrier !== 'gate' && n.tags?.entrance == null) continue;
  const p = wgsTo3007(n.lon, n.lat); if (inPark(p, 6)) gates.push(toScene(p));
}
const area = Math.abs(outline.reduce((s, [x, y], i) => { const [x2, y2] = outline[(i + 1) % outline.length]; return s + x * y2 - x2 * y; }, 0) / 2);
const out = { name: 'Trädgårdsföreningen', area: Math.round(area), outline: outline.map(toScene), paths: paths.map(p => p.map(toScene)), gates };
fs.writeFileSync(OUT + 'park.json', JSON.stringify(out));
console.log('park.json', out.paths.length, 'paths', out.gates.length, 'gates', out.area, 'm2', fs.statSync(OUT + 'park.json').size, 'bytes');
