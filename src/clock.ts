// Model time. By default the model shows "now" (Swedish local time). The time slider can move it to
// another hour of today: simulated values (traffic, pedestrians) and the sun follow it, while real-time
// data (vehicle positions, measurements, radar) only exist for now and are hidden.
type Listener = () => void;
let chosen: number | null = null; // hour 0–24 in Swedish time, null = now
const listeners: Listener[] = [];

function realHour(): number {
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
  const h = +(parts.find(p => p.type === 'hour')?.value ?? 12), m = +(parts.find(p => p.type === 'minute')?.value ?? 0);
  return h + m / 60;
}

export const clock = {
  get live() { return chosen === null; },
  // Hour of day (0–24, fractional) the model shows.
  get hour() { return chosen ?? realHour(); },
  // Epoch time the model shows: today at the chosen hour.
  get ms() { return chosen === null ? Date.now() : Date.now() + (chosen - realHour()) * 3600_000; },
  set(h: number | null) {
    const v = h === null ? null : ((h % 24) + 24) % 24;
    if (v === chosen) return;
    chosen = v; listeners.forEach(f => f());
  },
  onChange(f: Listener) { listeners.push(f); }
};

export const stockholmHour = () => clock.hour;
export const hhmmOf = (h: number) => { const t = Math.round(h * 60) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

// Position of the sun over Gothenburg (57.70 N, 11.97 E), simplified astronomical formulas
// (accurate to a fraction of a degree, plenty for lighting). Azimuth in degrees from north, clockwise.
export function sunPosition(ms: number, lat = 57.70, lon = 11.97) {
  const rad = Math.PI / 180, d = ms / 86400000 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const H = (gmst * 15 + lon) * rad - ra, la = lat * rad;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
  return { alt: alt / rad, az: ((az / rad) + 360) % 360 };
}
