// greatride – אפליקציה ראשית
import { Graph } from './graph.js';
import { parseGPX, cleanTrack, trackStats, matchTrack, hav } from './match.js';
import * as api from './api.js';

const CFG = window.GREATRIDE_CONFIG || {};
const $ = s => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('gr_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('gr_' + k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
  del(k) { try { localStorage.removeItem('gr_' + k); } catch (e) { /* ignore */ } }
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const km = m => (m / 1000).toFixed(1);
const num = n => Math.round(n).toLocaleString('he-IL');
const fmtH = h => { const m = Math.max(0, Math.round(h * 60)); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const fmtDate = t => { try { return new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'long' }); } catch (e) { return ''; } };

const LVL = ['קל', 'בינוני', 'מאתגר'];
const DCOL = ['#1E8A4C', '#2563B5', '#262626'];
const PLAN_COL = '#7B3FF0';
const TYPE_NAMES = { single: 'סינגל', dirt: 'דרך עפר', paved: 'שביל סלול', road: 'כביש' };
const POI_T = {
  spring: { label: 'מעיין', color: '#2F7FC1', g: [{ d: 'M0,-6 C3,-2 4.5,0.5 4.5,2 A4.5,4.5 0 0 1 -4.5,2 C-4.5,0.5 -3,-2 0,-6Z', f: '#fff' }] },
  view: { label: 'תצפית', color: '#8A5A2B', g: [{ d: 'M-6,4 L-1.5,-4 L1.5,1 L3,-1.5 L6,4Z', f: '#fff' }] },
  cafe: { label: 'בית קפה', color: '#A23B5B', g: [{ d: 'M-4.5,-2.5 H3.5 V1.5 A3.5,3.5 0 0 1 0,5 H-1 A3.5,3.5 0 0 1 -4.5,1.5Z', f: '#fff' }, { d: 'M3.5,-1 H4.8 A1.6,1.6 0 0 1 4.8,2.2 H3.5', w: 1.4 }] },
  water: { label: 'ברז מים', color: '#1C8F9C', g: [{ d: 'M-5,-2 H3 V1 H5 V4 M-1,-2 V-5 M-3,-5 H1', w: 1.8 }] },
  bike: { label: 'אופניים', color: '#4B5563', g: [{ d: 'M-0.5,1.8 a2.8,2.8 0 1 0 -5.6,0 a2.8,2.8 0 1 0 5.6,0 M6.1,1.8 a2.8,2.8 0 1 0 -5.6,0 a2.8,2.8 0 1 0 5.6,0 M-3.3,1.8 L-0.6,-3 L3.3,1.8 M-1.8,-3 H0.8', w: 1.5 }] },
  history: { label: 'אתר היסטורי', color: '#7A6A3A', g: [{ d: 'M-5,5 H5 M-3.3,4.5 V-1.5 M0,4.5 V-1.5 M3.3,4.5 V-1.5', w: 1.5 }, { d: 'M-5.5,-2.5 L0,-6 L5.5,-2.5Z', f: '#fff' }] },
  cave: { label: 'מערה', color: '#5B4636', g: [{ d: 'M-6,5 C-6,-7 6,-7 6,5Z', f: '#fff' }, { d: 'M-2.5,5 C-2.5,-0.5 2.5,-0.5 2.5,5Z', f: '#5B4636' }] },
  picnic: { label: 'חניון פיקניק', color: '#3F7D3A', g: [{ d: 'M-5,-1 H5 M-3,-1 L-5,5 M3,-1 L5,5 M-4,2.5 H4 M-2.5,-4 H2.5', w: 1.6 }] }
};

function diIcon(d, size = 16) {
  if (d === 0) return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" role="img" aria-label="קל"><circle cx="8" cy="8" r="6.5" fill="${DCOL[0]}"/></svg>`;
  if (d === 1) return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" role="img" aria-label="בינוני"><rect x="2" y="2" width="12" height="12" rx="1.5" fill="${DCOL[1]}"/></svg>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" role="img" aria-label="מאתגר"><path d="M8 1 15 8 8 15 1 8z" fill="var(--hard)"/></svg>`;
}
function poiIcon(type, r = 11) {
  const t = POI_T[type]; if (!t) return '';
  const inner = t.g.map(p => p.f ? `<path d="${p.d}" fill="${p.f}"/>` : `<path d="${p.d}" fill="none" stroke="#fff" stroke-width="${p.w}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  const s = 2 * r + 4;
  return `<svg class="poi-ic" width="${s}" height="${s}" viewBox="${-r - 2} ${-r - 2} ${s} ${s}" aria-hidden="true"><circle r="${r}" fill="${t.color}" stroke="#fff" stroke-width="2"/><g transform="scale(${r / 11})">${inner}</g></svg>`;
}
function poiImage(type) {
  const t = POI_T[type], S = 52, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.translate(S / 2, S / 2);
  x.beginPath(); x.arc(0, 0, 22, 0, Math.PI * 2); x.fillStyle = t.color; x.fill();
  x.lineWidth = 4; x.strokeStyle = '#fff'; x.stroke();
  x.scale(2, 2);
  for (const p of t.g) {
    const P = new Path2D(p.d);
    if (p.f) { x.fillStyle = p.f; x.fill(P); }
    else { x.lineWidth = p.w; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#fff'; x.stroke(P); }
  }
  return x.getImageData(0, 0, S, S);
}
const closeIcon = () => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
document.querySelectorAll('[data-di]').forEach(el => { el.outerHTML = diIcon(+el.getAttribute('data-di'), 18); });

// ------------------------------------------------------------------ state
let graph = null, pois = [], map = null, geo = null, mapReady = false, layersAdded = false;
let session = null, admin = false;
let level = LS.get('lvl', null);
let mode = 'browse';
let userLL = null, awaitingLocation = null;
let plan = null;
let ride = null, pending = LS.get('pending', null);
let trailsFC = null, widthT = [1, 2, 3, 4];
let markers = [];
let lastUserMove = 0;
let planCache = null;
const filters = { lvl: 'all', max: 60, loop: false };

// ------------------------------------------------------------------ ui helpers
const sheet = $('#sheet');
function openSheet(html, mini) {
  sheet.innerHTML = '<button class="grab" id="grab" aria-label="הקטנה או הגדלה של החלונית"><i></i></button>' + html;
  sheet.classList.add('open'); sheet.classList.toggle('mini', !!mini); sheet.scrollTop = 0;
  $('#grab').onclick = () => sheet.classList.toggle('mini');
}
function closeSheet() { sheet.classList.remove('open'); setSel(null); }
let toastT;
function toast(msg, ms = 4500) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}
function closePanels() { $('#discover').classList.remove('show'); $('#mine').classList.remove('show'); }
function setTab(name) { document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', t.dataset.tab === name ? 'true' : 'false')); }
function setMode(m) {
  mode = m; document.body.dataset.mode = m;
  document.querySelectorAll('.tab').forEach(t => { t.disabled = (m === 'ride'); });
  if (m !== 'plan' && !(m === 'ride' && ride && ride.withPlan)) showPlan(false);
}
function sheetPad() { return Math.min($('#stage').clientHeight * 0.55, 380); }
function fitLL(coords, bottom) {
  if (!coords.length || !map) return;
  const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
  coords.forEach(c => b.extend(c));
  map.fitBounds(b, { padding: { top: 60, left: 60, right: 40, bottom: (bottom || 0) + 30 }, maxZoom: 15, duration: 600 });
}
function profile(g) {
  if (!graph || !graph.hasDem || g.length < 2) return '';
  const PW = 320, PH = 76, len = g[g.length - 1].d || 1;
  let lo = Infinity, hi = -Infinity;
  g.forEach(p => { lo = Math.min(lo, p.z); hi = Math.max(hi, p.z); });
  const pad = (hi - lo) * 0.15 + 5, a = lo - pad, b = hi + pad;
  const X = d => (PW - d / len * PW).toFixed(1), Y = v => (PH - (v - a) / (b - a) * PH).toFixed(1);
  const step = Math.max(1, Math.floor(g.length / 400));
  const pts = g.filter((p, i) => i % step === 0 || i === g.length - 1);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + X(p.d) + ',' + Y(p.z)).join('');
  return `<div class="prof"><svg viewBox="0 0 ${PW} ${PH}" preserveAspectRatio="none" role="img" aria-label="פרופיל גובה בין ${num(lo)} ל־${num(hi)} מטר"><path d="${line}L0,${PH}L${PW},${PH}Z" fill="${PLAN_COL}" fill-opacity=".14"/><path d="${line}" fill="none" stroke="${PLAN_COL}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="prof-k"><span>התחלה, ${num(g[0].z)} מ׳</span><span>שיא ${num(hi)} מ׳</span><span>סיום, ${num(g[g.length - 1].z)} מ׳</span></div></div>`;
}
function statsHTML(s, k4, v4) {
  return `<div class="stats"><div class="stat"><div class="v">${km(s.len)}</div><div class="k">ק״מ</div></div><div class="stat"><div class="v">${graph.hasDem ? num(s.up) : '–'}</div><div class="k">מ׳ טיפוס</div></div><div class="stat"><div class="v">${fmtH(s.hrs)}</div><div class="k">שעות, משוער</div></div><div class="stat"><div class="v">${v4}</div><div class="k">${k4}</div></div></div>`;
}

