import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { LAYERS, ORDER, PROV_LABEL, PROV_TEXT, icon, type LayerKey, type Provenance } from './layers';
import { BASE, Terrain, buildGeology, buildMark, buildTunnels, type SceneData } from './build';
import { Traffic, Pedestrians, buildStops, profileNow, SIGNAL_PLAN } from './transport';
import { LiveFlow, JUNCTION, junctionInfo, pedsPerHour, barHeight } from './live';
import { buildingMask, StreetSigns } from './signs';
import { SOURCES, SIMULATED } from './sources';
import { LiveTransit, departureRows, POLL_S, clock, type Departure } from './transit';
import { TOUR, type TourCam } from './tour';
import { clock as modelTime, sunPosition, hhmmOf } from './clock';
import { loadOrtho, withOrtho } from './ortho';
import { TileManager } from './tiles';
import { WaterLevel, Flood } from './water';
import { AirQuality } from './air';
import { visitors, parkInfo, type ParkData } from './park';
import { Weather, fmtTime, fmtDay, REGION } from './weather';
import { buildingInfo, roadInfo, utilInfo, tunnelInfo, stopInfo, SIGN, nf, type BInfo, type Info, type Row } from './info';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DATA = import.meta.env.BASE_URL + 'data/';

/* ---------- Renderer, camera, controls ---------- */
const canvas = $<HTMLCanvasElement>('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// Sharp screens render at up to 1.5x; lowered further if the frame rate drops (see adaptQuality).
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(pixelRatio);
renderer.setClearColor(0xa9c4dc);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; // PCF: soft enough, much cheaper than PCFSoft
// Buildings and trees do not move: the shadow map is only redrawn when layers move or change.
renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb7cde0, 4200, 9000);
// Sky backdrop: a small vertical gradient drawn behind the scene (an opaque canvas is cheaper than a
// transparent one over a CSS background).
{
  const c = document.createElement('canvas'); c.width = 2; c.height = 256;
  const g = c.getContext('2d')!, grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#7fa6c9'); grd.addColorStop(0.45, '#a9c4dc'); grd.addColorStop(1, '#cfdce6');
  g.fillStyle = grd; g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;
}
const camera = new THREE.PerspectiveCamera(38, 1, 5, 120000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 12; controls.maxDistance = 7000;
// Not below the slab, where it is easy to get lost; the section and the side view show the ground.
controls.maxPolarAngle = Math.PI * 0.56;
controls.zoomToCursor = true; // the scroll wheel zooms towards the point under the mouse
controls.panSpeed = 1.2;
controls.autoRotateSpeed = 0.6;

const hemi = new THREE.HemisphereLight(0xdbeaf6, 0xb0b6b8, 1.6); scene.add(hemi);
// The sun stands where it really does over Gothenburg at the model time (see applySun).
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-1100, 1250, 950); scene.add(sun);
// Soft shadows from the buildings and trees give the city depth. One map covers the whole block.
// Phones get a smaller map: the shadows follow the camera, so 2048 px is still sharp close up.
sun.castShadow = true; { const s = matchMedia('(max-width: 760px)').matches ? 2048 : 4096; sun.shadow.mapSize.set(s, s); }
Object.assign(sun.shadow.camera, { left: -1100, right: 1100, top: 1100, bottom: -1100, near: 100, far: 9000 }); scene.add(sun.target);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
const grid = new THREE.GridHelper(9000, 90, 0xc3d3df, 0xb3c6d4);
(grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = 0.5; scene.add(grid);

// All layers live in `world`, whose y-scale is the vertical exaggeration.
const world = new THREE.Group(); scene.add(world);
const G = {} as Record<LayerKey, THREE.Group>;
ORDER.forEach(k => { G[k] = new THREE.Group(); G[k].name = k; world.add(G[k]); });

/* ---------- State ---------- */
const RT_ONLY: LayerKey[] = ['matning', 'vader'];
type Mode = 'on' | 'dim' | 'off';
const state = {
  vex: 1.5, vis: {} as Record<string, boolean>, focus: null as LayerKey | null, openOnly: false, labels: true, rot: false,
  sel: 'hus' as LayerKey, explode: 0, ex: 0
};
ORDER.forEach(k => state.vis[k] = true);
const mode = (k: LayerKey): Mode => {
  if (!state.vis[k] || (state.openOnly && LAYERS[k].prov === 'simulated')) return 'off';
  // Measurements and radar only exist for now, not for another chosen time of day.
  if (!modelTime.live && RT_ONLY.includes(k)) return 'off';
  // Weather is an overlay on the whole city, so focusing it does not dim the city.
  return state.focus && state.focus !== k && state.focus !== 'vader' ? 'dim' : 'on';
};

// Dim a layer: make all its materials faint and non-depth-writing.
function applyDim(grp: THREE.Object3D, dim: boolean) {
  grp.traverse(o => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      const u = mat.userData;
      if (!u.orig) u.orig = { transparent: mat.transparent, opacity: mat.opacity, depthWrite: mat.depthWrite };
      const want = dim ? { transparent: true, opacity: u.orig.opacity * 0.1, depthWrite: false } : u.orig;
      if (mat.transparent !== want.transparent) mat.needsUpdate = true;
      Object.assign(mat, want);
    }
  });
}
const dimmed: Record<string, boolean> = {};

/* ---------- Layer rail ---------- */
const EYE_ON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.8-1.3M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
const ul = $('layers'); const rows: Record<string, HTMLLIElement> = {};
ORDER.forEach(k => {
  const L = LAYERS[k], li = document.createElement('li');
  li.className = 'lay' + (L.prov === 'simulated' ? ' sim' : ''); li.style.setProperty('--c', L.c);
  li.innerHTML = `<button type="button" class="pick" aria-pressed="false" title="${L.name} (${PROV_LABEL[L.prov]})"><span class="ic">${icon(k)}</span>` +
    `<span class="tx"><span class="nm">${L.short}</span><span class="pv ${L.prov}">${PROV_LABEL[L.prov]}</span></span></button>` +
    `<button type="button" class="eye" aria-pressed="true" aria-label="Visa eller dölj ${L.name}" title="Visa eller dölj lagret">${EYE_ON}</button>`;
  ul.appendChild(li); rows[k] = li;
  li.querySelector<HTMLButtonElement>('.pick')!.onclick = () => { setFocus(k); if (mq.matches) setSheet(false); };
  li.querySelector<HTMLButtonElement>('.eye')!.onclick = () => { state.vis[k] = !state.vis[k]; if (!state.vis[k] && state.focus === k) state.focus = null; sync(); };
});
function setFocus(k: LayerKey) {
  const was = state.focus;
  state.focus = state.focus === k ? null : k;
  // The weather layer covers the region around the city: zoom out to show it, and back again.
  if (state.focus === 'vader') tween = { p: fit([REGION * 0.13, REGION * 0.15, REGION * 0.21], [0, 0, 0]), t: new THREE.Vector3(0, 0, 0) };
  else if (was === 'vader') tween = { p: fit(CAMS.over[0], CAMS.over[1]), t: new THREE.Vector3(...CAMS.over[1]) };
  if (state.focus) state.vis[k] = true;
  clearPick(); current = null; sync();
}
function sync() {
  weather?.setEmphasis(state.focus === 'vader');
  controls.maxDistance = state.focus === 'vader' ? 45000 : Math.max(7000, half * 7);
  renderer.shadowMap.needsUpdate = true;
  ORDER.forEach(k => {
    const m = mode(k);
    G[k].visible = m !== 'off';
    const dim = m === 'dim';
    if (dimmed[k] !== dim) { applyDim(G[k], dim); dimmed[k] = dim; }
    const r = rows[k];
    r.classList.toggle('focus', state.focus === k);
    r.classList.toggle('dim', dim);
    r.classList.toggle('off', !state.vis[k]);
    r.classList.toggle('blocked', state.openOnly && LAYERS[k].prov === 'simulated');
    const rt = !modelTime.live && (RT_ONLY.includes(k) || k === 'kollektiv');
    r.classList.toggle('rtonly', rt);
    r.querySelector('.pv')!.textContent = rt ? (k === 'kollektiv' ? 'Fordon visas vid Nu' : 'Visas vid Nu') : PROV_LABEL[LAYERS[k].prov];
    r.querySelector('.pick')!.setAttribute('aria-pressed', String(state.focus === k));
    const eye = r.querySelector('.eye')!; eye.setAttribute('aria-pressed', String(state.vis[k])); eye.innerHTML = state.vis[k] ? EYE_ON : EYE_OFF;
  });
  const hidden = ORDER.filter(k => mode(k) === 'off').length;
  $('layNow').textContent = state.focus ? 'I fokus: ' + LAYERS[state.focus].short : hidden ? `${hidden} lager dolda` : 'Alla lager visas';
  $('layBtn').classList.toggle('on', !!state.focus);
  renderInfo();
}

/* ---------- Compact layer menu ---------- */
// Desktop: the rail is a narrow icon strip that expands to show names. Phone: the layers sit in a
// sheet behind a single "Lager" button, so the city gets the full screen.
const CHEV = (d: string) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
function setRailOpen(open: boolean) {
  $('rail').classList.toggle('collapsed', !open);
  const b = $('railBtn'); b.setAttribute('aria-expanded', String(open));
  b.setAttribute('aria-label', open ? 'Dölj lagernamn' : 'Visa lagernamn');
  b.innerHTML = CHEV(open ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6');
  try { localStorage.setItem('railOpen2', open ? '1' : '0'); } catch { /* storage unavailable */ }
  resize();
}
function setSheet(open: boolean) {
  if (open) setSettings(false);
  document.body.classList.toggle('sheet', open);
  $('info').style.visibility = open ? 'hidden' : '';
  $('layBtn').setAttribute('aria-expanded', String(open));
  $('railBtn').innerHTML = CHEV('M6 6l12 12M18 6L6 18'); $('railBtn').setAttribute('aria-label', 'Stäng');
  resize();
}
$('layBtn').onclick = () => setSheet(!document.body.classList.contains('sheet'));
$('railBtn').onclick = () => mq.matches ? setSheet(false) : setRailOpen($('rail').classList.contains('collapsed'));

/* ---------- Settings ---------- */
$<HTMLInputElement>('explode').oninput = e => { const v = +(e.target as HTMLInputElement).value; state.explode = v / 100; $('exO').textContent = v + ' %'; };
$<HTMLInputElement>('vex').oninput = e => { state.vex = +(e.target as HTMLInputElement).value / 10; $('vexO').textContent = state.vex.toLocaleString('sv-SE') + ' ×'; };
$<HTMLInputElement>('flood').oninput = e => {
  const v = +(e.target as HTMLInputElement).value / 10; if (!flood) return;
  flood.set(v); $('floodO').textContent = v ? '+' + v.toLocaleString('sv-SE', { minimumFractionDigits: 1 }) + ' m' : 'av';
  if (v) showInfo(floodCard(), 'mark', true); else if (current?.eyebrow === 'Tänk om') showInfo(null);
};
const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e5);
renderer.clippingPlanes = [clipPlane];
let half = 750;
$<HTMLInputElement>('cut').oninput = e => {
  const v = +(e.target as HTMLInputElement).value / 100;
  clipPlane.constant = v === 0 ? 1e5 : half + 5 - v * (2 * half + 10);
  $('cutO').textContent = v === 0 ? 'Av' : Math.round(v * 100) + ' %';
};
function toggle(id: string, key: 'openOnly' | 'labels' | 'rot', fn?: () => void) {
  const b = $(id); b.onclick = () => { state[key] = !state[key]; b.setAttribute('aria-pressed', String(state[key])); b.querySelector('.sv')!.textContent = state[key] ? 'På' : 'Av'; fn?.(); };
}
toggle('tLbl', 'labels');
toggle('tRot', 'rot', () => { controls.autoRotate = state.rot; });
const mq = window.matchMedia('(max-width:760px)');
function setSettings(open: boolean) {
  if (open && document.body.classList.contains('sheet')) setSheet(false);
  $('settings').hidden = !open; $('setBtn').setAttribute('aria-expanded', String(open));
  $('info').style.visibility = open ? 'hidden' : '';
}
$('setBtn').onclick = () => setSettings($('settings').hidden);
$('srcBtn').onclick = () => openSources(-1);
$('srcBtn2').onclick = () => openSources(-1);
$('setClose').onclick = () => setSettings(false);

