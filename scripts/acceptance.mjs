// Acceptance checks for the data build. Run after `npm run data:build` (and data:ortho):
//   npm run data:accept
// 1. Landmarks: OSM footprints of seven known buildings against Göteborgs Stad's baskarta
//    (independent photogrammetric survey: roof outlines and facade lines).
// 2. A stratified random sample of buildings over the whole area, same comparison.
// 3. Heights: measured heights against storey counts and heights tagged in OpenStreetMap (independent).
// 4. Integrity of the published files (tiles, 3D Tiles, CityJSON, terrain).
// Writes docs/acceptans.md and docs/acceptans.svg and exits with code 1 if a threshold is not met.
import fs from 'node:fs';
import { BBOX, RAW, OUT, wgsTo3007, s3007ToWgs } from './lib/config.mjs';
import { readLayer } from './lib/shp.mjs';
import { loadOsm } from './lib/osm.mjs';

const LIMITS = {
  landmarkMedian: 1.0, // m, each landmark
  sampleMedian: 1.0, // m, all sampled buildings together
  sampleP90: 3.0, // m
  storeyBand: [2.4, 6.0], // plausible metres per storey (measured height / OSM storeys, roof included)
  storeyShare: 0.75, // share of buildings inside the band, for exact and tolerant roof matches separately
  tagHeightMedian: 3.0 // m, median |measured - OSM height|
};

const osm = loadOsm(fs.readdirSync(RAW + 'osm').filter(f => f.endsWith('.osm')).map(f => RAW + 'osm/' + f));
const bk = (await readLayer(RAW + 'baskarta/byggnad_l', BBOX)).filter(g => ['Takkonturer', 'Fasad'].includes(g.props.typ));
const segs = []; for (const g of bk) for (const r of g.rings) for (let i = 0; i < r.length - 1; i++) segs.push([r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]]);
// Spatial index of the baskarta segments (20 m cells).
const CELL = 20, grid = new Map();
for (const s of segs) {
  for (let cx = Math.floor(Math.min(s[0], s[2]) / CELL); cx <= Math.floor(Math.max(s[0], s[2]) / CELL); cx++)
    for (let cy = Math.floor(Math.min(s[1], s[3]) / CELL); cy <= Math.floor(Math.max(s[1], s[3]) / CELL); cy++) {
      const k = cx + ',' + cy; (grid.get(k) || grid.set(k, []).get(k)).push(s);
    }
}
function segDist(x, y, s) { const dx = s[2] - s[0], dy = s[3] - s[1]; const L = dx * dx + dy * dy; let t = L ? ((x - s[0]) * dx + (y - s[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy); }
function nearest(x, y) {
  let best = Infinity; const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const s of grid.get((cx + dx) + ',' + (cy + dy)) || []) best = Math.min(best, segDist(x, y, s));
  return best; // > 20 m is reported as Infinity: no baskarta line near this edge
}
const ringOf = wid => { const w = osm.ways.get(wid.slice(1)); if (!w) return null; const r = w.nodes.map(id => { const n = osm.nodes.get(id); return n ? wgsTo3007(n.lon, n.lat) : null; }); return r.some(p => !p) ? null : r; };
// Distance from the footprint edge (one point per metre) to the nearest baskarta line.
function edgeDists(ring) {
  const d = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[i + 1]; const L = Math.hypot(bx - ax, by - ay);
    for (let s = 0; s < L; s += 1) d.push(nearest(ax + (bx - ax) * s / L, ay + (by - ay) * s / L));
  }
  return d.sort((a, b) => a - b);
}
const q = (d, p) => d[Math.min(d.length - 1, Math.floor(d.length * p))];
const nf = (v, k = 2) => Number.isFinite(v) ? v.toLocaleString('sv-SE', { minimumFractionDigits: k, maximumFractionDigits: k }) : 'saknas';

