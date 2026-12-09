// Exports of the building model in open standard formats, so other tools (Cesium, ArcGIS, QGIS,
// FME, the city's own 3CIM/CityGML pipeline) can use it:
//  - OGC 3D Tiles 1.1: public/data/3dtiles/tileset.json, one overview and one detail glb per km tile.
//  - CityJSON 2.0 (the JSON encoding of OGC CityGML 3.0): public/data/buildings.city.json, LOD1 solids with
//    provenance attributes, coordinates in SWEREF 99 12 00 + RH 2000 (EPSG:5846).
import fs from 'node:fs';
import { writeGlb } from './glb.mjs';

// Geoid height (RH 2000 above the GRS80 ellipsoid) at the model origin, from Lantmäteriet's SWEN17_RH2000
// grid via PROJ (35.77 m). It varies by a few centimetres over the area.
export const GEOID_N = 35.77;

// ENU -> ECEF transform at lon/lat (degrees) and ellipsoidal height h, column-major 4x4.
function enuToEcef(lon, lat, h) {
  const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f); // GRS80
  const l = lon * Math.PI / 180, p = lat * Math.PI / 180, sl = Math.sin(l), cl = Math.cos(l), sp = Math.sin(p), cp = Math.cos(p);
  const N = a / Math.sqrt(1 - e2 * sp * sp);
  const X = (N + h) * cp * cl, Y = (N + h) * cp * sl, Z = (N * (1 - e2) + h) * sp;
  return [-sl, cl, 0, 0, -sp * cl, -sp * sl, cp, 0, cp * cl, cp * sl, sp, 0, X, Y, Z, 1];
}

// Matrix product (column-major 4x4).
const mul = (A, B) => { const C = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return C; };

// tiles: [{ k, x0, z0, size, yMin, yMax, lo, hi }] in model coordinates (x east, y up, z south),
// lo/hi: built meshes ({name, positions, ...}) or null. toWgs(x, n): model x and northing offset -> [lon, lat].
// Each tile gets its own transform (ENU frame at the tile centre, turned by the grid convergence there),
// so neither the map projection nor the Earth's curvature shifts the edges of the area.
export function write3dTiles(dir, toWgs, tiles) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let bytes = 0;
  // glTF is y-up; 3D Tiles rotate it to z-up, so model (x, y, z) becomes local ENU (x, -z, y).
  const box = t => {
    const cx = t.x0 + t.size / 2, cn = -(t.z0 + t.size / 2), cu = (t.yMin + t.yMax) / 2, hu = Math.max(1, (t.yMax - t.yMin) / 2);
    return [cx, cn, cu, t.size / 2, 0, 0, 0, t.size / 2, 0, 0, 0, hu];
  };
  const children = [];
  for (const t of tiles) {
    if (!t.lo && !t.hi) continue;
    const xc = t.x0 + t.size / 2, nc = -(t.z0 + t.size / 2), [lon, lat] = toWgs(xc, nc), [lon2, lat2] = toWgs(xc, nc + 100);
    // Grid convergence: angle from true north to grid north at the tile centre.
    const g = Math.atan2((lon2 - lon) * Math.cos(lat * Math.PI / 180), lat2 - lat), cg = Math.cos(g), sg = Math.sin(g);
    const rot = [cg, -sg, 0, 0, sg, cg, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shift = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -xc, -nc, 0, 1];
    const child = { transform: mul(enuToEcef(lon, lat, GEOID_N), mul(rot, shift)), boundingVolume: { box: box(t) }, geometricError: t.hi ? 6 : 0, refine: 'REPLACE' };
    if (t.lo) { bytes += writeGlb(`${dir}/lo_${t.k}.glb`, [t.lo]); child.content = { uri: `lo_${t.k}.glb` }; }
    if (t.hi) { bytes += writeGlb(`${dir}/hi_${t.k}.glb`, [t.hi]); child.children = [{ boundingVolume: { box: box(t) }, geometricError: 0, content: { uri: `hi_${t.k}.glb` } }]; }
    children.push(child);
  }
  const xs = tiles.map(t => t.x0), zs = tiles.map(t => t.z0), size = tiles[0].size;
  const x0 = Math.min(...xs), x1 = Math.max(...xs) + size, n0 = -(Math.max(...zs) + size), n1 = -Math.min(...zs);
  const corners = [[x0, n0], [x1, n0], [x0, n1], [x1, n1]].map(([x, n]) => toWgs(x, n)), rad = Math.PI / 180;
  const region = [Math.min(...corners.map(c => c[0])) * rad, Math.min(...corners.map(c => c[1])) * rad, Math.max(...corners.map(c => c[0])) * rad, Math.max(...corners.map(c => c[1])) * rad,
    Math.min(...tiles.map(t => t.yMin)) + GEOID_N, Math.max(...tiles.map(t => t.yMax)) + GEOID_N];
  const tileset = {
    asset: { version: '1.1', generator: 'gbg-digital-twin scripts/build-data.mjs',
      copyright: 'Göteborgs Stad (baskarta, höjdmodell, CC0), © OpenStreetMap contributors (ODbL)' },
    geometricError: 300,
    root: { boundingVolume: { region }, geometricError: 60, refine: 'REPLACE', children }
  };
  fs.writeFileSync(`${dir}/tileset.json`, JSON.stringify(tileset, null, 1));
  return bytes;
}

