"""Compile the single-line SVG fonts in fonts-src/ into lib/fonts.json: every glyph as polylines (open strokes) in
font units, y up, curves flattened within TOL units. Run once when fonts change: python3 tools/build_fonts.py
Sources: hersheytextjs svg_fonts (MIT repo; EMS fonts SIL OFL, Hershey fonts under the Hershey use notice) and
Relief SingleLine (SIL OFL 1.1). Licence text is kept per font in the JSON and shown on the page."""
import html, json, math, os, re, sys

TOL = 1.5  # font units (1000/em): 0.015 mm at 10 mm letter height
here = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(here, '..', 'fonts-src')
OUT = os.path.join(here, '..', 'web', 'fonts')

# id, file, display name, style, licence label
FONTS = [
    ('relief', 'ReliefSingleLineSVG-Regular.svg', 'Relief SingleLine', 'sans', 'SIL OFL 1.1, Relief SingleLine Project Authors'),
    ('allure', 'EMSAllure.svg', 'EMS Allure', 'script', 'SIL OFL, after Allura by Rob Leuschke (TypeSETit)'),
    ('hscript', 'HersheyScript1.svg', 'Hershey Script', 'script', 'Hershey fonts use notice (A. V. Hershey, NBS)'),
    ('felix', 'EMSFelix.svg', 'EMS Felix', 'script', 'SIL OFL (Evil Mad Scientist)'),
    ('elfin', 'EMSElfin.svg', 'EMS Elfin', 'hand', 'SIL OFL (Evil Mad Scientist)'),
    ('readability', 'EMSReadability.svg', 'EMS Readability', 'sans', 'SIL OFL (Evil Mad Scientist)'),
    ('hsans', 'HersheySans1.svg', 'Hershey Sans', 'sans', 'Hershey fonts use notice (A. V. Hershey, NBS)'),
    ('tech', 'EMSTech.svg', 'EMS Tech', 'sans', 'SIL OFL (Evil Mad Scientist)'),
    ('osmotron', 'EMSOsmotron.svg', 'EMS Osmotron', 'display', 'SIL OFL (Evil Mad Scientist)'),
    ('hserif', 'HersheySerifMed.svg', 'Hershey Serif', 'serif', 'Hershey fonts use notice (A. V. Hershey, NBS)'),
    ('gothic', 'HersheyGothEnglish.svg', 'Hershey Gothic', 'display', 'Hershey fonts use notice (A. V. Hershey, NBS)'),
]

NUM = r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?'
TOKEN = re.compile(rf'([MmLlHhVvCcSsQqTtAaZz])|({NUM})')


def cubic(p0, p1, p2, p3, out, depth=0):
    dx, dy = p3[0] - p0[0], p3[1] - p0[1]
    ln = math.hypot(dx, dy)
    def dist(p):
        if ln < 1e-9: return math.hypot(p[0] - p0[0], p[1] - p0[1])
        return abs((p[0] - p0[0]) * dy - (p[1] - p0[1]) * dx) / ln
    if depth >= 12 or max(dist(p1), dist(p2)) <= TOL:
        out.append(p3); return
    mid = lambda a, b: ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    a, b, c = mid(p0, p1), mid(p1, p2), mid(p2, p3)
    d, e = mid(a, b), mid(b, c)
    m = mid(d, e)
    cubic(p0, a, d, m, out, depth + 1); cubic(m, e, c, p3, out, depth + 1)


def arc(p0, rx, ry, phi, large, sweep, p1, out):
    """SVG elliptical arc (endpoint form, spec F.6) sampled as polyline."""
    if rx == 0 or ry == 0: out.append(p1); return
    rx, ry = abs(rx), abs(ry); ph = math.radians(phi)
    cp, sp = math.cos(ph), math.sin(ph)
    x1 = cp * (p0[0] - p1[0]) / 2 + sp * (p0[1] - p1[1]) / 2
    y1 = -sp * (p0[0] - p1[0]) / 2 + cp * (p0[1] - p1[1]) / 2
    lam = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry)
    if lam > 1: rx, ry = rx * math.sqrt(lam), ry * math.sqrt(lam)
    num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
    co = math.sqrt(max(0, num) / (rx * rx * y1 * y1 + ry * ry * x1 * x1))
    if large == sweep: co = -co
    cx1, cy1 = co * rx * y1 / ry, -co * ry * x1 / rx
    cx = cp * cx1 - sp * cy1 + (p0[0] + p1[0]) / 2
    cy = sp * cx1 + cp * cy1 + (p0[1] + p1[1]) / 2
    ang = lambda ux, uy, vx, vy: math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
    dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
    if not sweep and dt > 0: dt -= 2 * math.pi
    if sweep and dt < 0: dt += 2 * math.pi
    n = max(2, int(abs(dt) * max(rx, ry) / 8) + 1)
    for i in range(1, n + 1):
        t = t1 + dt * i / n
        out.append((cx + rx * math.cos(t) * cp - ry * math.sin(t) * sp, cy + rx * math.cos(t) * sp + ry * math.sin(t) * cp))
    out[-1] = p1