const bjson = JSON.parse(fs.readFileSync(OUT + 'buildings.json'));
const B = bjson.rows.map(r => Object.fromEntries(bjson.fields.map((f, i) => [f, r[i]])));
const binfo = new Map(B.map(b => [b.id, b]));
const fails = [];

// ---------------------------------------------------------------- 1. landmarks
const CHECK = [
  ['w13704178', 'Centralstationen (Centralhuset)'], ['w26251811', 'Nordstan'], ['w40330178', 'Stora Teatern'], ['w44697495', 'Kronhuset'],
  ['w45408372', 'Palmhuset, Trädgårdsföreningen'], ['w175648796', 'Lilla Bommen (Läppstiftet)'], ['w24502883', 'Göteborgsoperan']
];
const SRC = { baskarta: 'Baskartan', 'osm-height': 'OSM höjd', 'osm-levels': 'OSM våningar', nearby: 'Uppskattad', fallback: 'Schablon' };
const land = [], panels = [];
for (const [wid, name] of CHECK) {
  const ring = ringOf(wid); if (!ring) { fails.push(`landmärke saknas: ${name}`); continue; }
  const d = edgeDists(ring), med = q(d, 0.5), p90 = q(d, 0.9);
  const c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]); const [lon, lat] = s3007ToWgs(...c);
  const b = binfo.get(wid);
  land.push({ name, lat, lon, med, p90, h: b?.height, src: b ? SRC[b.src] + (b.src === 'osm-levels' ? ` (${b.levels})` : '') : 'saknas' });
  if (!(med < LIMITS.landmarkMedian)) fails.push(`${name}: median ${nf(med)} m`);
  const bb = [Math.min(...ring.map(p => p[0])) - 15, Math.min(...ring.map(p => p[1])) - 15, Math.max(...ring.map(p => p[0])) + 15, Math.max(...ring.map(p => p[1])) + 15];
  panels.push({ name, ring, bb, near: segs.filter(s => Math.max(s[0], s[2]) > bb[0] && Math.min(s[0], s[2]) < bb[2] && Math.max(s[1], s[3]) > bb[1] && Math.min(s[1], s[3]) < bb[3]) });
}

// ---------------------------------------------------------------- 2. stratified sample
// Up to 10 buildings per km tile (OSM ways of 50-20 000 m²), drawn with a fixed seed so runs are comparable.
let seed = 20261209; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const byTile = new Map(); for (const b of B) if (b.id.startsWith('w') && b.area >= 50 && b.area <= 20000) (byTile.get(b.tile) || byTile.set(b.tile, []).get(b.tile)).push(b);
const sample = [];
for (const [, list] of [...byTile].sort((a, b) => a[0] - b[0])) {
  const pool = list.slice(); for (let i = 0; i < 10 && pool.length; i++) sample.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
}
const allD = [], perB = []; let noLine = 0;
for (const b of sample) {
  const ring = ringOf(b.id); if (!ring) continue;
  const d = edgeDists(ring).filter(Number.isFinite);
  if (d.length < 5) { noLine++; continue; } // no baskarta lines near (e.g. new building, demolished, or roof missing)
  allD.push(...d); perB.push(q(d, 0.5));
}
allD.sort((a, b) => a - b); perB.sort((a, b) => a - b);
const sMed = q(allD, 0.5), sP90 = q(allD, 0.9), within1 = perB.filter(v => v < 1).length / perB.length;
if (!(sMed < LIMITS.sampleMedian)) fails.push(`stickprov: median ${nf(sMed)} m`);
if (!(sP90 < LIMITS.sampleP90)) fails.push(`stickprov: 90:e percentil ${nf(sP90)} m`);

