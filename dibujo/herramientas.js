"use strict";
/* herramientas.js · herramientas de edición y anotación de Vectorworks: Fillet, Chamfer, Split, Connect/Combine, Move by Points, Reshape,
   Tape Measure, cotas de radio, diámetro y ángulo, Callout; Duplicate Array, editar símbolos y crear tramas.
   Cada herramienta: clic(p, ev), tmp(p) (lo que se ve antes de poner), ayuda(), modo() (barra de modos). Se cargan antes que app.js. */

/* ---- utilidades de recorridos (primitivas de recorridos: primDe, enPrim, cortesEntre, verticesDe, en app.js) */
function primCerca(o, p) {
  const {P, cerrado} = primDe(o); let m = null;
  P.forEach((pr, i) => { let t, d; if (pr.l) { const [a, b] = pr.l, dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; d = dist(p, enPrim(pr, t)); } else { t = tEnArcoCompleto(pr.a, p); d = t > 1 ? Infinity : Math.abs(dist(p, pr.a.c) - pr.a.r); } if (!m || d < m.d) m = {d, i, t, pr}; });
  return m && Object.assign(m, {P, cerrado, n: P.length});
}
function trozoPrims(P, u0, u1) { const n = P.length, out = []; for (let u = u0; u < u1 - 1e-9;) { const i = Math.floor(u + 1e-12), fin = Math.min(u1, i + 1); out.push(subPrim(P[((i % n) + n) % n], u - i, fin - i)); u = fin; } return out; }
function objDePrims(pz, base) {
  const b = {id: nid(), clase: base.clase}; for (const k of ["lw", "linea", "pluma"]) if (base[k] !== undefined) b[k] = clon(base[k]);
  if (pz.length === 1 && pz[0].l) return Object.assign(b, {t: "linea", a: pz[0].l[0], b: pz[0].l[1]});
  if (pz.every(x => x.a && dist(x.a.c, pz[0].a.c) < 1e-6 && Math.abs(x.a.r - pz[0].a.r) < 1e-6)) { const ba = pz.reduce((s, x) => s + x.a.ba, 0), a0 = ba >= 0 ? pz[0].a.a0 : pz[0].a.a0 + ba; return Object.assign(b, {t: "arco", c: pz[0].a.c.slice(), r: pz[0].a.r, ini: ((a0 % 360) + 360) % 360, barrido: Math.abs(ba)}); }
  return Object.assign(b, {t: "polilinea", cerrada: false, v: verticesDe(pz)});
}
const editable2 = (o, tipos) => o && !o.bloq && listaEdit().includes(o) && tipos.includes(o.t);
// el tramo recto tocado de una línea o de una polilínea: {a, b, set(cuál, punto) o null si ese extremo no es libre}
function tramoRecto(o, p) {
  if (o.t === "linea") return {o, a: o.a, b: o.b, mueve: (fin, q) => { if (fin) o.b = q; else o.a = q; }, libre: () => true};
  if (o.t === "rect" && !(o.r > 0)) { const v = esquinasRect(o); o = {t: "polilinea", cerrada: true, v, _rect: o}; }
  if (o.t !== "polilinea") return null; const n = o.v.length, m = o.cerrada ? n : n - 1; let k = -1, md = Infinity;
  for (let i = 0; i < m; i++) { const d = distSeg(p, o.v[i], o.v[(i + 1) % n]); if (d < md) { md = d; k = i; } }
  const i2 = (k + 1) % n; return {o: o._rect || o, pol: o, k, i2, a: o.v[k].slice(0, 2), b: o.v[i2].slice(0, 2), mueve: (fin, q) => { o.v[fin ? i2 : k] = q; }, libre: fin => !o.cerrada && (fin ? i2 === n - 1 : k === 0)};
}
// qué extremo se conserva: el del lado en el que se ha tocado
function conserva(s, X, p) { const u = [s.b[0] - s.a[0], s.b[1] - s.a[1]], pr = q => (q[0] - X[0]) * u[0] + (q[1] - X[1]) * u[1], lado = Math.sign(pr(p)) || 1, qa = pr(s.a) * lado, qb = pr(s.b) * lado; return qa > qb ? {A: s.a, fin: true} : {A: s.b, fin: false}; }