// Setters shared by the settings card, the legend and the guided demo.
function setSlider(id: string, v: number) { const el = $<HTMLInputElement>(id); el.value = String(Math.round(v * 100)); el.dispatchEvent(new Event('input')); }
const setExplode = (v: number) => setSlider('explode', v);
const setCut = (v: number) => setSlider('cut', v);
function setOpenOnly(v: boolean, doSync = true) {
  state.openOnly = v;
  const b = $('tOpen'); b.setAttribute('aria-pressed', String(v)); b.querySelector('.sv')!.textContent = v ? 'På' : 'Av';
  const lb = $('legSim'); lb.setAttribute('aria-pressed', String(v)); lb.textContent = v ? 'Visa simulerat' : 'Dölj simulerat';
  document.body.classList.toggle('open-only', v);
  if (v && state.focus && LAYERS[state.focus].prov === 'simulated') state.focus = null;
  if (doSync) sync();
}
$('tOpen').onclick = () => setOpenOnly(!state.openOnly);
$('legSim').onclick = () => setOpenOnly(!state.openOnly);

/* ---------- Nothing sticks out of the slab ---------- */
// Streets, pipes and tunnels in the source data continue past the edge of the area; cut them at the edge.
function clipToSlab() {
  const e = half + 0.5;
  const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), e), new THREE.Plane(new THREE.Vector3(-1, 0, 0), e),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), e), new THREE.Plane(new THREE.Vector3(0, 0, -1), e)];
  ORDER.filter(k => k !== 'vader').forEach(k => G[k].traverse(o => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) { mat.clippingPlanes = planes; }
  }));
}

