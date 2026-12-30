# -*- coding: utf-8 -*-
"""
de_vwx.py · Vectorworks → formato «arrova-dibujo» (el camino de vuelta de a_vwx.py).

Se ejecuta dentro del Vectorworks de Claude, sobre una COPIA del archivo (nunca el original):
    import de_vwx; r = de_vwx.exportar("/ruta/salida.json")
Lee capas de diseño (escala, visibilidad, orden), clases usadas, objetos 2D (líneas, rectángulos, óvalos, círculos, arcos,
polilíneas con vértices de arco y huecos, textos, cotas lineales, grupos, símbolos), hojas con su papel, viewports
(escala, recorte, capas y clases visibles, propiedades avanzadas) y sus anotaciones. Lo que no sabe leer lo cuenta en «avisos».
Coordenadas: capas de diseño en mm de modelo; hojas en mm de papel desde la esquina inferior izquierda; anotaciones en mm de modelo.
"""
import json
import vs
import math
import random
import string

LW_ISO = [0.03, 0.05, 0.07, 0.10, 0.13, 0.18, 0.25, 0.35, 0.50, 0.70]


def _nid():
    return "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(12))


def _r(x):
    return round(float(x), 3)


def _f(nombre, *a, defecto=None):
    g = getattr(vs, nombre, None)
    if g is None:
        return defecto
    try:
        return g(*a)
    except Exception:
        return defecto


def _mm_lw(mils):
    mm = float(mils) * 0.0254
    return min(LW_ISO, key=lambda x: abs(x - mm)) if mm > 0 else 0.05


