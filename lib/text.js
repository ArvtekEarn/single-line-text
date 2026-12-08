// Single-line text layout: turns text + a compiled stroke font (web/fonts/<id>.json) into open polylines in
// millimetres, y pointing down, origin at the top-left of the design (margin included). Pure: runs in the
// browser and in Node tests.

// Characters many fonts lack, replaced by look-alikes the font usually has.
const FALLBACK = {
  '’': "'", '‘': "'", '‚': ',', '′': "'", '“': '"', '”': '"', '„': '"',
  '″': '"', '–': '-', '—': '-', '−': '-', '‐': '-', '‑': '-', '…': '...',
  'œ': 'oe', 'Œ': 'OE', 'æ': 'ae', 'Æ': 'AE', ' ': ' ', ' ': ' ', ' ': ' ',
  '\t': ' ', '«': '"', '»': '"', '‹': "'", '›': "'", '€': 'EUR', 'ẞ': 'SS',
};

/** Glyph for one character: the font's own, else a fallback string, else null. Returns a list of glyphs. */
export function glyphsFor(font, ch) {
  const g = font.glyphs[ch];
  if (g) return [g];
  const alt = FALLBACK[ch];
  if (alt !== undefined) {
    const gs = [...alt].map((c) => font.glyphs[c]);
    if (gs.every(Boolean)) return gs;
  }
  const nfc = ch.normalize('NFC');
  if (nfc !== ch && font.glyphs[nfc]) return [font.glyphs[nfc]];
  return null;
}

/**
 * @param {object} font compiled font
 * @param {string} text may contain several lines
 * @param {{height?:number, spacing?:number, lineGap?:number, align?:'left'|'center'|'right', margin?:number}} o
 *   height: capital letter height in mm; spacing: extra mm between letters; lineGap: line distance as a multiple
 *   of the capital height; margin: mm around the design.
 */
export function layout(font, text, o = {}) {
  const height = o.height ?? 10, spacing = o.spacing ?? 0, lineGap = o.lineGap ?? 1.6, margin = o.margin ?? 2;
  const align = o.align ?? 'left';
  const k = height / font.cap; // mm per font unit
  const missing = new Set();
  const rows = String(text).replace(/\r\n?/g, '\n').normalize('NFC').split('\n').map((line) => {
    let x = 0;
    const strokes = [];
    const chars = [...line];
    chars.forEach((ch, i) => {
      const gs = glyphsFor(font, ch);
      if (!gs) { if (ch.trim()) missing.add(ch); x += (font.glyphs[' ']?.a ?? font.cap / 2) * k; return; }
      for (const g of gs) {
        for (const s of g.s) strokes.push(s.map(([gx, gy]) => [x + gx * k, -gy * k]));
        x += g.a * k;
      }
      if (i < chars.length - 1) x += spacing;
    });
    return { text: line, strokes, advance: x };
  });
  // Bounds over the real ink (script swashes can go left of 0 or past the advance).
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const pitch = height * lineGap;
  rows.forEach((r, i) => {
    const w = r.advance;
    r.dx = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
    r.dy = i * pitch;
    for (const s of r.strokes) for (const [x, y] of s) {
      minX = Math.min(minX, x + r.dx); maxX = Math.max(maxX, x + r.dx);
      minY = Math.min(minY, y + r.dy); maxY = Math.max(maxY, y + r.dy);
    }
  });
  if (minX === Infinity) { minX = maxX = minY = maxY = 0; }
  const ox = margin - minX, oy = margin - minY;
  const lines = rows.map((r) => ({
    text: r.text,
    strokes: r.strokes.map((s) => s.map(([x, y]) => [round(x + r.dx + ox), round(y + r.dy + oy)])),
  }));
  return {
    lines,
    width: round(maxX - minX + 2 * margin),
    height: round(maxY - minY + 2 * margin),
    missing: [...missing],
  };
}

const round = (v) => Math.round(v * 1000) / 1000;

/** Join strokes whose end meets the next one's start (within tol mm): fewer pen lifts, same drawing. */
export function joinStrokes(strokes, tol = 0.05) {
  const out = [];
  for (const s of strokes) {
    const last = out[out.length - 1];
    if (last) {
      const [ex, ey] = last[last.length - 1];
      if (Math.hypot(ex - s[0][0], ey - s[0][1]) <= tol) { last.push(...s.slice(1)); continue; }
    }
    out.push(s.slice());
  }
  return out;
}

/** Total pen-down length in mm (useful to compare and to test). */
export function inkLength(strokes) {
  let L = 0;
  for (const s of strokes) for (let i = 1; i < s.length; i++) L += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  return L;
}

/** Safe, unique file names for batch mode (one file per line). Keeps letters with accents, drops the rest. */
export function fileNames(lines, ext) {
  const seen = new Map();
  return lines.map((t, i) => {
    let base = t.normalize('NFC').trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, '-').slice(0, 60)
      .replace(/^[.-]+|[.-]+$/g, '');
    if (!base) base = `line-${i + 1}`;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return `${n > 1 ? `${base}-${n}` : base}.${ext}`;
  });
}
