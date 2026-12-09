// Traffic signs detected in street-level images (Mapillary, via our proxy). The position and type come
// from automatic image recognition, so they are labelled as derived, with the date the sign was last seen.
import * as THREE from 'three';
import proj4 from 'proj4';
import type { SceneData, Terrain } from './build';
import type { Info, Row } from './info';
import { PROXY } from './live';

const KINDS = /^(regulatory|warning|information|complementary)--/;
const CAT: Record<string, string> = { regulatory: 'Förbuds- eller påbudsmärke', warning: 'Varningsmärke', information: 'Upplysningsmärke', complementary: 'Tilläggstavla' };
// Swedish names for the sign types that occur in the area. Others fall back to the category.
const NAME: Record<string, string> = {
  'regulatory--priority-road': 'Huvudled', 'regulatory--yield': 'Väjningsplikt', 'regulatory--stop': 'Stopplikt',
  'regulatory--no-parking': 'Parkeringsförbud', 'regulatory--no-stopping': 'Förbud att stanna och parkera',
  'regulatory--no-entry': 'Förbud mot infart', 'regulatory--keep-right': 'Påbjuden körbana, höger', 'regulatory--pass-on-either-side': 'Påbjuden körbana, båda sidor',
  'regulatory--turn-right-ahead': 'Påbjuden körriktning, höger', 'regulatory--turn-left-ahead': 'Påbjuden körriktning, vänster', 'regulatory--go-straight': 'Påbjuden körriktning, rakt fram',
  'regulatory--no-left-turn': 'Förbud mot sväng vänster', 'regulatory--no-right-turn': 'Förbud mot sväng höger',
  'regulatory--one-way-left': 'Enkelriktat', 'regulatory--one-way-straight': 'Enkelriktat', 'regulatory--one-way-right': 'Enkelriktat', 'regulatory--roundabout': 'Cirkulationsplats',
  'regulatory--buses-only': 'Körfält för buss', 'regulatory--end-of-buses-only': 'Slut på körfält för buss',
  'regulatory--bicycles-only': 'Cykelbana', 'regulatory--pedestrians-only': 'Gångbana',
  'regulatory--dual-path-bicycles-and-pedestrians': 'Påbjuden gång- och cykelbana', 'regulatory--dual-path-pedestrians-and-bicycles': 'Påbjuden gång- och cykelbana',
  'regulatory--shared-path-pedestrians-and-bicycles': 'Påbjuden gång- och cykelbana', 'regulatory--no-motor-vehicles': 'Förbud mot motordrivna fordon',
  'regulatory--no-studded-snow-chains': 'Förbud mot dubbdäck', 'regulatory--low-beam-headlights': 'Påbjudet halvljus', 'regulatory--stop-signals': 'Stopp vid kontroll',
  'regulatory--maximum-speed-limit-30': 'Hastighetsbegränsning 30', 'regulatory--maximum-speed-limit-40': 'Hastighetsbegränsning 40', 'regulatory--maximum-speed-limit-50': 'Hastighetsbegränsning 50',
  'warning--roadworks': 'Vägarbete', 'warning--bicycles-crossing': 'Cyklande', 'warning--other-danger': 'Annan fara', 'warning--uneven-road': 'Ojämn väg', 'warning--pedestrians-crossing': 'Övergångsställe',
  'information--parking': 'Parkering', 'information--pedestrians-crossing': 'Övergångsställe', 'information--disabled-persons': 'Parkering för rörelsehindrade',
  'information--living-street': 'Gångfartsområde', 'information--end-of-living-street': 'Slut på gångfartsområde', 'information--general-directions': 'Vägvisning',
  'information--rest-area': 'Rastplats', 'information--trail-crossing': 'Cykelöverfart',
  'complementary--time-restrictions': 'Tidsangivelse', 'complementary--weight-limit': 'Viktangivelse', 'complementary--detour': 'Omledning',
  'complementary--both-directions': 'Gäller i båda riktningarna', 'complementary--one-direction-left': 'Riktning', 'complementary--one-direction-right': 'Riktning', 'complementary--turn-left': 'Riktning',
  'complementary--texts-two-lines': 'Tilläggstavla med text', 'complementary--texts-three-lines': 'Tilläggstavla med text',
  'complementary--distance': 'Avstånd', 'complementary--go-left': 'Riktning', 'complementary--tow-away-zone': 'Bortforsling av fordon', 'complementary--width-limit': 'Breddangivelse',
  'information--bicycles-crossing': 'Cykelöverfart', 'information--dead-end': 'Återvändsväg', 'information--highway-interchange': 'Trafikplats', 'information--limited-access-road': 'Motortrafikled',
  'regulatory--advisory-maximum-speed-limit': 'Rekommenderad hastighet', 'regulatory--height-limit': 'Begränsad fordonshöjd', 'regulatory--keep-left': 'Påbjuden körbana, vänster',
  'regulatory--maximum-speed-limit-80': 'Hastighetsbegränsning 80', 'regulatory--no-bicycles': 'Förbud mot cykeltrafik', 'regulatory--trams-and-buses-only': 'Körfält för spårvagn och buss',
  'regulatory--weight-limit': 'Begränsad bruttovikt', 'warning--children': 'Barn', 'warning--curve-left': 'Farlig kurva', 'warning--opening-or-swing-bridge': 'Öppningsbar bro',
  'warning--road-bump': 'Farthinder', 'warning--slippery-road-surface': 'Slirig väg', 'warning--traffic-signals': 'Trafiksignal', 'warning--trams-crossing': 'Spårvagn', 'warning--two-way-traffic': 'Mötande trafik'
};
export const signName = (v: string) => NAME[v.replace(/--g\d+$/, '')] ?? CAT[v.split('--')[0]] ?? 'Vägmärke';