class Lector:
    def __init__(self):
        self.avisos = {}
        self.clases_usadas = set()
        self.simbolos_usados = set()
        self.cuenta = {"objetos": 0}

    def aviso(self, t):
        self.avisos[t] = self.avisos.get(t, 0) + 1

    # ---------------------------------------------------------------- atributos
    def atributos(self, h, o):
        cl = vs.GetClass(h) or "None"
        o["clase"] = cl
        self.clases_usadas.add(cl)
        n = vs.GetName(h) or ""
        if n.startswith("arv_") and not n.startswith("arv_vp_"):
            o["id"] = n[4:]
        elif n and n.lower() != "none":
            o["nombre"] = n
        # grosor propio si no coincide con el de la clase
        lw, lwc = _f("GetLW", h), _f("GetClLW", cl)
        if lw is not None and lwc is not None and abs(lw - lwc) > 0.5:
            o["lw"] = _mm_lw(lw)
        vf = _f("GetVectorFill", h, defecto=(False, ""))
        vfc = _f("GetClVectorFill", cl, defecto=(False, ""))
        if isinstance(vf, tuple) and vf[0] and (not isinstance(vfc, tuple) or vfc[1] != vf[1]):
            o["relleno"] = {"trama": vf[1]}
        elif _f("GetFPat", h) == 0 and (_f("GetClFPat", cl) or 0) != 0 and o.get("t") in ("rect", "circulo", "ovalo", "polilinea"):
            o["relleno"] = None
        lk = _f("IsLocked", h)
        if (lk[0] if isinstance(lk, tuple) else lk) is True:
            o["bloq"] = True
        return o

    # ---------------------------------------------------------------- objetos
    def objeto(self, h, T, k_len=1.0, k_txt=1.0):
        t = vs.GetTypeN(h)
        o = None
        if t == 2:
            o = {"t": "linea", "a": T(vs.GetSegPt1(h)), "b": T(vs.GetSegPt2(h))}
        elif t in (3, 13):
            (x0, y0), (x1, y1) = vs.GetBBox(h)
            a, b = T((min(x0, x1), min(y0, y1))), T((max(x0, x1), max(y0, y1)))
            o = {"t": "rect", "a": a, "b": b}
            if t == 13:
                d = _f("GetRRDiam", h)
                if d:
                    o["r"] = _r(min(d[0], d[1]) / 2.0 * k_len)
            ang = _f("HAngle", h, defecto=0) or 0
            if abs(ang) > 1e-6:
                self.aviso("rectángulo girado leído sin giro")
        elif t == 4:
            (x0, y0), (x1, y1) = vs.GetBBox(h)
            c = T(((x0 + x1) / 2.0, (y0 + y1) / 2.0))
            o = {"t": "ovalo", "c": c, "rx": _r(abs(x1 - x0) / 2.0 * k_len), "ry": _r(abs(y0 - y1) / 2.0 * k_len)}
        elif t == 6:
            a0, ba = vs.GetArc(h)
            cx, cy = vs.HCenter(h)
            (x0, y0), (x1, y1) = vs.GetBBox(h)
            if abs(ba) >= 359.999:
                r = abs(x1 - x0) / 2.0
                o = {"t": "circulo", "c": T((cx, cy)), "r": _r(r * k_len)}
            else:
                # radio a partir de la caja: el extremo más alejado del centro en el eje con más recorrido
                angs = [a0, a0 + ba] + [q for q in range(-720, 721, 90) if min(a0, a0 + ba) <= q <= max(a0, a0 + ba)]
                mx = max(math.cos(math.radians(q)) for q in angs)
                mn = min(math.cos(math.radians(q)) for q in angs)
                my = max(math.sin(math.radians(q)) for q in angs)
                ny = min(math.sin(math.radians(q)) for q in angs)
                cand = []
                for den, val in ((mx, max(x0, x1) - cx), (-mn, cx - min(x0, x1)), (my, max(y0, y1) - cy), (-ny, cy - min(y0, y1))):
                    if den > 0.3:
                        cand.append(val / den)
                r = max(cand) if cand else abs(x1 - x0)
                o = {"t": "arco", "c": T((cx, cy)), "r": _r(r * k_len), "ini": _r(a0 % 360), "barrido": _r(ba)}
        elif t in (5, 21):
            o = {"t": "polilinea", "v": self.vertices(h, T, k_len), "cerrada": bool(_f("IsPolyClosed", h, defecto=t == 5))}
            nh = _f("GetNumHoles", h, defecto=0) if t == 21 else 0
            if isinstance(nh, tuple):
                nh = [x for x in nh if isinstance(x, int) and not isinstance(x, bool)][-1:] or [0]
                nh = nh[0]
            if nh:
                hs = []
                for i in range(nh):
                    hh = _f("GetHole", h, i) or _f("GetHole", h, i + 1)
                    if isinstance(hh, tuple):
                        hh = hh[-1]
                    if hh and not isinstance(hh, (bool, int)):
                        hs.append(self.vertices(hh, T, k_len))
                if hs:
                    o["huecos"] = hs
        elif t == 10:
            p, ang, _flip = vs.GetTextOrientation(h)
            o = {"t": "texto", "p": T(p), "txt": (vs.GetText(h) or "").replace("\r", "\n"), "pt": _r(vs.GetTextSize(h, 0) / k_txt)}
            st = _f("GetTextStyle", h, 0, defecto=0) or 0
            if st & 1:
                o["negrita"] = True
            if st & 2:
                o["cursiva"] = True
            j = _f("GetTextJust", h, defecto=1)
            o["alin"] = {2: "centro", 3: "der"}.get(j, "izq")
            if abs(ang) > 1e-6:
                o["giro"] = _r(ang)
        elif t == 63 and _f("GetObjectVariableInt", h, 26, defecto=0) in (3, 4, 5):
            o = self.cota_curva(h, T, k_len, k_txt)
            if not o:
                return None
        elif t == 63:
            a, b = T(vs.GetSegPt1(h)), T(vs.GetSegPt2(h))
            o = {"t": "cota", "a": a, "b": b, "d": _r(vs.GetObjectVariableReal(h, 15) * k_len), "pt": _r((vs.GetObjectVariableReal(h, 40) or 6 * k_txt) / k_txt)}
            if abs(a[0] - b[0]) > 1e-6 and abs(a[1] - b[1]) > 1e-6:
                o["orient"] = "a"
            if not _f("GetObjectVariableBoolean", h, 6, defecto=True):
                s = _f("GetObjectVariableString", h, 9, defecto="")
                if s:
                    o["texto"] = s
        elif t == 11:
            hijos = []
            c = vs.FInGroup(h)
            while c:
                x = self.objeto(c, T, k_len, k_txt)
                if x:
                    hijos.append(x)
                c = vs.NextObj(c)
            o = {"t": "grupo", "objetos": hijos}
        elif t == 25:                                           # polígono 3D (curvas de nivel): entra plano y la cota queda en cz (o zs)
            n = _f("GetVertNum", h, defecto=0) or 0
            P = [q for q in (_f("GetPolyPt3D", h, i) for i in range(n)) if q and len(q) == 3]
            if len(P) < 2:
                return None
            Z = [int(round(q[2] * k_len)) for q in P]
            o = {"t": "polilinea", "v": [T((q[0], q[1])) for q in P], "cerrada": bool(_f("IsPolyClosed", h, defecto=False))}
            if o["cerrada"] and len(P) > 3 and math.hypot(P[0][0] - P[-1][0], P[0][1] - P[-1][1]) < 1e-6:
                o["v"].pop()
                Z.pop()
            if max(Z) - min(Z) < 1:
                if Z[0]:
                    o["cz"] = Z[0]
            else:
                o["zs"] = Z
        elif t == 9:                                            # punto 3D
            q = _f("GetLocus3D", h)
            if not q or len(q) != 3:
                return None
            o = {"t": "locus", "p": T((q[0], q[1]))}
            if int(round(q[2] * k_len)):
                o["cz"] = int(round(q[2] * k_len))
        elif t == 17:
            q = _f("GetLocPt", h) or vs.HCenter(h)
            o = {"t": "locus", "p": T(q)}
        elif t == 15:
            n = vs.GetSymName(h)
            self.simbolos_usados.add(n)
            o = {"t": "simbolo", "nombre": n, "p": T(vs.GetSymLoc(h))}
            g = _f("GetSymRot", h, defecto=0) or 0
            if abs(g) > 1e-6:
                o["giro"] = _r(g)
        else:
            self.aviso("objeto de tipo %d no leído" % t)
            return None
        self.cuenta["objetos"] += 1
        if t == 10:
            o["clase"] = vs.GetClass(h) or "None"
            self.clases_usadas.add(o["clase"])
            return o
        return self.atributos(h, o)

    def cota_curva(self, h, T, k_len, k_txt):
        """Cotas de radio (tipo 3), diámetro (4) y ángulo (5) → cotar / cotang."""
        tipo = vs.GetObjectVariableInt(h, 26)
        a, b = T(vs.GetSegPt1(h)), T(vs.GetSegPt2(h))
        sep = float(vs.GetObjectVariableReal(h, 15)) * k_len
        pt = _r((vs.GetObjectVariableReal(h, 40) or 6 * k_txt) / k_txt)
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < 1e-6:
            return None
        if tipo in (3, 4):
            g = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])) % 360
            c, r = (a, L) if tipo == 3 else ([_r((a[0] + b[0]) / 2), _r((a[1] + b[1]) / 2)], L / 2)
            q, w = vs.GetBBox(h)
            q, w = T(q), T(w)
            u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            lejos = max((x - c[0]) * u[0] + (y - c[1]) * u[1] for x in (q[0], w[0]) for y in (q[1], w[1]))
            o = {"t": "cotar", "c": c, "r": _r(r), "ang": _r(g), "ext": _r(max(0.0, lejos - r)) if sep > 1e-6 else 0, "pt": pt}
            if tipo == 4:
                o["diam"] = True
        else:
            r = abs(sep)
            try:
                g = float(str(vs.GetDimText(h)).replace("°", "").replace(",", ".").strip())
            except Exception:
                g = 0
            if not g or r < 1e-6 or abs(2 * r * math.sin(math.radians(g / 2)) - L) > 0.02 * L:
                self.aviso("cota de ángulo que no se ha podido leer")
                return None
            m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            f = r * math.cos(math.radians(g / 2))                 # negativo si pasa de 180°
            n = (-(b[1] - a[1]) / L, (b[0] - a[0]) / L)
            q, w = vs.GetBBox(h)
            q, w = T(q), T(w)
            caja = (min(q[0], w[0]), min(q[1], w[1]), max(q[0], w[0]), max(q[1], w[1]))
            ops = []
            for s, ini in ((1, a), (-1, b)):                      # el arco va en sentido antihorario: el centro, a la izquierda de su principio
                c = (m[0] + n[0] * f * s, m[1] + n[1] * f * s)
                i = math.degrees(math.atan2(ini[1] - c[1], ini[0] - c[0])) % 360
                arc = [(c[0] + r * math.cos(math.radians(i + g * k / 24)), c[1] + r * math.sin(math.radians(i + g * k / 24))) for k in range(25)]
                sobra = lambda l: abs(min(x for x, _ in l) - caja[0]) + abs(min(y for _, y in l) - caja[1]) + abs(max(x for x, _ in l) - caja[2]) + abs(max(y for _, y in l) - caja[3])
                ops.append((min(sobra(arc), sobra(arc + [c])), c, i))      # el arco bueno llena la caja de la cota (que a veces llega hasta el vértice)
            _, c, i = min(ops)
            o = {"t": "cotang", "c": [_r(c[0]), _r(c[1])], "r": _r(r), "ini": _r(i), "barrido": _r(g), "pt": pt}
        if not _f("GetObjectVariableBoolean", h, 6, defecto=True):
            s = _f("GetObjectVariableString", h, 9, defecto="")
            if s:
                o["texto"] = s
        return o

    def vertices(self, h, T, k_len):
        out = []
        for i in range(1, vs.GetVertNum(h) + 1):
            p, tipo, rr = vs.GetPolylineVertex(h, i)
            q = T(p)
            if tipo == 3:
                out.append([q[0], q[1], "arco", _r(rr * k_len) if rr else 0])
            elif tipo == 1:
                out.append([q[0], q[1], "bezier"])
            elif tipo == 2:
                out.append([q[0], q[1], "cubica"])
            else:
                out.append(q)
        return out

    def lista(self, primero, T, k_len=1.0, saltar=(), k_txt=1.0):
        out = []
        h = primero
        while h:
            if vs.GetTypeN(h) not in saltar:
                o = self.objeto(h, T, k_len, k_txt)
                if o:
                    o.setdefault("id", _nid())
                    out.append(o)
            h = vs.NextObj(h)
        return out


