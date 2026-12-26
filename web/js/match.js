// greatride – קריאת GPX, ניקוי מסלול GPS והתאמת רכיבה לקטעי השבילים
import { climb } from './graph.js';

export function hav(a, b) {
  const R = 6371000, t = Math.PI / 180;
  const dl = (b.lat - a.lat) * t, dn = (b.lon - a.lon) * t;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function parseGPX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('bad xml');
  let nodes = Array.from(doc.getElementsByTagName('trkpt'));
  if (!nodes.length) nodes = Array.from(doc.getElementsByTagName('rtept'));
  return nodes.map(n => {
    const ele = n.getElementsByTagName('ele')[0], time = n.getElementsByTagName('time')[0];
    return {
      lat: parseFloat(n.getAttribute('lat')), lon: parseFloat(n.getAttribute('lon')),
      ele: ele ? parseFloat(ele.textContent) : null,
      t: time ? Date.parse(time.textContent) : null
    };
  }).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

// מסיר קפיצות GPS (מהירות לא סבירה) ונקודות כפולות
export function cleanTrack(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q) { out.push(p); continue; }
    const d = hav(q, p);
    if (d < 2) continue;
    if (p.t && q.t && p.t > q.t && d / ((p.t - q.t) / 1000) > 25) continue;
    out.push(p);
  }
  return out;
}

export function trackStats(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += hav(pts[i - 1], pts[i]);
  const times = pts.map(p => p.t).filter(Boolean);
  const duration = times.length > 1 ? Math.round((times[times.length - 1] - times[0]) / 1000) : null;
  const eles = pts.map(p => p.ele).filter(v => v !== null && Number.isFinite(v));
  const up = eles.length > pts.length * 0.5 ? climb(eles, 4) : null;
  const avgKmh = duration ? len / duration * 3.6 : null;
  return { len, duration, up, avgKmh, startTime: times.length ? new Date(times[0]).toISOString() : null };
}

// התאמה לקטעים: דגימה כל 10 מ׳, הצמדה לשביל בטווח 25 מ׳.
// 200 המטרים הראשונים והאחרונים לא נספרים, כדי לא לחשוף מאיפה יצאתם ולאן הגעתם.
export function matchTrack(graph, pts, { privacy = 200, radius = 25, step = 10 } = {}) {
  const xy = pts.map(p => graph.toXY(p.lon, p.lat));
  const cum = [0];
  for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  const total = cum[cum.length - 1] || 0;
  if (total < 2 * privacy + 100) return { edges: [], total, matchedRatio: 0 };
  const matched = new Map();
  let i = 1, samples = 0, hits = 0;
  for (let s = privacy; s <= total - privacy; s += step) {
    while (i < cum.length - 1 && cum[i] < s) i++;
    const seg = (cum[i] - cum[i - 1]) || 1, u = (s - cum[i - 1]) / seg;
    const x = xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * u, y = xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * u;
    samples++;
    const sn = graph.snapXY(x, y, radius);
    if (sn) { hits++; matched.set(sn.e, (matched.get(sn.e) || 0) + step); }
  }
  const edges = [];
  matched.forEach((m, id) => {
    const e = graph.edges[id];
    if (m >= Math.min(e.len * 0.5, 100) || (e.len < 30 && m >= step)) edges.push(e.key);
  });
  return { edges, total, matchedRatio: samples ? hits / samples : 0 };
}
