// Roof shapes for the building model.
//
// 1. Stepped volumes: the baskarta's measured roof outlines (Takkonturer, closed 3D rings) split a
//    footprint into parts at their own measured heights (towers, lower wings, courtyard buildings).
// 2. Pitched roofs: OSM roof:shape (gabled, hipped, pyramidal, skillion...) on an oriented bounding
//    box of the footprint, cut into planar facets.
// All coordinates here are SWEREF 99 12 00 metres [E, N].
import pc from 'polygon-clipping';

const ringArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; };
export const mpArea = mp => mp.reduce((s, poly) => s + Math.abs(ringArea(poly[0])) - poly.slice(1).reduce((t, h) => t + Math.abs(ringArea(h)), 0), 0);
const safe = (f, fallback) => { try { return f(); } catch { return fallback; } };

// Footprint (outer rings + holes) as a polygon-clipping MultiPolygon.
export function footprintMP(outer, inner, pointInRing) {
  return outer.map(o => [o, ...inner.filter(h => pointInRing(h[0][0], h[0][1], o))]);
}

// Closed roof outlines from the baskarta with their median measured height.
export function roofOutlines(features, percentile) {
  const out = [];
  for (const g of features) {
    if (g.props.typ !== 'Takkonturer') continue;
    for (const r of g.rings) {
      if (r.length < 4) continue;
      const a = r[0], b = r[r.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.3) continue;
      const zs = r.map(p => p[2]).filter(z => z > -5 && z < 300); if (zs.length < 3) continue;
      const ring = r.map(p => [p[0], p[1]]); ring[ring.length - 1] = ring[0];
      const area = Math.abs(ringArea(ring)); if (area < 12) continue;
      let bb = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of ring) bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)];
      out.push({ ring, z: percentile(zs, 0.5), area, bb });
    }
  }
  return out;
}

// Split a footprint into parts by roof outline. Returns [{mp, z}] or null when the roof is
// effectively one level (then the building keeps its single measured height).
export function steppedParts(fp, bb, outlines) {
  const fpArea = mpArea(fp);
  const cand = [];
  for (const o of outlines) {
    if (o.bb[2] < bb[0] || o.bb[0] > bb[2] || o.bb[3] < bb[1] || o.bb[1] > bb[3]) continue;
    const inter = safe(() => pc.intersection(fp, [[o.ring]]), []);
    const a = mpArea(inter);
    if (a < 8 || a < 0.5 * o.area) continue; // mostly outside: belongs to a neighbour
    cand.push({ inter, a, z: o.z, area: o.area });
  }
  if (cand.length < 2) return null;
  // Innermost (smallest) outline wins where outlines are nested.
  cand.sort((p, q) => p.area - q.area);
  let covered = []; const pieces = [];
  for (const c of cand) {
    const piece = covered.length ? safe(() => pc.difference(c.inter, covered), []) : c.inter;
    const a = mpArea(piece);
    if (a >= 8) { pieces.push({ mp: piece, z: c.z, a }); covered = safe(() => pc.union(covered, c.inter), covered); }
  }
  if (pieces.length < 2) return null;
  // Merge levels closer than 1.5 m (one roof with small measuring differences).
  pieces.sort((p, q) => p.z - q.z);
  const groups = [];
  for (const p of pieces) {
    const g = groups[groups.length - 1];
    if (g && p.z - g.zMax < 1.5) { g.items.push(p); g.zMax = p.z; } else groups.push({ items: [p], zMax: p.z });
  }
  if (groups.length < 2) return null;
  const parts = groups.map(g => {
    const a = g.items.reduce((s, p) => s + p.a, 0);
    return { mp: g.items.length === 1 ? g.items[0].mp : safe(() => pc.union(...g.items.map(p => p.mp)), g.items[0].mp), z: g.items.reduce((s, p) => s + p.z * p.a, 0) / a, a };
  });
  // Footprint not covered by any outline (small offsets between OSM and baskarta) joins the largest part.
  const rest = safe(() => pc.difference(fp, covered), []);
  const main = parts.reduce((m, p) => p.a > m.a ? p : m);
  if (mpArea(rest) > 0.5) main.mp = safe(() => pc.union(main.mp, rest), main.mp);
  // A sliver of a different height on a big roof is noise: require each part to be ≥ 2 % of the footprint.
  const kept = parts.filter(p => p === main || p.a >= Math.max(15, 0.02 * fpArea));
  if (kept.length < 2) return null;
  for (const p of parts) if (!kept.includes(p)) main.mp = safe(() => pc.union(main.mp, p.mp), main.mp);
  return kept.map(p => ({ mp: p.mp, z: p.z }));
}