/* ---------- Simulated objects look different ---------- */
// Simulated pipes and tunnels are drawn "dashed": diagonal screen-space stripes are cut out of them. The same dashed look marks simulated values in the interface.
function markSimulated() {
  const pr = renderer.getPixelRatio(), P = (9 * pr).toFixed(1), D = (3.5 * pr).toFixed(1);
  // Cars and pedestrians are amber instead (stripes on small moving objects look noisy).
  ORDER.filter(k => LAYERS[k].prov === 'simulated' && k !== 'trafik').forEach(k => {
    const dash = true;
    G[k].traverse(o => {
      const mesh = o as THREE.Mesh; if (!mesh.isMesh || !mesh.material) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (mat.userData.sim) continue; mat.userData.sim = true;
        mat.onBeforeCompile = sh => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
  { float s = mod(gl_FragCoord.x - gl_FragCoord.y, ${P}); ${dash ? `if (s < ${D}) discard;` : `if (s < ${D}) gl_FragColor.rgb *= 0.45;`} }`);
        };
        mat.customProgramCacheKey = () => dash ? 'sim-dash' : 'sim-tint';
        mat.needsUpdate = true;
      }
    });
  });
}

/* ---------- Guided demo ---------- */
let tourStep: number | null = null;
// The demo plays by itself; each step stays long enough to read its text. Pause, next and previous work at any time.
let tourAuto = true, tourT = 0;
const stepDur = (i: number) => 7 + TOUR[i].text.length / 20;
function startTour() {
  tourAuto = true; stopDay(); modelTime.set(null);
  setSettings(false); setSheet(false); clearPick(); controls.autoRotate = false;
  document.body.classList.add('touring'); goStep(0);
}
function goStep(i: number) {
  tourStep = i; tourT = 0; const st = TOUR[i];
  current = null; srcView = null; infoMin = false; clearPick();
  setExplode(st.explode); setCut(st.cut); setOpenOnly(st.openOnly, false);
  if (st.focus) state.vis[st.focus] = true;
  state.focus = st.focus;
  sync(); // renders the card, so the free area is known before the camera is fitted
  tween = tourCam(st.cam, st.explode);
}
function toggleAuto() {
  if (tourStep === null) return;
  if (!tourAuto && tourStep === TOUR.length - 1) { tourAuto = true; goStep(0); return; }
  tourAuto = !tourAuto; renderInfo();
}
// Advance the demo and show the time left in the current step as a filling bar.
let tourLast = 0;
function tourTick() {
  // Wall-clock time, so a slow phone does not stretch the steps.
  const now = performance.now(), dt = Math.min(0.5, (now - tourLast) / 1000); tourLast = now;
  if (tourStep === null) return;
  const bar = $('info').querySelector<HTMLElement>('.tdots i.on');
  if (tourAuto && !current && srcView === null && !document.hidden) tourT += dt;
  const dur = stepDur(tourStep);
  if (bar) bar.style.setProperty('--p', tourAuto ? String(Math.min(1, tourT / dur)) : '1');
  if (tourAuto && tourT >= dur) {
    if (tourStep < TOUR.length - 1) goStep(tourStep + 1);
    else { tourAuto = false; renderInfo(); }
  }
}
function endTour() {
  tourStep = null; document.body.classList.remove('touring');
  current = null; srcView = null; state.focus = null;
  setCut(0); setOpenOnly(false, false); setExplode(0.5); sync();
  tween = camFor('over', 0.5);
}
function tourCam(c: TourCam, ex: number) {
  if (c === 'low') return fitView([1250, 620, 1650], ex, TOUR[tourStep ?? 0].id === 'sim' ? 0.72 : 1);
  if (c === 'cut') return fitView([800, 470, 1900], ex, 0.8);
  if (c === 'live') { const t = [JUNCTION.x + 60, 5, JUNCTION.z - 330]; return { p: fit([t[0] + 430, 560, t[2] + 600], t), t: new THREE.Vector3(...t) }; }
  return camFor(CAMS[c] ? c : 'over', ex);
}
let maxDepth = 0;
function tourFacts(id: string): Row[] {
  const nfi = (v: number) => v.toLocaleString('sv-SE');
  const simLayers = ORDER.filter(k => LAYERS[k].prov === 'simulated');
  switch (id) {
    case 'city': return [['Byggnader', nfi(sd.stats.buildings), 'measured'], ['Träd', nfi(sd.stats.trees), 'measured'], ['Hållplatser', String(sd.stops.length), 'measured']];
    case 'layers': return [['Lager som bygger på öppna data', `${ORDER.length - simLayers.length} av ${ORDER.length}`, 'measured'], ['Simulerade lager', String(simLayers.length), 'simulated']];
    case 'under': {
      if (!maxDepth) for (let x = -half; x <= half; x += 30) for (let z = -half; z <= half; z += 30) maxDepth = Math.max(maxDepth, geo.depthAt(x, z));
      return [['Djup till berg', `0–${Math.round(maxDepth)} meter`, 'measured'], ['Jordart', 'Mest lera, fyllning i ytan', 'measured'], ['Tunnlarnas djup', 'Uppskattat', 'simulated']];
    }
    case 'sim': return [['Ledningar', 'VA, fjärrvärme, el och fiber', 'simulated'], ['Gatorna de följer', 'OpenStreetMap', 'measured']];
    case 'open': return [['Dolda lager', simLayers.map(k => LAYERS[k].short).join(', '), 'simulated']];
    case 'live': return transit?.fetched
      ? [['Spårvagnar och bussar i området', String(transit.list.length), 'measured'], ['Senast uppdaterat', `kl. ${clock(transit.fetched, true)}`, 'measured']]
      : [['Spårvagnar och bussar', 'Hämtas från Västtrafik …', 'measured']];
    // Phone: two open and two simulated numbers, so the card leaves room for the intersection.
    case 'kp': return junction().rows.filter(r => mq.matches ? /^(Fordon|Spårvagnsavg|Bussavg|Gående)/.test(r[0]) : !/linjer$/.test(r[0]));
    case 'park': { if (!park) return []; const v = visitorsNow(); const o = weather?.state.obs ?? {};
      return [['Besökare i parken', v.now ? `cirka ${nfi(v.now)}` : 'nästan inga', 'simulated'], ...(o.temp ? [['Temperatur, SMHI', `${o.temp.v.toLocaleString('sv-SE')} °C`, 'measured'] as Row] : []), ['Gångar', `${park.paths.length} delsträckor, OpenStreetMap`, 'measured']]; }
    case 'sources': return [['Öppna datakällor', String(SOURCES.length), 'measured'], ['Utgivare', String(new Set(SOURCES.map(s => s.owner.split(',')[0])).size), 'measured'], ['Simulerade delar', String(SIMULATED.length), 'simulated']];
  }
  return [];
}
// Re-render the demo card when live numbers for the current step change.
function tourRefresh(id: string) { if (tourStep !== null && TOUR[tourStep].id === id && !current && srcView === null) renderInfo(); }
$('demoBtn').onclick = () => tourStep === null ? startTour() : endTour();
window.addEventListener('keydown', e => {
  if (tourStep === null || (e.target as HTMLElement).tagName === 'INPUT') return;
  if (e.key === 'ArrowRight' && tourStep < TOUR.length - 1) goStep(tourStep + 1);
  else if (e.key === 'ArrowLeft' && tourStep > 0) goStep(tourStep - 1);
  else if (e.key === 'Escape') endTour();
});

/* ---------- Camera presets ---------- */
const CAMS: Record<string, [number[], number[]]> = {
  over: [[1250, 1150, 1650], [0, -20, 0]],
  side: [[0, 60, 2700], [0, -30, 0]],
  top: [[0, 2700, 30], [0, 0, 0]],
  kp: [[JUNCTION.x + 230, 250, JUNCTION.z + 300], [JUNCTION.x, 5, JUNCTION.z]]
};
// Street-level presets: portrait screens need the camera further away.
const fit = (p: number[], t: number[]) => {
  const f = Math.max(1, 1.05 / Math.max(0.3, camera.aspect));
  return new THREE.Vector3(t[0] + (p[0] - t[0]) * f, t[1] + (p[1] - t[1]) * f, t[2] + (p[2] - t[2]) * f);
};
let tween: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;

// Free screen area between the panels, in pixels: [left, top, right, bottom].
function freeRect(): [number, number, number, number] {
  const w = window.innerWidth, h = window.innerHeight, info = $('info');
  const infoOn = info.style.visibility !== 'hidden' && info.offsetHeight > 0;
  if (mq.matches) {
    const top = $('top').getBoundingClientRect().bottom + 6;
    const bottom = Math.min(infoOn ? info.getBoundingClientRect().top : h, $('layBtn').getBoundingClientRect().top) - 6;
    return [6, top, w - 6, bottom];
  }
  return [$('rail').getBoundingClientRect().right + 14, 70, infoOn ? info.getBoundingClientRect().left - 14 : w - 14, h - 52];
}
// Camera position that fits the whole block model (at a given explode) into the free area,
// looking from direction `dir`. Binary search on the distance with a scratch camera.
const fitCam = new THREE.PerspectiveCamera(); const fv = new THREE.Vector3();
function fitView(dir: number[], ex: number, zoom = 1, margin = 45) {
  const d = new THREE.Vector3(...dir).normalize();
  const yTop = (95 + LAYERS.hus.off * ex) * state.vex, yBot = (BASE + LAYERS.berg.off * ex) * state.vex;
  const t = new THREE.Vector3(0, (yTop + yBot) / 2, 0);
  fitCam.copy(camera); fitCam.near = 10; fitCam.updateProjectionMatrix();
  const [x0, y0, x1, y1] = freeRect(), w = window.innerWidth, h = window.innerHeight, m = half + margin;
  const ok = (dist: number) => {
    fitCam.position.copy(t).addScaledVector(d, dist); fitCam.lookAt(t); fitCam.updateMatrixWorld();
    for (const sx of [-m, m]) for (const sz of [-m, m]) for (const y of [yTop, yBot]) {
      fv.set(sx, y, sz).project(fitCam);
      const px = (fv.x * 0.5 + 0.5) * w, py = (-fv.y * 0.5 + 0.5) * h;
      if (fv.z > 1 || px < x0 || px > x1 || py < y0 || py > y1) return false;
    }
    return true;
  };
  let lo = 200, hi = 40000;
  for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
  return { p: t.clone().addScaledVector(d, hi * zoom), t };
}
const camFor = (k: string, ex = state.explode) => {
  const c = CAMS[k]; if (k === 'kp' || k === 'tf') return { p: fit(c[0], c[1]), t: new THREE.Vector3(...c[1]) };
  // From the side a 3 km slab is a thin strip: zoom in on the middle so the soil and rock layers read.
  return fitView([c[0][0] - c[1][0], c[0][1] - c[1][1], c[0][2] - c[1][2]], ex, k === 'side' ? Math.min(1, 1000 / half) : 1);
};
document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach(b => b.onclick = () => {
  const near = b.dataset.cam === 'kp' || b.dataset.cam === 'tf';
  if (!CAMS[b.dataset.cam!]) return;
  tween = camFor(b.dataset.cam!, near ? 0 : state.explode);
  // Street-level view: pull the layers together so streets, cars and buildings line up.
  if (near) { const ex = $<HTMLInputElement>('explode'); ex.value = '0'; ex.dispatchEvent(new Event('input')); }
  if (near && sd) { if (state.focus && !['trafik', 'vagar', 'matning'].includes(state.focus)) { state.focus = null; sync(); } clearPick(); showInfo(b.dataset.cam === 'kp' ? junction() : parkCard(), null); }
  if (mq.matches) setSettings(false);
});
controls.addEventListener('start', () => { tween = null; document.body.classList.add('moved'); });
setTimeout(() => document.body.classList.add('moved'), 20000); // the mouse hint fades after a while

// Keep the model centred in the free area between the panels.
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  if (mq.matches) {
    $('rail').style.top = '';
    const btn = h - $('layBtn').getBoundingClientRect().top, info = $('info').getBoundingClientRect();
    const bottom = btn + (info.height && $('info').style.visibility !== 'hidden' ? info.height + 8 : 0);
    camera.setViewOffset(w, h, 0, Math.round((bottom - 52) / 2), w, h);
  } else {
    $('rail').style.top = ($('top').querySelector('.brand')!.getBoundingClientRect().bottom + 8) + 'px';
    const railW = $('rail').getBoundingClientRect().width + 12, infoW = $('info').getBoundingClientRect().width + 12;
    camera.setViewOffset(w, h, Math.round((infoW - railW) / 2), 0, w, h);
  }
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
mq.addEventListener('change', () => { setSheet(false); setRailOpen(!$('rail').classList.contains('collapsed')); });
resize();
// Desktop: the layer list starts open so the layer names and their provenance are visible at once.
{ let open = true; try { open = localStorage.getItem('railOpen2') !== '0'; } catch { /* storage unavailable */ } setRailOpen(open); }
{ const v = camFor('over', 0.5); camera.position.copy(v.p); controls.target.copy(v.t); }
new ResizeObserver(resize).observe($('info'));

/* ---------- Navigation buttons: zoom, compass, overview ---------- */
// Keep the point the camera orbits around over the model, so it cannot drift away into the dark.
function clampTarget() {
  const t = controls.target, lim = half + 250, y0 = -700, y1 = 500;
  const cx = Math.max(-lim, Math.min(lim, t.x)), cz = Math.max(-lim, Math.min(lim, t.z)), cy = Math.max(y0, Math.min(y1, t.y));
  if (cx !== t.x || cy !== t.y || cz !== t.z) { camera.position.x += cx - t.x; camera.position.y += cy - t.y; camera.position.z += cz - t.z; t.set(cx, cy, cz); }
}
function zoomBy(f: number) {
  repivot();
  const off = camera.position.clone().sub(controls.target);
  const d = Math.max(controls.minDistance, Math.min(controls.maxDistance, off.length() * f));
  tween = { p: controls.target.clone().add(off.setLength(d)), t: controls.target.clone() };
}
// Turn the view so north is up, keeping distance and tilt.
function faceNorth() {
  const off = camera.position.clone().sub(controls.target), d = off.length(), pol = controls.getPolarAngle();
  tween = { p: controls.target.clone().add(new THREE.Vector3(0, Math.cos(pol) * d, Math.sin(pol) * d)), t: controls.target.clone() };
}
const compassEl = $('compassN');
$('zIn').onclick = () => zoomBy(0.6);
$('zOut').onclick = () => zoomBy(1.6);
$('nBtn').onclick = faceNorth;
$('homeBtn').onclick = () => { tween = camFor('over'); };

/* ---------- Labels with zoom levels ---------- */
// lv 0: overview, 1: block (streets, places, stops), 2: close-up (buildings)
const labelHost = $('labels');
interface Label { t: string; x: number; y: number; z: number; g: LayerKey; k: string; lv: number; el: HTMLDivElement; side?: boolean; prio: number; w?: number; h?: number }
const LABELS: Label[] = [];
const PRIO: Record<string, number> = { Centralstationen: 0, Nordstan: 0, Trädgårdsföreningen: 0, Kungsportsplatsen: 0, 'Göta älv': 1 };
function addLabel(l: Omit<Label, 'el' | 'prio' | 'lv'> & { prio?: number; lv?: number }) {
  const el = document.createElement('div'); el.className = 'lbl ' + l.k; el.textContent = l.t; labelHost.appendChild(el);
  const lv = l.lv ?? 0;
  LABELS.push({ ...l, lv, el, prio: l.prio ?? PRIO[l.t] ?? (lv === 0 ? 2 : 2 + lv) });
}
const SIGNS: { k: LayerKey; x: number; y: number; z: number; el: HTMLButtonElement; w?: number; h?: number }[] = [];
const LV_DIST = [Infinity, 1300, 520]; // max camera distance (m) at which a level is shown
// Street names and addresses crowd the view at block level: show them only closer in.
const KIND_DIST: Record<string, number> = { street: 850, addr: 230 };

/* ---------- Picking and info card ---------- */
// Buildings: one overview mesh per tile (always loaded) and detail meshes in the loaded tiles.
// bTiles[k] lists the buildings of tile k in mesh order, for picking in either mesh.
let bInfo: BInfo[] = []; let bTiles: number[][] = []; const loMeshes = new Map<number, THREE.Mesh>();
let tiles: TileManager | null = null; let orthoTex: THREE.Texture | null = null;
let weather: Weather | null = null;
let air: AirQuality | null = null;
let wl: WaterLevel | null = null, flood: Flood | null = null, riverMesh: THREE.Mesh | null = null;
const floodCard = () => flood!.info(terrain, bInfo.map(b => b.ground), wl?.level ?? null);
// Number on top of each traffic measurement bar (vehicles per hour, Trafikverket).
function refreshFlowLabels() {
  for (let i = LABELS.length - 1; i >= 0; i--) if (LABELS[i].k === 'flow') { LABELS[i].el.remove(); LABELS.splice(i, 1); }
  for (const f of live!.sites) addLabel({ t: `${f.flow.toLocaleString('sv-SE')} fordon/h${f.tunnel ? ' i tunneln' : ''}`, x: f.x, y: f.y + barHeight(f.flow) + 3, z: f.z, g: 'matning', k: 'flow', lv: 1, prio: 2 });
  LABELS.sort((a, b) => a.prio - b.prio);
}
// Ferries outside the square: a marker at the edge of the plate, towards where the boat is.
function refreshBoatLabels() {
  for (let i = LABELS.length - 1; i >= 0; i--) if (LABELS[i].k === 'boat') { LABELS[i].el.remove(); LABELS.splice(i, 1); }
  for (const b of transit!.boatsOut) {
    if (b.dist > 4000) continue;
    const d = b.dist < 950 ? `${Math.round(b.dist / 50) * 50} m` : `${(b.dist / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} km`;
    addLabel({ t: `⛴ Båt ${b.line}${b.dir ? ' mot ' + b.dir : ''} · ${d} utanför`, x: b.x, y: 4, z: b.z, g: 'kollektiv', k: 'boat', lv: 0, prio: 3 });
  }
  LABELS.sort((a, b) => a.prio - b.prio);
}
function refreshWeatherLabels() {
  for (let i = LABELS.length - 1; i >= 0; i--) if (LABELS[i].g === 'vader') { LABELS[i].el.remove(); LABELS.splice(i, 1); }
  for (const l of weather!.stationLabels) addLabel({ t: l.t, x: l.x, y: l.y, z: l.z, g: 'vader', k: l.k, prio: l.k === 'ring' ? 6 : 1 });
  LABELS.sort((a, b) => a.prio - b.prio);
}
let terrain: Terrain; let geo: ReturnType<typeof buildGeology>; let sd: SceneData; let traffic: Traffic | null = null; let live: LiveFlow | null = null;
let peds: Pedestrians | null = null; let park: ParkData | null = null; let parkPeds: Pedestrians | null = null; let parkC = { x: 0, z: 0 }; let transit: LiveTransit | null = null; let msigns: StreetSigns | null = null; let kpDeps: Departure[] | null = null;
let highlight: THREE.Object3D | null = null;
const marker = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 12), new THREE.MeshBasicMaterial({ color: 0x4fd1c5, depthTest: false }));
marker.renderOrder = 10; marker.visible = false; scene.add(marker);

const findIdx = <T,>(arr: T[], f: number, start: (t: T) => number) => { let lo = 0, hi = arr.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (start(arr[mid]) <= f) lo = mid; else hi = mid - 1; } return lo; };
const SOIL: Record<string, string> = { 'Postglacial lera': 'Postglacial lera', Fyllning: 'Fyllning', Urberg: 'Berg i dagen', Vatten: 'Vatten' };
const LC_NAME = ['Hårdgjord yta', 'Park eller grönyta', 'Vatten', 'Järnvägsområde', 'Torg'];

function highlightTris(mesh: THREE.Mesh, start: number, count: number) {
  const src = mesh.geometry; const idx = src.getIndex()!; const pos = src.getAttribute('position'); const p: number[] = [];
  for (let t = start * 3; t < (start + count) * 3; t++) { const v = idx.getX(t); p.push(pos.getX(v), pos.getY(v), pos.getZ(v)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
  const h = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x4fd1c5, emissive: 0x0f5a54, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.parent!.add(h); return h;
}

const nsCache = new Map<string, string>();
function nearestStreetName(x: number, z: number): string {
  const key = Math.round(x) + ',' + Math.round(z); const hit = nsCache.get(key); if (hit !== undefined) return hit;
  let best = '', bd = 90;
  for (const st of sd.streets) { if (!st.n) continue; for (let i = 1; i < st.pts.length; i++) {
    const a = st.pts[i - 1], b = st.pts[i], dx = b[0] - a[0], dz = b[2] - a[2], L = dx * dx + dz * dz;
    const t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / L)) : 0;
    const d = Math.hypot(a[0] + t * dx - x, a[2] + t * dz - z); if (d < bd) { bd = d; best = st.n; } } }
  nsCache.set(key, best); return best;
}
function infoFor(hit: THREE.Intersection, layer: LayerKey, peek = false): Info | null {
  const o = hit.object; const kind = o.userData.pick as string | undefined;
  const p = G[layer].worldToLocal(hit.point.clone()); const id = hit.instanceId ?? -1;
  const lo = o.userData.lo as number | undefined, tile = tiles?.tileOf(o);
  if ((lo !== undefined || tile?.bMesh === o) && hit.faceIndex != null) {
    const list = bTiles[lo ?? tile!.k], f = hit.faceIndex;
    const b = bInfo[list[findIdx(list, f, i => lo !== undefined ? bInfo[i].loStart : bInfo[i].triStart)]];
    if (!peek) highlight = lo !== undefined ? highlightTris(o as THREE.Mesh, b.loStart, b.loCount) : highlightTris(o as THREE.Mesh, b.triStart, b.triCount);
    const bi = buildingInfo(b);
    // Unnamed buildings without an address: name them after the nearest street instead of just "Byggnad".
    if (!b.name && !b.addr) { const st = nearestStreetName(b.x, b.z); if (st) { bi.sub = bi.title; bi.title = `Byggnad vid ${st}`; } }
    return bi;
  }
  if (tile && tile.rMesh === o && hit.faceIndex != null) {
    const r = tile.roads[findIdx(tile.roads, hit.faceIndex, x => x[0])];
    const drivable = !['pedestrian', 'footway', 'cycleway', 'path', 'steps', 'square'].includes(r[2]);
    const flow = traffic && mode('trafik') !== 'off' && drivable ? traffic.flowFor(['trunk', 'primary', 'secondary', 'tertiary'].some(h => r[2].startsWith(h)), !!r[5]) : null;
    return roadInfo(r, flow);
  }
  const ground = terrain.at(p.x, p.z);
  switch (kind) {
    case 'radar': case 'rain': {
      if (state.focus !== 'vader') return null; // the faint radar map around the city is only tappable in focus
      const w = weather!.state;
      return { title: 'Nederbörd enligt radar', sub: w.radarTime ? `${w.radarHistoric ? 'Arkiverad radarbild ' + fmtDay(Date.parse(w.radarTime)) : 'Radarbild'} kl. ${fmtTime(Date.parse(w.radarTime))}` : undefined, prov: 'measured',
        rows: [['Över staden', w.radarMmH == null ? 'Uppgift saknas' : w.radarMmH < 0.1 ? 'Ingen nederbörd' : `cirka ${w.radarMmH.toLocaleString('sv-SE', { maximumFractionDigits: 1 })} mm/h`, 'derived'], ['Upplösning', '2 × 2 km', 'measured']],
        note: 'SMHI:s sammanställda radarbild för Sverige. Nederbördens intensitet är beräknad ur radarns reflektivitet och kan avvika från uppmätt nederbörd på marken.' };
    }
    case 'station': {
      const s = o.userData.station; const ob = s.obs || {}; const rows: Info['rows'] = [];
      if (ob.temp) rows.push(['Temperatur', `${ob.temp.v.toLocaleString('sv-SE')} °C`, 'measured']);
      if (ob.wind) rows.push(['Vind', `${ob.wind.v.toLocaleString('sv-SE')} m/s${ob.windDir ? ' från ' + compass(ob.windDir.v) : ''}`, 'measured']);
      if (ob.precip) rows.push(['Nederbörd senaste timmen', `${ob.precip.v.toLocaleString('sv-SE')} mm`, 'measured']);
      return { title: s.name, sub: `SMHI:s väderstation, ${(s.dist / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} km från området`, prov: 'measured', rows,
        note: ob.temp ? `Senaste observation kl. ${fmtTime(ob.temp.t)}. Källa: SMHI, CC BY 4.0.` : 'Källa: SMHI.' };
    }
    case 'snow': {
      const s = o.userData.station;
      return { title: s.name, sub: `Snödjupsmätning, ${(s.dist / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 0 })} km från området`, prov: 'measured',
        rows: [['Snödjup', `${s.snow} cm`, 'measured'], ['Mätt', s.snowTime ? `${fmtDay(s.snowTime)} kl. ${fmtTime(s.snowTime)}` : 'okänt', 'measured']],
        note: 'Snödjup mäts manuellt en gång per dygn vid SMHI:s stationer. Värdet gäller platsen för stationen, inte hela området. Källa: SMHI, CC BY 4.0.' };
    }
    case 'stop': return peek ? stopInfo(o.userData.items[id]) : stopCard(o.userData.items[id]);
    case 'visitor': return parkCard();
    case 'signal': {
      const g = (o.userData.traffic as Traffic).signalInfo(id);
      const ASP = { green: 'Grönt', yellow: 'Gult', red: 'Rött' };
      return { title: 'Trafiksignal', sub: g.street ? `${g.street}, in mot Kungsportsplatsen` : 'Vid Kungsportsplatsen', prov: 'simulated',
        rows: [['Visar nu', `${ASP[g.aspect]}, byter om ${g.next} s`, 'simulated'], ['Omloppstid', `${2 * (SIGNAL_PLAN.green + SIGNAL_PLAN.yellow + SIGNAL_PLAN.allRed)} s`, 'simulated'], ['Grön tid per riktning', `${SIGNAL_PLAN.green} s`, 'simulated']],
        note: `Signalerna är simulerade, både läge och faser. OpenStreetMap har inga trafiksignaler i korsningen och signalernas faser är inte öppna data. Här visas ${g.count} signaler med ett fast tidsprogram i två riktningar, och de simulerade bilarna stannar vid rött. Med stadens signaldata skulle läge och faser kunna bli verkliga.` };
    }
    case 'ped': return { title: 'Gående', sub: 'Vid Kungsportsplatsen', prov: 'simulated', rows: [['Gående genom korsningen', `cirka ${pedsPerHour().toLocaleString('sv-SE')} per timme`, 'simulated']],
      note: 'De gående är simulerade. Antalet följer en typisk dygnsprofil för innerstaden, eftersom det inte finns öppna räkningar av gående i korsningen. De går längs de verkliga gatorna.' };
    case 'msign': return msigns!.info(o.userData.items[id]);
    case 'vehicle': return transit!.info(o.userData.items[id]);
    case 'flow': return live!.info(o.userData.items[id]);
    case 'junction': return junction();
    case 'car': {
      const c = (o.userData.traffic as Traffic).carInfo(id);
      return { title: 'Personbil', sub: c.street ? 'På ' + c.street : undefined, prov: 'simulated', rows: [['Hastighet', `cirka ${c.kmh} km/h`, 'simulated'], ['Hastighetsgräns', `${c.limit} km/h`, 'measured']],
        note: 'Fordonet är simulerat. Gatan, körriktningen och hastighetsgränsen är verkliga och kommer från OpenStreetMap. Antalet fordon följer en typisk dygnsprofil.' };
    }
    case 'util': return utilInfo(o.userData.items[id]);
    case 'tunnel': return tunnelInfo(o.userData.item, o.userData.length, ground - p.y);
    case 'tree': {
      const t = o.userData.items[id] as number[];
      return { title: t[3] ? 'Barrträd' : 'Lövträd', prov: 'measured', rows: [['Läge', 'Inmätt', 'measured'], ['Markhöjd', `+${nf(t[1])} m ö.h.`, 'measured'], ['Storlek i modellen', 'Schablon', 'simulated']],
        note: 'Trädets läge kommer från Göteborgs Stads baskarta. Trädets storlek i modellen är en schablon.' };
    }
    case 'lamp': return { title: 'Belysningsstolpe', prov: 'measured', rows: [['Läge', 'Inmätt', 'measured'], ['Höjd i modellen', 'Schablon 7 m', 'simulated']], note: 'Stolpens läge kommer från Göteborgs Stads baskarta.' };
    case 'sign': {
      const s = o.userData.items[id]; return { title: SIGN[s[3]] ?? 'Skylt', prov: 'measured', rows: [['Läge', 'OpenStreetMap', 'measured']], note: 'Signaler och vägmärken som är registrerade i OpenStreetMap. Alla vägmärken i området är inte registrerade.' };
    }
    case 'air': return air ? air.info() : null;
    case 'flood': if (flood && flood.level > 0) return floodCard(); return null;
    case 'water': case 'ground': {
      const lc = terrain.lc[Math.round((p.z + half) / terrain.step) * terrain.n + Math.round((p.x + half) / terrain.step)];
      if (kind === 'water' || lc === 2) {
        let best = '', bd = 140; for (const w of sd.waters) for (const q of w.pts) { const dd = Math.hypot(q[0] - p.x, q[1] - p.z); if (dd < bd) { bd = dd; best = w.n; } }
        if (wl && best === 'Göta älv') return wl.info();
        return { title: best || 'Vatten', sub: 'Vattenyta', prov: 'derived', rows: [['Yta', 'Beräknad ur höjdmodellen', 'derived']], note: 'Vattenytan är beräknad ur höjdmodellen och kontrollerad mot SGU:s karta. Namnet kommer från OpenStreetMap.' };
      }
      return { title: LC_NAME[lc] ?? 'Mark', prov: 'measured', rows: [['Markhöjd', `+${nf(ground)} m ö.h.`, 'measured'], ['Djup till berg', `cirka ${Math.round(geo.depthAt(p.x, p.z))} meter`, 'measured']],
        note: 'Markhöjden kommer från Göteborgs Stads höjdmodell 2022, som bygger på laserskanning. Marktypen kommer från OpenStreetMap och jorddjupet från SGU.' };
    }
    case 'soil': {
      const soil = geo.soilAt(p.x, p.z); const depth = geo.depthAt(p.x, p.z);
      return { title: 'Jordlager', sub: soil ? 'I ytan: ' + (SOIL[soil] ?? soil) : undefined, prov: 'measured',
        rows: [['Djup till berg', `cirka ${Math.round(depth)} meter`, 'measured'], ['Jordart i ytan', soil ? (SOIL[soil] ?? soil) : 'okänd', 'measured']],
        details: [['Bergytan', `${nf(geo.bedrockAt(p.x, p.z))} m ö.h.`, 'derived']],
        note: 'Uppgifterna kommer från SGU:s jorddjupsmodell och jordartskarta 1:25 000. Under markytan består jordlagret här främst av lera.' };
    }
    case 'rock': {
      return { title: 'Berggrund', sub: sd.sgu.rock.join(', '), prov: 'derived',
        rows: [['Bergytan här', `${nf(geo.bedrockAt(p.x, p.z))} m ö.h.`, 'derived'], ['Bergart', sd.sgu.rock[0] ?? '?', 'measured']],
        details: [['Enhet', sd.sgu.rockUnit ?? '', 'measured']],
        note: 'Bergytan är beräknad som markhöjd minus jorddjup enligt SGU. Bergarten kommer från SGU:s berggrundskarta 1:50 000.' };
    }
  }
  return null;
}

// Info card: shows what the user tapped, otherwise the focused layer, otherwise an introduction.
let current: Info | null = null; let currentLayer: LayerKey | null = null; let srcView: number | null = null; /* -1: list of sources */ let infoMin = window.matchMedia('(max-width:760px)').matches;
const row = (r: Info['rows'][number]) => `<dt>${r[0]}</dt><dd>${r[1]}</dd>${r[2] ? `<i class="dot ${r[2]}" title="${PROV_LABEL[r[2] as Provenance]}: ${PROV_TEXT[r[2] as Provenance]}"></i>` : '<i></i>'}`;
const provTag = (p: Provenance) => `<span class="prov ${p}">${PROV_LABEL[p]}</span>`;
// When a card mixes open and simulated values, say how many of each instead of one label.
const MIX_WORD: Record<Provenance, string> = { measured: 'från öppna data', derived: 'beräknade', simulated: 'simulerade' };
function mixTag(rows: Row[]): string | null {
  const c: Partial<Record<Provenance, number>> = {}; let n = 0;
  for (const r of rows) if (r[2]) { c[r[2]] = (c[r[2]] ?? 0) + 1; n++; }
  const ks = (['measured', 'derived', 'simulated'] as Provenance[]).filter(k => c[k]);
  return ks.length < 2 ? null : ks.map(k => `<span class="prov ${k}">${c[k]} av ${n} ${MIX_WORD[k]}</span>`).join('');
}
function renderInfo() {
  const el = $('info'); let html = '';
  const ICON_X = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ICON_MIN = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${infoMin ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg>`;
  const head = (eyebrow: string, title: string, sub: string | undefined, prov: Provenance | null, close: string, tag?: string | null) =>
    `<div class="card-head"><div class="eyebrow">${eyebrow}</div><div class="actions">` +
    `<button type="button" class="ib collapse" data-act="min" aria-label="${infoMin ? 'Visa kortet' : 'Minimera kortet'}">${ICON_MIN}</button>` +
    (close ? `<button type="button" class="ib" data-act="${close}" aria-label="Stäng">${ICON_X}</button>` : '') + `</div></div>` +
    `<div class="ttl"><h3>${title}</h3>${sub ? `<div class="sub">${sub}</div>` : ''}${tag ? `<div class="pt mix">${tag}</div>` : prov ? `<div class="pt">${provTag(prov)}</div>` : ''}</div>`;
  if (srcView !== null) html = sourcesHtml(head);
  else if (current) {
    const i = current;
    html = head(i.eyebrow ?? (currentLayer ? LAYERS[currentLayer].name : 'Uppgifter'), i.title, i.sub, i.prov, 'close', mixTag(i.rows)) +
      `<div class="body"><dl>${i.rows.map(row).join('')}</dl>` +
      (i.details?.length || i.note ? `<button type="button" class="more" aria-expanded="false">Visa detaljer</button><div class="det" hidden>` +
        (i.details?.length ? `<dl>${i.details.map(row).join('')}</dl>` : '') + (i.note ? `<div class="src">${i.note}</div>` : '') + '</div>' : '') + '</div>';
  } else if (tourStep !== null && sd) {
    const i = tourStep, st = TOUR[i], n = TOUR.length, facts = tourFacts(st.id);
    html = head(`Demo ${i + 1} av ${n}`, st.title, undefined, null, 'tourEnd', st.id === 'kp' || st.id === 'park' ? mixTag(facts) : null) +
      `<div class="body"><p class="ttext">${st.text}</p>` + (facts.length ? `<dl>${facts.map(row).join('')}</dl>` : '') +
      (st.id === 'sources' ? `<button type="button" class="more" data-src="-1">Visa alla ${SOURCES.length} datakällor</button>` : '') +
      `<div class="tfoot"><div class="tdots" aria-hidden="true">${TOUR.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'done' : ''}"></i>`).join('')}</div>` +
      `<div class="tnav"><button type="button" class="prev" data-tour="${i - 1}"${i === 0 ? ' disabled' : ''} aria-label="Föregående">‹</button>` +
      `<button type="button" class="play" data-tour="auto">${tourAuto && i + 1 < n ? '❚❚ Pausa' : '▶ Spela upp'}</button>` +
      `<button type="button" class="next" data-tour="${i + 1 < n ? i + 1 : 'end'}">${i + 1 < n ? 'Nästa ›' : 'Avsluta'}</button></div></div></div>`;
  } else if (state.focus) {
    const L = LAYERS[state.focus];
    html = head('Lager i fokus', L.name, undefined, L.prov, 'unfocus') +
      `<div class="body">${state.focus === 'vader' ? weatherSummary() : ''}<p>${L.text}</p>` +
      (L.chips ? '<div class="chips">' + L.chips.map(c => `<span class="chip" style="--c:${c[0]}"><i></i>${c[1]}</span>`).join('') + '</div>' : '') +
      `<div class="src"><b>Källa:</b> ${L.src}</div><div class="src">${state.focus === 'vader' ? 'Välj lagret igen för att återgå till överblicken.' : 'Övriga lager är nedtonade. Välj lagret igen för att visa alla lager.'}</div></div>`;
  } else {
    html = head('Om modellen', 'Centrala Göteborg i 3D', undefined, null, '') +
      `<div class="body"><p>Modellen bygger på öppna data från Göteborgs Stad, SGU och OpenStreetMap. Välj ett lager för att framhäva det, eller tryck på en byggnad, gata eller hållplats för att få mer information.</p>` +
      `<div class="legend"><span><i class="dot measured"></i>${PROV_LABEL.measured}: ${PROV_TEXT.measured.toLowerCase()}</span>` +
      `<span><i class="dot derived"></i>${PROV_LABEL.derived}: ${PROV_TEXT.derived.toLowerCase()}</span>` +
      `<span><i class="dot simulated"></i>${PROV_LABEL.simulated}: ${PROV_TEXT.simulated.toLowerCase()}</span></div>` +
      `<button type="button" class="more" data-src="-1">Visa alla ${SOURCES.length} datakällor</button></div>`;
  }
  el.innerHTML = html;
  el.classList.toggle('min', infoMin);
  el.querySelectorAll<HTMLButtonElement>('[data-act]').forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === 'close') { clearPick(); showInfo(null); }
    if (a === 'unfocus') { state.focus = null; sync(); }
    if (a === 'min') { infoMin = !infoMin; renderInfo(); }
    if (a === 'srcclose') { srcView = null; renderInfo(); }
    if (a === 'tourEnd') endTour();
  });
  el.querySelectorAll<HTMLButtonElement>('[data-tour]').forEach(b => b.onclick = () => b.dataset.tour === 'end' ? endTour() : b.dataset.tour === 'auto' ? toggleAuto() : goStep(+b.dataset.tour!));
  el.querySelectorAll<HTMLButtonElement>('[data-src]').forEach(b => b.onclick = () => openSources(+b.dataset.src!));
  const more = el.querySelector<HTMLButtonElement>('.more');
  if (more && el.querySelector('.det')) more.onclick = () => { const d = el.querySelector<HTMLElement>('.det')!; d.hidden = !d.hidden; more.setAttribute('aria-expanded', String(!d.hidden)); more.textContent = d.hidden ? 'Visa detaljer' : 'Dölj detaljer'; };
  resize();
}
// "Datakällor": a list of all sources, then one source at a time with previous/next.
function openSources(i: number) { srcView = i; infoMin = false; setSettings(false); setSheet(false); renderInfo(); $('info').scrollTop = 0; }
function liveStatus(key?: string): string | null {
  const t = key === 'weather' ? weather?.state.fetched : key === 'flow' ? live?.fetched : key === 'transit' ? transit?.fetched : null;
  if (key === 'signs') return msigns ? (msigns.error ? 'Kunde inte hämtas just nu' : `${msigns.signs.length} vägmärken inlästa`) : null;
  return t ? `kl. ${fmtTime(t)}` : null;
}
function sourcesHtml(head: (e: string, t: string, s: string | undefined, p: Provenance | null, c: string) => string): string {
  const ext = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  const a = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text} ${ext}</a>`;
  if (srcView === -1) {
    return head('Datakällor', 'Öppna data i modellen', `${SOURCES.length} källor från ${new Set(SOURCES.map(s => s.owner.split(',')[0])).size} utgivare. Tryck på en källa för att läsa mer.`, null, 'srcclose') +
      '<div class="body"><ol class="srcs">' + SOURCES.map((s, i) =>
        `<li><button type="button" data-src="${i}"><i class="dot ${s.prov}"></i><span><b>${s.name}</b><small>${s.owner}${s.live ? ' · <em>realtid</em>' : ''}</small></span><span class="chev">›</span></button></li>`).join('') + '</ol>' +
      '<h4 class="srch">Inte öppna data, därför simulerat</h4><ul class="sims">' + SIMULATED.map(([n, t]) => `<li><i class="dot simulated"></i><span><b>${n}</b><small>${t}</small></span></li>`).join('') + '</ul></div>';
  }
  const i = srcView!, s = SOURCES[i], st = s.live ? liveStatus(s.status) : null;
  const rows: [string, string][] = [['Används till', s.use], ['Visas i lager', s.layers], ['Hämtning', s.fetch], ['Licens', a(s.licence[1], s.licence[0])]];
  if (st) rows.push(['Senast hämtad', st]);
  return head(`Datakälla ${i + 1} av ${SOURCES.length}`, s.name, s.owner, s.prov, 'srcclose') +
    `<div class="body"><dl class="srcdl">${rows.map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>` +
    (s.note ? `<div class="src">${s.note}</div>` : '') +
    `<div class="srclinks">${a(s.url, 'Öppna källan')}${s.more ? a(s.more[1], s.more[0]) : ''}</div>` +
    `<div class="srcnav"><button type="button" data-src="${(i + SOURCES.length - 1) % SOURCES.length}">‹ Föregående</button>` +
    `<button type="button" data-src="-1">Alla källor</button><button type="button" data-src="${(i + 1) % SOURCES.length}">Nästa ›</button></div></div>`;
}

// Live weather summary for the info card.
function weatherSummary(): string {
  if (!weather) return '';
  const w = weather.state; if (!w.fetched) return '<p>Hämtar väderdata från SMHI …</p>';
  const o = w.obs; const rows: Info['rows'] = [];
  const at = (t?: number) => t ? ` <span class="tm">kl. ${fmtTime(t)}</span>` : '';
  if (o.temp) rows.push(['Temperatur', `${o.temp.v.toLocaleString('sv-SE')} °C${at(o.temp.t)}`, 'measured']);
  if (o.wind) rows.push(['Vind', `${o.wind.v.toLocaleString('sv-SE')} m/s${o.windDir ? ' från ' + compass(o.windDir.v) : ''}${at(o.wind.t)}`, 'measured']);
  if (o.precip) rows.push(['Nederbörd senaste timmen', `${o.precip.v.toLocaleString('sv-SE')} mm${at(o.precip.t)}`, 'measured']);
  rows.push(['Nederbörd enligt radar', w.radarMmH == null ? 'Uppgift saknas' : w.radarMmH < 0.1 ? 'Ingen nederbörd över staden' : `cirka ${w.radarMmH.toLocaleString('sv-SE', { maximumFractionDigits: 1 })} mm/h`, 'derived']);
  const snow = w.snow.slice(0, 3).map(s => `${s.name} ${s.snow} cm`).join(', ');
  if (w.snow.length) rows.push(['Snödjup', `${snow}${w.snow[0].snowTime ? ` <span class="tm">${fmtDay(w.snow[0].snowTime)}</span>` : ''}`, 'measured']);
  const rt = w.radarTime ? Date.parse(w.radarTime) : 0;
  return (w.radarHistoric ? `<div class="warn">Arkiverad radarbild från ${fmtDay(rt)} kl. ${fmtTime(rt)}. Radarn, temperaturen, vinden och nederbörden gäller den tidpunkten och inte aktuellt väder. Snödjupet är aktuellt.</div>` : '') +
    `<dl>${rows.map(row).join('')}</dl>` +
    `<div class="src">Radarbild ${rt ? (w.radarHistoric ? fmtDay(rt) + ' ' : '') + 'kl. ' + fmtTime(rt) : 'med okänd tid'}. Observationer från Göteborg A. Uppdateras automatiskt var femte minut.${w.error ? ' Vissa uppgifter kunde inte hämtas (' + w.error + ').' : ''}</div>`;
}
const compass = (deg: number) => ['nord', 'nordost', 'ost', 'sydost', 'syd', 'sydväst', 'väst', 'nordväst'][Math.round(deg / 45) % 8];

function showInfo(info: Info | null, layer: LayerKey | null = null, keepMin = false) { if (info && !keepMin) srcView = null; if (!info && current?.eyebrow === 'Korsning') jDismissed = true; if (!info && current?.eyebrow === 'Park') pDismissed = true; current = info; currentLayer = layer; if (info && !keepMin) infoMin = false; renderInfo(); }
function clearPick() {
  if (highlight) { (highlight as THREE.Mesh).geometry?.dispose(); highlight.removeFromParent(); highlight = null; }
  marker.visible = false;
}

const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let down: [number, number] | null = null;
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
// What is under a screen point. Only layers that are fully on (not dimmed) count. A small ring of
// offsets makes thin objects (pipes, signs, cars) easy to hit; off-centre rays only count for small objects.
const SMALL = ['air', 'util', 'sign', 'lamp', 'car', 'ped', 'visitor', 'signal', 'stop', 'tree', 'tunnel', 'flow', 'vehicle', 'msign'];
function pickAt(cx: number, cy: number, peek: boolean, ring = 20): { info: Info; layer: LayerKey; point: THREE.Vector3 } | null {
  const r = canvas.getBoundingClientRect();
  const active = ORDER.filter(k => mode(k) === 'on').map(k => G[k]);
  const OFFS = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [14, 14], [-14, 14], [14, -14], [-14, -14], [20, 0], [-20, 0], [0, 20], [0, -20]].filter(([x, y]) => Math.hypot(x, y) <= ring);
  for (const [ox, oy] of OFFS) {
    ndc.set(((cx + ox - r.left) / r.width) * 2 - 1, -((cy + oy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(active, true)
      .filter(h => clipPlane.distanceToPoint(h.point) >= 0 && !(h.object as THREE.Line).isLine && h.object !== highlight && h.object.visible);
    for (const h of hits) {
      if ((ox || oy) && !SMALL.includes(h.object.userData.pick)) continue;
      let o: THREE.Object3D | null = h.object; while (o && !ORDER.includes(o.name as LayerKey)) o = o.parent;
      if (!o) continue;
      const info = infoFor(h, o.name as LayerKey, peek);
      if (info) return { info, layer: o.name as LayerKey, point: h.point.clone() };
      if (!(ox || oy)) break;
    }
  }
  return null;
}
canvas.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || !sd) { down = null; return; }
  down = null;
  clearPick(); hideTip();
  const p = pickAt(e.clientX, e.clientY, false);
  if (!p) { showInfo(null); return; }
  if (!highlight) { marker.position.copy(p.point); marker.visible = true; }
  showInfo(p.info, p.layer);
});

/* ---------- Mouse: hover tooltip, pointer cursor, double-click to fly ---------- */
const tip = document.createElement('div'); tip.id = 'tip'; document.body.appendChild(tip);
let hoverAt: [number, number] | null = null, hoverT = 0, dragging = false;
function hideTip() { tip.style.display = 'none'; canvas.style.cursor = ''; }
canvas.addEventListener('pointerdown', () => { dragging = true; hideTip(); });
window.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !dragging) { hoverAt = [e.clientX, e.clientY]; hoverT = 0; } });
canvas.addEventListener('pointerleave', () => { hoverAt = null; hideTip(); });
function hoverTick(dt: number) {
  // Only once the mouse has rested for a moment and the camera is still: raycasting is not free.
  hoverT += dt;
  if (!hoverAt || !sd || hoverT < 0.16 || tween) return;
  const [x, y] = hoverAt; hoverAt = null;
  const p = pickAt(x, y, true, 0);
  if (!p) { hideTip(); return; }
  canvas.style.cursor = 'pointer';
  tip.innerHTML = `<b>${p.info.title}</b>${p.info.sub ? `<span>${p.info.sub}</span>` : ''}${provTag(p.info.prov)}`;
  tip.style.display = 'flex';
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.transform = `translate(${Math.min(x + 16, window.innerWidth - w - 8)}px,${Math.max(8, y - h - 12)}px)`;
}
// Double-click: fly to the point, closer if far away.
canvas.addEventListener('dblclick', e => {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(ORDER.filter(k => mode(k) === 'on').map(k => G[k]), true).find(h => clipPlane.distanceToPoint(h.point) >= 0 && !(h.object as THREE.Line).isLine);
  if (!hit) return;
  const off = camera.position.clone().sub(controls.target), d = Math.max(30, Math.min(off.length() * 0.55, 700));
  tween = { p: hit.point.clone().add(off.setLength(d)), t: hit.point.clone() };
});