// ------------------------------------------------------------------ map
function mapStyle() {
  if (CFG.MAPTILER_KEY && !/YOUR-/.test(CFG.MAPTILER_KEY)) return `https://api.maptiler.com/maps/outdoor-v2/style.json?key=${CFG.MAPTILER_KEY}`;
  return {
    version: 8,
    sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' } },
    layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
  };
}
function initMap() {
  map = new maplibregl.Map({
    container: 'map', style: mapStyle(), center: CFG.CENTER || [35.12, 32.66], zoom: CFG.ZOOM || 10.3,
    attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxPitch: 0
  });
  map.touchZoomRotate.disableRotation();
  geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showAccuracyCircle: true });
  map.addControl(geo, 'top-left');
  geo.on('geolocate', p => {
    userLL = [p.coords.longitude, p.coords.latitude];
    if (awaitingLocation) { const f = awaitingLocation; awaitingLocation = null; f(); }
  });
  geo.on('error', () => {
    if (awaitingLocation) { awaitingLocation = null; }
    toast('לא הצלחנו לקבל מיקום. אשרו גישה למיקום בהגדרות הדפדפן.');
  });
  map.on('dragstart', () => { lastUserMove = Date.now(); });
  map.on('zoomstart', e => { if (e.originalEvent) lastUserMove = Date.now(); });
  map.on('load', () => { mapReady = true; addLayers(); });
  map.on('click', onMapClick);
}
function widthExpr(extra = 0) {
  const T = widthT;
  const W = ['step', ['get', 'r'], 1.3 + extra, T[0], 2.4 + extra, T[1], 3.6 + extra, T[2], 5 + extra, T[3], 7 + extra];
  return ['interpolate', ['linear'], ['zoom'], 9, ['*', 0.45, W], 15, W];
}
function addLayers() {
  if (!mapReady || !graph || layersAdded) return;
  layersAdded = true;
  Object.keys(POI_T).forEach(t => { if (!map.hasImage('poi-' + t)) map.addImage('poi-' + t, poiImage(t), { pixelRatio: 2 }); });
  map.addSource('trails', { type: 'geojson', data: trailsFC });
  map.addSource('sel', { type: 'geojson', data: emptyFC() });
  map.addSource('plan', { type: 'geojson', data: emptyFC() });
  map.addSource('track', { type: 'geojson', data: emptyFC() });
  map.addSource('pois', { type: 'geojson', data: { type: 'FeatureCollection', features: pois.map(p => ({ type: 'Feature', properties: { id: p.id, type: p.type }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) } });
  map.addLayer({ id: 'trails-casing', type: 'line', source: 'trails', filter: ['!=', ['get', 't'], 'road'],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': widthExpr(2), 'line-opacity': 0.9 } });
  map.addLayer({ id: 'trails', type: 'line', source: 'trails', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['match', ['get', 'd'], 0, DCOL[0], 1, DCOL[1], 2, DCOL[2], '#888'], 'line-width': widthExpr(0),
      'line-opacity': ['case', ['==', ['get', 't'], 'road'], 0.35, 1] } });
  map.addLayer({ id: 'sel', type: 'line', source: 'sel', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#FFB800', 'line-width': 9, 'line-opacity': 0.55 } }, 'trails');
  map.addLayer({ id: 'plan-casing', type: 'line', source: 'plan', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 9 } });
  map.addLayer({ id: 'plan', type: 'line', source: 'plan', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': PLAN_COL, 'line-width': 5 } });
  map.addLayer({ id: 'track', type: 'line', source: 'track', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#E8590C', 'line-width': 4 } });
  map.addLayer({ id: 'pois', type: 'symbol', source: 'pois', minzoom: 11, layout: { 'icon-image': ['concat', 'poi-', ['get', 'type']], 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.7, 15, 1] } });
  map.on('mouseenter', 'pois', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'pois', () => { map.getCanvas().style.cursor = ''; });
  updateWidth();
  if (mode === 'plan') renderPlan();
}
const emptyFC = () => ({ type: 'FeatureCollection', features: [] });
function lineFC(coords) { return coords.length > 1 ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] } : emptyFC(); }
function setSel(edgeId) { if (layersAdded) map.getSource('sel').setData(edgeId === null || edgeId === undefined ? emptyFC() : lineFC(graph.lineLL(graph.edges[edgeId]))); }
function showPlan(on) {
  if (!layersAdded) return;
  ['plan', 'plan-casing'].forEach(l => map.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none'));
  markers.forEach(m => { m.getElement().style.display = on ? '' : 'none'; });
}
function updateWidth() {
  if (!graph) return;
  const nz = Array.from(graph.rides).filter(v => v > 0).sort((a, b) => a - b);
  const q = f => nz.length ? nz[Math.min(nz.length - 1, Math.floor(nz.length * f))] : 0;
  const T = [Math.max(1, q(0)), q(0.5), q(0.75), q(0.9)];
  for (let i = 1; i < 4; i++) T[i] = Math.max(T[i], T[i - 1] + 1);
  widthT = T;
  if (layersAdded) {
    map.setPaintProperty('trails', 'line-width', widthExpr(0));
    map.setPaintProperty('trails-casing', 'line-width', widthExpr(2));
  }
  const labels = ['אין רכיבות', `${T[0]}–${T[1] - 1}`, `${T[1]}–${T[2] - 1}`, `${T[2]}–${T[3] - 1}`, `${T[3]} ומעלה`];
  $('#legendW').innerHTML = [1.3, 2.4, 3.6, 5, 7].map((w, i) => `<div class="row"><svg width="44" height="12" aria-hidden="true"><line x1="5" y1="6" x2="39" y2="6" stroke="var(--ink-2)" stroke-width="${w}" stroke-linecap="round"/></svg>${labels[i]}</div>`).join('');
}
function widthFor(r) { const T = widthT; return r < T[0] ? 1.3 : r < T[1] ? 2.4 : r < T[2] ? 3.6 : r < T[3] ? 5 : 7; }

function onMapClick(e) {
  if (!graph || mode === 'ride') return;
  const bb = [[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]];
  const pf = layersAdded ? map.queryRenderedFeatures(bb, { layers: ['pois'] })[0] : null;
  const poi = pf ? pois.find(p => p.id === pf.properties.id) : null;
  if (mode === 'plan') {
    const ll = poi ? [poi.lon, poi.lat] : [e.lngLat.lng, e.lngLat.lat];
    if (plan.pickStart || !plan.start) { setStart(ll, poi ? poi.name : null); return; }
    if (poi) { addPoi(poi); return; }
    addPoint(ll);
    return;
  }
  if (poi) { openPoi(poi); return; }
  const tf = layersAdded ? map.queryRenderedFeatures(bb, { layers: ['trails'] })[0] : null;
  if (tf) openEdge(tf.id); else closeSheet();
}

// ------------------------------------------------------------------ data
async function loadData() {
  try {
    const [net, p] = await Promise.all([
      fetch('data/network.json').then(r => { if (!r.ok) throw new Error('network.json'); return r.json(); }),
      fetch('data/pois.json').then(r => r.ok ? r.json() : []).catch(() => [])
    ]);
    graph = new Graph(net);
    graph.setLevel(level);
    pois = p.filter(x => POI_T[x.type]).map(x => ({ ...x, snap: null }));
    trailsFC = { type: 'FeatureCollection', features: graph.edges.map(e => ({ type: 'Feature', id: e.id, properties: { d: e.diff, t: e.type, r: 0 }, geometry: { type: 'LineString', coordinates: graph.lineLL(e) } })) };
    $('#loading').remove();
    plan = newPlan();
    addLayers();
    refreshCounts();
    if (pending) setTimeout(() => toast('יש רכיבה שעוד לא נשמרה. פתחו את לשונית רכיבה כדי לשמור אותה.', 6000), 1200);
  } catch (err) {
    console.error(err);
    $('#loading').textContent = 'לא נמצאו נתוני השבילים. הריצו את סקריפט הכנת הנתונים לפי המדריך.';
  }
}
async function refreshCounts() {
  if (!graph || !api.enabled()) return;
  try {
    const m = await api.edgeCounts();
    graph.setCounts(m);
    trailsFC.features.forEach(f => { f.properties.r = graph.rides[f.id]; });
    if (layersAdded) map.getSource('trails').setData(trailsFC);
    updateWidth();
  } catch (e) { console.warn('counts', e); }
}
function poiSnap(p) { if (!p.snap) p.snap = graph.snap(p.lon, p.lat, 500); return p.snap; }

// ------------------------------------------------------------------ cards
function openEdge(id) {
  const e = graph.edges[id];
  const s = graph.stats(graph.toPieces([{ e: id, dir: 1 }]));
  setSel(id);
  openSheet(
    `<div class="sh-head">${diIcon(e.diff, 22)}<h2>${esc(e.name || TYPE_NAMES[e.type] || 'קטע שביל')}</h2><button class="icon-btn" id="closeBtn" aria-label="סגירה">${closeIcon()}</button></div>` +
    `<p class="sub"><span>${LVL[e.diff]}</span><span>${TYPE_NAMES[e.type] || ''}</span></p>` +
    statsHTML(s, 'רכיבות בשנה', num(graph.rides[id])) +
    (level !== null && e.diff > level ? '<div class="warn">הקטע ברמה גבוהה מהרמה שבחרתם.</div>' : '') +
    '<div class="actions"><button class="btn plan" id="addSeg">הוסף לתכנון</button></div>'
  );
  $('#closeBtn').onclick = closeSheet;
  $('#addSeg').onclick = () => { const [x, y] = graph.ptAt(e, e.len / 2); goPlan(); addPoint(graph.toLL(x, y)); };
}
function openPoi(p) {
  const t = POI_T[p.type], sn = poiSnap(p);
  setSel(null);
  const dist = userLL ? `<span>${km(hav({ lon: userLL[0], lat: userLL[1] }, p))} ק״מ ממך בקו אווירי</span>` : '';
  openSheet(
    `<div class="sh-head">${poiIcon(p.type, 13)}<h2>${esc(p.name)}</h2><button class="icon-btn" id="closeBtn" aria-label="סגירה">${closeIcon()}</button></div>` +
    `<p class="sub"><span>${t.label}</span>${dist}${sn ? `<span>${num(sn.d)} מ׳ מהשביל הקרוב</span>` : ''}</p>` +
    '<div class="actions" style="margin-top:14px"><button class="btn plan" id="poiAdd">הוסף לתכנון</button><button class="btn ghost" id="poiLoop">מסלול לשם וחזרה</button></div>'
  );
  $('#closeBtn').onclick = closeSheet;
  $('#poiAdd').onclick = () => { goPlan(); if (!plan.start) toast('קודם בחרו נקודת התחלה.'); else addPoi(p); };
  $('#poiLoop').onclick = () => {
    goPlan();
    const go = () => { addPoi(p); plan.loop = true; renderPlan(true); };
    if (plan.start) go(); else useMyLocation(go);
  };
}

// ------------------------------------------------------------------ planner
function newPlan() {
  return { start: userLL ? { lon: userLL[0], lat: userLL[1], name: 'המיקום שלי', me: true } : null, wps: [], loop: false, hist: [], pickStart: false };
}
function snapshot() {
  plan.hist.push(JSON.stringify({ start: plan.start, wps: plan.wps, loop: plan.loop }));
  if (plan.hist.length > 60) plan.hist.shift();
}
function placeName(sn) {
  let best = null;
  for (const p of pois) { const d = hav(p, sn); if (d < 300 && (!best || d < best.d)) best = { name: p.name, d }; }
  if (best) return 'ליד ' + best.name;
  const e = graph.edges[sn.e];
  return e.name ? 'על ' + e.name : 'נקודה על ' + (TYPE_NAMES[e.type] || 'השביל');
}
function addPoint(ll) {
  const sn = graph.snap(ll[0], ll[1], 3000);
  if (!sn) { toast('אין שבילים במרחק 3 ק״מ מהנקודה. בחרו נקודה באזור הפיילוט.'); return; }
  snapshot();
  const far = sn.d > 250;
  plan.wps.push({ lon: sn.lon, lat: sn.lat, name: placeName(sn), sub: far ? `הוצמדה לשביל הקרוב, ${num(sn.d)} מ׳ מהמקום שבחרתם` : 'נקודה שבחרתם' });
  renderPlan();
  if (far) toast(`הנקודה הוצמדה לשביל הקרוב, במרחק ${num(sn.d)} מ׳.`);
}
function addPoi(p) {
  if (plan.wps.some(w => w.poi === p.id)) { toast(p.name + ' כבר נמצא במסלול.'); return; }
  const sn = poiSnap(p);
  if (!sn) { toast('הנקודה רחוקה מדי משביל.'); return; }
  snapshot();
  plan.wps.push({ lon: sn.lon, lat: sn.lat, name: p.name, sub: POI_T[p.type].label, poi: p.id, ptype: p.type });
  renderPlan();
}
function setStart(ll, name) {
  const sn = graph.snap(ll[0], ll[1], 3000);
  if (!sn) { toast('אין שבילים קרובים לנקודה הזו.'); return; }
  snapshot();
  plan.start = { lon: sn.lon, lat: sn.lat, name: name || placeName(sn) };
  plan.pickStart = false;
  renderPlan();
}
function useMyLocation(after) {
  const apply = () => {
    if (!graph.inBbox(userLL[0], userLL[1])) { toast('המיקום שלך מחוץ לאזור הפיילוט. הקישו על המפה כדי לבחור נקודת התחלה.'); plan.pickStart = true; renderPlan(); return; }
    snapshot();
    plan.start = { lon: userLL[0], lat: userLL[1], name: 'המיקום שלי', me: true };
    plan.pickStart = false;
    renderPlan();
    if (after) after();
  };
  if (userLL) apply();
  else { awaitingLocation = apply; geo.trigger(); toast('מאתר את המיקום שלך…'); }
}
function computePlan() {
  if (!plan.start || !plan.wps.length) return { pieces: [], fail: 0 };
  const key = JSON.stringify([plan.start, plan.wps, plan.loop, graph.level, graph.popRef]);
  if (planCache && planCache.key === key) return planCache.res;
  const seq = [plan.start, ...plan.wps];
  if (plan.loop) seq.push(plan.start);
  const S = seq.map(p => graph.snap(p.lon, p.lat, 3000));
  let pieces = [], fail = 0;
  for (let i = 0; i < S.length - 1; i++) {
    if (!S[i] || !S[i + 1]) { fail++; continue; }
    const L = graph.legBetween(S[i], S[i + 1]);
    if (!L) { fail++; continue; }
    pieces = pieces.concat(L.pieces);
  }
  const res = { pieces, fail };
  planCache = { key, res };
  return res;
}
function optimizeOrder() {
  const n = plan.wps.length; if (n < 2) return;
  if (n > 9) { toast('סידור אוטומטי עובד עד 9 נקודות.'); return; }
  const S = graph.snap(plan.start.lon, plan.start.lat, 3000);
  const W = plan.wps.map(w => graph.snap(w.lon, w.lat, 3000));
  if (!S || W.some(x => !x)) return;
  const c = (P, Q) => { const L = graph.legBetween(P, Q); return L ? L.cost : 1e12; };
  const fromS = W.map(w => c(S, w)), toS = W.map(w => plan.loop ? c(w, S) : 0);
  const M = W.map((a, i) => W.map((b, j) => i === j ? 0 : c(a, b)));
  const cost = o => { let s = fromS[o[0]]; for (let k = 1; k < o.length; k++) s += M[o[k - 1]][o[k]]; return s + toS[o[o.length - 1]]; };
  const cur = plan.wps.map((_, i) => i);
  let best = cur.slice(), bestC = cost(cur);
  if (n <= 7) {
    const perm = (arr, l) => {
      if (l === arr.length) { const cc = cost(arr); if (cc < bestC - 1) { bestC = cc; best = arr.slice(); } return; }
      for (let i = l; i < arr.length; i++) { [arr[l], arr[i]] = [arr[i], arr[l]]; perm(arr, l + 1); [arr[l], arr[i]] = [arr[i], arr[l]]; }
    };
    perm(cur.slice(), 0);
  } else {
    const left = cur.slice(), ord = [];
    let f = left.reduce((m, i) => fromS[i] < fromS[m] ? i : m, left[0]); ord.push(f); left.splice(left.indexOf(f), 1);
    while (left.length) { const l = ord[ord.length - 1]; const nx = left.reduce((m, i) => M[l][i] < M[l][m] ? i : m, left[0]); ord.push(nx); left.splice(left.indexOf(nx), 1); }
    if (cost(ord) < bestC - 1) best = ord;
  }
  if (best.join() === cur.join()) { toast('הסדר הנוכחי כבר המומלץ.'); return; }
  snapshot();
  const old = plan.wps; plan.wps = best.map(i => old[i]);
  renderPlan(true); toast('סדר הנקודות עודכן למסלול הנוח ביותר.');
}
function suggestLoop(kmTarget) {
  if (!plan.start) { toast('קודם בחרו נקודת התחלה.'); return; }
  toast('מחשב הצעה…', 2000);
  setTimeout(() => {
    const S = graph.snap(plan.start.lon, plan.start.lat, 3000);
    const r = S && graph.suggestLoop(S, kmTarget * 1000);
    if (!r) { toast('לא נמצאה לולאה מתאימה מנקודת ההתחלה הזו. נסו אורך אחר.'); return; }
    snapshot();
    plan.wps = [r.a, r.b].map(ll => { const sn = graph.snap(ll[0], ll[1], 200); return { lon: sn.lon, lat: sn.lat, name: placeName(sn), sub: 'הוצע על ידי greatride' }; });
    plan.loop = true;
    renderPlan(true);
    toast(`הצעה: לולאה של ${km(r.len)} ק״מ, עם העדפה לשבילים פופולריים. אפשר להוסיף או להסיר נקודות.`);
  }, 40);
}
function drawPlan(pieces) {
  markers.forEach(m => m.remove()); markers = [];
  if (!layersAdded) return;
  const g = pieces.length ? graph.geom(pieces) : [];
  map.getSource('plan').setData(lineFC(g.map(p => graph.toLL(p.x, p.y))));
  const mk = (ll, label, dark) => {
    const el = document.createElement('div'); el.className = 'wp' + (dark ? ' s' : ''); el.textContent = label;
    markers.push(new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map));
  };
  plan.wps.forEach((w, i) => mk([w.lon, w.lat], String(i + 1), false));
  if (plan.start) mk([plan.start.lon, plan.start.lat], 'S', true);
  showPlan(true);
  return g;
}
function renderPlan(doFit) {
  if (!graph || !plan) return;
  const { pieces, fail } = computePlan();
  const g = drawPlan(pieces) || [];
  $('#modeChip').textContent = (plan.pickStart || !plan.start) ? 'הקישו במפה על נקודת ההתחלה' : 'מצב תכנון: הקישו בכל מקום במפה';
  let html = `<div class="sh-head"><h2>תכנון מסלול</h2><button class="icon-btn" id="pClose" aria-label="יציאה מתכנון">${closeIcon()}</button></div>`;
  if (!plan.start) {
    html += '<p class="hint">מאיפה יוצאים? הקישו על המפה כדי לבחור נקודת התחלה, או השתמשו במיקום הנוכחי.</p><div class="actions"><button class="btn plan" id="pMe">המיקום שלי</button></div>';
    openSheet(html);
    $('#pClose').onclick = goMap; $('#pMe').onclick = () => useMyLocation();
    return;
  }
  if (plan.pickStart) html += '<div class="warn">הקישו על המפה או על נקודת עניין כדי לקבוע נקודת התחלה חדשה.</div>';
  html += `<div class="switch-row"><div><b>חזרה לנקודת ההתחלה</b><span>המסלול יסתיים בנקודה שבה התחיל</span></div><button class="switch" id="pLoop" role="switch" aria-checked="${plan.loop}" aria-label="חזרה לנקודת ההתחלה"></button></div>`;
  html += `<ul class="wps"><li><span class="n s">S</span><div class="t">${esc(plan.start.name)}<small>נקודת התחלה</small></div>${plan.start.me ? '' : '<button class="btn ghost small" id="pMe">המיקום שלי</button>'}<button class="btn ghost small" id="pStart">שינוי</button></li>`;
  plan.wps.forEach((w, i) => {
    html += `<li><span class="n">${i + 1}</span>${w.ptype ? poiIcon(w.ptype, 9) : ''}<div class="t">${esc(w.name)}<small>${esc(w.sub || '')}</small></div><button class="icon-btn" data-rm="${i}" aria-label="הסרת ${esc(w.name)}">${closeIcon()}</button></li>`;
  });
  if (plan.loop && plan.wps.length) html += `<li><span class="n s">S</span><div class="t">חזרה אל ${esc(plan.start.name)}<small>נקודת סיום</small></div></li>`;
  html += '</ul>';
  if (!plan.wps.length) {
    html += '<p class="hint">הקישו בכל מקום במפה כדי להוסיף נקודה, או על נקודת עניין. greatride יחשב מסלול על שבילים קיימים, עם העדפה לשבילים פופולריים שמתאימים לרמה שלכם.</p>';
    html += '<h3 class="mini-h">או קבלו הצעה ללולאה מנקודת ההתחלה</h3><div class="chips">' + [10, 20, 30, 40].map(k => `<button class="chip" data-loop="${k}">${k} ק״מ</button>`).join('') + '</div>';
  }
  const last = plan.wps.length ? plan.wps[plan.wps.length - 1] : plan.start;
  const near = pois.filter(p => !plan.wps.some(w => w.poi === p.id)).map(p => ({ p, d: hav(p, last) })).filter(o => o.d < 8000).sort((a, b) => a.d - b.d).slice(0, 8);
  if (near.length) html += '<h3 class="mini-h">נקודות עניין קרובות</h3><div class="poichips">' + near.map(o => `<button class="chip" data-addpoi="${esc(o.p.id)}">${poiIcon(o.p.type, 8)}${esc(o.p.name)}</button>`).join('') + '</div>';
  let s = null;
  if (pieces.length) {
    s = graph.stats(pieces);
    const keys = graph.edgeKeysOf(pieces);
    const roadM = pieces.reduce((a, p) => a + (graph.edges[p.e].type === 'road' ? Math.abs(p.t1 - p.t0) : 0), 0);
    html += statsHTML(s, 'רכיבות בממוצע', num(graph.popularity(keys)));
    if (fail) html += '<div class="warn">חלק מהנקודות לא מחוברות לרשת השבילים, ולכן דילגנו עליהן.</div>';
    if (level !== null && s.diff > level) html += '<div class="warn">אין דרך לחבר את הנקודות בלי קטעים ברמה גבוהה מהרמה שבחרתם.</div>';
    if (roadM > 500) html += `<div class="warn">המסלול כולל ${km(roadM)} ק״מ על כבישים.</div>`;
    html += profile(s.g) +
      `<div class="actions"><button class="btn ghost small" id="pOpt"${plan.wps.length < 2 ? ' disabled' : ''}>סדר מומלץ</button><button class="btn ghost small" id="pUndo"${plan.hist.length ? '' : ' disabled'}>בטל אחרון</button><button class="btn ghost small" id="pClear">נקה</button></div>` +
      '<div class="save-row"><input id="pName" placeholder="שם למסלול" aria-label="שם למסלול" maxlength="60"><button class="btn ghost small" id="pSave">שמור</button></div>' +
      '<div class="actions" style="margin-top:10px"><button class="btn plan" id="pRide">רכיבה עם המסלול</button></div>';
  } else if (plan.wps.length && fail) {
    html += '<div class="warn">לא מצאנו חיבור בשבילים בין הנקודות. נסו נקודות אחרות.</div>';
  }
  openSheet(html);
  $('#pClose').onclick = goMap;
  if ($('#pLoop')) $('#pLoop').onclick = () => {
    snapshot(); plan.loop = !plan.loop; renderPlan(plan.loop);
    if (plan.loop && !plan.wps.length) toast('בחרו נקודה אחת לפחות, או קבלו הצעה ללולאה לפי אורך.');
  };
  if ($('#pStart')) $('#pStart').onclick = () => { plan.pickStart = !plan.pickStart; renderPlan(); };
  if ($('#pMe')) $('#pMe').onclick = () => useMyLocation();
  sheet.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => { snapshot(); plan.wps.splice(+b.dataset.rm, 1); renderPlan(); }; });
  sheet.querySelectorAll('[data-loop]').forEach(b => { b.onclick = () => suggestLoop(+b.dataset.loop); });
  sheet.querySelectorAll('[data-addpoi]').forEach(b => { b.onclick = () => { const p = pois.find(x => x.id === b.dataset.addpoi); if (p) addPoi(p); }; });
  if (pieces.length) {
    $('#pOpt').onclick = optimizeOrder;
    $('#pUndo').onclick = () => { if (!plan.hist.length) return; const st = JSON.parse(plan.hist.pop()); Object.assign(plan, st); renderPlan(); };
    $('#pClear').onclick = () => { const st = plan.start; plan = newPlan(); if (st) plan.start = st; renderPlan(); };
    $('#pRide').onclick = () => startRide({ withPlan: true, name: $('#pName').value.trim() || 'מסלול מתוכנן', planLen: s.len });
    $('#pSave').onclick = () => savePlan($('#pName').value.trim(), pieces, s);
    if (doFit) fitLL(g.map(p => graph.toLL(p.x, p.y)), sheetPad());
  }
}
async function savePlan(name, pieces, s) {
  if (!session) { toast('כדי לשמור מסלול צריך להתחבר בלשונית שלי.'); return; }
  name = name || 'מסלול ' + fmtDate(Date.now());
  const data = { start: plan.start, wps: plan.wps, loop: plan.loop, edges: graph.edgeKeysOf(pieces), diff: s.diff };
  try { await api.savePlan({ name, data, length_m: Math.round(s.len) }); toast(`המסלול ${name} נשמר בלשונית שלי.`); }
  catch (e) { toast('השמירה נכשלה. בדקו את החיבור ונסו שוב.'); console.error(e); }
}
function loadPlan(data, name) {
  plan = { start: data.start, wps: data.wps || [], loop: !!data.loop, hist: [], pickStart: false };
  goPlan(true);
  if (name) setTimeout(() => { const i = $('#pName'); if (i) i.value = name; }, 0);
}

// ------------------------------------------------------------------ ride recording
function openRideSheet() {
  if (pending) { showPending(); return; }
  const hasPlan = plan && plan.wps.length && computePlan().pieces.length;
  openSheet(
    `<div class="sh-head"><h2>רכיבה</h2><button class="icon-btn" id="rClose" aria-label="סגירה">${closeIcon()}</button></div>` +
    '<p class="hint">greatride מקליט את המסלול כל עוד המסך פתוח. בסיום תבחרו אם לשתף את הרכיבה למפה.</p>' +
    '<div class="actions">' + (hasPlan ? '<button class="btn plan" id="rPlan">רכיבה עם המסלול המתוכנן</button>' : '') +
    `<button class="btn ${hasPlan ? 'ghost' : 'primary'}" id="rFree">הקלטה חופשית</button></div>` +
    '<p class="hint" style="margin-top:12px">רוכבים עם שעון או אפליקציה אחרת? אפשר להעלות קובץ GPX בלשונית שלי.</p>'
  );
  $('#rClose').onclick = () => { closeSheet(); setTab('map'); };
  if ($('#rPlan')) $('#rPlan').onclick = () => startRide({ withPlan: true, name: 'רכיבה מתוכננת', planLen: graph.stats(computePlan().pieces).len });
  $('#rFree').onclick = () => startRide({ withPlan: false, name: 'רכיבה ' + fmtDate(Date.now()) });
}
async function keepAwake() {
  try { if ('wakeLock' in navigator && ride) ride.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* not available */ }
}
function startRide(opts) {
  if (!('geolocation' in navigator)) { toast('הדפדפן לא תומך במיקום.'); return; }
  closePanels(); setTab('ride');
  ride = { ...opts, pts: [], dist: 0, started: Date.now(), paused: false, pausedMs: 0, pauseAt: 0, watch: null, wake: null };
  setMode('ride');
  sheet.classList.remove('open'); setSel(null);
  if (!opts.withPlan) showPlan(false);
  $('#hudName').textContent = opts.name;
  $('#hBarWrap').style.display = opts.withPlan ? '' : 'none';
  $('#hud').classList.add('show');
  $('#hPause').textContent = 'השהה';
  if (layersAdded) map.getSource('track').setData(emptyFC());
  keepAwake();
  ride.watch = navigator.geolocation.watchPosition(onPos, err => {
    if (err.code === 1) { toast('אין הרשאת מיקום. אשרו גישה למיקום כדי להקליט רכיבה.', 7000); stopRide(true); }
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  ride.timer = setInterval(updateHud, 1000);
}
function onPos(p) {
  if (!ride || ride.paused) return;
  const c = p.coords;
  userLL = [c.longitude, c.latitude];
  if (c.accuracy > 35) return;
  const pt = { lat: c.latitude, lon: c.longitude, ele: Number.isFinite(c.altitude) ? c.altitude : null, t: p.timestamp };
  const q = ride.pts[ride.pts.length - 1];
  if (q) { const d = hav(q, pt); if (d < 3) return; ride.dist += d; }
  ride.pts.push(pt);
  ride.speed = Number.isFinite(c.speed) && c.speed !== null ? c.speed * 3.6 : null;
  if (ride.pts.length % 15 === 0) LS.set('ride_backup', { name: ride.name, pts: ride.pts });
  if (layersAdded) map.getSource('track').setData(lineFC(ride.pts.map(x => [x.lon, x.lat])));
  if (Date.now() - lastUserMove > 6000) map.easeTo({ center: [pt.lon, pt.lat], zoom: Math.max(map.getZoom(), 14.5), duration: 600 });
  updateHud();
}
function updateHud() {
  if (!ride) return;
  const ms = (ride.paused ? ride.pauseAt : Date.now()) - ride.started - ride.pausedMs;
  $('#hDist').textContent = km(ride.dist);
  $('#hTime').textContent = fmtH(ms / 3600000);
  $('#hSpd').textContent = ride.paused || ride.speed === null || ride.speed === undefined ? '0' : Math.round(ride.speed);
  if (ride.withPlan && ride.planLen) $('#hBar').style.width = Math.min(100, ride.dist / ride.planLen * 100).toFixed(1) + '%';
}
function stopRide(discard) {
  if (!ride) return;
  navigator.geolocation.clearWatch(ride.watch);
  clearInterval(ride.timer);
  try { if (ride.wake) ride.wake.release(); } catch (e) { /* ignore */ }
  const r = ride; ride = null;
  $('#hud').classList.remove('show');
  if (layersAdded) map.getSource('track').setData(emptyFC());
  setMode('browse'); setTab('map');
  LS.del('ride_backup');
  if (!discard) finishRide(r.pts, 'app', r.name);
}
$('#hPause').onclick = () => {
  if (!ride) return;
  if (ride.paused) { ride.pausedMs += Date.now() - ride.pauseAt; ride.paused = false; $('#hPause').textContent = 'השהה'; }
  else { ride.paused = true; ride.pauseAt = Date.now(); $('#hPause').textContent = 'המשך'; }
  updateHud();
};
$('#hEnd').onclick = () => stopRide(false);
document.addEventListener('visibilitychange', () => { if (ride && document.visibilityState === 'visible') keepAwake(); });

function finishRide(rawPts, source, name) {
  const pts = cleanTrack(rawPts);
  const st = trackStats(pts);
  if (st.len < 300) { toast('הרכיבה קצרה מדי לשמירה (פחות מ־300 מ׳).'); return; }
  const m = matchTrack(graph, pts);
  pending = { name, source, len: st.len, up: st.up, duration: st.duration, avgKmh: st.avgKmh, ridden_at: st.startTime || new Date().toISOString(),
    edges: m.edges, ratio: m.matchedRatio };
  LS.set('pending', pending);
  showPending();
}
function showPending() {
  const p = pending; if (!p) return;
  closePanels(); setTab('ride');
  const car = p.avgKmh && p.avgKmh > 40;
  let html = `<div class="sh-head"><h2>${p.source === 'gpx' ? 'רכיבה מקובץ GPX' : 'הרכיבה הסתיימה'}</h2></div>` +
    `<div class="stats"><div class="stat"><div class="v">${km(p.len)}</div><div class="k">ק״מ</div></div><div class="stat"><div class="v">${p.up === null || p.up === undefined ? '–' : num(p.up)}</div><div class="k">מ׳ טיפוס</div></div><div class="stat"><div class="v">${p.duration ? fmtH(p.duration / 3600) : '–'}</div><div class="k">שעות</div></div><div class="stat"><div class="v">${p.edges.length}</div><div class="k">קטעים</div></div></div>`;
  if (car) html += '<div class="warn">המהירות הממוצעת גבוהה מרכיבת אופני שטח, ולכן אפשר לשמור את הרכיבה רק כפרטית.</div>';
  else if (p.ratio < 0.4) html += '<div class="warn">רוב הרכיבה לא עברה על שבילים שבמפה, ולכן רק חלק קטן ממנה ייספר.</div>';
  if (!api.enabled()) {
    html += '<div class="warn">החיבור לשרת לא הוגדר, ולכן אי אפשר לשמור רכיבות. ראו את המדריך.</div>';
  } else if (!session) {
    html += '<p class="hint">כדי לשמור את הרכיבה צריך להתחבר. הרכיבה תחכה במכשיר עד שתתחברו.</p>' + loginForm('pl');
  } else {
    html += '<h3 class="mini-h">לשתף את הרכיבה למפה?</h3><p class="hint">רכיבה משותפת מוסיפה רכיבה לכל קטע שעברתם, וכך הקווים במפה מתעבים לפי השבילים שרוכבים בהם. נשמרים רק הקטעים, בלי המסלול עצמו, ותחילת הרכיבה וסופה לא נספרים.</p>' +
      `<div class="save-row"><input id="rName" value="${esc(p.name)}" aria-label="שם הרכיבה" maxlength="60"></div>` +
      `<div class="actions" style="margin-top:10px">${car ? '' : '<button class="btn plan" id="shareBtn">שתף למפה</button>'}<button class="btn ghost" id="privBtn">שמור פרטי</button></div>`;
  }
  html += '<div class="actions" style="margin-top:8px"><button class="btn ghost small" id="dropBtn">מחק את הרכיבה</button></div>';
  openSheet(html);
  bindLogin('pl');
  if ($('#shareBtn')) $('#shareBtn').onclick = () => submitPending(true);
  if ($('#privBtn')) $('#privBtn').onclick = () => submitPending(false);
  $('#dropBtn').onclick = () => { pending = null; LS.del('pending'); closeSheet(); setTab('map'); toast('הרכיבה נמחקה.'); };
}
async function submitPending(shared) {
  const p = pending; if (!p) return;
  const name = ($('#rName') && $('#rName').value.trim()) || p.name;
  try {
    await api.submitRide({ name, ridden_at: p.ridden_at, length: Math.round(p.len), climb: p.up === null ? null : Math.round(p.up),
      duration: p.duration, shared, source: p.source, edges: p.edges });
    pending = null; LS.del('pending');
    closeSheet(); setTab('map');
    toast(shared ? `הרכיבה שותפה: ${p.edges.length} קטעים קיבלו רכיבה נוספת.` : 'הרכיבה נשמרה כפרטית.');
    if (shared) refreshCounts();
  } catch (e) {
    console.error(e);
    toast('השמירה נכשלה. הרכיבה נשמרה במכשיר, נסו שוב כשיש קליטה.', 6000);
  }
}

// ------------------------------------------------------------------ auth
function loginForm(id) {
  return `<div class="login"><input type="email" id="${id}Email" placeholder="כתובת מייל" aria-label="כתובת מייל" autocomplete="email" inputmode="email"><button class="btn plan small" id="${id}Send">שלחו לי קישור</button></div><div id="${id}Msg"></div>`;
}
function bindLogin(id) {
  const b = $('#' + id + 'Send'); if (!b) return;
  b.onclick = async () => {
    const email = $('#' + id + 'Email').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { toast('הקלידו כתובת מייל תקינה.'); return; }
    b.disabled = true;
    try { await api.signIn(email); $('#' + id + 'Msg').innerHTML = '<div class="okmsg">שלחנו קישור התחברות למייל. פתחו אותו בטלפון הזה כדי להתחבר.</div>'; }
    catch (e) { toast('שליחת הקישור נכשלה. נסו שוב בעוד דקה.'); b.disabled = false; }
  };
}
async function onSession(s) {
  const was = !!session; session = s; admin = false;
  if (s) {
    try { admin = await api.isAdmin(s.user.id); } catch (e) { /* ignore */ }
    try {
      const l = await api.getLevel(s.user.id);
      if (l !== null && l !== undefined) { level = l; LS.set('lvl', l); if (graph) { graph.setLevel(l); } $('#onb').classList.remove('show'); }
      else if (level !== null) api.setLevel(s.user.id, level).catch(() => {});
    } catch (e) { /* ignore */ }
    if (!was && pending) showPending();
  }
  if ($('#mine').classList.contains('show')) renderMine();
}

// ------------------------------------------------------------------ discover
async function renderDiscover() {
  const P = $('#discover');
  P.innerHTML = '<h2>מסלולים מומלצים</h2><p class="lead">טוען…</p>';
  if (!api.enabled() || !graph) { P.innerHTML = '<h2>מסלולים מומלצים</h2><div class="empty">החיבור לשרת לא הוגדר, ולכן אין עדיין מסלולים מומלצים.</div>'; return; }
  let list = [];
  try { list = await api.publicPlans(); } catch (e) { console.warn(e); }
  const me = userLL ? { lon: userLL[0], lat: userLL[1] } : null;
  const rows = list.filter(r => r.data && r.data.start).map(r => ({ ...r, pop: graph.popularity(r.data.edges || []), dist: me ? hav(me, r.data.start) : null, diff: r.data.diff || 0 }))
    .filter(r => (filters.lvl === 'all' || r.diff === filters.lvl) && (!r.length_m || r.length_m / 1000 <= filters.max) && (!filters.loop || r.data.loop))
    .sort((a, b) => (b.pop - a.pop) || ((a.dist ?? 0) - (b.dist ?? 0)));
  const chip = (v, label, icon = '') => `<button class="chip" data-lvlf="${v}" aria-pressed="${filters.lvl === v}">${icon}${label}</button>`;
  let html = '<h2>מסלולים מומלצים</h2><p class="lead">מדורגים לפי מספר הרכיבות בשנה האחרונה בשבילים שלהם, ואחר כך לפי המרחק ממך.</p>' +
    '<div class="chips">' + chip('all', 'כל הרמות') + chip(0, 'קל', diIcon(0, 12)) + chip(1, 'בינוני', diIcon(1, 12)) + chip(2, 'מאתגר', diIcon(2, 12)) +
    `<button class="chip" id="loopF" aria-pressed="${filters.loop}">מעגלי בלבד</button></div>` +
    `<div class="range"><label for="maxR">אורך מרבי</label><input type="range" id="maxR" min="5" max="80" step="5" value="${filters.max}"><output id="maxO">${filters.max} ק״מ</output></div><div class="rlist">`;
  if (!rows.length) html += `<div class="empty">${list.length ? 'אין מסלולים שמתאימים לסינון.' : 'עוד לא פורסמו מסלולים מומלצים. מנהלי greatride יכולים לפרסם מסלול שמור מלשונית שלי.'}</div>`;
  rows.forEach(r => {
    const w = widthFor(r.pop);
    html += `<button class="rcard" data-plan="${r.id}"><div class="rc-top">${diIcon(r.diff)}<span class="rc-name">${esc(r.name)}</span>${r.dist !== null ? `<span class="rc-dist">${km(r.dist)} ק״מ ממך</span>` : ''}</div>` +
      `<div class="rc-pop"><svg width="56" height="12" aria-hidden="true"><line x1="5" y1="6" x2="51" y2="6" stroke="${DCOL[r.diff]}" stroke-width="${w}" stroke-linecap="round"/></svg><span>${num(r.pop)} רכיבות בממוצע בשנה האחרונה</span></div>` +
      `<div class="rc-meta">${r.length_m ? km(r.length_m) + ' ק״מ, ' : ''}${r.data.loop ? 'מעגלי' : 'קווי'}${level !== null && r.diff <= level ? ' <span class="tag">מתאים לרמה שלך</span>' : ''}</div></button>`;
  });
  html += '</div>';
  P.innerHTML = html;
  P.querySelectorAll('[data-lvlf]').forEach(b => { b.onclick = () => { filters.lvl = b.dataset.lvlf === 'all' ? 'all' : +b.dataset.lvlf; renderDiscover(); }; });
  $('#loopF').onclick = () => { filters.loop = !filters.loop; renderDiscover(); };
  $('#maxR').oninput = function () { filters.max = +this.value; $('#maxO').textContent = this.value + ' ק״מ'; };
  $('#maxR').onchange = renderDiscover;
  P.querySelectorAll('[data-plan]').forEach(b => { b.onclick = () => { const r = rows.find(x => String(x.id) === b.dataset.plan); if (r) loadPlan(r.data, r.name); }; });
}

// ------------------------------------------------------------------ mine
async function renderMine() {
  const P = $('#mine');
  let html = '<h2>שלי</h2>';
  if (!api.enabled()) html += '<div class="warn">החיבור לשרת לא הוגדר. אפשר לתכנן מסלולים, אבל לא לשמור רכיבות.</div>';
  else if (!session) html += '<h3>התחברות</h3><p class="lead">מתחברים עם כתובת מייל, בלי סיסמה. שולחים לכם קישור, ופותחים אותו בטלפון הזה.</p>' + loginForm('mn');
  else html += `<h3>החשבון שלי</h3><div class="mrow"><div class="t"><b>${esc(session.user.email)}</b><span>${admin ? 'מנהל/ת greatride' : 'מחובר/ת'}</span></div><button class="btn ghost small" id="logout">התנתקות</button></div>`;
  html += '<h3>רמת רכיבה</h3><div class="seg">' + [0, 1, 2].map(l => `<button class="chip" data-lvl="${l}" aria-pressed="${level === l}">${diIcon(l, 12)}${['מתחילים', 'בינוניים', 'מתקדמים'][l]}</button>`).join('') + '</div>';
  if (pending) html += '<h3>רכיבה שלא נשמרה</h3><div class="actions"><button class="btn plan" id="openPending">השלמת השמירה</button></div>';
  html += '<h3>העלאת רכיבה</h3><p class="lead">רכבתם עם שעון או עם אפליקציה אחרת? העלו קובץ GPX כדי שהרכיבה תיספר במפה.</p><label class="btn ghost file" for="gpx">בחירת קובץ GPX<input type="file" id="gpx" accept=".gpx,application/gpx+xml,application/xml,text/xml"></label>';
  if (session) {
    html += '<h3>המסלולים שלי</h3><div id="myPlans" class="lead">טוען…</div><h3>הרכיבות שלי</h3><div id="myRides" class="lead">טוען…</div>';
  }
  P.innerHTML = html;
  bindLogin('mn');
  if ($('#logout')) $('#logout').onclick = async () => { await api.signOut(); toast('התנתקתם.'); };
  P.querySelectorAll('[data-lvl]').forEach(b => { b.onclick = () => setLevel(+b.dataset.lvl); });
  if ($('#openPending')) $('#openPending').onclick = showPending;
  $('#gpx').addEventListener('change', async ev => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    if (!graph) { toast('נתוני השבילים עוד לא נטענו.'); return; }
    try {
      const pts = parseGPX(await f.text());
      if (pts.length < 2) { toast('לא נמצאו נקודות מסלול בקובץ. בדקו שזה קובץ GPX של רכיבה.'); return; }
      finishRide(pts, 'gpx', f.name.replace(/\.gpx$/i, ''));
    } catch (e) { toast('לא ניתן לקרוא את הקובץ. נסו קובץ GPX אחר.'); }
  });
  if (!session) return;
  try {
    const plans = await api.myPlans(session.user.id);
    $('#myPlans').innerHTML = plans.length ? plans.map(p => `<div class="mrow"><div class="t"><b>${esc(p.name)}</b><span>${p.length_m ? km(p.length_m) + ' ק״מ, ' : ''}${fmtDate(p.created_at)}${p.is_public ? ', מומלץ לכולם' : ''}</span></div>` +
      (admin ? `<button class="btn ghost small" data-pub="${p.id}" data-v="${!p.is_public}">${p.is_public ? 'הסר מהמומלצים' : 'פרסם כמומלץ'}</button>` : '') +
      `<button class="btn ghost small" data-open="${p.id}">פתח</button><button class="icon-btn" data-delp="${p.id}" aria-label="מחיקת ${esc(p.name)}">${closeIcon()}</button></div>`).join('')
      : '<div class="empty">עוד לא שמרתם מסלול. בנו מסלול בלשונית תכנון ולחצו שמור.</div>';
    $('#myPlans').className = '';
    P.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => { const p = plans.find(x => String(x.id) === b.dataset.open); if (p) loadPlan(p.data, p.name); }; });
    P.querySelectorAll('[data-delp]').forEach(b => { b.onclick = async () => { if (!confirm('למחוק את המסלול?')) return; await api.deletePlan(+b.dataset.delp); renderMine(); }; });
    P.querySelectorAll('[data-pub]').forEach(b => { b.onclick = async () => { try { await api.setPlanPublic(+b.dataset.pub, b.dataset.v === 'true'); renderMine(); } catch (e) { toast('רק מנהלים יכולים לפרסם מסלולים.'); } }; });
  } catch (e) { $('#myPlans').textContent = 'לא ניתן לטעון את המסלולים.'; }
  try {
    const rides = await api.myRides();
    $('#myRides').innerHTML = rides.length ? rides.map(r => `<div class="mrow"><div class="t"><b>${esc(r.name || 'רכיבה')}</b><span>${r.length_m ? km(r.length_m) + ' ק״מ, ' : ''}${fmtDate(r.ridden_at)}${r.source === 'gpx' ? ', מקובץ GPX' : ''}</span></div>` +
      `<button class="btn ghost small" data-share="${r.id}" data-v="${!r.shared}">${r.shared ? 'משותפת' : 'פרטית'}</button><button class="icon-btn" data-delr="${r.id}" aria-label="מחיקת הרכיבה">${closeIcon()}</button></div>`).join('')
      : '<div class="empty">אין עדיין רכיבות. התחילו רכיבה בלשונית רכיבה או העלו קובץ GPX.</div>';
    $('#myRides').className = '';
    P.querySelectorAll('[data-share]').forEach(b => { b.onclick = async () => { await api.setRideShared(+b.dataset.share, b.dataset.v === 'true'); refreshCounts(); renderMine(); toast(b.dataset.v === 'true' ? 'הרכיבה שותפה למפה.' : 'הרכיבה הפכה לפרטית והוסרה מהספירה.'); }; });
    P.querySelectorAll('[data-delr]').forEach(b => { b.onclick = async () => { if (!confirm('למחוק את הרכיבה?')) return; await api.deleteRide(+b.dataset.delr); refreshCounts(); renderMine(); }; });
  } catch (e) { $('#myRides').textContent = 'לא ניתן לטעון את הרכיבות.'; }
}
function setLevel(l) {
  level = l; LS.set('lvl', l);
  if (graph) { graph.setLevel(l); planCache = null; }
  if (session) api.setLevel(session.user.id, l).catch(() => {});
  if ($('#mine').classList.contains('show')) renderMine();
}

// ------------------------------------------------------------------ navigation
function goMap() {
  closePanels(); setTab('map');
  if (plan) plan.pickStart = false;
  if (mode === 'plan') { setMode('browse'); sheet.classList.remove('open'); }
}
function goPlan(doFit) {
  if (!graph) { toast('נתוני השבילים עוד לא נטענו.'); return; }
  closePanels(); setTab('plan'); setSel(null); setMode('plan');
  if (!plan) plan = newPlan();
  renderPlan(doFit);
}
document.querySelectorAll('.tab').forEach(t => {
  t.onclick = () => {
    if (mode === 'ride') return;
    const n = t.dataset.tab;
    if (n === 'map') goMap();
    else if (n === 'plan') goPlan();
    else if (n === 'ride') { closePanels(); if (mode === 'plan') setMode('browse'); setTab('ride'); if (!graph) { toast('נתוני השבילים עוד לא נטענו.'); return; } openRideSheet(); }
    else {
      if (mode === 'plan') setMode('browse');
      sheet.classList.remove('open'); setSel(null);
      closePanels(); setTab(n);
      $('#' + n).classList.add('show'); $('#' + n).scrollTop = 0;
      if (n === 'discover') renderDiscover(); else renderMine();
    }
  };
});
$('#zin').onclick = () => map && map.zoomIn();
$('#zout').onclick = () => map && map.zoomOut();
$('#locate').onclick = () => { if (geo) geo.trigger(); };
$('#legendBtn').onclick = function () { const l = $('#legend'), on = !l.classList.contains('show'); l.classList.toggle('show', on); this.setAttribute('aria-expanded', on); };
$('#legendD').innerHTML = [0, 1, 2].map(d => `<div class="row">${diIcon(d, 18)}${LVL[d]}</div>`).join('');
$('#legendP').innerHTML = Object.keys(POI_T).map(k => `<div class="row">${poiIcon(k, 8)}${POI_T[k].label}</div>`).join('');
updateWidth();

document.querySelectorAll('.lvl button').forEach(b => {
  b.onclick = () => {
    setLevel(+b.dataset.lvl);
    $('#onb').classList.remove('show');
    toast('הקישו על קו במפה כדי לראות קטע. קווים עבים יותר הם שבילים שרוכבים בהם יותר.');
  };
});

// ------------------------------------------------------------------ start
(async function start() {
  if (level === null) $('#onb').classList.add('show');
  if (typeof maplibregl === 'undefined') { $('#loading').textContent = 'לא ניתן לטעון את רכיב המפה. בדקו את החיבור לאינטרנט.'; return; }
  initMap();
  if (api.init(CFG)) {
    api.onAuth(s => onSession(s));
    onSession(await api.getSession());
  }
  await loadData();
  const backup = LS.get('ride_backup', null);
  if (backup && backup.pts && backup.pts.length > 10 && !pending) {
    LS.del('ride_backup');
    finishRide(backup.pts, 'app', backup.name || 'רכיבה שנקטעה');
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
