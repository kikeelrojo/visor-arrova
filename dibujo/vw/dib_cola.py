#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
dib_cola.py · cola «Pasar a Vectorworks» de la app de dibujo arrova (lo llama vigia.sh cada ~30 s).

1. Pregunta a Supabase (con la cuenta de Claude, token.sh) qué dibujos piden .vwx.
2. Para cada uno: guarda el JSON en dibujo/cola, copia la plantilla al destino y deja una orden en Entrada
   (el servicio del puente abre el Vectorworks de Claude, convierte con a_vwx.py y guarda).
3. Cuando la orden ha terminado, apunta en Supabase la ruta del .vwx (o el error).
Solo usa la biblioteca estándar de Python.
"""
import json
import os
import re
import shutil
import subprocess
import time
import urllib.request

VW = os.path.expanduser("~/Claude/Vworks")
D = os.path.join(VW, "dibujo")
COLA = os.path.join(D, "cola")
ENTRADA = os.path.join(VW, "Entrada")
SALIDA = os.path.join(VW, "Salida")
PLANTILLA = os.path.join(D, "plantilla", "plantilla_arrova.vwx")
# (sin tocar Dropbox: macOS pide permiso a python3 para entrar ahí y el proceso se queda esperando)
DESTINO = os.path.join(D, "salida")
U = "https://ehzfnxqmvaejuxzqkofd.supabase.co/rest/v1/rpc/"
LOG = os.path.join(D, "cola.log")


def log(t):
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + t + "\n")


def clave():
    with open(os.path.join(VW, "visor_claude", "token.sh"), encoding="utf-8") as f:
        m = re.search(r'K="([^"]+)"', f.read())
    return m.group(1)


def rpc(nombre, args):
    tk = subprocess.run([os.path.join(VW, "visor_claude", "token.sh")], capture_output=True, text=True, timeout=40).stdout.strip()
    req = urllib.request.Request(U + nombre, data=json.dumps(args).encode("utf-8"), method="POST",
                                 headers={"apikey": clave(), "Authorization": "Bearer " + tk, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8") or "null")


def limpio(n):
    n = re.sub(r"[^\w .\-]+", "", n or "dibujo", flags=re.UNICODE).strip() or "dibujo"
    return n[:80]


def abierto(ruta):
    d, b = os.path.dirname(ruta), os.path.basename(ruta)
    return any(os.path.exists(os.path.join(d, "." + x + ".lck")) for x in (b, os.path.splitext(b)[0]))


ORDEN = '''# documento: {ruta}
# {nombre} · app de dibujo arrova: «{titulo}» (versión {version}) a .vwx
import sys, importlib
sys.path.insert(0, "{d}")
import a_vwx; importlib.reload(a_vwx)
resultado = a_vwx.convertir("{json}", guardar="{ruta}")
fin = True
'''


def reinicia_vw_si_toca():
    """Si existe dibujo/REINICIAR_VW (lo deja Claude cuando el Vectorworks DE CLAUDE se queda bloqueado, p. ej. con el aviso de
    «open document limit»), se termina ese proceso. Nunca toca el Vectorworks de Enrique: solo el pid de auto/vectorworks_claude.pid
    y solo si ese proceso es Vectorworks. La próxima orden lo vuelve a abrir limpio."""
    marca = os.path.join(D, "REINICIAR_VW")
    if not os.path.exists(marca):
        return
    os.remove(marca)
    try:
        pid = int(open(os.path.join(VW, "auto", "vectorworks_claude.pid")).read().strip())
        com = subprocess.run(["ps", "-p", str(pid), "-o", "comm="], capture_output=True, text=True).stdout
        if "/Contents/MacOS/Vectorworks" not in com:
            log("reiniciar: el pid %d no es un Vectorworks (%s)" % (pid, com.strip()))
            return
        os.kill(pid, 15)
        for _ in range(10):
            time.sleep(1)
            try:
                os.kill(pid, 0)
            except OSError:
                break
        else:
            os.kill(pid, 9)
        log("reiniciado el Vectorworks de Claude (pid %d)" % pid)
    except Exception as ex:
        log("reiniciar: %r" % (ex,))


def main():
    reinicia_vw_si_toca()
    os.makedirs(COLA, exist_ok=True)
    os.makedirs(DESTINO, exist_ok=True)
    # 1 · órdenes terminadas → Supabase
    for f in os.listdir(COLA):
        if not f.endswith(".estado"):
            continue
        p = os.path.join(COLA, f)
        e = json.load(open(p, encoding="utf-8"))
        res = os.path.join(SALIDA, e["orden"][:-3] + ".resultado.json")
        if not os.path.exists(res):
            if time.time() - e["t"] > 1800:
                rpc("dib_vwx_hecho", {"p_id": e["id"], "p_ruta": None, "p_error": "Vectorworks no ha hecho la conversión en 30 min"})
                os.remove(p)
            continue
        r = json.load(open(res, encoding="utf-8"))
        err = None if r.get("ok") else (r.get("error") or "error")[-600:]
        avisos = ((r.get("resultado") or {}).get("avisos") or []) if isinstance(r.get("resultado"), dict) else []
        avisos = [a for a in avisos if "creada" not in a]          # crear una trama o clase de la biblioteca no es un problema
        if not err and avisos:
            err = "Hecho, con avisos: " + "; ".join(avisos[:8])
        rpc("dib_vwx_hecho", {"p_id": e["id"], "p_ruta": None if not r.get("ok") else e["ruta"], "p_error": err})
        log("hecho %s → %s %s" % (e["id"], e["ruta"], err or ""))
        os.remove(p)
    # 2 · pedidos nuevos
    pend = rpc("dib_cola", {}) or []
    for x in pend:
        est = os.path.join(COLA, x["id"] + ".estado")
        if os.path.exists(est):
            continue                                   # ya en marcha
        # un archivo por versión: nunca se escribe encima de uno que pueda estar abierto en algún Vectorworks
        ruta = os.path.join(DESTINO, "%s v%d.vwx" % (limpio(x["nombre"]), x["version"]))
        if abierto(ruta):
            rpc("dib_vwx_hecho", {"p_id": x["id"], "p_ruta": None, "p_error": "El .vwx está abierto en Vectorworks: ciérralo y vuelve a pedirlo"})
            continue
        js = os.path.join(COLA, x["id"] + ".json")
        with open(js, "w", encoding="utf-8") as f:
            json.dump(x["doc"], f, ensure_ascii=False)
        shutil.copyfile(PLANTILLA, ruta)
        nombre = "dib_%d_%s.py" % (int(time.time()), x["id"][:8])
        with open(os.path.join(ENTRADA, nombre + ".tmp"), "w", encoding="utf-8") as f:
            f.write(ORDEN.format(ruta=ruta, nombre=nombre[:-3], titulo=x["nombre"], version=x["version"], d=D, json=js))
        os.replace(os.path.join(ENTRADA, nombre + ".tmp"), os.path.join(ENTRADA, nombre))
        json.dump({"id": x["id"], "orden": nombre, "ruta": ruta, "t": time.time()}, open(est, "w", encoding="utf-8"))
        log("pedido %s «%s» → %s" % (x["id"], x["nombre"], nombre))


if __name__ == "__main__":
    try:
        main()
    except Exception as ex:
        log("error: %r" % (ex,))
