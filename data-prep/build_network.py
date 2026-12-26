#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
greatride – בניית רשת השבילים ונקודות העניין לאזור הפיילוט מתוך OpenStreetMap.

הרצה רגילה (מוריד נתונים מ-OpenStreetMap ומ-Copernicus DEM):
    python build_network.py

אפשרויות:
    --area FILE        קובץ GeoJSON של גבול הפיילוט (ברירת מחדל: pilot_area.geojson)
    --no-dem           בלי נתוני גובה (מהיר, לבדיקה בלבד)
    --trails-only      בלי כבישים עירוניים (רשת קטנה יותר)
    --refresh          להוריד מחדש גם אם יש נתונים שמורים בתיקיית cache
    --ways-json FILE   להשתמש בקובץ Overpass שהורד ידנית במקום להוריד
    --pois-json FILE   כנ"ל לנקודות העניין

פלט: ../web/data/network.json ו-../web/data/pois.json
"""
import argparse
import datetime
import json
import math
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

try:
    import requests
except ImportError:  # pragma: no cover
    sys.exit('חסרה ספריית requests. הריצו: pip install -r requirements.txt')

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'web' / 'data'
CACHE = HERE / 'cache'
OVERPASS = ['https://overpass-api.de/api/interpreter',
            'https://overpass.kumi.systems/api/interpreter']
UA = {'User-Agent': 'greatride-data-prep/0.1'}

TRAILS = ['path', 'track', 'cycleway', 'bridleway', 'footway']
ROADS = ['unclassified', 'residential', 'living_street', 'tertiary', 'service']
UNPAVED = {'unpaved', 'dirt', 'ground', 'gravel', 'fine_gravel', 'compacted', 'earth', 'sand',
           'rock', 'pebblestone', 'grass', 'mud', 'woodchips'}
PAVED = {'asphalt', 'paved', 'concrete', 'paving_stones', 'sett', 'concrete:plates'}
MIN_COMPONENT_M = 1500      # רשתות מבודדות קצרות מזה נמחקות
SIMPLIFY_M = 2.5            # דיוק הפישוט של קווי השבילים
POI_MAX_FROM_TRAIL_M = 300  # נקודת עניין נשמרת רק אם היא קרובה לשביל


# ---------------------------------------------------------------- geometry
def hav(lon1, lat1, lon2, lat2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def line_len(coords):
    return sum(hav(*coords[i - 1], *coords[i]) for i in range(1, len(coords)))


def simplify(coords, tol_m, kx, ky):
    """Douglas-Peucker במטרים, שומר על נקודות הקצה."""
    if len(coords) <= 2:
        return coords
    pts = [(c[0] * kx, c[1] * ky) for c in coords]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        ax, ay = pts[i]
        bx, by = pts[j]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy or 1e-9
        best, bi = -1.0, -1
        for k in range(i + 1, j):
            px, py = pts[k]
            u = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
            d = math.hypot(px - (ax + u * dx), py - (ay + u * dy))
            if d > best:
                best, bi = d, k
        if best > tol_m and bi > 0:
            keep[bi] = True
            stack.append((i, bi))
            stack.append((bi, j))
    return [c for c, k in zip(coords, keep) if k]


def in_ring(x, y, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def in_area(x, y, polys):
    for poly in polys:
        if in_ring(x, y, poly[0]) and not any(in_ring(x, y, h) for h in poly[1:]):
            return True
    return False


def load_area(path):
    gj = json.loads(Path(path).read_text(encoding='utf-8'))
    polys = []

    def add(g):
        if not g:
            return
        if g['type'] == 'Polygon':
            polys.append(g['coordinates'])
        elif g['type'] == 'MultiPolygon':
            polys.extend(g['coordinates'])

    if gj.get('type') == 'FeatureCollection':
        for f in gj['features']:
            add(f.get('geometry'))
    elif gj.get('type') == 'Feature':
        add(gj.get('geometry'))
    else:
        add(gj)
    if not polys:
        sys.exit('לא נמצא פוליגון בקובץ הגבול ' + str(path))
    xs = [c[0] for p in polys for r in p for c in r]
    ys = [c[1] for p in polys for r in p for c in r]
    if not (-180 <= min(xs) and max(xs) <= 180 and -90 <= min(ys) and max(ys) <= 90):
        sys.exit('הקואורדינטות בקובץ הגבול אינן במעלות (WGS84). המירו את הקובץ ל-EPSG:4326 ונסו שוב.')
    return polys, (min(xs), min(ys), max(xs), max(ys))


# ---------------------------------------------------------------- overpass
def overpass(query, name, refresh):
    f = CACHE / f'{name}.json'
    if f.exists() and not refresh:
        print(f'  משתמש בנתונים שמורים: {f.name}')
        return json.loads(f.read_text(encoding='utf-8'))
    for url in OVERPASS:
        for attempt in range(3):
            try:
                print(f'  מוריד מ-{url} ...')
                r = requests.post(url, data={'data': query}, timeout=360, headers=UA)
                if r.status_code == 200:
                    data = r.json()
                    CACHE.mkdir(exist_ok=True)
                    f.write_text(json.dumps(data), encoding='utf-8')
                    return data
                print(f'  תשובה {r.status_code}, מנסה שוב בעוד {15 * (attempt + 1)} שניות')
            except (requests.RequestException, ValueError) as e:
                print(f'  שגיאה: {e}')
            time.sleep(15 * (attempt + 1))
    sys.exit('שרתי Overpass לא זמינים כרגע. נסו שוב מאוחר יותר.')


def keep_way(t):
    hw = t.get('highway')
    if t.get('area') == 'yes' or t.get('indoor') == 'yes':
        return False
    if t.get('bicycle') in ('no', 'dismount', 'use_sidepath'):
        return False
    if t.get('access') in ('no', 'private') and t.get('bicycle') not in ('yes', 'designated', 'permissive'):
        return False
    if hw == 'footway' and t.get('footway') in ('sidewalk', 'crossing'):
        return False
    if hw == 'service' and t.get('service') in ('driveway', 'parking_aisle', 'drive-through'):
        return False
    return True


def classify(t):
    hw = t.get('highway')
    surf = t.get('surface', '')
    if hw in ROADS:
        typ = 'dirt' if surf in UNPAVED else 'road'
    elif hw == 'track':
        typ = 'paved' if surf in PAVED else 'dirt'
    elif hw == 'cycleway':
        typ = 'dirt' if surf in UNPAVED else 'paved'
    else:
        typ = 'paved' if surf in PAVED else 'single'
    ms = t.get('mtb:scale', '')
    d = None
    if ms[:1].isdigit():
        v = int(ms[0])
        d = 0 if v <= 1 else (1 if v == 2 else 2)
    if d is None:
        if hw == 'track':
            d = 1 if t.get('tracktype') in ('grade4', 'grade5') else 0
        elif typ == 'single':
            sac = t.get('sac_scale', '')
            d = 2 if sac in ('demanding_mountain_hiking', 'alpine_hiking',
                             'demanding_alpine_hiking', 'difficult_alpine_hiking') else 1
        else:
            d = 0
    return typ, d


# ---------------------------------------------------------------- elevation
def dem_sampler(bbox):
    try:
        import numpy as np  # noqa: F401
        import rasterio
    except ImportError:
        sys.exit('חסרות הספריות rasterio/numpy לנתוני גובה. הריצו pip install -r requirements.txt, או הוסיפו --no-dem.')
    W, S, E, N = bbox
    tiles = {}
    CACHE.mkdir(exist_ok=True)
    for lat in range(math.floor(S), math.floor(N) + 1):
        for lon in range(math.floor(W), math.floor(E) + 1):
            ns, ew = ('N' if lat >= 0 else 'S'), ('E' if lon >= 0 else 'W')
            name = f'Copernicus_DSM_COG_10_{ns}{abs(lat):02d}_00_{ew}{abs(lon):03d}_00_DEM'
            f = CACHE / f'{name}.tif'
            if not f.exists():
                url = f'https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif'
                print(f'  מוריד גובה: {name}')
                r = requests.get(url, stream=True, timeout=600, headers=UA)
                if r.status_code == 404:
                    print('  (אריח ים, מדלג)')
                    continue
                r.raise_for_status()
                tmp = f.with_suffix('.part')
                with open(tmp, 'wb') as fh:
                    for chunk in r.iter_content(1 << 20):
                        fh.write(chunk)
                tmp.rename(f)
            ds = rasterio.open(f)
            tiles[(lat, lon)] = (ds, ds.read(1))

    def sample(lon, lat):
        t = tiles.get((math.floor(lat), math.floor(lon)))
        if not t:
            return 0
        ds, arr = t
        r, c = ds.index(lon, lat)
        r = min(max(r, 0), arr.shape[0] - 1)
        c = min(max(c, 0), arr.shape[1] - 1)
        v = float(arr[r, c])
        return 0 if v < -100 or v > 9000 else round(v)

    return sample


# ---------------------------------------------------------------- POIs
def poi_type(t):
    if t.get('natural') == 'spring':
        return 'spring'
    if t.get('tourism') == 'viewpoint':
        return 'view'
    if t.get('amenity') == 'drinking_water':
        return 'water'
    if t.get('amenity') == 'cafe':
        return 'cafe'
    if t.get('amenity') == 'bicycle_repair_station' or t.get('shop') == 'bicycle':
        return 'bike'
    if t.get('natural') == 'cave_entrance':
        return 'cave'
    if t.get('tourism') == 'picnic_site' or t.get('leisure') == 'picnic_table':
        return 'picnic'
    if t.get('historic') in ('archaeological_site', 'ruins', 'castle', 'fort'):
        return 'history'
    return None


DEFAULT_NAMES = {'spring': 'מעיין', 'view': 'תצפית', 'water': 'ברז מים', 'bike': 'תיקון אופניים',
                 'cave': 'מערה', 'picnic': 'חניון פיקניק', 'cafe': 'בית קפה', 'history': 'אתר היסטורי'}


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description='greatride network builder')
    ap.add_argument('--area', default=str(HERE / 'pilot_area.geojson'))
    ap.add_argument('--no-dem', action='store_true')
    ap.add_argument('--trails-only', action='store_true')
    ap.add_argument('--refresh', action='store_true')
    ap.add_argument('--ways-json')
    ap.add_argument('--pois-json')
    ap.add_argument('--out', default=str(OUT))
    a = ap.parse_args()

    polys, bbox = load_area(a.area)
    W, S, E, N = bbox
    lat0 = (S + N) / 2
    kx, ky = 111320 * math.cos(math.radians(lat0)), 110540
    print(f'אזור: {W:.3f},{S:.3f} עד {E:.3f},{N:.3f}')

    hw = TRAILS + ([] if a.trails_only else ROADS)
    print('1/5 שבילים ודרכים מ-OpenStreetMap')
    if a.ways_json:
        data = json.loads(Path(a.ways_json).read_text(encoding='utf-8'))
    else:
        q = f'[out:json][timeout:300];way["highway"~"^({"|".join(hw)})$"]({S},{W},{N},{E});out geom;'
        data = overpass(q, 'ways_trails' if a.trails_only else 'ways_all', a.refresh)

    ways = []
    for el in data.get('elements', []):
        if el.get('type') != 'way' or 'geometry' not in el or 'nodes' not in el:
            continue
        t = el.get('tags', {})
        if t.get('highway') not in hw or not keep_way(t):
            continue
        if len(el['geometry']) != len(el['nodes']) or any(g is None for g in el['geometry']):
            continue
        ways.append(el)
    print(f'  {len(ways):,} דרכים רלוונטיות')

    print('2/5 בניית רשת')
    use = Counter()
    for w in ways:
        ids = w['nodes']
        for i, nid in enumerate(ids):
            use[nid] += 2 if i in (0, len(ids) - 1) else 1

    raw = []
    seen_keys = Counter()
    for w in ways:
        ids, geom, t = w['nodes'], w['geometry'], w.get('tags', {})
        typ, d = classify(t)
        name = t.get('name:he') or t.get('name') or ''
        start = 0
        for i in range(1, len(ids)):
            if use[ids[i]] >= 2 or i == len(ids) - 1:
                coords = [(g['lon'], g['lat']) for g in geom[start:i + 1]]
                if len(coords) >= 2 and any(in_area(x, y, polys) for x, y in coords):
                    key = f'{w["id"]}:{ids[start]}-{ids[i]}'
                    seen_keys[key] += 1
                    if seen_keys[key] > 1:
                        key += f'#{seen_keys[key]}'
                    raw.append({'na': ids[start], 'nb': ids[i], 'coords': coords, 't': typ, 'd': d,
                                'n': name, 'k': key})
                start = i

    # רכיבים קשירים
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for e in raw:
        e['len'] = line_len(e['coords'])
        ra, rb = find(e['na']), find(e['nb'])
        if ra != rb:
            parent[ra] = rb
    comp_len = defaultdict(float)
    for e in raw:
        comp_len[find(e['na'])] += e['len']
    before = len(raw)
    raw = [e for e in raw if comp_len[find(e['na'])] >= MIN_COMPONENT_M and e['len'] > 0.5]
    print(f'  {len(raw):,} קטעים ({before - len(raw):,} קטעים מבודדים הוסרו)')

    sample = None
    if not a.no_dem:
        print('3/5 נתוני גובה (Copernicus DEM 30 מ׳)')
        sample = dem_sampler(bbox)
    else:
        print('3/5 מדלג על נתוני גובה (--no-dem)')

    node_index = {}

    def nidx(osm_id):
        if osm_id not in node_index:
            node_index[osm_id] = len(node_index)
        return node_index[osm_id]

    edges_out = []
    total_len = 0.0
    type_len = Counter()
    for e in raw:
        coords = simplify(e['coords'], SIMPLIFY_M, kx, ky)
        g = []
        for lon, lat in coords:
            z = sample(lon, lat) if sample else 0
            g.extend([round(lon, 5), round(lat, 5), z])
        edges_out.append({'k': e['k'], 'a': nidx(e['na']), 'b': nidx(e['nb']), 'l': round(e['len'], 1),
                          'd': e['d'], 't': e['t'], 'n': e['n'], 'g': g})
        total_len += e['len']
        type_len[e['t']] += e['len']

    print('4/5 נקודות עניין')
    if a.pois_json:
        pdata = json.loads(Path(a.pois_json).read_text(encoding='utf-8'))
    else:
        bb = f'({S},{W},{N},{E})'
        q = ('[out:json][timeout:180];('
             f'nwr["natural"="spring"]{bb};nwr["tourism"="viewpoint"]{bb};nwr["amenity"="drinking_water"]{bb};'
             f'nwr["amenity"="cafe"]{bb};nwr["amenity"="bicycle_repair_station"]{bb};nwr["shop"="bicycle"]{bb};'
             f'nwr["natural"="cave_entrance"]{bb};nwr["tourism"="picnic_site"]{bb};'
             f'nwr["historic"~"^(archaeological_site|ruins|castle|fort)$"]{bb};'
             ');out center tags;')
        pdata = overpass(q, 'pois', a.refresh)

    # אינדקס קודקודים של שבילים (לא כבישים) לבדיקת קרבה
    cell = 250.0
    grid = defaultdict(list)
    for e in edges_out:
        if e['t'] == 'road':
            continue
        g = e['g']
        for i in range(0, len(g), 3):
            x, y = g[i] * kx, g[i + 1] * ky
            grid[(int(x // cell), int(y // cell))].append((x, y))

    def near_trail(lon, lat):
        x, y = lon * kx, lat * ky
        cx, cy = int(x // cell), int(y // cell)
        for i in range(cx - 2, cx + 3):
            for j in range(cy - 2, cy + 3):
                for px, py in grid.get((i, j), ()):
                    if math.hypot(px - x, py - y) <= POI_MAX_FROM_TRAIL_M:
                        return True
        return False

    pois = []
    for el in pdata.get('elements', []):
        t = el.get('tags', {})
        typ = poi_type(t)
        if not typ:
            continue
        lon = el.get('lon') or (el.get('center') or {}).get('lon')
        lat = el.get('lat') or (el.get('center') or {}).get('lat')
        if lon is None or lat is None or not in_area(lon, lat, polys):
            continue
        name = t.get('name:he') or t.get('name') or ''
        if typ in ('cafe', 'history') and not name:
            continue
        if not near_trail(lon, lat):
            continue
        pois.append({'id': f'{el["type"][0]}{el["id"]}', 'name': name or DEFAULT_NAMES[typ], 'type': typ,
                     'lon': round(lon, 5), 'lat': round(lat, 5)})
    print(f'  {len(pois):,} נקודות עניין ליד שבילים')

    print('5/5 כתיבת קבצים')
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    net = {'v': 1, 'generated': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
           'bbox': [round(W, 5), round(S, 5), round(E, 5), round(N, 5)], 'nodes': len(node_index),
           'dem': not a.no_dem, 'edges': edges_out}
    (out / 'network.json').write_text(json.dumps(net, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (out / 'pois.json').write_text(json.dumps(pois, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    size = (out / 'network.json').stat().st_size / 1e6
    names = {'single': 'סינגלים', 'dirt': 'דרכי עפר', 'paved': 'שבילים סלולים', 'road': 'כבישים'}
    print('\nסיכום:')
    print(f'  {len(edges_out):,} קטעים, {total_len / 1000:,.0f} ק״מ בסך הכל')
    for k, v in type_len.most_common():
        print(f'    {names.get(k, k)}: {v / 1000:,.0f} ק״מ')
    print(f'  network.json: {size:.1f} MB')
    if size > 25:
        print('  הקובץ גדול. מומלץ להריץ שוב עם --trails-only.')
    print('\nהסתיים. אפשר להעלות את תיקיית web.')


if __name__ == '__main__':
    main()