/* ---------- Camera pivot on the surface ---------- */
// OrbitControls rotates, pans and zooms around controls.target. Left alone, that point drifts into the air
// or under the ground, so close up rotation swings wildly, panning runs too fast and zoom stalls. Before
// each gesture the point is moved onto the first surface along the line of sight, which leaves the view
// unchanged. For the wheel it goes to the depth of whatever is under the cursor, so zoom slows down as it
// approaches that.
// Only the ground and the simple building blocks count: testing every tree, lamp and kerb took about 0.3 s
// per gesture and made zooming stutter. The ground is found by stepping along the ray over the height model.
const pivotRay = new THREE.Raycaster(), invMark = new THREE.Matrix4();
function surfaceDist(dir: THREE.Vector3): number | null {
  let best: number | null = null;
  if (G.hus.visible && loMeshes.size) {
    pivotRay.set(camera.position, dir); pivotRay.far = 20000;
    const hit = pivotRay.intersectObjects([...loMeshes.values()], false).find(h => clipPlane.distanceToPoint(h.point) >= 0);
    if (hit) best = hit.distance;
  }
  if (terrain && G.mark.visible) {
    invMark.copy(G.mark.matrixWorld).invert();
    const o = camera.position.clone().applyMatrix4(invMark), e = camera.position.clone().addScaledVector(dir, 1).applyMatrix4(invMark);
    const v = e.sub(o), lim = half + 50, maxT = best ?? 20000;
    const above = (t: number) => { const x = o.x + v.x * t, z = o.z + v.z * t; return Math.abs(x) > lim || Math.abs(z) > lim || o.y + v.y * t > terrain.at(x, z); };
    let t0 = 0;
    for (let t = 1; t < maxT; t += Math.max(1, t * 0.01)) {
      if (!above(t)) { let a = t0, b = t; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (above(m)) a = m; else b = m; } best = b; break; }
      t0 = t;
    }
  }
  return best;
}
let wheelAt: [number, number] | null = null, lastPivot = 0;
canvas.addEventListener('wheel', e => { wheelAt = [e.clientX, e.clientY]; }, { capture: true, passive: true });
function repivot() {
  const now = performance.now(), wheel = wheelAt; wheelAt = null;
  if (wheel && now - lastPivot < 150) return; // a wheel burst: once per notch group is enough
  lastPivot = now;
  const fwd = controls.target.clone().sub(camera.position), d0 = fwd.length(); fwd.normalize();
  let d: number | null;
  if (wheel) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((wheel[0] - r.left) / r.width) * 2 - 1, -((wheel[1] - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    const dc = surfaceDist(ray.ray.direction.clone());
    d = dc === null ? null : dc * Math.max(0.2, ray.ray.direction.dot(fwd)); // depth of the cursor point along the view
  } else d = surfaceDist(fwd);
  if (d === null && fwd.y < -0.05 && terrain) { // nothing hit, for example a gap in the tiles: use the ground level
    const tl = G.mark.worldToLocal(controls.target.clone());
    const gy = G.mark.localToWorld(new THREE.Vector3(tl.x, terrain.at(tl.x, tl.z), tl.z)).y;
    d = (camera.position.y - gy) / -fwd.y;
  }
  if (d === null) return;
  // Only ever move the pivot closer. Looking towards the horizon the line of sight meets the ground
  // kilometres away; a pivot there made zoom steps huge and unloaded the detail tiles.
  if (d >= d0) return;
  d = Math.max(controls.minDistance, d);
  controls.target.copy(camera.position).addScaledVector(fwd, d);
}
controls.addEventListener('start', repivot);

// Phones: twisting two fingers turns the map, as in map apps (OrbitControls only pans and zooms with two).
const touches = new Map<number, [number, number]>(); let twist: number | null = null;
canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { touches.set(e.pointerId, [e.clientX, e.clientY]); twist = null; } });
canvas.addEventListener('pointermove', e => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size !== 2) { twist = null; return; }
  const [a, b] = [...touches.values()], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (twist !== null) {
    let da = ang - twist; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    if (Math.abs(da) < 0.3) { const off = camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), da); camera.position.copy(controls.target).add(off); }
  }
  twist = ang;
});
for (const ev of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(ev, e => { touches.delete(e.pointerId); twist = null; });

/* ---------- Kungsportsplatsen intersection ---------- */
// Simulated visitors in Trädgårdsföreningen, from the model time and the real weather (SMHI).
function visitorsNow() {
  const o = weather?.state.obs ?? {};
  const rain = o.precip?.v ?? weather?.state.radarMmH ?? null;
  return visitors(modelTime.hour, new Date(modelTime.ms).getMonth(), o.temp?.v ?? null, rain);
}
// One figure per four visitors, drawn a bit larger than life so they are visible from above.
const visitorCount = () => Math.max(0, Math.min(240, Math.round(visitorsNow().now / 4)));
function parkCard(): Info {
  const o = weather?.state.obs ?? {};
  return parkInfo(park!, visitorsNow(), modelTime.hour, modelTime.live, o.temp ? fmtTime(o.temp.t) : null);
}
const junction = () => {
  const j = { ...junctionInfo(sd, traffic && mode('trafik') !== 'off' ? traffic : null, live, kpDeps, transit), eyebrow: 'Korsning' };
  if (traffic?.arms.length && mode('trafik') !== 'off') j.rows.splice(1, 0, ['Trafiksignaler', `${traffic.arms.length} st, fast program`, 'simulated']);
  return j;
};

// Stop card: lines from OSM at once, then real-time departures from Västtrafik when they arrive.
function stopCard(s: SceneData['stops'][number]): Info {
  const base = stopInfo(s);
  const card: Info = { ...base, rows: [...base.rows, ['Avgångar', 'Hämtas från Västtrafik …', 'measured']] };
  transit?.departures(s.name).then(deps => {
    if (current !== card) return;
    const rows = departureRows(deps);
    showInfo({ ...base, sub: `${base.sub}, avgångar i realtid`, rows: rows.length ? rows : [['Avgångar', 'Inga avgångar den närmaste timmen', 'measured']],
      details: base.rows, note: `Avgångar i realtid från Västtrafik, hämtade kl. ${new Date().toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })}. Tiden räknas från Västtrafiks beräknade avgångstid när den finns, annars från tidtabellen. Linjerna under Detaljer kommer från OpenStreetMap. Källa: Västtrafik och OpenStreetMap (ODbL).` }, 'kollektiv', true);
  }).catch(() => { if (current === card) showInfo({ ...base, rows: [...base.rows, ['Avgångar', 'Kunde inte hämtas just nu', 'measured']] }, 'kollektiv', true); });
  return card;
}
function junctionRing() {
  const m = new THREE.Mesh(new THREE.RingGeometry(JUNCTION.r - 2.5, JUNCTION.r, 72), new THREE.MeshBasicMaterial({ color: 0x4fd1c5, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(JUNCTION.x, terrain.at(JUNCTION.x, JUNCTION.z) + 1.2, JUNCTION.z);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(JUNCTION.r - 2.5, 72), new THREE.MeshBasicMaterial({ color: 0x4fd1c5, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2; disc.position.copy(m.position); disc.userData.pick = 'junction'; m.userData.pick = 'junction';
  const g = new THREE.Group(); g.add(m, disc); return g;
}
// Close to the intersection the panel with numbers opens by itself, and closes again when zooming out.
// If the user closes it, it stays closed until the camera has left the intersection.
let autoJ = false, jDismissed = false, jTick = 0, jRefresh = 0, autoP = false, pDismissed = false;
function checkJunction(dt: number) {
  if (!sd || tourStep !== null) return;
  jTick += dt; jRefresh += dt;
  if (jTick < 0.5) return; jTick = 0;
  const t = controls.target, d = camera.position.distanceTo(t);
  const near = d < 600 && Math.hypot(t.x - JUNCTION.x, t.z - JUNCTION.z) < 220 && state.focus !== 'vader';
  const open = current?.eyebrow === 'Korsning';
  if (!near) {
    if (autoJ && open) showInfo(null); autoJ = false; jDismissed = false;
    // Zoomed in on Trädgårdsföreningen: the same kind of panel with the simulated visitors.
    const nearP = !!park && d < 650 && Math.hypot(t.x - parkC.x, t.z - parkC.z) < 200 && state.focus !== 'vader';
    const openP = current?.eyebrow === 'Park';
    if (!nearP) { if (autoP && openP) showInfo(null); autoP = false; pDismissed = false; return; }
    if (!current && !pDismissed) { showInfo(parkCard(), null, true); autoP = true; }
    return;
  }
  if (!current && !jDismissed) { showInfo(junction(), null, true); autoJ = true; jRefresh = 0; }
  else if (open && jRefresh > 5 && !$('info').querySelector('.det:not([hidden])')) { jRefresh = 0; showInfo(junction(), null, true); }
}

/* ---------- Load data ---------- */
async function load() {
  const gltf = new GLTFLoader();
  const [scn, tbuf, bjson, loglb] = await Promise.all([
    fetch(DATA + 'scene.json').then(r => r.json()) as Promise<SceneData>,
    fetch(DATA + 'terrain.bin').then(r => r.arrayBuffer()),
    fetch(DATA + 'buildings.json').then(r => r.json()),
    gltf.loadAsync(DATA + 'buildings_lo.glb')
  ]);
  // The aerial photo is a progressive enhancement: the model works without it.
  // Phones get the half-size photo: a quarter of the download and of the GPU memory.
  const orthoP = loadOrtho(DATA + (mq.matches || renderer.capabilities.maxTextureSize < 4096 ? 'ortho_2k.jpg' : 'ortho.jpg')).catch(() => null);
  park = await fetch(DATA + 'park.json').then(r => r.json()).catch(() => null);
  sd = scn;
  terrain = new Terrain(tbuf, sd.terrain.n, sd.terrain.step);
  half = terrain.half;
  // The shadow map and zoom range follow the size of the area.
  controls.maxDistance = Math.max(7000, half * 7);

  // Overview buildings: flat blocks with the right footprint and height, one mesh per tile.
  const loMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const loEdge = new THREE.LineBasicMaterial({ color: 0x3e4e5a, transparent: true, opacity: 0.3 });
  loglb.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) loMeshes.set(Number(m.name.split('_')[1]), m); });
  for (const [k, m] of loMeshes) {
    m.removeFromParent(); m.material = loMat; m.userData = { lo: k }; m.castShadow = m.receiveShadow = true; G.hus.add(m);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), loEdge); m.add(e);
  }
  bInfo = (bjson.rows as unknown[][]).map(r => Object.fromEntries((bjson.fields as string[]).map((f, i) => [f, r[i]])) as unknown as BInfo);
  bTiles = Array.from({ length: sd.tiles.n ** 2 }, () => []); bInfo.forEach((b, i) => bTiles[b.tile].push(i));

  G.mark.add(buildMark(terrain));
  // Göta älv at the measured water level (Hisingsbron), plus the high-water what-if plane.
  G.mark.traverse(o => { if ((o as THREE.Mesh).isMesh && o.userData.pick === 'water') riverMesh = o as THREE.Mesh; });
  flood = new Flood(half); G.mark.add(flood.mesh);
  wl = new WaterLevel(sd.origin);
  wl.onUpdate = () => {
    if (wl!.level != null && riverMesh) riverMesh.position.y = Math.max(-0.3, wl!.level) - 0.05;
    for (let i = LABELS.length - 1; i >= 0; i--) if (LABELS[i].k === 'water') { LABELS[i].el.remove(); LABELS.splice(i, 1); }
    if (wl!.level != null) { addLabel({ t: `Vattenstånd ${wl!.level >= 0 ? '+' : ''}${wl!.level.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`, x: wl!.x, y: 3, z: wl!.z, g: 'mark', k: 'water', lv: 0, prio: 3 }); LABELS.sort((a, b) => a.prio - b.prio); }
    if (current?.title === 'Göta älv vid Hisingsbron') showInfo(wl!.info(), 'mark', true);
  };
  wl.refresh(); setInterval(() => { if (!document.hidden) wl!.refresh(); }, 5 * 60 * 1000);
  orthoP.then(tex => {
    if (!tex) return;
    orthoTex = tex;
    withOrtho(loMat, tex, half, 1.25);
    G.mark.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.pick === 'ground' && (m.material as THREE.Material).side === THREE.FrontSide) withOrtho(m.material as THREE.MeshLambertMaterial, tex, half, 1.25); });
    renderer.shadowMap.needsUpdate = true;
  });
  // Shadows: buildings and trees cast, the ground, streets and buildings receive.
  G.mark.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.receiveShadow = true; });
  // Detail tiles near the camera (see tiles.ts).
  tiles = new TileManager({ url: DATA + 'tiles/', size: sd.tiles.size, n: sd.tiles.n, half, terrain, small: mq.matches || renderer.capabilities.maxTextureSize < 4096,
    groups: { hus: G.hus, vagar: G.vagar, mark: G.mark, ledn: G.ledn }, lo: loMeshes, overview: () => orthoTex });
  tiles.onChange = () => {
    markSimulated(); clipToSlab();
    for (const k of ['hus', 'vagar', 'mark', 'ledn'] as LayerKey[]) if (dimmed[k]) { dimmed[k] = false; applyDim(G[k], true); dimmed[k] = true; }
    renderer.shadowMap.needsUpdate = true;
  };
  G.tunnlar.add(buildTunnels(sd));
  geo = buildGeology(sd, terrain);
  G.jord.add(geo.jord); G.berg.add(geo.berg);
  G.kollektiv.add(buildStops(sd));
  traffic = new Traffic(sd);
  traffic.setupSignals(JUNCTION.x, JUNCTION.z, 75);
  G.trafik.add(traffic.group);
  peds = new Pedestrians(Pedestrians.streetSegs(sd, JUNCTION.x, JUNCTION.z, 230), 180, pedCount());
  G.trafik.add(peds.group);
  // Simulated visitors on the real footpaths of Trädgårdsföreningen.
  if (park) {
    const o = park.outline; parkC = { x: o.reduce((a, p) => a + p[0], 0) / o.length, z: o.reduce((a, p) => a + p[1], 0) / o.length };
    CAMS.tf = [[parkC.x + 260, 270, parkC.z + 330], [parkC.x, 5, parkC.z]];
    parkPeds = new Pedestrians(Pedestrians.pathSegs(park.paths, (x, z) => terrain.at(x, z)), 240, visitorCount(), 'visitor', [0xffc978, 0xffe0b0, 0xf0a860, 0xffd08a], 1.6);
    G.trafik.add(parkPeds.group);
  }
  // Live traffic measurements (Trafikverket) are their own layer, so they can be hidden without the streets.
  live = new LiveFlow(sd, terrain);
  G.matning.add(live.group); G.vagar.add(junctionRing());
  live.onUpdate = () => { refreshFlowLabels(); if (dimmed.matning) { dimmed.matning = false; applyDim(G.matning, true); dimmed.matning = true; } if (current?.eyebrow === 'Korsning') showInfo(junction(), null, true); };
  live.refresh();
  setInterval(() => { if (!document.hidden) live!.refresh(); }, 2 * 60 * 1000);
  // Traffic signs recognised in street-level images (Mapillary).
  // They load the first time the camera comes close enough to see them (see frame()).
  msigns = new StreetSigns(sd, terrain, buildingMask([...loMeshes.values()].map(m => m.geometry), half));
  G.vagar.add(msigns.group);
  // Västtrafik: vehicle positions (kollektiv layer) and departures at Kungsportsplatsen.
  transit = new LiveTransit(sd, terrain);
  G.kollektiv.add(transit.group);
  const poll = () => { if (!document.hidden && G.kollektiv.visible) transit!.refresh().then(() => { refreshBoatLabels(); tourRefresh('live'); }); };
  poll(); setInterval(poll, POLL_S * 1000);
  const kp = () => { if (!document.hidden) transit!.departures(JUNCTION.name).then(d => { kpDeps = d; if (current?.eyebrow === 'Korsning') showInfo(junction(), null, true); tourRefresh('kp'); }).catch(() => {}); };
  kp(); setInterval(kp, 60 * 1000);
  weather = new Weather(sd.origin, half);
  G.vader.add(weather.group);
  weather.onUpdate = () => { refreshWeatherLabels(); parkPeds?.setCount(visitorCount()); if (current?.eyebrow === 'Park') showInfo(parkCard(), null, true); if (dimmed.vader) { dimmed.vader = false; applyDim(G.vader, true); dimmed.vader = true; } if (state.focus === 'vader' && !current) renderInfo(); };
  weather.refresh();
  // Air quality at Femman, on the roof of the building it sits on.
  {
    air = new AirQuality(sd.origin, (x, z) => terrain.at(x, z), 0);
    // Highest roof within 30 m: the station sits on the roof of Femmanhuset.
    { const rc = new THREE.Raycaster(new THREE.Vector3(air.x, 500, air.z), new THREE.Vector3(0, -1, 0));
      G.hus.updateWorldMatrix(true, true); const inv = G.hus.matrixWorld.clone().invert();
      rc.ray.applyMatrix4(G.hus.matrixWorld); const h = rc.intersectObjects([...loMeshes.values()])[0];
      if (h) air.y = h.point.applyMatrix4(inv).y; }
    air.mesh.position.y = air.y + 3;
    G.hus.add(air.mesh);
    air.onUpdate = () => {
      for (let i = LABELS.length - 1; i >= 0; i--) if (LABELS[i].k === 'air') { LABELS[i].el.remove(); LABELS.splice(i, 1); }
      const t = air!.label(); if (t) { addLabel({ t, x: air!.x, y: air!.y + 10, z: air!.z, g: 'hus', k: 'air', lv: 0, prio: 3 }); LABELS.sort((a, b) => a.prio - b.prio); }
      if (current?.eyebrow === 'Luftkvalitet') showInfo(air!.info(), 'hus', true);
    };
    air.refresh(); setInterval(() => { if (!document.hidden) air!.refresh(); }, 15 * 60 * 1000);
  }
  setInterval(() => { if (!document.hidden) weather!.refresh(); }, 5 * 60 * 1000);

  sd.labels.forEach(l => addLabel({ ...l, g: l.g as LayerKey }));
  // Layer signs at the south-west corner of each slab, outside the city. Tapping one focuses the layer.
  const g0 = terrain.at(-half, half), r0 = geo.bedrockAt(-half, half);
  const signY: Partial<Record<LayerKey, number>> = { hus: g0 + 12, vagar: g0 + 1, mark: g0 - 1.5, ledn: g0 - 1.6, tunnlar: g0 - 14, jord: (g0 - 3 + r0) / 2, berg: (r0 + BASE) / 2 };
  for (const [k, y] of Object.entries(signY) as [LayerKey, number][]) {
    const L = LAYERS[k]; const el = document.createElement('button');
    el.type = 'button'; el.className = 'lsign' + (L.prov === 'simulated' ? ' sim' : ''); el.style.setProperty('--c', L.c);
    el.innerHTML = `<i></i><span>${L.name}<small>${PROV_LABEL[L.prov]}</small></span>`;
    el.setAttribute('aria-label', `Fokusera på lagret ${L.name}`);
    el.onclick = () => setFocus(k);
    labelHost.appendChild(el);
    SIGNS.push({ k, x: -half - 6, y, z: half + 6, el });
  }
  LABELS.sort((a, b) => a.prio - b.prio);

  $('sB').textContent = String(sd.stats.buildings);
  $('sC').textContent = String(traffic.active);
  $('sH').textContent = String(sd.stops.length);
  const h = sd.stats.heights;
  $('foot').innerHTML = `<b>Om datan.</b> Området omfattar 5 × 5 kilometer i koordinatsystemet SWEREF 99 12 00. Utzoomat visas husen som enkla block med rätt form och höjd; närmare laddas detaljerna (takformer, träd, gatumöbler, skarpt flygfoto) ruta för ruta. Av byggnaderna har ${h.baskarta} en höjd som är beräknad ur uppmätta tak, ${h.osmHeight ?? 0} har en höjd angiven i OpenStreetMap och ${h.osmLevels} har en höjd som är uppskattad ur antalet våningar. För ${(h.nearby ?? 0) + h.fallback} byggnader saknas uppgift; de visas i grått, ${h.nearby ? `${h.nearby} med en höjd uppskattad ur uppmätta hus i närheten och ${h.fallback} med en schablonhöjd` : 'med en schablonhöjd'}. ` +
    `Biltrafiken är simulerad och motsvarar <span id="footShare">${Math.round(profileNow() * 100)}</span> procent av trafiken under rusningstid vid modellens tid. ` +
    `Källor: Göteborgs Stads baskarta (${sd.sources.baskarta.date}) och höjdmodell 2022, CC0. Sveriges geologiska undersökning (SGU), CC0, hämtat ${sd.sources.sgu.date}. © OpenStreetMaps bidragsgivare, ODbL, hämtat ${sd.sources.osm.date}.`;
  markSimulated();
  clipToSlab();
  sync();
  // Fit the start view again now that the panels have their final size (the rail opens with a transition).
  if (!tween && tourStep === null) { const v = camFor('over', 0.5); camera.position.copy(v.p); controls.target.copy(v.t); }
  $('loader').classList.add('done');
  // Pull the layers apart once the city is on screen, so the idea of the model is visible at once.
  setTimeout(() => { if (tourStep === null || TOUR[tourStep].explode > 0) setExplode(tourStep === null ? 0.5 : TOUR[tourStep].explode); }, 700);
  if (new URLSearchParams(location.search).has('demo')) startTour();
}
sync();
load().catch(err => { console.error(err); $('loader').textContent = 'Kunde inte ladda data: ' + err.message; });