let hx = {};                                             // estado de la herramienta en curso
const radioEmp = () => opt.radioEmp === undefined ? 100 : opt.radioEmp;
/* Fillet y Chamfer: dos líneas (o el extremo libre de una polilínea), o dos lados seguidos de una polilínea o rectángulo */
function esquina(p, chaflan) {
  const o = tocaObj(p, true); if (!editable2(o, ["linea", "polilinea", "rect"])) { toast("Click a line, polyline or rectangle of this layer"); return; }
  if (!hx.o1) { hx = {o1: o, p1: p}; pts = [p]; ayuda(); return; }
  const s1 = tramoRecto(hx.o1, hx.p1), s2 = tramoRecto(o, p), {p1} = hx; hx = {}; pts = []; tmp = null; ayuda(); if (!s1 || !s2) { toast("Rounded rectangles: change the Corner Radius in Object Info"); return; }
  const r = radioEmp(), d1 = opt.chaf1 === undefined ? 100 : opt.chaf1, d2 = opt.chaf2 === undefined ? d1 : opt.chaf2;
  const X = cruce(s1.a, s1.b, s2.a, s2.b, true); if (!X) { toast("They are parallel"); return; } const x = [X[0], X[1]];
  const mismo = s1.o === s2.o && s1.pol; let k1, k2, com = null;
  if (mismo) { com = s1.k === s2.i2 ? s1.k : s1.i2 === s2.k ? s2.k : null; if (com === null) { toast("Click two sides that share a corner"); return; } k1 = {A: com === s1.k ? s1.b : s1.a}; k2 = {A: com === s2.k ? s2.b : s2.a}; }
  else { k1 = conserva(s1, x, p1); k2 = conserva(s2, x, p); if (!s1.libre(k1.fin) || !s2.libre(k2.fin)) { toast("That side is in the middle of the polyline: use two sides that share a corner"); return; } }
  const l1 = dist(k1.A, x), l2 = dist(k2.A, x), u = (A, l) => [(A[0] - x[0]) / l, (A[1] - x[1]) / l]; if (l1 < 1e-6 || l2 < 1e-6) return;
  let q1 = x, q2 = x, f = null;
  if (chaflan) { if (d1 > l1 + 1e-6 || d2 > l2 + 1e-6) { toast("The chamfer is longer than the side"); return; } const a = u(k1.A, l1), b = u(k2.A, l2); q1 = [x[0] + a[0] * d1, x[1] + a[1] * d1]; q2 = [x[0] + b[0] * d2, x[1] + b[1] * d2]; }
  else if (r > 0) { f = filete(k1.A, x, k2.A, r, Infinity); if (!f || dist(f.t1, x) > l1 + 1e-6 || dist(f.t2, x) > l2 + 1e-6) { toast("The radius is too large for those sides"); return; } q1 = f.t1; q2 = f.t2; }
  marca(); const l = listaEdit();
  if (mismo) {
    let pol = s1.pol; if (pol._rect) { const viejo = pol._rect, n = Object.assign({}, viejo, {t: "polilinea", cerrada: true, v: pol.v}); for (const c of ["a", "b", "r", "giro"]) delete n[c]; l[l.indexOf(viejo)] = n; pol = n; }
    const ant = s1.k === com ? q2 : q1, sig = s1.k === com ? q1 : q2; if (chaflan) pol.v.splice(com, 1, ant, sig); else pol.v[com] = r > 0 ? [x[0], x[1], "arco", r] : [x[0], x[1]];
  } else {
    s1.mueve(k1.fin, q1.slice()); s2.mueve(k2.fin, q2.slice()); const b = {id: nid(), clase: s1.o.clase}; for (const k of ["lw", "linea", "pluma"]) if (s1.o[k] !== undefined) b[k] = clon(s1.o[k]);
    if (chaflan && dist(q1, q2) > 1e-6) l.push(Object.assign(b, {t: "linea", a: q1.slice(), b: q2.slice()})); if (f) l.push(Object.assign(b, {t: "arco", c: f.c, r: f.r, ini: (((f.ba < 0 ? f.a0 + f.ba : f.a0) % 360) + 360) % 360, barrido: Math.abs(f.ba)}));
  }
  cambiado();
}
/* Split */
const CORTABLES = ["linea", "polilinea", "rect", "circulo", "arco", "ovalo"];
function parteEn(o, us) {
  const {P, cerrado} = primDe(o), n = P.length; us = [...new Set(us.map(u => Math.round(u * 1e9) / 1e9))].sort((a, b) => a - b).filter(u => cerrado || (u > 1e-7 && u < n - 1e-7)); if (!us.length) return false;
  const tramos = cerrado ? us.map((u, i) => [u, i + 1 < us.length ? us[i + 1] : us[0] + n]) : [0, ...us].map((u, i) => [u, i < us.length ? us[i] : n]);
  const l = listaEdit(), i = l.indexOf(o), nuevos = tramos.map(([a, b]) => objDePrims(trozoPrims(P, a, b), o)); l.splice(i, 1, ...nuevos); selec.delete(o); nuevos.forEach(x => selec.add(x)); return true;
}
function partir(p) {
  if (opt.modoPartir === "linea") {
    if (!pts.length) { pts = [p]; ayuda(); return; } const q = {l: [pts[0], p]}; pts = []; tmp = null; const c = (sel().length ? sel() : listaEdit().slice()).filter(o => editable2(o, CORTABLES)), van = c.map(o => [o, primDe(o).P.flatMap((pr, i) => cortesEntre(pr, q).map(t => i + t))]).filter(x => x[1].length);
    if (!van.length) { toast("The line does not cross anything"); return; } marca(); selec.clear(); for (const [o, us] of van) parteEn(o, us); cambiado(); return;
  }
  const o = tocaObj(p, true); if (!editable2(o, CORTABLES)) { toast("Click a line, polyline, rectangle, circle or arc of this layer"); return; }
  const m = primCerca(o, p); marca(); selec.clear(); if (parteEn(o, [m.i + m.t])) cambiado(); else { hist.pop(); toast("That is already an end"); }
}
/* Connect/Combine: uno → el primero llega hasta el segundo; dos → los dos hasta su cruce; combina → y quedan en una polilínea */
function extremoLibre(o, p) { if (o.t === "linea") { const f = dist(p, o.b) < dist(p, o.a); return {fijo: f ? o.a : o.b, fin: f ? o.b : o.a, set: q => { if (f) o.b = q; else o.a = q; }}; } if (o.t === "polilinea" && !o.cerrada) { const n = o.v.length, f = dist(p, o.v[n - 1]) < dist(p, o.v[0]); return {fijo: f ? o.v[n - 2] : o.v[1], fin: f ? o.v[n - 1] : o.v[0], set: q => { o.v[f ? n - 1 : 0] = q; }}; } return null; }
function conectar(p) {
  const o = tocaObj(p, true), modo = opt.modoCon || "uno";
  if (!hx.o1) { if (!editable2(o, ["linea", "polilinea"]) || o.cerrada) { toast("Click a line or open polyline, near the end to connect"); return; } hx = {o1: o, p1: p}; pts = [p]; ayuda(); return; }
  const {o1, p1} = hx, e1 = extremoLibre(o1, p1); hx = {}; pts = []; tmp = null; ayuda(); if (!o || o === o1) { toast("Click a different object"); return; }
  if (modo === "uno") {
    let P; try { P = o.t === "muro" ? segmentosObj(o).slice(1).map(l => ({l})) : o.t === "grupo" || o.t === "simbolo" || o.t === "escalera" || FORMAS.includes(o.t) ? segmentosObj(o).map(l => ({l})) : primDe(o).P; } catch (x) { P = []; }
    const d = [e1.fin[0] - e1.fijo[0], e1.fin[1] - e1.fijo[1]], B = [e1.fijo[0] + d[0], e1.fijo[1] + d[1]], ts = [];
    for (const pr of P) { if (pr.l) { const x = cruce(e1.fijo, B, pr.l[0], pr.l[1], true); if (x && x[3] >= -1e-9 && x[3] <= 1 + 1e-9) ts.push(x[2]); } else for (const t of corteCirculo(pr.a.c, pr.a.r, e1.fijo, B)) { const u = tEnArcoCompleto(pr.a, [e1.fijo[0] + d[0] * t, e1.fijo[1] + d[1] * t]); if (u <= 1 + 1e-7) ts.push(t); } }
    const t = ts.filter(x => x > 1e-9).sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0]; if (t === undefined) { toast("It does not reach that object"); return; } marca(); e1.set([e1.fijo[0] + d[0] * t, e1.fijo[1] + d[1] * t]); cambiado(); return;
  }
  if (!editable2(o, ["linea", "polilinea"]) || o.cerrada) { toast("Click another line or open polyline of this layer"); return; }
  const e2 = extremoLibre(o, p), X = cruce(e1.fijo, e1.fin, e2.fijo, e2.fin, true); if (!X) { toast("They are parallel"); return; }
  marca(); e1.set([X[0], X[1]]); e2.set([X[0], X[1]]); if (modo === "combina") { selec.clear(); selec.add(o1); selec.add(o); componer(); } else cambiado();
}
/* Move by Points */
function moverPuntos(p) {
  if (!selec.size) { toast("First select what to move"); return; } if (!pts.length) { pts = [p]; ayuda(); return; }
  const d = [p[0] - pts[0][0], p[1] - pts[0][1]], n = Math.max(0, Math.round(opt.mpDup || 0)); pts = []; tmp = null; if (Math.hypot(...d) < 1e-9) return; marca();
  if (!n) for (const o of selAlinear()) mueveSel(o, d[0], d[1]);
  else { const base = [...selec], todos = []; for (let i = 0; i < n; i++) { const f = opt.mpRep ? (i + 1) / n : i + 1; selec.clear(); base.forEach(o => selec.add(o)); duplicaSel(d[0] * f, d[1] * f); todos.push(...selec); } selec.clear(); todos.forEach(o => selec.add(o)); }
  cambiado(); ayuda();
}
/* Reshape: tocar un vértice o un lado y arrastrarlo; o marcar varios con un recuadro (de uno o de muchos objetos) y arrastrarlos juntos */
const Ref = (() => {
  let S = new Map(), caja = null, drag = null;
  const vert = o => ["linea", "cota", "muro", "eje", "pendiente", "ruptura"].includes(o.t) ? [o.a, o.b] : o.t === "polilinea" || o.t === "extrusion" ? o.v : o.t === "rect" ? esquinasRect(o) : o.t === "cadena" ? o.pts : o.t === "texto" || o.t === "simbolo" || o.t === "escalera" || o.t === "locus" ? [o.p] : o.t === "circulo" || o.t === "arco" || o.t === "ovalo" ? [o.c] : o.t === "llamada" ? [o.p, o.q] : [];
  const lados = o => { const v = vert(o), n = v.length; if (["linea", "muro"].includes(o.t)) return [[0, 1]]; if (o.t === "rect" || o.t === "extrusion" || (o.t === "polilinea" && o.cerrada)) return v.map((_, i) => [i, (i + 1) % n]); return o.t === "polilinea" ? v.slice(1).map((_, i) => [i, i + 1]) : []; };
  const cand = () => { const s = sel(); return (s.length ? s : listaEdit()).filter(o => !o.bloq && !o.caj && estadoClase(o, anot && anot.vp).mod); };
  function mueve(o0, idx, d) {
    const o = clon(o0), v = vert(o0).map(q => q.slice()), M2 = i => { v[i][0] += d[0]; v[i][1] += d[1]; }; for (const i of idx) M2(i);
    if (["linea", "cota", "muro", "eje", "pendiente", "ruptura"].includes(o.t)) { o.a = v[0]; o.b = v[1]; } else if (o.t === "polilinea" || o.t === "extrusion") { o.v = v; if (idx.size === v.length && o.huecos) o.huecos = o.huecos.map(h => h.map(q => { const x = q.slice(); x[0] += d[0]; x[1] += d[1]; return x; })); } else if (o.t === "cadena") o.pts = v;
    else if (o.t === "rect") { const c = cajaPts(v), recto = !o.giro && v.every(q => (Math.abs(q[0] - c[0]) < 1e-6 || Math.abs(q[0] - c[2]) < 1e-6) && (Math.abs(q[1] - c[1]) < 1e-6 || Math.abs(q[1] - c[3]) < 1e-6)); if (recto) { o.a = [c[0], c[1]]; o.b = [c[2], c[3]]; } else { o.t = "polilinea"; o.cerrada = true; o.v = v.map(q => o.r > 0 ? [q[0], q[1], "arco", o.r] : q); for (const k of ["a", "b", "r", "giro"]) delete o[k]; } }
    else if (o.t === "llamada") { o.p = v[0]; o.q = v[1]; } else if (o.c) o.c = v[0]; else if (o.p) o.p = v[0];
    return o;
  }
  return {
    activa: () => herr === "reformar", limpia() { S = new Map(); caja = null; drag = null; }, excluye: o => !!drag && (o === null || drag.ori.has(o)),
    baja(px, py, ev) {
      const p = aEdit(px, py), tol = 9 / escPx(), C = cand(); for (const o of [...S.keys()]) if (!C.includes(o)) S.delete(o); let g = null, md = tol;
      for (const o of C) vert(o).forEach((q, i) => { const d = dist(p, q); if (d < md) { md = d; g = {o, idx: [i], q}; } });
      if (!g) { md = tol * 0.8; for (const o of C) for (const [i, j] of lados(o)) { const v = vert(o), d = distSeg(p, v[i], v[j]); if (d < md) { md = d; g = {o, idx: [i, j], q: p}; } } }
      if (!g) { if (!ev.shiftKey) S = new Map(); caja = [p, p]; pedir(); return; }
      const ya = S.has(g.o) && g.idx.every(i => S.get(g.o).has(i));
      if (!ya) { if (!ev.shiftKey) S = new Map(); const s = S.get(g.o) || new Set(); g.idx.forEach(i => s.add(i)); S.set(g.o, s); if (g.idx.length === 1) for (const o of C) if (o !== g.o && sel().includes(o)) vert(o).forEach((q, i) => { if (dist(q, g.q) < 1e-6) { const t = S.get(o) || new Set(); t.add(i); S.set(o, t); } }); }
      drag = {p0: g.q.slice(), ori: new Map([...S.keys()].map(o => [o, clon(o)])), hecho: false}; pedir();
    },
    mueve(px, py) {
      if (caja) { caja[1] = aEdit(px, py); pedir(); return true; } if (!drag) return false; let p = aEdit(px, py); snapPt = imanar(p); if (snapPt) p = snapPt.p;
      let d = [p[0] - drag.p0[0], p[1] - drag.p0[1]]; if (orto) d = Math.abs(d[0]) > Math.abs(d[1]) ? [d[0], 0] : [0, d[1]]; if (!drag.hecho) { if (Math.hypot(...d) * escPx() < 3) return true; marca(); drag.hecho = true; }
      for (const [o, o0] of drag.ori) { const n = mueve(o0, S.get(o), d); Object.keys(o).forEach(k => delete o[k]); Object.assign(o, n); } $("ayuda").textContent = "ΔX " + nfmt(d[0]) + " · ΔY " + nfmt(d[1]) + (orto ? "" : " · Shift: ortho"); pedir(); return true;
    },
    sube() {
      if (caja) { const c = cajaPts(caja); if (c[2] - c[0] > 2 / escPx()) for (const o of cand()) vert(o).forEach((q, i) => { if (q[0] >= c[0] && q[0] <= c[2] && q[1] >= c[1] && q[1] <= c[3]) { const s = S.get(o) || new Set(); s.add(i); S.set(o, s); } }); caja = null; pedir(); return; }
      if (drag) { const h = drag.hecho; drag = null; snapPt = null; if (h) cambiado(); ayuda(); pedir(); }
    },
    pinta() {
      for (const o of sel()) if (!S.has(o)) for (const q of vert(o)) tirador(q); for (const [o, s] of S) vert(o).forEach((q, i) => tirador(q, s.has(i)));
      if (caja) { const a = ptVista(caja[0]), b = ptVista(caja[1]); ctx.strokeStyle = "rgb(0,64,255)"; ctx.setLineDash([4, 3]); ctx.lineWidth = 1; ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])); ctx.setLineDash([]); }
    }
  };
})();