// ---------------------------------------------------------------- 3. heights
const storey = (filter) => {
  const r = B.filter(b => b.src === 'baskarta' && b.levels > 0 && filter(b)).map(b => b.height / b.levels);
  return { n: r.length, share: r.filter(v => v >= LIMITS.storeyBand[0] && v <= LIMITS.storeyBand[1]).length / (r.length || 1), med: q(r.sort((a, b) => a - b), 0.5) };
};
const exact = storey(b => !b.near), tol = storey(b => !!b.near);
const tagged = B.filter(b => b.src === 'baskarta' && b.tagH > 0).map(b => Math.abs(b.height - b.tagH)).sort((a, b) => a - b);
const tagMed = q(tagged, 0.5);
for (const [lbl, s] of [['exakt matchade tak', exact], ['toleransmatchade tak', tol]])
  if (s.n >= 20 && s.share < LIMITS.storeyShare) fails.push(`höjd mot våningar, ${lbl}: ${Math.round(s.share * 100)} % rimliga`);
if (tagged.length >= 10 && !(tagMed < LIMITS.tagHeightMedian)) fails.push(`höjd mot OSM-höjd: median ${nf(tagMed, 1)} m`);
const srcCount = {}; for (const b of B) srcCount[b.src] = (srcCount[b.src] || 0) + 1;

// ---------------------------------------------------------------- 4. integrity
const scene = JSON.parse(fs.readFileSync(OUT + 'scene.json'));
const nt = scene.tiles.n ** 2, integ = [];
const check = (ok, text) => { integ.push([ok, text]); if (!ok) fails.push(text); };
check(scene.stats.buildings === B.length, `byggnader i scene.json (${scene.stats.buildings}) = buildings.json (${B.length})`);
const missingJson = [...Array(nt).keys()].filter(k => !fs.existsSync(`${OUT}tiles/${k}.json`));
check(!missingJson.length, `alla ${nt} rutor har json${missingJson.length ? ', saknas: ' + missingJson.join(' ') : ''}`);
const needGlb = [...new Set(B.map(b => b.tile))].filter(k => !fs.existsSync(`${OUT}tiles/${k}.glb`));
check(!needGlb.length, `alla rutor med byggnader har glb${needGlb.length ? ', saknas: ' + needGlb.join(' ') : ''}`);
const photos = [...Array(nt).keys()].filter(k => !fs.existsSync(`${OUT}tiles/${k}.jpg`) || !fs.existsSync(`${OUT}tiles/${k}_s.jpg`));
check(!photos.length, `alla rutor har flygfoto i två storlekar${photos.length ? ', saknas: ' + photos.join(' ') : ''}`);
const tb = fs.readFileSync(OUT + 'terrain.bin'); const i16 = new Int16Array(tb.buffer, tb.byteOffset, scene.terrain.n ** 2);
let tMin = Infinity, tMax = -Infinity; for (const v of i16) { tMin = Math.min(tMin, v / 100); tMax = Math.max(tMax, v / 100); }
check(tMin > -20 && tMax < 200, `markhöjder rimliga (${nf(tMin, 1)} till ${nf(tMax, 1)} m)`);
const ts = JSON.parse(fs.readFileSync(OUT + '3dtiles/tileset.json'));
const uris = []; const walk = t => { if (t.content) uris.push(t.content.uri); (t.children || []).forEach(walk); }; walk(ts.root);
check(uris.length > 0 && uris.every(u => fs.existsSync(OUT + '3dtiles/' + u)), `3D Tiles: tileset.json och alla ${uris.length} filer finns`);
// Georeferencing: model points through each tile's transform to ECEF and on to WGS84, against PROJ (proj4).
{
  const A = 6378137, F = 1 / 298.257222101, E2 = F * (2 - F), D = Math.PI / 180;
  const toGeo = (X, Y, Z) => { const lon = Math.atan2(Y, X), p = Math.hypot(X, Y); let lat = Math.atan2(Z, p * (1 - E2)), h = 0;
    for (let i = 0; i < 8; i++) { const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2); h = p / Math.cos(lat) - N; lat = Math.atan2(Z, p * (1 - E2 * N / (N + h))); } return [lon / D, lat / D, h]; };
  const [ox, oy] = [(BBOX[0] + BBOX[2]) / 2, (BBOX[1] + BBOX[3]) / 2];
  let worst = 0, worstH = 0;
  for (const t of ts.root.children) {
    const M = t.transform, b = t.boundingVolume.box;
    for (const [dx, dn] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = b[0] + dx * b[3], n = b[1] + dn * b[7], h = 10;
      const g = toGeo(M[0] * x + M[4] * n + M[8] * h + M[12], M[1] * x + M[5] * n + M[9] * h + M[13], M[2] * x + M[6] * n + M[10] * h + M[14]);
      const r = s3007ToWgs(ox + x, oy + n);
      worst = Math.max(worst, 6371000 * Math.hypot((g[0] - r[0]) * D * Math.cos(r[1] * D), (g[1] - r[1]) * D));
      worstH = Math.max(worstH, Math.abs(g[2] - (h + 35.77)));
    }
  }
  check(worst < 0.1 && worstH < 0.2, `3D Tiles ligger rätt på jordklotet: största fel ${nf(worst)} m i plan och ${nf(worstH)} m i höjd (mot PROJ, rutornas hörn)`);
}
const cj = JSON.parse(fs.readFileSync(OUT + 'buildings.city.json'));
check(Object.values(cj.CityObjects).filter(o => o.type === 'Building').length === B.length, `CityJSON har alla ${B.length} byggnader`);
check(sample.length >= 100, `stickprovet har minst 100 byggnader (${sample.length})`);

