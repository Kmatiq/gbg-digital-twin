// Detail tiles. The whole area is always shown with simple building blocks (one overview mesh per tile)
// and a coarse aerial photo. Close to the camera, 1 × 1 km tiles load the full detail: roof shapes and
// facades, street ribbons, curbs, trees, lamps, signs, simulated utilities and a sharp photo.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildStreetFurniture, buildTrees, buildUtilities, type SceneData, type Terrain } from './build';
import { loadOrtho, withOrtho, withOrthoRect } from './ortho';

export type RInfo = [number, string | null, string, string | null, string | null, number, number | string];
interface TileJson { lines: SceneData['lines']; trees: SceneData['trees']; lamps: SceneData['lamps']; signs: SceneData['signs']; utilities: SceneData['utilities']; roads: RInfo[] }

export interface Tile {
  k: number; x0: number; z0: number;
  ready: boolean; dropped: boolean;
  objs: THREE.Object3D[];
  bMesh: THREE.Mesh | null; rMesh: THREE.Mesh | null;
  roads: RInfo[];
  mats: THREE.MeshLambertMaterial[]; // materials that show the photo
  tex: THREE.Texture | null;
}

interface Opts {
  url: string; size: number; n: number; half: number; terrain: Terrain; small: boolean;
  groups: { hus: THREE.Group; vagar: THREE.Group; mark: THREE.Group; ledn: THREE.Group };
  lo: Map<number, THREE.Mesh>;
  overview: () => THREE.Texture | null; // the coarse photo, used until the tile's own photo has loaded
}

const LOAD_DIST = 1900; // camera distance (m) below which detail tiles load
const MAX_TILES = 9;

export class TileManager {
  tiles = new Map<number, Tile>();
  onChange: (() => void) | null = null;
  private gltf = new GLTFLoader();
  private queue: number[] = [];
  private busy = 0;

  constructor(private o: Opts) {}

  // Called every frame with the orbit target (model coordinates) and the camera distance.
  update(tx: number, tz: number, dist: number) {
    const { size, n, half } = this.o;
    const rectDist = (k: number) => {
      const x0 = -half + (k % n) * size, z0 = -half + Math.floor(k / n) * size;
      return Math.hypot(Math.max(x0 - tx, 0, tx - x0 - size), Math.max(z0 - tz, 0, tz - z0 - size));
    };
    const R = Math.min(900, Math.max(250, dist * 0.55));
    const want: number[] = [];
    if (dist < LOAD_DIST) {
      const cand: [number, number][] = [];
      for (let k = 0; k < n * n; k++) { const d = rectDist(k); if (d < R) cand.push([d, k]); }
      cand.sort((a, b) => a[0] - b[0]);
      for (const [, k] of cand.slice(0, MAX_TILES)) want.push(k);
    }
    // Keep tiles a while after they leave the wanted set (hysteresis), but never more than a few extra.
    const keep = dist < LOAD_DIST * 1.25 ? R + 350 : -1;
    const loaded = [...this.tiles.keys()].filter(k => !want.includes(k)).sort((a, b) => rectDist(b) - rectDist(a));
    let extra = this.tiles.size - want.filter(k => this.tiles.has(k)).length;
    for (const k of loaded) if (rectDist(k) > keep || extra > 3 || this.tiles.size > MAX_TILES + 3) { this.drop(k); extra--; }
    this.queue = want.filter(k => !this.tiles.has(k));
    this.pump();
  }

  get loading() { return this.busy > 0 || this.queue.length > 0; }

  private pump() {
    while (this.busy < 2 && this.queue.length) {
      const k = this.queue.shift()!;
      this.busy++;
      this.load(k).finally(() => { this.busy--; this.pump(); });
    }
  }

