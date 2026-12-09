// Air quality at Femman (roof-top station in Nordstan, "urban bakgrund"), hourly values from
// SMHI's national data host for air quality (data owner: Göteborgs Stad). Values are preliminary.
import * as THREE from 'three';
import proj4 from 'proj4';
import type { Info, Row } from './info';
proj4.defs('EPSG:3007', '+proj=tmerc +lat_0=0 +lon_0=12 +k=1 +x_0=150000 +y_0=0 +ellps=GRS80 +units=m +no_defs');

const API = 'https://datavardluft.smhi.se/52North/api/timeseries/';
// Current (2025–) time series at Femman. Older series with the same station stopped updating.
const SERIES = [
  { id: '6453', key: 'NO2', name: 'Kvävedioxid (NO₂)', who: 25 },
  { id: '6204', key: 'PM10', name: 'Partiklar PM10', who: 45 },
  { id: '6205', key: 'PM2.5', name: 'Partiklar PM2,5', who: 15 }
] as const;
const POS: [number, number] = [11.9702405, 57.7090200];
const hhmm = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' });
const nf = (v: number) => v.toLocaleString('sv-SE', { maximumFractionDigits: v < 10 ? 1 : 0 });

export class AirQuality {
  values: Record<string, { v: number; t: number; mean24: number | null } | undefined> = {};
  error: string | null = null;
  x = 0; z = 0; y = 0;
  mesh: THREE.Mesh;
  onUpdate: (() => void) | null = null;

  constructor(origin: number[], groundAt: (x: number, z: number) => number, roof: number) {
    const [e, n] = proj4('EPSG:4326', 'EPSG:3007', POS); this.x = e - origin[0]; this.z = -(n - origin[1]);
    this.y = groundAt(this.x, this.z) + roof;
    this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 6, 16), new THREE.MeshLambertMaterial({ color: 0x2aa58f, emissive: 0x0e4a40 }));
    this.mesh.position.set(this.x, this.y + 3, this.z); this.mesh.userData.pick = 'air';
  }

  async refresh() {
    const now = Date.now(), from = new Date(now - 24 * 3600e3).toISOString().slice(0, 19) + 'Z', to = new Date(now).toISOString().slice(0, 19) + 'Z';
    let ok = 0;
    for (const s of SERIES) { // one at a time: the service is slow under parallel load
      try {
        const r = await fetch(`${API}${s.id}/getData?timespan=${from}/${to}`); if (!r.ok) throw new Error('HTTP ' + r.status);
        const d = await r.json() as { values: { timestamp: number; value: number | null }[] };
        const v = d.values.filter(x => typeof x.value === 'number') as { timestamp: number; value: number }[];
        if (!v.length) continue;
        const last = v[v.length - 1];
        this.values[s.key] = { v: last.value, t: last.timestamp, mean24: v.length >= 18 ? v.reduce((a, b) => a + b.value, 0) / v.length : null };
        ok++;
      } catch (e) { this.error = (e as Error).message; }
    }
    if (ok) this.error = null;
    this.onUpdate?.();
  }

  label(): string | null {
    const n = this.values.NO2, p = this.values.PM10;
    if (!n && !p) return null;
    return `Luft: ${n ? 'NO₂ ' + nf(n.v) : ''}${n && p ? ' · ' : ''}${p ? 'PM10 ' + nf(p.v) : ''} µg/m³`;
  }

  info(): Info {
    const rows: Row[] = []; const details: Row[] = [];
    let t = 0;
    for (const s of SERIES) {
      const v = this.values[s.key];
      rows.push([s.name, v ? `${nf(v.v)} µg/m³` : (this.error ? 'Kunde inte hämtas' : 'Hämtas…'), 'measured']);
      if (v) { t = Math.max(t, v.t); if (v.mean24 != null) details.push([`${s.name}, medel senaste dygnet`, `${nf(v.mean24)} µg/m³ (WHO: ${s.who})`, 'derived']); }
    }
    if (t) rows.push(['Timvärde', `kl. ${hhmm(t)}`, 'measured']);
    return {
      eyebrow: 'Luftkvalitet', title: 'Mätstation Femman', sub: 'På taket i Nordstan, mäter stadens bakgrundsluft', prov: 'measured', rows, details,
      note: 'Göteborgs Stad mäter luften på Femmanhusets tak varje timme. Värdena kommer via SMHI:s datavärdskap för luftkvalitet och är preliminära, de granskas i efterhand. ' +
        'Halterna på gator med mycket trafik är oftast högre än här. Som jämförelse är WHO:s riktvärden för dygnsmedel 25 µg/m³ för NO₂, 45 för PM10 och 15 för PM2,5.'
    };
  }
}