/* ---- cotas de radio, diámetro y ángulo */
function arcoCerca(p) {
  let m = null, md = 10 / escPx(); escalaPintado = escalaAct();
  const mira = o => { if (o.t === "grupo") { o.objetos.forEach(mira); return; } if (o.t === "simbolo") { expandeSimbolo(o, escalaPintado).forEach(mira); return; } if (!["circulo", "arco", "polilinea", "rect"].includes(o.t)) return; for (const pr of primDe(o).P) if (pr.a && tEnArcoCompleto(pr.a, p) <= 1 + 1e-6) { const d = Math.abs(dist(p, pr.a.c) - pr.a.r); if (d < md) { md = d; m = {c: pr.a.c.slice(), r: pr.a.r}; } } };
  objetosVisiblesEdit().forEach(mira); return m;
}
function segCerca(p) { let m = null, md = 10 / escPx(); escalaPintado = escalaAct(); for (const o of objetosVisiblesEdit()) { if (o.t === "imagen") continue; for (const s of segmentosObj(o)) { const d = distSeg(p, s[0], s[1]); if (d < md) { md = d; m = s; } } } return m; }
const nuevaCota = o => Object.assign({clase: "Dimension", pt: 6}, o);
function cotaRadio(p, diam) { const d = dist(hx.c, p); return nuevaCota({t: "cotar", c: hx.c.slice(), r: hx.r, ang: grad(Math.atan2(p[1] - hx.c[1], p[0] - hx.c[0])), ext: Math.max(0, d - hx.r), ...(diam ? {diam: true} : {})}); }
function cotaAngulo(p) {
  const a = s => grad(Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0])), m = x => ((x % 360) + 360) % 360, R = [a(hx.s1), a(hx.s1) + 180, a(hx.s2), a(hx.s2) + 180].map(m).sort((x, y) => x - y), g = m(grad(Math.atan2(p[1] - hx.x[1], p[0] - hx.x[0])));
  let i = R.findIndex((r, k) => g >= r && (k === 3 || g < R[k + 1])); if (i < 0) i = 3; return nuevaCota({t: "cotang", c: hx.x.slice(), r: dist(hx.x, p), ini: R[i], barrido: m(R[(i + 1) % 4] - R[i])});
}
function clicCotaRadio(p, diam) { if (!hx.c) { const m = arcoCerca(p); if (!m) { toast("Click a circle or an arc"); return; } hx = m; pts = [p]; ayuda(); return; } const o = cotaRadio(p, diam); marca(); añade(o); hx = {}; pts = []; tmp = null; cambiado(); ayuda(); }
/* ---- Callout */
async function pideLlamada(o) {
  const r = await dialogo("Callout", '<textarea name="txt" rows="4" style="width:100%">' + esc(o.txt || "") + '</textarea><label>Text Size (pt)<input name="pt" value="' + nfmt(o.pt || 6) + '" inputmode="decimal"></label><label>Marker<select name="punta">' + [["punto", "Dot"], ["flecha", "Arrow"], ["nada", "None"]].map(([k, t]) => '<option value="' + k + '"' + ((o.punta || "punto") === k ? " selected" : "") + '>' + t + '</option>').join("") + '</select></label>', [["Cancel", null], ["OK", 1]], m => setTimeout(() => m.querySelector("textarea").focus(), 40));
  if (!r || !r.f.txt.trim()) return null; return Object.assign(o, {txt: r.f.txt.replace(/\s+$/, ""), pt: pnum(r.f.pt) > 0 ? pnum(r.f.pt) : 6, punta: r.f.punta});
}
async function editaLlamada(o) { const c = await pideLlamada(clon(o)); if (!c) return; marca(); Object.assign(o, c); opt.punta = c.punta; guardaOpt(); cambiado(); }

