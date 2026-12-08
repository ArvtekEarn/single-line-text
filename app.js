import { layout } from './lib/text.js';
import { toSvg, toDxf } from './lib/export.js';
import { writeZip } from './lib/zip.js';
import { fileNames } from './lib/text.js';

const T = window.T;
const root = new URL('.', import.meta.url);
const $ = (id) => document.getElementById(id);
const fonts = {};
let current = 'relief';

const opts = () => ({
  height: clamp(+$('height').value, 1, 500, 10),
  spacing: clamp(+$('spacing').value, -5, 50, 0),
  lineGap: clamp(+$('linegap').value, 0.8, 5, 1.6),
  align: $('align').value,
});
const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const textLines = () => $('text').value.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function render() {
  const f = fonts[current];
  if (!f) return;
  const batch = $('mode').value === 'batch';
  $('batchhint').hidden = !batch;
  const lay = layout(f, $('text').value, opts());
  $('preview').innerHTML = toSvg(lay).replace(/^<\?xml[^>]*>\n/, '').replace('stroke-width="0.4"', 'stroke-width="0.6"');
  $('size').textContent = `${lay.width.toFixed(1)} × ${lay.height.toFixed(1)} mm`;
  $('missing').textContent = lay.missing.length ? `${T.missing} ${lay.missing.join(' ')}` : '';
  $('svg').textContent = batch ? T.dl_zip_svg : T.dl_svg;
  $('dxf').textContent = batch ? T.dl_zip_dxf : T.dl_dxf;
}

async function download(kind) {
  const f = fonts[current];
  const write = kind === 'svg' ? toSvg : toDxf;
  const type = kind === 'svg' ? 'image/svg+xml' : 'application/dxf';
  if ($('mode').value === 'batch') {
    const lines = textLines();
    if (!lines.length) return;
    const names = fileNames(lines, kind);
    const files = lines.map((l, i) => ({ name: names[i], blob: new Blob([write(layout(f, l, opts()))], { type }) }));
    save(await writeZip(files), `${current}-${kind}.zip`);
  } else {
    const first = fileNames(textLines().slice(0, 1), kind)[0] || `text.${kind}`;
    save(new Blob([write(layout(f, $('text').value, opts()))], { type }), first);
  }
}

async function init() {
  const index = await (await fetch(new URL('fonts/index.json', root))).json();
  await Promise.all(index.map(async (m) => { fonts[m.id] = await (await fetch(new URL(`fonts/${m.id}.json`, root))).json(); }));
  const gal = $('gallery');
  for (const m of index) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.font = m.id; b.setAttribute('aria-pressed', String(m.id === current));
    b.innerHTML = toSvg(layout(fonts[m.id], T.gallery_word, { height: 8, margin: 1 })).replace(/^<\?xml[^>]*>\n/, '')
      .replace(/ width="[^"]*mm" height="[^"]*mm"/, '') + `<span>${m.name}</span>`;
    b.onclick = () => {
      current = m.id;
      for (const x of gal.children) x.setAttribute('aria-pressed', String(x === b));
      render();
    };
    gal.append(b);
    const li = document.createElement('li');
    li.textContent = `${m.name}: ${m.license}`;
    $('licenses').append(li);
  }
  for (const id of ['text', 'height', 'spacing', 'linegap', 'align', 'mode']) $(id).addEventListener('input', render);
  $('svg').onclick = () => download('svg');
  $('dxf').onclick = () => download('dxf');
  render();
}
init();
