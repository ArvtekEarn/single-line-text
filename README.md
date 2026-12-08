# Single line font generator: text → SVG & DXF

Type text, pick one of 11 single-line (stroke) fonts, download SVG or DXF at real size in millimetres for a Cricut
pen, Silhouette sketch pen, pen plotter or laser engraver. One file per name in batch mode. EN/FR/DE/NL/IT/ES pages.
Everything runs in the browser.

    python3 tools/build_fonts.py   # only when fonts-src/ changes → web/fonts/*.json
    python3 build.py               # → dist/
    node --test tests/ && python3 tests/e2e.py   # needs ezdxf + playwright (chromium)

Code: MIT (see LICENSE). Fonts keep their own licences: see fonts-src/ and the list on the page.