// ---------------------------------------------------------------- report
const PW = 300, cols = 4; let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PW * cols}" height="${PW * Math.ceil(panels.length / cols)}" style="background:#fff;font-family:sans-serif">`;
panels.forEach((p, k) => {
  const ox = (k % cols) * PW, oy = Math.floor(k / cols) * PW; const span = Math.max(p.bb[2] - p.bb[0], p.bb[3] - p.bb[1]); const sc = (PW - 30) / span;
  const P = (x, y) => [(ox + 15 + (x - p.bb[0]) * sc).toFixed(1), (oy + 25 + (p.bb[3] - y) * sc).toFixed(1)];
  svg += `<rect x="${ox}" y="${oy}" width="${PW}" height="${PW}" fill="none" stroke="#ddd"/><text x="${ox + 8}" y="${oy + 16}" font-size="12">${p.name}</text>`;
  svg += `<polygon points="${p.ring.map(r => P(...r).join(',')).join(' ')}" fill="rgba(0,110,255,.18)" stroke="#06c" stroke-width="1.5"/>`;
  for (const s of p.near) { const [x1, y1] = P(s[0], s[1]), [x2, y2] = P(s[2], s[3]); svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#d00" stroke-width=".8"/>`; }
  svg += `<line x1="${ox + PW - 70}" y1="${oy + PW - 12}" x2="${ox + PW - 70 + 20 * sc}" y2="${oy + PW - 12}" stroke="#000" stroke-width="2"/><text x="${ox + PW - 70}" y="${oy + PW - 16}" font-size="10">20 m</text>`;
});
fs.writeFileSync(new URL('../docs/acceptans.svg', import.meta.url), svg + '</svg>');

const pct = v => `${Math.round(v * 100)} %`;
const md = `# Acceptanskontroll

Genereras av \`npm run data:accept\` efter varje databygge. Kontrollen misslyckas (felkod 1) om något krav inte uppfylls.
Senast körd ${new Date().toISOString().slice(0, 10)}. **Resultat: ${fails.length ? 'UNDERKÄND' : 'godkänd'}.**${fails.length ? '\n\nEj uppfyllt:\n' + fails.map(f => `- ${f}`).join('\n') : ''}

## 1. Kända byggnader

Modellens fotavtryck kommer från OpenStreetMap. De jämförs mot Göteborgs Stads baskarta, en oberoende fotogrammetrisk inmätning (takkonturer och fasadlinjer). Längs varje fotavtrycks kant tas en punkt per meter, och avståndet till närmaste baskartelinje mäts. Krav: median under ${nf(LIMITS.landmarkMedian, 1)} m för varje byggnad.

| Byggnad | Mittpunkt (WGS84) | Median | 90:e percentil | Höjd i modellen | Höjdkälla |
|---|---|---|---|---|---|
${land.map(l => `| ${l.name} | ${l.lat.toFixed(5)}, ${l.lon.toFixed(5)} | ${nf(l.med)} m | ${nf(l.p90)} m | ${nf(l.h, 1)} m | ${l.src} |`).join('\n')}

![OSM-fotavtryck (blått) över baskartans tak- och fasadlinjer (rött)](acceptans.png)

## 2. Stickprov över hela området

${sample.length} slumpvis valda byggnader (upp till tio per kilometerruta, 50–20 000 m², fast slumpfrö), samma mätning som ovan. ${noLine} av dem saknar baskartelinjer inom 20 m (till exempel nybyggen) och räknas inte. Krav: median under ${nf(LIMITS.sampleMedian, 1)} m och 90:e percentil under ${nf(LIMITS.sampleP90, 1)} m.

| Mått | Värde |
|---|---|
| Mätpunkter längs fasaderna | ${allD.length.toLocaleString('sv-SE')} |
| Median | ${nf(sMed)} m |
| 90:e percentil | ${nf(sP90)} m |
| Byggnader med medianavvikelse under 1 m | ${pct(within1)} av ${perB.length} |

## 3. Höjder

Höjder ur baskartans takkonturer jämförs med oberoende uppgifter i OpenStreetMap. Exakt matchade tak har takpunkter inom 1 m från fotavtrycket; toleransmatchade har en takkontur som till största delen överlappar fotavtrycket eller takpunkter inom 2,5 m. Krav: minst ${pct(LIMITS.storeyShare)} rimliga (${nf(LIMITS.storeyBand[0], 1)}–${nf(LIMITS.storeyBand[1], 1)} m per våning, tak inräknat) i varje grupp, och median under ${nf(LIMITS.tagHeightMedian, 1)} m mot angiven höjd.

| Jämförelse | Antal | Resultat |
|---|---|---|
| Exakt matchade tak mot antal våningar | ${exact.n} | ${pct(exact.share)} rimliga, median ${nf(exact.med, 1)} m per våning |
| Toleransmatchade tak mot antal våningar | ${tol.n} | ${pct(tol.share)} rimliga, median ${nf(tol.med, 1)} m per våning |
| Uppmätt höjd mot höjd angiven i OSM | ${tagged.length} | median ${nf(tagMed, 1)} m skillnad |

Höjdkällor för alla ${B.length.toLocaleString('sv-SE')} byggnader: ${Object.entries(srcCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${SRC[k] ?? k} ${v.toLocaleString('sv-SE')}`).join(', ')}.

## 4. Filer

${integ.map(([ok, t]) => `- ${ok ? '✓' : '✗'} ${t}`).join('\n')}

## Kända begränsningar

- Läppstiftet får takkonturens höjd. Den kända höjden 86 m inkluderar toppen, som inte är en takkontur.
- Välvda tak och kupoler, till exempel Palmhusets glastak, blir för låga eftersom konturerna mest ligger vid takfoten.
- Hus utan uppgift i någon källa får en höjd uppskattad ur uppmätta hus av samma typ i närheten, eller en schablon. De visas i grått och är märkta som uppskattade.
`;
fs.writeFileSync(new URL('../docs/acceptans.md', import.meta.url), md);
console.log(md.split('\n').filter(l => /Resultat|Median \||90:e percentil \||matchade|OSM \||✗/.test(l)).join('\n'));
if (fails.length) { console.error('FAILED:', fails.join('; ')); process.exit(1); }
