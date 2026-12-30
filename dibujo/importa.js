"use strict";
/* importa.js · Import DWG/DXF como en Vectorworks: unidades detectadas o elegidas, prefijo en el nombre, clases o capas de diseño, qué capas entran,
   bloques como símbolos, tramas, cotas y presentaciones como hojas. Lee con la biblioteca de AutoCAD (../lib/acad), de la R12 a la 2018.
   IMP.lee(datos, nombre, A) → cad · IMP.analiza(cad) → lo que enseña el diálogo · IMP.convierte(cad, opciones) → lo que se añade al dibujo */
const IMP = (() => {
  const UNI = {mm: ["Millimetres", 1], cm: ["Centimetres", 10], m: ["Metres", 1000], dm: ["Decimetres", 100], km: ["Kilometres", 1e6], in: ["Inches", 25.4], ft: ["Feet", 304.8]};
  const INS = {1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m", 7: "km", 14: "dm"};
  const clase = e => { const c = e.constructor; return c && c.name || ""; };
  // el nombre de la clase puede venir reducido en la biblioteca: se mira por el tipo de objeto que declara
  const tipoDe = e => String(e.objectName || "").toUpperCase();
  function lee(datos, nombre, A) {
    const u = new Uint8Array(datos), ext = nombre.toLowerCase().split(".").pop();
    const cab = String.fromCharCode(...u.slice(0, 6)); if (/^AC\d/.test(cab) || ext === "dwg") return new A.DwgReader(datos.slice ? datos.slice(0) : datos).read();
    return new A.DxfReader(u).read();
  }
  const ents = b => b ? [...b.entities] : [];
  const nomCapa = e => (e.layer && e.layer.name) || "0";
  const vac = l => !l.length;
  const med = l => l.slice().sort((a, b) => a - b)[Math.floor(l.length / 2)];

  /* ---- un punto cualquiera de cada objeto, para medir el dibujo */
  function puntos(e) {
    const L = [], p = q => { if (q && isFinite(q.x) && isFinite(q.y)) L.push([q.x, q.y]); };
    p(e.startPoint); p(e.endPoint); p(e.center); p(e.insertPoint); p(e.firstPoint); p(e.secondPoint); if (Array.isArray(e.vertices) && tipoDe(e) !== "MLINE") for (const v of e.vertices.slice(0, 400)) p(v.location || v); if (Array.isArray(e.controlPoints)) e.controlPoints.forEach(p);
    return L;
  }
  const NO_MEDIR = new Set(["XLINE", "RAY", "VIEWPORT"]);
  function analiza(cad) {
    const E = ents(cad.modelSpace), xs = [], ys = [], arcos = [], cuenta = new Map(), tipos = {};
    for (const e of E) {
      const t = tipoDe(e), n = nomCapa(e); tipos[t] = (tipos[t] || 0) + 1; cuenta.set(n, (cuenta.get(n) || 0) + 1); if (NO_MEDIR.has(t)) continue;
      for (const [x, y] of puntos(e)) { xs.push(x); ys.push(y); }
    }
    // hojas de puerta: arcos de unos 90° (también dentro de los bloques), que miden entre 0,6 y 1,1 m
    const mira = (l, k, prof) => { for (const e of l) { const t = tipoDe(e); if (t === "ARC") { const b = ((e.endAngle - e.startAngle) * 180 / Math.PI % 360 + 360) % 360; if (Math.abs(b - 90) < 4) arcos.push(e.radius * k); } else if (t === "INSERT" && prof < 4 && e.block) mira(ents(e.block), k * Math.abs(e.xScale || 1), prof + 1); } };
    mira(E, 1, 0);
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b); const q = (l, f) => l.length ? l[Math.min(l.length - 1, Math.max(0, Math.round(f * (l.length - 1))))] : 0;
    // sin contar lo que está perdido lejos (1 % de cada lado)
    const n = xs.length, f = n > 200 ? 0.01 : 0, caja = [q(xs, f), q(ys, f), q(xs, 1 - f), q(ys, 1 - f)], lado = Math.max(caja[2] - caja[0], caja[3] - caja[1]);
    const dice = INS[cad.header.insUnits] || null, hoja = arcos.length >= 2 ? med(arcos) : null; let u = null, por = "";
    if (hoja) { for (const k of dice ? [dice, "mm", "cm", "m", "in", "ft"] : ["mm", "cm", "m", "in", "ft"]) { const w = hoja * UNI[k][1]; if (w >= 550 && w <= 1300) { u = k; por = "door swings measure " + nfmt(r3(w / 1000)) + " m"; break; } } }
    if (!u) {
      const enM = k => lado * UNI[k][1] / 1000;
      if (dice && (!n || enM(dice) >= 1.5 && enM(dice) <= 20000)) { u = dice; por = "written in the file"; }
      else { u = lado < 1500 ? "m" : lado < 15000 && cad.header.measurementUnits === 1 && !dice ? "cm" : "mm"; if (cad.header.measurementUnits === 0 && !dice && lado > 100) u = "in"; if (u === "cm" && lado > 3000) u = "mm"; por = "from the size of the drawing"; }
    }
    if (dice && dice !== u) por += "; the file says " + UNI[dice][0].toLowerCase();
    const capas = [...cad.layers].map(l => ({n: l.name, objs: cuenta.get(l.name) || 0, vista: l.isOn !== false && !(l.flags & 1), col: rgb(l.color)}));
    for (const [n1, c] of cuenta) if (!capas.some(x => x.n === n1)) capas.push({n: n1, objs: c, vista: true, col: [0, 0, 0]});
    // capas que solo se usan dentro de los bloques
    const usa = new Set(), br = (l, prof) => { for (const e of l) { usa.add(nomCapa(e)); if (e.block && prof < 6 && !e._visto) br(ents(e.block), prof + 1); } }; br(E, 0); for (const c of capas) if (!c.objs && usa.has(c.n)) c.enBloque = true;
    const hojas = [...cad.layouts].filter(l => l.isPaperSpace !== false && l.name !== "Model" && l.associatedBlock).map(l => { const v = ents(l.associatedBlock), vp = v.filter(e => tipoDe(e) === "VIEWPORT"); return {n: l.name, l, vps: Math.max(0, vp.length - 1), objs: v.length - vp.length, orden: l.tabOrder || 0}; }).filter(h => h.vps || h.objs).sort((a, b) => a.orden - b.orden);
    return {u, por, dice, caja, lado, hoja, capas: capas.sort((a, b) => a.n.localeCompare(b.n, undefined, {numeric: true})), hojas, objetos: E.length, tipos, bloques: [...cad.blockRecords].filter(b => !/^\*|^_/.test(b.name)).length};
  }
  function rgb(c) { try { const v = [c.r, c.g, c.b]; if (v.some(x => !isFinite(x))) return [0, 0, 0]; if (c.index === 7 || (v[0] > 250 && v[1] > 250 && v[2] > 250)) return [0, 0, 0]; return v; } catch (e) { return [0, 0, 0]; } }
  function grosor(lw) { return lw > 0 ? Math.max(0.05, lw / 100) : 0.05; }
  // tipo de línea de AutoCAD → el de la biblioteca que más se parece
  function linea(lt) {
    if (!lt) return null; const s = (lt.segments || []).map(x => x.length), n = String(lt.name || ""); if (BIB.lineas[n]) return n; if (!s.length || /^(continuous|bylayer|byblock)$/i.test(n)) return null;
    const pl = s.filter(x => x > 0), mx = pl.length ? Math.max(...pl) : 0, per = s.reduce((a, x) => a + Math.abs(x), 0), pun = s.some(x => Math.abs(x) < per * 0.03 || (x >= 0 && x < mx * 0.25));
    if (!pl.length || mx < per * 0.12 && s.length <= 2) return "ISO-07 Dotted"; if (pun && mx > 0 && s.length > 2) return "ISO-10 Dashed Dotted"; const hueco = Math.max(...s.filter(x => x < 0).map(x => -x), 0);
    return mx > hueco * 1.6 ? "VW-02 Medium Dashed" : "VW-01 Short Dashed";
  }

  /* op: {u, prefijo, destino: "clases" | "capas", si: Set de capas que entran, escala, color: "archivo" | "negro", grosores, simbolos, cotas, hojas, centrar, bloquear, nombre, apagadas: "ocultas" | "no"} */
  function convierte(cad, op, an) {
    const f = UNI[op.u][1], pre = op.prefijo || "", e0 = op.escala, saltos = {}, clases = {}, simb = {}, tramas = {}, usadas = new Set(), ocultas = [], C = op.centrar ? (op.origen ? op.origen.map(x => x / f) : [Math.round((an.caja[0] + an.caja[2]) / 2 * f / 1000) * 1000 / f, Math.round((an.caja[1] + an.caja[3]) / 2 * f / 1000) * 1000 / f]) : [0, 0];
    const salta = t => { saltos[t] = (saltos[t] || 0) + 1; }, nomCl = n => pre + n;
    const infoC = new Map(an.capas.map(c => [c.n, c])), capaDwg = new Map([...cad.layers].map(l => [l.name, l]));
    const claseDe = n => { if (op.destino === "capas") return "l-0.05"; const k = nomCl(n); if (!usadas.has(k)) { usadas.add(k); const l = capaDwg.get(n); clases[k] = {lw: op.grosores && l ? grosor(l.lineWeight) : 0.05, linea: l ? linea(l.lineType) : null, pluma: op.color === "archivo" && l ? rgb(l.color) : [0, 0, 0], relleno: null, usa_graficos: true, editada: true}; if (infoC.get(n) && !infoC.get(n).vista) ocultas.push(k); } return k; };
    const cx = n => (n || 0) * f;
    // atributos propios (lo que no va «por capa»). En capas de diseño, lo de la capa pasa al objeto
    const atr = (o, e) => {
      const l = capaDwg.get(nomCapa(e)), porCapa = op.destino === "capas"; o.id = nid(); o.clase = claseDe(nomCapa(e));
      if (op.color === "archivo") { if (e.color && !e.color.isByLayer && !e.color.isByBlock) o.pluma = rgb(e.color); else if (porCapa && l) { const c = rgb(l.color); if (c.some(x => x)) o.pluma = c; } }
      if (op.grosores) { if (e.lineWeight > 0) o.lw = grosor(e.lineWeight); else if (porCapa && l && l.lineWeight > 0) o.lw = grosor(l.lineWeight); }
      const lt = e.lineType, nlt = lt && String(lt.name || "").toLowerCase(); if (lt && nlt !== "bylayer" && nlt !== "byblock") { const x = linea(lt), dc = clases[o.clase]; if (x !== ((dc && dc.linea) || null)) o.linea = x; } else if (porCapa && l) { const x = linea(l.lineType); if (x) o.linea = x; }
      return o;
    };
    const bulgeAVert = (A1, B, b, out) => {             // tramo con curvatura: vértice de control con «arco», que pasa exacto por los dos extremos
      const n = Math.abs(4 * Math.atan(b)) > 2.6 ? 3 : 1; const L = Math.hypot(B[0] - A1[0], B[1] - A1[1]); if (L < 1e-9) return;
      const th = 4 * Math.atan(b), nn = [-(B[1] - A1[1]) / L, (B[0] - A1[0]) / L], sc = (1 - b * b) / (2 * b), c = [(A1[0] + B[0]) / 2 + nn[0] * L / 2 * sc, (A1[1] + B[1]) / 2 + nn[1] * L / 2 * sc], r = Math.hypot(A1[0] - c[0], A1[1] - c[1]), a0 = Math.atan2(A1[1] - c[1], A1[0] - c[0]);
      for (let i = 0; i < n; i++) { const m = a0 + th * (i + 0.5) / n, d = r / Math.cos(th / n / 2); out.push([c[0] + d * Math.cos(m), c[1] + d * Math.sin(m), "arco", r]); if (i < n - 1) { const q = a0 + th * (i + 1) / n; out.push([c[0] + r * Math.cos(q), c[1] + r * Math.sin(q)]); } }
    };
    const arcoPts = (c, r, a0, a1, n) => Array.from({length: n + 1}, (_, i) => [c[0] + r * Math.cos(a0 + (a1 - a0) * i / n), c[1] + r * Math.sin(a0 + (a1 - a0) * i / n)]);
    const spline = s => {                                 // de Boor, con pesos
      const P = s.controlPoints.map((p, i) => { const w = (s.weights || [])[i] || 1; return [p.x * w, p.y * w, w]; }), k = s.degree || 3, U = s.knots || []; if (P.length < 2 || U.length < P.length + k + 1) { const fp = (s.fitPoints || []).map(p => [p.x, p.y]); return fp.length > 1 ? fp : P.map(p => [p[0] / p[2], p[1] / p[2]]); }
      const u0 = U[k], u1 = U[P.length], n = Math.min(400, Math.max(16, (P.length - k) * 10)), out = [];
      for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0) * i / n; let j = k; while (j < P.length - 1 && u >= U[j + 1]) j++; const d = []; for (let q = 0; q <= k; q++) d.push(P[j - k + q].slice()); for (let r = 1; r <= k; r++) for (let q = k; q >= r; q--) { const den = U[q + 1 + j - r] - U[q + j - k], a = den ? (u - U[q + j - k]) / den : 0; for (let z = 0; z < 3; z++) d[q][z] = (1 - a) * d[q - 1][z] + a * d[q][z]; } out.push([d[k][0] / d[k][2], d[k][1] / d[k][2]]); }
      return out;
    };
    const area2 = v => v.reduce((s, p, i) => { const q = v[(i + 1) % v.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
    const dentroP = (p, v) => { let d = false; for (let i = 0, j = v.length - 1; i < v.length; j = i++) if ((v[i][1] > p[1]) !== (v[j][1] > p[1]) && p[0] < (v[j][0] - v[i][0]) * (p[1] - v[i][1]) / (v[j][1] - v[i][1]) + v[i][0]) d = !d; return d; };
    const contorno = path => {
      const out = [], pon = q => { const u = out[out.length - 1]; if (!u || Math.hypot(u[0] - q[0], u[1] - q[1]) > 1e-7) out.push(q); };
      const tr = [];
      for (const g of path.edges || []) {
        if (Array.isArray(g.vertices)) { const v = g.vertices; v.forEach((q, i) => { const s = v[(i + 1) % v.length]; pon([q.x, q.y]); const b = q.z || 0; if (Math.abs(b) > 1e-9) { const L = Math.hypot(s.x - q.x, s.y - q.y); if (L < 1e-9) return; const th = 4 * Math.atan(b), nn = [-(s.y - q.y) / L, (s.x - q.x) / L], sc = (1 - b * b) / (2 * b), c = [(q.x + s.x) / 2 + nn[0] * L / 2 * sc, (q.y + s.y) / 2 + nn[1] * L / 2 * sc], r = Math.hypot(q.x - c[0], q.y - c[1]), a0 = Math.atan2(q.y - c[1], q.x - c[0]), n = Math.max(3, Math.ceil(Math.abs(th) / 0.13)); arcoPts(c, r, a0, a0 + th, n).slice(1).forEach(pon); } }); }
        else if (g.start && g.end) tr.push([[g.start.x, g.start.y], [g.end.x, g.end.y]]);
        else if (g.radius !== undefined && g.center) { let a0 = g.startAngle, a1 = g.endAngle; const cc = g.counterClockWise !== false; if (!cc) { a0 = -a0; a1 = -a1; } if (cc && a1 <= a0) a1 += 2 * Math.PI; if (!cc && a1 >= a0) a1 -= 2 * Math.PI; tr.push(arcoPts([g.center.x, g.center.y], g.radius, a0, a1, Math.max(4, Math.ceil(Math.abs(a1 - a0) / 0.13)))); }
        else if (g.majorAxisEndPoint && g.center) { const M1 = g.majorAxisEndPoint, rx = Math.hypot(M1.x, M1.y), ry = rx * (g.minorToMajorRatio || g.radiusRatio || 1), gi = Math.atan2(M1.y, M1.x), cc = g.isCounterclockwise !== false && g.counterClockWise !== false; let a0 = g.startAngle || 0, a1 = g.endAngle || 2 * Math.PI; if (!cc) { a0 = -a0; a1 = -a1; } if (cc && a1 <= a0) a1 += 2 * Math.PI; if (!cc && a1 >= a0) a1 -= 2 * Math.PI; tr.push(arcoPts([0, 0], 1, a0, a1, 36).map(q => [g.center.x + q[0] * rx * Math.cos(gi) - q[1] * ry * Math.sin(gi), g.center.y + q[0] * rx * Math.sin(gi) + q[1] * ry * Math.cos(gi)])); }
        else if (Array.isArray(g.controlPoints) && g.controlPoints.length) tr.push(spline({controlPoints: g.controlPoints.map(p => ({x: p.x, y: p.y})), weights: g.controlPoints.map(p => p.z || 1), knots: g.knots, degree: g.degree, fitPoints: g.fitPoints}));
      }
      // los tramos sueltos se encadenan; si alguno viene al revés, se gira
      if (tr.length) { const q0 = tr.shift(); q0.forEach(pon); while (tr.length) { const u = out[out.length - 1]; let m = 0, g = false, md = Infinity; tr.forEach((t, i) => { const a = Math.hypot(t[0][0] - u[0], t[0][1] - u[1]), z = t[t.length - 1], b = Math.hypot(z[0] - u[0], z[1] - u[1]); if (a < md - 1e-9) { md = a; m = i; g = false; } if (b < md - 1e-9) { md = b; m = i; g = true; } }); const t = tr.splice(m, 1)[0]; (g ? t.slice().reverse() : t).forEach(pon); } }
      if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop(); return out;
    };
    const tramaDe = h => {
      const L = (h.pattern && h.pattern.lines) || []; if (!L.length) return null;
      const nv = L.slice(0, 12).map(l => { let a = l.angle, u = [Math.cos(a), Math.sin(a)], o = [l.offset.x, l.offset.y], esp = -o[0] * u[1] + o[1] * u[0], des = o[0] * u[0] + o[1] * u[1]; if (esp < 0) { esp = -esp; des = -des; } const s = l.dashLengths || [], per = s.reduce((x, y) => x + Math.abs(y), 0); return {ang: r3(a * 180 / Math.PI), o: [0, 0], esp: esp * f, periodo: per > 0 ? per * f : null, guion: per > 0 ? Math.max(Math.abs(s.find(x => x >= 0) || 0), per * 0.02) * f : null, desfase: per > 0 ? des * f : 0, lw: 0.05, color: [0, 0, 0], b: [l.basePoint.x * f, l.basePoint.y * f]}; }).filter(n => n.esp > 0.01); if (!nv.length) return null;
      const b0 = nv[0].b; for (const n of nv) { n.o = [r3(n.b[0] - b0[0]), r3(n.b[1] - b0[1])]; delete n.b; n.esp = r3(n.esp); if (n.periodo) { n.periodo = r3(n.periodo); n.guion = r3(n.guion); } n.desfase = r3(n.desfase); }
      const k = JSON.stringify(nv), ya = Object.keys(tramas).find(n => tramas[n]._k === k); if (ya) return ya; const base = pre + String(h.pattern.name || "hatch").split(",")[0]; let n = base, i = 2; while (tramas[n] || BIB.tramas[n] || ((D && D.recursos || {}).tramas || {})[n]) n = base + " " + i++;
      tramas[n] = {unidad: "mundo", estado: "exacta", niveles: nv, _k: k}; return n;
    };
    const txtPt = (h, e) => r3(Math.max(1, h * f / 0.716 / PT / e));
    const negr = e => { const s = e.style || {}; return /bold|negrita|black|-b\b/i.test(String(s.name) + " " + String(s.filename || "") + " " + String(s.trueType || "") + (s.trueType & 0x2000000 ? " bold" : "")) ? {negrita: true} : {}; };
    const texto = (e, p, txt, h, giro, alin, ctx) => txt && txt.trim() ? atr({...negr(e), t: "texto", p, txt, pt: txtPt(h, ctx.e), giro: r3(giro || 0), alin: alin || "izq", en_modelo: true}, e) : null;
    const tCod = s => String(s || "").replace(/%%d/gi, "°").replace(/%%p/gi, "±").replace(/%%c/gi, "Ø").replace(/%%[uo]/gi, "").replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n)).replace(/\\?U\+([0-9A-F]{4})/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
    const XYf = (p, ctx) => ctx.def ? [p.x * f, p.y * f] : [(p.x - ctx.C[0]) * f, (p.y - ctx.C[1]) * f];

    /* un objeto → lista de objetos de la app. ctx: {def (dentro de un símbolo), C (centro que pasa a 0,0), e (escala a la que se leen los textos), prof} */
    function uno(e, ctx) {
      const t = tipoDe(e), P = p => XYf(p, ctx), out = [], espejo = e.normal && e.normal.z < -0.5, pon = o => { if (o) out.push(o); };
      const ocs = p => espejo ? {x: -p.x, y: p.y} : p; if (e.isInvisible) return out;
      switch (t) {
        case "LINE": pon(atr({t: "linea", a: P(e.startPoint), b: P(e.endPoint)}, e)); break;
        case "CIRCLE": pon(atr({t: "circulo", c: P(ocs(e.center)), r: cx(e.radius)}, e)); break;
        case "ARC": { let a = e.startAngle * 180 / Math.PI, b = e.endAngle * 180 / Math.PI; if (espejo) [a, b] = [180 - b, 180 - a]; const ini = ((a % 360) + 360) % 360, bar = (((b - a) % 360) + 360) % 360 || 360; pon(atr({t: "arco", c: P(ocs(e.center)), r: cx(e.radius), ini, barrido: bar}, e)); break; }
        case "ELLIPSE": {
          const M1 = e.majorAxisEndPoint, rx = Math.hypot(M1.x, M1.y), ry = rx * (e.radiusRatio || 1), g = Math.atan2(M1.y, M1.x) * 180 / Math.PI, a0 = e.startParameter || 0; let a1 = e.endParameter; const s = espejo ? -1 : 1;
          if (Math.abs(a1 - a0) > 6.28 || Math.abs(a1 - a0) < 1e-9) pon(atr({t: "ovalo", c: P(e.center), rx: cx(rx), ry: cx(ry), giro: r3(((g % 360) + 360) % 360)}, e));
          else { if (a1 < a0) a1 += 2 * Math.PI; const gr = g * Math.PI / 180; pon(atr({t: "polilinea", cerrada: false, v: arcoPts([0, 0], 1, a0, a1, 48).map(q => P({x: e.center.x + q[0] * rx * Math.cos(gr) - s * q[1] * ry * Math.sin(gr), y: e.center.y + q[0] * rx * Math.sin(gr) + s * q[1] * ry * Math.cos(gr)}))}, e)); }
          break;
        }
        case "LWPOLYLINE": case "POLYLINE": {
          if (/MESH/i.test(clase(e)) || (e.flags & 80)) { salta("3D mesh"); break; }
          const tres = /3D/i.test(String(e.subclassMarker || "")) || !!(e.flags & 8), V = [...e.vertices].filter(v => !(v.flags & 16)).map(v => { const q = v.location || v; return {p: P(tres ? q : ocs(q)), b: (v.bulge || 0) * (espejo ? -1 : 1)}; }); const cer = e.isClosed === true || !!(e.flags & 1), v = []; if (V.length < 2) break;
          V.forEach((q, i) => { v.push(q.p); if (Math.abs(q.b) > 1e-9 && (cer || i < V.length - 1)) bulgeAVert(q.p, V[(i + 1) % V.length].p, q.b, v); }); const o = {t: "polilinea", cerrada: cer, v}; if (!cer && v.length === 2) pon(atr({t: "linea", a: v[0], b: v[1]}, e)); else pon(atr(o, e)); break;
        }
        case "SPLINE": { const v = spline(e).map(q => P({x: q[0], y: q[1]})); if (v.length > 1) { const c = Math.hypot(v[0][0] - v[v.length - 1][0], v[0][1] - v[v.length - 1][1]) < 1e-6; if (c) v.pop(); pon(atr({t: "polilinea", cerrada: c, v}, e)); } break; }
        case "POINT": { const q = e.location || e.center || e.insertPoint; if (q) pon(atr({t: "locus", p: P(q)}, e)); break; }
        case "SOLID": case "TRACE": { const v = [e.firstCorner, e.secondCorner, e.fourthCorner, e.thirdCorner].map(q => P(ocs(q))), w = v.filter((q, i) => Math.hypot(q[0] - v[(i + 1) % 4][0], q[1] - v[(i + 1) % 4][1]) > 1e-6), o = atr({t: "polilinea", cerrada: true, v: w}, e); if (w.length > 2) { o.relleno = {color: o.pluma || (clases[o.clase] || {}).pluma || [0, 0, 0]}; pon(o); } break; }
        case "3DFACE": pon(atr({t: "polilinea", cerrada: true, v: [e.firstCorner, e.secondCorner, e.thirdCorner, e.fourthCorner].map(P).filter((q, i, l) => !i || Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) > 1e-6)}, e)); break;
        case "TEXT": case "ATTRIB": {
          const h = e.horizontalAlignment || 0, va = e.verticalAlignment || 0, usa = h || va, q = P(ocs(usa && e.alignmentPoint && (e.alignmentPoint.x || e.alignmentPoint.y) ? e.alignmentPoint : e.insertPoint)), g = (e.rotation || 0) * 180 / Math.PI * (espejo ? -1 : 1), al = h === 1 || h === 4 ? "centro" : h === 2 ? "der" : "izq";
          const sub = (h === 4 || va === 2 ? 0.5 : va === 3 ? 1 : 0) * cx(e.height), gr = g * Math.PI / 180; pon(texto(e, [q[0] + sub * Math.sin(gr), q[1] - sub * Math.cos(gr)], tCod(e.value), e.height, g, al, ctx)); break;
        }
        case "MTEXT": {
          let l; try { l = e.getPlainTextLines ? [...e.getPlainTextLines()] : String(e.plainText || e.value || "").split("\n"); } catch (x) { l = String(e.value || "").split("\\P"); } l = l.map(x => tCod(String(x)).replace(/\r/g, "")); while (l.length && !l[l.length - 1].trim()) l.pop(); if (!l.length) break;
          if (e.rectangleWidth > 0) { const mx = Math.max(4, e.rectangleWidth / (e.height * 0.74)); l = l.flatMap(x => { if (x.length <= mx * 1.12) return [x]; const o1 = []; let a = ""; for (const w of x.split(" ")) { if (a && (a + " " + w).length > mx) { o1.push(a); a = w; } else a = a ? a + " " + w : w; } o1.push(a); return o1; }); }   // el ancho del párrafo
          const ap = (e.attachmentPoint || 1) - 1, col = ap % 3, fila = Math.floor(ap / 3), H = cx(e.height), il = H / 0.716 * 1.2, alto = H + il * (l.length - 1), dy = fila === 0 ? -H : fila === 1 ? alto / 2 - H : alto - H, q = P(e.insertPoint), al1 = e.alignmentPoint, gr = al1 && (al1.x || al1.y) ? Math.atan2(al1.y, al1.x) : e.rotation || 0;
          pon(texto(e, [q[0] - dy * Math.sin(gr), q[1] + dy * Math.cos(gr)], l.join("\n"), e.height, gr * 180 / Math.PI, ["izq", "centro", "der"][col], ctx)); break;
        }
        case "HATCH": {
          const an1 = (e.paths || []).map(contorno).filter(v => v.length > 2).map(v => v.map(q => P(ocs({x: q[0], y: q[1]})))).sort((a, b) => Math.abs(area2(b)) - Math.abs(area2(a))), grupos = [];
          for (const v of an1) { const g = grupos.find(x => dentroP(v[0], x.v) && !x.h.some(h => dentroP(v[0], h))); if (g) g.h.push(v); else grupos.push({v, h: []}); }
          let r = null; if (e.isSolid || !(e.pattern && e.pattern.lines && e.pattern.lines.length)) r = "color"; else r = tramaDe(e);
          for (const g of grupos) { const o = atr({t: "polilinea", cerrada: true, v: g.v}, e); if (g.h.length) o.huecos = g.h; const col = o.pluma || (clases[o.clase] || {}).pluma || [0, 0, 0]; o.linea = "sin"; delete o.lw; o.relleno = r === "color" || !r ? {color: col} : {trama: r}; pon(o); } break;
        }
        case "INSERT": case "ACAD_TABLE": {
          const b = e.block; if (!b || ctx.prof > 8) break; const col = Math.max(1, e.columnCount || 1), fil = Math.max(1, e.rowCount || 1), sx = e.xScale || 1, sy = e.yScale || 1, g = (e.rotation || 0) * 180 / Math.PI, unif = Math.abs(Math.abs(sx) - Math.abs(sy)) < 1e-6 * Math.abs(sx);
          const base = b.blockEntity && b.blockEntity.basePoint || {x: 0, y: 0}, anon = /^\*/.test(b.name) && !/^\*U/i.test(b.name), n = (op.simbolos && unif && !anon) ? simbolo(b) : null; let puestos = 0;
          for (let i = 0; i < fil * col && puestos < 5000; i++) {
            puestos++; const dx = (i % col) * (e.columnSpacing || 0), dy = Math.floor(i / col) * (e.rowSpacing || 0), gr = (e.rotation || 0), ip = ocs({x: e.insertPoint.x, y: e.insertPoint.y}), q = P({x: ip.x + (espejo ? -1 : 1) * (dx * Math.cos(gr) - dy * Math.sin(gr)), y: ip.y + dx * Math.sin(gr) + dy * Math.cos(gr)});
            if (n) { const esp = (sx * sy < 0) !== espejo, o = atr({t: "simbolo", nombre: n, p: q}, e); let gi = espejo ? -g : g; if (sx < 0 && sy < 0) gi += 180; else if (!espejo && sy < 0) gi += 180; else if (espejo && sx > 0 && sy > 0) gi += 0; else if (espejo && sy < 0) gi += 180; gi = ((gi % 360) + 360) % 360; if (gi) o.giro = r3(gi); if (Math.abs(Math.abs(sx) - 1) > 1e-9) o.escala = r3(Math.abs(sx) * 1e3) / 1e3; if (esp) o.espejo = true; for (const k of ["lw", "linea", "pluma"]) delete o[k]; pon(o); continue; }
            const hijos = ents(b).flatMap(x => uno(x, {def: true, e: ctx.e, prof: ctx.prof + 1})), m1 = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
            let m = m1(M.escalar([0, 0], sx, sy), M.mover(-base.x * f, -base.y * f)); m = m1(M.girar([0, 0], g), m); if (espejo) m = m1(M.escalar([0, 0], -1, 1), m); m = m1(M.mover(q[0], q[1]), m);
            if (hijos.length) pon({id: nid(), t: "grupo", clase: claseDe(nomCapa(e)), objetos: hijos.map(x => transformar(x, m))});
          }
          for (const a of e.attributes || []) for (const o of uno(a, ctx)) pon(o); break;
        }
        case "LEADER": { const v = (e.vertices || []).map(P); if (v.length > 1) { pon(atr({t: "polilinea", cerrada: false, v}, e)); if (e.arrowHeadEnabled !== false) pon(flecha(e, v[0], v[1], ctx)); } break; }
        case "MULTILEADER": {
          const c = e.contextData; if (!c) { salta("multileader"); break; }
          for (const r of c.leaderRoots || []) { const cn = r.connectionPoint; for (const l of r.lines || []) { const v = (l.points || []).concat(cn ? [cn] : []).map(P); const bp = c.basePoint; void bp; if (v.length > 1) { pon(atr({t: "polilinea", cerrada: false, v}, e)); pon(flecha(e, v[0], v[1], ctx)); } } }
          if (c.hasTextContents && c.textLabel) { const h = c.textHeight || e.textHeight || 2.5, q = c.textLocation || c.contentBasePoint, l = tCod(String(c.textLabel).replace(/\\P/g, "\n").replace(/\\[A-Za-z][^;\\]*;/g, "").replace(/[{}]/g, "")); if (q) { const a = P(q); pon(texto(e, [a[0], a[1] - cx(h)], l, h, (c.textRotation || 0) * 180 / Math.PI, ["izq", "centro", "der"][c.textAlignment === 2 ? 1 : c.textAlignment === 3 ? 2 : 0], ctx)); } }
          break;
        }
        case "WIPEOUT": { const u = e.uVector, w = e.vVector, q = e.insertPoint; let c = (e.clipBoundaryVertices || []).map(p => [p.x, p.y]); if (c.length === 2) c = [[c[0][0], c[0][1]], [c[1][0], c[0][1]], [c[1][0], c[1][1]], [c[0][0], c[1][1]]]; const v = c.map(([a, b]) => P({x: q.x + u.x * (a + 0.5) + w.x * (0.5 - b), y: q.y + u.y * (a + 0.5) + w.y * (0.5 - b)})); if (v.length > 2) { const o = atr({t: "polilinea", cerrada: true, v}, e); o.linea = "sin"; o.relleno = {color: [255, 255, 255]}; pon(o); } break; }
        case "DIMENSION": case "ARC_DIMENSION": case "LARGE_RADIAL_DIMENSION": for (const o of cota(e, ctx)) pon(o); break;
        case "MLINE": { const el = (e.style && e.style.elements) || [{offset: 0}], vs = e.vertices || []; for (const x of [...el]) { const off = (x.offset || 0) * (e.scaleFactor || 1), v = vs.map(q => { const m = q.miter || {x: 0, y: 0}, d = q.direction || {x: 1, y: 0}, s = Math.abs(-d.y * m.x + d.x * m.y) || 1; return P({x: q.position.x + m.x * off / s, y: q.position.y + m.y * off / s}); }); if (v.length > 1) pon(atr({t: "polilinea", cerrada: !!(e.flags & 2), v}, e)); } break; }
        case "ATTDEF": break;                                 // la definición de un atributo no se dibuja: su texto sale en cada bloque
        case "VIEWPORT": break;
        default: salta({XLINE: "construction line", RAY: "construction line", "3DSOLID": "3D solid", REGION: "region", BODY: "3D solid", SURFACE: "surface", IMAGE: "image", PDFUNDERLAY: "PDF underlay", DGNUNDERLAY: "DGN underlay", DWFUNDERLAY: "DWF underlay", OLE2FRAME: "OLE object", TOLERANCE: "tolerance", SHAPE: "shape", ACAD_PROXY_ENTITY: "proxy object", MESH: "3D mesh"}[t] || t.toLowerCase() || "unknown object");
      }
      cota3(e, t, out); return out;
    }
    /* la cota (z) de lo que la trae: aquí todo entra plano, al nivel de su capa, y la cota queda apuntada en cz (mm absolutos), o en zs, una por
       vértice, si sube y baja. De ahí sale el terreno (cuerpos.js) */
    function cota3(e, t, out) {
      const z1 = q => q && isFinite(q.z) ? q.z * f : 0, pon1 = (o, z) => { z = Math.round(z); if (z) o.cz = z; }, o = out[0]; if (!o) return;
      if (t === "INSERT") { const z0 = z1(e.insertPoint), k = e.zScale || 1, sube = x => { if (x.t === "grupo") { x.objetos.forEach(sube); return; } if (x.zs) x.zs = x.zs.map(z => Math.round(z * k + z0)); else if (x.cz) pon1(x, x.cz * k + z0); }; for (const x of out) { if (x.t === "simbolo") pon1(x, z0); else sube(x); } return; }
      if (out.length > 1 && t !== "HATCH") return; let Z = null;
      if (t === "LINE") Z = [z1(e.startPoint), z1(e.endPoint)]; else if (t === "CIRCLE" || t === "ARC" || t === "ELLIPSE") Z = [z1(e.center)]; else if (t === "POINT") Z = [z1(e.location || e.center || e.insertPoint)]; else if (t === "TEXT") Z = [z1(e.insertPoint)];
      else if (t === "3DFACE") Z = [e.firstCorner, e.secondCorner, e.thirdCorner, e.fourthCorner].map(z1); else if (t === "SPLINE") { const l = (e.fitPoints && e.fitPoints.length ? e.fitPoints : e.controlPoints || []).map(z1); if (l.length) Z = [l.reduce((a, b) => a + b, 0) / l.length]; }
      else if (t === "LWPOLYLINE" || t === "POLYLINE") { const V = [...e.vertices].filter(v => !(v.flags & 16)).map(v => z1(v.location || v)), z = +e.elevation || (e.elevation && +e.elevation.z) || 0; Z = z && V.every(v => !v || Math.abs(v - z * f) < 1e-3) ? [z * f] : V; }
      if (!Z || !Z.length) return; const a = Math.min(...Z), b = Math.max(...Z); if (b - a < 1) { pon1(o, a); return; } if (o.t === "polilinea" && o.v.length === Z.length) o.zs = Z.map(Math.round); else if (o.t === "linea") o.zs = Z.map(Math.round);
    }
    function flecha(e, a, b, ctx) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) return null; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], t = Math.min(1.8 * ctx.e, L), w = t / 6, o = atr({t: "polilinea", cerrada: true, v: [a.slice(), [a[0] + u[0] * t - u[1] * w, a[1] + u[1] * t + u[0] * w], [a[0] + u[0] * t + u[1] * w, a[1] + u[1] * t - u[0] * w]]}, e); o.relleno = {color: o.pluma || (clases[o.clase] || {}).pluma || [0, 0, 0]}; return o; }
    function cota(e, ctx) {
      const P = p => XYf(p, ctx), n = String(e.subclassMarker || "") + " " + clase(e), txt = e.text && e.text !== "<>" && e.text.trim() ? tCod(e.text.replace(/\\P/g, " ").replace(/\\[A-Za-z][^;\\]*;/g, "").replace(/[{}]/g, "")) : null, cl = claseDe(nomCapa(e));
      const st = e.style || {}, h = (st.textHeight || 2.5) * (st.scaleFactor || 1), pt = Math.min(8, Math.max(4, txtPt(h, ctx.e))), base = {id: nid(), clase: op.destino === "capas" ? "Dimension" : cl, pt};
      if (txt && !/<>/.test(txt)) base.texto = txt; void n;
      if (op.cotas) {
        const lin = e.firstPoint && e.secondPoint && e.definitionPoint && !e.angleVertex && !e.featureLocation && !e.leaderEndpoint;
        if (lin) {
          const a = P(e.firstPoint), b = P(e.secondPoint), q = P(e.definitionPoint), rot = e.rotation;
          if (rot !== undefined && rot !== null) { const g = ((rot * 180 / Math.PI) % 180 + 180) % 180; if (g < 0.05 || g > 179.95) return [Object.assign(base, {t: "cota", a, b, d: r3(q[1] - a[1]), orient: "h"})]; if (Math.abs(g - 90) < 0.05) return [Object.assign(base, {t: "cota", a, b, d: r3(q[0] - a[0]), orient: "v"})]; const ab = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; if (Math.abs((((ab - g) % 180) + 180) % 180) > 0.05 && Math.abs((((ab - g) % 180) + 180) % 180 - 180) > 0.05) return explota(e, ctx); }
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) return []; return [Object.assign(base, {t: "cota", a, b, d: r3((-(b[1] - a[1]) * (q[0] - a[0]) + (b[0] - a[0]) * (q[1] - a[1])) / L), orient: Math.abs(a[0] - b[0]) < 1e-6 ? "v" : Math.abs(a[1] - b[1]) < 1e-6 ? "h" : "a"})].map(o => { if (o.orient === "v") o.d = r3(q[0] - a[0]); if (o.orient === "h") o.d = r3(q[1] - a[1]); return o; });
        }
        if (/Radi/i.test(n) && e.angleVertex && !e.firstPoint) { const c = P(e.definitionPoint), q = P(e.angleVertex), m = P(e.textMiddlePoint), r = Math.hypot(q[0] - c[0], q[1] - c[1]); return [Object.assign(base, {t: "cotar", c, r, ang: r3(Math.atan2(q[1] - c[1], q[0] - c[0]) * 180 / Math.PI), ext: r3(Math.max(0, Math.hypot(m[0] - c[0], m[1] - c[1]) - r) * 2)})]; }
        if (/Diam/i.test(n) && e.angleVertex && !e.firstPoint) { const p1 = P(e.definitionPoint), q = P(e.angleVertex), m = P(e.textMiddlePoint), c = [(p1[0] + q[0]) / 2, (p1[1] + q[1]) / 2], r = Math.hypot(q[0] - c[0], q[1] - c[1]); return [Object.assign(base, {t: "cotar", diam: true, c, r, ang: r3(Math.atan2(q[1] - c[1], q[0] - c[0]) * 180 / Math.PI), ext: r3(Math.max(0, Math.hypot(m[0] - c[0], m[1] - c[1]) - r) * 2)})]; }
      }
      return explota(e, ctx);
    }
    function explota(e, ctx) { const b = e.block, l = b ? ents(b).filter(x => nomCapa(x).toLowerCase() !== "defpoints" && tipoDe(x) !== "POINT").flatMap(x => uno(x, Object.assign({}, ctx, {prof: ctx.prof + 1}))) : []; if (!l.length) { salta("dimension"); return []; } return [{id: nid(), t: "grupo", clase: claseDe(nomCapa(e)), objetos: l}]; }
    const hechos = new Map();
    function simbolo(b) {
      if (hechos.has(b)) return hechos.get(b); let n = nomCl(b.name.replace(/^\*/, "")), i = 2; while (simb[n] || ((D && D.simbolos) || {})[n] || (cad._pre && 0)) n = nomCl(b.name.replace(/^\*/, "")) + " " + i++; hechos.set(b, n); simb[n] = {objetos: [], pagina: false};
      const base = b.blockEntity && b.blockEntity.basePoint || {x: 0, y: 0}, l = ents(b).flatMap(x => uno(x, {def: true, e: e0, prof: 1})); for (const o of l) { delete o.id; if (base.x || base.y) mueveObj(o, -base.x * f, -base.y * f); }
      if (!l.length) { delete simb[n]; hechos.set(b, null); return null; } simb[n].objetos = l; return n;
    }

    /* ---- espacio modelo */
    const capas = new Map(), ctx = {C, e: e0, prof: 0}; let total = 0; const redondea = o => { const r = l => { for (let i = 0; i < l.length; i++) { if (typeof l[i] === "number") l[i] = r3(l[i]); else if (Array.isArray(l[i])) r(l[i]); } }; for (const k of ["a", "b", "c", "p", "q", "v", "huecos"]) if (Array.isArray(o[k])) r(o[k]); for (const k of ["r", "rx", "ry"]) if (typeof o[k] === "number") o[k] = r3(o[k]); if (o.objetos) o.objetos.forEach(redondea); return o; };
    for (const e of ents(cad.modelSpace)) {
      const n = nomCapa(e); if (op.si && !op.si.has(n)) continue; let l; try { l = uno(e, ctx); } catch (x) { console.warn("DWG", tipoDe(e), x); salta(tipoDe(e).toLowerCase() || "object"); continue; }
      if (vac(l)) continue; const k = op.destino === "capas" ? nomCl(n) : op.nombre; if (!capas.has(k)) capas.set(k, {id: nid(), n: k, escala: e0, vis: op.destino === "capas" && infoC.get(n) && !infoC.get(n).vista ? 2 : 0, objetos: []});
      for (const o of l) { if (op.bloquear) o.bloq = true; redondea(o); capas.get(k).objetos.push(o); total++; }
    }
    for (const s of Object.values(simb)) s.objetos.forEach(redondea);
    if (op.bloquear) for (const c of capas.values()) c.fondo = true;

    /* ---- presentaciones → hojas con sus viewports */
    const hojas = [];
    if (op.hojas) for (const h of an.hojas) {
      const l = h.l, u = l.paperUnits === 0 ? 25.4 : 1, giro = l.paperRotation === 1 || l.paperRotation === 3 || l.plotRotation === 1 || l.plotRotation === 3; let W1 = l.paperWidth || 420, H1 = l.paperHeight || 297; if (giro) [W1, H1] = [H1, W1]; const mg = l.unprintableMargin || {left: 0, bottom: 0}, E = ents(l.associatedBlock), vps = E.filter(e => tipoDe(e) === "VIEWPORT");
      const cH = {C: [-(mg.left || 0) / u, -(mg.bottom || 0) / u], e: 1, prof: 0}, H = {id: nid(), n: pre + h.n, titulo: "", papel: [r3(W1), r3(H1)], objetos: [], viewports: []}, F = f;
      for (const e of E) { if (tipoDe(e) === "VIEWPORT") continue; if (op.si && !op.si.has(nomCapa(e))) continue; try { for (const o of uno(e, cH)) { const k = u / F; transformar(o, M.escalar([0, 0], k, k)); H.objetos.push(redondea(o)); } } catch (x) { salta(tipoDe(e).toLowerCase()); } }
      vps.forEach((v, i) => {
        const gen = v.representsPaper === true || (i === 0 && vps.length > 1 && Math.abs(v.viewHeight - v.height) < 1e-6 * Math.abs(v.height || 1)); if (gen || !(v.width > 0) || !(v.height > 0) || !(v.viewHeight > 0)) return; const dz = v.viewDirection; if (dz && (Math.abs(dz.x) > 1e-6 || Math.abs(dz.y) > 1e-6)) { salta("3D viewport"); return; }
        const esc = r3(v.viewHeight * f / (v.height * u)), g = v.twistAngle || 0, vc = v.viewCenter, tg = v.viewTarget || {x: 0, y: 0}, m = [(vc.x * Math.cos(g) + vc.y * Math.sin(g) + tg.x - C[0]) * f, (-vc.x * Math.sin(g) + vc.y * Math.cos(g) + tg.y - C[1]) * f], w = v.width * u * esc / 2, a = v.height * u * esc / 2;
        const o = {id: nid(), n: "Viewport " + (H.viewports.length + 1), escala: esc, centro: [r3((v.center.x - cH.C[0]) * u), r3((v.center.y - cH.C[1]) * u)], recorte: [[-w, -a], [w, -a], [w, a], [-w, a]].map(q => [r3(m[0] + q[0]), r3(m[1] + q[1])]), capas: [...capas.keys()], anotaciones: []};
        if (g) { o.giro = r3(g * 180 / Math.PI); const ca = Math.cos(g), sa = Math.sin(g), pol = [[-w, -a], [w, -a], [w, a], [-w, a]].map(q => [r3(m[0] + q[0] * ca + q[1] * sa), r3(m[1] - q[0] * sa + q[1] * ca)]); o.recorte = pol; }
        const cong = (v.frozenLayers || []).map(x => x.name).filter(Boolean); if (op.destino === "clases") { o.clases = {}; for (const k of cong) o.clases[nomCl(k)] = false; for (const k of ocultas) o.clases[k] = false; if (!Object.keys(o.clases).length) delete o.clases; } else o.capas = o.capas.filter(k => !cong.some(z => nomCl(z) === k) && !(capas.get(k).vis === 2)); H.viewports.push(o);
      });
      hojas.push(H);
    }
    for (const t of Object.values(tramas)) delete t._k;
    return {capas: [...capas.values()], hojas, clases, simbolos: simb, tramas, ocultas, saltos, total, origen: op.centrar ? C.map(x => r3(x * f)) : null};
  }
  return {UNI, lee, analiza, convierte, tipoDe};
})();