const inpM = (id, k, def) => '<input data-hx="' + k + '" id="' + id + '" value="' + nfmt(opt[k] === undefined ? def : opt[k]) + '" inputmode="decimal">';
const modosM = (k, def, l) => '<span class="mbt">' + l.map(([v, t]) => '<button class="btn" data-hm="' + k + '" data-v="' + v + '" aria-pressed="' + ((opt[k] || def) === v) + '">' + t + '</button>').join("") + '</span>';
const hilo = p => [{t: "linea", clase: "l-dotted", a: pts[0], b: p}];
const HX = {
  empalme: {clic: p => esquina(p, false), tmp: () => null, ayuda: () => hx.o1 ? "Second line or side" : "First line or side (the part you click is kept)", modo: () => "Radius " + inpM("hxR", "radioEmp", 100)},
  chaflan: {clic: p => esquina(p, true), tmp: () => null, ayuda: () => hx.o1 ? "Second line or side" : "First line or side", modo: () => "First " + inpM("hx1", "chaf1", 100) + " Second " + inpM("hx2", "chaf2", opt.chaf1 === undefined ? 100 : opt.chaf1)},
  partir: {clic: partir, tmp: p => pts.length ? hilo(p) : null, ayuda: () => opt.modoPartir === "linea" ? pts.length ? "End of the cutting line" : "Start of the cutting line (cuts the selection, or everything it crosses)" : "Click the point where to split", modo: () => modosM("modoPartir", "punto", [["punto", "Point Split"], ["linea", "Line Split"]])},
  conectar: {clic: conectar, tmp: p => pts.length ? hilo(p) : null, ayuda: () => hx.o1 ? (opt.modoCon || "uno") === "uno" ? "Object to reach" : "Second line, near the end to connect" : "Line to extend or trim, near the end to connect", modo: () => modosM("modoCon", "uno", [["uno", "Single"], ["dos", "Dual"], ["combina", "Dual Combine"]])},
  moverpts: {clic: moverPuntos, tmp: p => pts.length ? hilo(p).concat(sel().slice(0, 300).map(o => mueveObj(clon(o), p[0] - pts[0][0], p[1] - pts[0][1]))) : null, ayuda: () => pts.length ? "To point" : "From point (with the objects selected)", modo: () => "Duplicates " + inpM("hxD", "mpDup", 0) + ' <label><input type="checkbox" data-hc="mpRep"' + (opt.mpRep ? " checked" : "") + "> Distribute in the distance</label>"},
  reformar: {clic() {}, tmp: () => null, ayuda: () => "Drag a vertex or a side · or drag a marquee over several vertices and then drag them together · Shift: add, ortho"},
  corte: {clic(p) { if (pts.length && dist(pts[0], p) < 1) return; pts.push(p); if (pts.length === 3) { let [a, b, c] = pts; const s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (s < 0) [a, b] = [b, a]; pts = []; tmp = null; ponHerr("sel"); creaSeccion(a, b); return; } ayuda(); }, tmp: p => pts.length === 1 ? [{t: "linea", clase: "l-dashed", a: pts[0], b: p}] : pts.length === 2 ? (() => { let [a, b] = pts; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0) [a, b] = [b, a]; return marcaCorte(a, b, "", escalaAct()).objetos; })() : null, ayuda: () => ["Section line: first point", "Second point", "Click on the side to look towards"][pts.length] || ""},
  medir: {clic(p) { pts.push(p); ayuda(); }, tmp: p => [{t: "polilinea", clase: "l-dotted", cerrada: false, v: pts.concat([p])}], ayuda() { const q = cursorUlt && pts.length ? puntoCursor(...cursorUlt) : null, v = q ? pts.concat([q]) : pts, n = v.length; if (n < 2) return "Tape Measure: first point"; const L = v.slice(1).map((x, i) => dist(x, v[i])), a = v[n - 2], b = v[n - 1]; return "Length " + nfmt(L[L.length - 1]) + " · ΔX " + nfmt(Math.abs(b[0] - a[0])) + " · ΔY " + nfmt(Math.abs(b[1] - a[1])) + " · Angle " + nfmt((grad(Math.atan2(b[1] - a[1], b[0] - a[0])) + 360) % 360) + "°" + (n > 2 ? " · Total " + nfmt(L.reduce((x, y) => x + y, 0)) : "") + ""; }},
  cotarad: {clic: p => clicCotaRadio(p, false), tmp: p => hx.c ? [cotaRadio(p, false)] : null, ayuda: () => hx.c ? "Place the dimension" : "Click a circle or an arc"},
  cotadiam: {clic: p => clicCotaRadio(p, true), tmp: p => hx.c ? [cotaRadio(p, true)] : null, ayuda: () => hx.c ? "Place the dimension" : "Click a circle or an arc"},
  cotaang: {clic(p) { if (!hx.s1) { const s = segCerca(p); if (!s) { toast("Click a straight side"); return; } hx = {s1: s}; pts = [p]; } else if (!hx.x) { const s = segCerca(p), x = s && cruce(hx.s1[0], hx.s1[1], s[0], s[1], true); if (!x) { toast(s ? "They are parallel" : "Click a straight side"); return; } hx.s2 = s; hx.x = [x[0], x[1]]; } else { const o = cotaAngulo(p); marca(); añade(o); hx = {}; pts = []; tmp = null; cambiado(); } ayuda(); }, tmp: p => hx.x ? [cotaAngulo(p)] : null, ayuda: () => hx.x ? "Place the dimension" : hx.s1 ? "Second side" : "First side of the angle"},
  llamada: {async clic(p) { if (!pts.length) { pts = [p]; ayuda(); return; } const o = {t: "llamada", clase: "l-text", p: pts[0], q: [p[0], p[1]], txt: "", pt: 6, punta: opt.punta || "punto"}; pts = []; tmp = null; const c = await pideLlamada(o); if (c) { opt.punta = c.punta; guardaOpt(); marca(); añade(c); selec.clear(); selec.add(listaEdit()[listaEdit().length - 1]); cambiado(); } ayuda(); pedir(); }, tmp: p => pts.length ? [{t: "llamada", clase: "l-text", p: pts[0], q: p, txt: "Text", pt: 6, punta: opt.punta || "punto"}] : null, ayuda: () => pts.length ? "Where the text goes" : "Point to mark"},
};
function ataModoHX(m) {
  Obra.ataModo(m);
  m.querySelectorAll("[data-hx]").forEach(i => i.onchange = () => { const v = pnum(i.value); if (isFinite(v) && v >= 0) { opt[i.dataset.hx] = v; guardaOpt(); actualizaTmp(); } else i.value = nfmt(opt[i.dataset.hx] || 0); });
  m.querySelectorAll("[data-hc]").forEach(i => i.onchange = () => { opt[i.dataset.hc] = i.checked; guardaOpt(); });
  m.querySelectorAll("[data-hm]").forEach(b => b.onclick = () => { opt[b.dataset.hm] = b.dataset.v; guardaOpt(); hx = {}; pts = []; tmp = null; pintaModo(); ayuda(); pedir(); });
}