  private async load(k: number) {
    const { size, n, half, url, groups, terrain } = this.o;
    const t: Tile = { k, x0: -half + (k % n) * size, z0: -half + Math.floor(k / n) * size, ready: false, dropped: false, objs: [], bMesh: null, rMesh: null, roads: [], mats: [], tex: null };
    this.tiles.set(k, t);
    let glb: THREE.Group | null = null, js: TileJson;
    try {
      [js, glb] = await Promise.all([
        fetch(`${url}${k}.json`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }) as Promise<TileJson>,
        this.gltf.loadAsync(`${url}${k}.glb`).then(g => g.scene).catch(() => null) // tiles over water have no meshes
      ]);
    } catch { this.tiles.delete(k); return; }
    if (t.dropped) { if (glb) dispose(glb); return; }
    t.roads = js.roads;
    const ov = this.o.overview();
    const photo = (m: THREE.MeshLambertMaterial) => { t.mats.push(m); if (ov) withOrtho(m, ov, half, 1.25); };
    glb?.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      if (m.name.startsWith('buildings')) {
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
        m.material = mat; photo(mat); m.castShadow = m.receiveShadow = true; m.userData = { tile: k, kind: 'b' }; t.bMesh = m;
      } else {
        // Streets are a light glaze over the aerial photo, which shows the real paving and markings.
        m.material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
        m.receiveShadow = true; m.userData = { tile: k, kind: 'r' }; t.rMesh = m;
      }
    });
    const add = (g: THREE.Group, o: THREE.Object3D) => { g.add(o); t.objs.push(o); };
    if (t.bMesh) {
      const b = t.bMesh; b.removeFromParent(); add(groups.hus, b);
      // Thin dark edges make the building volumes read like an architectural model.
      add(groups.hus, new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry, 28), new THREE.LineBasicMaterial({ color: 0x3e4e5a, transparent: true, opacity: 0.35 })));
    }
    if (t.rMesh) { t.rMesh.removeFromParent(); add(groups.vagar, t.rMesh); }
    const sub = js as unknown as SceneData;
    const trees = buildTrees(sub); trees.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.receiveShadow = true; if (m.userData.pick === 'tree') m.castShadow = true; } });
    add(groups.mark, trees);
    add(groups.vagar, buildStreetFurniture(sub));
    add(groups.ledn, buildUtilities(sub));
    // The sharp photo on the ground: a patch of the terrain over the tile, just above the coarse ground.
    const step = terrain.step, m = Math.round(size / step) + 1, pos: number[] = [], idx: number[] = [];
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const x = t.x0 + i * step, z = t.z0 + j * step; pos.push(x, terrain.at(x, z), z); }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) { const a = j * m + i; idx.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pg.setIndex(idx); pg.computeVertexNormals();
    const pm = new THREE.MeshLambertMaterial({ color: 0xc3cacf, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const patch = new THREE.Mesh(pg, pm); patch.receiveShadow = true; patch.userData.pick = 'ground';
    photo(pm); add(groups.mark, patch);
    t.ready = true;
    const lo = this.o.lo.get(k); if (lo) lo.visible = false;
    this.onChange?.();
    // The tile's own photo: 0.5 m per pixel (1 m on phones).
    loadOrtho(`${url}${k}${this.o.small ? '_s' : ''}.jpg`).then(tex => {
      if (t.dropped) { tex.dispose(); return; }
      t.tex = tex;
      for (const mat of t.mats) withOrthoRect(mat, tex, t.x0, t.z0, size, 1.25);
      this.onChange?.();
    }).catch(() => {});
  }

  private drop(k: number) {
    const t = this.tiles.get(k); if (!t) return;
    t.dropped = true; this.tiles.delete(k);
    for (const o of t.objs) { o.removeFromParent(); dispose(o); }
    t.tex?.dispose();
    const lo = this.o.lo.get(k); if (lo) lo.visible = true;
    this.onChange?.();
  }

  // The loaded tile a building or street mesh belongs to.
  tileOf(o: THREE.Object3D): Tile | null { const k = o.userData.tile; return typeof k === 'number' ? this.tiles.get(k) ?? null : null; }
}

function dispose(root: THREE.Object3D) {
  root.traverse(o => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (mat) for (const x of Array.isArray(mat) ? mat : [mat]) x.dispose();
  });
}