export interface MSign { id: string; v: string; x: number; y: number; z: number; dir: number | null; first: number; last: number; moved?: number }

// Real-world sizes (metres). Signs grow up to SCALE_MAX when seen from far away so they stay readable.
const PLATE = 0.9, BOTTOM = 2.2, GAP = 0.06, SCALE_MAX = 3;
// Signs keep their real size up to this camera distance and only grow beyond it, so they stay legible from afar
// without towering over trees and lamps when seen close up.
const TRUE_SIZE_DIST = 150;
// Detections last seen before this are likely outdated (early Mapillary imagery from 2014–2017).
const MIN_SEEN = Date.parse('2018-01-01'), MIN_SEEN_TEMP = Date.parse('2025-06-01');
// Direction signs carry place names that cannot be read from the detections, so they would show as blank arrows.
const SKIP = /^information--general-directions/;
const TEMP = /^warning--roadworks|temporary/;
const ymd = (t: number) => new Date(t).toLocaleDateString('sv-SE', { year: 'numeric', month: 'long' });

interface Post { x: number; y: number; z: number; yaw: number; signs: MSign[] }
interface Slot { post: Post; off: number }

export class StreetSigns {
  group = new THREE.Group();
  signs: MSign[] = [];
  posts: Post[] = [];
  error: string | null = null;
  private slots = new Map<THREE.InstancedMesh, Slot[]>();
  private postMesh: THREE.InstancedMesh | null = null;
  private scale = 0;
  private d = new THREE.Object3D();

  moved = 0; dropped = 0; started = false;
  onBuilt: (() => void) | null = null;
  constructor(private sd: SceneData, private terrain: Terrain, private blocked: ((x: number, z: number) => boolean) | null = null) {}