/* ---- Duplicate Array: en línea, en cuadrícula o en círculo */
async function dlgMatriz() {
  if (!sel().length) { toast("Select the objects to duplicate"); return; } const a = Object.assign({tipo: "lin", n: 3, x: 1000, y: 0, cols: 3, filas: 2, dx: 1000, dy: 1000, nc: 6, ang: 60, girar: true}, opt.matriz || {}), c0 = centroSel();
  const c = (k, t, v) => '<label>' + t + '<input name="' + k + '" value="' + nfmt(v) + '" inputmode="decimal"></label>';
  const r = await dialogo("Duplicate Array", '<label>Shape<select name="tipo">' + [["lin", "Linear Array"], ["rec", "Rectangular Array"], ["cir", "Circular Array"]].map(([k, t]) => '<option value="' + k + '"' + (a.tipo === k ? " selected" : "") + '>' + t + '</option>').join("") + '</select></label>' +
    '<div data-m="lin">' + c("n", "Number of Duplicates", a.n) + c("x", "X Offset (mm)", a.x) + c("y", "Y Offset (mm)", a.y) + '</div><div data-m="rec">' + c("cols", "Columns", a.cols) + c("filas", "Rows", a.filas) + c("dx", "Distance Between Columns (mm)", a.dx) + c("dy", "Distance Between Rows (mm)", a.dy) + '</div>' +
    '<div data-m="cir">' + c("nc", "Total Number of Objects", a.nc) + c("ang", "Angle Between Objects (degrees)", a.ang) + c("ccx", "Center X (mm)", a.ccx === undefined ? r3(c0[0]) : a.ccx) + c("ccy", "Center Y (mm)", a.ccy === undefined ? r3(c0[1] - 1000) : a.ccy) + '<label><input type="checkbox" name="girar"' + (a.girar ? " checked" : "") + '> Rotate Duplicates</label></div>', [["Cancel", null], ["OK", 1]],
    m => { const s = m.querySelector("[name=tipo]"), v = () => m.querySelectorAll("[data-m]").forEach(d => d.hidden = d.dataset.m !== s.value); s.onchange = v; v(); });
  if (!r) return; for (const k of ["n", "x", "y", "cols", "filas", "dx", "dy", "nc", "ang", "ccx", "ccy"]) { const v = pnum(r.f[k]); if (isFinite(v)) a[k] = v; } a.tipo = r.f.tipo; a.girar = r.f.girar; opt.matriz = a; guardaOpt();
  const T = []; if (a.tipo === "lin") for (let i = 1; i <= a.n; i++) T.push([a.x * i, a.y * i]); if (a.tipo === "rec") for (let f = 0; f < a.filas; f++) for (let k = 0; k < a.cols; k++) if (f || k) T.push([a.dx * k, a.dy * f]);
  if (a.tipo === "cir") for (let i = 1; i < a.nc; i++) T.push({ang: a.ang * i}); if (T.length * sel().length > 5000) { toast("Too many objects (" + T.length * sel().length + ")"); return; }
  marca(); const base = sel(), nuevos = []; for (const t of T) for (const o of base) { let x = clon(o); x.id = nid(); delete x.bloq; if (t.ang === undefined) x = mueveObj(x, t[0], t[1]); else { const R = M.girar([a.ccx, a.ccy], t.ang); if (a.girar) x = transformar(x, R); else { const p = mAp(R, c0); x = mueveObj(x, p[0] - c0[0], p[1] - c0[1]); } } listaEdit().push(x); nuevos.push(x); }
  nuevos.forEach(o => selec.add(o)); cambiado(); toast(nuevos.length + " duplicates");
}

