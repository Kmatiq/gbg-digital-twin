// Trädgårdsföreningen: SIMULATED number of visitors. There is no open count of visitors, so the number
// is estimated from the time of day, the season and the real weather (SMHI). The paths the visitors
// walk on are real (OpenStreetMap).
import type { Row } from './info';
import { hhmmOf } from './clock';

export interface ParkData { name: string; area: number; outline: number[][]; paths: number[][][]; gates: number[][] }

// Share of the busiest hour, by hour of day (the park is open from early morning to evening).
const HOUR = [0, 0, 0, 0, 0, 0, 0.02, 0.08, 0.15, 0.25, 0.4, 0.6, 0.85, 0.95, 1, 0.95, 0.85, 0.7, 0.5, 0.35, 0.2, 0.08, 0.02, 0];
// Share of a summer day, by month.
const MONTH = [0.3, 0.3, 0.4, 0.6, 0.85, 1, 1, 1, 0.8, 0.55, 0.35, 0.45];
// Visitors in the park at the same time on a fine summer afternoon (estimate).
export const PEAK = 1200;

const lerp24 = (arr: number[], h: number) => { const a = Math.floor(h) % 24, b = (a + 1) % 24, t = h - Math.floor(h); return arr[a] * (1 - t) + arr[b] * t; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Visitors { now: number; hour: number; month: number; temp: number; rain: number; tempC: number | null; rainMmH: number | null }

export function visitors(h: number, monthIdx: number, tempC: number | null, rainMmH: number | null): Visitors {
  const hour = lerp24(HOUR, h), month = MONTH[monthIdx];
  // Mild weather draws people out; cold keeps a share of them at home. Unknown weather counts as neutral.
  const temp = tempC == null ? 0.7 : clamp(0.3 + (tempC + 5) / 30 * 0.7, 0.3, 1);
  const rain = rainMmH == null ? 1 : rainMmH < 0.1 ? 1 : rainMmH < 1 ? 0.55 : 0.3;
  const now = Math.round(PEAK * hour * month * temp * rain / 10) * 10;
  return { now, hour, month, temp, rain, tempC, rainMmH };
}

const pct = (v: number) => `${Math.round(v * 100)} %`;
const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

export function parkInfo(p: ParkData, v: Visitors, h: number, live: boolean, weatherTime: string | null) {
  const rows: Row[] = [['Besökare i parken', v.now ? `cirka ${v.now.toLocaleString('sv-SE')}` : 'nästan inga', 'simulated']];
  if (v.tempC != null) rows.push(['Temperatur, SMHI', `${v.tempC.toLocaleString('sv-SE')} °C`, 'measured']);
  if (v.rainMmH != null) rows.push(['Nederbörd', v.rainMmH < 0.1 ? 'Ingen' : `${v.rainMmH.toLocaleString('sv-SE', { maximumFractionDigits: 1 })} mm/h`, 'measured']);
  rows.push(['Parkens yta', `${(p.area / 10000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} hektar`, 'measured']);
  const details: Row[] = [
    ['Tid på dygnet', `${pct(v.hour)} av den mest besökta timmen`, 'simulated'],
    ['Årstid', `${pct(v.month)} av en sommardag (${MONTHS[new Date().getMonth()]})`, 'simulated'],
    ['Temperatur', v.tempC == null ? 'Uppgift saknas, räknas som normal' : `${pct(v.temp)} av besökarna kommer`, 'simulated'],
    ['Nederbörd', v.rainMmH == null ? 'Uppgift saknas' : `${pct(v.rain)} av besökarna kommer`, 'simulated'],
    ['Gångar i parken', `${p.paths.length} delsträckor från OpenStreetMap`, 'measured']
  ];
  return {
    eyebrow: 'Park', title: p.name, sub: live ? `Just nu, kl. ${hhmmOf(h)}` : `Kl. ${hhmmOf(h)}, vald tid`, prov: 'simulated' as const, rows, details,
    note: `Det finns ingen öppen räkning av besökare, så antalet är simulerat: högst cirka ${PEAK.toLocaleString('sv-SE')} samtidigt en fin sommareftermiddag, ` +
      'justerat för tid på dygnet, årstid och vädret. Temperaturen och nederbörden är verkliga och kommer från SMHI' +
      (weatherTime ? ` (kl. ${weatherTime})` : '') + (live ? '.' : ', men gäller just nu och inte den valda tiden.') +
      ' Besökarna i modellen går på parkens verkliga gångar. Med en räknare vid entréerna skulle siffran kunna bli uppmätt.'
  };
}