/* ---------- Model time ---------- */
// The time slider moves the model to another hour of today. Simulated traffic and pedestrians follow
// their day profiles, the sun is placed where it stands at that time, and the real-time layers are
// hidden because their data only exist for now.
const pedCount = () => Math.max(6, Math.min(180, Math.round(pedsPerHour() / 18)));
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SKY_DAY = new THREE.Color(0xdbeaf6), SKY_NIGHT = new THREE.Color(0xd4dceb), MOON = new THREE.Color(0xe2e8f4), SUN_WARM = new THREE.Color(0xffdcb4), WHITE = new THREE.Color(0xffffff);
let sunNow = { alt: 30, az: 200 };
// The shadow map covers the part of the city around the orbit target: the whole area from far away,
// a few blocks when close, so shadows stay sharp at street level.
const sunDir = new THREE.Vector3(-0.5, 0.57, 0.43).normalize(); const shadowC = new THREE.Vector3(); let shadowR = 1100;
function placeSun() {
  const D = 4500; sun.target.position.copy(shadowC); sun.position.copy(shadowC).addScaledVector(sunDir, D);
  Object.assign(sun.shadow.camera, { left: -shadowR, right: shadowR, top: shadowR, bottom: -shadowR }); sun.shadow.camera.updateProjectionMatrix();
  sun.target.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true;
}
function followShadow(d: number) {
  let r = Math.min(half + 350, Math.max(300, d * 0.9)); const c = new THREE.Vector3(controls.target.x, 0, controls.target.z);
  if (r > half * 0.8) { r = half + 350; c.set(0, 0, 0); }
  if (Math.abs(r - shadowR) > shadowR * 0.15 || c.distanceTo(shadowC) > r * 0.15) { shadowR = r; shadowC.copy(c); placeSun(); }
}
function applySun() {
  const sp = sunPosition(modelTime.ms);
  if (Math.abs(sp.alt - sunNow.alt) < 0.25 && Math.abs(sp.az - sunNow.az) < 0.5) return;
  sunNow = sp;
  // Below about 6 degrees the shadows would cover the whole city; the light keeps the true direction.
  // At night the light comes from high in the south instead (a soft "moonlight"), so the model stays readable.
  const nightK = 1 - smooth(-6, 4, sp.alt);
  const a = (Math.max(sp.alt, 6) * (1 - nightK) + 40 * nightK) * Math.PI / 180, z = (sp.az * (1 - nightK) + 170 * nightK) * Math.PI / 180;
  sunDir.set(Math.cos(a) * Math.sin(z), Math.sin(a), -Math.cos(a) * Math.cos(z)); placeSun();
  // After sunset a faint cool light keeps the model readable (a demo must work at any time of day).
  const lit = smooth(-1, 9, sp.alt);
  sun.intensity = 1.2 + 1.1 * lit;
  sun.color.lerpColors(SUN_WARM, WHITE, smooth(3, 25, sp.alt)).lerp(MOON, 1 - lit);
  const day = smooth(-8, 6, sp.alt);
  hemi.intensity = 2.3; hemi.color.lerpColors(SKY_NIGHT, SKY_DAY, day);
  renderer.shadowMap.needsUpdate = true;
}
// The slider track shows when the sun is up today (derived from the sun's position).
function paintDayTrack() {
  const stops: string[] = []; const midnight = modelTime.ms - modelTime.hour * 3600_000;
  for (let i = 0; i <= 48; i++) {
    const alt = sunPosition(midnight + i * 1800_000).alt, d = smooth(-8, 4, alt);
    stops.push(`rgb(${Math.round(120 + 128 * d)},${Math.round(138 + 72 * d)},${Math.round(170 - 60 * d)}) ${(i / 48 * 100).toFixed(1)}%`);
  }
  $('tSlider').style.setProperty('--track', `linear-gradient(90deg,${stops.join(',')})`);
}
let dayPlay = false, playH = 0, lastCard = 0;
function stopDay() { dayPlay = false; $('tPlay').setAttribute('aria-pressed', 'false'); $('tPlay').innerHTML = PLAY_I; }
const PLAY_I = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg>';
const PAUSE_I = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>';
function renderTime() {
  const h = modelTime.hour, live = modelTime.live, sl = $<HTMLInputElement>('tSlider');
  if (document.activeElement !== sl || dayPlay) sl.value = String(Math.round(h * 60));
  $('tVal').textContent = hhmmOf(h);
  $('tState').textContent = live ? 'Nu' : 'Vald tid';
  $('tLive').setAttribute('aria-pressed', String(live));
  $('timebar').classList.toggle('shifted', !live);
  $('tSun').textContent = sunNow.alt > 0 ? `Sol ${Math.round(sunNow.alt)}°` : 'Mörkt';
  $('tSun').title = `Solens höjd över horisonten, beräknad för Göteborg: ${sunNow.alt.toLocaleString('sv-SE', { maximumFractionDigits: 1 })}°`;
}
let wasLive = true;
function onTime() {
  traffic?.setLevel(); peds?.setCount(pedCount()); parkPeds?.setCount(visitorCount());
  if (transit) transit.mesh.visible = modelTime.live;
  applySun(); renderTime();
  if (traffic) $('sC').textContent = String(traffic.active);
  const fs = document.getElementById('footShare'); if (fs) fs.textContent = String(Math.round(profileNow() * 100));
  if (wasLive !== modelTime.live) { wasLive = modelTime.live; clearPick(); sync(); }
  const now = performance.now();
  if (now - lastCard > 400 && current?.eyebrow === 'Korsning') { lastCard = now; showInfo(junction(), null, true); }
  if (now - lastCard > 400 && current?.eyebrow === 'Park') { lastCard = now; showInfo(parkCard(), null, true); }
}
modelTime.onChange(onTime);
$<HTMLInputElement>('tSlider').addEventListener('input', e => { stopDay(); modelTime.set(+(e.target as HTMLInputElement).value / 60); });
$('tLive').onclick = () => { stopDay(); modelTime.set(null); };
$('tPlay').onclick = () => {
  if (dayPlay) { stopDay(); return; }
  playH = modelTime.hour; modelTime.set(Math.floor(playH * 12) / 12);
  dayPlay = true; $('tPlay').setAttribute('aria-pressed', 'true'); $('tPlay').innerHTML = PAUSE_I;
};
$('tPlay').innerHTML = PLAY_I;
let liveT = 0;
function timeTick(dt: number, now: number) {
  // Playing the day: one hour every 1.6 seconds, in steps of five minutes.
  if (dayPlay) { playH = (playH + dt / 1.6) % 24; modelTime.set(Math.floor(playH * 12) / 12); }
  // Following now: refresh the clock, profiles and sun once a minute.
  if (modelTime.live && now - liveT > 60_000) { liveT = now; onTime(); }
}
paintDayTrack(); applySun(); renderTime();