/* ---- editar un símbolo en su sitio: se abre uno, se cambia, y al salir cambian todos */
function inversa(m) { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; }
const editandoSimbolo = () => pilaGrupo.some(g => g._sim || g._sol);
function editaSimbolo(o) {
  if (editandoSimbolo()) { toast("Finish the symbol you are editing first"); return; } const l = listaEdit(), i = l.indexOf(o), def = (D.simbolos || {})[o.nombre]; if (i < 0 || !def) return; const e = escalaAct();
  marca(); const g = {id: nid(), t: "grupo", clase: o.clase, objetos: expandeSimbolo(o, e).map((x, k) => { x.id = nid(); if (!def.objetos[k].clase || def.objetos[k].clase === "None") x._cn = true; return x; }), _sim: {inst: clon(o), e}};
  l[i] = g; pilaGrupo.push(g); selec.clear(); ponHerr("sel"); pintaTodo(); toast("Editing symbol «" + o.nombre + "»: Exit Group to update all of them", 4000);
}
function cierraSimbolo(g) {
  const {inst, e} = g._sim, def = D.simbolos[inst.nombre], inv = inversa(matSimbolo(inst, e)), k = inst.escala || 1;
  def.objetos = g.objetos.map(x => { const pt = x.pt, cn = x._cn && x.clase === (inst.clase || x.clase), y = transformar(clon(x), inv); if (pt) y.pt = r3(pt / k); if (cn) y.clase = "None"; delete y.id; delete y._cn; return y; });
  const buscar = l => { const i = l.indexOf(g); if (i >= 0) { l[i] = inst; return true; } return l.some(o => o.t === "grupo" && buscar(o.objetos)); };
  for (const c of D.capas) if (buscar(c.objetos)) return inst; for (const h of D.hojas) { if (buscar(h.objetos || [])) return inst; for (const v of h.viewports || []) if (buscar(v.anotaciones || [])) return inst; } return inst;
}

