// Water level in Göta älv, measured at Hisingsbron (Sjöfartsverket's gauge, open data via SMHI, CC BY 4.0),
// and a "what if" high-water scenario: everything in the square below the chosen level is shown as water.
import * as THREE from 'three';
import type { Info, Row } from './info';
import type { Terrain } from './build';
import proj4 from 'proj4';
proj4.defs('EPSG:3007', '+proj=tmerc +lat_0=0 +lon_0=12 +k=1 +x_0=150000 +y_0=0 +ellps=GRS80 +units=m +no_defs');

const URL_LEVEL = 'https://opendata-download-ocobs.smhi.se/api/version/latest/parameter/13/station/33097/period/latest-day/data.json';
const hhmm = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' });
const nf = (v: number, d = 2) => v.toLocaleString('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d });

export class WaterLevel {
  level: number | null = null;   // m in RH 2000
  time = 0;
  min24: number | null = null; max24: number | null = null;
  approved = false;
  error: string | null = null;
  onUpdate: (() => void) | null = null;
  x = 0; z = 0; // gauge position in the local frame
  constructor(origin: number[]) { const [e, n] = proj4('EPSG:4326', 'EPSG:3007', [11.9687, 57.7149]); this.x = e - origin[0]; this.z = -(n - origin[1]); }

  async refresh() {
    try {
      const r = await fetch(URL_LEVEL); if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json() as { value: { date: number; value: number; quality: string }[] };
      const v = d.value.filter(x => typeof x.value === 'number');
      if (!v.length) throw new Error('inga värden');
      const last = v[v.length - 1];
      this.level = last.value / 100; this.time = last.date; this.approved = last.quality === 'G';
      this.min24 = Math.min(...v.map(x => x.value)) / 100; this.max24 = Math.max(...v.map(x => x.value)) / 100;
      this.error = null;
    } catch (e) { this.error = (e as Error).message; }
    this.onUpdate?.();
  }

  info(): Info {
    const rows: Row[] = [];
    if (this.level != null) {
      rows.push(['Vattenstånd just nu', `${this.level >= 0 ? '+' : ''}${nf(this.level)} m`, 'measured']);
      rows.push(['Senaste dygnet', `${nf(this.min24!)} till ${nf(this.max24!)} m`, 'measured']);
      rows.push(['Mätt', `kl. ${hhmm(this.time)}`, 'measured']);
    } else rows.push(['Vattenstånd', this.error ? 'Kunde inte hämtas' : 'Hämtas…', 'measured']);
    return {
      eyebrow: 'Vatten', title: 'Göta älv vid Hisingsbron', sub: 'Vattenstånd i höjdsystemet RH 2000', prov: 'measured', rows,
      note: 'Vattenståndet mäts varje minut av Sjöfartsverkets mätstation vid Hisingsbron och publiceras som öppna data av SMHI (CC BY 4.0). ' +
        (this.approved ? '' : 'De senaste värdena är ännu inte granskade. ') +
        'Vattenytan i modellen ligger på den uppmätta nivån. Med reglaget Högvatten under Visning kan du se vad som hamnar under vatten vid en högre nivå.'
    };
  }
}

// Bathtub flood: a translucent water plane over the whole square at the chosen level. Ground and buildings
// that are higher show through it. Barriers, pumping and drainage are not modelled.
export class Flood {
  mesh: THREE.Mesh;
  level = 0; // m RH 2000, 0 = off
  constructor(half: number) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * half, 2 * half).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0x1f6fc0, emissive: 0x0b3d73, transparent: true, opacity: 0.86, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.renderOrder = 3; this.mesh.visible = false; this.mesh.userData.pick = 'flood';
  }
  set(level: number) { this.level = level; this.mesh.visible = level > 0; this.mesh.position.y = level; }

  // What ends up below the level: land area (excluding the river and canals) and buildings standing on it.
  stats(t: Terrain, grounds: number[]) {
    let cells = 0;
    for (let k = 0; k < t.h.length; k++) if (t.lc[k] !== 2 && t.h[k] < this.level) cells++;
    return { area: cells * t.step * t.step, buildings: grounds.filter(g => g < this.level).length };
  }

  info(t: Terrain, grounds: number[], now: number | null): Info {
    const s = this.stats(t, grounds);
    const ha = (s.area / 10000).toLocaleString('sv-SE', { maximumFractionDigits: 1 });
    const rows: Row[] = [
      ['Vald nivå', `+${nf(this.level, 1)} m`, 'simulated'],
      ['Mark under vatten', `cirka ${ha} hektar`, 'derived'],
      ['Byggnader som står i vattnet', `${s.buildings} av ${grounds.length}`, 'derived']
    ];
    if (now != null) rows.push(['Vattenstånd just nu', `${now >= 0 ? '+' : ''}${nf(now)} m`, 'measured']);
    return {
      eyebrow: 'Tänk om', title: `Högvatten +${nf(this.level, 1)} m`, sub: 'Vad hamnar under vatten?', prov: 'derived', rows,
      note: 'Nivån är vald med reglaget och är ett scenario, inte en prognos. Modellen visar allt i området som ligger lägre än nivån enligt Göteborgs Stads höjdmodell, ' +
        'och räknar husen vars markhöjd ligger under den. Skydd, pumpar och avrinning ingår inte, så beräkningen är förenklad. ' +
        'Vattenståndet just nu mäts vid Hisingsbron (Sjöfartsverket via SMHI).'
    };
  }
}
