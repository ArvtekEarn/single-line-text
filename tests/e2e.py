"""Browser test: serve dist/, open the French page, type names, switch font, download SVG, DXF and both ZIPs and
check them (ezdxf audit for DXF, XML parse for SVG). Usage: python3 build.py && python3 tests/e2e.py   (or E2E_URL=https://arvtekearn.github.io/single-line-text/ python3 tests/e2e.py)"""
import os, threading, http.server, functools, zipfile, xml.etree.ElementTree as ET
import ezdxf
from playwright.sync_api import sync_playwright

here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', 'dist')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root))
threading.Thread(target=srv.serve_forever, daemon=True).start()
port = srv.server_address[1]
BASE = os.environ.get('E2E_URL') or f'http://127.0.0.1:{port}/'  # E2E_URL=<live url ending with /> tests the live site
NS = '{http://www.w3.org/2000/svg}'
errors = []

def check_svg(text, lines):
    svg = ET.fromstring(text.encode())
    assert svg.get('width').endswith('mm') and svg.get('height').endswith('mm'), svg.attrib
    paths = svg.findall(f'.//{NS}path')
    assert len(paths) == lines, (len(paths), lines)
    for p in paths: assert p.get('d').startswith('M') and 'Z' not in p.get('d').upper()
    return float(svg.get('width')[:-2])

def check_dxf(path):
    doc = ezdxf.readfile(path)
    aud = doc.audit(); assert not aud.has_errors, aud.errors
    polys = [e for e in doc.modelspace() if e.dxftype() == 'POLYLINE']
    assert polys and all(not p.is_closed for p in polys)
    ys = [v.dxf.location.y for p in polys for v in p.vertices]
    assert min(ys) >= -0.001, min(ys)
    return len(polys)

with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(accept_downloads=True)
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.goto(f'{BASE}fr/')
    assert pg.locator('html').get_attribute('lang') == 'fr' and 'simple trait' in pg.title()
    pg.wait_for_selector('#gallery button >> nth=10')
    assert pg.locator('#gallery button').count() == 11
    assert pg.locator('#preview svg path').count() == 2  # sample text: 2 lines
    assert 'mm' in pg.inner_text('#size')
    # one file, script font
    pg.fill('#text', 'Merci Élodie\nŒuvre – 25 €')
    pg.locator('#gallery button', has_text='EMS Allure').click()
    assert pg.locator('#gallery button[aria-pressed=true]').inner_text().strip() == 'EMS Allure'
    assert pg.inner_text('#missing') == ''
    pg.fill('#height', '15')
    with pg.expect_download() as d: pg.click('#svg')
    assert d.value.suggested_filename == 'Merci-Élodie.svg', d.value.suggested_filename
    w15 = check_svg(open(d.value.path(), encoding='utf-8').read(), 2)
    pg.fill('#height', '30')
    with pg.expect_download() as d: pg.click('#svg')
    w30 = check_svg(open(d.value.path(), encoding='utf-8').read(), 2)
    assert abs((w30 - 4) / (w15 - 4) - 2) < 0.01, (w15, w30)  # scales with height (2 mm margin each side)
    with pg.expect_download() as d: pg.click('#dxf')
    assert d.value.suggested_filename.endswith('.dxf'); check_dxf(d.value.path())
    # missing glyph warning
    pg.fill('#text', 'Hi ☺')
    assert '☺' in pg.inner_text('#missing'), pg.inner_text('#missing')
    # batch mode
    pg.fill('#text', 'Zoë\nJürgen\n\nNiccolò\nZoë')
    pg.select_option('#mode', 'batch')
    assert pg.is_visible('#batchhint') and 'ZIP' in pg.inner_text('#svg')
    with pg.expect_download() as d: pg.click('#svg')
    z = zipfile.ZipFile(d.value.path()); names = z.namelist()
    assert names == ['Zoë.svg', 'Jürgen.svg', 'Niccolò.svg', 'Zoë-2.svg'], names
    assert z.testzip() is None
    for n in names: check_svg(z.read(n).decode(), 1)
    with pg.expect_download() as d: pg.click('#dxf')
    z = zipfile.ZipFile(d.value.path()); assert len(z.namelist()) == 4
    tmp = os.path.join(os.path.dirname(d.value.path()), 'x.dxf')
    for n in z.namelist():
        open(tmp, 'wb').write(z.read(n)); check_dxf(tmp)
    # every language page renders
    for l in ('', 'de/', 'nl/', 'it/', 'es/', 'single-line-font-cricut-pen/', 'fr/police-ecriture-cricut-stylo/', 'de/einlinige-gravur-schriftarten/', 'es/fuentes-para-escribir-con-cricut/'):
        pg.goto(f'{BASE}{l}'); pg.wait_for_selector('#preview svg path')
        assert pg.locator('h1').inner_text() and pg.locator('#licenses li').count() == 11
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.goto(f'{BASE}fr/')
    pg.wait_for_selector('#preview svg path')
    os.makedirs(os.path.join(here, '..', 'docs'), exist_ok=True)
    pg.screenshot(path=os.path.join(here, '..', 'docs', 'screenshot-mobile-fr.png'), full_page=True)
    b.close()
assert not errors, errors
print('e2e ok')