/* ---- Edit Solid: se abre la suma, la resta o la intersección, se cambian sus piezas y al salir se vuelve a calcular */
function piezasSolido(o) { if (o.aristas) return [o.a]; const l = x => x.t === "solido" && x.op === o.op && !x.aristas ? piezasSolido(x) : [x]; return o.op === "resta" ? l(o.a).concat([o.b]) : l(o.a).concat(l(o.b)); }
function editaSolido(o) {
  if (o.t === "superficie" && !o.de) { if (window.Tres) { if (!Tres.abierto()) Tres.abrir(); Tres.pon3("puntos"); } return; }
  if (editandoSimbolo()) { toast("Finish what you are editing first"); return; } const l = listaEdit(), i = l.indexOf(o); if (i < 0 || o.bloq) return; marca();
  const g = {id: o.id, t: "grupo", clase: o.clase, objetos: (o.t === "superficie" ? clon(o.de.c).map(c => Nurbs.curva(c, o)) : piezasSolido(clon(o))).map(x => { x.id = nid(); x.clase = x.clase || o.clase; if (!["extrusion", "curva3"].includes(x.t) && window.Tres) Tres.planta(x); return x; }), _sol: {o: clon(o)}};
  l[i] = g; pilaGrupo.push(g); selec.clear(); ponHerr("sel"); pintaTodo(); toast(o.t === "superficie" ? "Editing its curves" + (o.de.tipo === "camino" ? ": the path and the profile" : "") + ". Exit Group to finish" : o.op === "resta" ? "Editing the solid: the first piece is the body and the others are subtracted. Exit Group to finish" : "Editing the solid: Exit Group to finish", 5000);
}
function cierraSolido(g) {
  if (g._sol.o.t === "superficie") return cierraSuperficie(g);
  const {o} = g._sol, l = g.objetos.filter(x => ["extrusion", "solido", "barrido", "superficie"].includes(x.t)), sueltos = g.objetos.filter(x => !l.includes(x)); let n = null; const lim = x => { x = clon(x); delete x.id; delete x.plano; return x; };
  if (o.aristas) { if (l.length) { n = Object.assign({}, o, {a: lim(l[0])}); delete n.cuch; delete n.plano; Tres.planta(n); } sueltos.push(...l.slice(1)); }
  else if (l.length > 1) { n = Tres.booleana(o.op, l.map(lim)); for (const k of ["clase", "lw", "linea", "pluma", "relleno", "nombre", "material"]) if (o[k] !== undefined) n[k] = o[k]; } else if (l.length) n = clon(l[0]);
  if (n) n.id = o.id; const buscar = L => { const i = L.indexOf(g); if (i >= 0) { L.splice(i, 1, ...[n].filter(Boolean), ...sueltos); return true; } return L.some(x => x.t === "grupo" && buscar(x.objetos)); }; for (const c of D.capas) if (buscar(c.objetos)) break; return n;
}
function cierraSuperficie(g) {
  const {o} = g._sol, l = g.objetos.filter(x => ["linea", "polilinea", "rect", "circulo", "ovalo", "arco", "curva3"].includes(x.t)), sueltos = g.objetos.filter(x => !l.includes(x)); let n = clon(o);
  const de = Object.assign({}, o.de, {c: l.map(x => Nurbs.aCurva(x, 0))}); let r = null; try { if (l.length >= 2) r = Nurbs.haz(de); } catch (e) { console.error(e); } if (r) { Object.assign(n, r, {de}); Tres.planta(n); } else toast("The surface could not be worked out with those curves: it stays as it was");
  const buscar = L => { const i = L.indexOf(g); if (i >= 0) { L.splice(i, 1, n, ...sueltos); return true; } return L.some(x => x.t === "grupo" && buscar(x.objetos)); }; for (const c of D.capas) if (buscar(c.objetos)) break; return n;
}
/* ---- Sweep: un perfil cerrado gira alrededor de un eje. El eje es un Locus elegido con el perfil o, si no, su borde izquierdo */
async function barrer() {
  const p = sel().find(o => ["rect", "circulo", "ovalo", "polilinea"].includes(o.t) && (o.t !== "polilinea" || o.cerrada)), e = sel().find(o => o.t === "locus"); if (!p) { toast("Select a closed profile (and a locus for the axis, if it is not its left edge)"); return; }
  const r = await pideNum("Create Sweep", [["ini", "Start Angle (degrees)", 0], ["ang", "Arc Angle (degrees)", 360], ["z", "Bottom Z (mm)", 0]]); if (!r || !(r.ang > 0)) return; const v = dedup(poliAprox(p)); if (dist(v[0], v[v.length - 1]) < 1e-6) v.pop(); const c = cajaPts(v), x0 = e ? e.p[0] : c[0], y0 = c[1]; let q = v.map(a => [r3(a[0] - x0), r3(a[1] - y0)]);
  if (q.every(a => a[0] <= 1e-6)) q = q.map(a => [-a[0], a[1]]); if (q.some(a => a[0] < -1e-6)) { toast("The axis crosses the profile: put the locus to one side"); return; }
  marca(); const o = {id: nid(), t: "barrido", clase: p.clase, v: q, c: [r3(x0), r3(e ? e.p[1] : y0)], z0: r.z, ini: r.ini, ang: Math.min(360, r.ang)}; for (const k of ["lw", "linea", "pluma", "relleno", "nombre"]) if (p[k] !== undefined) o[k] = clon(p[k]); const l = listaEdit(); l.splice(l.indexOf(p), 1, o); if (e) l.splice(l.indexOf(e), 1); if (window.Tres) Tres.planta(o); selec.clear(); selec.add(o); cambiado(); toast("Sweep created: View › Right Isometric to see it in 3D");
}
async function mover3D() { const s = sel(); if (!s.length) { toast("Select the objects to move"); return; } const r = await pideNum("Move 3D", [["x", "X (mm)", 0], ["y", "Y (mm)", 0], ["z", "Z (mm)", 0]]); if (!r || !(r.x || r.y || r.z)) return; marca(); for (const o of s) { if (o.bloq) continue; mueveObj(o, r.x, r.y); subeObj(o, r.z); } cambiado(); }

