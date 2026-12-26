// greatride – רשת השבילים, הצמדה לשביל וחישוב מסלולים (בצד הלקוח)

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, topK = k[0], topV = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      while (true) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return [topK, topV];
  }
}

const TYPE_FACTOR = { single: 1, dirt: 1, paved: 1.1, road: 1.6 };

export class Graph {
  constructor(net) {
    this.version = net.generated || '';
    const [, S, , N] = net.bbox;
    const lat0 = (S + N) / 2;
    this.bbox = net.bbox;
    this.kx = 111320 * Math.cos(lat0 * Math.PI / 180);
    this.ky = 110540;
    this.hasDem = !!net.dem;
    this.nNodes = net.nodes;
    this.nodeX = new Float64Array(this.nNodes);
    this.nodeY = new Float64Array(this.nNodes);
    this.edges = net.edges.map((r, i) => {
      const g = r.g, n = g.length / 3;
      const xy = new Float64Array(2 * n), ele = new Float32Array(n), cum = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        xy[2 * k] = g[3 * k] * this.kx;
        xy[2 * k + 1] = g[3 * k + 1] * this.ky;
        ele[k] = g[3 * k + 2];
        if (k) cum[k] = cum[k - 1] + Math.hypot(xy[2 * k] - xy[2 * k - 2], xy[2 * k + 1] - xy[2 * k - 1]);
      }
      const e = { id: i, key: r.k, a: r.a, b: r.b, len: Math.max(cum[n - 1], 0.5), diff: r.d, type: r.t,
        name: r.n || '', xy, ele, cum, n };
      this.nodeX[r.a] = xy[0]; this.nodeY[r.a] = xy[1];
      this.nodeX[r.b] = xy[2 * n - 2]; this.nodeY[r.b] = xy[2 * n - 1];
      return e;
    });
    this.byKey = new Map(this.edges.map(e => [e.key, e.id]));
    const deg = new Int32Array(this.nNodes);
    for (const e of this.edges) { deg[e.a]++; deg[e.b]++; }
    this.deg = deg;
    this.adjStart = new Int32Array(this.nNodes + 1);
    for (let i = 0; i < this.nNodes; i++) this.adjStart[i + 1] = this.adjStart[i] + deg[i];
    this.adjE = new Int32Array(this.adjStart[this.nNodes]);
    const fill = this.adjStart.slice(0, this.nNodes);
    for (const e of this.edges) { this.adjE[fill[e.a]++] = e.id; this.adjE[fill[e.b]++] = e.id; }
    this.rides = new Int32Array(this.edges.length);
    this.popRef = 5;
    this.level = null;
    this.cost = new Float64Array(this.edges.length);
    this.updateCosts();
    this.buildIndex();
  }

  // ---------------------------------------------------------- weights
  setCounts(map) {
    this.rides.fill(0);
    map.forEach((n, k) => { const id = this.byKey.get(k); if (id !== undefined) this.rides[id] = n; });
    const nz = Array.from(this.rides).filter(v => v > 0).sort((a, b) => a - b);
    this.popRef = Math.max(5, nz.length ? nz[Math.floor(nz.length * 0.9)] : 5);
    this.updateCosts();
  }
  setLevel(l) { this.level = (l === null || l === undefined) ? null : +l; this.updateCosts(); }
  updateCosts() {
    for (const e of this.edges) {
      let c = e.len * (TYPE_FACTOR[e.type] || 1.2);
      c *= 1 - 0.3 * Math.min(1, this.rides[e.id] / this.popRef);
      if (this.level !== null && e.diff > this.level) c *= 1.8;
      this.cost[e.id] = c;
    }
  }

  // ---------------------------------------------------------- coordinates
  toXY(lon, lat) { return [lon * this.kx, lat * this.ky]; }
  toLL(x, y) { return [x / this.kx, y / this.ky]; }
  nodeLL(v) { return [this.nodeX[v] / this.kx, this.nodeY[v] / this.ky]; }
  lineLL(e) {
    const out = [];
    for (let k = 0; k < e.n; k++) out.push([+(e.xy[2 * k] / this.kx).toFixed(6), +(e.xy[2 * k + 1] / this.ky).toFixed(6)]);
    return out;
  }
  inBbox(lon, lat, pad = 0.02) {
    const [W, S, E, N] = this.bbox;
    return lon >= W - pad && lon <= E + pad && lat >= S - pad && lat <= N + pad;
  }

  // ---------------------------------------------------------- spatial index
  buildIndex() {
    const C = this.cell = 150;
    this.grid = new Map();
    for (const e of this.edges) {
      for (let k = 1; k < e.n; k++) {
        const x0 = Math.min(e.xy[2 * k - 2], e.xy[2 * k]), x1 = Math.max(e.xy[2 * k - 2], e.xy[2 * k]);
        const y0 = Math.min(e.xy[2 * k - 1], e.xy[2 * k + 1]), y1 = Math.max(e.xy[2 * k - 1], e.xy[2 * k + 1]);
        for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++) {
          for (let cy = Math.floor(y0 / C); cy <= Math.floor(y1 / C); cy++) {
            const key = cx * 100000 + cy;
            let a = this.grid.get(key);
            if (!a) this.grid.set(key, a = []);
            a.push(e.id, k);
          }
        }
      }
    }
  }
  snapXY(x, y, maxDist = 3000, filter = null) {
    const C = this.cell, cx = Math.floor(x / C), cy = Math.floor(y / C);
    let best = null;
    const maxR = Math.ceil(maxDist / C) + 1;
    for (let r = 0; r <= maxR; r++) {
      for (let i = cx - r; i <= cx + r; i++) {
        for (let j = cy - r; j <= cy + r; j++) {
          if (Math.max(Math.abs(i - cx), Math.abs(j - cy)) !== r) continue;
          const a = this.grid.get(i * 100000 + j);
          if (!a) continue;
          for (let q = 0; q < a.length; q += 2) {
            const e = this.edges[a[q]], k = a[q + 1];
            if (filter && !filter(e)) continue;
            const ax = e.xy[2 * k - 2], ay = e.xy[2 * k - 1], bx = e.xy[2 * k], by = e.xy[2 * k + 1];
            const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
            const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
            const px = ax + dx * u, py = ay + dy * u, d = Math.hypot(x - px, y - py);
            if (!best || d < best.d) best = { e: e.id, t: e.cum[k - 1] + u * Math.sqrt(l2), x: px, y: py, d };
          }
        }
      }
      if (best && best.d <= r * C) break;
    }
    if (!best || best.d > maxDist) return null;
    const [lon, lat] = this.toLL(best.x, best.y);
    best.lon = lon; best.lat = lat;
    return best;
  }
  snap(lon, lat, maxDist = 3000, filter = null) {
    const [x, y] = this.toXY(lon, lat);
    return this.snapXY(x, y, maxDist, filter);
  }

  // ---------------------------------------------------------- shortest paths
  dijkstra(src, { targets = null, maxCost = Infinity } = {}) {
    const N = this.nNodes;
    const dist = new Float64Array(N).fill(Infinity), prevE = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    dist[src] = 0;
    const h = new Heap(); h.push(0, src);
    const remaining = targets ? new Set(targets) : null;
    while (h.size) {
      const [d, u] = h.pop();
      if (done[u]) continue;
      done[u] = 1;
      if (d > maxCost) break;
      if (remaining) { remaining.delete(u); if (!remaining.size) break; }
      for (let i = this.adjStart[u]; i < this.adjStart[u + 1]; i++) {
        const eid = this.adjE[i], e = this.edges[eid], v = e.a === u ? e.b : e.a;
        const nd = d + this.cost[eid];
        if (nd < dist[v]) { dist[v] = nd; prevE[v] = eid; h.push(nd, v); }
      }
    }
    return { src, dist, prevE };
  }
  pathTo(res, to) {
    if (!(res.dist[to] < Infinity)) return null;
    const segs = [];
    let c = to, guard = 0;
    while (c !== res.src) {
      const eid = res.prevE[c];
      if (eid < 0 || guard++ > 200000) return null;
      const e = this.edges[eid], from = e.a === c ? e.b : e.a;
      segs.unshift({ e: eid, dir: e.a === from ? 1 : -1 });
      c = from;
    }
    return segs;
  }
  toPieces(segs) {
    return segs.map(s => { const L = this.edges[s.e].len; return { e: s.e, t0: s.dir === 1 ? 0 : L, t1: s.dir === 1 ? L : 0 }; });
  }
  // קטע מסלול בין שתי נקודות מוצמדות (כל אחת: קצה + מרחק לאורכו)
  legBetween(P, Q) {
    const eP = this.edges[P.e], eQ = this.edges[Q.e], cP = this.cost[P.e], cQ = this.cost[Q.e];
    let best = null;
    const consider = (c, p) => { if (!best || c < best.cost) best = { cost: c, pieces: p }; };
    if (P.e === Q.e) consider(Math.abs(Q.t - P.t) / eP.len * cP, [{ e: P.e, t0: P.t, t1: Q.t }]);
    const outs = [[eP.a, P.t / eP.len * cP, { e: P.e, t0: P.t, t1: 0 }],
                  [eP.b, (eP.len - P.t) / eP.len * cP, { e: P.e, t0: P.t, t1: eP.len }]];
    const ins = [[eQ.a, Q.t / eQ.len * cQ, { e: Q.e, t0: 0, t1: Q.t }],
                 [eQ.b, (eQ.len - Q.t) / eQ.len * cQ, { e: Q.e, t0: eQ.len, t1: Q.t }]];
    for (const o of outs) {
      const res = this.dijkstra(o[0], { targets: [eQ.a, eQ.b] });
      for (const i of ins) {
        const segs = this.pathTo(res, i[0]);
        if (!segs) continue;
        consider(o[1] + res.dist[i[0]] + i[1], [o[2], ...this.toPieces(segs), i[2]]);
      }
    }
    if (!best) return null;
    best.pieces = best.pieces.filter(p => Math.abs(p.t1 - p.t0) > 0.5);
    return best;
  }

  // ---------------------------------------------------------- geometry & stats
  ptAt(e, t) {
    const c = e.cum; let i = 1;
    while (i < e.n - 1 && c[i] < t) i++;
    const sg = (c[i] - c[i - 1]) || 1, u = Math.max(0, Math.min(1, (t - c[i - 1]) / sg));
    return [e.xy[2 * i - 2] + (e.xy[2 * i] - e.xy[2 * i - 2]) * u, e.xy[2 * i - 1] + (e.xy[2 * i + 1] - e.xy[2 * i - 1]) * u,
      e.ele[i - 1] + (e.ele[i] - e.ele[i - 1]) * u];
  }
  subPoly(e, t0, t1) {
    const lo = Math.min(t0, t1), hi = Math.max(t0, t1), out = [this.ptAt(e, lo)];
    for (let i = 1; i < e.n - 1; i++) if (e.cum[i] > lo && e.cum[i] < hi) out.push([e.xy[2 * i], e.xy[2 * i + 1], e.ele[i]]);
    out.push(this.ptAt(e, hi));
    return t0 <= t1 ? out : out.reverse();
  }
  geom(pieces) {
    const out = []; let dist = 0;
    for (const pc of pieces) {
      this.subPoly(this.edges[pc.e], pc.t0, pc.t1).forEach((p, k) => {
        if (out.length && k === 0) return;
        if (out.length) { const q = out[out.length - 1]; dist += Math.hypot(p[0] - q.x, p[1] - q.y); }
        out.push({ x: p[0], y: p[1], z: p[2], d: dist, e: pc.e });
      });
    }
    return out;
  }
  stats(pieces) {
    const g = this.geom(pieces);
    const up = climb(g.map(p => p.z));
    const len = g.length ? g[g.length - 1].d : 0;
    let diff = 0;
    for (const p of pieces) if (Math.abs(p.t1 - p.t0) > 30) diff = Math.max(diff, this.edges[p.e].diff);
    const spd = [14, 11, 9][diff];
    return { g, len, up, diff, spd, hrs: len / 1000 / spd + up / 600 };
  }
  edgeKeysOf(pieces, minLen = 20) {
    const s = new Set();
    for (const p of pieces) if (Math.abs(p.t1 - p.t0) >= Math.min(minLen, this.edges[p.e].len * 0.5)) s.add(this.edges[p.e].key);
    return [...s];
  }
  popularity(keys) {
    let ws = 0, ls = 0;
    for (const k of keys) {
      const id = this.byKey.get(k); if (id === undefined) continue;
      const e = this.edges[id]; ws += this.rides[id] * e.len; ls += e.len;
    }
    return ls ? ws / ls : 0;
  }

  // ---------------------------------------------------------- loop suggestion
  nodePop(v) { let s = 0; for (let i = this.adjStart[v]; i < this.adjStart[v + 1]; i++) s += this.rides[this.adjE[i]]; return s; }
  suggestLoop(S, target) {
    const eS = this.edges[S.e];
    const sNode = S.t < eS.len / 2 ? eS.a : eS.b;
    const r0 = this.dijkstra(sNode, { maxCost: target * 0.9 });
    const sx = this.nodeX[sNode], sy = this.nodeY[sNode];
    const bins = new Map();
    for (let v = 0; v < this.nNodes; v++) {
      if (this.deg[v] < 3) continue;
      const d = r0.dist[v];
      if (!(d >= target * 0.15 && d <= target * 0.45)) continue;
      const ang = Math.atan2(this.nodeY[v] - sy, this.nodeX[v] - sx);
      const b = Math.min(15, Math.floor((ang + Math.PI) / (2 * Math.PI) * 16));
      const pop = this.nodePop(v) + 1e-3 * Math.random();
      const cur = bins.get(b);
      if (!cur || pop > cur.pop) bins.set(b, { v, pop });
    }
    const C = [...bins.values()].map(o => o.v);
    if (C.length < 2) return null;
    const res = new Map();
    for (const v of C) res.set(v, this.dijkstra(v, { maxCost: target * 0.9 }));
    let best = null;
    for (const a of C) for (const b of C) {
      if (a === b) continue;
      const p1 = this.pathTo(r0, a), p2 = this.pathTo(res.get(a), b), p3 = this.pathTo(res.get(b), sNode);
      if (!p1 || !p2 || !p3) continue;
      let len = 0, over = 0, pop = 0, bad = 0;
      const used = new Set();
      for (const s of [...p1, ...p2, ...p3]) {
        const e = this.edges[s.e];
        len += e.len;
        if (used.has(s.e)) over += e.len;
        used.add(s.e);
        pop += e.len * Math.min(1, this.rides[s.e] / this.popRef);
        if (this.level !== null && e.diff > this.level) bad += e.len;
        if (e.type === 'road') bad += e.len * 0.5;
      }
      if (len < 500) continue;
      const score = Math.abs(len - target) / target + 0.8 * over / len + 0.3 * (1 - pop / len) + 0.8 * bad / len;
      if (!best || score < best.score) best = { score, a, b, len };
    }
    return best ? { a: this.nodeLL(best.a), b: this.nodeLL(best.b), len: best.len } : null;
  }
}

// טיפוס מצטבר עם סף כדי לא לספור רעש של מודל הגובה
export function climb(zs, thr = 3) {
  let up = 0, ref = null;
  for (const z of zs) {
    if (z === null || z === undefined || Number.isNaN(z)) continue;
    if (ref === null) { ref = z; continue; }
    if (z - ref >= thr) { up += z - ref; ref = z; }
    else if (ref - z >= thr) ref = z;
  }
  return up;
}
