// Writers for a layout from text.js: SVG (Cricut Design Space, Inkscape, LightBurn, Silhouette Designer Edition)
// and DXF R12 (Silhouette Studio Basic, Brother CanvasWorkspace, LightBurn, xTool, CNC). All in millimetres.
import { joinStrokes } from './text.js';

const n = (v) => {
  const s = (+v.toFixed(3)).toString();
  return s === '-0' ? '0' : s;
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** One <path> per text line, open subpaths only (no Z), no fill: a pen or engraver follows the line once. */
export function toSvg(lay, o = {}) {
  const stroke = o.stroke ?? 0.4;
  const paths = lay.lines.map((l, i) => {
    const d = joinStrokes(l.strokes).map((s) => 'M' + s.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')).join('');
    return d ? `  <path id="line-${i + 1}" d="${d}"><title>${esc(l.text)}</title></path>\n` : '';
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(lay.width)}mm" height="${n(lay.height)}mm" viewBox="0 0 ${n(lay.width)} ${n(lay.height)}">\n` +
    ` <g fill="none" stroke="#000" stroke-width="${n(stroke)}" stroke-linecap="round" stroke-linejoin="round">\n${paths} </g>\n</svg>\n`;
}

/** DXF R12 (AC1009), one open POLYLINE per stroke, y up (mirrored about the design height). */
export function toDxf(lay, o = {}) {
  const layer = (o.layer ?? 'DRAW').replace(/[^A-Za-z0-9_-]/g, '_') || 'DRAW';
  const H = lay.height;
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '4',
    '9', '$EXTMIN', '10', '0', '20', '0', '9', '$EXTMAX', '10', n(lay.width), '20', n(H), '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', '1',
    '0', 'LAYER', '2', layer, '70', '0', '62', '7', '6', 'CONTINUOUS', '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES'];
  for (const l of lay.lines) for (const s of joinStrokes(l.strokes)) {
    out.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '0', '10', '0', '20', '0', '30', '0');
    for (const [x, y] of s) out.push('0', 'VERTEX', '8', layer, '10', n(x), '20', n(H - y), '30', '0');
    out.push('0', 'SEQEND', '8', layer);
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n') + '\r\n';
}