/* ======================================================================== diálogo */
async function importaDwg(archivo) {
  const f = archivo || await new Promise(ok => { const i = document.createElement("input"); i.type = "file"; i.accept = ".dwg,.dxf"; i.onchange = () => ok(i.files[0]); i.oncancel = () => ok(null); i.click(); }); if (!f) return;
  let cad, an; toast("Reading «" + f.name + "»…", 60000); await new Promise(r => setTimeout(r, 40));
  try { const A = await import("../lib/acad/acad-ts.min.js"); cad = IMP.lee(await f.arrayBuffer(), f.name, A); an = IMP.analiza(cad); } catch (e) { console.error(e); toast("This file could not be read: " + (e.message || e), 6000); return; }
  toast("", 1); if (!an.objetos && !an.hojas.length) { toast("The file is empty"); return; }
  const o = Object.assign({prefijo: "d-", destino: "clases", color: "negro", grosores: false, simbolos: true, cotas: true, bloquear: false}, opt.dwg || {}), nom = f.name.replace(/\.[^.]+$/, ""), dO = Math.hypot((an.caja[0] + an.caja[2]) / 2, (an.caja[1] + an.caja[3]) / 2), lejos = !!D.origenDwg || (dO > 10 * an.lado && dO * IMP.UNI[an.u][1] > 1e5);
  const chk = (n, on, t) => '<label><input type="checkbox" name="' + n + '"' + (on ? " checked" : "") + '> ' + t + '</label>', rad1 = (n, on, t) => '<label><input type="radio" name="' + n + '"' + (on ? " checked" : "") + '> ' + t + '</label>', op1 = (l, v) => l.map(([k, t]) => '<option value="' + k + '"' + (k === v ? " selected" : "") + '>' + t + '</option>').join("");
  const html = '<div class="impG"><div><div class="grupoDlg"><b>Units</b><label>1 unit of the file is<select name="u">' + op1(Object.entries(IMP.UNI).map(([k, v]) => [k, "1 " + v[0].toLowerCase().replace(/s$/, "").replace("feet", "foot").replace("inche", "inch")]), an.u) + '</select></label><p class="notaVP" id="impU"></p></div>' +
    '<div class="grupoDlg"><b>Layers of the file</b>' + rad1("d_clases", o.destino === "clases", "To classes, in one new design layer") + rad1("d_capas", o.destino === "capas", "To design layers, one for each") + '<label>Prefix<input name="prefijo" value="' + esc(o.prefijo) + '" autocapitalize="off" autocomplete="off"></label><p class="notaVP" id="impP"></p><label id="impN">Design Layer<input name="nombre" value="' + esc(nom) + '"></label><label>Scale 1:<input name="escala" inputmode="decimal" value="' + nfmt(escalaAct() || 50) + '"></label></div>' +
    '<div class="grupoDlg"><b>Objects</b><label>Colors<select name="color">' + op1([["negro", "All black"], ["archivo", "As in the file"]], o.color) + '</select></label>' + chk("grosores", o.grosores, "Line weights of the file (otherwise 0,05)") + chk("simbolos", o.simbolos, "Blocks as symbols (" + an.bloques + ")") + chk("cotas", o.cotas, "Dimensions as real dimensions") + (an.hojas.length ? chk("hojas", an.hojas.some(h => h.vps), "Layouts as sheet layers (" + an.hojas.map(h => esc(h.n)).slice(0, 4).join(", ") + (an.hojas.length > 4 ? "…" : "") + ")") : "") +
    chk("centrar", lejos, D.origenDwg ? "Same displacement as the previous import, so that they match" : "Move the drawing to the origin" + (lejos ? " (it is " + (dO * IMP.UNI[an.u][1] > 1e6 ? nfmt(Math.round(dO * IMP.UNI[an.u][1] / 1e6)) + " km" : nfmt(Math.round(dO * IMP.UNI[an.u][1] / 1e3)) + " m") + " away)" : "")) + chk("bloquear", o.bloquear, "Lock: use it as an underlay") + '</div></div>' +
    '<div><div class="impCab"><b>Layers to import</b><span><button type="button" class="btn" data-imp="1">All</button> <button type="button" class="btn" data-imp="0">None</button> <button type="button" class="btn" data-imp="v">Visible</button></span></div><div class="pubL impL">' + an.capas.filter(c => c.objs || c.enBloque).map((c, i) => '<label class="impF' + (c.vista ? "" : " nov") + '"><input type="checkbox" data-c="' + esc(c.n) + '"' + (c.objs ? " checked" : " checked disabled") + '><i style="background:rgb(' + c.col.join() + ')"></i><span class="n"><em></em>' + esc(c.n) + '</span><span>' + (c.vista ? "" : "off · ") + (c.objs || "in blocks") + '</span></label>').join("") + '</div><p class="notaVP">' + an.objetos + ' objects. Layers that are off in the file come in hidden.</p></div></div>';
  let prev = null; const r = await dialogo("Import DWG/DXF · " + f.name, html, [["Cancel", null], ["Import", 1]], m => {
    m.classList.add("ancho"); const q = s => m.querySelector(s), rs = [q("[name=d_clases]"), q("[name=d_capas]")];
    const p = () => {
      const u = IMP.UNI[q("[name=u]").value][1], w = (an.caja[2] - an.caja[0]) * u / 1000, h = (an.caja[3] - an.caja[1]) * u / 1000, n = x => nfmt(Math.round(x * 100) / 100); q("#impU").innerHTML = "The drawing measures <b>" + n(w) + " × " + n(h) + " m</b>" + (an.hoja ? ", its doors " + n(an.hoja * u / 1000) + " m" : "") + ".<br>Detected: " + IMP.UNI[an.u][0].toLowerCase() + " (" + esc(an.por) + ").";
      const pr = q("[name=prefijo]").value, ej = an.capas.filter(c => c.objs)[0] || an.capas[0]; q("#impP").textContent = (ej ? "«" + ej.n + "» will be «" + pr + ej.n + "». " : "") + (pr ? "They fold together under «" + (pr.replace(/-$/, "") || pr) + "» in Navigation." : ""); m.querySelectorAll(".impF em").forEach(e => e.textContent = pr); q("#impN").hidden = !rs[0].checked;
    };
    rs.forEach(x => x.onchange = () => { rs.forEach(y => y.checked = y === x); p(); }); q("[name=u]").onchange = p; q("[name=prefijo]").oninput = p; p();
    const vis = new Map(an.capas.map(c => [c.n, c.vista])); m.querySelectorAll("[data-imp]").forEach(b => b.onclick = () => m.querySelectorAll("[data-c]:not([disabled])").forEach(i => i.checked = b.dataset.imp === "1" || (b.dataset.imp === "v" && vis.get(i.dataset.c)))); prev = m;
  });
  if (!r) return; const si = new Set([...prev.querySelectorAll("[data-c]")].filter(i => i.checked).map(i => i.dataset.c)); if (!si.size) { toast("Choose at least one layer"); return; }
  Object.assign(o, {prefijo: r.f.prefijo, destino: r.f.d_capas ? "capas" : "clases", color: r.f.color, grosores: r.f.grosores, simbolos: r.f.simbolos, cotas: r.f.cotas, bloquear: r.f.bloquear}); opt.dwg = o; guardaOpt();
  toast("Importing…", 60000); await new Promise(x => setTimeout(x, 40));
  const libre = (n, l) => { let k = n, i = 2; while (l.includes(k)) k = n + " " + i++; return k; }, escN = pnum(r.f.escala) > 0 ? pnum(r.f.escala) : 50;
  let R; try { R = IMP.convierte(cad, Object.assign({}, o, {u: r.f.u, escala: escN, si, hojas: !!r.f.hojas, centrar: r.f.centrar, origen: D.origenDwg, nombre: libre((r.f.nombre || nom).trim(), D.capas.map(c => c.n))}), an); } catch (e) { console.error(e); toast("The import failed: " + e.message, 6000); return; }
  if (!R.total && !R.hojas.length) { toast("There was nothing to import in those layers"); return; }
  marca(); const cambio = {}; if (R.origen && !D.origenDwg) D.origenDwg = R.origen;
  for (const c of R.capas) { const n = libre(c.n, D.capas.map(x => x.n)); if (n !== c.n) { cambio[c.n] = n; c.n = n; } D.capas.push(c); }
  D.clases = D.clases || {}; for (const [k, v] of Object.entries(R.clases)) if (!D.clases[k] && !BIB.clases[k]) D.clases[k] = v; D.clasesBorradas = (D.clasesBorradas || []).filter(k => !R.clases[k]);
  if (Object.keys(R.simbolos).length) D.simbolos = Object.assign(D.simbolos || {}, R.simbolos); if (Object.keys(R.tramas).length) { D.recursos = D.recursos || {}; D.recursos.tramas = Object.assign(D.recursos.tramas || {}, R.tramas); }
  for (const h of R.hojas) { h.n = libre(h.n, D.hojas.map(x => x.n)); for (const v of h.viewports) v.capas = v.capas.map(n => cambio[n] || n); D.hojas.push(h); }
  for (const k of R.ocultas) claseVis[k] = 2; ls("dib.clasesvis2", claseVis); const g = grupoDe(o.prefijo + "x"); if (g) { navCol[(o.destino === "capas" ? "k:" : "c:") + g] = true; ls("dib.navcol", navCol); }
  // lo que no está en la lista de «Layers to import» queda fuera de todos los viewports que ya había
  const nuevas = R.capas.map(c => c.n); for (const h of D.hojas) if (!R.hojas.includes(h)) for (const v of h.viewports || []) if (!v.capas || !v.capas.length) v.capas = D.capas.map(c => c.n).filter(n => !nuevas.includes(n));
  const conCota = l => l.reduce((s, o) => { if (o.t === "grupo") o.objetos.forEach(x => s.add(x.cz)); else if (["linea", "polilinea", "locus", "simbolo"].includes(o.t)) s.add(o.zs ? o.zs[0] : o.cz); s.delete(undefined); return s; }, new Set()), cotas = conCota(R.capas.flatMap(c => c.objetos)).size;
  if (R.capas.length) irVista(R.capas[0].id); cambiado(); encuadrar(); const no = Object.entries(R.saltos).map(([k, n]) => n + " " + k).join(", ");
  toast(R.total + " objects imported" + (o.destino === "clases" ? " in " + Object.keys(R.clases).length + " classes" : " in " + R.capas.length + " layers") + (R.hojas.length ? " · " + R.hojas.length + " sheets" : "") + (no ? " · not imported: " + no : ""), no ? 9000 : 5000);
  // curvas de nivel con su cota: se ofrece hacer el terreno
  if (cotas > 2) Cuerpos.dlgTerreno(R.capas);
}
