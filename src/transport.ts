// Public transport stops (real, OSM) and simulated car traffic on the real street network.
import * as THREE from 'three';
import type { SceneData } from './build';
import { carGeometry, pedGeometry } from './models';
import { stockholmHour } from './clock';

export function buildStops(d: SceneData): THREE.Group {
  const grp = new THREE.Group();
  const dummy = new THREE.Object3D();
  const n = d.stops.length;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.35, 8, 6), new THREE.MeshLambertMaterial({ color: 0xc9d6e0 }), n);
  const signs = new THREE.InstancedMesh(new THREE.CylinderGeometry(3.5, 3.5, 0.6, 20), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  const rings = new THREE.InstancedMesh(new THREE.RingGeometry(5, 6.5, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }), n);
  d.stops.forEach((s, k) => {
    const col = new THREE.Color(s.tram ? 0x6ec0ff : s.bus ? 0x3ddc97 : 0xc9b8ff);
    dummy.rotation.set(0, 0, 0); dummy.position.set(s.x, s.y + 3.5, s.z); dummy.updateMatrix(); poles.setMatrixAt(k, dummy.matrix);
    dummy.rotation.set(Math.PI / 2, 0, 0); dummy.position.set(s.x, s.y + 7.5, s.z); dummy.updateMatrix(); signs.setMatrixAt(k, dummy.matrix); signs.setColorAt(k, col);
    dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.position.set(s.x, s.y + 0.5, s.z); dummy.updateMatrix(); rings.setMatrixAt(k, dummy.matrix); rings.setColorAt(k, col);
  });
  signs.instanceColor!.needsUpdate = true; rings.instanceColor!.needsUpdate = true;
  poles.userData = signs.userData = rings.userData = { pick: 'stop', items: d.stops };
  grp.add(poles, signs, rings);
  return grp;
}

// Typical weekday profile for urban car traffic, share of peak hour. SIMULATED, not measured.
export const HOUR_PROFILE = [0.12, 0.08, 0.06, 0.06, 0.1, 0.28, 0.6, 0.95, 1, 0.78, 0.68, 0.72, 0.78, 0.75, 0.78, 0.9, 1, 0.95, 0.72, 0.52, 0.42, 0.33, 0.25, 0.17];
// Peak-hour flow per direction used for the simulation (vehicles/hour), by road class.
export const PEAK_FLOW = { major: 900, minor: 180 };

export { stockholmHour };
export function profileNow(): number {
  const h = stockholmHour(); const a = Math.floor(h) % 24, b = (a + 1) % 24, t = h - Math.floor(h);
  return HOUR_PROFILE[a] * (1 - t) + HOUR_PROFILE[b] * t;
}

interface Street { n: string; major: boolean; oneway: number; v: number; pts: THREE.Vector3[]; cum: number[]; len: number; startLinks: number[]; endLinks: number[] }
interface Car { s: number; d: number; dir: 1 | -1; v: number; u: number }
// A SIMULATED traffic signal where cars drive into an intersection: street, end and signal group.
export interface Arm { s: number; end: 0 | 1; group: 0 | 1; x: number; y: number; z: number; ang: number; street: string }
// Fixed-time plan (seconds): group 0 green, yellow, all red, then group 1 the same.
export const SIGNAL_PLAN = { green: 26, yellow: 3, allRed: 3 };
const CYCLE = 2 * (SIGNAL_PLAN.green + SIGNAL_PLAN.yellow + SIGNAL_PLAN.allRed);
export type Aspect = 'green' | 'yellow' | 'red';

export class Traffic {
  group = new THREE.Group();
  streets: Street[] = [];
  cars: Car[] = [];
  // Cars are sorted by a random key; only the first `active` are on the streets, so the number can
  // follow the time of day without rebuilding the mesh.
  active = 0;
  mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private rnd: () => number;

