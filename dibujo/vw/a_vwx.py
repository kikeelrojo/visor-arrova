# -*- coding: utf-8 -*-
"""
a_vwx.py · app de dibujo arrova → Vectorworks (objetos nativos)

Lo carga una orden del puente con el archivo ya abierto (una copia de plantilla_arrova.vwx):

    import sys; sys.path.insert(0, "/Users/rojo/Claude/Vworks/dibujo"); import a_vwx, importlib; importlib.reload(a_vwx)
    resultado = a_vwx.convertir("/Users/rojo/Claude/Vworks/dibujo/cola/<id>.json", guardar="/ruta/salida.vwx")

Principios (FORMATO.md):
- Tipos de línea, tramas y clases se usan POR SU NOMBRE: los de la plantilla mandan. Solo se crea lo que falte,
  con la definición exacta de la biblioteca (tramas: los mismos niveles que leímos de Vectorworks).
- La geometría va en capas de diseño; textos y cotas del dibujo, como anotaciones del viewport.
- Las cotas son objetos cota reales (LinearDim) en la clase Dimension.
- Los viewports se crean duplicando el viewport modelo de la plantilla («_vp_modelo»), que es lo que funciona.
"""
import json
import math

import vs

IN = 25.4
AVISOS = []


NOTAS = ("eje", "nivel", "pendiente", "norte", "escalag", "ruptura", "detalle")
FORMAS = {"rampa": ("Rampa", "IfcRamp"), "barandilla": ("Barandilla", "IfcRailing"), "cubierta": ("Cubierta", "IfcRoof"), "terreno": ("Terreno", "IfcSite")}
LIB_EJE = "/Applications/Vectorworks 2025/Libraries/Annotations/Grid Line (styles)/Grid Line.vwx"


def _mils(mm):
    return int(round(float(mm) / 0.0254))


def _c16(c):
    return tuple(int(x) * 257 for x in c)


def _aviso(t):
    if len(AVISOS) < 200:
        AVISOS.append(t)


# ------------------------------------------------------------------ recursos
def _trama(nombre, defi):
    """La trama de la plantilla si existe; si no, se crea con los niveles de la biblioteca (mismos que en VW)."""
    if not nombre:
        return 0
    i = vs.Name2Index(nombre)
    if i:
        return i
    if not defi or not defi.get("niveles"):
        _aviso("falta la trama «%s» y no está en la biblioteca" % nombre)
        return 0
    pagina = defi.get("unidad") != "mundo"
    vs.BeginVectorFillN(nombre, pagina, False, 0)
    for nv in defi["niveles"]:
        a = math.radians(nv["ang"])
        u = (math.cos(a), math.sin(a))
        n = (-u[1], u[0])
        per = nv.get("periodo")
        rep = (u[0] * per, u[1] * per) if per else (u[0] * nv["esp"], u[1] * nv["esp"])
        des = nv.get("desfase") or 0.0
        off = (n[0] * nv["esp"] + u[0] * des, n[1] * nv["esp"] + u[1] * des)
        dash = (nv["guion"] / per) if per else 1.0
        vs.AddVectorFillLayer(nv["o"][0] / IN, nv["o"][1] / IN, rep[0] / IN, rep[1] / IN, off[0] / IN, off[1] / IN,
                              dash, _mils(nv.get("lw") or 0), 255)
    vs.EndVectorFill()
    _aviso("trama «%s» creada desde la biblioteca" % nombre)
    return vs.Name2Index(nombre)


def _tipo_linea(nombre):
    if not nombre:
        return 2                      # continua
    if nombre == "sin":
        return 0
    i = vs.Name2Index(nombre)
    if i:
        return -i
    _aviso("falta el tipo de línea «%s»: se deja continua" % nombre)
    return 2


def _ifc(h, entidad, nombre=None, alternativa=None):
    """Entidad IFC del objeto (sin ella Vectorworks no lo exporta al IFC) y su nombre."""
    try:
        ok = vs.IFC_SetIFCEntity(h, entidad)
        if not ok and alternativa:
            ok = vs.IFC_SetIFCEntity(h, alternativa)
        if nombre:
            vs.IFC_SetEntityProp(h, "Name", str(nombre))
        return ok
    except Exception:
        _aviso("no se pudo poner la entidad IFC %s" % entidad)
        return False


# ------------------------------------------------------------------ escaleras: las mismas cuentas que muros.js (plantaEsc, corteEsc,
# expandeEscalera, prismasEsc); prueba_escalera.mjs comprueba que las dos dan lo mismo
def escalera_contras(o):
    return sum(o["tramos"]) + len(o["tramos"])


def escalera_contra(o):
    return float(o.get("h") or 0) / escalera_contras(o)


def _esc_planta(o):
    w, g, a0 = float(o["ancho"]), float(o["huella"]), math.radians(float(o.get("ang") or 0))
    u = (math.cos(a0), math.sin(a0))
    n = (-u[1], u[0])
    d = {"izq": w / 2, "der": -w / 2}.get(o.get("alin"), 0.0)
    c = (float(o["p"][0]) + n[0] * d, float(o["p"][1]) + n[1] * d)
    ojo, giros, k = float(o.get("ojo") or 0), o.get("giros") or [], 0
    items, eje, tr = [], [], []
    for i, m in enumerate(o["tramos"]):
        P = lambda x, y, c=c, u=u, n=n: (c[0] + u[0] * x + n[0] * y, c[1] + u[1] * x + n[1] * y)
        tr.append({"c": c, "u": u, "n": n, "m": m, "k0": k})
        eje.append((c, k))
        for j in range(m):
            k += 1
            items.append({"tipo": "peldano", "k": k, "v": [P(j * g, -w / 2), P((j + 1) * g, -w / 2), P((j + 1) * g, w / 2), P(j * g, w / 2)]})
        c = P(m * g, 0)
        if i == len(o["tramos"]) - 1:
            eje.append((c, k + 1))
            break
        P = lambda x, y, c=c, u=u, n=n: (c[0] + u[0] * x + n[0] * y, c[1] + u[1] * x + n[1] * y)
        G = giros[i] if i < len(giros) else 0
        s = (G > 0) - (G < 0)
        k += 1
        if abs(G) == 2:
            y = w / 2 + ojo
            q = [P(*z) for z in ((0, -s * w / 2), (w, -s * w / 2), (w, s * (y + w)), (0, s * (y + w)), (0, s * y), (0, s * w / 2))]
            items.append({"tipo": "descanso", "k": k, "v": q if s > 0 else q[::-1]})
            m2 = s * (w + ojo)
            eje += [(P(w / 2, 0), k), (P(w / 2, m2), k)]
            c, u, n = P(0, m2), (-u[0], -u[1]), (-n[0], -n[1])
        else:
            items.append({"tipo": "descanso", "k": k, "v": [P(0, -w / 2), P(w, -w / 2), P(w, w / 2), P(0, w / 2)]})
            if not G:
                c = P(w, 0)
            else:
                eje.append((P(w / 2, 0), k))
                c = P(w / 2, s * w / 2)
                u = (n[0] * s, n[1] * s)
                n = (-u[1], u[0])
    return items, eje, tr


def _esc_corte(o, items):
    r, z = escalera_contra(o), float(o.get("corte") or 1500)
    for i in range(1, len(items)):
        if items[i]["tipo"] == "peldano" and items[i]["k"] * r >= z - 1e-6:
            return i
    return -1


def _esc_lineas(items, sin=()):
    clave = lambda a, b: (_red((a[0] + b[0]) * 5), _red((a[1] + b[1]) * 5), _red(math.hypot(a[0] - b[0], a[1] - b[1])))
    M, orden = {}, []
    for it in items:
        v = it["v"]
        for i, a in enumerate(v):
            b = v[(i + 1) % len(v)]
            if math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5:
                continue
            q = clave(a, b)
            if q in M:
                M[q][2] += 1
            else:
                M[q] = [a, b, 1]
                orden.append(q)
    quita = set(clave(a, b) for a, b in sin)
    dentro = [(M[q][0], M[q][1]) for q in orden if q not in quita and M[q][2] > 1]
    fuera = [(M[q][0], M[q][1]) for q in orden if q not in quita and M[q][2] == 1]
    D = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
    i = 0
    while i < len(fuera):
        for j in range(i + 1, len(fuera)):
            (a, b), (c, d) = fuera[i], fuera[j]
            L = D(a, b)
            v = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            jt = (a, d) if D(b, c) < 0.5 else (c, b) if D(a, d) < 0.5 else (a, c) if D(b, d) < 0.5 else (b, d) if D(a, c) < 0.5 else None
            if not jt or abs((d[0] - c[0]) * v[1] - (d[1] - c[1]) * v[0]) > 1e-3 * D(c, d):
                continue
            fuera[i] = jt
            del fuera[j]
            i = -1
            break
        i += 1
    return dentro, fuera


def _red(x):
    return int(math.floor(x + 0.5))


def escalera_lineas(o, e):
    """El dibujo en planta: líneas {a, b, clase…}."""
    items, eje, _ = _esc_planta(o)
    caso = o.get("caso") or "arranque"
    ic = -1 if caso == "llegada" else _esc_corte(o, items)
    out, cl, extra = [], o.get("clase") or "l-0.05", dict((k, o[k]) for k in ("lw", "linea", "pluma") if k in o)
    med = lambda a, b: ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)

    def lin(a, b, c=None):
        x = dict(extra) if not c else dict((k, v) for k, v in extra.items() if k == "pluma")
        x.update(t="linea", clase=c or cl, a=[a[0], a[1]], b=[b[0], b[1]])
        out.append(x)

    def pinta(l, solo_fuera=False, c=None):
        for a, b in l[1] + ([] if solo_fuera else l[0]):
            lin(a, b, c)

    def flecha(d, dk, h, hk):
        P = []
        for p in [d] + [q for q, k in eje if dk < k < hk] + [h]:
            P.append(p)
        P = [p for i, p in enumerate(P) if not i or math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1]
        for i in range(len(P) - 2, 0, -1):
            if abs((P[i][0] - P[i - 1][0]) * (P[i + 1][1] - P[i][1]) - (P[i][1] - P[i - 1][1]) * (P[i + 1][0] - P[i][0])) < 1:
                del P[i]
        for i in range(1, len(P)):
            lin(P[i - 1], P[i])
        if len(P) < 2:
            return
        b, a = P[-1], P[-2]
        L = math.hypot(a[0] - b[0], a[1] - b[1])
        v = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
        t = min(0.63 * (e or 50), L / 2)
        s = t * 0.57
        for y in (1, -1):
            lin(b, (b[0] - v[0] * t - v[1] * s * y, b[1] - v[1] * t + v[0] * s * y))

    ini, fin = eje[0][0], eje[-1][0]
    if ic < 0:
        pinta(_esc_lineas(items))
        flecha(ini, 0, fin, 1e9)
        return out
    v0 = items[ic]["v"]
    e0 = (v0[0], v0[3])
    if caso == "superpuesta":
        pinta(_esc_lineas(items))
        lin(v0[0], v0[2])
        flecha(ini, 0, med(*e0), items[ic]["k"])
        if ic < len(items) - 1:
            flecha(med(v0[1], v0[2]), items[ic]["k"] + 0.5, fin, 1e9)
        return out
    pinta(_esc_lineas(items[:ic]))
    flecha(ini, 0, med(*e0), items[ic]["k"])
    if o.get("sobre") != "nada":
        pinta(_esc_lineas(items[ic:], [e0]), o.get("sobre") != "peldanos", "l-dashed")
    return out


def escalera_prismas(o):
    """El cuerpo: prismas como los de cuna() {p, e, u, w, L, pol}: cada tramo con su perfil dentado y cada descanso, su losa."""
    items, _, tr = _esc_planta(o)
    w, g, r, z0, t = float(o["ancho"]), float(o["huella"]), escalera_contra(o), float(o.get("z0") or 0), float(o.get("losa") or 150)
    v = t * math.hypot(g, r) / g
    out = []
    for i, q in enumerate(tr):
        m = q["m"]
        if not m:
            continue
        pol, abajo, ult = [], (-min(t, v) if i else 0.0), i == len(tr) - 1
        for j in range(m):
            pol += [(j * g, j * r), (j * g, (j + 1) * r)]
        pol.append((m * g, m * r))
        if ult or r <= t:
            pol.append((m * g, m * r - (v if ult else 0)))
        if not ult:
            zb = (m + 1) * r - t
            if r > t:
                pol.append((m * g, zb))
            else:
                pol[-1] = (m * g, zb)
            pol.append(((zb + v) * g / r, zb))
        pol.append(((abajo + v) * g / r, abajo))
        if abajo:
            pol.append((0.0, abajo))
        pol = [p for j, p in enumerate(pol) if math.hypot(p[0] - pol[(j + 1) % len(pol)][0], p[1] - pol[(j + 1) % len(pol)][1]) > 1e-6]
        out.append({"tipo": "tramo", "p": (q["c"][0] + q["n"][0] * w / 2, q["c"][1] + q["n"][1] * w / 2, z0 + q["k0"] * r), "e": (-q["n"][0], -q["n"][1], 0.0),
                    "u": (q["u"][0], q["u"][1], 0.0), "w": (0.0, 0.0, 1.0), "L": w, "pol": pol})
    for it in items:
        if it["tipo"] == "descanso":
            V = it["v"]
            out.append({"tipo": "descanso", "p": (0.0, 0.0, z0 + it["k"] * r - t), "e": (0.0, 0.0, 1.0), "u": (1.0, 0.0, 0.0), "w": (0.0, 1.0, 0.0), "L": t,
                        "pol": [p for j, p in enumerate(V) if math.hypot(p[0] - V[(j + 1) % len(V)][0], p[1] - V[(j + 1) % len(V)][1]) > 0.5]})
    return out