  // Fetches the signs around (cx, cz) first so the view fills quickly, then the rest of the area.
  async load(cx = 0, cz = 0) {
    this.started = true;
    try {
      const [[w0, s0], [w1, s1]] = this.sd.wgs84, size = this.sd.size, half = size / 2;
      // Mapillary returns at most 2000 features per request, and street lights, manholes and shop signs fill
      // that quota in the city centre. Ask in tiles of about 375 m so no part of the area is cut off.
      const N = Math.max(4, Math.ceil(size / 375)), near: string[] = [], far: string[] = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const bb = [w0 + (w1 - w0) * i / N, s0 + (s1 - s0) * j / N, w0 + (w1 - w0) * (i + 1) / N, s0 + (s1 - s0) * (j + 1) / N].map(v => v.toFixed(6)).join(',');
        const x = -half + size * (i + 0.5) / N, z = half - size * (j + 0.5) / N; // j counts from the south
        (Math.hypot(x - cx, z - cz) < 900 ? near : far).push(bb);
      }
      const seen = new Set<string>(), rows: Record<string, any>[] = []; let failed = 0;
      const fetchAll = async (boxes: string[]) => {
        let next = 0;
        await Promise.all(Array.from({ length: 6 }, async () => { // a few requests at a time
          while (next < boxes.length) {
            const bb = boxes[next++];
            try {
              const r = await fetch(`${PROXY}/mp/map_features?bbox=${bb}&fields=id,object_value,geometry,first_seen_at,last_seen_at,aligned_direction&limit=2000`);
              if (!r.ok) throw new Error('HTTP ' + r.status);
              for (const f of ((await r.json()).data ?? []) as Record<string, any>[]) if (!seen.has(f.id)) { seen.add(f.id); rows.push(f); }
            } catch { failed++; }
          }
        }));
      };
      await fetchAll(near);
      if (near.length && failed === near.length) throw new Error('Mapillary svarade inte');
      await this.rebuild(rows);
      await fetchAll(far);
      await this.rebuild(rows);
    } catch (e) { this.error = (e as Error).message; }
  }

  private async rebuild(rows: Record<string, any>[]) {
    for (const o of [...this.group.children]) { o.removeFromParent(); const m = o as THREE.InstancedMesh; m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.slots.clear(); this.postMesh = null; this.signs = []; this.posts = []; this.moved = this.dropped = 0;
    const half = this.sd.size / 2, all: MSign[] = [];
    for (const r of rows) {
      if (!KINDS.test(r.object_value) || SKIP.test(r.object_value) || !source(r.object_value)) continue;
      const last = Date.parse(r.last_seen_at);
      if (last < MIN_SEEN || (TEMP.test(r.object_value) && last < MIN_SEEN_TEMP)) continue;
      const [lon, lat] = r.geometry.coordinates;
      const [e, n] = proj4('EPSG:4326', 'EPSG:3007', [lon, lat]);
      const x = e - this.sd.origin[0], z = -(n - this.sd.origin[1]);
      if (Math.abs(x) > half || Math.abs(z) > half) continue;
      all.push({ id: r.id, v: r.object_value, x, z, y: this.terrain.at(x, z), dir: r.aligned_direction ?? null, first: Date.parse(r.first_seen_at), last: Date.parse(r.last_seen_at) });
    }
    // The same sign is often detected more than once: keep the most recently seen of each type within 8 m.
    all.sort((a, b) => b.last - a.last);
    const grid = new Map<string, MSign[]>(), key = (x: number, z: number) => Math.floor(x / 8) + ',' + Math.floor(z / 8);
    for (const s of all) {
      const gx = Math.floor(s.x / 8), gz = Math.floor(s.z / 8); let dup = false;
      for (let dx = -1; dx <= 1 && !dup; dx++) for (let dz = -1; dz <= 1 && !dup; dz++)
        dup = (grid.get((gx + dx) + ',' + (gz + dz)) ?? []).some(t => t.v === s.v && Math.hypot(t.x - s.x, t.z - s.z) < 8);
      if (dup) continue;
      this.signs.push(s); const k = key(s.x, s.z); const l = grid.get(k) ?? []; l.push(s); grid.set(k, l);
    }
    // Positions are triangulated from photos and can land inside a building: move those to the nearest free spot.
    if (this.blocked) this.signs = this.signs.filter(s => {
      if (!this.blocked!(s.x, s.z)) return true;
      for (let r = 1; r <= 12; r++) for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8, x = s.x + r * Math.cos(a), z = s.z + r * Math.sin(a);
        if (!this.blocked!(x, z)) { s.x = x + 0.6 * Math.cos(a); s.z = z + 0.6 * Math.sin(a); s.y = this.terrain.at(s.x, s.z); s.moved = Math.round(r + 0.6); this.moved++; return true; }
      }
      this.dropped++; return false;
    });
    this.makePosts();
    await this.build();
    this.onBuilt?.();
  }

  // Signs within 1.5 m facing roughly the same way share a post, main signs above supplementary plates.
  private makePosts() {
    const angle = (a: number | null, b: number | null) => a == null || b == null ? 0 : Math.abs(((a - b + 540) % 360) - 180);
    const grid = new Map<string, Post[]>();
    for (const s of this.signs) {
      const gx = Math.floor(s.x / 2), gz = Math.floor(s.z / 2); let p: Post | undefined;
      for (let dx = -1; dx <= 1 && !p; dx++) for (let dz = -1; dz <= 1 && !p; dz++)
        p = grid.get((gx + dx) + ',' + (gz + dz))?.find(p => Math.hypot(p.x - s.x, p.z - s.z) < 1.5 && angle(p.signs[0].dir, s.dir) < 60);
      if (!p) {
        p = { x: s.x, y: s.y, z: s.z, yaw: s.dir != null ? Math.PI - s.dir * Math.PI / 180 : 0, signs: [] }; this.posts.push(p);
        const k = gx + ',' + gz; const l = grid.get(k) ?? []; l.push(p); grid.set(k, l);
      }
      p.signs.push(s);
    }
    const rank = (s: MSign) => s.v.startsWith('complementary') ? 1 : 0;
    for (const p of this.posts) p.signs.sort((a, b) => rank(a) - rank(b));
  }

  private async build() {
    if (!this.signs.length) return;
    // Vertical position of each sign on its post (centre, metres above the ground at scale 1).
    const offs = new Map<MSign, { post: Post; off: number }>();
    for (const p of this.posts) {
      const hs = p.signs.map(s => PLATE * source(s.v)!.h);
      let top = BOTTOM + hs.reduce((a, h) => a + h + GAP, -GAP);
      p.signs.forEach((s, i) => { offs.set(s, { post: p, off: top - hs[i] / 2 }); top -= hs[i] + GAP; });
      (p as Post & { top: number }).top = BOTTOM + hs.reduce((a, h) => a + h + GAP, -GAP);
    }
    this.postMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x9aa6b0 }), this.posts.length);
    this.postMesh.userData = { pick: 'msign', items: this.posts.map(p => p.signs[0]) };
    this.group.add(this.postMesh);
    const byType = new Map<string, MSign[]>();
    for (const s of this.signs) { const a = byType.get(s.v) ?? []; a.push(s); byType.set(s.v, a); }
    await Promise.all([...byType].map(async ([v, list]) => {
      const [tex, shape] = await signTexture(v);
      const geo = new THREE.PlaneGeometry(PLATE, PLATE);
      const front = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4 }), list.length);
      const back = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x7d8790, alphaMap: shape, alphaTest: 0.4 }), list.length);
      front.userData = { pick: 'msign', items: list }; back.userData = { pick: 'msign', items: list, back: true };
      const slots = list.map(s => offs.get(s)!);
      this.slots.set(front, slots); this.slots.set(back, slots);
      this.group.add(front, back);
    }));
    this.layout(1);
  }

  // Place everything for a given magnification.
  private layout(f: number) {
    const d = this.d;
    this.posts.forEach((p, i) => {
      d.position.set(p.x, p.y, p.z); d.rotation.set(0, 0, 0); d.scale.set(f, (p as Post & { top: number }).top * f, f); d.updateMatrix(); this.postMesh!.setMatrixAt(i, d.matrix);
    });
    this.postMesh!.instanceMatrix.needsUpdate = true; this.postMesh!.boundingSphere = null;
    const tilt = Math.min(1, (f - 1) / (SCALE_MAX - 1)) * 1.1;
    for (const [m, slots] of this.slots) {
      const back = !!m.userData.back;
      slots.forEach((sl, k) => {
        // Seen from above, upright plates are edge-on and vanish: tilt them back towards the sky as the camera pulls out.
        d.position.set(sl.post.x, sl.post.y + sl.off * f, sl.post.z); d.rotation.set(0, sl.post.yaw, 0); d.rotateX(-tilt); d.scale.setScalar(f);
        d.translateZ(back ? 0.035 * f : 0.065 * f); if (back) d.rotateY(Math.PI);
        d.updateMatrix(); m.setMatrixAt(k, d.matrix);
      });
      m.instanceMatrix.needsUpdate = true; m.boundingSphere = null;
    }
    this.scale = f;
  }

  // Called every frame with the camera distance to its target.
  update(dist: number) {
    if (!this.postMesh) return;
    const f = Math.min(SCALE_MAX, Math.max(1, dist / TRUE_SIZE_DIST));
    this.group.visible = dist < 800; // at overview distance the signs are only noise
    if (Math.abs(f - this.scale) / this.scale > 0.04) this.layout(f);
  }

  info(s: MSign): Info {
    const cat = CAT[s.v.split('--')[0]], src = source(s.v)!;
    return {
      title: signName(s.v), sub: cat, prov: 'derived',
      rows: [['Läge och typ', 'Igenkänd i gatubilder', 'derived'], ['Senast sedd', ymd(s.last), 'derived'], ...(s.moved ? [['Flyttad', `${s.moved} m, ut från en byggnad`, 'derived'] as Row] : [])],
      details: [['Först sedd', ymd(s.first), 'derived'], ['Symbol', src.kind === 'se' ? 'Svenskt vägmärke ' + src.file : 'Schematisk', 'derived'], ['Mapillary-id', s.id, 'derived']],
      note: 'Vägmärket har känts igen automatiskt i gatubilder som tagits av privatpersoner och företag. Läget och typen kan vara fel, och skylten kan ha tagits bort sedan den fotograferades. Text och värden på skylten, till exempel tider, känns inte igen och visas därför inte. Göteborgs Stad har ett eget register över alla vägmärken, men det är inte öppna data. Källa: Mapillary (CC BY-SA 4.0). Symboler: svenska vägmärken enligt vägmärkesförordningen, i övrigt mapillary_sprite_source (MIT) eller ritade schematiskt.'
    };
  }
}