  constructor(d: SceneData) {
    let seed = 20261125; this.rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (const st of d.streets) {
      if (st.pts.length < 2) continue;
      const pts = st.pts.map(p => new THREE.Vector3(p[0], p[1] + 0.9, p[2]));
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
      if (cum[cum.length - 1] < 8) continue;
      this.streets.push({ n: st.n, major: st.c === 1, oneway: st.o, v: st.v, pts, cum, len: cum[cum.length - 1], startLinks: [], endLinks: [] });
    }
    // Connect street ends that meet (within 3 m).
    const key = (p: THREE.Vector3) => Math.round(p.x / 3) + ',' + Math.round(p.z / 3);
    const at = new Map<string, number[]>();
    this.streets.forEach((s, i) => { for (const p of [s.pts[0], s.pts[s.pts.length - 1]]) { const k = key(p); (at.get(k) ?? at.set(k, []).get(k)!).push(i); } });
    this.streets.forEach((s, i) => {
      s.startLinks = (at.get(key(s.pts[0])) ?? []).filter(j => j !== i);
      s.endLinks = (at.get(key(s.pts[s.pts.length - 1])) ?? []).filter(j => j !== i);
    });
    // Number of cars from road length at peak hour; the time-of-day profile picks how many drive.
    for (let i = 0; i < this.streets.length; i++) {
      const s = this.streets[i];
      const per = s.major ? 38 : 110; const n = Math.floor((s.len / per) * 1.25 + this.rnd());
      for (let k = 0; k < n; k++) {
        const dir: 1 | -1 = s.oneway === 1 ? 1 : s.oneway === -1 ? -1 : (this.rnd() < 0.5 ? 1 : -1);
        this.cars.push({ s: i, d: this.rnd() * s.len, dir, v: (s.v / 3.6) * (0.55 + this.rnd() * 0.35), u: this.rnd() });
      }
    }
    this.cars.sort((a, b) => a.u - b.u);
    this.mesh = new THREE.InstancedMesh(carGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), Math.max(1, this.cars.length));
    // Simulated cars are drawn in amber tones, the colour used for simulated values in the interface.
    const cols = [0xffb454, 0xf2c48d, 0xe89a3c, 0xffd59a, 0xd98a2b, 0xf7e1bf].map(c => new THREE.Color(c));
    this.cars.forEach((_, k) => this.mesh.setColorAt(k, cols[k % cols.length]));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.frustumCulled = false;
    this.mesh.userData = { pick: 'car', traffic: this };
    this.group.add(this.mesh);
    this.setLevel();
  }

  // Number of cars from the simulated profile at the model time.
  setLevel() {
    const thr = (0.25 + profileNow()) / 1.25;
    let n = 0; while (n < this.cars.length && this.cars[n].u < thr) n++;
    this.active = n; this.mesh.count = n;
    this.update(0);
  }

  // Simulated flow on a street right now (vehicles/hour, both directions).
  flowFor(major: boolean, oneway: boolean): number {
    return Math.round(PEAK_FLOW[major ? 'major' : 'minor'] * profileNow() * (oneway ? 1 : 2) / 10) * 10;
  }

  // Simulated traffic through an intersection: streets reaching within r of the point.
  // Streets are split at junctions, so each through movement is counted on two segments; halve the sum.
  junction(x: number, z: number, r: number) {
    let flow = 0;
    for (const s of this.streets) if (s.pts.some(p => Math.hypot(p.x - x, p.z - z) < r)) flow += this.flowFor(s.major, s.oneway !== 0);
    let now = 0; const m = new THREE.Matrix4(), p = new THREE.Vector3();
    for (let k = 0; k < this.active; k++) { this.mesh.getMatrixAt(k, m); p.setFromMatrixPosition(m); if (Math.hypot(p.x - x, p.z - z) < r) now++; }
    return { flow: flow / 2, now };
  }

  private next(car: Car) {
    const s = this.streets[car.s];
    const links = car.dir === 1 ? s.endLinks : s.startLinks;
    const end = car.dir === 1 ? s.pts[s.pts.length - 1] : s.pts[0];
    const opts: [number, 1 | -1][] = [];
    for (const j of links) {
      const t = this.streets[j];
      if (t.pts[0].distanceTo(end) < 4.5 && t.oneway !== -1) opts.push([j, 1]);
      else if (t.pts[t.pts.length - 1].distanceTo(end) < 4.5 && t.oneway !== 1) opts.push([j, -1]);
    }
    if (opts.length) {
      const [j, dir] = opts[Math.floor(this.rnd() * opts.length)];
      car.s = j; car.dir = dir; car.d = dir === 1 ? 0 : this.streets[j].len;
      car.v = (this.streets[j].v / 3.6) * (0.55 + this.rnd() * 0.35);
    } else if (s.oneway === 0) { car.dir = car.dir === 1 ? -1 : 1; }
    else { car.s = Math.floor(this.rnd() * this.streets.length); const t = this.streets[car.s]; car.dir = t.oneway === -1 ? -1 : 1; car.d = car.dir === 1 ? 0 : t.len; }
  }

  /* ---------- Simulated traffic signals ---------- */
  arms: Arm[] = [];
  private armOf = new Map<string, number>();
  private sigT = 0;
  private lamps: THREE.InstancedMesh | null = null;
  private lampCol = { green: new THREE.Color(0x3ee07a), yellow: new THREE.Color(0xffc23d), red: new THREE.Color(0xff4b3e) };
  private shown: Aspect[] = [];

  // Signals on every street end where cars drive into an intersection within r of a point. The two groups
  // are the two main directions through the intersection.
  setupSignals(cx: number, cz: number, r: number) {
    const cand: { s: number; end: 0 | 1; ang: number; p: THREE.Vector3; q: THREE.Vector3 }[] = [];
    this.streets.forEach((st, i) => {
      for (const end of [0, 1] as const) {
        if ((end === 1 && st.oneway === -1) || (end === 0 && st.oneway === 1)) continue; // cars only leave from this end
        const links = end === 1 ? st.endLinks : st.startLinks; if (links.length < 2) continue; // not an intersection
        const p = end === 1 ? st.pts[st.pts.length - 1] : st.pts[0];
        if (Math.hypot(p.x - cx, p.z - cz) > r || st.len < 20) continue;
        const q = this.pointAt(i, end === 1 ? st.len - 9 : 9);
        cand.push({ s: i, end, ang: Math.atan2(p.z - q.z, p.x - q.x), p, q });
      }
    });
    if (!cand.length) return;
    const axis = cand[0].ang;
    for (const c of cand) {
      const along = Math.abs(Math.cos(c.ang - axis)) > Math.SQRT1_2;
      // Head on the right-hand side of the street, just before the stop line.
      const dx = Math.cos(c.ang), dz = Math.sin(c.ang);
      this.armOf.set(`${c.s}:${c.end}`, this.arms.length);
      this.arms.push({ s: c.s, end: c.end, group: along ? 0 : 1, x: c.q.x - dz * 5, y: c.q.y, z: c.q.z + dx * 5, ang: c.ang, street: this.streets[c.s].n });
    }
    // Poles in the amber of simulated things, lamps that glow in the signal colour. Drawn twice life size.
    const n = this.arms.length, dm = this.dummy;
    const poleG = new THREE.CylinderGeometry(0.25, 0.25, 7, 6); poleG.translate(0, 3.5, 0);
    const headG = new THREE.BoxGeometry(1.1, 2.6, 0.9); headG.translate(0, 7.6, 0);
    const poles = new THREE.InstancedMesh(poleG, new THREE.MeshLambertMaterial({ color: 0xd9a35a }), n);
    const heads = new THREE.InstancedMesh(headG, new THREE.MeshLambertMaterial({ color: 0x1a2128 }), n);
    const lampG = new THREE.SphereGeometry(0.75, 12, 8); lampG.translate(0, 8, 0.55);
    this.lamps = new THREE.InstancedMesh(lampG, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    this.arms.forEach((a, k) => {
      dm.position.set(a.x, a.y - 0.9, a.z); dm.rotation.set(0, Math.atan2(-Math.cos(a.ang), -Math.sin(a.ang)), 0); // lamps face the oncoming cars
      dm.scale.setScalar(1); dm.updateMatrix();
      poles.setMatrixAt(k, dm.matrix); heads.setMatrixAt(k, dm.matrix); this.lamps!.setMatrixAt(k, dm.matrix); this.lamps!.setColorAt(k, this.lampCol.red);
    });
    for (const m of [poles, heads, this.lamps]) { m.userData = { pick: 'signal', traffic: this }; this.group.add(m); }
    this.shown = this.arms.map(() => 'red');
    this.updateSignals(0);
  }

  private pointAt(s: number, d: number) {
    const st = this.streets[s]; let i = 1; while (i < st.cum.length - 1 && st.cum[i] < d) i++;
    const t = (d - st.cum[i - 1]) / ((st.cum[i] - st.cum[i - 1]) || 1);
    return st.pts[i - 1].clone().lerp(st.pts[i], Math.max(0, Math.min(1, t)));
  }

  aspect(group: 0 | 1): Aspect {
    const { green, yellow, allRed } = SIGNAL_PLAN, half = green + yellow + allRed;
    const t = (this.sigT + (group ? half : 0)) % CYCLE;
    return t < green ? 'green' : t < green + yellow ? 'yellow' : 'red';
  }
  // Seconds until the aspect of a group changes.
  nextChange(group: 0 | 1) {
    const { green, yellow, allRed } = SIGNAL_PLAN, half = green + yellow + allRed;
    const t = (this.sigT + (group ? half : 0)) % CYCLE;
    return Math.ceil((t < green ? green : t < green + yellow ? green + yellow : CYCLE) - t);
  }

  private updateSignals(dt: number) {
    if (!this.lamps) return;
    this.sigT = (this.sigT + dt) % CYCLE;
    let dirty = false;
    this.arms.forEach((a, k) => { const asp = this.aspect(a.group); if (asp !== this.shown[k]) { this.shown[k] = asp; this.lamps!.setColorAt(k, this.lampCol[asp]); dirty = true; } });
    if (dirty && this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
  }

  update(dt: number) {
    const m = this.mesh, dummy = this.dummy;
    this.updateSignals(dt);
    // Cars queue at red and yellow: the nearest stops at the line, the next 6.5 m behind it, and so on.
    const limit = new Map<number, number>();
    if (this.arms.length) {
      const queues = new Map<number, [number, number][]>();
      for (let k = 0; k < this.active; k++) {
        const c = this.cars[k]; const end = c.dir === 1 ? 1 : 0; const ai = this.armOf.get(`${c.s}:${end}`);
        if (ai === undefined || this.aspect(this.arms[ai].group) === 'green') continue;
        const rem = c.dir === 1 ? this.streets[c.s].len - c.d : c.d;
        if (rem < 8.5) continue; // already past the stop line
        (queues.get(ai) ?? queues.set(ai, []).get(ai)!).push([k, rem]);
      }
      for (const q of queues.values()) { q.sort((a, b) => a[1] - b[1]); q.forEach(([k], i) => limit.set(k, 9 + 6.5 * i)); }
    }
    for (let k = 0; k < this.active; k++) {
      const c = this.cars[k];
      const lim = limit.get(k);
      if (lim !== undefined) {
        const L = this.streets[c.s].len, rem = c.dir === 1 ? L - c.d : c.d, next = rem - c.v * dt;
        const r2 = next < lim ? Math.min(rem, lim) : next;
        c.d = c.dir === 1 ? L - r2 : r2;
      } else c.d += c.dir * c.v * dt;
      let s = this.streets[c.s];
      if (c.d > s.len || c.d < 0) { this.next(c); s = this.streets[c.s]; c.d = Math.max(0, Math.min(s.len, c.d)); }
      let i = 1; while (i < s.cum.length - 1 && s.cum[i] < c.d) i++;
      const a = s.pts[i - 1], b = s.pts[i], t = (c.d - s.cum[i - 1]) / ((s.cum[i] - s.cum[i - 1]) || 1);
      const dx = (b.x - a.x) * c.dir, dz = (b.z - a.z) * c.dir, L = Math.hypot(dx, dz) || 1;
      const off = s.oneway ? 0 : 2; // keep right on two-way streets
      dummy.position.set(a.x + (b.x - a.x) * t - (dz / L) * off, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t + (dx / L) * off);
      dummy.rotation.set(0, Math.atan2(-dz, dx), 0);
      dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }

  signalInfo(k: number) { const a = this.arms[k]; return { street: a.street, aspect: this.aspect(a.group), next: this.nextChange(a.group), group: a.group, count: this.arms.length }; }
  carInfo(k: number) { const c = this.cars[k]; const s = this.streets[c.s]; return { street: s.n, kmh: Math.round(c.v * 3.6), limit: s.v, major: s.major, oneway: !!s.oneway }; }
}

// SIMULATED pedestrians on the pavements around one place (the demo intersection). Their number follows
// the simulated flow of pedestrians; they walk along the real streets, offset to the pavement.
interface Ped { s: number; d: number; dir: 1 | -1; v: number; side: number }
export interface Seg { a: THREE.Vector3; b: THREE.Vector3; len: number; off: number }
export class Pedestrians {
  group = new THREE.Group();
  mesh: THREE.InstancedMesh;
  private peds: Ped[] = [];
  private segs: Seg[];
  private atA: number[][] = []; private atB: number[][] = [];
  private dummy = new THREE.Object3D();
  private seed = 4711;
  private rnd = () => { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; };

  // Street segments within r of a point, offset to the pavements.
  static streetSegs(d: SceneData, cx: number, cz: number, r: number): Seg[] {
    const out: Seg[] = [];
    for (const st of d.streets) for (let i = 1; i < st.pts.length; i++) {
      const a = new THREE.Vector3(st.pts[i - 1][0], st.pts[i - 1][1], st.pts[i - 1][2]), b = new THREE.Vector3(st.pts[i][0], st.pts[i][1], st.pts[i][2]);
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len > 4 && Math.hypot(mx - cx, mz - cz) < r) out.push({ a, b, len, off: st.c === 1 ? 9 : 6 });
    }
    return out;
  }
  // Footpath segments (x, z) draped on the terrain; people walk on the path, slightly to either side.
  static pathSegs(paths: number[][][], ground: (x: number, z: number) => number): Seg[] {
    const out: Seg[] = [];
    for (const pts of paths) for (let i = 1; i < pts.length; i++) {
      const a = new THREE.Vector3(pts[i - 1][0], ground(pts[i - 1][0], pts[i - 1][1]) + 0.2, pts[i - 1][1]), b = new THREE.Vector3(pts[i][0], ground(pts[i][0], pts[i][1]) + 0.2, pts[i][1]);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len > 0.5) out.push({ a, b, len, off: 0.6 });
    }
    return out;
  }
  // `max` pedestrians are created; setCount shows the first n of them.
  constructor(segs: Seg[], max: number, count: number, pick = 'ped', palette = [0xffd9a8, 0xffb454, 0xf2e3c9, 0xe8a87c, 0xffc978], private size = 1) {
    this.segs = segs;
    // Which segments continue from each end (within 4 m), found with a coarse grid.
    const key = (v: THREE.Vector3) => `${Math.round(v.x / 4)},${Math.round(v.z / 4)}`;
    const grid = new Map<string, number[]>();
    segs.forEach((g, i) => { for (const v of [g.a, g.b]) { const k = key(v); (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); } });
    const near = (v: THREE.Vector3, self: number) => {
      const out: number[] = []; const cx = Math.round(v.x / 4), cz = Math.round(v.z / 4);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of grid.get(`${cx + dx},${cz + dz}`) ?? [])
        if (j !== self && !out.includes(j) && Math.min(segs[j].a.distanceTo(v), segs[j].b.distanceTo(v)) < 4) out.push(j);
      return out;
    };
    this.atA = segs.map((g, i) => near(g.a, i)); this.atB = segs.map((g, i) => near(g.b, i));
    const n = this.segs.length ? max : 0;
    for (let k = 0; k < n; k++) this.peds.push(this.spawn());
    const cols = palette.map(c => new THREE.Color(c));
    this.mesh = new THREE.InstancedMesh(pedGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, emissive: 0x3a2408 }), Math.max(1, n));
    this.mesh.frustumCulled = false;
    for (let k = 0; k < n; k++) this.mesh.setColorAt(k, cols[k % cols.length]);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.userData = { pick };
    this.group.add(this.mesh);
    this.setCount(count);
  }
  private shown = 0;
  setCount(n: number) { this.shown = Math.min(n, this.peds.length); this.mesh.count = this.shown; this.update(0); }
  private spawn(): Ped {
    const s = Math.floor(this.rnd() * this.segs.length);
    return { s, d: this.rnd() * this.segs[s].len, dir: this.rnd() < 0.5 ? 1 : -1, v: 1.1 + this.rnd() * 0.5, side: this.rnd() < 0.5 ? 1 : -1 };
  }
  get count() { return this.shown; }
  update(dt: number) {
    const m = this.mesh, dm = this.dummy;
    for (let k = 0; k < this.shown; k++) {
      const p = this.peds[k];
      p.d += p.dir * p.v * dt;
      let g = this.segs[p.s];
      if (p.d < 0 || p.d > g.len) {
        // Continue on a segment that starts near this end, otherwise turn around.
        const end = p.dir === 1 ? g.b : g.a;
        let next = -1;
        const opts = (p.dir === 1 ? this.atB : this.atA)[p.s];
        if (opts.length) next = opts[Math.floor(this.rnd() * opts.length)];
        if (next >= 0) { const h = this.segs[next]; const fromA = h.a.distanceTo(end) <= h.b.distanceTo(end); p.s = next; p.dir = fromA ? 1 : -1; p.d = fromA ? 0 : h.len; }
        else { p.dir = p.dir === 1 ? -1 : 1; p.d = Math.max(0, Math.min(g.len, p.d)); }
        g = this.segs[p.s];
      }
      const t = p.d / g.len, dx = (g.b.x - g.a.x) / g.len, dz = (g.b.z - g.a.z) / g.len, o = g.off * p.side;
      dm.position.set(g.a.x + (g.b.x - g.a.x) * t - dz * o, g.a.y + (g.b.y - g.a.y) * t + 0.15, g.a.z + (g.b.z - g.a.z) * t + dx * o);
      dm.rotation.set(0, Math.atan2(dx * p.dir, dz * p.dir), 0);
      dm.scale.setScalar(this.size);
      dm.updateMatrix(); m.setMatrixAt(k, dm.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }
}