def exportar(ruta_json=None, nombre=None):
    L = Lector()
    ident = lambda p: [_r(p[0]), _r(p[1])]
    doc = {"formato": "arrova-dibujo", "version": 1, "nombre": nombre or vs.GetFName(), "plantilla": "arrova-2025",
           "capas": [], "hojas": [], "clases": {}, "simbolos": {}}
    disenio, hojas = [], []
    h = vs.FLayer()
    while h:
        tipo = vs.GetObjectVariableInt(h, 154)
        (disenio if tipo == 1 else hojas if tipo == 2 else []).append(h)
        h = vs.NextLayer(h)
    for c in disenio:
        n = vs.GetLName(c)
        if n.startswith("_") and not vs.FInLayer(c):
            continue
        vis = {0: 0, 2: 1, -1: 2}.get(_f("GetLVis", c, defecto=0), 0)
        esc = float(_f("GetLScale", c, defecto=1) or 1)
        doc["capas"].append({"id": _nid(), "n": n, "escala": _r(esc), "vis": vis,
                             "objetos": L.lista(vs.FInLayer(c), ident, k_txt=esc)})
    todas_cl = [vs.ClassList(i) for i in range(1, vs.ClassNum() + 1)]
    for s in hojas:
        n = vs.GetLName(s)
        vs.Layer(n)
        (x0, y0), (x1, y1) = vs.GetDrawingSizeRect()
        O = (min(x0, x1), min(y0, y1))
        H = {"id": _nid(), "n": n, "papel": [_r(abs(x1 - x0)), _r(abs(y0 - y1))], "objetos": [], "viewports": []}
        t = _f("GetObjectVariableString", s, 159, defecto="")
        if t:
            H["titulo"] = t
        HS = lambda p, O=O: [_r(p[0] - O[0]), _r(p[1] - O[1])]
        H["objetos"] = L.lista(vs.FInLayer(s), HS, saltar=(122,))
        o = vs.FInLayer(s)
        while o:
            if vs.GetTypeN(o) == 122:
                H["viewports"].append(viewport(L, o, O, disenio, todas_cl))
            o = vs.NextObj(o)
        doc["hojas"].append(H)
    # definiciones de los símbolos usados (en coordenadas del símbolo; punto de inserción en 0,0)
    pend = list(L.simbolos_usados)
    hechos = set()
    while pend:
        n = pend.pop()
        if n in hechos:
            continue
        hechos.add(n)
        d = vs.GetObject(n)
        if not d:
            L.aviso("símbolo «%s» sin definición" % n)
            continue
        og = vs.GetOrigin()          # dentro de la definición, las coordenadas van desplazadas por el origen de usuario
        objs = L.lista(vs.FInSymDef(d), lambda p, og=og: [_r(p[0] + og[0]), _r(p[1] + og[1])])
        opc = _f("GetSymbolOptionsN", n)
        doc["simbolos"][n] = {"objetos": objs, "pagina": _es_pagina(opc)}
        for x in L.simbolos_usados - hechos:
            pend.append(x)
    doc["_clases_usadas"] = sorted(L.clases_usadas)
    res = {"cuenta": dict(L.cuenta, capas=len(doc["capas"]), hojas=len(doc["hojas"]), simbolos=len(doc["simbolos"])),
           "avisos": ["%s (%d)" % (k, v) for k, v in L.avisos.items()]}
    if ruta_json:
        with open(ruta_json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False)
    res["doc"] = None if ruta_json else doc
    return res