/* ---------- Sign faces ---------- */
// Swedish colours (approximate, from the official sign drawings).
const RED = '#e42b38', YEL = '#fdd200', BLUE = '#0f5aa8', BLK = '#111';
type Draw = (g: CanvasRenderingContext2D) => void;
type Src = { kind: 'se' | 'mp'; file: string; h: number } | { kind: 'draw'; draw: Draw; h: number };

// Official Swedish sign drawings we have (public/signs/se/), by Mapillary type.
const SE: Record<string, string> = {
  'warning--roadworks': 'A20', 'warning--bicycles-crossing': 'A16', 'warning--other-danger': 'A40', 'warning--uneven-road': 'A8', 'warning--road-bump': 'A8',
  'warning--slippery-road-surface': 'A10', 'warning--traffic-signals': 'A22', 'warning--trams-crossing': 'A37', 'warning--two-way-traffic': 'A25',
  'warning--children': 'A14', 'warning--pedestrians-crossing': 'A14',
  'regulatory--yield': 'B1', 'regulatory--stop': 'B2', 'regulatory--no-parking': 'C35', 'regulatory--no-stopping': 'C39'
};
// Mapillary symbols that match the Swedish design and contain no text.
const MP = new Set(['information--pedestrians-crossing', 'information--disabled-persons', 'information--living-street', 'information--end-of-living-street',
  'information--dead-end', 'information--limited-access-road', 'information--bicycles-crossing']);
