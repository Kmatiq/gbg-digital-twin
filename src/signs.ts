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

// Drawn about twice the real size so the symbols can be read from block level.
const SIZE = 2.4, HEIGHT = 4.5;
const ymd = (t: number) => new Date(t).toLocaleDateString('sv-SE', { year: 'numeric', month: 'long' });

export class StreetSigns {
  group = new THREE.Group();
  signs: MSign[] = [];
  error: string | null = null;

  constructor(private sd: SceneData, private terrain: Terrain) {}

  async load() {
    try {
      const [[w0, s0], [w1, s1]] = this.sd.wgs84;
      const [idx, res] = await Promise.all([
        fetch('./signs/index.json').then(r => r.json() as Promise<string[]>).catch(() => [] as string[]),
        fetch(`${PROXY}/mp/map_features?bbox=${w0},${s0},${w1},${s1}&fields=id,object_value,geometry,first_seen_at,last_seen_at,aligned_direction&limit=2000`)
      ]);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const rows = ((await res.json()).data ?? []) as Record<string, any>[];
      const half = this.sd.size / 2;
      for (const r of rows) {
        if (!KINDS.test(r.object_value)) continue;
        const [lon, lat] = r.geometry.coordinates;
        const [e, n] = proj4('EPSG:4326', 'EPSG:3007', [lon, lat]);
        const x = e - this.sd.origin[0], z = -(n - this.sd.origin[1]);
        if (Math.abs(x) > half || Math.abs(z) > half) continue;
        this.signs.push({ id: r.id, v: r.object_value, x, z, y: this.terrain.at(x, z), dir: r.aligned_direction ?? null, first: Date.parse(r.first_seen_at), last: Date.parse(r.last_seen_at) });
      }
      await this.build(new Set(idx));
    } catch (e) { this.error = (e as Error).message; }
  }

  private async build(have: Set<string>) {
    const n = this.signs.length; if (!n) return;
    const d = new THREE.Object3D();
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, HEIGHT, 5), new THREE.MeshLambertMaterial({ color: 0xb7c4cd }), n);
    const yaw = (s: MSign, i: number) => s.dir != null ? Math.PI - s.dir * Math.PI / 180 : i * 0.7;
    this.signs.forEach((s, i) => {
      d.rotation.set(0, 0, 0); d.position.set(s.x, s.y + HEIGHT / 2, s.z); d.updateMatrix(); posts.setMatrixAt(i, d.matrix);
    });
    posts.userData = { pick: 'msign', items: this.signs };
    this.group.add(posts);
    // One instanced plate per sign type: the symbol in front, a grey back in the same shape.
    const byType = new Map<string, number[]>();
    this.signs.forEach((s, i) => { const a = byType.get(s.v) ?? []; a.push(i); byType.set(s.v, a); });
    await Promise.all([...byType].map(async ([v, ids]) => {
      const [tex, shape] = await signTexture(v, have.has(v));
      const items = ids.map(i => this.signs[i]);
      const geo = new THREE.PlaneGeometry(SIZE, SIZE);
      const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.3 }), ids.length);
      const back = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x8a96a0, alphaMap: shape, alphaTest: 0.3 }), ids.length);
      ids.forEach((i, k) => {
        const s = this.signs[i];
        d.rotation.set(0, yaw(s, i), 0); d.position.set(s.x, s.y + HEIGHT, s.z); d.translateZ(0.03); d.updateMatrix(); m.setMatrixAt(k, d.matrix);
        d.translateZ(-0.06); d.rotateY(Math.PI); d.updateMatrix(); back.setMatrixAt(k, d.matrix);
      });
      m.userData = back.userData = { pick: 'msign', items };
      this.group.add(m, back);
    }));
  }

  info(s: MSign): Info {
    const cat = CAT[s.v.split('--')[0]];
    return {
      title: signName(s.v), sub: cat, prov: 'derived',
      rows: [['Läge och typ', 'Igenkänd i gatubilder', 'derived'], ['Senast sedd', ymd(s.last), 'derived']],
      details: [['Först sedd', ymd(s.first), 'derived'], ['Mapillary-id', s.id, 'derived']],
      note: 'Vägmärket har känts igen automatiskt i gatubilder som tagits av privatpersoner och företag. Läget och typen kan vara fel, och skylten kan ha tagits bort sedan den fotograferades. Symbolen är en schematisk bild av märket. Göteborgs Stad har ett eget register över alla vägmärken, men det är inte öppna data. Källa: Mapillary (CC BY-SA 4.0), symboler från mapillary_sprite_source (MIT).'
    };
  }
}

async function signTexture(v: string, have: boolean): Promise<[THREE.Texture, THREE.Texture]> {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  let ok = false;
  if (have) {
    try {
      const img = new Image(); img.src = `./signs/${v}.svg`; await img.decode();
      const k = Math.min(120 / img.width, 120 / img.height), w = img.width * k, h = img.height * k;
      g.drawImage(img, (128 - w) / 2, (128 - h) / 2, w, h); ok = true;
    } catch { /* fall back below */ }
  }
  if (!ok) { // plain plate in the category colour
    const cat = v.split('--')[0];
    g.fillStyle = cat === 'information' ? '#1f5fbf' : cat === 'warning' ? '#f4d03f' : '#f2f2f2';
    g.fillRect(8, 30, 112, 68); g.strokeStyle = cat === 'information' ? '#fff' : '#222'; g.lineWidth = 4; g.strokeRect(12, 34, 104, 60);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  // Silhouette for the back side (alpha maps read the green channel), mirrored since the back faces the other way.
  const a = document.createElement('canvas'); a.width = a.height = 128;
  const ag = a.getContext('2d')!; ag.fillStyle = '#000'; ag.fillRect(0, 0, 128, 128);
  const src = g.getImageData(0, 0, 128, 128), dst = ag.getImageData(0, 0, 128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const al = src.data[(y * 128 + 127 - x) * 4 + 3], o = (y * 128 + x) * 4; dst.data[o] = dst.data[o + 1] = dst.data[o + 2] = al; }
  ag.putImageData(dst, 0, 0);
  return [t, new THREE.CanvasTexture(a)];
}