def parse_path(d):
    """SVG path data -> list of polylines [[x, y], ...]. Supports all commands, absolute and relative."""
    toks = [(c, float(n) if n else None) for c, n in TOKEN.findall(d)]
    i, cmd, cur, start, lines, pl = 0, None, (0.0, 0.0), (0.0, 0.0), [], None
    prev_c = prev_q = None
    def nums(k):
        nonlocal i
        vals = [toks[i + j][1] for j in range(k)]
        if any(v is None for v in vals): raise ValueError('bad path: ' + d[:60])
        i += k
        return vals
    while i < len(toks):
        if toks[i][0]:
            cmd = toks[i][0]; i += 1
            if cmd in 'Zz':
                if pl and len(pl) > 1 and (abs(pl[-1][0] - start[0]) > 1e-6 or abs(pl[-1][1] - start[1]) > 1e-6): pl.append(start)
                cur = start; prev_c = prev_q = None
                pl = None  # a following draw command starts from start (new polyline)
                continue
        elif cmd is None: raise ValueError('path must start with a command')
        rel = cmd.islower(); C = cmd.upper()
        ox, oy = cur if rel else (0.0, 0.0)
        if C == 'M':
            x, y = nums(2); cur = (ox + x, oy + y); start = cur
            pl = [cur]; lines.append(pl); cmd = 'l' if rel else 'L'; prev_c = prev_q = None; continue
        if pl is None: pl = [cur]; lines.append(pl)
        if C == 'L': x, y = nums(2); cur = (ox + x, oy + y); pl.append(cur); prev_c = prev_q = None
        elif C == 'H': (x,) = nums(1); cur = ((ox if rel else 0) + x, cur[1]); pl.append(cur); prev_c = prev_q = None
        elif C == 'V': (y,) = nums(1); cur = (cur[0], (oy if rel else 0) + y); pl.append(cur); prev_c = prev_q = None
        elif C in 'CS':
            if C == 'C': x1, y1, x2, y2, x, y = nums(6); c1 = (ox + x1, oy + y1)
            else:
                x2, y2, x, y = nums(4)
                c1 = (2 * cur[0] - prev_c[0], 2 * cur[1] - prev_c[1]) if prev_c else cur
            c2, end = (ox + x2, oy + y2), (ox + x, oy + y)
            cubic(cur, c1, c2, end, pl); prev_c, prev_q, cur = c2, None, end
        elif C in 'QT':
            if C == 'Q': x1, y1, x, y = nums(4); q = (ox + x1, oy + y1)
            else:
                x, y = nums(2); q = (2 * cur[0] - prev_q[0], 2 * cur[1] - prev_q[1]) if prev_q else cur
            end = (ox + x, oy + y)
            c1 = (cur[0] + 2 / 3 * (q[0] - cur[0]), cur[1] + 2 / 3 * (q[1] - cur[1]))
            c2 = (end[0] + 2 / 3 * (q[0] - end[0]), end[1] + 2 / 3 * (q[1] - end[1]))
            cubic(cur, c1, c2, end, pl); prev_q, prev_c, cur = q, None, end
        elif C == 'A':
            rx, ry, phi, la, sw, x, y = nums(7); end = (ox + x, oy + y)
            arc(cur, rx, ry, phi, int(la), int(sw), end, pl); cur = end; prev_c = prev_q = None
    return [l for l in lines if len(l) > 1]


def simplify(line):
    """Drop consecutive duplicate points; round to 0.1 unit."""
    out = []
    for x, y in line:
        p = [round(x), round(y)]
        if not out or out[-1] != p: out.append(p)
    return out


def load(fid, fname, name, style, lic):
    t = open(os.path.join(SRC, fname), encoding='utf-8').read()
    face = re.search(r'<font-face([^>]*)>', t, re.S).group(1)
    attr = lambda s, k, dflt=None: (lambda m: float(m.group(1)) if m else dflt)(re.search(rf'\b{k}="({NUM})"', s))
    font_adv = attr(re.search(r'<font\b([^>]*)>', t).group(1), 'horiz-adv-x', 500)
    upm = attr(face, 'units-per-em', 1000)
    glyphs = {}
    for g in re.findall(r'<glyph\b([^>]*?)/?>', t, re.S):
        u = re.search(r'unicode="([^"]*)"', g)
        if not u: continue
        ch = html.unescape(u.group(1))
        if len(ch) != 1 or ch in glyphs: continue
        adv = attr(g, 'horiz-adv-x', font_adv)
        dm = re.search(r'\sd="([^"]*)"', g)
        strokes = [simplify(l) for l in parse_path(dm.group(1))] if dm else []
        glyphs[ch] = {'a': round(adv), 's': [s for s in strokes if len(s) > 1]}
    ys = lambda c: [p[1] for s in glyphs[c]['s'] for p in s]
    top = lambda c: max(ys(c)) - max(0, min(ys(c)))  # visible height above the baseline
    # cap-height in the EMS/Hershey files is a placeholder (500): measure the real one on 'H'
    return {'id': fid, 'name': name, 'style': style, 'license': lic, 'upm': upm,
            'cap': top('H'), 'x': top('x'), 'glyphs': glyphs}


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    fonts = [load(*f) for f in FONTS]
    index = []
    for f in fonts:
        path = os.path.join(OUT, f['id'] + '.json')
        json.dump(f, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        index.append({k: f[k] for k in ('id', 'name', 'style', 'license')})
        print(f"{f['id']:12} {len(f['glyphs']):4} glyphs  cap {f['cap']}  {os.path.getsize(path) // 1024} kB")
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