const MP_TEXT = new Set(['regulatory--stop-signals', 'regulatory--advisory-maximum-speed-limit', 'regulatory--height-limit', 'regulatory--weight-limit']);

function source(v: string): Src | null {
  const base = v.replace(/--g\d+$/, ''), cat = v.split('--')[0];
  if (SE[base]) return { kind: 'se', file: SE[base], h: 1 };
  const speed = base.match(/^regulatory--maximum-speed-limit-(\d+)$/);
  if (speed) return { kind: 'draw', draw: g => speedSign(g, speed[1]), h: 1 };
  if (base === 'regulatory--priority-road') return { kind: 'draw', draw: priority, h: 1 };
  if (base === 'regulatory--stop-signals') return { kind: 'draw', draw: g => ringText(g, 'STOPP'), h: 1 };
  if (base === 'regulatory--height-limit' || base === 'regulatory--weight-limit') return { kind: 'draw', draw: g => ringText(g, ''), h: 1 };
  if (base === 'information--parking') return { kind: 'draw', draw: g => parking(g, v.endsWith('g5')), h: 1 };
  if (base === 'information--trail-crossing') return { kind: 'mp', file: 'information--bicycles-crossing--g1', h: 1 };
  if (cat === 'warning') return { kind: 'draw', draw: warnBlank, h: 1 };
  if (cat === 'complementary') return { kind: 'draw', draw: g => plate(g, base), h: 0.5 };
  if (cat === 'information' && !MP.has(base)) return { kind: 'draw', draw: directions, h: 0.62 };
  if (cat === 'regulatory' && !MP_TEXT.has(base)) return { kind: 'mp', file: v, h: 1 };
  if (MP.has(base)) return { kind: 'mp', file: v, h: 1 };
  return null;
}

