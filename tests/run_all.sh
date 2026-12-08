#!/bin/sh
# Unit tests (Node 20), build, browser test (python3 + ezdxf + playwright chromium).
set -e
cd "$(dirname "$0")/.."
node --test tests/
python3 build.py >/dev/null
python3 tests/e2e.py
python3 tests/seo_check.py
