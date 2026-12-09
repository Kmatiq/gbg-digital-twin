// Traffic signs detected in street-level images (Mapillary, via our proxy). The position and type come
// from automatic image recognition, so they are labelled as derived, with the date the sign was last seen.
import * as THREE from 'three';
import proj4 from 'proj4';
import type { SceneData, Terrain } from './build';
import type { Info } from './info';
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

export interface MSign { id: string; v: string; x: number; y: number; z: number; dir: number | null; first: number; last: number }

// Real-world sizes (metres). Signs grow up to SCALE_MAX when seen from far away so they stay readable.
const PLATE = 0.9, BOTTOM = 2.2, GAP = 0.06, SCALE_MAX = 2;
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

  constructor(private sd: SceneData, private terrain: Terrain) {}

  async load() {
    try {
      const [[w0, s0], [w1, s1]] = this.sd.wgs84;
      // Mapillary returns at most 2000 features per request, and street lights, manholes and shop signs fill
      // that quota in the city centre. Ask in a 4 × 4 grid of tiles so no part of the area is cut off.
      const N = 4, tiles: Promise<Record<string, any>[]>[] = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = w0 + (w1 - w0) * i / N, b = s0 + (s1 - s0) * j / N, c = w0 + (w1 - w0) * (i + 1) / N, d = s0 + (s1 - s0) * (j + 1) / N;
        const bb = [a, b, c, d].map(v => v.toFixed(6)).join(',');
        tiles.push(fetch(`${PROXY}/mp/map_features?bbox=${bb}&fields=id,object_value,geometry,first_seen_at,last_seen_at,aligned_direction&limit=2000`)
          .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(j => (j.data ?? []) as Record<string, any>[]));
      }
      const seen = new Set<string>(), rows: Record<string, any>[] = [];
      for (const t of await Promise.all(tiles)) for (const r of t) if (!seen.has(r.id)) { seen.add(r.id); rows.push(r); }
      const half = this.sd.size / 2, all: MSign[] = [];
      for (const r of rows) {
        if (!KINDS.test(r.object_value) || !source(r.object_value)) continue;
        const [lon, lat] = r.geometry.coordinates;
        const [e, n] = proj4('EPSG:4326', 'EPSG:3007', [lon, lat]);
        const x = e - this.sd.origin[0], z = -(n - this.sd.origin[1]);
        if (Math.abs(x) > half || Math.abs(z) > half) continue;
        all.push({ id: r.id, v: r.object_value, x, z, y: this.terrain.at(x, z), dir: r.aligned_direction ?? null, first: Date.parse(r.first_seen_at), last: Date.parse(r.last_seen_at) });
      }
      // The same sign is often detected more than once: keep the most recently seen of each type within 5 m.
      all.sort((a, b) => b.last - a.last);
      for (const s of all) if (!this.signs.some(t => t.v === s.v && Math.hypot(t.x - s.x, t.z - s.z) < 5)) this.signs.push(s);
      this.makePosts();
      await this.build();
    } catch (e) { this.error = (e as Error).message; }
  }

  // Signs within 1.5 m facing roughly the same way share a post, main signs above supplementary plates.
  private makePosts() {
    const angle = (a: number | null, b: number | null) => a == null || b == null ? 0 : Math.abs(((a - b + 540) % 360) - 180);
    for (const s of this.signs) {
      let p = this.posts.find(p => Math.hypot(p.x - s.x, p.z - s.z) < 1.5 && angle(p.signs[0].dir, s.dir) < 60);
      if (!p) { p = { x: s.x, y: s.y, z: s.z, yaw: s.dir != null ? Math.PI - s.dir * Math.PI / 180 : 0, signs: [] }; this.posts.push(p); }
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
    for (const [m, slots] of this.slots) {
      const back = !!m.userData.back;
      slots.forEach((sl, k) => {
        d.position.set(sl.post.x, sl.post.y + sl.off * f, sl.post.z); d.rotation.set(0, sl.post.yaw, 0); d.scale.setScalar(f);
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
    const f = Math.min(SCALE_MAX, Math.max(1, dist / 120));
    if (Math.abs(f - this.scale) / this.scale > 0.04) this.layout(f);
  }

  info(s: MSign): Info {
    const cat = CAT[s.v.split('--')[0]], src = source(s.v)!;
    return {
      title: signName(s.v), sub: cat, prov: 'derived',
      rows: [['Läge och typ', 'Igenkänd i gatubilder', 'derived'], ['Senast sedd', ymd(s.last), 'derived']],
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
