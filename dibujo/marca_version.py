#!/usr/bin/env python3
"""Pone ?v=<fecha-hora> a estilo.css y a los .js propios de index.html, para que el navegador (y el iPad) carguen siempre la versión publicada."""
import re, time
v = time.strftime("%Y%m%d%H%M")
p = "index.html"; s = open(p, encoding="utf-8").read()
s = re.sub(r'(href="estilo\.css)(\?v=\d+)?"', r'\1?v=%s"' % v, s)
s = re.sub(r'(src="(?:nucleo|app|lib2d|lib3d|tresd)\.js)(\?v=\d+)?"', r'\1?v=%s"' % v, s)
open(p, "w", encoding="utf-8").write(s)
print(v)