def _es_pagina(opc):
    # GetSymbolOptionsN → (insertMode, breakMode, units, ...): units 1 = page-based (se comprueba con un símbolo de página)
    try:
        return int(opc[2]) == 1
    except Exception:
        return False


def _vis(x):
    if isinstance(x, tuple):
        x = [y for y in x if isinstance(y, int) and not isinstance(y, bool)][-1:] or [0]
        return x[0]
    return x


def _desgira(o, g):
    """Quita a un objeto un giro de g grados alrededor del origen."""
    cg, sg = math.cos(math.radians(g)), math.sin(math.radians(g))
    q = lambda p: [_r(p[0] * cg + p[1] * sg), _r(-p[0] * sg + p[1] * cg)] + list(p[2:])
    t = o.get("t")
    if t == "rect":
        a, b = o["a"], o["b"]
        c = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0]
        n = q(c)
        for k in ("a", "b"):
            o[k] = [_r(o[k][0] + n[0] - c[0]), _r(o[k][1] + n[1] - c[1])]
    else:
        for k in ("a", "b", "c", "p", "q"):
            if isinstance(o.get(k), list):
                o[k] = q(o[k])
    for k in ("v", "pts"):
        if o.get(k):
            o[k] = [q(p) for p in o[k]]
    if o.get("huecos"):
        o["huecos"] = [[q(p) for p in h] for h in o["huecos"]]
    if t in ("rect", "ovalo", "texto", "simbolo"):
        x = _r(((o.get("giro") or 0) - g) % 360)
        if x and x != 360:
            o["giro"] = x
        else:
            o.pop("giro", None)
    if t in ("arco", "cotang"):
        o["ini"] = _r((o["ini"] - g) % 360)
    if t == "cotar":
        o["ang"] = _r((o["ang"] - g) % 360)
    if t == "cota" and o.get("orient") == "a" and (abs(o["a"][0] - o["b"][0]) < 0.01 or abs(o["a"][1] - o["b"][1]) < 0.01):
        del o["orient"]
    for x in o.get("objetos") or []:
        _desgira(x, g)


