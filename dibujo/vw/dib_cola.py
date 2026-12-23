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


FUNCIONES = "https://ehzfnxqmvaejuxzqkofd.supabase.co/functions/v1/"


def escribe_ifc(js, ruta_ifc, titulo):
    """El .ifc junto al .vwx: lo escribe ifc.js (en la función «dibujo-mcp») del mismo JSON que se ha convertido, con una planta
    por capa con BIM y sin límite de plantas. No pasa por Vectorworks."""
    doc = json.load(open(js, encoding="utf-8"))
    tk = subprocess.run([os.path.join(VW, "visor_claude", "token.sh")], capture_output=True, text=True, timeout=40).stdout.strip()
    req = urllib.request.Request(FUNCIONES + "dibujo-mcp/ifc", data=json.dumps({"doc": doc, "nombre": titulo}).encode("utf-8"), method="POST",
                                 headers={"apikey": clave(), "Authorization": "Bearer " + tk, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        datos = r.read()
        cuenta = r.headers.get("X-Ifc-Cuenta") or ""
    if not datos.startswith(b"ISO-10303-21"):
        raise ValueError("respuesta inesperada: %r" % datos[:120])
    with open(ruta_ifc + ".tmp", "wb") as f:
        f.write(datos)
    os.replace(ruta_ifc + ".tmp", ruta_ifc)
    return cuenta


ORDEN_COPIA = '''# documento: {plantilla}
# {nombre} · app de dibujo arrova: copia de «{origen}» para importarla (el original no se abre)
import shutil
shutil.copy2({origen!r}, {destino!r})
resultado = {{"copiado": {destino!r}}}
fin = True
'''
ORDEN_IMPORT = '''# documento: {ruta}
# {nombre} · app de dibujo arrova: leer «{titulo}» (copia) y pasarlo al formato de la app
import sys, importlib
sys.path.insert(0, "{d}")
import de_vwx; importlib.reload(de_vwx)
resultado = de_vwx.exportar({json!r}, {titulo!r})
fin = True
'''


def orden(texto, sufijo):
    nombre = "dib_%d_%s.py" % (int(time.time()), sufijo)
    with open(os.path.join(ENTRADA, nombre + ".tmp"), "w", encoding="utf-8") as f:
        f.write(texto.replace("{NOMBRE}", nombre[:-3]))
    os.replace(os.path.join(ENTRADA, nombre + ".tmp"), os.path.join(ENTRADA, nombre))
    return nombre


def resultado(nombre):
    res = os.path.join(SALIDA, nombre[:-3] + ".resultado.json")
    return json.load(open(res, encoding="utf-8")) if os.path.exists(res) else None


def importaciones():
    """Importar .vwx a la app: 1) el Vectorworks de Claude copia el archivo (también desde Dropbox, que python no puede leer),
    2) abre la COPIA y la pasa a JSON con de_vwx.py, 3) se sube a Supabase como dibujo nuevo. Nunca se abre el original."""
    try:
        pend = rpc("dib_import_cola", {}) or []
    except Exception:
        return
    for x in pend:
        est = os.path.join(COLA, "imp_" + x["id"] + ".estado")
        e = json.load(open(est, encoding="utf-8")) if os.path.exists(est) else None
        ruta = x["ruta"].strip()
        titulo = os.path.splitext(os.path.basename(ruta))[0]
        fallo = lambda m: (rpc("dib_import_hecho", {"p_id": x["id"], "p_nombre": None, "p_doc": None, "p_error": m}), log("importar %s: %s" % (ruta, m)), os.path.exists(est) and os.remove(est))
        if e is None:
            ext = os.path.splitext(ruta)[1].lower()
            if ext in (".vwxw", ".vwxp"):
                fallo("Es un archivo de Project Sharing (%s): no lo abro para no tocar el proyecto. Usa un .vwx (p. ej. File › Save a Copy As)." % ext)
                continue
            if ext != ".vwx":
                fallo("Solo se importan archivos .vwx")
                continue
            destino = os.path.join(DESTINO, "_import_%s.vwx" % x["id"][:8])
            n = orden(ORDEN_COPIA.format(plantilla=PLANTILLA, nombre="{NOMBRE}", origen=ruta, destino=destino), "copia_" + x["id"][:8])
            json.dump({"fase": "copia", "orden": n, "destino": destino, "t": time.time()}, open(est, "w", encoding="utf-8"))
            log("importar %s → copia (%s)" % (ruta, n))
            continue
        r = resultado(e["orden"])
        if r is None:
            if time.time() - e["t"] > 1800:
                fallo("Vectorworks no ha terminado en 30 min")
            continue
        if not r.get("ok"):
            fallo(("No se pudo copiar el archivo: " if e["fase"] == "copia" else "Error al leerlo: ") + (r.get("error") or "")[-400:])
            continue
        if e["fase"] == "copia":
            js = os.path.join(COLA, "imp_" + x["id"] + ".json")
            n = orden(ORDEN_IMPORT.format(ruta=e["destino"], nombre="{NOMBRE}", titulo=titulo, d=D, json=js), "imp_" + x["id"][:8])
            json.dump({"fase": "lee", "orden": n, "destino": e["destino"], "json": js, "t": time.time()}, open(est, "w", encoding="utf-8"))
            log("importar %s → lectura (%s)" % (ruta, n))
            continue
        doc = json.load(open(e["json"], encoding="utf-8"))
        res = r.get("resultado") or {}
        av = "; ".join((res.get("avisos") or [])[:8])
        rpc("dib_import_hecho", {"p_id": x["id"], "p_nombre": titulo, "p_doc": doc, "p_error": ("Importado con avisos: " + av) if av else None})
        log("importado %s → %s" % (ruta, res.get("cuenta")))
        os.remove(est)
        os.remove(e["json"])


def publica_lista():
    """Cada 10 min: los .vwx de ~/Claude/Vworks (proyectos y salidas de la app) para el diálogo «Import from Vectorworks»."""
    marca = os.path.join(COLA, ".lista")
    if os.path.exists(marca) and time.time() - os.path.getmtime(marca) < 600:
        return
    out = []
    for raiz in (os.path.join(VW, "proyectos"), DESTINO):
        for dp, dn, fn in os.walk(raiz):
            dn[:] = [x for x in dn if not x.startswith(".") and x != "VW Backup"]
            for f in fn:
                if f.lower().endswith(".vwx") and not f.startswith(("_", ".")):
                    p = os.path.join(dp, f)
                    out.append({"nombre": f, "ruta": p, "carpeta": os.path.relpath(dp, VW), "t": int(os.path.getmtime(p))})
    out.sort(key=lambda x: -x["t"])
    try:
        rpc("dib_ficheros_pub", {"p_lista": out[:200]})
        open(marca, "w").close()
    except Exception:
        pass


def nuevos():
    """dibujo/nuevos/<nombre>.json (un dibujo entero que deja Claude, demasiado grande para mandarlo por operaciones) → dibujo nuevo de la app.
    Si trae «_vwx»: true, se pide también su .vwx."""
    d = os.path.join(D, "nuevos")
    for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        if not f.endswith(".json"):
            continue
        p = os.path.join(d, f)
        doc = json.load(open(p, encoding="utf-8"))
        os.replace(p, p + ".visto")                                # una sola vez, también si falla
        pide = doc.pop("_vwx", False)
        r = rpc("dib_guardar", {"p_id": None, "p_nombre": doc.get("nombre") or f[:-5], "p_doc": doc, "p_version": 0})
        if pide:
            rpc("dib_pedir_vwx", {"p_id": r["id"]})
        os.remove(p + ".visto")
        log("dibujo nuevo «%s» %s" % (doc.get("nombre"), r))


def limpia():
    """Copias temporales de las importaciones (_import_*.vwx y sus copias de seguridad) e imágenes de paso, cuando ya no están abiertas."""
    for f in os.listdir(DESTINO):
        p = os.path.join(DESTINO, f)
        if f.startswith("_import_") and f.endswith(".vwx") and not abierto(p) and time.time() - os.path.getmtime(p) > 1800:
            if not any(open(os.path.join(COLA, g), encoding="utf-8").read().find(p) >= 0 for g in os.listdir(COLA) if g.endswith(".estado")):
                os.remove(p)
                log("borrada la copia temporal %s" % f)
    bk = os.path.join(DESTINO, "VW Backup")
    if os.path.isdir(bk):
        for f in os.listdir(bk):
            if f.startswith("_import_") and time.time() - os.path.getmtime(os.path.join(bk, f)) > 1800:
                os.remove(os.path.join(bk, f))
    for f in os.listdir(COLA):
        if f.startswith("img_") and time.time() - os.path.getmtime(os.path.join(COLA, f)) > 86400:
            os.remove(os.path.join(COLA, f))


def main():
    reinicia_vw_si_toca()
    os.makedirs(COLA, exist_ok=True)
    os.makedirs(DESTINO, exist_ok=True)
    # 1 · órdenes terminadas → Supabase
    for f in os.listdir(COLA):
        if not f.endswith(".estado") or f.startswith("imp_"):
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
        res_ = r.get("resultado") if isinstance(r.get("resultado"), dict) else {}
        avisos = (res_.get("avisos") or [])
        avisos = [a for a in avisos if "creada" not in a]          # crear una trama o clase de la biblioteca no es un problema
        # con muros o espacios: el .ifc junto al .vwx (mismo nombre)
        # (salvo en un proyecto que ya tiene su BIM: «ifcDe» dice cuál es, y no se hace otro IFC distinto al lado)
        if r.get("ok") and res_.get("bim") and not json.load(open(os.path.join(COLA, e["id"] + ".json"), encoding="utf-8")).get("ifcDe"):
            try:
                cta = escribe_ifc(os.path.join(COLA, e["id"] + ".json"), e["ruta"][:-4] + ".ifc", e.get("titulo", ""))
                log("ifc %s → %s %s" % (e["id"], e["ruta"][:-4] + ".ifc", cta))
            except Exception as ex:
                avisos.append("el .vwx está hecho pero el IFC no: %s" % (ex,))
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
        json.dump({"id": x["id"], "orden": nombre, "ruta": ruta, "t": time.time(), "titulo": x["nombre"], "fase": "vwx"}, open(est, "w", encoding="utf-8"))
        log("pedido %s «%s» → %s" % (x["id"], x["nombre"], nombre))


if __name__ == "__main__":
    try:
        main()
    except Exception as ex:
        log("error: %r" % (ex,))
    for paso in (nuevos, importaciones, publica_lista, limpia):
        try:
            paso()
        except Exception as ex:
            log("error en %s: %r" % (paso.__name__, ex))