class Conv:
    def __init__(self, doc, bib):
        self.doc = doc
        self.bib = bib or {}
        self.tramas = dict((bib or {}).get("tramas", {}))
        self.tramas.update((doc.get("recursos") or {}).get("tramas", {}))
        self.cuenta = {"objetos": 0, "cotas": 0, "viewports": 0, "anotaciones": 0}
        self.escalas_simbolo = {}
        self.ctx = 1.0
        self.ruta_json = "/tmp/x.json"
        self.bim = []
        self.capa_bim = {}

    # ---------------------------------------------------------- símbolos
    def nombre_simbolo(self, n, e):
        d = (self.doc.get("simbolos") or {}).get(n) or {}
        if not d.get("pagina"):
            return n
        escalas = self.escalas_simbolo.get(n) or {e}
        return n if len(escalas) == 1 else "%s 1-%g" % (n, e)

    def simbolos(self):
        """Definiciones. Los de página (tamaño en mm de papel) se crean a la escala de las capas donde se usan."""
        defs = self.doc.get("simbolos") or {}
        self.escalas_simbolo = {}

        def recoge(lista, e):
            for o in lista or []:
                if o.get("t") == "simbolo":
                    self.escalas_simbolo.setdefault(o["nombre"], set()).add(e)
                if o.get("t") == "grupo":
                    recoge(o.get("objetos"), e)
        for c in self.doc.get("capas", []):
            recoge(c.get("objetos"), float(c.get("escala", 100)))
        for h in self.doc.get("hojas", []):
            recoge(h.get("objetos"), 1.0)
            for v in h.get("viewports", []):
                recoge(v.get("anotaciones"), float(v.get("escala", 100)))
        if defs and self.doc.get("capas"):
            vs.Layer(self.doc["capas"][0]["n"])            # en una capa de diseño: en las hojas el origen está desplazado
        for n, d in defs.items():
            for e in sorted(self.escalas_simbolo.get(n) or {1.0}):
                nom = self.nombre_simbolo(n, e)
                if vs.GetObject(nom):
                    continue
                f = e if d.get("pagina") else 1.0
                T = lambda p, f=f: (float(p[0]) * f, float(p[1]) * f)
                T.k_long = f
                vs.BeginSym(nom)
                for x in d.get("objetos", []):
                    self.objeto(x, T, 1.0)
                vs.EndSym()
                self.cuenta["simbolos"] = self.cuenta.get("simbolos", 0) + 1

    # ---------------------------------------------------------- imágenes (plano de fondo)
    def imagen(self, o, T):
        import base64, os
        src = (self.doc.get("imagenes") or {}).get(o.get("img"))
        if not src or "," not in src:
            _aviso("imagen sin datos")
            return None
        ext = ".png" if "image/png" in src[:30] else ".jpg"
        ruta = os.path.join(os.path.dirname(self.ruta_json), "img_%s%s" % (o.get("img"), ext))
        with open(ruta, "wb") as f:
            f.write(base64.b64decode(src.split(",", 1)[1]))
        a = T(o["p"])
        b = T((float(o["p"][0]) + float(o["w"]), float(o["p"][1]) + float(o["h"])))
        h = vs.ImportImageFile(ruta, (a[0], a[1]))
        if not h:
            _aviso("no se pudo importar la imagen")
            return None
        (x0, y0), (x1, y1) = vs.GetBBox(h)
        W0, H0 = abs(x1 - x0) or 1, abs(y0 - y1) or 1
        vs.HScale2D(h, min(x0, x1), min(y0, y1), abs(b[0] - a[0]) / W0, abs(b[1] - a[1]) / H0, False)
        (x0, y0), (x1, y1) = vs.GetBBox(h)
        vs.HMove(h, a[0] - min(x0, x1), a[1] - min(y0, y1))
        vs.SetClass(h, o.get("clase") or "None")
        self.cuenta["objetos"] += 1
        return h

    # ---------------------------------------------------------- clases
    def clases(self):
        defs = dict((self.bib.get("clases") or {}))
        defs.update(self.doc.get("clases") or {})
        usadas = set()

        def recoge(lista):
            for o in lista or []:
                if o.get("clase"):
                    usadas.add(o["clase"])
                if o.get("t") == "escalera":
                    usadas.update(("l-0.05", "l-dashed"))
                if o.get("t") in ("grupo", "tabla") + NOTAS + tuple(FORMAS):
                    recoge(o.get("objetos"))
        for c in self.doc.get("capas", []):
            recoge(c.get("objetos"))
        for l in (self.doc.get("lin3d") or {}).values():
            recoge(l)
        for d in (self.doc.get("simbolos") or {}).values():
            recoge(d.get("objetos"))
        for h in self.doc.get("hojas", []):
            recoge(h.get("objetos"))
            for v in h.get("viewports", []):
                recoge(v.get("anotaciones"))
                recoge(v.get("ejesV"))
        usadas.add("Dimension")
        existentes = set(vs.ClassList(i) for i in range(1, vs.ClassNum() + 1))
        for c in sorted(usadas | set((self.doc.get("clases") or {}).keys())):
            editada = bool(((self.doc.get("clases") or {}).get(c) or {}).get("editada"))
            if c in existentes and not editada:
                continue                                  # la de la plantilla manda, salvo que se haya editado en la app
            d = defs.get(c) or {"lw": 0.05}
            if c not in existentes:
                vs.NameClass(c)
            vs.SetClLW(c, _mils(d.get("lw") or 0.05))
            vs.SetClLSN(c, _tipo_linea(d.get("linea")))
            vs.SetClPenFore(c, _c16(d.get("pluma") or [0, 0, 0]))
            r = d.get("relleno")
            if r and r.get("trama"):
                _trama(r["trama"], self.tramas.get(r["trama"]))
                vs.SetClVectorFill(c, r["trama"])
            elif r and r.get("color"):
                vs.SetClFPat(c, 1)
                vs.SetClFillBack(c, _c16(r["color"]))
            else:
                vs.SetClFPat(c, 0)
            vs.SetClUseGraphic(c, bool(d.get("usa_graficos", True)))
            _aviso("clase «%s» %s" % (c, "actualizada" if c in existentes else "creada"))
        vs.NameClass("None")                                   # crear una clase la deja activa, y lo que se dibuja solo (el borde de un forjado) la cogería

    # ---------------------------------------------------------- objetos
    def _atributos(self, h, o):
        clase = o.get("clase") or "l-0.05"
        vs.SetClass(h, clase)
        vs.SetLWByClass(h)
        vs.SetLSByClass(h)
        vs.SetPenColorByClass(h)
        vs.SetFPatByClass(h)
        vs.SetFillColorByClass(h)
        if o.get("lw") is not None:
            vs.SetLW(h, _mils(o["lw"]))
        if "linea" in o:                                        # null: continua, aunque la clase no lo sea (como en la app)
            vs.SetLSN(h, _tipo_linea(o["linea"]))
        if o.get("pluma") is not None:
            vs.SetPenFore(h, _c16(o["pluma"]))
        r = o.get("relleno", "clase")
        if vs.GetTypeN(h) == 2 or (r is None and o.get("t") == "muro" and o.get("comp") and vs.GetTypeN(h) == 68):
            pass                                                # una línea no tiene relleno; y un muro con capas, sin el suyo, no enseña el de ellas
        elif r is None or (o.get("t") == "polilinea" and not o.get("cerrada")) or (o.get("t") == "arco" and abs(float(o["barrido"])) < 359.999):
            vs.SetFPat(h, 0)                                    # lo abierto no se rellena, aunque su clase lleve relleno (como en la app): taparía lo de debajo
        elif isinstance(r, dict) and r.get("trama"):
            if _trama(r["trama"], self.tramas.get(r["trama"])):
                vs.SetVectorFill(h, r["trama"])
        elif isinstance(r, dict) and r.get("color") and r.get("patron"):
            vs.SetFPat(h, 4)
            vs.SetFillFore(h, (65535, 65535, 65535))
            vs.SetFillBack(h, _c16(r["color"]))
        elif isinstance(r, dict) and r.get("color"):
            vs.SetFPat(h, 1)
            vs.SetFillBack(h, _c16(r["color"]))
        nombre = o.get("nombre") or ("arv_" + str(o["id"]) if o.get("id") else None)
        if nombre:
            try:
                if not vs.GetObject(nombre):
                    vs.SetName(h, nombre)
            except Exception:
                pass
        if o.get("bloq"):
            try:
                vs.LockObject(h, True)
            except Exception:
                pass
        return h

    def _texto(self, p, o, k):
        vs.TextFont(vs.GetFontID("Helvetica"))
        vs.TextSize(float(o.get("pt", 6)) * k)
        vs.TextFace((1 if o.get("negrita") else 0) + (2 if o.get("cursiva") else 0))
        try:
            il = float(o.get("interlineado", 1.2))
            vs.TextSpace(2 if il < 1.5 else 3 if il < 2.1 else 4)      # sencillo, 1,5 líneas, doble
        except Exception:
            pass
        vs.TextJust({"izq": 1, "centro": 2, "der": 3}.get(o.get("alin", "izq"), 1))
        try:
            vs.TextVerticalAlign(3)                  # línea base
        except Exception:
            pass
        vs.TextOrigin(p[0], p[1])
        vs.CreateText(str(o.get("txt", "")).replace("\n", "\r"))
        h = vs.LNewObj()
        if o.get("giro"):
            vs.HRotate(h, p[0], p[1], float(o["giro"]))
        return h

    def objeto(self, o, T, k=1.0):
        """Crea el objeto. T: transformación de punto (modelo → espacio donde se crea). k: factor de tamaño de texto."""
        t = o.get("t")
        h = None
        if t == "linea":
            a, b = T(o["a"]), T(o["b"])
            vs.MoveTo(a[0], a[1])
            vs.LineTo(b[0], b[1])
            h = vs.LNewObj()
        elif t == "polilinea":
            if not o.get("cerrada"):
                vs.OpenPoly()
            else:
                vs.ClosePoly()
            vs.BeginPoly()
            cubicos = []                    # VectorScript no tiene CubicTo: se ponen como punto y luego se cambia el tipo
            for iv, v in enumerate(o["v"]):
                p = T(v)
                if len(v) >= 4 and v[2] == "arco":
                    vs.ArcTo(p[0], p[1], float(v[3]) * k_long(T))
                elif len(v) >= 3 and v[2] == "bezier":
                    vs.CurveTo(p[0], p[1])
                elif len(v) >= 3 and v[2] == "cubica":
                    vs.AddPoint(p[0], p[1])
                    cubicos.append((iv + 1, p))
                else:
                    vs.AddPoint(p[0], p[1])
            vs.EndPoly()
            h = vs.LNewObj()
            vs.ClosePoly()
            for iv, p in cubicos:
                vs.SetPolylineVertex(h, iv, p[0], p[1], 2, 0, True)
            for hueco in o.get("huecos") or []:
                hh = self.objeto({"t": "polilinea", "cerrada": True, "v": hueco, "clase": o.get("clase")}, T, k)
                if hh:
                    r = vs.AddHole(h, hh)
                    if isinstance(r, tuple) and r[0]:
                        h = r[1]
                    else:
                        _aviso("no se pudo hacer un hueco en %s" % o.get("id"))
                    vs.DelObject(hh)
                    self.cuenta["objetos"] -= 1
        elif t == "rect":
            a, b = T(o["a"]), T(o["b"])
            x0, y0, x1, y1 = min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])
            if o.get("r"):
                d = 2 * float(o["r"]) * k_long(T)
                vs.RRect(x0, y1, x1, y0, d, d)
            else:
                vs.Rect(x0, y1, x1, y0)
            h = vs.LNewObj()
            if o.get("giro"):
                vs.HRotate(h, (x0 + x1) / 2, (y0 + y1) / 2, float(o["giro"]))
        elif t == "ovalo":
            c = T(o["c"])
            rx, ry = float(o["rx"]) * k_long(T), float(o["ry"]) * k_long(T)
            vs.Oval(c[0] - rx, c[1] + ry, c[0] + rx, c[1] - ry)
            h = vs.LNewObj()
            if o.get("giro"):
                vs.HRotate(h, c[0], c[1], float(o["giro"]))
        elif t == "barrido":
            h = self.barrido(o, T)
        elif t == "curva3":
            h = self.curva3([_xyz(q, T) for q in o["P"]], _grado(len(o["P"]), o.get("g")))
        elif t == "superficie":
            h = self.superficie(o, T)
        elif t == "solido" and o.get("op") in ("redondeo", "chaflan"):
            # Fillet / Chamfer: a la pieza se le restan las mismas cuñas que calcula la app (tresd.js, calculaCuch)
            h = self.objeto(o["a"], T, k)
            for q in o.get("cuch") or []:
                rr = vs.SubtractSolid(h, self.cuna(q))
                nh = rr[1] if isinstance(rr, tuple) else rr
                if nh:
                    h = nh
                else:
                    _aviso("un canto del sólido %s no ha salido" % o.get("id"))
        elif t == "solido":
            a = self.objeto(o["a"], T, k)
            b = self.objeto(o["b"], T, k)
            f = {"suma": vs.AddSolid, "resta": vs.SubtractSolid, "interseccion": vs.IntersectSolid}[o["op"]]
            r = f(a, b)
            h = r[1] if isinstance(r, tuple) else r
            if not h:
                _aviso("no ha salido la operación «%s» del sólido %s" % (o["op"], o.get("id")))
                return None
        elif t == "extrusion":
            z0 = float(o.get("z0") or 0)
            vs.BeginXtrd(z0, z0 + float(o["h"]))
            vs.ClosePoly()
            vs.BeginPoly()
            for v in o["v"]:
                p = T(v)
                vs.AddPoint(p[0], p[1])
            vs.EndPoly()
            vs.EndXtrd()
            h = vs.LNewObj()
        elif t == "circulo":
            c = T(o["c"])
            r = float(o["r"]) * k_long(T)
            vs.ArcByCenter(c[0], c[1], r, 0, 360)
            h = vs.LNewObj()
        elif t == "arco":
            c = T(o["c"])
            vs.ArcByCenter(c[0], c[1], float(o["r"]) * k_long(T), float(o["ini"]), float(o["barrido"]))
            h = vs.LNewObj()
        elif t == "texto":
            h = self._texto(T(o["p"]), o, k)
        elif t == "cota":
            return self.cota(o, T, k)
        elif t == "cadena":
            pts = o["pts"]
            return [self.cota(dict(o, t="cota", a=pts[i], b=pts[i + 1]), T, k) for i in range(len(pts) - 1)]
        elif t == "tabla":
            return self.objeto(dict(o, t="grupo"), T, k)
        elif t in ("cotar", "cotang"):
            return self.cota_curva(o, T, k)
        elif t == "llamada":
            return self.objeto({"t": "grupo", "clase": o.get("clase") or "l-text", "objetos": self._llamada(o)}, T, k)
        elif t in NOTAS:                                       # vienen ya dibujadas de la app (congelaDoc en nucleo.js)
            return self.objeto({"t": "grupo", "clase": o.get("clase") or "l-text", "nombre": o.get("nombre"), "objetos": o.get("objetos") or []}, T, k)
        elif t in FORMAS:                                      # dentro de un grupo o de un símbolo: su dibujo en planta
            return self.objeto({"t": "grupo", "clase": "None", "nombre": o.get("nombre"), "objetos": o.get("objetos") or []}, T, k)
        elif t == "escalera":
            return self.objeto({"t": "grupo", "clase": "None", "nombre": o.get("nombre"), "objetos": escalera_lineas(o, getattr(self, "ctx", 50.0))}, T, k)
        elif t == "simbolo":
            n = self.nombre_simbolo(o["nombre"], getattr(self, "ctx", 1.0))
            if not vs.GetObject(n):
                _aviso("falta la definición del símbolo «%s»" % o["nombre"])
                return None
            p = T(o["p"])
            vs.Symbol(n, p, float(o.get("giro") or 0))
            h = vs.LNewObj()
            if o.get("escala") not in (None, 1) or o.get("espejo"):
                _aviso("símbolo «%s» con escala o simetría: se pasa sin ellas" % o["nombre"])
            vs.SetClass(h, o.get("clase") or "None")
            self.cuenta["objetos"] += 1
            return h
        elif t == "imagen":
            return self.imagen(o, T)
        elif t == "locus":
            vs.Locus(T(o["p"]))
            h = vs.LNewObj()
            vs.SetClass(h, o.get("clase") or "None")
            self.cuenta["objetos"] += 1
            return h
        elif t == "grupo":
            vs.BeginGroup()
            for s in o.get("objetos", []):
                self.objeto(s, T, k)
            vs.EndGroup()
            h = vs.LNewObj()
            vs.SetClass(h, o.get("clase") or "None")
            return h
        else:
            _aviso("tipo de objeto no soportado: %s" % t)
            return None
        self.cuenta["objetos"] += 1
        if t == "texto":
            vs.SetClass(h, o.get("clase") or "l-0.05")
            if o.get("bloq"):
                try:
                    vs.LockObject(h, True)
                except Exception:
                    pass
            return h
        return self._atributos(h, o)

    def cota(self, o, T, k):
        """Cota real de VW. a, b: puntos medidos; d: separación (con signo, en las mismas unidades que a y b);
        orient: 'h' horizontal, 'v' vertical, 'a' alineada (por defecto la que corresponda)."""
        a, b = T(o["a"]), T(o["b"])
        kk = k_long(T)
        d = float(o.get("d", 0)) * kk
        orient = o.get("orient") or ("v" if abs(a[0] - b[0]) < 1e-6 else ("h" if abs(a[1] - b[1]) < 1e-6 else "a"))
        tipo = {"h": 0, "v": 1, "a": 4}[orient]          # 4: alineada (comprobado en VW 2025)
        vs.TextFont(vs.GetFontID("Helvetica"))
        vs.TextSize(float(o.get("pt", 6)) * k)
        vs.TextFace(0)
        vs.LinearDim(a, b, d, tipo, 0, 1, 0)
        h = vs.LNewObj()
        vs.SetClass(h, "Dimension")
        if o.get("texto"):
            try:
                vs.SetDimText(h, str(o["texto"]))
            except Exception:
                _aviso("no se ha podido poner el texto «%s» a una cota" % o["texto"])
        self.cuenta["cotas"] += 1
        return h

    def barrido(self, o, T):
        """Sweep de Vectorworks: gira alrededor del eje vertical de la hoja (Y), del +X hacia el +Z; se pone de pie y se lleva a su sitio."""
        ang = min(360.0, float(o.get("ang") or 360))
        vs.BeginSweep(0, ang, 7.5, 0)
        vs.Locus((0, 0))                                      # el eje: sin él, Vectorworks gira alrededor del borde izquierdo del perfil
        vs.ClosePoly()
        vs.BeginPoly()
        for v in o["v"]:
            vs.AddPoint(float(v[0]), float(v[1]))
        vs.EndPoly()
        vs.EndSweep()
        h = vs.LNewObj()
        vs.Set3DRot(h, 90, 0, 0, 0, 0, 0)                     # de pie: va de −ang a 0 grados en planta
        g = float(o.get("ini") or 0) + ang
        if ang < 359.999 and g:
            vs.Set3DRot(h, 0, 0, g, 0, 0, 0)
        c = T(o["c"])
        vs.Move3DObj(h, c[0], c[1], float(o.get("z0") or 0))
        return h

    def curva3(self, P, g):
        h = vs.CreateNurbsCurve(P[0], True, g)
        for q in P[1:]:
            vs.AddVertex3D(h, q)
        return h

    def loft(self, S, g, reglado):
        """Sólido por unas secciones cerradas; devuelve el sólido suelto (Vectorworks lo mete en un grupo)."""
        vs.BeginGroup()
        for l in S:
            self.curva3(l, g)
        vs.EndGroup()
        G = vs.LNewObj()
        r = vs.CreateLoftSurfaces(G, reglado, False, True)
        if r and r != G:
            vs.DelObject(G)
        if r and vs.GetTypeN(r) == 11:
            h = vs.FInGroup(r)
            if h and not vs.NextObj(h):
                vs.SetParent(h, vs.GetParent(r))
                vs.DelObject(r)
                r = h
        return r

    def superficie(self, o, T):
        """NURBS: la misma rejilla de puntos de control que en la app, con los nudos uniformes que pone Vectorworks. Con espesor,
        Shell; con los extremos cerrados, un Loft sólido por sus secciones (exacto si es reglada)."""
        P = [[_xyz(q, T) for q in f] for f in o["P"]]
        nu, nv = len(P), len(P[0])
        gu, gv = _grado(nu, o.get("gu")), _grado(nv, o.get("gv"))
        igual = lambda a, b: max(abs(a[i] - b[i]) for i in range(3)) < 1e-3
        cu = all(igual(P[0][j], P[-1][j]) for j in range(nv))
        cv = all(igual(f[0], f[-1]) for f in P)
        if cu and not o.get("grosor") and (o.get("tapas") or cv):
            if gv == 1:
                S = [[f[j] for f in P] for j in range(nv)]
            else:                                         # las secciones de la superficie, bastante seguidas
                m = nv - gv
                d = max(3, min(6, 40 // m))
                S = [[_nurbs(f, gv, k / float(d)) for f in P] for k in range(m * d + 1)]
            if cv:                                        # cerrada también a lo largo: dos mitades que se suman
                m = len(S) // 2
                a, b = self.loft(S[:m + 1], gu, gv == 1), self.loft(S[m:], gu, gv == 1)
                x = vs.AddSolid(a, b) if a and b else None
                r = x[1] if isinstance(x, tuple) else x
            else:
                r = self.loft(S, gu, gv == 1)
            if r:
                return r
            _aviso("la superficie %s no ha salido como sólido: va sin tapas" % o.get("id"))
        h = vs.CreateNurbsSurface(nu, nv, gu, gv)
        for i, f in enumerate(P):
            for j, q in enumerate(f):
                vs.NurbsSetPt3D(h, i, j, q)
        vs.ResetObject(h)
        if o.get("grosor"):
            s = vs.CreateShell(h, float(o["grosor"]))
            if s:
                s = vs.CnvrtToGenericSolid(s) or s        # si no, el sólido sigue colgando de la superficie y las restas salen mal
                vs.DelObject(h)
                return s
            _aviso("a la superficie %s no se le ha podido dar espesor en Vectorworks" % o.get("id"))
        return h

    def cuna(self, q):
        """Prisma de sección pol (en los ejes u, w) a lo largo de e, desde p: se extruye en vertical, se tumba (giro en X) y se orienta (giro en Z)."""
        e, u, w = q["e"], q["u"], q["w"]
        s = math.hypot(e[0], e[1])
        th = math.degrees(math.atan2(s, e[2]))
        fi = math.degrees(math.atan2(e[0], -e[1])) if s > 1e-9 else 0.0
        ct, st, cf, sf = math.cos(math.radians(th)), math.sin(math.radians(th)), math.cos(math.radians(fi)), math.sin(math.radians(fi))
        X, Y = (cf, sf, 0.0), (-sf * ct, cf * ct, st)
        dot = lambda a, b: a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
        vs.BeginXtrd(0, float(q["L"]))
        vs.ClosePoly()
        vs.BeginPoly()
        for a, b in q["pol"]:
            d = [u[i] * a + w[i] * b for i in range(3)]
            vs.AddPoint(dot(d, X), dot(d, Y))
        vs.EndPoly()
        vs.EndXtrd()
        h = vs.LNewObj()
        if abs(th) > 1e-6:
            vs.Set3DRot(h, th, 0, 0, 0, 0, 0)
        if abs(fi) > 1e-6:
            vs.Set3DRot(h, 0, 0, fi, 0, 0, 0)
        vs.Move3DObj(h, float(q["p"][0]), float(q["p"][1]), float(q["p"][2]))
        return h

    def cota_curva(self, o, T, k):
        """Cotas de radio, diámetro (CircularDim) y ángulo (AngularDim), reales, en la clase Dimension.
        cotar {c, r, ang, ext, diam}; cotang {c, r, ini, barrido}."""
        kk = k_long(T)
        c, r = T(o["c"]), float(o["r"]) * kk
        P = lambda g, d: (c[0] + d * math.cos(math.radians(g)), c[1] + d * math.sin(math.radians(g)))
        vs.TextFont(vs.GetFontID("Helvetica"))
        vs.TextSize(float(o.get("pt", 6)) * k)
        vs.TextFace(0)
        if o["t"] == "cotar":
            g = float(o.get("ang", 0))
            diam = bool(o.get("diam"))
            # comprobado en VW 2025: tipo 0 radio, 1 diámetro; flechas 1 + 2: la línea también por dentro del círculo; texto 256 + 512:
            # encima de la línea y alineado con ella, y + 2: dentro del círculo. Fuera, la separación es del círculo al principio del texto
            ext = float(o.get("ext") or 0) * kk
            fuera = ext > 4 * self.ctx
            med = "%.2f" % (float(o["r"]) * (2 if diam else 1) / 1000)
            ancho = (len(str(o.get("texto") or med)) + 2) * float(o.get("pt", 6)) * 0.5 * 25.4 / 72 * self.ctx
            vs.CircularDim(P(g + 180, r) if diam else c, P(g, r), (c[0] - r, c[1] + r), (c[0] + r, c[1] - r),
                           max(0.3 * self.ctx, (ext - ancho) / 2) if fuera else 0, 1 if diam else 0, 3, 1 + 256 + 512 + (0 if fuera else 2), 0)
        else:
            a, b = float(o["ini"]), float(o["ini"]) + float(o["barrido"])
            # con el 2 en el texto mide el ángulo menor; sin él, el mayor de 180°
            vs.AngularDim(P(a, r), P(b, r), c, r, 3, 1 + 256 + 512 + (2 if b - a <= 180 else 0), (b - a) / 2)
        h = vs.LNewObj()
        if o["t"] == "cotar" and not o.get("texto"):
            vs.SetObjectVariableString(h, 9, "Ø " if diam else "R ")
            vs.ResetObject(h)
        vs.SetClass(h, "Dimension")
        if o.get("texto"):
            try:
                vs.SetDimText(h, str(o["texto"]))
            except Exception:
                _aviso("no se ha podido poner el texto «%s» a una cota" % o["texto"])
        self.cuenta["cotas"] += 1
        return h

    def _llamada(self, o):
        """Llamada: tramos rectos (horizontal y vertical), la punta y el texto vivo. Lo mismo que expandeAnot en nucleo.js."""
        e = self.ctx
        p, q = [float(x) for x in o["p"][:2]], [float(x) for x in o["q"][:2]]
        cl = o.get("clase") or "l-text"
        pt = float(o.get("pt") or 6)
        der = q[0] >= p[0]
        dy, dx = q[1] - p[1], q[0] - p[0]
        base = {"clase": cl}
        for x in ("lw", "linea", "pluma"):
            if o.get(x) is not None:
                base[x] = o[x]
        out, codo = [], [p[0], q[1]]
        if abs(dy) > 1e-6:
            out.append(dict(base, t="linea", a=p, b=codo))
        if abs(dx) > 1e-6:
            out.append(dict(base, t="linea", a=codo, b=q))
        u = (0.0, math.copysign(1.0, dy)) if abs(dy) > 1e-6 else (1.0 if der else -1.0, 0.0)
        punta = o.get("punta") or "punto"
        negro = {"color": [0, 0, 0]}
        if punta == "punto":
            out.append({"t": "circulo", "clase": cl, "c": p, "r": 0.35 * e, "relleno": negro})
        elif punta == "flecha":
            L, a, n = 1.6 * e, 0.35 * e, (-u[1], u[0])
            out.append({"t": "polilinea", "clase": cl, "cerrada": True, "relleno": negro,
                        "v": [p, [p[0] + u[0] * L + n[0] * a, p[1] + u[1] * L + n[1] * a], [p[0] + u[0] * L - n[0] * a, p[1] + u[1] * L - n[1] * a]]})
        out.append({"t": "texto", "clase": cl, "p": [q[0] + (e if der else -e), q[1] - pt * 25.4 / 72 * e * 0.36], "txt": o.get("txt") or "", "pt": pt,
                    "alin": "izq" if der else "der", "negrita": o.get("negrita"), "cursiva": o.get("cursiva")})
        return out

    # ---------------------------------------------------------- capas de diseño
    def capas(self):
        # las capas BIM, antes: las nuevas van encima, y en la app los muros se pintan primero y lo dibujado va por delante (una puerta
        # corredera dentro del muro, una bajante, un registro)
        for c in self.doc.get("capas", []):
            if any(not o.get("estudio") and (o.get("t") == "muro" or o.get("t") in FORMAS or (o.get("t") == "extrusion" and o.get("bim")) or (o.get("t") == "escalera" and (o.get("caso") or "arranque") != "llegada") or (o.get("clase") == "BIM-recintos" and o.get("espacio"))) for o in c.get("objetos", [])):
                vs.Layer(self._nombre_bim(c["n"]))
        for c in self.doc.get("capas", []):
            vs.Layer(c["n"])
            L = vs.GetLayerByName(c["n"])
            vs.SetLScale(L, float(c.get("escala", 100)))
            alt = float(c.get("altMuro") or 2700)
            try:
                vs.SetLayerElevation(L, float(c.get("cota") or 0), alt)
            except Exception:
                _aviso("no se pudo poner la cota de la capa %s" % c["n"])
            self.ctx = float(c.get("escala", 100))
            muros, espacios, escaleras, estr, ejes, formas = [], [], [], [], [], []
            for o in c.get("objetos", []):
                if o.get("estudio"):
                    continue                                   # de estudio: no sale
                if o.get("t") == "muro":
                    muros.append(o)
                    continue
                if o.get("t") == "escalera" and (o.get("caso") or "arranque") != "llegada":
                    escaleras.append(o)                        # con su cuerpo: a la capa BIM. La de llegada es solo dibujo
                    continue
                if o.get("t") in FORMAS:
                    formas.append(o)
                    continue
                if o.get("t") == "extrusion" and o.get("bim"):
                    estr.append(o)
                    continue
                if o.get("t") == "eje":
                    ejes.append(o)
                    continue
                if o.get("clase") == "BIM-recintos" and o.get("espacio") and o.get("t") == "polilinea":
                    espacios.append(o)
                    continue
                if o.get("t") in ("cota", "cadena", "cotar", "cotang", "llamada") or (o.get("t") == "texto" and not o.get("en_modelo")):
                    _aviso("%s «%s» en la capa de diseño: se pasa igual (debería ir como anotación)" % (o.get("t"), o.get("id")))
                self.objeto(o, lambda p: (float(p[0]), float(p[1])))
            self.ejes(ejes)
            if muros or espacios or escaleras or estr or formas:
                self.bim.append((c, muros, espacios, escaleras, estr, formas, alt))
        self.capas_bim()
        if not self.doc.get("capas"):
            vs.Layer("_base")

    @staticmethod
    def _nombre_bim(capa):
        n = "BIM " + capa
        while vs.GetObject(n) and vs.GetTypeN(vs.GetObject(n)) != 31:
            n += "_"
        return n

    def capas_bim(self):
        """Muros, puertas, ventanas y espacios en su propia capa de diseño, «BIM <capa>» (con la escala y la cota de su capa), y un
        piso de Vectorworks (story) por planta, con el nombre de la capa y su cota, al que va asociada esa capa BIM. La plantilla no
        lleva configuración IFC guardada, así que al exportar el IFC a mano Vectorworks hace una planta IFC por piso: sin límite de
        plantas y sin tener que asignar capas. Los viewports de cada capa de la app muestran también su capa BIM."""
        self.capa_bim = {}
        self.pisos = []
        for i, (c, muros, espacios, escaleras, estr, formas, alt) in enumerate(sorted(self.bim, key=lambda x: float(x[0].get("cota") or 0))):
            n = self._nombre_bim(c["n"])
            vs.Layer(n)
            L = vs.GetLayerByName(n)
            vs.SetLScale(L, float(c.get("escala", 100)))
            cota = float(c.get("cota") or 0)
            if muros or espacios or escaleras or estr or any(o["t"] != "terreno" for o in formas):
                self._piso(c["n"], i, L, cota, alt)                # la capa del terreno no es una planta
            try:
                vs.SetLayerElevation(L, cota, alt)
            except Exception:
                pass
            self.ctx = float(c.get("escala", 100))
            if muros:
                self.muros(muros, alt)
            for o in sorted(estr, key=lambda x: {"forjado": 0, "viga": 1}.get(x["bim"], 2)):
                self.estructura(o)
            for o in escaleras:
                self.escalera(o)
            for o in sorted(formas, key=lambda x: {"terreno": 0, "rampa": 1, "barandilla": 2}.get(x["t"], 3)):
                self.forma(o)
            for k, o in enumerate(espacios):
                self.espacio(o, k + 1, alt)
            self.capa_bim[c["n"]] = n

    def _piso(self, nombre, i, L, cota, alt):
        """Piso de Vectorworks para la planta: «Nivel <capa>» (el nombre de la capa solo no puede ser: en Vectorworks los nombres
        son únicos y ya lo lleva la capa de diseño)."""
        for nom in ("Nivel " + nombre, "Nivel %d %s" % (i, nombre)):
            if vs.GetObject(nom):
                continue
            try:
                if not vs.CreateStory(nom, "N%d" % i):
                    continue
            except Exception:
                continue
            st = vs.GetObject(nom)
            if not st:
                continue
            try:
                vs.SetStoryElevation(st, cota)
            except Exception:
                _aviso("no se pudo poner la cota del piso %s" % nom)
            try:
                vs.SetLayerLevelType(L, "Top of Slab")
                if not vs.AssociateLayerWithStory(L, st):
                    _aviso("la capa BIM de %s no se ha podido asociar a su piso" % nombre)
            except Exception as e:
                _aviso("la capa BIM de %s no se ha podido asociar a su piso: %s" % (nombre, e))
            self.pisos.append(nom)
            return st
        _aviso("no se ha podido crear el piso de %s" % nombre)
        return None

    # ---------------------------------------------------------- BIM: muros, puertas, ventanas, huecos y espacios reales de VW
    @staticmethod
    def _eje(o):
        a, b = o["a"], o["b"]
        L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1e-9
        u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
        return L, u, (-u[1], u[0])

    @staticmethod
    def _caras(o):
        e = float(o.get("e") or 300)
        al = o.get("alin")
        return (e, 0.0) if al == "izq" else (0.0, -e) if al == "der" else (e / 2.0, -e / 2.0)

    def _extremos_eje(self, lista):
        """Extremos del eje centrado de cada muro en VW. En la app los muros se unen por su línea de referencia, que no siempre
        es el eje (la medianera va por la cara del vecino): en una esquina (L) o un encuentro (T) donde alguno no va centrado,
        el extremo del eje se lleva al cruce de los ejes, que es como VW une los muros."""
        def eje_c(o):
            L, u, n = self._eje(o); oL, oR = self._caras(o); m = (oL + oR) / 2.0
            return (o["a"][0] + n[0] * m, o["a"][1] + n[1] * m), (o["b"][0] + n[0] * m, o["b"][1] + n[1] * m), u, m
        def cruce(p, u, q, v):
            den = u[0] * v[1] - u[1] * v[0]
            if abs(den) < 1e-9:
                return None
            t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den
            return (p[0] + u[0] * t, p[1] + u[1] * t)
        val = [o for o in lista if self._eje(o)[0] >= 1 and not o.get("_c")]
        out = {}
        self._siguen = set()                # extremos donde el muro sigue en otro tramo alineado (sin tapa: es el mismo muro)
        self._a_tope = {}                   # (muro, extremo) → (muro al que llega, extremo de ese que tiene al lado)
        def sigue(x, k):                    # ¿sigue x en otro muro alineado por ese extremo? (la medianera que cambia de acabado)
            _, ux, _n = self._eje(x)
            for y in val:
                if y is x or abs(ux[0] * self._eje(y)[1][1] - ux[1] * self._eje(y)[1][0]) > 1e-3:
                    continue
                if any(math.hypot(x[k][0] - y[q][0], x[k][1] - y[q][1]) < 2 for q in ("a", "b")):
                    return True
            return False
        for o in val:
            A, B, u, m = eje_c(o)
            ext = {"a": A, "b": B}
            for k in ("a", "b"):
                P = o[k]
                # encuentro en T pegado al extremo de un tramo que sigue en otro: VW no une ahí si no se alarga antes el tramo (lo hace muros())
                for x in val:
                    if x is o:
                        continue
                    Lx, ux, nx = self._eje(x)
                    if abs(u[0] * ux[1] - u[1] * ux[0]) < 0.3:
                        continue
                    xL, xR = self._caras(x)
                    t = (P[0] - x["a"][0]) * ux[0] + (P[1] - x["a"][1]) * ux[1]
                    s = (P[0] - x["a"][0]) * nx[0] + (P[1] - x["a"][1]) * nx[1]
                    ex = float(x.get("e") or 300) + float(o.get("e") or 300)
                    if not (2 < t < Lx - 2 and xR - 2 <= s <= xL + 2 and ((t < ex and sigue(x, "a")) or (Lx - t < ex and sigue(x, "b")))):
                        continue
                    X = cruce(ext[k], u, eje_c(x)[0], ux)
                    if X:
                        ext[k] = X
                        self._a_tope[(id(o), k)] = (id(x), "a" if t < ex and sigue(x, "a") else "b")
                    break
                if (id(o), k) in self._a_tope:
                    continue
                if sigue(o, k):                                    # cambio de tramo de una medianera: se queda donde está
                    self._siguen.add((id(o), k))
                    continue
                for x in val:
                    if x is o:
                        continue
                    Ax, Bx, ux, mx = eje_c(x)
                    if abs(m) < 1e-6 and abs(mx) < 1e-6:
                        continue                                   # los dos centrados: como siempre
                    if abs(u[0] * ux[1] - u[1] * ux[0]) < 1e-3:
                        continue
                    Lx, _, nx = self._eje(x); xL, xR = self._caras(x)
                    t = (P[0] - x["a"][0]) * ux[0] + (P[1] - x["a"][1]) * ux[1]
                    s = (P[0] - x["a"][0]) * nx[0] + (P[1] - x["a"][1]) * nx[1]
                    en_l = min(math.hypot(P[0] - x["a"][0], P[1] - x["a"][1]), math.hypot(P[0] - x["b"][0], P[1] - x["b"][1])) < 2
                    en_t = -2 < t < Lx + 2 and xR - 2 <= s <= xL + 2
                    if not (en_l or en_t):
                        continue
                    X = cruce(ext[k], u, Ax, ux)
                    if X and math.hypot(X[0] - ext[k][0], X[1] - ext[k][1]) < float(o.get("e") or 300) + float(x.get("e") or 300):
                        ext[k] = X
                    break
            out[id(o)] = (ext["a"], ext["b"])
        return out

    def muros(self, lista, alt_capa):
        """Muros de Vectorworks (eje centrado en el cuerpo), unidos en L y en T como en la app, con sus aberturas."""
        hechos = []
        lista = [self._curvo(o) if o.get("arco") and self._eje(o)[0] >= 1 else o for o in lista]
        ejes = self._extremos_eje(lista)
        self._ajusta_curvos(lista, ejes)
        desfase = {}
        for o in lista:
            L, u, n = self._eje(o)
            if L < 1:
                continue
            oL, oR = self._caras(o)
            m = (oL + oR) / 2.0
            A0 = (o["a"][0] + n[0] * m, o["a"][1] + n[1] * m)
            if o.get("_c"):
                A0 = tuple(o["a"])
            A, B = ejes.get(id(o)) or (A0, (o["b"][0] + n[0] * m, o["b"][1] + n[1] * m))
            desfase[id(o)] = (A0[0] - A[0]) * u[0] + (A0[1] - A[1]) * u[1]      # si el arranque se ha movido, los huecos van igual
            z = o.get("_c")
            if z:                                              # Round Wall: siempre en sentido antihorario; el horario, del revés
                vs.RoundWall(z["c"], *((A, B) if z["s"] > 0 else (B, A)))
            else:
                vs.Wall(A, B)
            w = vs.LNewObj()
            con_estilo = False
            comp = o.get("comp")
            if comp:                                          # tipo de muro de la biblioteca: el estilo de muro de la plantilla, con sus componentes
                for nombre in (comp, comp.replace("BIM ", "", 1), "BIM " + comp):
                    try:
                        if vs.GetObject(nombre) and vs.GetTypeN(vs.GetObject(nombre)) == 127:
                            vs.SetWallStyle(w, nombre, 0, 0)
                            con_estilo = True
                            break
                    except Exception:
                        pass
                if not con_estilo:
                    _aviso("muro %s: no hay estilo de muro «%s» en la plantilla; va como muro de %s mm" % (o.get("id"), comp, o.get("e")))
                else:
                    self.cuenta["con_estilo"] = self.cuenta.get("con_estilo", 0) + 1
            elif o.get("capas"):
                _aviso("muro %s: composición a medida (%s capas); va como muro de %s mm" % (o.get("id"), len(o["capas"]), o.get("e")))
            if not con_estilo:
                vs.DeleteAllComponents(w)                      # si la herramienta Wall tiene componentes puestos, el espesor no se deja cambiar
                vs.SetWallThickness(w, float(o.get("e") or 300))
            zb = float(o.get("z0") or 0)
            vs.SetWallOverallHeights(w, 0, 0, "", zb, 0, 0, "", zb + float(o.get("alt") or alt_capa))
            vs.ResetObject(w)
            if z and z["s"] < 0 and (o.get("comp") or o.get("capas")):
                try:
                    vs.ReverseWallSides(w)
                except Exception:
                    _aviso("muro curvo %s: mira sus capas, puede haber quedado con la cara exterior por dentro" % o.get("id"))
            try:                                               # el eje donde toca aunque la línea de control de las preferencias no sea el centro
                if z:
                    raise ValueError("curvo")
                c = vs.Get3DCntr(w)[0]
                dx, dy = (A[0] + B[0]) / 2.0 - c[0], (A[1] + B[1]) / 2.0 - c[1]
                if math.hypot(dx, dy) > 0.5:
                    vs.HMove(w, dx, dy)
            except Exception:
                pass
            self._atributos(w, o)
            if vs.GetFPat(w) < 0:                              # con trama, en las vistas 3D salían negros
                vs.SetFillBack(w, (65535, 65535, 65535))
                vs.SetFillFore(w, (65535, 65535, 65535))
            _ifc(w, "IfcWallStandardCase", o.get("nombre"), "IfcWall")
            # recrecido (la parte de espesor variable del muro, p. ej. la cuña de una medianera): sólido extruido con la misma
            # clase y altura, como parte del muro en el IFC
            for r in o.get("recrecido") or []:
                if len(r) < 3:
                    continue
                try:
                    vs.BeginXtrd(zb, zb + float(o.get("alt") or alt_capa))
                    vs.ClosePoly()
                    vs.Poly(*[(float(p[0]), float(p[1])) for p in r])
                    vs.EndXtrd()
                    hx = vs.LNewObj()
                    self._atributos(hx, o)
                    _ifc(hx, "IfcWall", o.get("nombre"))
                    if o.get("comp") or o.get("recrecido"):
                        vs.SetObjectVariableBoolean(hx, 752, False)      # a detalle bajo lo sustituye la masa única (ver masa_simple)
                    tr = self._trama_hoja(w)
                    if tr:                                               # un sólido no enseña trama en planta: la de la hoja de su muro, aparte (con su contorno: tapa el del sólido)
                        vs.ClosePoly()
                        vs.Poly(*[(float(p[0]), float(p[1])) for p in r])
                        ht = vs.LNewObj()
                        self._atributos(ht, dict(o, id=None, nombre=None))
                        vs.SetVectorFill(ht, tr)
                        vs.SetObjectVariableBoolean(ht, 752, False)
                    self.cuenta["recrecidos"] = self.cuenta.get("recrecidos", 0) + 1
                except Exception as ex:
                    _aviso("muro %s: no se pudo hacer su recrecido (%s)" % (o.get("id"), ex))
            hechos.append((o, w, A, B))
            self.cuenta["muros"] = self.cuenta.get("muros", 0) + 1
        # uniones: L (extremos que coinciden) y T (extremo sobre el otro muro)
        hechas = set()
        for i, (o, w, A, B) in enumerate(hechos):
            for ext, P, Pc in (("a", o["a"], A), ("b", o["b"], B)):
                L, u, n = self._eje(o)
                if (id(o), ext) in self._a_tope:
                    continue                                    # al final
                for j, (x, wx, Ax, Bx) in enumerate(hechos):
                    if i == j or o.get("_c") or x.get("_c"):
                        continue
                    Lx, ux, nx = self._eje(x)
                    if abs(u[0] * ux[1] - u[1] * ux[0]) < 1e-3:
                        continue
                    for extx, Q, Qc in (("a", x["a"], Ax), ("b", x["b"], Bx)):
                        if math.hypot(P[0] - Q[0], P[1] - Q[1]) < 2 and (min(i, j), max(i, j)) not in hechas:
                            hechas.add((min(i, j), max(i, j)))
                            if not vs.JoinWalls(w, wx, Pc, Qc, 2, False, False):
                                _aviso("no se pudo unir en L %s con %s" % (o.get("id"), x.get("id")))
                    t = (P[0] - x["a"][0]) * ux[0] + (P[1] - x["a"][1]) * ux[1]
                    s = (P[0] - x["a"][0]) * nx[0] + (P[1] - x["a"][1]) * nx[1]
                    xL, xR = self._caras(x)
                    if (id(o), ext) in self._siguen:
                        continue                                # aquí no acaba: es el otro el que llega a él
                    if 2 < t < Lx - 2 and xR - 2 <= s <= xL + 2 and (i, j, "T") not in hechas:
                        hechas.add((i, j, "T"))
                        mx = (xL + xR) / 2.0
                        Qp = (x["a"][0] + ux[0] * t + nx[0] * mx, x["a"][1] + ux[1] * t + nx[1] * mx)
                        if not self._une_t(w, wx, Pc, Qp, A if ext == "b" else B):
                            _aviso("no se pudo unir en T %s con %s" % (o.get("id"), x.get("id")))
        if any(h[0].get("_c") for h in hechos):
            self._une_curvos(hechos)
        # encuentros pegados al extremo de un tramo: el tramo se alarga lo justo para que VW acepte la unión en T y vuelve a su medida
        for o, w, A, B in hechos:
            for ext, Pc in (("a", A), ("b", B)):
                if (id(o), ext) not in self._a_tope:
                    continue
                idx, kx = self._a_tope[(id(o), ext)]
                x, wx, Ax, Bx = next(h for h in hechos if id(h[0]) == idx)
                _, ux, _n = self._eje(x)
                pon = vs.SetSegPt1 if kx == "a" else vs.SetSegPt2
                real = (vs.GetSegPt1 if kx == "a" else vs.GetSegPt2)(wx)
                sg = -1.0 if kx == "a" else 1.0
                pon(wx, (real[0] + sg * ux[0] * 1000.0, real[1] + sg * ux[1] * 1000.0))
                vs.ResetObject(wx)
                bien = self._une_t(w, wx, Pc, Pc, A if ext == "b" else B)
                pon(wx, real)
                vs.ResetObject(wx)
                if not bien:
                    _aviso("no se pudo unir en T %s con %s" % (o.get("id"), x.get("id")))
        for o, w, A, B in hechos:
            for ab in o.get("aberturas") or []:
                z = o.get("_c")
                if z:                                          # medida por el eje del cuerpo, y desde el otro extremo si va del revés
                    f = z["R"] / z["r"]
                    ab = dict(ab, pos=float(ab.get("pos") or 0) * f + z["d"])
                    if z["s"] < 0:
                        ab.update(pos=z["R"] * abs(z["t"]) - ab["pos"], abre=-(ab.get("abre") or 1), bisagra="a" if ab.get("bisagra") == "b" else "b")
                    self.abertura(w, ab, 0.0)
                    if ab.get("tipo", "puerta") == "puerta" and ab.get("mov") == "vaiven":
                        _aviso("puerta de vaivén en el muro curvo %s: va con un solo barrido" % o.get("id"))
                    continue
                self.abertura(w, ab, desfase.get(id(o), 0.0))
                if ab.get("tipo", "puerta") == "puerta" and ab.get("mov") == "vaiven":
                    self._otro_barrido(o, ab)
            vs.ResetObject(w)
        # donde el muro sigue en otro tramo no lleva tapa: si no, una raya cruzaría la medianera en cada cambio de acabado
        for o, w, A, B in hechos:
            ta, tb = (id(o), "a") not in self._siguen, (id(o), "b") not in self._siguen
            if not (ta and tb):
                hay = vs.GetWallCaps(w)                            # (inicio, final, redondas): el otro extremo se queda como esté
                vs.SetWallCaps(w, bool(hay[0]) and ta, bool(hay[1]) and tb, False)
                vs.ResetObject(w)
        try:
            self.masa_simple([h[0] for h in hechos])
        except Exception as ex:
            _aviso("trasdosados a 1:100 sin fundir con su muro: %s" % ex)
        # la caja empotrada en un muro macizo (un registro): hueca, por encima de la trama del muro y a cualquier escala
        for o in (h[0] for h in hechos):
            for q in (o.get("camaras") or []) if not o.get("recrecido") else []:
                if len(q) > 2:
                    vs.ClosePoly()
                    vs.Poly(*[(float(p[0]), float(p[1])) for p in q])
                    h = vs.LNewObj()
                    self._atributos(h, dict(o, id=None, relleno=[255, 255, 255]))
                    vs.SetFPat(h, 1)
                    vs.SetFillBack(h, (65535, 65535, 65535))
                    vs.SetFillFore(h, (65535, 65535, 65535))

    def masa_simple(self, lista):
        """A 1:100 (detalle bajo) lo pegado a un muro, trasdosados con su cámara, cuñas y machones, es una sola masa con él, como en la
        app: relleno blanco sin línea y solo el perímetro que da fuera. Son objetos que no se ven a detalle medio ni alto."""
        piezas = [(o, [(float(p[0]), float(p[1])) for p in q]) for o in lista if o.get("recrecido") for q in o["recrecido"] + (o.get("camaras") or []) if len(q) > 2]
        if not piezas:
            return
        def dentro(p, v):
            d = False
            for i in range(len(v)):
                (x1, y1), (x2, y2) = v[i - 1], v[i]
                if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
                    d = not d
            return d
        masas = [v for _, v in piezas]
        for o in lista:
            L, u, n = self._eje(o)
            c1, c2 = self._caras(o)
            q = lambda e, c, o=o, n=n: (o[e][0] + n[0] * c, o[e][1] + n[1] * c)
            masas.append([q("a", c1), q("b", c1), q("b", c2), q("a", c2)])
        cajas = [(min(p[0] for p in v), min(p[1] for p in v), max(p[0] for p in v), max(p[1] for p in v)) for v in masas]
        en = lambda p: any(c[0] < p[0] < c[2] and c[1] < p[1] < c[3] and dentro(p, v) for v, c in zip(masas, cajas))
        G, S = 20.0, 14.0                                          # rendija que se cierra y solape sobre la línea del muro (mm)
        rellenos, lineas = [], []
        for o, v in piezas:
            A = sum(v[i - 1][0] * v[i][1] - v[i][0] * v[i - 1][1] for i in range(len(v)))
            sg = 1.0 if A > 0 else -1.0
            rellenos.append((o, v))
            for i in range(len(v)):
                a, b = v[i - 1], v[i]
                L = math.hypot(b[0] - a[0], b[1] - a[1])
                if L < 1:
                    continue
                u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
                n = (u[1] * sg, -u[0] * sg)
                P = lambda t, d, a=a, u=u, n=n: (a[0] + u[0] * t + n[0] * d, a[1] + u[1] * t + n[1] * d)
                N = max(1, int(math.ceil(L / 20.0)))
                pega = [any(en(P((k + 0.5) * L / N, d)) for d in (1.0, 5.0, 10.0, 15.0, G)) for k in range(N)]
                k = 0
                while k < N:
                    j = k
                    while j < N and pega[j] == pega[k]:
                        j += 1
                    t0, t1 = k * L / N, j * L / N
                    if pega[k]:
                        rellenos.append((o, [P(t0, -S), P(t1, -S), P(t1, S), P(t0, S)]))
                    else:
                        lineas.append((o, P(t0, 0), P(t1, 0)))
                    k = j
        def solo_bajo(h):
            vs.SetObjectVariableBoolean(h, 752, True)
            vs.SetObjectVariableBoolean(h, 751, False)
            vs.SetObjectVariableBoolean(h, 750, False)
        for o, v in rellenos:
            vs.ClosePoly()
            vs.Poly(*v)
            h = vs.LNewObj()
            self._atributos(h, o)
            vs.SetFPat(h, 1)
            vs.SetFillBack(h, (65535, 65535, 65535))
            vs.SetFillFore(h, (65535, 65535, 65535))
            vs.SetLSN(h, 0)
            solo_bajo(h)
        for o, p, q in lineas:
            vs.MoveTo(p)
            vs.LineTo(q)
            h = vs.LNewObj()
            self._atributos(h, o)
            solo_bajo(h)

    @staticmethod
    def _une_t(w, wx, P, Q, lejos):
        """Unión en T. Si VW no la acepta con el punto en el eje, se señala el tabique algo más adentro."""
        d = math.hypot(lejos[0] - P[0], lejos[1] - P[1]) or 1.0
        for m in (0.0, 0.1 * d, 0.3 * d):
            p = (P[0] + (lejos[0] - P[0]) * m / d, P[1] + (lejos[1] - P[1]) * m / d)
            if vs.JoinWalls(w, wx, p, Q, 1, False, False):
                return True
        return False

    @staticmethod
    def _trama_hoja(w):
        """Nombre de la trama de la hoja del muro: la de la clase del componente núcleo. None si no lleva."""
        try:
            v = lambda r: r[1] if isinstance(r, tuple) else r
            k = vs.GetCoreWallComponent(w)
            if not k:
                return None
            ok = vs.GetClVectorFill(vs.Index2Name(v(vs.GetComponentClass(w, k))))
            return ok[1] if isinstance(ok, tuple) and ok[0] and ok[1] else None
        except Exception:
            return None

    def _otro_barrido(self, o, ab):
        """Vaivén: el arco hacia el otro lado del muro, como lo dibuja la app."""
        L, u, n = self._eje(o)
        oL, oR = self._caras(o)
        k = -1 if ab.get("abre", 1) != -1 else 1
        cara = oL if k > 0 else oR
        an = float(ab.get("ancho", 800))
        dos = ab.get("hojas") == 2
        r = an / 2.0 if dos else an
        t0, t1 = float(ab.get("pos", 0)) - an / 2.0, float(ab.get("pos", 0)) + an / 2.0
        for tb, s in ([(t0, 1), (t1, -1)] if dos else [(t1, -1)] if ab.get("bisagra") == "b" else [(t0, 1)]):
            c = (o["a"][0] + u[0] * tb + n[0] * cara, o["a"][1] + u[1] * tb + n[1] * cara)
            a0 = math.degrees(math.atan2(n[1] * k, n[0] * k))
            d = (math.degrees(math.atan2(u[1] * s, u[0] * s)) - a0 + 540.0) % 360.0 - 180.0
            vs.ArcByCenter(c[0], c[1], r, a0 if d >= 0 else a0 + d, abs(d))
            h = vs.LNewObj()
            self._atributos(h, {"clase": "l-0.05"})
            vs.SetFPat(h, 0)

    def abertura(self, w, ab, desfase=0.0):
        tipo = ab.get("tipo", "puerta")
        pio = "Window" if tipo == "ventana" else "Door"
        # volteos de AddSymToWall (comprobado en VW 2025, 21-dic): flipV abre hacia la derecha de a→b; la bisagra va al lado
        # de b cuando flipH y flipV son distintos
        flip_v = (ab.get("abre", 1) == -1)
        flip_h = (ab.get("bisagra") == "b") != flip_v
        # puertas que no giran: el campo que manda en VW 2025 es «Config» (los nuevos, Configuration y compañía, no hacen nada
        # desde aquí) y cada tipo voltea a su manera (comprobado dibujándolos todos, 29-dic)
        mov = ab.get("mov") if tipo == "puerta" else None
        dos = ab.get("hojas") == 2
        campos = {}
        if mov == "vaiven":
            # el «Double Acting» de VW dibuja dos hojas, una hacia cada lado (no es un vaivén): va como puerta batiente y el otro
            # barrido se dibuja aparte (ver muros)
            campos = {"Config": "Swing Bi-part" if dos else "Swing Simple"}
        elif mov == "corredera":
            campos = {"Config": "Barn", "LeftLeafs": "1" if dos or flip_h else "0", "RightLeafs": "1" if dos or not flip_h else "0"}
        elif mov == "empotrada":
            campos = {"Config": "Pocket Bi-part" if dos else "Pocket Simple"}
        elif mov == "plegable":
            campos = {"Config": "Bi-fold Bi-part" if dos else "Bi-fold Simple"}
            flip_v = not flip_v
            flip_h = (ab.get("bisagra") == "b") != flip_v
        elif mov == "solapada":
            nh = min(4, max(2, int(ab.get("hojas") or 2)))
            campos = {"Config": "Slider", "Operation": {2: "XX", 3: "XOX", 4: "XOOX"}[nh], "OpenAngle": "0"}
            if nh == 2:
                flip_h = not flip_h
            else:
                flip_h = flip_v = not flip_h
        elif dos:
            campos = {"Config": "Swing Bi-part"}
        elif tipo == "hueco":
            campos = {"Config": "Opening"}
        vs.AddSymToWall(w, float(ab.get("pos", 0)) + desfase, 0, flip_h, flip_v, pio)
        h = vs.LNewObj()
        if not h or vs.GetTypeN(h) != 86:
            _aviso("no se pudo meter %s en el muro" % tipo)
            return None
        ancho, alto = int(round(float(ab.get("ancho", 800)))), int(round(float(ab.get("alto", 2100))))
        if pio == "Door":
            vs.SetRField(h, "Door", "DoorWidth", str(ancho))
            vs.SetRField(h, "Door", "DoorHeight", str(alto))
            for k, v in campos.items():
                vs.SetRField(h, "Door", k, v)
            if campos and vs.GetRField(h, "Door", "Config") != campos["Config"]:
                _aviso("la puerta no aceptó la configuración «%s»" % campos["Config"])
        else:
            vs.SetRField(h, "Window", "OverallWidth", str(ancho))
            vs.SetRField(h, "Window", "OverallHeight", str(alto))
            vs.SetRField(h, "Window", "ElevationSetAt", "Head of Window")
            vs.SetRField(h, "Window", "Elevation", str(int(round(float(ab.get("antepecho", 900)) + alto))))
        if ab.get("nombre"):
            try:
                vs.SetName(h, ab["nombre"])
            except Exception:
                pass
        vs.ResetObject(h)
        _ifc(h, "IfcWindow" if pio == "Window" else "IfcDoor", ab.get("nombre"))
        self.cuenta["puertas" if pio == "Door" else "ventanas"] = self.cuenta.get("puertas" if pio == "Door" else "ventanas", 0) + 1
        return h

    # ---------------------------------------------------------- ejes y estructura
    def _estilo_eje(self):
        """El estilo «arrova eje» de Grid Line: el de la biblioteca de Vectorworks (sin estilo no lleva globo) con el globo de la app,
        7 mm y rótulo Helvetica Bold de 6 pt. Se crea una vez por archivo. Ojo: vs.UpdatePIOFromStyle tira Vectorworks."""
        n = "arrova eje"
        if vs.GetObject(n):
            return n
        try:
            lid, num = vs.BuildResourceListN(16, LIB_EJE)
            i = next((j for j in range(1, num + 1) if vs.GetNameFromResourceList(lid, j) == "Grid Line"), 0)
            s = vs.ImportResourceToCurrentFile(lid, i) if i else None
            if not s:
                return None
            vs.SetName(s, n)
            pio, activa = vs.FInSymDef(s), vs.ActiveClass()
            # la línea, por clase: un tipo de línea puesto en el objeto no lo aplica (GridLineStyle no hace nada por script)
            if not vs.GetObject("l-eje"):
                i = vs.Name2Index("ISO-10 Dashed Dotted")
                vs.NameClass("l-eje")
                vs.SetClLW("l-eje", _mils(0.05))
                vs.SetClLSN("l-eje", -i if i else 2)
                vs.SetClUseGraphic("l-eje", True)
            for k, v in (("GridLineClass", "l-eje"), ("GridLineStyleByClass", "True"), ("GridLineWeightByClass", "True"), ("GridLineColorByClass", "True"),
                         ("ShoulderLengthAtStart", "0"), ("ShoulderLengthAtEnd", "0")):
                vs.SetRField(pio, "GridAxis", k, v)
            g = vs.FInGroup(pio)
            x, hs = vs.FInGroup(g), []
            while x:
                hs.append(x)
                x = vs.NextObj(x)
            for x in hs:
                t = vs.GetTypeN(x)
                if t == 6:
                    (a, b), (c, d) = vs.GetBBox(x)
                    f = 7.0 / abs(c - a)
                    vs.HScale2D(x, 0, 0, f, f, False)
                    vs.SetLW(x, _mils(0.05))
                    vs.SetFPat(x, 0)
                elif t == 10:
                    m = vs.GetTextLength(x)
                    vs.SetTextFont(x, 0, m, vs.GetFontID("Helvetica"))
                    vs.SetTextStyle(x, 0, m, 1)
                    vs.SetTextSize(x, 0, m, 0.12)
                    (a, b), (c, d) = vs.GetBBox(x)             # la unidad depende de la escala de la capa: se ajusta a los 2,1 mm de alto de los 6 pt
                    vs.SetTextSize(x, 0, m, 0.12 * 2.0955 / (abs(d - b) or 2.0955))
                    (a, b), (c, d) = vs.GetBBox(x)
                    cx = 3.5 if vs.GetText(x) == "Label" else 8 + abs(c - a) / 2
                    vs.HMove(x, cx - (a + c) / 2, -(b + d) / 2)
            vs.NameClass(activa)
            vs.UpdateStyledObjects(n)
            return n
        except Exception as e:
            _aviso("no se pudo preparar el estilo de los ejes: %s" % e)
            return None

    def ejes(self, lista):
        """Grid Line de Vectorworks (GridAxis), con su rótulo y su globo. Si no está su estilo, dibujados."""
        if not lista:
            return
        est, hs = self._estilo_eje(), []
        activa = vs.ActiveClass()
        if est:
            vs.NameClass("l-eje")                              # nacen ya en su clase: los que no cambian de globo no rehacen la línea después
        for o in lista:
            h = None
            if est:
                vs.BeginPoly()
                for p in ((o["b"], o["a"]) if o.get("globo") == "ini" else (o["a"], o["b"])):   # el globo, siempre al final: un eje con el lado del estilo (Start) no rehace su línea
                    vs.AddPoint(float(p[0]), float(p[1]))
                vs.EndPoly()
                h = vs.CreateCustomObjectPath("GridAxis", vs.LNewObj(), None)
            if not h:
                self.objeto(o, lambda p: (float(p[0]), float(p[1])))
                continue
            vs.SetPluginStyle(h, est)
            vs.SetClass(h, o.get("clase") or "l-eje")
            hs.append((h, o))
        vs.NameClass(activa)
        if not hs:
            return
        vs.UpdateStyledObjects(est)
        for h, o in hs:
            campos = {"Label": str(o.get("n") or ""), "ShowBubbleAt": {"ambos": "Both Ends", "no": "None"}.get(o.get("globo"), "End Point"),
                      "ShoulderLengthAtStart": "0", "ShoulderLengthAtEnd": "0", "BubbleScaleFactor": "%g" % (float(o.get("diam") or 7) / 7.0)}
            for k, v in campos.items():
                vs.SetRField(h, "GridAxis", k, v)
            vs.ResetObject(h)
            _ifc(h, "IfcGridAxis", str(o.get("n") or ""))
            self.cuenta["ejes"] = self.cuenta.get("ejes", 0) + 1

    def estructura(self, o):
        """Forjado: Slab de Vectorworks con su espesor y sus huecos. Pilar y viga: símbolo híbrido (en planta, su contorno con el relleno de la
        app; en 3D, su extrusión), IfcColumn e IfcBeam."""
        pol = [(float(v[0]), float(v[1])) for v in o["v"]]
        z0, alto, b = float(o.get("z0") or 0), float(o["h"]), o["bim"]

        def poli(ps):
            vs.ClosePoly()
            vs.BeginPoly()
            for p in ps:
                vs.AddPoint(p[0], p[1])
            vs.EndPoly()
            return vs.LNewObj()
        if b == "forjado":
            # el espesor solo lo coge del estilo que esté puesto al crearlo (SetComponentWidth no rehace la geometría), y los huecos, del contorno
            est = "Forjado %g mm" % alto
            st = vs.GetObject(est)
            if not st:
                st = vs.CreateSlabStyle(est)
                vs.SetComponentWidth(st, 1, alto)
            prev = vs.GetSlabPreferencesStyle()
            vs.SetSlabPreferencesStyle(vs.Name2Index(est))
            perfil = poli(pol)
            if o.get("huecos"):
                r = vs.ConvertToPolyline(perfil)
                perfil = r or vs.LNewObj()
                for q in o["huecos"]:
                    vs.AddHole(perfil, poli([(float(v[0]), float(v[1])) for v in q]))
            h = vs.CreateSlab(perfil)
            vs.SetSlabPreferencesStyle(prev)
            if not h:
                _aviso("no se pudo crear el forjado %s como Slab" % o.get("id"))
                return None
            vs.SetSlabStyle(h, vs.Name2Index(est))
            vs.SetSlabHeight(h, z0 + alto)
            vs.ResetObject(h)
            self._atributos(h, o)
            _ifc(h, "IfcSlab", o.get("nombre") or "Forjado %d mm" % round(alto))
            self.cuenta["forjados"] = self.cuenta.get("forjados", 0) + 1
            return h
        xs, ys = [p[0] for p in pol], [p[1] for p in pol]
        c = ((min(xs) + max(xs)) / 2.0, (min(ys) + max(ys)) / 2.0)
        w, d = max(xs) - min(xs), max(ys) - min(ys)
        # los iguales comparten símbolo
        rel = tuple((round(p[0] - c[0], 1), round(p[1] - c[1], 1)) for p in pol)
        k = (b, rel, round(z0, 1), round(alto, 1), repr([o.get(x) for x in ("clase", "relleno", "lw", "linea", "pluma")]))
        self.simb_est = getattr(self, "simb_est", {})
        nom = self.simb_est.get(k)
        if not nom:
            if b == "pilar":
                base = "Pilar " + (o["sec"] if str(o.get("sec") or "").startswith("HEB") else "Ø%g" % round(w) if o.get("sec") == "circ" else "%gx%g" % (round(math.dist(pol[0], pol[1])), round(math.dist(pol[1], pol[2]))))
            else:
                base = "Viga %gx%g L%g" % (round(math.dist(pol[0], pol[3])) if len(pol) == 4 else round(min(w, d)), round(alto), round(math.dist(pol[0], pol[1])) if len(pol) == 4 else round(max(w, d)))
            nom, i = base, 2
            while vs.GetObject(nom):
                nom, i = "%s (%d)" % (base, i), i + 1
            vs.BeginSym(nom)
            h = poli(rel)
            self._atributos(h, dict(o, t="polilinea", cerrada=True, id=None, nombre=None))
            vs.SetPlanarRef(h, 0)                              # plano de pantalla: es el 2D del símbolo
            vs.BeginXtrd(z0, z0 + alto)
            poli(rel)
            vs.EndXtrd()
            self._atributos(vs.LNewObj(), dict(o, relleno={"color": [255, 255, 255]}, id=None, nombre=None))
            vs.EndSym()
            self.simb_est[k] = nom
        vs.Symbol(nom, c, 0)
        h = vs.LNewObj()
        vs.SetClass(h, o.get("clase") or "None")
        _ifc(h, "IfcColumn" if b == "pilar" else "IfcBeam", o.get("nombre") or nom.split(" (")[0])
        n = "pilares" if b == "pilar" else "vigas"
        self.cuenta[n] = self.cuenta.get(n, 0) + 1
        return h

    def escalera(self, o):
        """Escalera con cuerpo: símbolo híbrido (en planta, el dibujo de la app; en 3D, su sólido), IfcStair. El punto de inserción es el
        arranque. Se edita como símbolo; para cambiar peldaños o alturas, en la app."""
        p = (float(o["p"][0]), float(o["p"][1]))
        n, r = escalera_contras(o), escalera_contra(o)
        base = o.get("nombre") or "Escalera %d x %g x %g" % (n, round(r, 1), float(o["huella"]))
        nom, i = base, 2
        while vs.GetObject(nom):
            nom, i = "%s (%d)" % (base, i), i + 1
        vs.BeginSym(nom)
        for x in escalera_lineas(o, self.ctx):
            vs.MoveTo(x["a"][0] - p[0], x["a"][1] - p[1])
            vs.LineTo(x["b"][0] - p[0], x["b"][1] - p[1])
            h = vs.LNewObj()
            self._atributos(h, x)
            vs.SetPlanarRef(h, 0)                              # plano de pantalla: es el 2D del símbolo
        for q in escalera_prismas(o):
            h = self.cuna(dict(q, p=(q["p"][0] - p[0], q["p"][1] - p[1], q["p"][2])))
            self._atributos(h, {"clase": o.get("clase") or "l-0.05"})
            self._blanco(h)
        vs.EndSym()
        vs.Symbol(nom, p, 0)
        h = vs.LNewObj()
        self._a_su_capa(h)
        vs.SetClass(h, "None")
        _ifc(h, "IfcStair", o.get("nombre") or base)
        self.cuenta["escaleras"] = self.cuenta.get("escaleras", 0) + 1
        return h

    @staticmethod
    def _a_su_capa(h):
        """Un símbolo insertado en una capa con cota cae en el cero del dibujo, no en el de la capa: se sube a ella."""
        try:
            z = vs.GetSymLoc3D(h)[2]
            if abs(z) > 1e-6:
                vs.Move3DObj(h, 0, 0, -z)
        except Exception as e:
            _aviso("símbolo «%s»: comprueba su altura (%s)" % (vs.GetSymName(h), e))

    @staticmethod
    def _blanco(h):
        """Caras blancas en las vistas 3D (sin relleno salen transparentes, solo con sus aristas)."""
        vs.SetFPat(h, 1)
        vs.SetFillBack(h, (65535, 65535, 65535))
        vs.SetFillFore(h, (65535, 65535, 65535))

    def forma(self, o):
        """Rampa, barandilla, cubierta o terreno: símbolo híbrido como la escalera. En planta, el dibujo de la app, todo plano al nivel de
        la capa (también las curvas de nivel); en 3D, su cuerpo como malla. Lo uno y lo otro vienen hechos de la app (congelaForma)."""
        nombre, ifc = FORMAS[o["t"]]
        v = o.get("v") or o.get("borde") or [[0, 0]]
        p = (float(v[0][0]), float(v[0][1]))
        cuerpos = o.get("malla") or []
        if o["t"] == "terreno" and cuerpos:
            V = cuerpos[0]["V"]
            p = (float(min(q[0] for q in V)), float(min(q[1] for q in V)))
        base = o.get("nombre") or nombre
        nom, i = base, 2
        while vs.GetObject(nom):
            nom, i = "%s (%d)" % (base, i), i + 1
        T = lambda q: (float(q[0]) - p[0], float(q[1]) - p[1])
        vs.BeginSym(nom)
        for x in o.get("objetos") or []:
            h = self.objeto(dict(x, id=None, nombre=None), T)
            if h:
                vs.SetPlanarRef(h, 0)                          # plano de pantalla: es el 2D del símbolo
        if cuerpos:
            pon = lambda V, C: [(vs.ClosePoly(), vs.Poly3D(*[V[j] for j in c])) for c in C]
            local = lambda q: [(float(a[0]) - p[0], float(a[1]) - p[1], float(a[2])) for a in q["V"]]
            cl = o.get("clase") or "l-0.05"
            if o["t"] in ("rampa", "cubierta"):                # sólidos de verdad, uno por pieza
                for q in cuerpos:
                    vs.BeginMesh()
                    pon(local(q), q["C"])
                    vs.EndMesh()
                    h = vs.LNewObj()
                    r = vs.CnvrtToGenericSolid(h)
                    r = r[1] if isinstance(r, tuple) else r
                    if not r:
                        _aviso("%s %s: una pieza va como malla" % (nombre.lower(), o.get("id")))
                    self._atributos(r or h, {"clase": cl})
                    self._blanco(r or h)
            else:                                              # una malla: la barandilla y el terreno
                vs.BeginMesh()
                for q in cuerpos:
                    pon(local(q), q["C"])
                vs.EndMesh()
                h = vs.LNewObj()
                self._atributos(h, {"clase": cl})
                k = vs.FIn3D(h)                                # el relleno lo lleva cada cara
                while k:
                    self._blanco(k)
                    if o["t"] == "terreno":
                        vs.SetLSN(k, 0)                        # sin las aristas de los triángulos: el relieve se lee por sus curvas
                    k = vs.NextObj(k)
                if o["t"] == "terreno":
                    c0 = float(o.get("cero") or 0)
                    L = o.get("lin") if o.get("lin") is not None else [[c[0] - c0, c[1], c[2]] for c in o.get("curvas") or []]
                    for z, cerrada, l in L:
                        v = [(float(l[i]) - p[0], float(l[i + 1]) - p[1], float(z)) for i in range(0, len(l), 2)]
                        if len(v) < 2:
                            continue
                        vs.OpenPoly()
                        vs.Poly3D(*(v + v[:1] if cerrada else v))
                        hc = vs.LNewObj()
                        self._atributos(hc, {"clase": cl})
                        vs.SetFPat(hc, 0)
                    vs.ClosePoly()
        else:
            _aviso("%s %s: sin cuerpo (va solo el dibujo)" % (nombre.lower(), o.get("id")))
        vs.EndSym()
        vs.Symbol(nom, p, 0)
        h = vs.LNewObj()
        self._a_su_capa(h)
        vs.SetClass(h, "None")
        _ifc(h, ifc, o.get("nombre") or base)
        k = {"rampa": "rampas", "barandilla": "barandillas", "cubierta": "cubiertas", "terreno": "terrenos"}[o["t"]]
        self.cuenta[k] = self.cuenta.get(k, 0) + 1
        return h

    # ---------------------------------------------------------- muros curvos
    @staticmethod
    def _curvo(o):
        """Muro curvo de la app (arco = tan(ángulo/4), positivo si va en sentido antihorario de a a b) por el eje de su cuerpo: centro,
        radio, ángulo en a y barrido (con signo). Devuelve el mismo muro con sus extremos en ese eje, como si fuera centrado."""
        a, b, k = o["a"], o["b"], float(o["arco"])
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        t = 4 * math.atan(k)
        r, s = L / 2.0 / math.sin(abs(t) / 2), (1 if t > 0 else -1)
        u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
        d = math.cos(abs(t) / 2) * r * s
        c = ((a[0] + b[0]) / 2.0 - u[1] * d, (a[1] + b[1]) / 2.0 + u[0] * d)
        e = float(o.get("e") or 300)
        m = {"izq": e / 2, "der": -e / 2}.get(o.get("alin"), 0.0)      # hacia la izquierda de la marcha: hacia el centro si es antihorario
        R = r - m * s
        g0 = math.atan2(a[1] - c[1], a[0] - c[0])
        P = lambda g: [c[0] + R * math.cos(g), c[1] + R * math.sin(g)]
        n = dict(o, a=P(g0), b=P(g0 + t), alin="centro", recrecido=None, camaras=None)
        n["_c"] = {"c": c, "R": R, "r": r, "g0": g0, "t": t, "s": s, "a": a, "b": b, "d": 0.0}
        return n

    def _ajusta_curvos(self, lista, ejes):
        """En una esquina de un muro curvo con otro, los ejes se llevan a su cruce (si alguno no va centrado, los extremos no coinciden)."""
        for o in lista:
            z = o.get("_c")
            if not z:
                continue
            for k in ("a", "b"):
                for x in lista:
                    if x is o or x.get("_c") or self._eje(x)[0] < 1:
                        continue
                    for kx in ("a", "b"):
                        if math.hypot(x[kx][0] - z[k][0], x[kx][1] - z[k][1]) >= 2:
                            continue
                        A, B = ejes.get(id(x)) or (x["a"], x["b"])
                        P, Q = (A, B) if kx == "a" else (B, A)
                        L = math.hypot(P[0] - Q[0], P[1] - Q[1]) or 1e-9
                        u = ((P[0] - Q[0]) / L, (P[1] - Q[1]) / L)
                        w = (P[0] - z["c"][0], P[1] - z["c"][1])
                        h = w[0] * u[0] + w[1] * u[1]
                        d = h * h - (w[0] * w[0] + w[1] * w[1] - z["R"] ** 2)
                        if d < 0:
                            continue
                        t = min((-h - math.sqrt(d), -h + math.sqrt(d)), key=abs)
                        if abs(t) > 2 * max(float(o.get("e") or 300), float(x.get("e") or 300)):
                            continue
                        N = (P[0] + u[0] * t, P[1] + u[1] * t)
                        ejes[id(x)] = (N, B) if kx == "a" else (A, N)
                        g, g1 = math.atan2(N[1] - z["c"][1], N[0] - z["c"][0]), z["g0"] + (z["t"] if k == "b" else 0)
                        dg = (g - g1 + math.pi) % (2 * math.pi) - math.pi
                        if k == "a":
                            z["g0"] += dg
                            z["t"] -= dg
                            z["d"] = z["d"] - z["R"] * dg * z["s"]          # lo que se ha corrido el arranque: los huecos van igual
                        else:
                            z["t"] += dg
                        o[k] = list(N)

    def _une_curvos(self, hechos):
        """Uniones en las que entra un muro curvo: en L por los extremos que coinciden y en T en el punto del arco al que llega el otro."""
        fin = lambda o, k: (o["_c"][k] if o.get("_c") else o[k])
        hechas = set()
        for i, (o, w, A, B) in enumerate(hechos):
            for k, P in (("a", A), ("b", B)):
                for j, (x, wx, Ax, Bx) in enumerate(hechos):
                    if i == j or not (o.get("_c") or x.get("_c")):
                        continue
                    p0, esq = fin(o, k), False
                    for kx, Q in (("a", Ax), ("b", Bx)):
                        q0 = fin(x, kx)
                        if math.hypot(p0[0] - q0[0], p0[1] - q0[1]) < 2:
                            esq = True
                            par = (min(i, j), max(i, j), k if i < j else kx)
                            if par not in hechas:
                                hechas.add(par)
                                if not vs.JoinWalls(w, wx, P, Q, 2, False, False):
                                    _aviso("no se pudo unir en L %s con %s" % (o.get("id"), x.get("id")))
                    if esq or not x.get("_c"):
                        if not esq and not x.get("_c") and o.get("_c"):              # el curvo que muere en uno recto
                            Lx, ux, nx = self._eje(x)
                            t, s = (p0[0] - x["a"][0]) * ux[0] + (p0[1] - x["a"][1]) * ux[1], (p0[0] - x["a"][0]) * nx[0] + (p0[1] - x["a"][1]) * nx[1]
                            xL, xR = self._caras(x)
                            if 2 < t < Lx - 2 and xR - 2 <= s <= xL + 2:
                                mx = (xL + xR) / 2.0
                                vs.JoinWalls(w, wx, P, (x["a"][0] + ux[0] * t + nx[0] * mx, x["a"][1] + ux[1] * t + nx[1] * mx), 1, False, False)
                        continue
                    z = x["_c"]
                    g = ((math.atan2(p0[1] - z["c"][1], p0[0] - z["c"][0]) - z["g0"]) * z["s"]) % (2 * math.pi)
                    if abs(math.hypot(p0[0] - z["c"][0], p0[1] - z["c"][1]) - z["R"]) <= float(x.get("e") or 300) / 2.0 + 2 and 0.001 < g < abs(z["t"]) - 0.001:
                        h = z["g0"] + z["s"] * g
                        if not vs.JoinWalls(w, wx, P, (z["c"][0] + z["R"] * math.cos(h), z["c"][1] + z["R"] * math.sin(h)), 1, False, False):
                            _aviso("no se pudo unir en T %s con %s" % (o.get("id"), x.get("id")))

    def espacio(self, o, numero, alt):
        """Espacio de Vectorworks (IfcSpace) con el contorno, el nombre y la altura libre."""
        vs.ClosePoly()
        vs.BeginPoly()
        for v in o["v"]:
            vs.AddPoint(float(v[0]), float(v[1]))
        vs.EndPoly()
        pol = vs.LNewObj()
        h = vs.CreateCustomObjectPath("Space", pol, None)
        if not h:
            _aviso("no se pudo crear el espacio «%s»" % o.get("espacio"))
            return None
        vs.SetRField(h, "Space", "Name", str(o.get("espacio")))
        vs.SetRField(h, "Space", "Number", str(o.get("numero") or numero))
        try:
            vs.SetRField(h, "Space", "Extrusion Height", str(int(round(float(o.get("alt") or alt)))))
        except Exception:
            pass
        vs.SetClass(h, "BIM-recintos")
        vs.ResetObject(h)
        if _ifc(h, "IfcSpace", str(o.get("numero") or numero)):
            try:
                vs.IFC_SetEntityProp(h, "LongName", str(o.get("espacio")))
            except Exception:
                pass
        self.cuenta["espacios"] = self.cuenta.get("espacios", 0) + 1
        return h

    # ---------------------------------------------------------- hojas y viewports
    def hojas(self):
        modelo = vs.GetObject("_vp_modelo")
        if not modelo:
            _aviso("la plantilla no tiene «_vp_modelo»: no se crean viewports")
        disenio = [c["n"] for c in self.doc.get("capas", [])] + list(self.capa_bim.values())
        todas_clases = [vs.ClassList(i) for i in range(1, vs.ClassNum() + 1)]
        for hj in self.doc.get("hojas", []):
            S = vs.GetLayerByName(hj["n"])
            if not S:
                S = vs.CreateLayer(hj["n"], 2)
            if hj.get("titulo"):
                try:
                    vs.SetObjectVariableString(S, 159, hj["titulo"])
                except Exception:
                    pass
            vs.Layer(hj["n"])
            papel = hj.get("papel") or self.doc.get("papel") or [841.0, 594.0]
            vs.SetDrawingRect(float(papel[0]), float(papel[1]))      # tamaño de papel de esta hoja (A1 apaisado por defecto)
            (x0, y0), (x1, y1) = vs.GetDrawingSizeRect()
            PC = ((x0 + x1) / 2.0, (y0 + y1) / 2.0)
            if abs(abs(x1 - x0) - papel[0]) > 0.5 or abs(abs(y0 - y1) - papel[1]) > 0.5:
                _aviso("la hoja %s no ha tomado el papel %s × %s" % (hj["n"], papel[0], papel[1]))
            # origen de la hoja: esquina inferior izquierda del papel (mm de papel → coordenadas de hoja)
            O = (PC[0] - papel[0] / 2.0, PC[1] - papel[1] / 2.0)
            HS = lambda p, O=O: (O[0] + float(p[0]), O[1] + float(p[1]))
            self.ctx = 1.0
            for o in hj.get("objetos", []):
                if not o.get("estudio"):
                    self.objeto(o, HS, 1.0)
            con_rotulo = [v for v in hj.get("viewports", []) if v.get("rotulo") is not None]
            for v in hj.get("viewports", []):
                if modelo:
                    self.viewport(v, S, PC, O, modelo, disenio, todas_clases, con_rotulo.index(v) + 1 if v in con_rotulo else 0)
        if modelo:
            hm = vs.GetParent(modelo)
            if vs.GetObject("_vp_modelo_bajo"):
                vs.DelObject(vs.GetObject("_vp_modelo_bajo"))
            vs.DelObject(modelo)
            if hm and vs.GetLName(hm) == "_modelo":
                vs.DelObject(hm)

    def viewport(self, v, S, PC, O, modelo, disenio, todas_clases, numero=0):
        e = float(v.get("escala", 100))
        # nivel de detalle: por script no se puede cambiar (el selector 1047 es de solo lectura: 1 bajo, 2 medio, 4 alto), así que la
        # plantilla trae dos viewports modelo: bajo y medio. Mismo corte que la app: a 1:100 los muros no enseñan sus componentes (muros y
        # tabiques, un continuo); a 1:50 sí, y se ve el apoyo del tabique en el muro
        modelo = (vs.GetObject("_vp_modelo_bajo") if e >= 75 else None) or modelo
        vp = vs.HDuplicate(modelo, 0, 0)
        vs.SetParent(vp, S)
        vs.SetObjectVariableReal(vp, 1003, e)
        # Advanced Properties (selectores de la cabecera del SDK: ovViewportLineWeightScale 1008, ovViewportDashedLineScale 1010,
        # ovViewportHatchLineScale 1011, ovViewportDesignTextScale 1012); ausentes = 1
        av = v.get("avanzado") or {}
        for k, sel in (("grosor", 1008), ("tipo", 1010), ("trama", 1011), ("texto", 1012)):
            vs.SetObjectVariableReal(vp, sel, float(av.get(k) or 1.0))
        if v.get("n"):
            try:
                vs.SetName(vp, "arv_vp_" + str(v.get("id", v["n"])))
            except Exception:
                pass
        v3 = v.get("vista3d")
        if v3:                                                # vista estándar o girada, con las líneas ocultas de Vectorworks
            cod = {"Top": 7, "Bottom": 8, "Front": 3, "Back": 4, "Left": 5, "Right": 6, "Right Isometric": 9, "Left Isometric": 10, "Right Rear Isometric": 11, "Left Rear Isometric": 12}.get(v3.get("vista"))
            d = v3.get("dir")
            if d or not cod:
                vs.SetObjectVariableInt(vp, 1007, 9)
                vs.SetViewMatrix(vp, (0, 0, 0), *_euler(d or [1, -1, 1]))
            else:
                vs.SetObjectVariableInt(vp, 1007, cod)
            vs.SetObjectVariableInt(vp, 1000, 0)              # ortogonal: con la «planta 2D» de la plantilla, muros y símbolos saldrían en planta
            vs.SetObjectVariableInt(vp, 1001, {"alambre": 0, "discontinua": 7}.get(v3.get("modo"), 6))
        if v.get("corte"):                                    # una sección no se puede crear por script: sus líneas van en su propia capa de diseño
            v = dict(v, capas=[self.capa_corte(v, e)], capasGris=[], clases={}, estilos={})
        capas_v = set(v.get("capas") or disenio)
        capas_v |= set(self.capa_bim[n] for n in list(capas_v) if n in self.capa_bim)      # con cada capa, su capa BIM
        grises = set(v.get("capasGris") or [])                                             # en gris
        grises |= set(self.capa_bim[n] for n in list(grises) if n in self.capa_bim)
        L = vs.FLayer()
        while L:
            if vs.GetObjectVariableInt(L, 154) == 1:
                nl = vs.GetLName(L)
                vs.SetVPLayerVisibility(vp, L, -1 if nl not in capas_v else 2 if nl in grises else 0)
            L = vs.NextLayer(L)
        cv = dict(v.get("clases") or {})
        if v3:                                                # en 3D, solo las clases de lo que tiene volumen: el 2D de la planta no se ve
            tres = self.clases_3d([c for c in self.doc.get("capas", []) if c["n"] in capas_v])
            for c in todas_clases:
                if c not in tres and c not in cv:
                    cv[c] = False
        for c in todas_clases:
            x = cv.get(c, not c.startswith("3D") and c != "BIM-recintos")                 # los espacios son datos: ocultos salvo que se pidan
            vs.SetVPClassVisibility(vp, c, 2 if x == "gris" else 0 if x else -1)
        self._estilos_vp(vp, v.get("estilos") or {}, todas_clases)
        # recorte rectangular en mm de modelo y centro del marco en mm de papel
        rec = v.get("recorte")
        xs = [p[0] for p in rec]
        ys = [p[1] for p in rec]
        FR = (min(xs), min(ys), max(xs), max(ys))
        Mc = ((FR[0] + FR[2]) / 2.0, (FR[1] + FR[3]) / 2.0)
        W, H = (FR[2] - FR[0]), (FR[3] - FR[1])            # en el espacio ampliado el recorte mide lo mismo que el modelo
        offx = vs.GetObjectVariableReal(vp, 1024) * e
        offy = vs.GetObjectVariableReal(vp, 1025) * e
        c = vs.GetVPCropObject(vp)
        (a, b), (cc, dd) = vs.GetBBox(c)
        vs.HScale2D(c, (a + cc) / 2, (b + dd) / 2, W / abs(cc - a), H / abs(b - dd), False)
        (a, b), (cc, dd) = vs.GetBBox(c)
        vs.HMove(c, Mc[0] + offx - (a + cc) / 2, Mc[1] + offy - (b + dd) / 2)
        (a, b), (cc, dd) = vs.GetBBox(c)
        s0 = (PC[0] + ((a + cc) / 2 - PC[0]) / e, PC[1] + ((b + dd) / 2 - PC[1]) / e)
        sc = (O[0] + float(v["centro"][0]), O[1] + float(v["centro"][1]))
        vs.HMove(vp, sc[0] - s0[0], sc[1] - s0[1])
        vs.UpdateVP(vp)
        vs.ResetBBox(vp)
        self.cuenta["viewports"] += 1
        # recorte que no es un rectángulo: un polígono nuevo en coordenadas de hoja (q = PC + (recorte ampliado − PC) / e), donde está el rectángulo
        poli = [(float(p[0]), float(p[1])) for p in rec]
        recto = len(poli) == 4 and all(min(abs(p[0] - FR[0]), abs(p[0] - FR[2])) < 1e-6 and min(abs(p[1] - FR[1]), abs(p[1] - FR[3])) < 1e-6 for p in poli)
        if not recto and len(poli) > 2:
            vs.Layer(vs.GetLName(S))
            (a, b), (cc, dd) = vs.GetBBox(vs.GetVPCropObject(vp))
            C = ((a + cc) / 2.0, (b + dd) / 2.0)
            vs.ClosePoly()
            vs.BeginPoly()
            for p in poli:
                vs.AddPoint(PC[0] + (C[0] + p[0] - Mc[0] - PC[0]) / e, PC[1] + (C[1] + p[1] - Mc[1] - PC[1]) / e)
            vs.EndPoly()
            hr = vs.LNewObj()
            vs.SetFPat(hr, 0)
            if not vs.SetVPCropObject(vp, hr):
                _aviso("no se pudo poner el recorte con forma en «%s»: queda el rectángulo" % v.get("n"))
                vs.DelObject(hr)
            vs.UpdateVP(vp)
            vs.ResetBBox(vp)
        # anotaciones: vienen en mm de MODELO; modelo → papel → espacio ampliado de anotación
        def A(p, Mc=Mc, sc=sc, e=e, PC=PC):
            sx = sc[0] + (float(p[0]) - Mc[0]) / e
            sy = sc[1] + (float(p[1]) - Mc[1]) / e
            return (PC[0] + (sx - PC[0]) * e, PC[1] + (sy - PC[1]) * e)
        A.k_long = 1.0                                        # en el espacio ampliado las longitudes de modelo no cambian
        self.ctx = e
        borde = [{"t": "polilinea", "cerrada": True, "clase": v["borde"], "relleno": None, "v": [list(p) for p in poli]}] if v.get("borde") else []
        for o in (v.get("anotaciones") or []) + (v.get("ejesV") or []) + borde:
            if o.get("estudio"):
                continue
            hs = self.objeto(o, A, e)
            for h in (hs if isinstance(hs, list) else [hs]):
                if h:
                    vs.AddVPAnnotationObject(vp, h)
                    self.cuenta["anotaciones"] += 1
        g = float(v.get("giro") or 0)
        if g:                                                 # gira entero: dibujo, recorte y anotaciones
            vs.HRotate(vp, sc[0], sc[1], g)
            vs.UpdateVP(vp)
            vs.ResetBBox(vp)
        if v.get("rotulo") is not None:                       # título del dibujo: número, nombre y escala, en la hoja (como rotuloVP en nucleo.js)
            ro = v["rotulo"]
            cg, sg = math.cos(math.radians(g)), math.sin(math.radians(g))
            m = [((p[0] - Mc[0]) / e, (p[1] - Mc[1]) / e) for p in poli]
            m = [(float(v["centro"][0]) + x * cg - y * sg, float(v["centro"][1]) + x * sg + y * cg) for x, y in m]
            pos = ro.get("pos") or [0, -6]
            x, y = min(q[0] for q in m) + float(pos[0]), min(q[1] for q in m) + float(pos[1])
            pt = float(ro.get("pt") or 8)
            HS = lambda p: (O[0] + float(p[0]), O[1] + float(p[1]))
            vs.Layer(vs.GetLName(S))
            self.ctx = 1.0
            tx = lambda px, py, t, neg: self.objeto({"t": "texto", "clase": "l-text", "p": [px, py], "txt": t, "pt": pt, "negrita": neg, "alin": "izq"}, HS, 1.0)
            tx(x, y, str(ro.get("num") or numero), True)
            tx(x + 6, y, v.get("titulo") or v.get("n") or "", True)
            if ro.get("escala") is not False:
                tx(x + 6, y - pt * 25.4 / 72 * 1.25, ("1_%g" % e).replace(".", ","), False)

    def clases_3d(self, capas):
        out = set(["None"])

        def r(lista):
            for o in lista or []:
                if o.get("t") in ("extrusion", "solido", "barrido", "superficie", "curva3", "muro") or o.get("t") in FORMAS:
                    out.add(o.get("clase") or "l-0.05")
                    r([x for x in (o.get("a"), o.get("b")) if isinstance(x, dict)])
                elif o.get("t") == "grupo":
                    n = len(out)
                    r(o.get("objetos"))
                    if len(out) > n:
                        out.add(o.get("clase") or "None")
        for c in capas:
            r(c.get("objetos"))
        return out

    def capa_corte(self, v, e):
        """Las líneas de una sección, calculadas por la app (doc.lin3d), en una capa de diseño propia."""
        n = "3D " + str(v.get("n") or v.get("id"))
        while vs.GetObject(n):
            n += "_"
        act = vs.GetLName(vs.ActLayer())
        vs.Layer(n)
        vs.SetLScale(vs.GetLayerByName(n), e)
        ctx, self.ctx = self.ctx, e
        l = (self.doc.get("lin3d") or {}).get(v.get("id")) or []
        if not l:
            _aviso("la sección «%s» no trae sus líneas: vuelve a exportar desde la app" % v.get("n"))
        for o in l:
            if o.get("enGris"):
                o = dict(o, pluma=[175, 175, 175])
            self.objeto(o, lambda p: (float(p[0]), float(p[1])))
        self.ctx = ctx
        vs.Layer(act)
        return n

    def _estilos_vp(self, vp, est, todas_clases):
        """Class Overrides: grosor, tipo de línea, color y relleno de una clase solo en este viewport."""
        for c, x in est.items():
            if c not in todas_clases:
                continue
            vs.CreateVPClOvrd(vp, c)
            if x.get("lw") is not None:
                vs.SetVPClOvrdLnWeight(vp, c, _mils(x["lw"]))
            if "linea" in x:
                vs.SetVPClOvrdLineStyle(vp, c, _tipo_linea(x["linea"]))
            if x.get("pluma"):
                vs.SetVPClOvrdPenFore(vp, c, *_c16(x["pluma"]))
            if "relleno" in x:
                r = x["relleno"]
                if r and r.get("trama"):
                    i = _trama(r["trama"], self.tramas.get(r["trama"]))
                    if i:
                        vs.SetVPClOvrdFillStyle(vp, c, -i)
                elif r and r.get("color"):
                    vs.SetVPClOvrdFillStyle(vp, c, 1)
                    vs.SetVPClOvrdFillBack(vp, c, *_c16(r["color"]))
                else:
                    vs.SetVPClOvrdFillStyle(vp, c, 0)


def _xyz(q, T):
    p = T(q)
    return (float(p[0]), float(p[1]), float(q[2]) if len(q) > 2 else 0.0)


def _grado(n, g):
    return max(1, min(int(g or 3), n - 1))


def _nurbs(P, g, u):
    """Punto de una curva B-spline de nudos uniformes con extremos fijos (como NU.punto en nucleo.js); u de 0 a n - g."""
    n = len(P)
    nudo = lambda i: max(0, min(n - g, i - g))
    s = min(n - g - 1, max(0, int(math.floor(u)))) + g
    N, L, R = [1.0], [0.0], [0.0]
    for j in range(1, g + 1):
        L.append(u - nudo(s + 1 - j))
        R.append(nudo(s + j) - u)
        q = 0.0
        for k in range(j):
            t = N[k] / (R[k + 1] + L[j - k])
            N[k] = q + R[k + 1] * t
            q = L[j - k] * t
        N.append(q)
    return tuple(sum(N[k] * P[s - g + k][c] for k in range(g + 1)) for c in range(3))


def _euler(hacia):
    """Giros X, Y, Z de SetViewMatrix para mirar desde «hacia» con la Z arriba: Rz·Ry·Rx lleva el modelo a la vista (comprobado con las isométricas)."""
    m = math.sqrt(sum(x * x for x in hacia))
    h = [x / m for x in hacia]
    a = [-h[0] * h[2], -h[1] * h[2], 1 - h[2] * h[2]]
    m = math.sqrt(sum(x * x for x in a))
    a = [x / m for x in a] if m > 1e-6 else [0.0, 1.0, 0.0]
    d = [a[1] * h[2] - a[2] * h[1], a[2] * h[0] - a[0] * h[2], a[0] * h[1] - a[1] * h[0]]
    return (math.degrees(math.atan2(h[1], h[2])), math.degrees(math.asin(max(-1.0, min(1.0, -h[0])))), math.degrees(math.atan2(a[0], d[0])))


def k_long(T):
    """Factor de longitudes (radios, separaciones de cota) de la transformación T."""
    return getattr(T, "k_long", 1.0)


def convertir(ruta_json, guardar=None, ruta_biblioteca=None):
    del AVISOS[:]
    with open(ruta_json, encoding="utf-8") as f:
        doc = json.load(f)
    bib = {}
    rb = ruta_biblioteca or ruta_json.rsplit("/", 2)[0] + "/biblioteca.json"
    try:
        with open(rb, encoding="utf-8") as f:
            bib = json.load(f)
    except Exception:
        _aviso("sin biblioteca en %s" % rb)
    c = Conv(doc, bib)
    c.ruta_json = ruta_json
    vs.SetPrefReal(538, 75.0)                                  # en las capas de diseño, los mismos cortes: ≥ 1:75 detalle bajo, ≥ 1:30 medio
    vs.SetPrefReal(539, 30.0)
    c.clases()
    c.simbolos()
    c.capas()
    c.hojas()
    vs.ReDrawAll()
    r = {"cuenta": c.cuenta, "avisos": list(AVISOS)}
    if guardar:
        vs.DSelectAll()
        r["guardado"] = vs.SaveActiveDocument(guardar)
    r["bim"] = bool(c.cuenta.get("muros") or c.cuenta.get("espacios") or c.cuenta.get("escaleras") or c.cuenta.get("pilares") or c.cuenta.get("vigas") or c.cuenta.get("forjados") or c.cuenta.get("rampas") or c.cuenta.get("barandillas") or c.cuenta.get("cubiertas") or c.cuenta.get("terrenos"))    # entonces dib_cola deja también el .ifc (ifc.js)
    r["pisos"] = getattr(c, "pisos", [])
    return r
