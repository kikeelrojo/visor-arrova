"use strict";
/* dwg.js · Export DWG: escribe un .dwg de AutoCAD directamente del dibujo, en el navegador (biblioteca acad-ts, MIT, ../lib/acad).
   Espacio modelo: las capas de diseño en mm reales; las que caen en el mismo sitio (una planta sobre otra) van una al lado de otra.
   Una capa de AutoCAD por clase, con su color, su grosor y su tipo de línea. Las tramas son tramas; los textos, textos; los arcos, arcos.
   Una presentación por capa de hoja, a su tamaño, con sus viewports a escala, sus anotaciones y sus textos. */
const DWG = (() => {
  const SIN = o => o.estudio || o._oculto || o.t === "imagen" || o.t === "locus";
  const GR = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  const grosor = mm => { const x = Math.max(0.05, +mm || 0.05) * 100; return GR.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a); };
  const limpio = n => String(n || "0").replace(/[<>\/\\":;?*|=,`]/g, "-").slice(0, 200) || "0";
  const negro = c => !c || (c[0] < 12 && c[1] < 12 && c[2] < 12), blanco = c => c && c[0] > 250 && c[1] > 250 && c[2] > 250;

  function exportar(doc, A, op) {
    op = op || {};
    const cad = new A.CadDocument(); if (!cad.layouts) cad.updateCollections(true, true);
    if (doc.hojas && doc.hojas.length) cad.paperSpace.layout.name = limpio(doc.hojas[0].n);
    for (const b of [cad.modelSpace, cad.paperSpace]) if (!cad.layouts.containsKey(b.layout.name)) cad.layouts.add(b.layout);
    cad.header.version = A.ACadVersion.AC1027;
    cad.header.insUnits = A.UnitsType.Millimeters; cad.header.measurementUnits = A.MeasurementUnits.Metric; cad.header.lineTypeScale = 1;
    cad.header.paperSpaceLineTypeScaling = A.SpaceLineTypeScaling.Normal; cad.header.displayLineWeight = true;
    const XY = (p, dx) => new A.XY(p[0] + (dx || 0), p[1]), XYZ = (p, dx, z) => new A.XYZ(p[0] + (dx || 0), p[1], z || 0);
    const color = c => negro(c) ? new A.Color(7) : new A.Color(Math.round(c[0]), Math.round(c[1]), Math.round(c[2]));
    const cuenta = {capas: 0, objetos: 0, hojas: 0, viewports: 0, tramas: 0, textos: 0};

    /* ---- tablas: capas (clases), tipos de línea y estilos de texto */
    const tipos = new Map(), capas = new Map(), estilos = new Map();
    const tipoLinea = nombre => {
      const g = guionesDe(nombre); if (!g || g === "sin") return null;
      if (tipos.has(nombre)) return tipos.get(nombre);
      const l = new A.LineType(limpio(nombre)); l.description = limpio(nombre);
      (g.length % 2 ? g.concat(g) : g).forEach((x, i) => { const s = new A.LineTypeSegment(); s.length = (i % 2 ? -1 : 1) * Math.max(x, 1e-4); if (!(i % 2) && x < 0.02) s.length = 0; l.addSegment(s); });   // un guion mínimo es un punto
      cad.lineTypes.add(l); tipos.set(nombre, l); return l;
    };
    const capa = clase => {
      const n = limpio(clase || "l-0.05"); if (capas.has(n)) return capas.get(n);
      const c = defClase(clase || "l-0.05"), l = new A.Layer(n); l.color = color(c.pluma); l.lineWeight = grosor(c.lw);
      const t = tipoLinea(c.linea); if (t) l.lineType = t;
      if (op.oculta && op.oculta(clase)) l.isOn = false;
      cad.layers.add(l); capas.set(n, {l, c}); cuenta.capas++; return capas.get(n);
    };
    const estilo = (negrita, cursiva) => {
      const k = "Helvetica" + (negrita ? " Bold" : "") + (cursiva ? " Italic" : ""); if (estilos.has(k)) return estilos.get(k);
      const s = new A.TextStyle(k); s.filename = "arial" + (negrita ? cursiva ? "bi" : "bd" : cursiva ? "i" : "") + ".ttf"; s.trueType = (cursiva ? 0x1000000 : 0) | (negrita ? 0x2000000 : 0);
cad.textStyles.add(s);
      try { const ap = [...cad.appIds].find(x => x.name === "ACAD") || cad.appIds.add(new A.AppId("ACAD")); s.extendedData.addByAppId([...cad.appIds].find(x => x.name === "ACAD") || ap, new A.ExtendedData([new A.ExtendedDataString("Arial"), new A.ExtendedDataInteger32(s.trueType | 34)])); } catch (x) { console.warn(x); }
      estilos.set(k, s); return s;
    };

    /* ---- lo que va a un espacio (modelo o una hoja): objetos con su capa y solo los atributos que no son los de la clase */
    function espacio(destino, dx, e) {
      const mete = (x, clase, a) => {
        const {l, c} = capa(clase); x.layer = l; a = a || {};
        if (a.col && !(negro(a.col) && negro(c.pluma)) && String(a.col) !== String(c.pluma)) x.color = color(a.col);
        if (a.lw !== undefined && grosor(a.lw) !== grosor(c.lw)) x.lineWeight = grosor(a.lw);
        if (a.linea !== undefined && (a.linea || null) !== (c.linea || null)) x.lineType = tipoLinea(a.linea) || A.LineType.continuous;
        if (a.tl) x.lineTypeScale = e;
        destino.entities.add(x); cuenta.objetos++; return x;
      };
      const poli = (v, cerrada) => { const p = new A.LwPolyline(); p.vertices = v.map(q => { const w = new A.LwPolylineVertex(XY(q, dx)); w.bulge = q[2] || 0; return w; }); p.isClosed = !!cerrada; return p; };
      // recorrido de un objeto → vértices [x, y, bulge]
      const vertices = rec => {
        const v = [], pon = (q, b) => { const u = v[v.length - 1]; if (u && Math.hypot(u[0] - q[0], u[1] - q[1]) < 1e-6) { if (b) u[2] = b; } else v.push([q[0], q[1], b || 0]); };
        for (const t of rec.T) {
          if (t.l) { pon(t.l[0]); pon(t.l[1]); }
          else if (t.a) { const {c, r, a0, ba} = t.a, P = g => [c[0] + r * Math.cos(rad(g)), c[1] + r * Math.sin(rad(g))], n = Math.abs(ba) > 180 ? 2 : 1; for (let i = 0; i < n; i++) { pon(P(a0 + ba * i / n), Math.tan(rad(ba / n) / 4)); pon(P(a0 + ba * (i + 1) / n)); } }
          else if (t.b) for (const q of ptsBez(t.b, 16)) pon(q);
          else if (t.e) for (const q of ptsOvalo(t.e, 72)) pon(q);
        }
        if (rec.cerrado && v.length > 2 && Math.hypot(v[0][0] - v[v.length - 1][0], v[0][1] - v[v.length - 1][1]) < 1e-6) v.pop();
        return v;
      };
      const camino = v => { const g = new A.HatchBoundaryPathPolyline(); g.isClosed = true; g.vertices = v.map(q => new A.XYZ(q[0] + dx, q[1], q[2] || 0)); const c = new A.HatchBoundaryPath([g]); c.flags = A.BoundaryPathFlags.Polyline | A.BoundaryPathFlags.External; return c; };
      // trama: las mismas líneas que en la app (ángulo, origen, paso y guion de cada nivel), centradas en la caja del objeto
      const trama = (anillos, nombre, caja, clase) => {
        const t = BIB.tramas[nombre] || ((D.recursos || {}).tramas || {})[nombre]; if (!t || !anillos.length) return;
        const f = t.unidad === "mundo" ? 1 : e, C = [(caja[0] + caja[2]) / 2 + dx, (caja[1] + caja[3]) / 2], pat = new A.HatchPattern(limpio(nombre)); let col = null;
        pat.description = nombre;
        for (const nv of t.niveles) {
          const esp = nv.esp * f; if (!(esp > 0)) continue; const a = rad(nv.ang), u = [Math.cos(a), Math.sin(a)], n = [-u[1], u[0]], l = new A.HatchPatternLine();
          l.angle = a; l.basePoint = new A.XY(C[0] + nv.o[0] * f, C[1] + nv.o[1] * f); l.offset = new A.XY(n[0] * esp + u[0] * (nv.desfase || 0) * f, n[1] * esp + u[1] * (nv.desfase || 0) * f);
          l.dashLengths = nv.periodo ? [Math.max(nv.guion, 0) * f, -(nv.periodo - Math.max(nv.guion, 0)) * f] : []; pat.lines.push(l); if (nv.color && nv.color.length) col = nv.color;
        }
        if (!pat.lines.length) return;
        const h = new A.Hatch(); h.isSolid = false; h.patternScale = 1; h.pattern = pat; h.patternType = A.HatchPatternType.Custom; h.style = A.HatchStyleType.Normal; h.paths = anillos.map(camino); h.seedPoints = [new A.XY(anillos[0][0][0] + dx, anillos[0][0][1])];
        mete(h, clase, {col: col || [0, 0, 0], lw: 0.05}); cuenta.tramas++;
      };
      // un relleno blanco solo tapa: en AutoCAD sería una mancha sobre el fondo oscuro, y no se pone
      const macizo = (anillos, c, clase) => { if (blanco(c) || !anillos.length) return; const h = new A.Hatch(); h.isSolid = true; h.patternScale = 1; h.pattern = A.HatchPattern.solid; h.patternType = A.HatchPatternType.PreDefined; h.paths = anillos.map(camino); h.seedPoints = [new A.XY(anillos[0][0][0] + dx, anillos[0][0][1])]; mete(h, clase, {col: c}); cuenta.tramas++; };
      const texto = (p, txt, hPapel, negrita, alin, giro, col, clase, cursiva) => {
        if (!txt) return; const t = new A.TextEntity(String(txt)); t.style = estilo(negrita, cursiva); t.height = hPapel * e * 0.716; t.rotation = rad(giro || 0); t.insertPoint = XYZ(p, dx);
        if (alin === "centro" || alin === "der") { t.horizontalAlignment = alin === "centro" ? A.TextHorizontalAlignment.Center : A.TextHorizontalAlignment.Right; t.alignmentPoint = XYZ(p, dx); const w = String(txt).length * t.height * 0.75 * (alin === "centro" ? 0.5 : 1); t.insertPoint = XYZ([p[0] - w * Math.cos(t.rotation), p[1] - w * Math.sin(t.rotation)], dx); }
        mete(t, clase, {col}); cuenta.textos++;
      };
      // lienzo para lo que la app compone al pintar (muros con sus capas, materiales): los mismos trazos, pero como objetos
      const lienzo = clase => {
        let cam = [], act = null, recorte = null; const pila = [], nuevo = p => { act = [[p[0], p[1]]]; act.c = false; cam.push(act); }, fin = () => { cam = []; act = null; };
        const anillos = () => cam.filter(c => c.length > 2).map(c => { const v = c.slice(), a = v[0], b = v[v.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) v.pop(); return v; });
        const dentroR = p => { let d = false; for (const r of recorte) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) d = !d; } return d; };
        const trozos = (a, b) => {
          if (!recorte) return [[a, b]]; const ts = [0, 1], d = [b[0] - a[0], b[1] - a[1]];
          for (const r of recorte) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const p = r[j], q = [r[i][0] - p[0], r[i][1] - p[1]], k = d[0] * q[1] - d[1] * q[0]; if (Math.abs(k) < 1e-9) continue; const t = ((p[0] - a[0]) * q[1] - (p[1] - a[1]) * q[0]) / k, s = ((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / k; if (t > 0 && t < 1 && s >= -1e-9 && s <= 1 + 1e-9) ts.push(t); }
          ts.sort((x, y) => x - y); const P = t => [a[0] + d[0] * t, a[1] + d[1] * t], out = []; let u = null;
          for (let i = 1; i < ts.length; i++) { if (ts[i] - ts[i - 1] < 1e-9) continue; const si = dentroR(P((ts[i] + ts[i - 1]) / 2)); if (si && u === null) u = ts[i - 1]; if (!si && u !== null) { out.push([P(u), P(ts[i - 1])]); u = null; } }
          if (u !== null) out.push([P(u), P(1)]); return out.filter(s => Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]) > 0.01);
        };
        return {
          moveTo(p) { nuevo(p); }, lineTo(p) { if (!act) nuevo(p); else act.push([p[0], p[1]]); }, close() { if (act) act.c = true; },
          bez(a, b, c) { const p = act[act.length - 1]; for (const q of ptsBez([p, a, b, c], 16).slice(1)) act.push([q[0], q[1]]); },
          stroke(w, dash, col) {
            for (const c of cam) {
              if (recorte || c.length === 2) { const v = c.c ? c.concat([c[0]]) : c; for (let i = 0; i + 1 < v.length; i++) for (const [a, b] of trozos(v[i], v[i + 1])) { const l = new A.Line(); l.startPoint = XYZ(a, dx); l.endPoint = XYZ(b, dx); mete(l, clase, {col, lw: w / e, tl: !!dash}); } }
              else if (c.length > 2) { const [v] = [c.slice()]; const a = v[0], b = v[v.length - 1]; let cer = c.c; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) { v.pop(); cer = true; } mete(poli(v, cer), clase, {col, lw: w / e, tl: !!dash}); }
            } fin();
          },
          fillSolid(c) { macizo(anillos(), c, clase); fin(); }, trama(n, caja) { trama(anillos(), n, caja, clase); fin(); },
          discard: fin, clip() { recorte = anillos(); fin(); }, save() { pila.push(recorte); }, restore() { recorte = pila.pop() || null; fin(); },
          texto(p, txt, h, negrita, alin, giro, col, sup, cursiva) { texto(p, txt + (sup ? sup.replace(/\d/g, d => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]) : ""), h / e, negrita, alin, giro, col, clase, cursiva); }
        };
      };
      const id = p => p;
      /* ---- lo que queda tapado por un relleno blanco que va encima no se escribe (la app lo tapa; en AutoCAD no se pone mancha) */
      const tapaDe = o => {
        if (!["rect", "polilinea", "circulo", "ovalo"].includes(o.t) || o.material || o.acabado) return null; const r = atrib(o).relleno; if (!r || !r.color) return null;
        const rec = recorrido(o); if (!rec.cerrado) return null; const v = puntosRec(rec); if (v.length < 3) return null;
        return {v, b: cajaPts(v), huecos: (o.huecos || []).map(h => puntosRec(recorrido({t: "polilinea", v: h, cerrada: true})))};
      };
      const puntosRec = rec => { const v = []; for (const t of rec.T) for (const q of t.l ? t.l : t.a ? ptsArco(t.a.c, t.a.r, t.a.a0, t.a.ba, Math.max(8, Math.ceil(Math.abs(t.a.ba) / 6))) : t.b ? ptsBez(t.b, 16) : ptsOvalo(t.e, 72)) { const u = v[v.length - 1]; if (!u || Math.hypot(u[0] - q[0], u[1] - q[1]) > 1e-6) v.push([q[0], q[1]]); } return v; };
      const enPoli = (p, v) => { let d = false; for (let i = 0, j = v.length - 1; i < v.length; j = i++) { const a = v[i], b = v[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) d = !d; } return d; };
      const tapado = (p, T) => T.some(c => p[0] > c.b[0] && p[0] < c.b[2] && p[1] > c.b[1] && p[1] < c.b[3] && enPoli(p, c.v) && !c.huecos.some(h => enPoli(p, h)) && !c.v.some((q, i) => distSeg(p, q, c.v[(i + 1) % c.v.length]) < 0.5));
      // trozos vistos de un camino: null si se ve entero
      const vistos = (v, T) => {
        const out = []; let act = null, falta = false;
        for (let i = 0; i + 1 < v.length; i++) {
          const a = v[i], b = v[i + 1], d = [b[0] - a[0], b[1] - a[1]], ts = [0, 1];
          for (const c of T) for (const r of [c.v].concat(c.huecos)) for (let m = 0, j = r.length - 1; m < r.length; j = m++) { const p = r[j], q = [r[m][0] - p[0], r[m][1] - p[1]], k = d[0] * q[1] - d[1] * q[0]; if (Math.abs(k) < 1e-9) continue; const t = ((p[0] - a[0]) * q[1] - (p[1] - a[1]) * q[0]) / k, s = ((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / k; if (t > 1e-6 && t < 1 - 1e-6 && s >= -1e-9 && s <= 1 + 1e-9) ts.push(t); }
          ts.sort((x, y) => x - y); const P = t => [a[0] + d[0] * t, a[1] + d[1] * t];
          for (let m = 1; m < ts.length; m++) { if (ts[m] - ts[m - 1] < 1e-9) continue; if (tapado(P((ts[m] + ts[m - 1]) / 2), T)) { falta = true; act = null; } else { if (!act) { act = [P(ts[m - 1])]; out.push(act); } act.push(P(ts[m])); } }
        }
        return falta ? out.filter(x => x.length > 1 && x.reduce((t, q, i) => i ? t + dist(q, x[i - 1]) : 0, 0) > 0.5) : null;
      };
      const plana = l => l.flatMap(o => SIN(o) ? [] : o.t === "grupo" ? plana(o.objetos) : o.t === "simbolo" ? plana(expandeSimbolo(o, e)) : o.t === "escalera" ? plana(expandeEscalera(o, e)) : FORMAS.includes(o.t) ? plana(expandeForma(o, e)) : o.t === "tabla" ? plana(expandeTabla(o, e)) : ANOTX.includes(o.t) ? plana(expandeAnot(o, e)) : [o]);
      function objeto(o, op2, T) {
        if (SIN(o) || (op2.fuera && op2.fuera(o))) return; escalaPintado = e;
        if (T && T.length) {
          if (o.t === "texto") { if (tapado(o.p, T)) return; }
          else if (["linea", "rect", "polilinea", "circulo", "arco", "ovalo"].includes(o.t)) {
            const rec = recorrido(o), v = puntosRec(rec), z = v.length > 1 && vistos(rec.cerrado && dist(v[0], v[v.length - 1]) > 1e-6 ? v.concat([v[0]]) : v, T);
            if (z) {
              if (!z.length) return; const at = atrib(o); if (guionesDe(at.linea) === "sin") return;
              // la trama que sigue asomando se deja entera; el contorno, solo lo que se ve
              if (rec.cerrado && at.relleno && at.relleno.trama && !(o.material || o.acabado)) trama([vertices(rec)], at.relleno.trama, cajaObj(o), o.clase);
              for (const q of z) mete(poli(q.filter((p, i) => !i || i === q.length - 1 || Math.abs((p[0] - q[i - 1][0]) * (q[i + 1][1] - p[1]) - (p[1] - q[i - 1][1]) * (q[i + 1][0] - p[0])) > 1e-6), false), o.clase, {col: at.pluma, lw: at.lw, linea: at.linea, tl: !!guionesDe(at.linea)}); return;
            }
          }
        }
        if (o.t === "muro") return;
        const at = atrib(o), a = {col: at.pluma, lw: at.lw, linea: at.linea, tl: !!guionesDe(at.linea)}, sin = guionesDe(at.linea) === "sin";
        if (["linea", "rect", "polilinea", "circulo", "arco", "ovalo"].includes(o.t) && !(o.material || o.acabado)) {
          const rec = recorrido(o);
          if (rec.cerrado && at.relleno) {
            const an = [vertices(rec)].concat((o.huecos || []).map(h => vertices(recorrido({t: "polilinea", v: h, cerrada: true})))).filter(v => v.length > 1);
            if (at.relleno.trama) trama(an, at.relleno.trama, cajaObj(o), o.clase); else if (at.relleno.color) macizo(an, at.relleno.patron ? mezcla(at.relleno.color, 0.5) : at.relleno.color, o.clase);
          }
          if (sin) return;
          if (o.t === "linea") { if (dist(o.a, o.b) < 1e-6) return; const l = new A.Line(); l.startPoint = XYZ(o.a, dx); l.endPoint = XYZ(o.b, dx); mete(l, o.clase, a); return; }
          if (o.t === "circulo" || o.t === "arco" && Math.abs(o.barrido) >= 360) { const c = new A.Circle(); c.center = XYZ(o.c, dx); c.radius = o.r; mete(c, o.clase, a); return; }
          if (o.t === "arco") { const c = new A.Arc(); c.center = XYZ(o.c, dx); c.radius = o.r; const i = o.barrido < 0 ? o.ini + o.barrido : o.ini; c.startAngle = rad(((i % 360) + 360) % 360); c.endAngle = rad((((i + Math.abs(o.barrido)) % 360) + 360) % 360); mete(c, o.clase, a); return; }
          const v = vertices(rec); if (v.length > 1) mete(poli(v, rec.cerrado), o.clase, a);
          for (const h of o.huecos || []) { const w = vertices(recorrido({t: "polilinea", v: h, cerrada: true})); if (w.length > 1) mete(poli(w, true), o.clase, a); }
          return;
        }
        pintaObj(lienzo(o.clase), o, id, e, e, {sinEstudio: true});
      }
      return {lista(l, op2) {
        op2 = op2 || {}; escalaPintado = e;
        const muros = l.filter(o => o.t === "muro" && !SIN(o)), clases = [...new Set(muros.map(o => o.clase))];
        // los muros de todas las clases se calculan juntos (uniones) y salen en la capa de la suya
        for (const c of clases) if (!(op2.fuera && op2.fuera({clase: c}))) pintaMuros(lienzo(c), muros, id, e, e, w => w.clase === c ? {} : {oculto: true});
        const P = plana(l), tapas = P.map(tapaDe), cajas = P.map(o => { try { return cajaObj(o); } catch (x) { return null; } });
        P.forEach((o, i) => { const b = cajas[i]; objeto(o, op2, b ? tapas.filter((c, j) => c && j > i && c.b[0] < b[2] + 1 && c.b[2] > b[0] - 1 && c.b[1] < b[3] + 1 && c.b[3] > b[1] - 1) : []); });
      }};
    }

    const antes = D, fac = FAC; D = doc; FAC = facVP(null);
    try {
      /* ---- espacio modelo: las capas que se ven juntas en un viewport se quedan juntas; las que se pisan, una al lado de otra */
      const lista = (doc.capas || []).filter(c => c.vis !== false && c.vis !== 2 || (doc.hojas || []).some(h => (h.viewports || []).some(v => (v.capas || []).includes(c.n))));
      const grupo = new Map(lista.map(c => [c, c])), raiz = c => { while (grupo.get(c) !== c) c = grupo.get(c); return c; };
      const vps = (doc.hojas || []).flatMap(h => h.viewports || []), deVP = v => capasDeVP(v).filter(c => grupo.has(c));
      for (const v of vps) { const cs = deVP(v); for (const c of cs.slice(1)) grupo.set(raiz(c), raiz(cs[0])); }
      const cajaC = c => { escalaPintado = c.escala || 50; let b = null; for (const o of c.objetos) { if (SIN(o)) continue; const q = cajaObj(o); if (q && isFinite(q[0]) && isFinite(q[2])) b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q.slice(); } return b; };
      const grupos = [...new Set(lista.map(raiz))].map(r => { const cs = lista.filter(c => raiz(c) === r), bs = cs.map(cajaC).filter(Boolean); return {cs, caja: bs.length ? bs.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : null}; }).filter(g => g.caja);
      const puestos = [], desp = new Map(); let ext = null;
      for (const g of grupos) {
        let x = 0; const pisa = () => puestos.find(p => g.caja[0] + x < p[2] && g.caja[2] + x > p[0] && g.caja[1] < p[3] && g.caja[3] > p[1]);
        if (pisa()) { const der = Math.max(...puestos.map(p => p[2])), hueco = Math.max(1000, 0.15 * (g.caja[2] - g.caja[0])); x = Math.ceil((der + hueco - g.caja[0]) / 1000) * 1000; }
        const b = [g.caja[0] + x, g.caja[1], g.caja[2] + x, g.caja[3]]; puestos.push(b); for (const c of g.cs) desp.set(c, x);
        ext = ext ? [Math.min(ext[0], b[0]), Math.min(ext[1], b[1]), Math.max(ext[2], b[2]), Math.max(ext[3], b[3])] : b;
      }
      for (const c of lista) if (desp.has(c)) {
        // a la escala mayor a la que se ve en las hojas: así lleva las capas de los muros que se ven a 1:50 aunque la capa sea 1:100
        const e = Math.min(c.escala || 50, ...vps.filter(v => deVP(v).includes(c)).map(v => +v.escala || Infinity));
        espacio(cad.modelSpace, desp.get(c), e).lista(c.objetos);
      }
      if (ext) { cad.header.modelSpaceExtMin = new A.XYZ(ext[0], ext[1], 0); cad.header.modelSpaceExtMax = new A.XYZ(ext[2], ext[3], 0); }
      const vp0 = cad.vPorts && [...cad.vPorts][0];
      if (vp0 && ext) { vp0.center = new A.XY((ext[0] + ext[2]) / 2, (ext[1] + ext[3]) / 2); vp0.viewHeight = 1.1 * Math.max(ext[3] - ext[1], (ext[2] - ext[0]) / 1.8); }

      /* ---- presentaciones */
      const marcos = (doc.hojas || []).length ? new A.Layer("viewports") : null; if (marcos) { marcos.plotFlag = false; marcos.isOn = false; cad.layers.add(marcos); }
      (doc.hojas || []).forEach((h, i) => {
        const P = papelDe(h), nombre = limpio(h.n); let L, B;
        if (i === 0) { B = cad.paperSpace; L = B.layout; }
        else { L = new A.Layout(nombre); B = new A.BlockRecord("*Paper_Space" + (i - 1)); cad.blockRecords.add(B); L.associatedBlock = B; cad.layouts.add(L); }
        L.tabOrder = i + 1; L.paperWidth = P[0]; L.paperHeight = P[1]; L.paperUnits = A.PlotPaperUnits.Millimeters; L.minLimits = new A.XY(0, 0); L.maxLimits = new A.XY(P[0], P[1]); L.minExtents = new A.XYZ(0, 0, 0); L.maxExtents = new A.XYZ(P[0], P[1], 0);
        L.paperSize = "ISO_full_bleed_(" + P[0].toFixed(2) + "_x_" + P[1].toFixed(2) + "_MM)"; L.unprintableMargin = Object.assign(L.unprintableMargin || {}, {left: 0, right: 0, top: 0, bottom: 0});
        L.updatePaperViewport(); cuenta.hojas++;
        for (const v of h.viewports || []) {
          const tres = es3DVP(v), cs = tres ? [] : deVP(v).filter(c => desp.has(c)), g = geoVP(v);
          if (tres) {                                                  // vista 3D o sección: sus líneas, en la hoja
            const l = (LIN3D ? LIN3D(v) : (doc.lin3d || {})[v.id]) || [], F = cajaPts(recorteVP(v)), g0 = geoVP(Object.assign({}, v, {giro: 0})), R = v.giro ? M.girar(v.centro, v.giro) : null;
            FAC = facVP(null); espacio(B, 0, 1).lista(l.filter(o => { const c = cajaObj(o); return c[0] < F[2] && c[2] > F[0] && c[1] < F[3] && c[3] > F[1]; }).map(o => { const x = aPapel(o, g0.S, v.escala); return R ? transformar(x, R) : x; }));
          }
          if (cs.length) {
            const w = new A.Viewport(); const m = g.marco, C = [(m[0][0] + m[1][0]) / 2, (m[0][1] + m[1][1]) / 2], q = g.Minv(C), gr = rad(v.giro || 0), cx = q[0] + desp.get(cs[0]);
            w.center = new A.XYZ(C[0], C[1], 0); w.width = m[1][0] - m[0][0]; w.height = m[1][1] - m[0][1];
            w.viewCenter = new A.XY(cx * Math.cos(gr) - q[1] * Math.sin(gr), cx * Math.sin(gr) + q[1] * Math.cos(gr)); w.viewHeight = w.height * v.escala; w.twistAngle = gr; w.viewTarget = new A.XYZ(0, 0, 0); w.viewDirection = new A.XYZ(0, 0, 1); w.layer = marcos;
            w.status = A.ViewportStatusFlags.CurrentlyAlwaysEnabled | A.ViewportStatusFlags.LockZoom | A.ViewportStatusFlags.FastZoom;
            for (const [n, x] of capas) if (visClaseVP(v, n) === 2) w.frozenLayers.push(x.l);
            if (v.giro || !recorteRecto(v)) {                      // recorte con forma (o girado): polilínea de recorte
              const pl = new A.LwPolyline(); for (const p of g.pol) pl.vertices.push(new A.LwPolylineVertex(new A.XY(p[0], p[1]))); pl.isClosed = true; pl.layer = marcos; B.entities.add(pl);
              w.boundary = pl; w.status |= A.ViewportStatusFlags.NonRectangularClipping;
            }
            L.addViewport(w); cuenta.viewports++;
          }
          // anotaciones del viewport: en la hoja, en mm de papel
          const anotV = (v.anotaciones || []).concat(ejesDeVP(v)); if (anotV.length) { FAC = facVP(null); const g0 = v.giro ? geoVP(Object.assign({}, v, {giro: 0})) : g, R = v.giro ? M.girar(v.centro, v.giro) : null, mm = anotV.flatMap(o => ANOTX.includes(o.t) ? expandeAnot(o, v.escala) : [o]).map(o => { const x = aPapel(o, g0.S, v.escala); return R ? transformar(x, R) : x; }); espacio(B, 0, 1).lista(mm); }
          if (v.borde) espacio(B, 0, 1).lista([{t: "polilinea", clase: v.borde, cerrada: true, relleno: null, v: g.pol.map(p => p.slice())}]);
          if (v.rotulo) espacio(B, 0, 1).lista(rotuloVP(h, v));
        }
        espacio(B, 0, 1).lista(h.objetos || []);
      });
    } finally { D = antes; FAC = fac; }
    return {datos: A.DwgWriter.writeToBuffer(cad), cuenta, cad};
  }
  // un objeto dibujado en mm de modelo, a mm de papel (las anotaciones de un viewport)
  function aPapel(o, S, e) {
    const x = JSON.parse(JSON.stringify(o)), p = q => { const s = S(q); return [s[0], s[1], ...q.slice(2).map(z => typeof z === "number" ? z / e : z)]; };
    const r = y => { for (const k of ["a", "b", "c", "p"]) if (Array.isArray(y[k])) y[k] = p(y[k]); for (const k of ["v", "pts"]) if (Array.isArray(y[k])) y[k] = y[k].map(p); for (const k of ["r", "rx", "ry", "d", "w", "h"]) if (typeof y[k] === "number") y[k] /= e; if (y.t === "cota" && !y.texto) y._med = 1; if (y.objetos) y.objetos.forEach(r); if (y.huecos) y.huecos = y.huecos.map(h => h.map(p)); };
    // las cotas miden en el modelo: el texto se fija antes de pasar a papel
    const m = y => { if (y.t === "cota" && !y.texto) { const g = geoCota(y, y.a, y.b), t = textoMedida(g.med); y.texto = t.base + (t.sup ? "⁰¹²³⁴⁵⁶⁷⁸⁹"[t.sup] : ""); } if (y.objetos) y.objetos.forEach(m); };
    if (x.t === "cadena") { const g = {t: "grupo", objetos: x.pts.slice(1).map((q, i) => Object.assign({}, x, {t: "cota", a: x.pts[i], b: q, pts: undefined}))}; m(g); r(g); return g; }
    m(x); r(x); return x;
  }
  return {aPapel, exportar};
})();
if (typeof window !== "undefined") window.DWG = DWG;