/* ---------- Loop ---------- */
// If the frame rate stays low, render fewer pixels (down to 1x).
let qT = 0, qFrames = 0, qLow = 0;
const FIXED_Q = new URLSearchParams(location.search).has('fullq'); // for tests: keep full quality
function adaptQuality(now: number) {
  if (FIXED_Q) return;
  if (!qT) { qT = now; return; }
  qFrames++;
  if (now - qT < 2000) return;
  const fps = qFrames * 1000 / (now - qT); qT = now; qFrames = 0;
  if (document.hidden || fps >= 40) { qLow = 0; return; }
  if (++qLow < 2) return; qLow = 0;
  if (pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); resize(); }
  else if (renderer.shadowMap.enabled && fps < 24) {
    // Still stuttering at full-pixel resolution: shadows are the most expensive part, so drop them.
    renderer.shadowMap.enabled = false;
    scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (m) (Array.isArray(m) ? m : [m]).forEach(x => x.needsUpdate = true); });
  }
}
const v3 = new THREE.Vector3();
let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const exBefore = state.ex, vexBefore = world.scale.y;
  state.ex += (state.explode - state.ex) * Math.min(1, dt * 2.5);
  checkJunction(dt); tourTick(); hoverTick(dt);
  ORDER.forEach(k => { G[k].position.y = LAYERS[k].off * state.ex; });
  world.scale.y += (state.vex - world.scale.y) * Math.min(1, dt * 6);
  if (Math.abs(state.ex - exBefore) > 1e-4 || Math.abs(world.scale.y - vexBefore) > 1e-4) renderer.shadowMap.needsUpdate = true;
  adaptQuality(now);
  grid.position.y = (BASE + LAYERS.berg.off * state.ex) * world.scale.y - 60;
  if (tween) {
    camera.position.lerp(tween.p, Math.min(1, dt * 3)); controls.target.lerp(tween.t, Math.min(1, dt * 3));
    if (camera.position.distanceTo(tween.p) < 1) tween = null;
  }
  if (traffic && G.trafik.visible) traffic.update(dt);
  if (peds && G.trafik.visible && camera.position.distanceTo(controls.target) < 1400) peds.update(dt);
  if (parkPeds && G.trafik.visible && camera.position.distanceTo(controls.target) < 1400) parkPeds.update(dt);
  if (weather && G.vader.visible) weather.update(dt);
  if (transit && G.kollektiv.visible) transit.update(dt);
  timeTick(dt, now);
  { // keep depth precision good from street level to the regional view
    const d = camera.position.distanceTo(controls.target); if (msigns && G.vagar.visible) msigns.update(d);
    if (msigns && !msigns.started && d < 1000 && G.vagar.visible) {
      const tl = G.vagar.worldToLocal(controls.target.clone());
      msigns.onBuilt = () => { if (dimmed.vagar) { dimmed.vagar = false; applyDim(G.vagar, true); dimmed.vagar = true; } };
      msigns.load(tl.x, tl.z);
    }
    if (terrain) followShadow(d);
    if (tiles) { const tl = G.hus.worldToLocal(controls.target.clone()); tiles.update(tl.x, tl.z, d); } const near = Math.min(60, Math.max(2, d * 0.002));
    if (Math.abs(near - camera.near) / camera.near > 0.2) { camera.near = near; camera.updateProjectionMatrix(); }
    const fog = scene.fog as THREE.Fog; fog.near = Math.max(4200, d * 1.6); fog.far = Math.max(9000, d * 4);
  }
  // Close up the pivot sits on the ground, so tilting below the horizon would put the camera underground.
  controls.maxPolarAngle = Math.PI * (0.47 + 0.09 * Math.min(1, Math.max(0, (camera.position.distanceTo(controls.target) - 200) / 400)));
  controls.update();
  clampTarget();
  compassEl.style.transform = `rotate(${-controls.getAzimuthalAngle()}rad)`;
  renderer.render(scene, camera);

  const w = window.innerWidth, h = window.innerHeight;
  const placed: number[][] = []; const phone = mq.matches; const seen = new Map<string, [number, number][]>();
  // Layer signs: beside the corner of each slab that is furthest to the right on screen,
  // kept inside the free area between the panels.
  const railR = mq.matches ? 0 : $('rail').getBoundingClientRect().right + 8;
  const infoEl = $('info'), infoL = mq.matches || infoEl.style.visibility === 'hidden' ? w : infoEl.getBoundingClientRect().left - 8;
  const freeBottom = mq.matches ? Math.min(infoEl.getBoundingClientRect().top || h, $('layBtn').getBoundingClientRect().top, document.body.classList.contains('sheet') ? $('rail').getBoundingClientRect().top : h) - 6 : h;
  for (const S of SIGNS) {
    const grp = G[S.k];
    let best: [number, number] | null = null;
    for (const [cx, cz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
      v3.set(cx, S.y, cz); grp.localToWorld(v3); v3.project(camera);
      if (v3.z >= 1) continue;
      const px = (v3.x * 0.5 + 0.5) * w, py = (-v3.y * 0.5 + 0.5) * h;
      if (!best || px > best[0]) best = [px, py];
    }
    // Only from a low angle, where the gaps between the layers are visible; from above they cover the city.
    let show = !!best && grp.visible && state.ex > 0.22 && controls.getPolarAngle() > 1.2;
    if (show) {
      if (!S.w) { S.el.style.display = 'flex'; S.w = S.el.offsetWidth; S.h = S.el.offsetHeight; }
      let x0 = best![0] + 14; const y0 = best![1] - S.h! / 2;
      if (x0 + S.w! > infoL) x0 = infoL - S.w!;
      if (x0 < railR) x0 = railR;
      const r = [x0, y0, x0 + S.w!, y0 + S.h!];
      if (y0 < 56 || r[3] > freeBottom || placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) show = false;
      else { placed.push([r[0] - 2, r[1] - 3, r[2] + 2, r[3] + 3]); S.el.style.transform = `translate(${x0.toFixed(1)}px,${y0.toFixed(1)}px)`; }
    }
    if (show) {
      S.el.style.display = 'flex';
      S.el.classList.toggle('on', state.focus === S.k); S.el.classList.toggle('dim', !!dimmed[S.k]);
    } else if (S.el.style.display !== 'none') S.el.style.display = 'none';
  }
  for (const L of LABELS) {
    const grp = G[L.g];
    v3.set(L.x, L.y, L.z); grp.localToWorld(v3);
    const dist = camera.position.distanceTo(v3);
    const cut = clipPlane.distanceToPoint(v3) < 0;
    const focused = state.focus === L.g && L.lv <= 1;
    let show = state.labels && grp.visible && !dimmed[L.g] && !cut && (L.g !== 'vader' || state.focus === 'vader') && (L.k !== 'boat' || modelTime.live) && (focused || dist < (KIND_DIST[L.k] ?? LV_DIST[L.lv]) * (phone ? 0.8 : 1));
    if (show) { v3.project(camera); show = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05 && !(phone && L.lv === 0 && L.prio >= 2 && !L.side && dist > 1500); }
    const px = (v3.x * 0.5 + 0.5) * w, py = (-v3.y * 0.5 + 0.5) * h;
    if (show) {
      if (L.w == null || L.w === 0) { L.el.style.display = 'block'; L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }
      const x0 = L.side ? px + 8 : px - L.w! / 2, y0 = L.side ? py - L.h! / 2 : py - L.h! * 1.2;
      const r = [x0 - 3, y0 - 2, x0 + L.w! + 3, y0 + L.h! + 2];
      const same = seen.get(L.t);
      if (placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]) || same?.some(([sx, sy]) => Math.hypot(sx - px, sy - py) < 260)) show = false;
      else { placed.push(r); (same ?? seen.set(L.t, []).get(L.t)!).push([px, py]); }
    }
    if (show) {
      L.el.style.display = 'block';
      L.el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) ` + (L.side ? 'translate(8px,-50%)' : 'translate(-50%,-120%)');
    } else if (L.el.style.display !== 'none') L.el.style.display = 'none';
  }
}
requestAnimationFrame(frame);
// Test hook: lets automated checks project scene positions to the screen.
(window as unknown as { __twin: unknown }).__twin = { camera, controls, G, get sd() { return sd; }, get live() { return live; }, get transit() { return transit; }, get msigns() { return msigns; }, get tiles() { return tiles; }, repivot, get traffic() { return traffic; }, modelTime };