// ---------------------------------------------------------------- pitched roofs
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// Minimum-area oriented rectangle: centre, unit long axis (ux, uy), half-length A, half-width B.
function obb(rings) {
  const h = hull(rings.flat());
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of h) { const u = x * ux + y * uy, v = -x * uy + y * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, ux, uy, u0, u1, v0, v1 };
  }
  let { ux, uy, u0, u1, v0, v1 } = best;
  if (u1 - u0 < v1 - v0) { [ux, uy] = [-uy, ux]; [u0, u1, v0, v1] = [v0, v1, -u1, -u0]; } // long axis = u
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  return { cx: cu * ux - cv * uy, cy: cu * uy + cv * ux, ux, uy, A: (u1 - u0) / 2, B: (v1 - v0) / 2 };
}

export const ROOF_SHAPES = { gabled: 'Sadeltak', hipped: 'Valmat tak', 'half-hipped': 'Halvvalmat tak', mansard: 'Mansardtak', gambrel: 'Mansardtak', pyramidal: 'Pyramidtak', skillion: 'Pulpettak' };

// Pitched roof: returns {facets: [{mp, r}], r, boundaries} where r(x, y) is the height above the eaves,
// or null if the shape isn't supported or the footprint is degenerate.
export function pitchedRoof(shape, rings, tagHeight) {
  if (!ROOF_SHAPES[shape]) return null;
  const o = obb(rings); const { cx, cy, ux, uy, A, B } = o;
  if (B < 2 || A < 2) return null;
  const toUV = (x, y) => { const dx = x - cx, dy = y - cy; return [dx * ux + dy * uy, -dx * uy + dy * ux]; };
  const toXY = (u, v) => [cx + u * ux - v * uy, cy + u * uy + v * ux];
  const pitch = shape === 'skillion' ? 15 : 35;
  const h = tagHeight > 0 ? tagHeight : Math.min((shape === 'skillion' ? 2 * B : B) * Math.tan(pitch * Math.PI / 180), 8);
  const P = 3, Ae = A + P, Be = B + P;
  let r, polys;
  const hip = shape === 'hipped' || shape === 'mansard' || shape === 'gambrel' ? B : shape === 'half-hipped' ? B / 2 : 0;
  if (shape === 'gabled') {
    r = (u, v) => h * (1 - Math.abs(v) / B);
    polys = [[[-Ae, 0], [Ae, 0], [Ae, Be], [-Ae, Be]], [[-Ae, 0], [-Ae, -Be], [Ae, -Be], [Ae, 0]]];
  } else if (hip > 0) {
    // Long faces slope across, end faces slope along the axis with the same pitch over the length `hip`.
    const k = A - hip; // half-length of the ridge
    r = (u, v) => Math.max(0, Math.min(h * (1 - Math.abs(v) / B), h * (A - Math.abs(u)) / hip));
    // Facet boundaries in uv: the hip lines from the ridge ends towards the corners.
    const s = B / hip; // hip line slope dv/du
    const cu = Ae, cv = (Ae - k) * s; // far point along the hip line, outside the footprint
    polys = [
      [[-k, 0], [k, 0], [cu, cv], [-cu, cv]],
      [[-k, 0], [-cu, -cv], [cu, -cv], [k, 0]],
      [[k, 0], [cu, -cv], [cu, cv]],
      [[-k, 0], [-cu, cv], [-cu, -cv]]
    ];
  } else if (shape === 'pyramidal') {
    r = (u, v) => Math.max(0, h * Math.min(1 - Math.abs(v) / B, 1 - Math.abs(u) / A));
    const f = 1.6;
    polys = [[[0, 0], [f * A, f * B], [-f * A, f * B]], [[0, 0], [-f * A, -f * B], [f * A, -f * B]], [[0, 0], [f * A, -f * B], [f * A, f * B]], [[0, 0], [-f * A, f * B], [-f * A, -f * B]]];
  } else if (shape === 'skillion') {
    r = (u, v) => h * (v + B) / (2 * B);
    polys = [[[-Ae, -Be], [Ae, -Be], [Ae, Be], [-Ae, Be]]];
  } else return null;
  const fp = rings.map(rg => [rg]); // outer rings only (pitched roofs on courtyard buildings are not drawn)
  const facets = [];
  const boundaries = [];
  for (const p of polys) {
    const ring = p.map(([u, v]) => toXY(u, v)); ring.push(ring[0]);
    for (let i = 0; i < ring.length - 1; i++) boundaries.push([ring[i], ring[i + 1]]);
    const mp = safe(() => pc.intersection(fp, [[ring]]), []);
    if (mpArea(mp) > 0.5) facets.push({ mp });
  }
  if (!facets.length) return null;
  return { facets, r: (x, y) => { const [u, v] = toUV(x, y); return r(u, v); }, h, tagged: tagHeight > 0, boundaries };
}

