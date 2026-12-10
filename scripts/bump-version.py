#!/usr/bin/env python3
"""Stamp ?v=N on every script, stylesheet and module import, and the service
worker cache name, so browsers without a service worker (Brave on iPhone)
don't keep running old files from GitHub Pages' 10-minute cache.
Usage: python3 scripts/bump-version.py 11"""
import pathlib, re, sys

v = sys.argv[1]
root = pathlib.Path(__file__).resolve().parent.parent
for path in [root / 'index.html', *(root / 'js').glob('*.js')]:
    text = path.read_text()
    text = re.sub(r"""((?:from|import)\s*\(?\s*['"]\./[\w-]+\.js)(\?v=\d+)?(['"])""", rf"\1?v={v}\3", text)
    text = re.sub(r'(src="js/main\.js|href="launcher\.css)(\?v=\d+)?"', rf'\1?v={v}"', text)
    path.write_text(text)
(root / 'version.json').write_text(f'{{"v": {v}}}\n')
main = root / 'js' / 'main.js'
main.write_text(re.sub(r"const VERSION = \d+;", f"const VERSION = {v};", main.read_text()))
sw = root / 'sw.js'
sw.write_text(re.sub(r"homescreen-v\d+", f"homescreen-v{v}", sw.read_text()))
