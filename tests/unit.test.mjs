// node --test tests/   (Node 20, no dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { layout, joinStrokes, inkLength, fileNames, glyphsFor } from '../lib/text.js';
import { toSvg, toDxf } from '../lib/export.js';
import { writeZip, readZipDirectory, entryBlob } from '../lib/zip.js';

const dir = new URL('../web/fonts/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', dir)));
const fonts = Object.fromEntries(index.map((f) => [f.id, JSON.parse(readFileSync(new URL(f.id + '.json', dir)))]));
const ACCENTS = 'àâäçéèêëîïôöùûüÿÀÂÄÇÉÈÊËÎÏÔÖÙÛÜñÑáíóúÁÍÓÚßåøÅØ';

test('11 fonts, every one covers ASCII and the FR/DE/NL/IT/ES/Nordic accents', () => {
  assert.equal(index.length, 11);
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.json')).length, 12);
  for (const [id, f] of Object.entries(fonts)) {
    for (let c = 33; c < 127; c++) assert.ok(f.glyphs[String.fromCharCode(c)], `${id} lacks ${String.fromCharCode(c)}`);
    for (const ch of ACCENTS) assert.ok(glyphsFor(f, ch), `${id} lacks ${ch}`);
    for (const ch of 'œæ’“”–€') assert.ok(glyphsFor(f, ch), `${id}: no fallback for ${ch}`);
    assert.ok(f.cap > 500 && f.cap < 800, id);
    assert.ok(index.find((x) => x.id === id).license.length > 5);
  }
});

test('capital height is the size asked, in mm, for every font', () => {
  for (const f of Object.values(fonts)) {
    const lay = layout(f, 'H', { height: 20, margin: 0 });
    const ys = lay.lines[0].strokes.flat().map((p) => p[1]);
    const h = Math.max(...ys) - Math.min(...ys);
    // 'H' spans baseline..cap in most fonts; script swashes may go a little below the baseline
    assert.ok(h >= 19.9 && h <= 26, `${f.id}: H is ${h} mm`);
  }
});

test('layout: margins, bounds and positive coordinates', () => {
  const lay = layout(fonts.relief, 'Élodie & Jérôme\n12·06·2027', { height: 8, margin: 3, align: 'center' });
  assert.equal(lay.lines.length, 2);
  const pts = lay.lines.flatMap((l) => l.strokes.flat());
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  assert.ok(Math.abs(Math.min(...xs) - 3) < 0.01 && Math.abs(Math.min(...ys) - 3) < 0.01);
  assert.ok(Math.abs(Math.max(...xs) + 3 - lay.width) < 0.01 && Math.abs(Math.max(...ys) + 3 - lay.height) < 0.01);
  assert.deepEqual(lay.missing, []);
});

test('alignment: centred lines share the same middle', () => {
  const lay = layout(fonts.hsans, 'WIDE LINE HERE\nab', { align: 'center' });
  const mid = (l) => { const xs = l.strokes.flat().map((p) => p[0]); return (Math.min(...xs) + Math.max(...xs)) / 2; };
  assert.ok(Math.abs(mid(lay.lines[0]) - mid(lay.lines[1])) < 1.5);
  const right = layout(fonts.hsans, 'WIDE LINE HERE\nab', { align: 'right' });
  const maxX = (l) => Math.max(...l.strokes.flat().map((p) => p[0]));
  assert.ok(Math.abs(maxX(right.lines[0]) - maxX(right.lines[1])) < 1.5);
});

test('letter spacing widens the text by spacing × (letters − 1)', () => {
  const a = layout(fonts.relief, 'ABCD', { margin: 0 }), b = layout(fonts.relief, 'ABCD', { margin: 0, spacing: 2 });
  assert.ok(Math.abs(b.width - a.width - 6) < 0.01, `${a.width} → ${b.width}`);
});

test('missing characters are reported, not silently dropped; fallbacks used', () => {
  const lay = layout(fonts.hscript, 'Ça coûte 5 € – l’œuf ☺ 漢', {});
  assert.deepEqual(lay.missing.sort(), ['☺', '漢'].sort());
  assert.deepEqual(layout(fonts.relief, '€ œ', {}).missing, []);
});

test('joinStrokes keeps every segment and only merges touching ends', () => {
  const lay = layout(fonts.allure, 'Bonjour Brussel', {});
  const s = lay.lines[0].strokes, j = joinStrokes(s);
  assert.ok(j.length <= s.length);
  // joining removes only the duplicated meeting point, so ink length is unchanged
  assert.ok(Math.abs(inkLength(s) - inkLength(j)) < 1e-6);
  assert.deepEqual(joinStrokes([[[0, 0], [1, 0]], [[1, 0], [2, 0]], [[5, 5], [6, 6]]]), [[[0, 0], [1, 0], [2, 0]], [[5, 5], [6, 6]]]);
});

test('SVG: mm size, open paths only, no fill, one path per line, text escaped in titles', () => {
  const lay = layout(fonts.relief, 'Tom & Zoë\n<Anna>', { height: 10 });
  const svg = toSvg(lay);
  assert.match(svg, new RegExp(`width="${lay.width}mm" height="${lay.height}mm"`));
  assert.equal((svg.match(/<path /g) || []).length, 2);
  assert.ok(!/[Zz]"/.test(svg) && svg.includes('fill="none"'));
  assert.ok(svg.includes('<title>Tom &amp; Zoë</title>') && svg.includes('&lt;Anna&gt;'));
  const nums = [...svg.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  assert.ok(nums.every(([x, y]) => x >= 0 && y >= 0 && x <= lay.width && y <= lay.height));
});

test('DXF: R12 structure, vertex count matches, y mirrored', () => {
  const lay = layout(fonts.hsans, 'L', { height: 10, margin: 0 });
  const dxf = toDxf(lay);
  assert.ok(dxf.startsWith('0\r\nSECTION') && dxf.trimEnd().endsWith('EOF'));
  assert.ok(dxf.includes('AC1009'));
  const strokes = joinStrokes(lay.lines[0].strokes);
  assert.equal((dxf.match(/\r\nPOLYLINE\r\n/g) || []).length, strokes.length);
  assert.equal((dxf.match(/\r\nVERTEX\r\n/g) || []).length, strokes.reduce((s, x) => s + x.length, 0));
});

test('batch file names: safe, unique, accents kept', () => {
  assert.deepEqual(fileNames(['Zoë', 'zoë', 'A/B: c?', '', '  ...  '], 'svg'),
    ['Zoë.svg', 'zoë-2.svg', 'AB-c.svg', 'line-4.svg', 'line-5.svg']);
});

test('zip of batch files round-trips with UTF-8 names', async () => {
  const names = ['Élodie', 'Jérôme'];
  const files = fileNames(names, 'svg').map((name, i) => ({ name, blob: new Blob([toSvg(layout(fonts.relief, names[i]))]) }));
  const zip = await writeZip(files);
  const dirEntries = await readZipDirectory(zip);
  assert.deepEqual(dirEntries.map((e) => e.name), ['Élodie.svg', 'Jérôme.svg']);
  const text = await (await entryBlob(zip, dirEntries[1])).text();
  assert.ok(text.includes('<title>Jérôme</title>'));
});