// Parameters t (0..1) where segment a-b crosses any of the boundary segments.
export function crossings(a, b, boundaries) {
  const ts = [];
  for (const [p, q] of boundaries) {
    const d = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]); if (Math.abs(d) < 1e-9) continue;
    const t = ((p[0] - a[0]) * (q[1] - p[1]) - (p[1] - a[1]) * (q[0] - p[0])) / d;
    const s = ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / d;
    if (t > 1e-4 && t < 1 - 1e-4 && s >= 0 && s <= 1) ts.push(t);
  }
  return ts.sort((x, y) => x - y);
}

// Roof colour from OSM roof:colour / roof:material, blended with the base colour so it does not stand out.
const NAMED = { red: [170, 80, 70], brown: [140, 95, 70], darkred: [130, 60, 55], green: [110, 160, 135], grey: [140, 145, 150], gray: [140, 145, 150], darkgrey: [95, 100, 105], darkgray: [95, 100, 105], black: [60, 62, 66], white: [220, 222, 224], silver: [180, 184, 188], lightgrey: [190, 192, 195] };
const MATERIAL = { copper: [112, 168, 146], glass: [150, 185, 210], metal: [140, 146, 152], roof_tiles: [168, 92, 72], tiles: [168, 92, 72], slate: [90, 96, 104], tar_paper: [80, 84, 90], concrete: [160, 160, 160] };
export function roofColour(tags, base) {
  let c = null; const col = (tags['roof:colour'] || '').toLowerCase().trim();
  const m = col.match(/^#([0-9a-f]{6})$/); if (m) c = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  else if (NAMED[col]) c = NAMED[col];
  else if (MATERIAL[tags['roof:material']]) c = MATERIAL[tags['roof:material']];
  if (!c) return null;
  return c.map((v, i) => Math.round(v * 0.75 + base[i] * 0.25));
}

// Facade colour from OSM building:colour / building:material, or null when not mapped.
const FACADE_NAMED = { ...NAMED, grey: [184, 184, 182], gray: [184, 184, 182], white: [238, 236, 230], tan: [214, 186, 140], beige: [228, 210, 176], yellow: [234, 210, 120], cream: [240, 228, 196], orange: [224, 150, 90], pink: [228, 176, 166], brown: [150, 104, 76] };
const FACADE_MATERIAL = { brick: [178, 98, 74], glass: [146, 176, 196], stone: [212, 198, 168], sandstone: [218, 196, 150], concrete: [194, 192, 186], metal: [172, 178, 184], wood: [176, 132, 92], plaster: null };
export function facadeColour(tags) {
  const col = (tags['building:colour'] || '').toLowerCase().trim();
  const m = col.match(/^#([0-9a-f]{6})$/);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  if (FACADE_NAMED[col]) return FACADE_NAMED[col];
  return FACADE_MATERIAL[tags['building:material']] || null;
}