def viewport(L, vp, O, disenio, todas_cl):
    e = float(vs.GetObjectVariableReal(vp, 1003)) or 1.0
    (x0, y0), (x1, y1) = vs.GetBBox(vp)
    centro = [_r((x0 + x1) / 2.0 - O[0]), _r((y0 + y1) / 2.0 - O[1])]
    off = (vs.GetObjectVariableReal(vp, 1024) * e, vs.GetObjectVariableReal(vp, 1025) * e)
    c = vs.GetVPCropObject(vp)
    if c:
        (a, b), (cc, dd) = vs.GetBBox(c)
    else:
        a, b, cc, dd = x0, y0, x1, y1
        L.aviso("viewport sin recorte")
    C = ((a + cc) / 2.0, (b + dd) / 2.0)
    Mc = (C[0] - off[0], C[1] - off[1])
    W, Hh = (abs(x1 - x0) * e, abs(y0 - y1) * e)
    v = {"id": _nid(), "n": (vs.GetName(vp) or "").replace("arv_vp_", "") or "Viewport", "escala": _r(e), "centro": centro,
         "recorte": [[_r(Mc[0] - W / 2), _r(Mc[1] - Hh / 2)], [_r(Mc[0] + W / 2), _r(Mc[1] - Hh / 2)], [_r(Mc[0] + W / 2), _r(Mc[1] + Hh / 2)], [_r(Mc[0] - W / 2), _r(Mc[1] + Hh / 2)]],
         "capas": [vs.GetLName(d) for d in disenio if _vis(_f("GetVPLayerVisibility", vp, d, defecto=-1)) == 0], "anotaciones": []}
    vis = [(vs.GetLName(d), _vis(_f("GetVPLayerVisibility", vp, d, defecto=-1))) for d in disenio]
    v["capas"] = [n for n, x in vis if x != -1]
    if any(x == 2 for _, x in vis):
        v["capasGris"] = [n for n, x in vis if x == 2]
    g = float(_f("GetObjectVariableReal", vp, 1026, defecto=0.0) or 0.0)
    if abs(g) > 1e-6:
        v["giro"] = _r(g)
    if c:
        # el recorte vive en el espacio ampliado, sin girar: vértices → modelo. Si es un rectángulo, basta la caja (ya puesta)
        tc = vs.GetTypeN(c)
        P = None
        if tc in (5, 21) and vs.GetVertNum(c) > 2:
            P = []
            for i in range(1, vs.GetVertNum(c) + 1):
                q, tipo, rr = vs.GetPolylineVertex(c, i) if tc == 21 else (vs.GetPolyPt(c, i), 0, 0)
                P.append([_r(q[0] - off[0]), _r(q[1] - off[1])])
                if tipo not in (0, None):
                    L.aviso("viewport con recorte curvo: se pasa con sus vértices")
        elif tc in (4, 6):
            t = [math.radians(5 * i) for i in range(72)]
            P = [[_r(Mc[0] + abs(cc - a) / 2 * math.cos(x)), _r(Mc[1] + abs(b - dd) / 2 * math.sin(x))] for x in t]
        elif abs(g) > 1e-6:
            P = [[_r(a - off[0]), _r(dd - off[1])], [_r(cc - off[0]), _r(dd - off[1])], [_r(cc - off[0]), _r(b - off[1])], [_r(a - off[0]), _r(b - off[1])]]
        if P:
            v["recorte"] = P
    cv = {}
    for cl in todas_cl:
        x = _vis(_f("GetVPClassVisibility", vp, cl, defecto=0))
        if x == -1:
            cv[cl] = False
        elif x == 2:
            cv[cl] = "gris"
    if cv:
        v["clases"] = cv
    av = {}
    for k, sel in (("grosor", 1008), ("tipo", 1010), ("trama", 1011), ("texto", 1012)):
        x = _f("GetObjectVariableReal", vp, sel, defecto=1.0) or 1.0
        if abs(x - 1.0) > 1e-6:
            av[k] = _r(x)
    if av:
        v["avanzado"] = av
    g = vs.GetVPGroup(vp, 2)
    if g:
        TA = lambda p, off=off: [_r(p[0] - off[0]), _r(p[1] - off[1])]
        v["anotaciones"] = L.lista(vs.FInGroup(g), TA, saltar=(76,), k_txt=e)
    if v.get("giro"):
        # en Vectorworks el giro del viewport ya va puesto en su recorte y sus anotaciones; en la app se guardan sin girar
        gi, P = v["giro"], v["recorte"]
        cg, sg = math.cos(math.radians(gi)), math.sin(math.radians(gi))
        P = [[p[0] * cg + p[1] * sg, -p[0] * sg + p[1] * cg] for p in P]
        M = [(min(p[i] for p in P) + max(p[i] for p in P)) / 2.0 for i in (0, 1)]
        v["recorte"] = [[_r(p[0]), _r(p[1])] for p in P]
        v["centro"] = [_r(centro[0] + (M[0] * cg - M[1] * sg - Mc[0]) / e), _r(centro[1] + (M[0] * sg + M[1] * cg - Mc[1]) / e)]
        for o in v["anotaciones"]:
            _desgira(o, gi)
    return v