/* ---- tramas propias: a partir de otra, con otra escala, ángulo y grosor (van en el dibujo y pasan al .vwx con su nombre) */
const nombresTrama = () => { const p = Object.keys((D.recursos || {}).tramas || {}), b = Object.keys(BIB.tramas).filter(t => (BIB.tramas[t].estado || "").startsWith("exacta") && !p.includes(t)); return p.concat(b.sort((a, c) => (/^arv/.test(c) - /^arv/.test(a)) || a.localeCompare(c))); };
const defTrama = n => ((D.recursos || {}).tramas || {})[n] || BIB.tramas[n];
function tramaDe(base, f, ang, lw) {
  const t = clon(defTrama(base)), g = rad(ang); return {unidad: t.unidad, estado: "exacta", base, escala: f, angulo: ang, niveles: t.niveles.map(n => { const o = [n.o[0] * f, n.o[1] * f], x = Object.assign({}, n, {ang: n.ang + ang, o: [o[0] * Math.cos(g) - o[1] * Math.sin(g), o[0] * Math.sin(g) + o[1] * Math.cos(g)], esp: n.esp * f, desfase: (n.desfase || 0) * f}); if (n.periodo) { x.periodo = n.periodo * f; x.guion = n.guion * f; } if (lw > 0) x.lw = lw; return x; })};
}
function pintaMuestra(cv2, def) {
  const x = cv2.getContext("2d"), k = 6; x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#fff"; x.fillRect(0, 0, cv2.width, cv2.height); const n = "\u0000muestra", w = cv2.width / k, h = cv2.height / k, L = lienzoCanvas(x), u = def.unidad === "mundo" ? escalaAct() : 1;
  D.recursos = D.recursos || {}; const T0 = D.recursos.tramas; D.recursos.tramas = {[n]: def}; try { for (const [a, b, lw, c] of lineasTrama(n, [0, 0, w * u, h * u], 1) || []) { L.moveTo([a[0] / u * k, a[1] / u * k]); L.lineTo([b[0] / u * k, b[1] / u * k]); L.stroke(Math.max(lw || 0.05, 0.05) * k, null, c && c.length ? c : [0, 0, 0], true); } } finally { if (T0) D.recursos.tramas = T0; else delete D.recursos.tramas; if (!Object.keys(D.recursos).length) delete D.recursos; }
}
async function nuevaTrama(base) {
  const l = nombresTrama(), b0 = l.includes(base) ? base : l[0], ed = !!((D.recursos || {}).tramas || {})[base] && ((D.recursos.tramas[base] || {}).base), d0 = ed ? D.recursos.tramas[base] : null;
  const r = await dialogo(ed ? "Edit Hatch" : "New Hatch", '<label>Name<input name="n" value="' + esc(ed ? base : b0 + " x2") + '"></label><label>Based on<select name="b">' + l.filter(t => !ed || t !== base).map(t => '<option' + (t === (ed ? d0.base : b0) ? " selected" : "") + '>' + esc(t) + '</option>').join("") + '</select></label><label>Scale<input name="f" value="' + nfmt(ed ? d0.escala : 2) + '" inputmode="decimal"></label><label>Rotation (degrees)<input name="a" value="' + nfmt(ed ? d0.angulo : 0) + '" inputmode="decimal"></label><label>Line Weight (mm, empty: as the original)<input name="lw" value="' + (ed && d0.lw ? nfmt(d0.lw) : "") + '" inputmode="decimal"></label><canvas class="muestraT" width="380" height="110"></canvas>', [["Cancel", null], ["OK", 1]],
    m => { const q = n => m.querySelector("[name=" + n + "]"), p = () => { const f = pnum(q("f").value); if (f > 0) pintaMuestra(m.querySelector("canvas"), tramaDe(q("b").value, f, pnum(q("a").value) || 0, pnum(q("lw").value))); }; ["b", "f", "a", "lw"].forEach(n => q(n).oninput = p); p(); });
  if (!r) return null; const n = r.f.n.trim(), f = pnum(r.f.f), lw = pnum(r.f.lw); if (!n || !(f > 0)) return null; if (BIB.tramas[n] || (!(ed && n === base) && ((D.recursos || {}).tramas || {})[n])) { toast("There is already a hatch «" + n + "»"); return null; }
  marca(); D.recursos = D.recursos || {}; D.recursos.tramas = D.recursos.tramas || {}; const t = tramaDe(r.f.b, f, pnum(r.f.a) || 0, lw); if (lw > 0) t.lw = lw; D.recursos.tramas[n] = t;
  if (ed && n !== base) { delete D.recursos.tramas[base]; const c = o => { if (o.relleno && o.relleno.trama === base) o.relleno.trama = n; }; recorreTodo(c); for (const x of Object.values(D.clases || {})) c(x); for (const h of D.hojas) for (const v of h.viewports || []) for (const x of Object.values(v.estilos || {})) c(x); for (const s of Object.values(D.simbolos || {})) s.objetos.forEach(c); }
  cambiado(); return n;
}