const PROV = { baskarta: 'derived', 'osm-height': 'measured', 'osm-levels': 'derived', nearby: 'simulated', fallback: 'simulated' };

// buildings: [{ id, name, addr, year, levels, kind, polys: [[outer ring, ...holes], ...] (EPSG:3007, open or closed),
//              ground, top, src }] — one LOD1 block per building.
export function writeCityJson(file, buildings, meta) {
  const SC = 0.01, T = [meta.bbox[0], meta.bbox[1], 0];
  const vertices = [], vIdx = new Map();
  const v = (x, y, z) => {
    const q = [Math.round((x - T[0]) / SC), Math.round((y - T[1]) / SC), Math.round((z - T[2]) / SC)], k = q.join(',');
    let i = vIdx.get(k); if (i === undefined) { i = vertices.length; vertices.push(q); vIdx.set(k, i); } return i;
  };
  const area = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; };
  const open = r => { const o = r.slice(); const a = o[0], b = o[o.length - 1]; if (a[0] === b[0] && a[1] === b[1]) o.pop(); return o; };
  const objs = {}; let zMin = Infinity, zMax = -Infinity;
  for (const b of buildings) {
    // Outer ring counter-clockwise and holes clockwise seen from above, so every surface faces outwards.
    const z0 = b.ground, z1 = Math.max(b.top, b.ground + 1);
    const shells = [];
    for (const poly of b.polys) {
      const rings = poly.map((r, i) => { let o = open(r); if ((area(o) > 0) !== (i === 0)) o = o.reverse(); return o; });
      if (rings[0].length < 3) continue;
      for (let i = rings.length - 1; i > 0; i--) if (rings[i].length < 3) rings.splice(i, 1);
      const bot = rings.map(r => r.map(p => v(p[0], p[1], z0))), top = rings.map(r => r.map(p => v(p[0], p[1], z1)));
      const shell = [top, bot.map(r => r.slice().reverse())];
      rings.forEach((r, ri) => { for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length; shell.push([[bot[ri][i], bot[ri][j], top[ri][j], top[ri][i]]]); } });
      shells.push([shell]);
    }
    if (!shells.length) continue;
    zMin = Math.min(zMin, z0); zMax = Math.max(zMax, z1);
    const attributes = {
      measuredHeight: Math.round((z1 - z0) * 10) / 10, heightSource: b.src, provenance: PROV[b.src] ?? 'derived',
      footprintSource: 'OpenStreetMap', osmId: b.id, ...(b.kind ? { osmBuilding: b.kind } : {}), ...(b.name ? { name: b.name } : {}),
      ...(b.addr ? { address: b.addr } : {}), ...(b.year ? { yearOfConstruction: +b.year } : {}), ...(b.levels ? { storeysAboveGround: b.levels } : {})
    };
    if (shells.length === 1) objs[b.id] = { type: 'Building', attributes, geometry: [{ type: 'Solid', lod: '1.2', boundaries: shells[0] }] };
    else { // separate pieces: a Building with one BuildingPart per piece
      const kids = shells.map((sh, i) => { const id = `${b.id}-${i + 1}`; objs[id] = { type: 'BuildingPart', parents: [b.id], geometry: [{ type: 'Solid', lod: '1.2', boundaries: sh }] }; return id; });
      objs[b.id] = { type: 'Building', attributes, children: kids };
    }
  }
  const doc = {
    type: 'CityJSON', version: '2.0', transform: { scale: [SC, SC, SC], translate: T },
    metadata: {
      title: meta.title, referenceSystem: 'https://www.opengis.net/def/crs/EPSG/0/5846', referenceDate: meta.date,
      geographicalExtent: [meta.bbox[0], meta.bbox[1], Math.floor(zMin), meta.bbox[2], meta.bbox[3], Math.ceil(zMax)]
    },
    CityObjects: objs, vertices
  };
  fs.writeFileSync(file, JSON.stringify(doc));
  return { objects: Object.values(objs).filter(o => o.type === 'Building').length, bytes: fs.statSync(file).size };
}
