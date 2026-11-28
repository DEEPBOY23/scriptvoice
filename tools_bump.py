#!/usr/bin/env python3
"""Met à jour le numéro de version de l'appli : chaque module JS est chargé avec ?v=VERSION
(carte d'import dans index.html). Le téléphone ne peut ainsi jamais mélanger d'anciens et de
nouveaux fichiers après une mise à jour. Usage : python3 tools_bump.py 1.3.0"""
import json, os, re, sys
from pathlib import Path
app = Path(__file__).parent / os.environ.get("SV_APP", "app")
v = sys.argv[1]
mods = sorted(p.name for p in (app / "js").glob("*.js"))
imap = {"imports": {f"./js/{m}": f"./js/{m}?v={v}" for m in mods}}
html = (app / "index.html").read_text()
block = '<script type="importmap">' + json.dumps(imap, ensure_ascii=False) + "</script>"
html = re.sub(r'\s*<script type="importmap">.*?</script>', "", html, flags=re.S)
html = re.sub(r'<script type="module" src="js/main\.js[^"]*"></script>', block + f'\n  <script type="module" src="js/main.js?v={v}"></script>', html)
html = re.sub(r'css/app\.css(\?v=[^"]*)?"', f'css/app.css?v={v}"', html)
(app / "index.html").write_text(html)
sw = (app / "sw.js").read_text()
(app / "sw.js").write_text(re.sub(r"const VERSION = 'sv-[^']*';", f"const VERSION = 'sv-{v}';", sw))
print("version", v, "—", len(mods), "modules")
