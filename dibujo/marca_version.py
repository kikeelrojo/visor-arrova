#!/usr/bin/env python3
"""Pone ?v=<fecha-hora> a estilo.css y a los .js propios de index.html, para que el navegador (y el iPad) carguen siempre la versión publicada."""
import re, time, os
v = time.strftime("%Y%m%d%H%M")
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "index.html"); s = open(p, encoding="utf-8").read()
s = re.sub(r'(href="estilo\.css)(\?v=\d+)?"', r'\1?v=%s"' % v, s)
s = re.sub(r'(src="(?:nucleo|importa|herramientas|constru|cuerpos|vport|mezcla|proyecto|archivo|nurbs|espacio|dwg|muros|materiales|redibujo|ops|ifc|bim|app|lib2d|lib3d|tresd)\.js)(\?v=\d+)?"', r'\1?v=%s"' % v, s)
open(p, "w", encoding="utf-8").write(s)
print(v)
