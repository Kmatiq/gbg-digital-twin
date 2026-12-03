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

  update(dt: number) {
    const m = this.mesh, dummy = this.dummy;
    for (let k = 0; k < this.active; k++) {
      const c = this.cars[k];
      c.d += c.dir * c.v * dt;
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

  carInfo(k: number) { const c = this.cars[k]; const s = this.streets[c.s]; return { street: s.n, kmh: Math.round(c.v * 3.6), limit: s.v, major: s.major, oneway: !!s.oneway }; }
}

// SIMULATED pedestrians on the pavements around one place (the demo intersection). Their number follows
// the simulated flow of pedestrians; they walk along the real streets, offset to the pavement.
interface Ped { s: number; d: number; dir: 1 | -1; v: number; side: number }
export class Pedestrians {
  group = new THREE.Group();
  mesh: THREE.InstancedMesh;
  private peds: Ped[] = [];
  private segs: { a: THREE.Vector3; b: THREE.Vector3; len: number; off: number }[] = [];
  private dummy = new THREE.Object3D();
  private seed = 4711;
  private rnd = () => { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; };

  // `max` pedestrians are created; setCount shows the first n of them.
  constructor(d: SceneData, cx: number, cz: number, r: number, max: number, count: number) {
    for (const st of d.streets) for (let i = 1; i < st.pts.length; i++) {
      const a = new THREE.Vector3(st.pts[i - 1][0], st.pts[i - 1][1], st.pts[i - 1][2]), b = new THREE.Vector3(st.pts[i][0], st.pts[i][1], st.pts[i][2]);
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len > 4 && Math.hypot(mx - cx, mz - cz) < r) this.segs.push({ a, b, len, off: st.c === 1 ? 9 : 6 });
    }
    const n = this.segs.length ? max : 0;
    for (let k = 0; k < n; k++) this.peds.push(this.spawn());
    const cols = [0xffd9a8, 0xffb454, 0xf2e3c9, 0xe8a87c, 0xffc978].map(c => new THREE.Color(c));
    this.mesh = new THREE.InstancedMesh(pedGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), Math.max(1, n));
    this.mesh.frustumCulled = false;
    for (let k = 0; k < n; k++) this.mesh.setColorAt(k, cols[k % cols.length]);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.userData = { pick: 'ped' };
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
        for (let t = 0; t < 6; t++) { const j = Math.floor(this.rnd() * this.segs.length); const h = this.segs[j]; if (j !== p.s && (h.a.distanceTo(end) < 4 || h.b.distanceTo(end) < 4)) { next = j; break; } }
        if (next >= 0) { const h = this.segs[next]; const fromA = h.a.distanceTo(end) < 4; p.s = next; p.dir = fromA ? 1 : -1; p.d = fromA ? 0 : h.len; }
        else { p.dir = p.dir === 1 ? -1 : 1; p.d = Math.max(0, Math.min(g.len, p.d)); }
        g = this.segs[p.s];
      }
      const t = p.d / g.len, dx = (g.b.x - g.a.x) / g.len, dz = (g.b.z - g.a.z) / g.len, o = g.off * p.side;
      dm.position.set(g.a.x + (g.b.x - g.a.x) * t - dz * o, g.a.y + (g.b.y - g.a.y) * t + 0.15, g.a.z + (g.b.z - g.a.z) * t + dx * o);
      dm.rotation.set(0, Math.atan2(dx * p.dir, dz * p.dir), 0);
      dm.updateMatrix(); m.setMatrixAt(k, dm.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }
}