async function signTexture(v: string): Promise<[THREE.Texture, THREE.Texture]> {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, src = source(v)!;
  if (src.kind === 'draw') src.draw(g);
  else {
    try {
      const img = new Image(); img.src = src.kind === 'se' ? `./signs/se/${src.file}.svg` : `./signs/${src.file}.svg`; await img.decode();
      const k = Math.min(244 / img.width, 244 / img.height), w = img.width * k, h = img.height * k;
      g.drawImage(img, (N - w) / 2, (N - h) / 2, w, h);
    } catch { plate(g, ''); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  // Silhouette for the grey back (alpha maps read the green channel), mirrored since the back faces the other way.
  const a = document.createElement('canvas'); a.width = a.height = N;
  const ag = a.getContext('2d')!, src2 = g.getImageData(0, 0, N, N), dst = ag.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const al = src2.data[(y * N + N - 1 - x) * 4 + 3], o = (y * N + x) * 4; dst.data[o] = dst.data[o + 1] = dst.data[o + 2] = al; dst.data[o + 3] = 255; }
  ag.putImageData(dst, 0, 0);
  return [t, new THREE.CanvasTexture(a)];
}

function disc(g: CanvasRenderingContext2D, fill: string, ring: string | null) {
  g.beginPath(); g.arc(128, 128, 122, 0, Math.PI * 2); g.fillStyle = ring ?? fill; g.fill();
  if (ring) { g.beginPath(); g.arc(128, 128, 96, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); }
}
function speedSign(g: CanvasRenderingContext2D, n: string) {
  disc(g, '#fff', RED);
  g.fillStyle = BLK; g.font = `bold ${n.length > 2 ? 92 : 118}px "Arial Narrow", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 128, 136);
}
function ringText(g: CanvasRenderingContext2D, t: string) {
  disc(g, '#fff', RED);
  if (t) { g.fillStyle = BLK; g.font = 'bold 54px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 128, 132); }
}
function priority(g: CanvasRenderingContext2D) { // B3 Huvudled: yellow square on its corner, white border
  const dia = (r: number, fill: string) => { g.beginPath(); g.moveTo(128, 128 - r); g.lineTo(128 + r, 128); g.lineTo(128, 128 + r); g.lineTo(128 - r, 128); g.closePath(); g.fillStyle = fill; g.fill(); };
  dia(124, '#333'); dia(119, '#fff'); dia(80, YEL);
}
function parking(g: CanvasRenderingContext2D, arrow: boolean) { // E19 Parkering
  g.fillStyle = BLUE; round(g, 10, 10, 236, 236, 18); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 6; round(g, 20, 20, 216, 216, 12); g.stroke();
  g.fillStyle = '#fff'; g.font = `bold ${arrow ? 150 : 190}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', 128, arrow ? 110 : 136);
  if (arrow) { g.fillRect(70, 196, 90, 14); g.beginPath(); g.moveTo(190, 203); g.lineTo(156, 180); g.lineTo(156, 226); g.fill(); }
}
function warnBlank(g: CanvasRenderingContext2D) { // yellow triangle with red border, symbol unknown
  const tri = (inset: number, fill: string) => { g.beginPath(); g.moveTo(128, 14 + inset * 1.6); g.lineTo(246 - inset * 1.4, 222 - inset * 0.8); g.lineTo(10 + inset * 1.4, 222 - inset * 0.8); g.closePath(); g.fillStyle = fill; g.fill(); };
  g.lineJoin = 'round'; tri(0, RED); tri(22, YEL);
}
function plate(g: CanvasRenderingContext2D, base: string) { // white supplementary plate with black border
  g.fillStyle = '#fff'; round(g, 8, 68, 240, 120, 10); g.fill(); g.strokeStyle = BLK; g.lineWidth = 6; round(g, 16, 76, 224, 104, 6); g.stroke();
  g.fillStyle = BLK; g.strokeStyle = BLK; g.lineWidth = 12; g.lineCap = 'round';
  const arrow = (x0: number, x1: number) => { g.beginPath(); g.moveTo(x0, 128); g.lineTo(x1, 128); g.stroke(); const s = Math.sign(x1 - x0); g.beginPath(); g.moveTo(x1 + s * 14, 128); g.lineTo(x1 - s * 18, 106); g.lineTo(x1 - s * 18, 150); g.fill(); };
  if (/left/.test(base)) arrow(180, 70);
  else if (/right/.test(base)) arrow(76, 186);
  else if (/both-directions/.test(base)) { arrow(128, 60); arrow(128, 196); }
  else { g.lineWidth = 10; for (const y of [108, 148]) { g.beginPath(); g.moveTo(52, y); g.lineTo(204, y); g.stroke(); } } // text we cannot read
}
function directions(g: CanvasRenderingContext2D) { // blue local direction sign, text unknown
  g.fillStyle = BLUE; round(g, 8, 50, 240, 156, 12); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 6; round(g, 18, 60, 220, 136, 8); g.stroke();
  g.fillStyle = '#fff'; g.lineWidth = 10; g.lineCap = 'round';
  for (const y of [100, 150]) { g.beginPath(); g.moveTo(44, y); g.lineTo(160, y); g.stroke(); }
  g.beginPath(); g.moveTo(222, 125); g.lineTo(186, 96); g.lineTo(186, 154); g.fill();
}
function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// 1 m grid of where buildings stand, rasterised from the building mesh's roof and floor triangles.
export function buildingMask(geos: THREE.BufferGeometry[], half: number): (x: number, z: number) => boolean {
  // One bit per square metre over the area.
  const N = Math.ceil(2 * half), grid = new Uint8Array(Math.ceil(N * N / 8));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (const geo of geos) {
    const pos = geo.attributes.position, idx = geo.index;
    const count = idx ? idx.count : pos.count, at = (i: number) => idx ? idx.getX(i) : i;
    for (let t = 0; t < count; t += 3) {
      a.fromBufferAttribute(pos, at(t)); b.fromBufferAttribute(pos, at(t + 1)); c.fromBufferAttribute(pos, at(t + 2));
      n.subVectors(b, a).cross(e.subVectors(c, a)); if (Math.abs(n.y) < 0.2 * n.length()) continue; // walls
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x) + half)), x1 = Math.min(N - 1, Math.ceil(Math.max(a.x, b.x, c.x) + half));
      const z0 = Math.max(0, Math.floor(Math.min(a.z, b.z, c.z) + half)), z1 = Math.min(N - 1, Math.ceil(Math.max(a.z, b.z, c.z) + half));
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (!d) continue;
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
        const px = i - half + 0.5, pz = j - half + 0.5;
        const l1 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / d, l2 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / d;
        if (l1 >= -0.02 && l2 >= -0.02 && l1 + l2 <= 1.02) { const q = j * N + i; grid[q >> 3] |= 1 << (q & 7); }
      }
    }
  }
  return (x, z) => { const i = Math.floor(x + half), j = Math.floor(z + half); if (i < 0 || j < 0 || i >= N || j >= N) return false; const q = j * N + i; return (grid[q >> 3] & (1 << (q & 7))) !== 0; };
}
