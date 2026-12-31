"use strict";
/* ops.js · operaciones de la app de dibujo arrova. La misma lista la usan las herramientas de la app (muros, aberturas,
   espacios) y Claude (servidor MCP en Supabase, que carga nucleo.js + muros.js + ops.js). Cada lote de operaciones se aplica
   entero o no se aplica; nunca se toca un objeto bloqueado. Además: describir, comprobar, SVG y segmentos del plano de fondo. */
/* ---- Purge › líneas encima de otras. Se pinta cada capa en un lienzo que apunta los trazos y los rellenos en su orden, en la capa de diseño y en cada viewport que la
   enseña (con sus clases y atributos), y solo se quita una línea si en todos queda igual de dibujada por lo que tiene debajo o encima en su misma lista. Dos líneas iguales que se montan a
   trozos se hacen una. vistas: [{e, clvp, ve(clase)}]; otras: también las de una clase que no es de grosor (l-0.05…) tapadas por otra clase */
const SOL = {llaves: new Set(["id", "t", "clase", "a", "b", "v", "cerrada", "c", "r", "ini", "barrido", "lw", "linea", "pluma", "relleno"]), tapan: new Set(["linea", "polilinea", "rect", "arco", "circulo", "muro"]), grosor: /^(?:[^-]+-)?l-(\d|dotted$|dashed$)/, muebles: /mobil|mueble|furniture|sanitar|aparato/i};
function trazosLista(l, x) {
  const tr = [], re = []; let z = 0, de = null, cam = [], p0 = null, u = null;
  const L = {moveTo(p) { p0 = u = p; cam.push([p]); }, lineTo(p) { if (!u) return L.moveTo(p); cam[cam.length - 1].push(p); u = p; }, bez(a, b, c) { const q = ptsBez([u, a, b, c], 8); for (let i = 1; i < q.length; i++) { q[i].curva = 1; cam[cam.length - 1].push(q[i]); } u = c; }, close() { if (cam.length && p0) { cam[cam.length - 1].push(p0); u = p0; } },
    stroke(w, dash, col, fina) { if (fina) { L.discard(); return; } z++; for (const s of cam) for (let i = 1; i < s.length; i++) if (!s[i].curva) { const a = s[i - 1], b = s[i], d = dist(a, b); if (d > 1e-6) tr.push({a, b, d, w, k: dash ? dash.map(r3).join() : "", col: col.join(), z, de}); } L.discard(); },
    fillSolid() { z++; const an = cam.filter(s => s.length > 2); if (an.length) re.push({an, z, c: cajaPts(an.flat())}); L.discard(); }, discard() { cam = []; p0 = u = null; }, clip() { L.discard(); }, save() {}, restore() { L.discard(); }, texto() {}, trama() { L.discard(); }};
  const T = p => [p[0], p[1]], ve = o => (x.ve ? x.ve(o.clase || "l-0.05") : true) && !o.estudio, F0 = FAC, C0 = CLVP; FAC = facVP(null); CLVP = x.clvp || null;
  try {
    let W = l.filter(o => o.t === "muro" && !o.estudio);              // de los muros, su contorno
    if (W.length) { de = {t: "muro"}; if (W.some(w => w.arco)) W = rectos(W); const G = geoMuros(W); if (G.grupos.length) { const P = gruposPintado(G, x.e, w => ve(w._de || w) ? {} : {oculto: true}); for (const g of P) { const gu = guionesDe(g.at.linea); if (gu !== "sin") for (const c of trazosContorno(g, P)) { c.v.forEach((q, i) => i ? L.lineTo(q) : L.moveTo(q)); if (c.cerrado) L.close(); L.stroke(g.lw, gu, g.at.pluma); } } } for (const s of tr) s.muro = 1; }
    for (const o of l) { if (o.t === "muro" && !o.estudio || o.t === "imagen" || !ve(o)) continue; de = o; const n = tr.length; pintaObj(L, o, T, 1, x.e, {}); L.discard(); if (o.t === "arco" || o.t === "circulo") { const at = atrib(o), g = guionesDe(at.linea); if (g !== "sin") { z++; tr.length = n; tr.push({arco: o, w: at.lw, k: g ? g.map(r3).join() : "", col: (at.pluma).join(), z, de}); } } }
  } finally { FAC = F0; CLVP = C0; }
  return {tr, re};
}
function quitaSolapes(l, nombre, vistas, otras, son) {
  const lib = o => !o.bloq && !o.estudio && !o.caj && Object.keys(o).every(k => SOL.llaves.has(k) || k.charAt(0) === "_" || o[k] === undefined || o[k] === null || o[k] === false), cand = o => (o.t === "linea" || o.t === "arco" || o.t === "polilinea" && !o.cerrada) && lib(o), cl = o => o.clase || "l-0.05";
  if (l.filter(o => SOL.tapan.has(o.t)).length < 2 || !l.some(cand)) return;
  // vistas que pintan lo mismo, una vez
  const clases = [...new Set(l.map(cl))], ya = new Set(); vistas = vistas.filter(x => { const k = JSON.stringify([x.e, x.clvp || 0, clases.map(c => x.ve ? x.ve(c) : true)]); return !ya.has(k) && ya.add(k); });
  for (let vuelta = 0; vuelta < 12; vuelta++) {
    const largo = new Map(), V = vistas.map(x => {
      const R = trazosLista(l, x), tol = Math.min(0.5, 0.01 * x.e), P = Math.max(1, 20 * x.e), M_ = new Map(), por = new Map(), A = [];
      // los trazos, por su recta: ángulo y distancia al origen (en casillas, para mirar solo los que pueden coincidir)
      for (const s of R.tr) { if (!por.has(s.de)) por.set(s.de, []); por.get(s.de).push(s); if (s.arco) { A.push(s); continue; } s.c = cajaPts([s.a, s.b]); const n = Math.max(1, Math.ceil(s.d / P)); let u = ""; for (let i = 0; i <= n; i++) { const k = Math.floor((s.a[0] + (s.b[0] - s.a[0]) * i / n) / P) + "," + Math.floor((s.a[1] + (s.b[1] - s.a[1]) * i / n) / P); if (k !== u) { u = k; if (!M_.has(k)) M_.set(k, []); M_.get(k).push(s); } } }
      const cerca = s => { const S = new Set(), n = Math.max(1, Math.ceil(s.d / P)); for (let i = 0; i <= n; i++) { const X = Math.floor((s.a[0] + (s.b[0] - s.a[0]) * i / n) / P), Y = Math.floor((s.a[1] + (s.b[1] - s.a[1]) * i / n) / P); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const q of M_.get((X + a) + "," + (Y + b)) || []) S.add(q); } return S; };
      return Object.assign(R, {tol, por, cerca, A});
    });
    const fuera = new Set();
    // ¿el trazo s se ve igual sin él? tramos de s que tapan otros: {t0, t1, q}
    const rel = (s, q, tol) => { const ux = (s.b[0] - s.a[0]) / s.d, uy = (s.b[1] - s.a[1]) / s.d, h = p => (p[0] - s.a[0]) * uy - (p[1] - s.a[1]) * ux, t = p => (p[0] - s.a[0]) * ux + (p[1] - s.a[1]) * uy; let t0 = t(q.a), t1 = t(q.b), h0 = h(q.a), h1 = h(q.b); if (t0 > t1) [t0, t1, h0, h1] = [t1, t0, h1, h0]; const x0 = Math.max(0, t0), x1 = Math.min(s.d, t1); if (x1 - x0 < -tol || t1 - t0 < 1e-9) return null; const H = x => h0 + (h1 - h0) * (x - t0) / (t1 - t0); if (x1 <= x0 || Math.abs(H(x0)) > tol || Math.abs(H(x1)) > tol) return null; return {t0: x0, t1: x1, ini: t0, fin: t1}; };
    const relleno = (X, p, z0, z1) => X.re.some(f => f.z > z0 && f.z < z1 && p[0] >= f.c[0] - X.tol && p[0] <= f.c[2] + X.tol && p[1] >= f.c[1] - X.tol && p[1] <= f.c[3] + X.tol && (f.an.reduce((d, a) => dentro(p, a) ? !d : d, false) || f.an.some(a => a.some((q, i) => i && distSeg(p, a[i - 1], q) < X.tol))));
    const igual = (o, s, q) => {                   // ¿puede q (de otro objeto) hacer innecesario a s?
      if (q.de === o || fuera.has(q.de) || !SOL.tapan.has(q.de.t) || q.w < s.w - 1e-6) return false; const c = q.muro ? "" : cl(q.de);
      if (c !== cl(o)) { if (!otras && !SOL.grosor.test(cl(o))) return false; if (SOL.muebles.test(c)) return false; }
      if (q.k !== "") return q.k === s.k && q.col === s.col && Math.abs(q.w - s.w) < 1e-6; return q.z > s.z || q.col === s.col;
    };
    const tramos = (X, o, s) => {
      const out = [], en = t => [s.a[0] + (s.b[0] - s.a[0]) * t / s.d, s.a[1] + (s.b[1] - s.a[1]) * t / s.d], Q = []; for (const q of X.cerca(s)) if (q.de !== o && !fuera.has(q.de)) { const r = rel(s, q, X.tol); if (r) Q.push([q, r]); }
      for (const [q, r] of Q) { if (!igual(o, s, q)) continue; if (q.z < s.z) { const m = [0.02, 0.35, 0.65, 0.98].map(f => en(r.t0 + (r.t1 - r.t0) * f)); if (m.some(p => relleno(X, p, q.z, s.z)) || Q.some(([p, y]) => p.z > q.z && p.z < s.z && p.col !== s.col && y.t0 < r.t1 - X.tol && y.t1 > r.t0 + X.tol)) continue; } out.push(Object.assign(r, {q})); }
      return out.sort((a, b) => a.t0 - b.t0);
    };
    const cubierto = (X, o, s) => {
      if (s.arco) { const vu = o => Math.abs(o.t === "circulo" ? 360 : +o.barrido), a0 = o => o.t === "circulo" ? 0 : o.barrido < 0 ? o.ini + o.barrido : +o.ini, g = X.tol / (s.arco.r || 1) * 57.3; return X.A.some(q => { if (!igual(o, s, q) || dist(q.arco.c, s.arco.c) > X.tol || Math.abs(q.arco.r - s.arco.r) > X.tol) return false; if (q.z < s.z && [0.02, 0.35, 0.65, 0.98].some(f => { const w = rad(a0(s.arco) + vu(s.arco) * f); return relleno(X, [s.arco.c[0] + s.arco.r * Math.cos(w), s.arco.c[1] + s.arco.r * Math.sin(w)], q.z, s.z); })) return false; if (vu(q.arco) >= 360 - g) return true; const d = ((a0(s.arco) - a0(q.arco)) % 360 + 360 + g) % 360 - g; return d + vu(s.arco) <= vu(q.arco) + g; }); }
      const R = tramos(X, o, s); if (!R.length) return false; let t = 0; for (const r of R) { if (r.t0 > t + X.tol) return false; t = Math.max(t, r.t1); } return t >= s.d - X.tol;
    };
    const Ls = o => { if (!largo.has(o)) largo.set(o, longitudObj(o) || 0); return largo.get(o); }, C = l.filter(o => cand(o) && !(o.t === "polilinea" && o.v.some(p => p[2]))), orden = new Map(l.map((o, i) => [o, i])); C.sort((a, b) => Ls(a) - Ls(b) || orden.get(a) - orden.get(b));
    let n = 0; for (const o of C) { const P = V.map(X => X.por.get(o)); if (!P.some(p => p)) continue; if (V.every((X, i) => !P[i] || P[i].every(s => cubierto(X, o, s)))) { fuera.add(o); n++; } }
    // líneas iguales que se montan en parte: una sola, en la de encima. Y la línea que sobra por un extremo contra una polilínea abierta igual, se corta ahí
    const mismo = (a, b) => cl(a) === cl(b) && a.lw === b.lw && JSON.stringify([a.linea, a.pluma]) === JSON.stringify([b.linea, b.pluma]), tocada = new Set();
    for (const o of C.slice().reverse()) {
      if (o.t !== "linea" || fuera.has(o) || tocada.has(o)) continue; const i = V.findIndex(X => X.por.get(o)); if (i < 0) continue; const s = V[i].por.get(o)[0], tr = tramos(V[i], o, s).filter(r => mismo(o, r.q.de) && lib(r.q.de) && !tocada.has(r.q.de) && r.t1 - r.t0 > V[i].tol);
      const m = tr.find(r => r.q.de.t === "linea" && (r.ini < -V[i].tol || r.fin > s.d + V[i].tol));
      const en = t => [r3(o.a[0] + (o.b[0] - o.a[0]) * t / s.d), r3(o.a[1] + (o.b[1] - o.a[1]) * t / s.d)];
      if (m) {
        const v = m.q.de, arriba = orden.get(o) > orden.get(v) ? o : v, abajo = arriba === o ? v : o;
        if (V.some(X => { const p = X.por.get(abajo), q = X.por.get(arriba); return p && q && [0.02, 0.35, 0.65, 0.98].some(f => relleno(X, [p[0].a[0] + (p[0].b[0] - p[0].a[0]) * f, p[0].a[1] + (p[0].b[1] - p[0].a[1]) * f], p[0].z, q[0].z)); })) continue;
        const pts = [o.a, o.b, v.a, v.b], par = [0, null, null]; for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) { const d = dist(pts[a], pts[b]); if (d > par[0]) { par[0] = d; par[1] = pts[a]; par[2] = pts[b]; } }
        tocada.add(o); tocada.add(v); fuera.add(abajo); if ((arriba.b[0] - arriba.a[0]) * (par[2][0] - par[1][0]) + (arriba.b[1] - arriba.a[1]) * (par[2][1] - par[1][1]) < 0) par.push(par.splice(1, 1)[0]); arriba.a = [par[1][0], par[1][1]]; arriba.b = [par[2][0], par[2][1]]; n++; continue;
      }
      if (s.k === "") { let a = 0, b = s.d; for (const r of tr) if (r.q.de.t === "polilinea" && !r.q.de.cerrada) { if (r.t0 <= a + V[i].tol) a = Math.max(a, r.t1); } for (const r of tr.slice().reverse()) if (r.q.de.t === "polilinea" && !r.q.de.cerrada && r.t1 >= b - V[i].tol) b = Math.min(b, r.t0); if (b - a > V[i].tol * 2 && (a > 0 || b < s.d)) { const A = a > 0 ? en(a) : o.a, B = b < s.d ? en(b) : o.b; o.a = A; o.b = B; tocada.add(o); for (const r of tr) tocada.add(r.q.de); n++; } }
    }
    if (!n) return; if (fuera.size) { const q = l.filter(o => !fuera.has(o)); l.length = 0; for (const o of q) l.push(o); } son(nombre, n);
  }
}
/* ======================================================================== Purge: quita del documento lo que no se usa. purga(doc, q, x) lo cambia y devuelve
   {clave: {n, l: [nombres]}}. q: claves que se purgan. x: {capa, hoja, clase: lo activo, que se queda; no: ids de capas y hojas que no se tocan; clases: las
   clases a la vista (para las de la biblioteca)}. No toca lo bloqueado ni las capas de fondo. Las clases y los recursos cuentan como usados con que su nombre salga en algún sitio */
const PURGA = [["capas", "Empty Design Layers", 1], ["hojas", "Empty Sheet Layers", 0], ["clases", "Unused Classes", 1], ["clasesBib", "Unused Library Classes", 0], ["simbolos", "Unused Symbols", 1], ["tramas", "Unused Hatches", 1], ["imagenes", "Unused Images", 1],
  ["dobles", "Coincident Duplicate Objects", 1], ["solapes", "Lines on Top of Others", 1], ["solapesCl", "Lines Hidden by Another Class", 0], ["nulos", "Zero-Length and Empty Objects", 1], ["vertices", "Redundant Vertices", 0]];
function purga(doc, q, x) {
  x = x || {}; const Q = new Set(q), no = new Set(x.no || []), out = {}, son = (k, n, c) => { const o = out[k] = out[k] || {n: 0, l: []}; o.n += c || 1; if (n !== undefined && !o.l.includes(n)) o.l.push(n); }, vps = ajenas => (doc.hojas || []).filter(h => no.has(h.id) === !!ajenas).flatMap(h => h.viewports || []);
  // todas las listas de objetos que se pueden tocar, con su nombre
  const VP = (doc.hojas || []).flatMap(h => h.viewports || []).filter(v => !es3DVP(v)), enVP = v => ({e: v.escala || 50, clvp: v.estilos, ve: c => visClaseVP(v, c) !== 2});
  const listas = []; for (const c of doc.capas) if (!c.fondo && !no.has(c.id)) listas.push([c.objetos, c.n, () => [{e: c.escala || 50}].concat(VP.filter(v => !v.capas || !v.capas.length || v.capas.includes(c.n)).map(enVP))]); for (const h of doc.hojas || []) if (!no.has(h.id)) { listas.push([h.objetos || [], "Sheet " + h.n, () => [{e: 1}]]); for (const v of h.viewports || []) listas.push([v.anotaciones || [], "Sheet " + h.n, () => [enVP(v)]]); }
  for (const [n, d] of Object.entries(doc.simbolos || {})) listas.push([d.objetos || [], "Symbol " + n, () => [{e: d.pagina ? 1 : 50}].concat(VP.map(v => Object.assign(enVP(v), d.pagina ? {e: 1} : {})))]);
  const hondo = (l, f) => { for (const o of l) if (o.t === "grupo" && !o.bloq) hondo(o.objetos, f); f(l); };
  if (Q.has("nulos")) {
    const cero = o => { const j = (a, b) => dist(a, b) < 1e-3; switch (o.t) { case "linea": case "cota": case "muro": return j(o.a, o.b); case "rect": return j(o.a, o.b); case "polilinea": return o.v.length < 2 || o.v.every(p => j(p, o.v[0])); case "texto": return !String(o.txt === undefined ? "" : o.txt).trim(); case "grupo": return !o.objetos.length; case "circulo": return !(o.r > 0); case "arco": return !(o.r > 0) || !o.barrido; } return false; };
    for (const [l, n] of listas) hondo(l, l => { for (let i = l.length - 1; i >= 0; i--) if (!l[i].bloq && !l[i].caj && cero(l[i])) { l.splice(i, 1); son("nulos", n); } });
  }
  if (Q.has("dobles")) {
    // el mismo objeto dos veces en el mismo sitio: se queda el de encima
    // (un polígono es el mismo empiece donde empiece y vaya en el sentido que vaya)
    const giraV = v => { let m = null, km = ""; for (const w of [v, v.slice().reverse()]) { let i = 0; w.forEach((p, k) => { const q = w[i], d = Math.round(p[0] * 100) - Math.round(q[0] * 100) || Math.round(p[1] * 100) - Math.round(q[1] * 100); if (d < 0) i = k; }); const x = w.slice(i).concat(w.slice(0, i)), k = JSON.stringify(x.map(p => [Math.round(p[0] * 100), Math.round(p[1] * 100)].concat(p.slice(2)))); if (!m || k < km) { m = x; km = k; } } return m; };
    const cambia = new Map(), limpia = o => { if (typeof o === "number") return Math.round(o * 100) / 100 || 0; if (!o || typeof o !== "object") return o; if (Array.isArray(o)) return o.map(limpia); if (o.t === "linea" && (o.a[0] > o.b[0] || o.a[0] === o.b[0] && o.a[1] > o.b[1])) o = Object.assign({}, o, {a: o.b, b: o.a}); if (o.t === "polilinea" && o.cerrada && !o.zs && Array.isArray(o.v) && o.v.length > 2) o = Object.assign({}, o, {v: giraV(o.v)}); const s = {}; for (const k of Object.keys(o).sort()) if (k !== "id" && k !== "bloq" && k !== "malla" && k !== "lin" && k.charAt(0) !== "_" && !(k === "objetos" && o.t !== "grupo") && o[k] !== undefined && o[k] !== null) s[k] = limpia(o[k]); return s; };
    for (const [l, n] of listas) hondo(l, l => { const ya = new Map(); for (let i = l.length - 1; i >= 0; i--) { const o = l[i]; if (o.t === "terreno" || o.t === "imagen" || o.caj) continue; const k = JSON.stringify(limpia(o)); if (!ya.has(k)) ya.set(k, o); else if (!o.bloq) { cambia.set(o.id, ya.get(k).id); l.splice(i, 1); son("dobles", n); } } });
    if (cambia.size) for (const [l] of listas) hondo(l, l => { for (const o of l) if (o.de && cambia.has(o.de)) o.de = cambia.get(o.de); });
  }
  if (Q.has("solapes") || Q.has("solapesCl")) {
    const D0 = D, M0 = MIVIS; D = doc; MIVIS = null;
    try { for (const k of ["solapes", "solapesCl"]) if (Q.has(k)) for (const [l, n, vistas] of listas) { let vv = null; hondo(l, l => quitaSolapes(l, n, vv || (vv = vistas()), k === "solapesCl", (n, c) => son(k, n, c))); } } finally { D = D0; MIVIS = M0; }
  }
  if (Q.has("vertices")) for (const [l, n] of listas) hondo(l, l => { for (const o of l) {
    if (o.t !== "polilinea" || o.bloq || o.zs || o.v.length < 3) continue; const v = o.v.slice(), min = o.cerrada ? 3 : 2;
    for (let i = o.cerrada ? 0 : 1; i < v.length - (o.cerrada ? 0 : 1) && v.length > min; ) { const p = v[(i + v.length - 1) % v.length], q = v[i], r = v[(i + 1) % v.length]; if (p.length === 2 && q.length === 2 && r.length === 2 && distSeg(q, p, r) < 0.01) v.splice(i, 1); else i++; }
    if (v.length < o.v.length) { son("vertices", n, o.v.length - v.length); o.v = v; }
  } });
  if (Q.has("hojas")) doc.hojas = (doc.hojas || []).filter(h => { if (h.id === x.hoja || no.has(h.id) || (h.viewports || []).length || (h.objetos || []).some(o => !o.caj)) return true; son("hojas", h.n); return false; });
  if (Q.has("capas")) {
    let activa = x.capa; if (!doc.capas.some(c => c.id === activa)) activa = (doc.capas.find(c => c.objetos.length) || doc.capas[0]).id;
    doc.capas = doc.capas.filter(c => { if (c.objetos.length || c.id === activa || no.has(c.id) || vps().some(v => v.capas && v.capas.length === 1 && v.capas[0] === c.n) || vps(true).some(v => (v.capas || []).includes(c.n))) return true; for (const v of vps()) for (const k of ["capas", "capasGris"]) if (v[k]) { v[k] = v[k].filter(n => n !== c.n); if (k === "capasGris" && !v[k].length) delete v[k]; } son("capas", c.n); return false; });
  }
  // los nombres que salen en el documento, sin contar las listas de clases ni las capas de los viewports
  const SALTA = new Set(["txt", "id", "n", "titulo", "capas", "capasGris", "malla", "curvas", "puntos", "lin", "lin3d", "v", "imagenes", "clasesBorradas", "recursos"]), nombres = (o, f, s) => { if (typeof o === "string") { s.add(o); return s; } if (!o || typeof o !== "object") return s; if (Array.isArray(o)) { for (const y of o) if (typeof y !== "number") nombres(y, f, s); return s; } for (const k of Object.keys(o)) if (!SALTA.has(k) && !f(k, o)) nombres(o[k], f, s); return s; };
  const dibujado = f => { const s = new Set(); for (const c of doc.capas) nombres(c.objetos, f, s); for (const h of doc.hojas || []) nombres(h, f, s); return s; };
  if (Q.has("simbolos") && doc.simbolos) for (let otra = true; otra; ) { otra = false; const s = dibujado(() => false); for (const d of Object.values(doc.simbolos)) nombres(d, () => false, s); for (const n of Object.keys(doc.simbolos)) if (!s.has(n)) { delete doc.simbolos[n]; son("simbolos", n); otra = true; } }
  if (Q.has("imagenes") && doc.imagenes) { const s = dibujado(() => false); for (const d of Object.values(doc.simbolos || {})) nombres(d, () => false, s); const q = Object.keys(doc.imagenes).filter(i => !s.has(i)); if (q.length) { doc.imagenes = Object.fromEntries(Object.entries(doc.imagenes).filter(([i]) => s.has(i))); son("imagenes", undefined, q.length); } }
  if (Q.has("clases") || Q.has("clasesBib")) {
    const s = dibujado((k, o) => (k === "clases" || k === "estilos") && o.escala !== undefined); for (const d of Object.values(doc.simbolos || {})) nombres(d, () => false, s); if (x.clase) s.add(x.clase);
    const fuera = []; if (Q.has("clases")) for (const c of Object.keys(doc.clases || {})) if (!s.has(c) && !BIB.clases[c] && c !== "None" && c !== "Dimension") { fuera.push(c); son("clases", c); }
    // las de la biblioteca solo se dejan de ver: siguen ahí para cuando hagan falta. Las básicas (l-…) y las que usan las herramientas, siempre
    if (Q.has("clasesBib")) for (const c of x.clases || []) if (BIB.clases[c] && !s.has(c) && !/^(l-|BIM|None$|Dimension)/.test(c)) { fuera.push(c); son("clasesBib", c); doc.clasesBorradas = [...new Set((doc.clasesBorradas || []).concat([c]))]; }
    for (const c of fuera) { if (doc.clases) delete doc.clases[c]; for (const v of vps()) for (const k of ["clases", "estilos"]) if (v[k]) delete v[k][c]; }
  }
  const T = (doc.recursos || {}).tramas; if (Q.has("tramas") && T) for (let otra = true; otra; ) { otra = false; const s = dibujado(() => false); nombres(doc.simbolos, () => false, s); nombres(doc.clases, () => false, s); for (const [n, t] of Object.entries(T)) if (t.base && t.base !== n) s.add(t.base); for (const n of Object.keys(T)) if (!s.has(n)) { delete T[n]; son("tramas", n); otra = true; } }
  return out;
}

const Ops = (() => {
  const LISTA_OPS = {
    add: "Add an object {target, object} → its id. target: {layer} (design layer name or id), {sheet} (sheet layer), or {sheet, viewport} (annotation of that viewport). Object fields as in FORMATO.md (mm). Notes at paper size: nivel {p, modo: planta|alzado, z (mm), ref, lado, txt} (elevation benchmark) · pendiente {a, b (downhill), valor, unidad: %|°|1:n} · norte {p, ang} · escalag {p, paso, n, esc} (scale bar) · ruptura {a, b} (break line) · detalle {a, b, n, hoja} (detail callout).",
    update: "Change fields {id, set: {...}, unset: [fields]}.",
    delete: "Delete objects {ids}.",
    move: "Move objects {ids, dx, dy}.",
    rotate: "Rotate objects {ids, center: [x,y], angle (degrees, counter-clockwise)}.",
    mirror: "Mirror objects {ids, p1, p2, duplicate?}.",
    scale: "Scale objects {ids, center, fx, fy}.",
    duplicate: "Duplicate objects {ids, dx, dy} → new ids.",
    group: "Group objects {ids, name?} → group id.",
    ungroup: "Ungroup {id}.",
    set_class: "Set the class {ids, class}.",
    move_to_layer: "Move objects to another design layer {ids, layer}.",
    set_study: "Mark objects as study only {ids, on}: drawn dashed and faint, left out of PDF, areas, checks and .vwx.",
    add_wall: "Add a wall {layer, a, b, through? ([x,y] between them: curved wall that passes there), thickness?, align? (center|left|right), height? (empty = layer wall height), class?, fill?} → id.",
    add_walls: "Add a chain of joined walls {layer, points: [[x,y],…], closed?, thickness?, align?, height?, class?, fill?} → ids.",
    add_ramp: "Add a ramp {layer, points: [[x,y],…] (its axis, going up; a landing at each inner point), width? (1200), height? (mm it goes up) or slope? (%), slab? (200; 0 = solid), base? (0), class?} → id.",
    add_railing: "Add a railing {layer, points: [[x,y,z?],…] or of: id of a stair or ramp (sides?: left|right|both, going up), closed?, height? (1100), type?: balusters|glass|handrail, class?} → ids.",
    add_roof: "Add a pitched roof {layer, points: [[x,y],…] or inside: [x,y] (outline of the walls around that point), slope? (%, 30), type?: hip|gable|shed, or slopes?: [% of each side, null = gable end], overhang? (400), thickness? (300), bearing? (height of its underside at the wall face; default: layer wall height), fill? (mm: thickness of the wall that goes up to the roof at the gable ends), class?} → id.",
    add_site_model: "Make a 3D terrain from contour lines and spot heights that have their elevation (field cz, absolute mm, as DWG imports keep it) {layer (where they are), ids?, to_layer? (default: same), zero? (absolute elevation, mm, that is the ±0.00 of the project; default the lowest contour), interval? (mm; default the one of the contours), index_every? (5), base? (1000), crop?: [[x,y],…], replace? (delete the source curves)} → id. In plan it stays flat.",
    set_elevation: "Give contour lines their elevation {ids, elevation (absolute mm), interval? (each next id goes up by it)}.",
    add_opening: "Insert a door, window or opening in a wall {wall, type: door|window|opening, position (mm from wall start a to the centre) or point [x,y], width?, height?, sill?, hinge? (a|b), opens? (1 left of a→b, -1 right), leaves? (1|2; sliding 2–4), operation? (doors: swing|double_acting|barn (runs along the wall face)|pocket (stored inside the wall)|sliding (leaves crossing in the opening)|folding; in barn, pocket and folding, hinge is the side where the leaf is gathered and opens the wall face it runs on)} → id.",
    update_opening: "Change an opening {wall, id, set: {...}}.",
    delete_opening: "Delete an opening {wall, id}.",
    add_stair: "Add a stair {layer (where it starts), start: [x,y], direction (degrees, the way the first flight goes up), width? (900), tread? (270), height? (default: up to the elevation of the next layer), risers? (default: 2R + T closest to 640, risers of 185 mm at most), flights?: [treads of each flight] (default: one straight flight), turns?: [between flights: left|right|straight|u-left|u-right], gap? (between the two flights of a U turn), align? (center|left|right: the start point is on the centre or on an edge), representation? (lowest: seen up to the cut, the rest dashed | middle: up to a diagonal cut and, from there, the one arriving from below | top: whole, 2D only), cut? (height of the cut plane, 1500), above_cut? (outline|treads|none), slab? (thickness)} → id. Risers = treads + landings + 1.",
    update_stair: "Change a stair {id, set: {any field of add_stair}}. Changing risers alone puts or takes the treads in the last flight.",
    stair_to_floor_above: "Show a stair on the layer it arrives at {id, layer? (default: next layer up)}: the whole stair as seen from above (representation top, 2D only) → id.",
    add_grid: "Add a structural grid (Grid Line objects) {layer, origin: [x,y] (crossing of the first two axes), x: [spans between the vertical axes, mm], y: [spans between the horizontal ones], overhang? (1500), angle?, first_x? (\"1\"), first_y? (\"A\"), bubble_x? , bubble_y? (start|end|both|none)} → ids. A single axis: add {t: \"eje\", a, b, n (label), globo: \"ini\"|\"fin\"|\"ambos\"|\"no\"}. Axes show up by themselves in the section viewports.",
    add_columns: "Add columns {layer, points: [[x,y],…] or at_grid: true (every crossing of the grid), width? (300), depth?, section? (rect|circ|HEB 100…300), angle?, height? (layer wall height), base? (0), class?} → ids.",
    add_beam: "Add a beam {layer, a, b, width? (300), depth? (300), top? (upper face from the layer elevation; default: layer wall height), class? (l-dashed)} → id.",
    add_slab: "Add a slab {layer, points: [[x,y],…] or inside: [x,y] (outline of the walls around that point), thickness? (300), top? (0: at the layer elevation), holes?: [[[x,y],…]], class?} → id.",
    redraw: "Redraw a 2D plan drawn with loose lines the way an experienced draughtsman would {layer, ids? (default: all unlocked objects of the layer), walls?: auto|yes|no}: cleans gaps, overshoots and duplicates; reads wall masses (thick cut lines, or the closed polygons the author drew as walls) as real walls with their doors, windows and composition (only when the inner lines match a library wall type); objects that were already closed stay as they are, rooms and pieces made of loose lines become closed polylines when all their sides are the same line, and the rest joined polylines, keeping the drawing order and the look. Walls are only made inside plans (drawings with doors, furniture, fixtures or turning circles); sections, elevations and details are cleaned but never turned into walls (walls: yes forces them, no skips them). Wall types come from the library by the wall's role (façade, party wall, load-bearing interior, partition) and total thickness; the tapered part of a party wall goes with its wall (muro.recrecido). What cannot be read safely is left as it was and listed in the result (doubts with position) → {summary, doubts, ids}.",
    walls_from_drawing: "Convert closed polylines/rectangles of a layer (the structure, thick line or hatched) into walls, with doors (from swing arcs), windows (glass lines in gaps) and openings (dashed lintel lines) {layer, ids? (default: closed objects with line ≥ 0.13 mm or hatched), keep_source? (default false)} → wall ids.",
    spaces_from_walls: "Create spaces (class BIM-recintos, become Vectorworks Space objects) in the rooms enclosed by walls {layer, names?: [..] in order, point?: [x,y] only the room containing it} → ids.",
    add_layer: "Add a design layer {name, scale, elevation?, wall_height?} → id.",
    update_layer: "Change a design layer {layer, set: {n, escala, cota, altMuro, vis}}.",
    add_sheet: "Add a sheet layer {name, title?, paper?: [w,h] mm} → id.",
    update_sheet: "Change a sheet layer {sheet, set: {...}}.",
    add_viewport: "Add a viewport {sheet, name, scale, layers: [names], crop: [[x,y],[x,y]] model mm (rectangle), center: [x,y] paper mm} → id.",
    update_viewport: "Change a viewport {sheet, viewport, set: {...}}. Fields: escala, centro, giro (degrees), recorte (polygon, model mm, any shape), capas (layers shown), capasGris (of those, grayed), clases {class: true|false|\"gris\"}, estilos (class overrides only here: {class: {lw, linea, pluma, relleno}}), avanzado {grosor, tipo, trama, texto} (multipliers for line weight, line type, hatch, text), borde (class of the visible crop line), titulo, rotulo {num, pos, pt, escala} (drawing label).",
    purge: "Remove what is not used {what?: [capas|hojas|clases|simbolos|tramas|imagenes|dobles|solapes|solapesCl|nulos|vertices] (empty design layers, empty sheet layers, unused classes, symbols, hatches, images, coincident duplicate objects, lines lying on top of others in the same layer (fully covered ones go, partly overlapping equal ones become one), the same when another class hides them, zero-length and empty objects, redundant vertices; default: all but hojas, solapesCl and vertices)} → what was removed. Locked objects stay. Only when Enrique asks.",
    define_class: "Create or edit a class {name, lw?, linea?, pluma?, relleno?}.",
  };
  const fallo = m => { throw new Error(m); };
  const num = (v, n) => { const x = +v; if (!isFinite(x)) fallo((n || "value") + " must be a number"); return x; };
  const pt = (v, n) => { if (!Array.isArray(v) || v.length < 2) fallo((n || "point") + " must be [x, y]"); return [num(v[0], n), num(v[1], n)]; };

  /* ---- buscar en el documento */
  function todasListas(doc) {
    const out = [];
    for (const c of doc.capas || []) out.push({lista: c.objetos, capa: c});
    for (const h of doc.hojas || []) { out.push({lista: h.objetos = h.objetos || [], hoja: h}); for (const v of h.viewports || []) out.push({lista: v.anotaciones = v.anotaciones || [], hoja: h, vp: v}); }
    return out;
  }
  function busca(doc, id) {
    for (const L of todasListas(doc)) {
      const r = (lista, padres) => { for (const o of lista) { if (o.id === id) return Object.assign({o, lista, padres}, L); if (o.t === "grupo") { const x = r(o.objetos, padres.concat([o])); if (x) return x; } } return null; };
      const x = r(L.lista, []); if (x) return x;
    }
    return null;
  }
  function capaDe(doc, ref) {
    if (ref === undefined || ref === null || ref === "") return (doc.capas || [])[0] || fallo("the drawing has no design layers");
    return (doc.capas || []).find(c => c.id === ref || c.n === ref) || fallo("design layer «" + ref + "» not found");
  }
  function hojaDe(doc, ref) { return (doc.hojas || []).find(h => h.id === ref || h.n === ref) || fallo("sheet layer «" + ref + "» not found"); }
  function vpDe(h, ref) { return (h.viewports || []).find(v => v.id === ref || v.n === ref) || fallo("viewport «" + ref + "» not found in " + h.n); }
  const bloqueado = x => x.o.bloq || (x.padres || []).some(g => g.bloq);
  function editable(doc, id) { const x = busca(doc, id); if (!x) fallo("object " + id + " not found"); if (bloqueado(x)) fallo("object " + id + " is locked (only Enrique can unlock it)"); return x; }
  const TIPOS_OK = ["linea", "polilinea", "rect", "circulo", "arco", "ovalo", "texto", "cota", "cadena", "grupo", "simbolo", "escalera", ...FORMAS, "locus", "tabla", "extrusion", "barrido", "curva3", "superficie", "solido", "muro", "imagen", ...ANOTX];
  function compruebaObj(o) {
    if (!o || typeof o !== "object") fallo("object missing");
    if (!TIPOS_OK.includes(o.t)) fallo("unknown object type «" + o.t + "»");
    const req = {linea: ["a", "b"], rect: ["a", "b"], circulo: ["c"], arco: ["c"], ovalo: ["c"], texto: ["p"], cota: ["a", "b"], muro: ["a", "b"], simbolo: ["p"], escalera: ["p"], barrido: ["c"], locus: ["p"], cotar: ["c"], cotang: ["c"], llamada: ["p", "q"], eje: ["a", "b"], pendiente: ["a", "b"], ruptura: ["a", "b"], detalle: ["a", "b"], nivel: ["p"], norte: ["p"], escalag: ["p"]}[o.t] || [];
    for (const k of req) pt(o[k], o.t + "." + k);
    if (o.t === "polilinea" || o.t === "extrusion") { if (!Array.isArray(o.v) || o.v.length < 2) fallo(o.t + ".v needs 2+ vertices"); o.v.forEach(v => pt(v, o.t + ".v")); }
    if (o.t === "curva3" || o.t === "superficie") { const F = o.t === "curva3" ? [o.P] : o.P; if (!Array.isArray(F) || !F.length || F.some(f => !Array.isArray(f) || f.length < 2 || f.length !== F[0].length)) fallo(o.t + ".P needs control points [x, y, z]" + (o.t === "superficie" ? " in rows of the same length" : "")); for (const f of F) for (const q of f) { pt(q, o.t + ".P"); q[2] = q[2] || 0; num(q[2], "z"); } if (o.t === "superficie" && F.length < 2) fallo("superficie.P needs 2+ rows"); }
    if (o.t === "grupo") { if (!Array.isArray(o.objetos)) fallo("grupo.objetos must be a list"); o.objetos.forEach(compruebaObj); }
    if (o.t === "escalera") { const m = validaEsc(o); if (m) fallo("stair: " + m); }
    if (FORMAS.includes(o.t)) { if (o.t !== "terreno") { if (!Array.isArray(o.v)) fallo(o.t + ".v missing"); o.v.forEach(v => pt(v, o.t + ".v")); } const m = validaForma(o); if (m) fallo(o.t + ": " + m); }
    if (o.t === "muro") { if (o.arco !== undefined) num(o.arco, "arco"); if (o.e !== undefined) num(o.e, "thickness"); for (const ab of o.aberturas || []) { num(ab.pos, "opening position"); num(ab.ancho, "opening width"); } }
    const ids = x => { x.id = x.id || nid(); if (x.t === "grupo") x.objetos.forEach(ids); if (x.t === "muro") for (const ab of x.aberturas || []) ab.id = ab.id || nid(); };
    ids(o); return o;
  }
  function destino(doc, t) {
    t = t || {};
    if (t.sheet !== undefined) { const h = hojaDe(doc, t.sheet); if (t.viewport !== undefined) { const v = vpDe(h, t.viewport); return v.anotaciones = v.anotaciones || []; } return h.objetos = h.objetos || []; }
    return capaDe(doc, t.layer).objetos;
  }

  /* ---- muros */
  const ALIN = {center: "centro", centre: "centro", left: "izq", right: "der", centro: "centro", izq: "izq", der: "der"};
  function nuevoMuro(op, a, b) {
    const w = {id: nid(), t: "muro", a: pt(a, "a"), b: pt(b, "b"), e: op.thickness !== undefined ? num(op.thickness, "thickness") : MURO.e, alin: ALIN[op.align || "center"] || "centro", clase: op.class || "l-0.13", aberturas: []};
    if (op.height) w.alt = num(op.height, "height");
    if (op.fill !== undefined) w.relleno = op.fill; else if (typeof BIB !== "undefined" && BIB.tramas && BIB.tramas["arv-fab2"]) w.relleno = {trama: "arv-fab2"};
    if (dist(w.a, w.b) < 1) fallo("wall too short");
    if (op.through) { const k = arcoPor(w.a, w.b, pt(op.through, "through")); if (k) { w.arco = Math.round(k * 1e6) / 1e6; if (arcoMuro(w).r < w.e) fallo("the curve is tighter than the thickness of the wall"); } }
    return w;
  }
  const TIPO_AB = {door: "puerta", window: "ventana", opening: "hueco", puerta: "puerta", ventana: "ventana", hueco: "hueco"};
  const MOV = {swing: null, double_acting: "vaiven", barn: "corredera", pocket: "empotrada", sliding: "solapada", folding: "plegable"};
  function ponMov(ab, v) {
    const m = v in MOV ? MOV[v] : MOVS.includes(v) ? v : fallo("operation must be " + Object.keys(MOV).join(", "));
    if (m) ab.mov = m; else delete ab.mov;
    ab.hojas = m === "solapada" ? hojasDe(ab) : ab.hojas >= 2 ? 2 : 1;
  }
  function nuevaAbertura(w, op) {
    const tipo = TIPO_AB[op.type || "door"] || fallo("type must be door, window or opening"), def = MURO[tipo];
    let pos = op.position; if (pos === undefined && op.point) pos = proyEje(w, pt(op.point)).t; pos = num(pos, "position");
    const ab = {id: nid(), tipo, pos, ancho: op.width !== undefined ? num(op.width, "width") : def.ancho, alto: op.height !== undefined ? num(op.height, "height") : def.alto};
    if (tipo === "ventana") ab.antepecho = op.sill !== undefined ? num(op.sill, "sill") : def.antepecho;
    if (tipo === "puerta") { ab.bisagra = op.hinge === "b" ? "b" : "a"; ab.abre = +op.opens === -1 ? -1 : 1; ab.hojas = +op.leaves >= 2 ? Math.round(+op.leaves) : 1; ponMov(ab, op.operation || "swing"); }
    validaAbertura(w, ab);
    return ab;
  }
  function validaAbertura(w, ab) {
    const L = largoMuro(w); if (w.arco && ab.ancho > 1.2 * arcoMuro(w).r) fallo("the opening is too wide for this curve");
    if (ab.pos - ab.ancho / 2 < -0.5 || ab.pos + ab.ancho / 2 > L + 0.5) fallo("the opening does not fit in the wall (wall " + Math.round(L) + " mm, opening " + Math.round(ab.pos - ab.ancho / 2) + "–" + Math.round(ab.pos + ab.ancho / 2) + ")");
    for (const x of w.aberturas || []) if (x !== ab && x.id !== ab.id && Math.min(x.pos + x.ancho / 2, ab.pos + ab.ancho / 2) - Math.max(x.pos - x.ancho / 2, ab.pos - ab.ancho / 2) > 0.5) fallo("the opening overlaps another one in the same wall");
  }

  /* ---- escaleras */
  const GIRO = {left: 1, right: -1, straight: 0, "u-left": 2, "u-right": -2}, CASO = {lowest: "arranque", middle: "superpuesta", top: "llegada"}, SOBRE = {outline: "contorno", treads: "peldanos", none: "nada"};
  const de_ = (t, v, n) => t[v] !== undefined ? t[v] : Object.values(t).includes(v) ? v : fallo(n + " must be " + Object.keys(t).join(", "));
  function ponEsc(o, s) {
    const N = {width: "ancho", tread: "huella", height: "h", gap: "ojo", cut: "corte", slab: "losa", direction: "ang"};
    for (const k of Object.keys(s)) if (!(k in N) && !["start", "risers", "flights", "turns", "align", "representation", "above_cut", "class"].includes(k)) fallo("unknown stair field «" + k + "»");
    for (const k of Object.keys(N)) if (s[k] !== undefined && s[k] !== null) o[N[k]] = num(s[k], k);
    if (s.start) o.p = pt(s.start, "start"); if (s.align !== undefined) o.alin = ALIN[s.align] || fallo("align must be center, left or right"); if (s.class) o.clase = String(s.class);
    if (s.representation !== undefined) o.caso = de_(CASO, s.representation, "representation"); if (s.above_cut !== undefined) o.sobre = de_(SOBRE, s.above_cut, "above_cut");
    if (s.flights !== undefined) { if (!Array.isArray(s.flights)) fallo("flights must be a list of treads"); o.tramos = s.flights.map(n => num(n, "flights")); o.giros = o.giros || []; }
    if (s.turns !== undefined) { if (!Array.isArray(s.turns)) fallo("turns must be a list"); o.giros = s.turns.map(t => de_(GIRO, t, "turns")); }
    if (o.tramos) { o.giros = (o.giros || []).slice(0, o.tramos.length - 1); while (o.giros.length < o.tramos.length - 1) o.giros.push(0); }
    if (s.risers !== undefined || !o.tramos) {
      const n = s.risers !== undefined ? Math.round(num(s.risers, "risers")) : repartoEsc(o.h, o.huella); if (!o.tramos) { o.tramos = [n - 1]; o.giros = []; }
      else { const l = o.tramos.length - 1; o.tramos[l] += n - contrasEsc(o); if (o.tramos[l] < 1) fallo("too few risers for these flights"); }
    }
    const m = validaEsc(o); if (m) fallo("stair: " + m); return o;
  }

  /* ---- las operaciones */
  function aplicaUna(doc, op, res) {
    const ids = () => (op.ids || (op.id ? [op.id] : [])).map(i => editable(doc, i));
    switch (op.op) {
      case "add": { const o = compruebaObj(clon(op.object)); destino(doc, op.target).push(o); return o.id; }
      case "update": {
        const x = editable(doc, op.id), o = x.o;
        const s = op.set || {}; if ("id" in s || "t" in s && s.t !== o.t) fallo("id and type cannot change");
        Object.assign(o, clon(s)); for (const k of op.unset || []) delete o[k];
        compruebaObj(o); if (o.t === "muro") for (const ab of o.aberturas || []) validaAbertura(o, ab);
        return o.id;
      }
      case "delete": { for (const x of ids()) { const i = x.lista.indexOf(x.o); if (i >= 0) x.lista.splice(i, 1); } return null; }
      case "move": case "rotate": case "mirror": case "scale": {
        const m = op.op === "move" ? M.mover(num(op.dx || 0), num(op.dy || 0)) : op.op === "rotate" ? M.girar(pt(op.center, "center"), num(op.angle, "angle")) : op.op === "mirror" ? M.simetria(pt(op.p1), pt(op.p2)) : M.escalar(pt(op.center, "center"), num(op.fx, "fx"), num(op.fy, "fy"));
        const nuevos = [];
        for (const x of ids()) {
          if (op.duplicate) { const c = transformar(clon(x.o), m); const ren = y => { y.id = nid(); if (y.t === "grupo") y.objetos.forEach(ren); }; ren(c); delete c.bloq; x.lista.push(c); nuevos.push(c.id); }
          else { const i = x.lista.indexOf(x.o), r = transformar(x.o, m); if (r !== x.o) x.lista[i] = r; }
        }
        return op.duplicate ? nuevos : null;
      }
      case "duplicate": { const out = []; for (const x of ids()) { const c = clon(x.o); const ren = y => { y.id = nid(); if (y.t === "grupo") y.objetos.forEach(ren); if (y.t === "muro") (y.aberturas || []).forEach(ab => ab.id = nid()); }; ren(c); delete c.bloq; transformar(c, M.mover(num(op.dx || 0), num(op.dy || 0))); x.lista.push(c); out.push(c.id); } return out; }
      case "group": {
        const xs = ids(); if (!xs.length) fallo("nothing to group"); const lista = xs[0].lista; if (xs.some(x => x.lista !== lista)) fallo("the objects must be in the same layer and group");
        const g = {id: nid(), t: "grupo", clase: "None", objetos: xs.map(x => x.o)}; if (op.name) g.nombre = op.name;
        const i = Math.max(...xs.map(x => lista.indexOf(x.o))); lista.splice(i + 1, 0, g); for (const x of xs) lista.splice(lista.indexOf(x.o), 1);
        return g.id;
      }
      case "ungroup": { const x = editable(doc, op.id); if (x.o.t !== "grupo") fallo("not a group"); x.lista.splice(x.lista.indexOf(x.o), 1, ...x.o.objetos); return null; }
      case "set_class": { for (const x of ids()) x.o.clase = String(op.class); return null; }
      case "move_to_layer": { const c = capaDe(doc, op.layer); for (const x of ids()) { if (!x.capa) fallo("only objects of design layers can change layer"); x.lista.splice(x.lista.indexOf(x.o), 1); c.objetos.push(x.o); } return null; }
      case "set_study": { for (const x of ids()) { if (op.on === false) delete x.o.estudio; else x.o.estudio = true; } return null; }
      case "add_wall": { const w = nuevoMuro(op, op.a, op.b); capaDe(doc, op.layer).objetos.push(w); return w.id; }
      case "add_walls": {
        const P = (op.points || []).map(p => pt(p)); if (P.length < 2) fallo("points needs 2+ points");
        const c = capaDe(doc, op.layer), out = [];
        for (let i = 0; i < P.length - 1; i++) { const w = nuevoMuro(op, P[i], P[i + 1]); c.objetos.push(w); out.push(w.id); }
        if (op.closed && P.length > 2 && dist(P[0], P[P.length - 1]) > 1) { const w = nuevoMuro(op, P[P.length - 1], P[0]); c.objetos.push(w); out.push(w.id); }
        return out;
      }
      case "add_opening": { const x = editable(doc, op.wall); if (x.o.t !== "muro") fallo(op.wall + " is not a wall"); const ab = nuevaAbertura(x.o, op); (x.o.aberturas = x.o.aberturas || []).push(ab); return ab.id; }
      case "update_opening": {
        const x = editable(doc, op.wall), ab = (x.o.aberturas || []).find(a => a.id === op.id) || fallo("opening " + op.id + " not found");
        const s = Object.assign({}, op.set || {}); const map = {type: "tipo", position: "pos", width: "ancho", height: "alto", sill: "antepecho", hinge: "bisagra", opens: "abre", leaves: "hojas"};
        for (const k of Object.keys(s)) { if (k === "operation" || k === "mov") continue; const kk = map[k] || k; ab[kk] = kk === "tipo" ? (TIPO_AB[s[k]] || fallo("bad type")) : ["pos", "ancho", "alto", "antepecho", "abre", "hojas"].includes(kk) ? num(s[k], k) : s[k]; }
        if (ab.tipo !== "puerta") delete ab.mov; else { ab.hojas = ab.hojas || 1; ab.abre = ab.abre || 1; ab.bisagra = ab.bisagra || "a"; const op_ = "operation" in s ? s.operation : "mov" in s ? s.mov : ab.mov; ponMov(ab, op_ || "swing"); }
        validaAbertura(x.o, ab); return ab.id;
      }
      case "add_stair": {
        const c = capaDe(doc, op.layer), s = Object.assign({}, op); delete s.op; delete s.layer;
        const o = {id: nid(), t: "escalera", clase: "l-0.05", p: pt(op.start, "start"), ang: 0, ancho: ESC.ancho, huella: ESC.huella, ojo: ESC.ojo, alin: "centro", h: op.height !== undefined ? num(op.height, "height") : alturaPlanta(doc, c), losa: ESC.losa, caso: "arranque", corte: ESC.corte, sobre: "contorno"};
        ponEsc(o, s); c.objetos.push(o); return o.id;
      }
      case "update_stair": { const x = editable(doc, op.id); if (x.o.t !== "escalera") fallo(op.id + " is not a stair"); ponEsc(x.o, op.set || {}); return x.o.id; }
      case "stair_to_floor_above": {
        const x = busca(doc, op.id); if (!x || x.o.t !== "escalera" || !x.capa) fallo(op.id + " is not a stair on a design layer");
        const c = op.layer !== undefined ? capaDe(doc, op.layer) : capaSobre(doc, x.capa) || fallo("there is no layer above (give the layers their elevation)");
        const o = clon(x.o); o.id = nid(); delete o.bloq; o.caso = "llegada"; c.objetos.push(o); return o.id;
      }
      case "add_grid": {
        const c = capaDe(doc, op.layer), G = {start: "ini", end: "fin", both: "ambos", none: "no"}, E = reticula({x: op.x, y: op.y, vuelo: op.overhang, ang: op.angle, nx: op.first_x, ny: op.first_y, globoX: G[op.bubble_x], globoY: G[op.bubble_y]}, pt(op.origin || [0, 0], "origin"));
        if (E.length < 3) fallo("give the spans in x and y"); for (const o of E) { o.id = nid(); c.objetos.push(o); } return E.map(o => o.id);
      }
      case "add_columns": {
        const c = capaDe(doc, op.layer), sec = !op.section || op.section === "rect" ? undefined : op.section, heb = /^HEB (\d+)$/.exec(sec || ""); if (sec && sec !== "circ" && !(heb && HEB[heb[1]])) fallo("section must be rect, circ or HEB 100…300");
        const P = op.at_grid ? crucesEjes(c.objetos.filter(o => o.t === "eje")) : (op.points || []).map(p => ({p: pt(p, "point")})); if (!P.length) fallo(op.at_grid ? "there are no grid crossings on that layer" : "points missing");
        return P.map(q => { const o = nuevoPilar(q.p, {w: op.width ? num(op.width, "width") : 0, d: op.depth ? num(op.depth, "depth") : op.width ? num(op.width, "width") : 0, sec, ang: op.angle !== undefined ? num(op.angle, "angle") : q.ang || 0, h: op.height ? num(op.height, "height") : 0, z0: op.base ? num(op.base, "base") : 0, clase: op.class}, +c.altMuro); o.id = nid(); c.objetos.push(o); return o.id; });
      }
      case "add_beam": { const c = capaDe(doc, op.layer), a = pt(op.a, "a"), b = pt(op.b, "b"); if (dist(a, b) < 1) fallo("beam too short"); const o = nuevaViga(a, b, {w: num(op.width || EST.viga.w, "width"), d: num(op.depth || EST.viga.d, "depth"), sup: op.top === undefined ? undefined : num(op.top, "top"), clase: op.class}, +c.altMuro); o.id = nid(); c.objetos.push(o); return o.id; }
      case "add_slab": {
        const c = capaDe(doc, op.layer), v = op.points ? op.points.map(p => pt(p, "points")) : contornoMuros(c.objetos, op.inside ? pt(op.inside, "inside") : null); if (!v || v.length < 3) fallo("no outline: give points, or a point inside the walls");
        const o = nuevoForjado(v, {h: num(op.thickness || EST.forjado.h, "thickness"), sup: op.top === undefined ? 0 : num(op.top, "top"), clase: op.class}); if (op.holes) o.huecos = op.holes.map(h => h.map(p => pt(p, "holes"))); o.id = nid(); c.objetos.push(o); return o.id;
      }
      case "add_ramp": {
        const c = capaDe(doc, op.layer), o = {id: nid(), t: "rampa", clase: op.class || "l-0.05", v: (op.points || fallo("points missing")).map(p => pt(p, "points")), ancho: num(op.width || FORMA.rampa.ancho, "width"), h: op.height !== undefined ? num(op.height, "height") : 0, losa: op.slab === undefined ? FORMA.rampa.losa : num(op.slab, "slab")}; if (op.base) o.z0 = num(op.base, "base");
        const m = validaForma(o); if (m) fallo(m); if (op.height === undefined) o.h = r3(trazaRampa(o).total * num(op.slope || 8, "slope") / 100); c.objetos.push(o); return o.id;
      }
      case "add_railing": {
        const b = {t: "barandilla", clase: op.class || "l-0.05", alto: num(op.height || FORMA.barandilla.alto, "height"), tipo: {balusters: "barrotes", glass: "vidrio", handrail: "pasamanos"}[op.type || "balusters"] || fallo("type must be balusters, glass or handrail")};
        if (op.of === undefined) { const c = capaDe(doc, op.layer), o = Object.assign({id: nid()}, b, {v: (op.points || fallo("points missing")).map(p => { pt(p, "points"); return p[2] ? [p[0], p[1], num(p[2], "z")] : [p[0], p[1]]; })}); if (op.closed) o.cerrada = true; if (o.v.length < 2) fallo("the railing needs two points"); c.objetos.push(o); return [o.id]; }
        const x = busca(doc, op.of); if (!x || !["escalera", "rampa"].includes(x.o.t) || !x.capa) fallo(op.of + " is not a stair or a ramp"); return barandillasDe(x.o, op.sides || "both").map(v => { const o = Object.assign({id: nid()}, b, {v, de: x.o.id}); if (x.o.z0) o.z0 = x.o.z0; x.capa.objetos.push(o); return o.id; });
      }
      case "add_roof": {
        const c = capaDe(doc, op.layer), v = op.points ? op.points.map(p => pt(p, "points")) : contornoCubierta(c.objetos, op.inside ? pt(op.inside, "inside") : null); if (!v || v.length < 3) fallo("no outline: give points, or a point inside the walls");
        const o = {id: nid(), t: "cubierta", clase: op.class || "l-0.05", v: v.map(p => [p[0], p[1]]), pend: op.slopes || pendientesDe(v, op.type || "hip", num(op.slope === undefined ? FORMA.cubierta.pend : op.slope, "slope")), alero: num(op.overhang === undefined ? FORMA.cubierta.alero : op.overhang, "overhang"), esp: num(op.thickness || FORMA.cubierta.esp, "thickness"), z0: op.bearing === undefined ? +c.altMuro || MURO.alt : num(op.bearing, "bearing")}; if (op.fill) o.cierre = num(op.fill, "fill");
        const m = validaForma(o); if (m) fallo(m); c.objetos.push(o); return o.id;
      }
      case "add_site_model": {
        const c = capaDe(doc, op.layer), objs = op.ids ? op.ids.map(i => editable(doc, i).o) : c.objetos.filter(o => !o.bloq), T = terrenoDe(objs, {}); if (!T.z) fallo("nothing there has an elevation (cz): give it with set_elevation");
        const o = {id: nid(), t: "terreno", clase: op.class || "l-0.05", curvas: T.curvas, puntos: T.puntos, cero: op.zero === undefined ? T.z[0] : num(op.zero, "zero"), maestra: op.index_every || FORMA.terreno.maestra, base: op.base === undefined ? FORMA.terreno.base : num(op.base, "base")}; if (op.interval) o.eq = num(op.interval, "interval"); if (op.crop) o.borde = op.crop.map(p => pt(p, "crop"));
        const m = validaForma(o); if (m) fallo(m); if (op.replace) { const s = new Set(objs.filter(tieneCota)); c.objetos = c.objetos.filter(x => !s.has(x)); } (op.to_layer !== undefined ? capaDe(doc, op.to_layer) : c).objetos.unshift(o); return o.id;
      }
      case "set_elevation": { const z = num(op.elevation, "elevation"), d = op.interval ? num(op.interval, "interval") : 0; (op.ids || fallo("ids missing")).forEach((i, k) => { const o = editable(doc, i).o; o.cz = z + d * k; delete o.zs; }); return op.ids; }
      case "delete_opening": { const x = editable(doc, op.wall); const i = (x.o.aberturas || []).findIndex(a => a.id === op.id); if (i < 0) fallo("opening not found"); x.o.aberturas.splice(i, 1); return null; }
      case "redraw": {
        const c = capaDe(doc, op.layer); escalaPintado = c.escala || 50;
        const objs = (op.ids ? op.ids.map(i => editable(doc, i).o) : c.objetos.filter(o => !o.bloq && !o.estudio)).filter(o => !NOTAS.includes(o.t) && !FORMAS.includes(o.t) && !(o.t === "muro" && o.arco) && !o.bim);
        const r = RED.redibujar(objs, {escala: c.escala || 50, muros: {yes: "si", no: "no"}[op.walls] || "auto"});
        if (!r.nuevos.length) fallo("nothing to redraw (no lines or polylines)");
        for (const o of r.nuevos) { o.id = o.id || nid(); for (const ab of o.aberturas || []) ab.id = ab.id || nid(); }
        c.objetos = RED.coloca(c.objetos, r);                              // mismo orden de dibujo que el original
        c.dudas = r.dudas.map(d => ({p: d.p.map(x => Math.round(x)), t: d.t}));
        if (!c.dudas.length) delete c.dudas;
        const z = r.resumen;
        res.avisos.push(z.muros + " walls (" + z.conCapas + " with composition), " + z.puertas + " doors, " + z.ventanas + " windows, " + z.objetos + " closed objects; " + z.cerrados + " ends closed; " + r.dudas.length + " doubts" + (z.sinPlanta ? "; " + z.sinPlanta + " solid parts outside plans (sections, elevations, details) left as drawn" : ""));
        return {resumen: z, dudas: c.dudas || [], ids: r.nuevos.map(o => o.id)};
      }
      case "walls_from_drawing": {
        const c = capaDe(doc, op.layer); escalaPintado = c.escala || 50;
        const fuentes = op.ids ? op.ids.map(i => editable(doc, i).o) : c.objetos.filter(o => !o.bloq && !o.estudio && (o.t === "rect" || (o.t === "polilinea" && o.cerrada)) && (atrib(o).lw >= 0.12 || (atrib(o).relleno && atrib(o).relleno.trama)));
        if (!fuentes.length) fallo("no closed structure objects found (thick line or hatched)");
        const otros = c.objetos.filter(o => !fuentes.includes(o) && !o.bloq);
        const r = murosDesdeDibujo(fuentes, otros);
        if (!r.muros.length) fallo("no walls recognised: the structure must be closed polylines whose opposite sides are parallel");
        for (const w of r.muros) { w.id = nid(); for (const ab of w.aberturas) ab.id = ab.id || nid(); c.objetos.unshift(w); }
        if (!op.keep_source) for (const o of r.origen.concat(r.usados)) { const i = c.objetos.indexOf(o); if (i >= 0) c.objetos.splice(i, 1); }
        res.avisos.push(r.muros.length + " walls, " + r.muros.reduce((s, w) => s + w.aberturas.length, 0) + " openings recognised");
        return r.muros.map(w => w.id);
      }
      case "spaces_from_walls": {
        const c = capaDe(doc, op.layer), rec = recintosMuros(c.objetos), out = [];
        const yaHay = q => c.objetos.some(o => o.espacio && o.t === "polilinea" && o.cerrada && dentro(q, poliAprox(o)));
        let i = 0;
        for (const r of rec) {
          const g = centroAnillo(r); if (op.point && !dentro(pt(op.point), r)) continue; if (yaHay(g)) continue;
          const nombre = (op.names || [])[i] || ("Room " + (c.objetos.filter(o => o.clase === "BIM-recintos").length + 1)); i++;
          const o = {id: nid(), t: "polilinea", cerrada: true, clase: "BIM-recintos", v: r, espacio: nombre};
          c.objetos.push(o); out.push(o.id);
        }
        if (!doc.clases) doc.clases = {}; if (!doc.clases["BIM-recintos"]) doc.clases["BIM-recintos"] = {lw: 0.05, linea: (typeof BIB !== "undefined" && BIB.lineas && Object.keys(BIB.lineas).find(n => /dot|punt/i.test(n))) || null, pluma: [0, 0, 0], relleno: null};
        if (!out.length) res.avisos.push("no new enclosed rooms found");
        return out;
      }
      case "add_layer": { const c = {id: nid(), n: String(op.name || fallo("name needed")), escala: num(op.scale || 50, "scale"), vis: 0, objetos: []}; if (op.elevation !== undefined) c.cota = num(op.elevation); if (op.wall_height !== undefined) c.altMuro = num(op.wall_height); if ((doc.capas || []).some(x => x.n === c.n)) fallo("a layer with that name exists"); (doc.capas = doc.capas || []).push(c); return c.id; }
      case "update_layer": { const c = capaDe(doc, op.layer); const s = op.set || {}; for (const k of ["n", "escala", "cota", "altMuro", "vis"]) if (k in s) c[k] = k === "n" ? String(s[k]) : num(s[k], k); return c.id; }
      case "add_sheet": { const h = {id: nid(), n: String(op.name || fallo("name needed")), viewports: [], objetos: []}; if (op.title) h.titulo = op.title; if (op.paper) h.papel = pt(op.paper, "paper"); (doc.hojas = doc.hojas || []).push(h); return h.id; }
      case "update_sheet": { const h = hojaDe(doc, op.sheet); Object.assign(h, clon(op.set || {})); return h.id; }
      case "add_viewport": {
        const h = hojaDe(doc, op.sheet), cr = op.crop || fallo("crop needed"), a = pt(cr[0]), b = pt(cr[1]);
        const v = {id: nid(), n: op.name || "Viewport", escala: num(op.scale || 50, "scale"), centro: pt(op.center, "center"), recorte: [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])], [Math.min(a[0], b[0]), Math.max(a[1], b[1])]], capas: op.layers || (doc.capas || []).map(c => c.n), anotaciones: []};
        (h.viewports = h.viewports || []).push(v); return v.id;
      }
      case "update_viewport": { const h = hojaDe(doc, op.sheet), v = vpDe(h, op.viewport); Object.assign(v, clon(op.set || {})); return v.id; }
      case "purge": { const q = op.what || PURGA.filter(p => p[2]).map(p => p[0]); for (const k of q) if (k === "clasesBib" || !PURGA.some(p => p[0] === k)) fallo("purge: unknown «" + k + "»"); return purga(doc, q, {}); }
      case "define_class": { doc.clases = doc.clases || {}; const n = String(op.name || fallo("name needed")), c = doc.clases[n] || {}; for (const k of ["lw", "linea", "pluma", "relleno"]) if (k in op) c[k] = op[k]; c.editada = true; doc.clases[n] = c; return n; }
    }
    fallo("unknown operation «" + op.op + "». Operations: " + Object.keys(LISTA_OPS).join(", "));
  }
  // aplica un lote: todo o nada. Devuelve {doc, resultados, avisos} o lanza el error con el número de operación
  function aplicar(doc, ops) {
    if (!Array.isArray(ops)) ops = [ops];
    const copia = JSON.parse(JSON.stringify(doc, (k, v) => k === "imagenes" ? undefined : v)), antes = D; D = copia;
    if (doc.imagenes) copia.imagenes = doc.imagenes;                                   // las imágenes no se copian (no cambian)
    const res = {resultados: [], avisos: []};
    try {
      ops.forEach((op, i) => { try { res.resultados.push(aplicaUna(copia, op, res)); } catch (e) { throw new Error("operation " + (i + 1) + " (" + op.op + "): " + e.message); } });
    } finally { D = antes; }
    congelaDoc(copia); res.doc = copia; return res;
  }

  /* ---- describir: resumen para leer de un vistazo */
  function centroAnillo(r) { let A = 0, x = 0, y = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], c = p[0] * q[1] - q[0] * p[1]; A += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; } return Math.abs(A) > 1e-9 ? [x / (3 * A), y / (3 * A)] : r[0]; }
  function areaAnillo(r) { let A = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; A += p[0] * q[1] - q[0] * p[1]; } return Math.abs(A) / 2; }
  function describir(doc) {
    const antes = D; D = doc; const L = [];
    try {
      L.push("Drawing «" + (doc.nombre || "") + "» · units mm · template " + (doc.plantilla || "-"));
      for (const c of doc.capas || []) {
        const n = {}; let bloq = 0, est = 0; const r = l => { for (const o of l) { n[o.t] = (n[o.t] || 0) + 1; if (o.bloq) bloq++; if (o.estudio) est++; if (o.t === "grupo") r(o.objetos); } }; r(c.objetos);
        escalaPintado = c.escala || 50; const cj = c.objetos.length ? cajaPts(c.objetos.map(cajaObj).filter(b => isFinite(b[0])).flatMap(b => [[b[0], b[1]], [b[2], b[3]]])) : null;
        L.push("\nDesign layer «" + c.n + "» (id " + c.id + ") 1:" + c.escala + (c.cota ? " · elevation " + c.cota : "") + " · wall height " + (c.altMuro || MURO.alt) + " · " + (Object.entries(n).map(([t, k]) => k + " " + t).join(", ") || "empty") + (bloq ? " · " + bloq + " locked" : "") + (est ? " · " + est + " study" : "") + (cj && isFinite(cj[0]) ? " · extent [" + cj.map(Math.round).join(", ") + "]" : ""));
        for (const w of c.objetos.filter(o => o.t === "muro")) L.push("  wall " + w.id + " " + w.a.map(Math.round) + " → " + w.b.map(Math.round) + " e " + w.e + " " + (w.alin || "centro") + (w.alt ? " h " + w.alt : "") + (w.bloq ? " LOCKED" : "") + ((w.aberturas || []).length ? " · " + w.aberturas.map(a => a.tipo + " " + a.id + " @" + Math.round(a.pos) + " w" + a.ancho + (a.tipo === "puerta" ? " hinge " + a.bisagra + " opens " + a.abre + (a.mov ? " " + Object.keys(MOV).find(k => MOV[k] === a.mov) + " " + hojasDe(a) + " leaves" : a.hojas === 2 ? " double" : "") : a.tipo === "ventana" ? " sill " + a.antepecho + " h " + a.alto : "")).join("; ") : ""));
        for (const o of c.objetos.filter(o => o.t === "escalera")) { const g = Object.entries(GIRO); L.push("  stair " + o.id + " from " + o.p.map(Math.round) + " towards " + (o.ang || 0) + "° · width " + o.ancho + " · " + contrasEsc(o) + " risers of " + r3(Math.round(contraEsc(o) * 10) / 10) + " × " + o.huella + " · height " + o.h + " · flights [" + o.tramos.join(", ") + "]" + (o.giros.length ? " turns [" + o.giros.map(x => g.find(q => q[1] === x)[0]).join(", ") + "]" : "") + " · " + Object.entries(CASO).find(q => q[1] === (o.caso || "arranque"))[0] + (o.bloq ? " LOCKED" : "")); }
        for (const o of c.objetos.filter(o => FORMAS.includes(o.t))) L.push("  " + NOMF[o.t].toLowerCase() + " " + o.id + " " + resumenForma(o) + (o.bloq ? " LOCKED" : ""));
        for (const o of c.objetos.filter(o => o.espacio)) L.push("  space «" + o.espacio + "» " + o.id + " " + (areaNeta(o) / 1e6).toFixed(2) + " m²" + (o.estudio ? " (study)" : ""));
      }
      for (const h of doc.hojas || []) {
        L.push("\nSheet layer «" + h.n + "» (id " + h.id + ")" + (h.titulo ? " «" + h.titulo + "»" : "") + " paper " + papelDe(h).join("×") + " · " + (h.objetos || []).length + " objects");
        for (const v of h.viewports || []) L.push("  viewport «" + (v.n || "") + "» " + v.id + " 1:" + v.escala + " layers [" + (v.capas || []).join(", ") + "] centre " + v.centro.map(Math.round) + " · " + (v.anotaciones || []).length + " annotations");
      }
      const cl = new Set(); recorre(doc, o => cl.add(o.clase)); L.push("\nClasses in use: " + [...cl].filter(Boolean).sort().join(", "));
      const p = comprobar(doc); L.push("Checks: " + p.filter(x => x.nivel === "error").length + " errors, " + p.filter(x => x.nivel === "aviso").length + " warnings");
    } finally { D = antes; }
    return L.join("\n");
  }
  function recorre(doc, f) { const r = l => { for (const o of l || []) { f(o); if (o.t === "grupo") r(o.objetos); } }; for (const c of doc.capas || []) r(c.objetos); for (const h of doc.hojas || []) { r(h.objetos); for (const v of h.viewports || []) r(v.anotaciones); } }

  /* ---- comprobaciones: errores y avisos (las medidas son orientativas y se ajustan en doc.comprobar) */
  const AJ = {puertaMin: 700, pasoMin: 900, cotaPtMax: 6, grosores: [0.03, 0.05, 0.07, 0.10, 0.13, 0.18, 0.25, 0.35, 0.50, 0.70], apagadas: []};
  function comprobar(doc) {
    const antes = D; D = doc; const out = [], aj = Object.assign({}, AJ, doc.comprobar || {}), off = new Set(aj.apagadas || []);
    const pon = (nivel, regla, txt, x) => { if (off.has(regla)) return; if (x && x.ids) x.ids = x.ids.map(i => typeof i === "string" ? i.replace(/~\d+$/, "") : i); out.push(Object.assign({nivel, regla, txt}, x)); };      // (los tramos de un muro curvo llevan su id y ~n)
    try {
      for (const c of doc.capas || []) {
        escalaPintado = c.escala || 50;
        const objs = c.objetos.filter(o => !o.estudio), muros = rectos(objs.filter(o => o.t === "muro"));
        for (const d of c.dudas || []) pon("aviso", "redibujo", "Redraw: " + d.t, {capa: c.id, p: d.p});
        for (const o of objs) {
          if ((o.t === "cota" || o.t === "cadena" || (o.t === "texto" && !o.en_modelo))) pon("aviso", "anotacion-en-capa", (o.t === "texto" ? "Text" : "Dimension") + " on the design layer: it should be a viewport annotation", {capa: c.id, ids: [o.id]});
          if ((o.t === "cota" || o.t === "cadena") && (o.pt || 6) > aj.cotaPtMax) pon("aviso", "cota-pt", "Dimension text " + o.pt + " pt (max " + aj.cotaPtMax + ")", {capa: c.id, ids: [o.id]});
          if (o.lw != null && !aj.grosores.some(g => Math.abs(g - o.lw) < 1e-6)) pon("aviso", "grosor", "Line weight " + o.lw + " mm is not in the ISO series", {capa: c.id, ids: [o.id]});
          if (o.t === "polilinea" && !o.cerrada && o.v.length > 2 && dist(o.v[0], o.v[o.v.length - 1]) < 5) pon("aviso", "casi-cerrada", "Polyline almost closed (" + dist(o.v[0], o.v[o.v.length - 1]).toFixed(1) + " mm gap): close it", {capa: c.id, ids: [o.id]});
        }
        // duplicados
        const vistos = new Map();
        for (const o of objs) { if (o.t === "grupo" || o.t === "imagen" || o.t === "terreno") continue; const k = JSON.stringify(o, (key, v) => key === "id" || key === "nombre" ? undefined : (typeof v === "number" ? Math.round(v * 10) / 10 : v)); if (vistos.has(k)) pon("aviso", "duplicado", "Duplicated object (same geometry twice)", {capa: c.id, ids: [vistos.get(k), o.id]}); else vistos.set(k, o.id); }
        // muros
        for (const w of muros) {
          for (const ext of ["a", "b"]) {
            const P = w[ext], f = finCaras(w, ext, muros), [oL, oR] = carasMuro(w), {n} = ejeMuro(w);
            const libre = dist(f.L, masN(P, n, oL)) < 0.01 && dist(f.R, masN(P, n, oR)) < 0.01;
            if (!libre) continue;
            // (si ya toca a otro muro, está unido; y dos muros paralelos, como las hojas de un tabique doble, no tienen por qué tocarse)
            let mal = null;
            for (const x of muros) {
              if (x === w) continue; if (dist(x.a, P) < TOL_MURO || dist(x.b, P) < TOL_MURO) { mal = null; break; }
              const r = rectMuro(x); let d = Infinity; for (let i = 0; i < 4; i++) d = Math.min(d, distSeg(P, r[i], r[(i + 1) % 4]));
              if (d <= 0.5 || dentro(P, r)) { mal = null; break; }
              const e = ejeMuro(x).u, f = ejeMuro(w).u; if (d < 150 && !mal && Math.abs(e[0] * f[1] - e[1] * f[0]) > 0.02) mal = {d, x};
            }
            if (mal) pon("aviso", "muro-no-llega", "Wall end " + Math.round(mal.d) + " mm from another wall: join them", {capa: c.id, ids: [w.id, mal.x.id], p: P});
          }
          const L = ejeMuro(w).L, abs = (w.aberturas || []).slice().sort((a, b) => a.pos - b.pos);
          abs.forEach((ab, i) => {
            if (ab.pos - ab.ancho / 2 < -0.5 || ab.pos + ab.ancho / 2 > L + 0.5) pon("error", "abertura-fuera", "Opening outside its wall", {capa: c.id, ids: [w.id]});
            if (i && abs[i - 1].pos + abs[i - 1].ancho / 2 > ab.pos - ab.ancho / 2 + 0.5) pon("error", "abertura-solape", "Two openings overlap", {capa: c.id, ids: [w.id]});
            const mv = movDe(ab);
            if (mv === "empotrada" || mv === "corredera") for (const l of ladosCorredera(w, ab)) {
              const dentroM = mv === "empotrada", m = dentroM ? 10 : 0;
              if (l.s < 0 && l.desde - m < -0.5 || l.s > 0 && l.hasta + m > L + 0.5) pon(dentroM ? "error" : "aviso", "corredera-sin-sitio", dentroM ? "The pocket does not fit in the wall (" + Math.round(l.hasta - l.desde + 10) + " mm needed beside the door)" : "The leaf runs past the end of the wall", {capa: c.id, ids: [w.id]});
              for (const x of abs) if (x !== ab && Math.min(x.pos + x.ancho / 2, l.hasta + m) - Math.max(x.pos - x.ancho / 2, l.desde - m) > 1) pon(dentroM ? "error" : "aviso", "corredera-sin-sitio", dentroM ? "The pocket runs into another opening" : "The open leaf covers another opening", {capa: c.id, ids: [w.id]});
              if (!dentroM) for (const x of muros) if (x !== w) for (const q of [x.a, x.b]) { const {u, n} = ejeMuro(w), z = q === x.a ? x.b : x.a, pr = proyEje(w, q), dz = (z[0] - w.a[0]) * n[0] + (z[1] - w.a[1]) * n[1]; if (pr.d < w.e && pr.t > l.desde && pr.t < l.hasta && dz * (ab.abre === -1 ? -1 : 1) > w.e) pon("aviso", "corredera-sin-sitio", "The leaf runs into another wall", {capa: c.id, ids: [w.id, x.id]}); }
            }
            if (mv === "empotrada" && w.e < 90) pon("aviso", "corredera-sin-sitio", "Wall too thin for a pocket door (" + w.e + " mm)", {capa: c.id, ids: [w.id]});
            if (ab.tipo === "puerta" && ab.ancho / (ab.hojas === 2 ? 2 : 1) < aj.puertaMin && ab.hojas !== 2) pon("aviso", "puerta-estrecha", "Door " + ab.ancho + " mm (less than " + aj.puertaMin + ")", {capa: c.id, ids: [w.id]});
          });
          for (const x of muros) if (x !== w && w.id < x.id) {
            const {u} = ejeMuro(w), {u: v} = ejeMuro(x);
            if (Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-3 && proyEje(w, x.a).d < 1 && proyEje(w, x.b).d < 1) { const t0 = proyEje(w, x.a).t, t1 = proyEje(w, x.b).t; if (Math.min(L, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)) > 1) pon("aviso", "muro-solape", "Two walls overlap", {capa: c.id, ids: [w.id, x.id]}); }
          }
        }
        // barrido de puertas: lo que lo invade (muebles, otras puertas)
        const barridos = [];
        for (const w of muros) for (const ab of w.aberturas || []) if (ab.tipo === "puerta") for (const s of simbolosAbertura(w, ab)) if (s.t === "arco") barridos.push({w, ab, sector: [s.c].concat(ptsArco(s.c, s.r * 0.98, s.ini + 2, s.barrido - 4, 12))});
        for (const b of barridos) {
          for (const o of objs) {
            if (o.t === "muro" || o.t === "texto" || o.t === "cota" || o.t === "cadena" || o.t === "imagen" || o.t === "locus" || o.espacio) continue;
            const P = o.t === "escalera" ? plantaEsc(o).items.flatMap(q => q.v) : poliAprox(o.t === "grupo" || o.t === "simbolo" ? {t: "polilinea", cerrada: true, v: (() => { const k = cajaObj(o); return [[k[0], k[1]], [k[2], k[1]], [k[2], k[3]], [k[0], k[3]]]; })()} : o);
            if (!P.length) continue;
            if (P.some(q => dentro(q, b.sector)) || b.sector.some(q => dentro(q, P) && recorrido(o).cerrado)) pon("aviso", "barrido-puerta", "Something is in the swing of a door (" + b.ab.ancho + " mm)", {capa: c.id, ids: [b.w.id, o.id], p: b.sector[0]});
          }
          for (const b2 of barridos) if (b2 !== b && b.ab.id < b2.ab.id && (b2.sector.some(q => dentro(q, b.sector)) || b.sector.some(q => dentro(q, b2.sector)))) pon("aviso", "barrido-puerta", "Two door swings clash", {capa: c.id, ids: [b.w.id, b2.w.id], p: b.sector[0]});
        }
        // pasos estrechos entre caras de muros enfrentadas
        const caras = []; for (const w of muros) { const [oL, oR] = carasMuro(w), {n, u} = ejeMuro(w); caras.push({w, p: masN(w.a, n, oL), q: masN(w.b, n, oL), nf: n, u}, {w, p: masN(w.a, n, oR), q: masN(w.b, n, oR), nf: [-n[0], -n[1]], u}); }
        const cuerpos = muros.map(w => cuerpoMuro(w, muros));
        for (let i = 0; i < caras.length; i++) for (let j = i + 1; j < caras.length; j++) {
          const A = caras[i], B = caras[j]; if (A.w === B.w) continue;
          if (A.nf[0] * B.nf[0] + A.nf[1] * B.nf[1] > -0.999) continue;
          const d = (B.p[0] - A.p[0]) * A.nf[0] + (B.p[1] - A.p[1]) * A.nf[1]; if (d < 300 || d >= aj.pasoMin) continue;
          const t = q => (q[0] - A.p[0]) * A.u[0] + (q[1] - A.p[1]) * A.u[1], LA = dist(A.p, A.q) * Math.sign(t(A.q) || 1);
          const a0 = Math.min(0, LA), a1 = Math.max(0, LA), b0 = Math.min(t(B.p), t(B.q)), b1 = Math.max(t(B.p), t(B.q)), s0 = Math.max(a0, b0), s1 = Math.min(a1, b1);
          if (s1 - s0 < 600) continue;
          const m = [A.p[0] + A.u[0] * (s0 + s1) / 2 + A.nf[0] * d / 2, A.p[1] + A.u[1] * (s0 + s1) / 2 + A.nf[1] * d / 2];
          if (cuerpos.some(cp => dentro(m, cp))) continue;
          pon("aviso", "paso-estrecho", "Passage " + Math.round(d) + " mm wide (less than " + aj.pasoMin + ")", {capa: c.id, ids: [A.w.id, B.w.id], p: m});
        }
        // escaleras: que llegue a la planta de arriba y medidas de paso (orientativas: CTE DB-SUA 1, escalera de uso restringido)
        for (const o of objs) if (o.t === "escalera") {
          const r = contraEsc(o), x = {capa: c.id, ids: [o.id], p: o.p}, s = capaSobre(doc, c), dz = s ? (+s.cota || 0) - (+c.cota || 0) : null, mm = v => String(Math.round(v * 10) / 10);
          if ((o.caso || "arranque") !== "llegada" && dz !== null && Math.abs(dz - o.h) > 1) pon("aviso", "escalera-altura", "The stair goes up " + mm(o.h) + " mm and «" + s.n + "» is " + mm(dz) + " mm above", x);
          if (2 * r + o.huella < 540 || 2 * r + o.huella > 700) pon("aviso", "escalera-paso", "Stair: 2R + T = " + mm(2 * r + o.huella) + " mm (540–700)", x);
          if (r > 200.05 || o.huella < 220 || o.ancho < 800) pon("aviso", "escalera-paso", "Stair: riser " + mm(r) + ", tread " + mm(o.huella) + ", width " + mm(o.ancho) + " (200 at most, 220 and 800 at least)", x);
        }
        // rampas: pendiente de cada tramo (orientativo: CTE DB-SUA 1)
        for (const o of objs) if (o.t === "rampa") { const R = trazaRampa(o), x = {capa: c.id, ids: [o.id], p: o.v[0]}; if (!R || R.corta) { pon("error", "rampa", "Ramp: a flight is too short for its landings", x); continue; } const p = Math.abs(R.pend) * 100, L = Math.max(...R.piezas.filter(q => q.tipo === "tramo").map(q => q.L)); if (p > 12.05) pon("aviso", "rampa", "Ramp: slope " + p.toFixed(1) + " % (12 % at most)", x); else if (p > 4 && (p > maxRampa(L) + 0.05 || L > 9050)) pon("aviso", "rampa", "Ramp: " + p.toFixed(1) + " % in a flight of " + (L / 1000).toFixed(2) + " m (accessible route: " + maxRampa(L) + " %, 9 m at most)", x); }
        // espacios
        const esp = objs.filter(o => o.clase === "BIM-recintos");
        for (const o of esp) if (!o.espacio) pon("aviso", "espacio-sin-nombre", "Space without a name", {capa: c.id, ids: [o.id]});
        for (let i = 0; i < esp.length; i++) for (let j = i + 1; j < esp.length; j++) { try { const I = window.PC.intersection(poligonoSimple(esp[i]), poligonoSimple(esp[j])); const A = I.reduce((s, pol) => s + areaAnillo(pol[0]) - pol.slice(1).reduce((t, h) => t + areaAnillo(h), 0), 0); if (A > 1e4) pon("aviso", "espacio-solape", "Two spaces overlap (" + (A / 1e6).toFixed(2) + " m²)", {capa: c.id, ids: [esp[i].id, esp[j].id]}); } catch (e) { /* */ } }
      }
      // hojas
      const posVP = new Map();
      for (const h of doc.hojas || []) {
        const P = papelDe(h); escalaPintado = 1;
        for (const o of h.objetos || []) { if (o.caj) continue; const b = cajaObj(o); if (isFinite(b[0]) && (b[0] < -0.5 || b[1] < -0.5 || b[2] > P[0] + 0.5 || b[3] > P[1] + 0.5)) pon("error", "fuera-de-papel", "Object outside the paper", {hoja: h.id, ids: [o.id]}); }
        const vps = h.viewports || [];
        for (const v of vps) {
          const g = geoVP(v), [m0, m1] = g.marco, x0 = Math.min(m0[0], m1[0]), x1 = Math.max(m0[0], m1[0]), y0 = Math.min(m0[1], m1[1]), y1 = Math.max(m0[1], m1[1]);
          if (x0 < -0.5 || y0 < -0.5 || x1 > P[0] + 0.5 || y1 > P[1] + 0.5) pon("error", "fuera-de-papel", "Viewport «" + (v.n || "") + "» goes off the paper", {hoja: h.id, ids: [v.id]});
          const k = (v.capas || []).slice().sort().join("|") + "@" + v.escala;
          if (posVP.has(k)) { const o = posVP.get(k); if (o.h !== h && dist(o.v.centro, v.centro) > 0.5) pon("aviso", "misma-posicion", "Viewports at 1:" + v.escala + " of the same layers are not in the same place on «" + o.h.n + "» and «" + h.n + "»", {hoja: h.id, ids: [v.id]}); } else posVP.set(k, {h, v});
        }
        for (let i = 0; i < vps.length; i++) for (let j = i + 1; j < vps.length; j++) { const a = geoVP(vps[i]).marco, b = geoVP(vps[j]).marco; const ix = Math.min(Math.max(a[0][0], a[1][0]), Math.max(b[0][0], b[1][0])) - Math.max(Math.min(a[0][0], a[1][0]), Math.min(b[0][0], b[1][0])), iy = Math.min(Math.max(a[0][1], a[1][1]), Math.max(b[0][1], b[1][1])) - Math.max(Math.min(a[0][1], a[1][1]), Math.min(b[0][1], b[1][1])); if (ix > 1 && iy > 1) pon("aviso", "vp-solape", "Viewports «" + (vps[i].n || "") + "» and «" + (vps[j].n || "") + "» overlap", {hoja: h.id, ids: [vps[i].id, vps[j].id]}); }
        for (const v of vps) for (const o of v.anotaciones || []) if ((o.t === "cota" || o.t === "cadena") && (o.pt || 6) > aj.cotaPtMax) pon("aviso", "cota-pt", "Dimension text " + o.pt + " pt (max " + aj.cotaPtMax + ")", {hoja: h.id, ids: [o.id]});
      }
    } finally { D = antes; }
    return out;
  }
  function poligonoSimple(o) { const r = poliAprox(o); return [[r.concat([r[0]])]]; }

  /* ---- SVG (vectorial; lo usa Claude para ver el dibujo) */
  function lienzoSvg() {
    const partes = [], pila = []; let d = "", nclip = 0;
    const f = x => Math.round(x * 100) / 100, col = c => "rgb(" + c.join(",") + ")";
    return {
      partes,
      moveTo(p) { d += "M" + f(p[0]) + " " + f(p[1]); }, lineTo(p) { if (!d) d = "M" + f(p[0]) + " " + f(p[1]); else d += "L" + f(p[0]) + " " + f(p[1]); },
      bez(a, b, c) { d += "C" + [a, b, c].map(q => f(q[0]) + " " + f(q[1])).join(" "); }, close() { d += "Z"; },
      stroke(w, dash, c) { if (d) partes.push('<path d="' + d + '" fill="none" stroke="' + col(c) + '" stroke-width="' + f(Math.max(w, 0.25)) + '"' + (dash ? ' stroke-dasharray="' + dash.map(f).join(" ") + '"' : "") + ' stroke-linecap="' + (dash ? "butt" : "round") + '" stroke-linejoin="round"/>'); d = ""; },
      fillSolid(c) { if (d) partes.push('<path d="' + d + '" fill="' + col(c) + '"/>'); d = ""; },
      discard() { d = ""; }, clip() { const id = "c" + (++nclip); partes.push('<clipPath id="' + id + '"><path d="' + d + '"/></clipPath><g clip-path="url(#' + id + ')">'); pila[pila.length - 1] = (pila[pila.length - 1] || 0) + 1; d = ""; },
      save() { pila.push(0); }, restore() { const n = pila.pop() || 0; for (let i = 0; i < n; i++) partes.push("</g>"); d = ""; },
      texto(p, txt, h, negrita, alin, giro, c, sup) { if (!txt) return; partes.push('<text x="' + f(p[0]) + '" y="' + f(p[1]) + '" font-family="Helvetica, Arial, sans-serif" font-size="' + f(h) + '"' + (negrita ? ' font-weight="bold"' : "") + ' fill="' + col(c) + '" text-anchor="' + (alin === "centro" ? "middle" : alin === "der" ? "end" : "start") + '"' + (giro ? ' transform="rotate(' + f(-giro) + " " + f(p[0]) + " " + f(p[1]) + ')"' : "") + '>' + esc(txt) + (sup ? '<tspan font-size="' + f(h * 0.6) + '" dy="' + f(-h * 0.4) + '">' + esc(sup) + '</tspan>' : "") + '</text>'); },
    };
  }
  // vista de una capa (con todas las visibles en gris detrás) o de una hoja; ancho en px
  function svg(doc, op) {
    op = op || {}; const antes = D; D = doc;
    try {
      const W = Math.min(4000, Math.max(200, +op.width || 1600)), L = lienzoSvg();
      let caja, pinta;
      if (op.sheet !== undefined) {
        const h = hojaDe(doc, op.sheet), P = papelDe(h); caja = [0, 0, P[0], P[1]];
        pinta = (T, s) => { L.moveTo(T([0, 0])); L.lineTo(T([P[0], 0])); L.lineTo(T([P[0], P[1]])); L.lineTo(T([0, P[1]])); L.close(); L.stroke(0.5, null, [120, 120, 120]); pintaHojaSvg(L, h, T, s); };
      } else {
        const c = capaDe(doc, op.layer), otras = op.only ? [] : (doc.capas || []).filter(x => x !== c && x.vis !== false && x.vis !== 2);
        const cs = [c].concat(otras); caja = null;
        for (const x of cs) { escalaPintado = x.escala || 50; for (const o of x.objetos) { const b = cajaObj(o); if (isFinite(b[0])) caja = caja ? [Math.min(caja[0], b[0]), Math.min(caja[1], b[1]), Math.max(caja[2], b[2]), Math.max(caja[3], b[3])] : b; } }
        if (op.box) caja = op.box.flat ? [op.box[0][0], op.box[0][1], op.box[1][0], op.box[1][1]] : caja;
        if (!caja) caja = [0, 0, 10000, 7000];
        pinta = (T, s) => { for (const x of otras.concat([c])) pintaListaSvg(L, x.objetos, T, s * (x.escala || 50), x.escala || 50, x === c ? null : [170, 170, 170]); };
      }
      const m = Math.max(caja[2] - caja[0], caja[3] - caja[1]) * 0.03 + 1, X0 = caja[0] - m, Y1 = caja[3] + m, s = W / (caja[2] - caja[0] + 2 * m), H = Math.round((caja[3] - caja[1] + 2 * m) * s);
      const T = p => [(p[0] - X0) * s, (Y1 - p[1]) * s];
      pinta(T, s);
      return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '"><rect width="100%" height="100%" fill="#fff"/>' + L.partes.join("") + "</svg>";
    } finally { D = antes; FAC = facVP(null); }
  }
  function pintaListaSvg(L, lista, T, k, e, gris) {
    const vis = lista.filter(o => !o.estudio);
    pintaMuros(L, vis, T, k, e, () => ({color: gris}));
    for (const o of vis) if (o.t !== "muro") pintaObj(L, o, T, k, e, {color: gris});
  }
  function pintaHojaSvg(L, h, T, k) {
    for (const v of h.viewports || []) pintaViewport(L, h, v, T, k, {});
    for (const o of h.objetos || []) if (!o.estudio) pintaObj(L, o, T, k, 1, {});
  }

  /* ---- segmentos del plano de fondo (DXF/PDF importado): para redibujar encima */
  function segmentosFondo(doc, op) {
    op = op || {}; const antes = D; D = doc; const out = [];
    try {
      const capas = (doc.capas || []).filter(c => op.layer !== undefined ? (c.id === op.layer || c.n === op.layer) : c.fondo);
      const b = op.box ? [Math.min(op.box[0][0], op.box[1][0]), Math.min(op.box[0][1], op.box[1][1]), Math.max(op.box[0][0], op.box[1][0]), Math.max(op.box[0][1], op.box[1][1])] : null;
      const dentroC = q => !b || (q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3]);
      for (const c of capas) {
        escalaPintado = c.escala || 50;
        const r = (l, capaDxf) => { for (const o of l) { if (o.t === "grupo") { r(o.objetos, o.nombre || capaDxf); continue; } if (o.t === "texto") { if (dentroC(o.p)) out.push({texto: o.txt, p: o.p.map(r3), capa: capaDxf}); continue; } for (const [p, q] of segmentosObj(o)) if (dentroC(p) || dentroC(q)) out.push({a: p.map(r3), b: q.map(r3), capa: capaDxf}); if (o.t === "circulo" || o.t === "arco") if (dentroC(o.c)) out.push({arco: {c: o.c.map(r3), r: r3(o.r), ini: o.ini || 0, barrido: o.barrido || 360}, capa: capaDxf}); } };
        r(c.objetos, c.n);
      }
    } finally { D = antes; }
    const max = op.max || 3000;
    return {total: out.length, segmentos: out.slice(0, max), cortado: out.length > max};
  }

  return {LISTA_OPS, aplicar, describir, comprobar, svg, segmentosFondo, busca, recorre, areaAnillo, centroAnillo, AJ};
})();
if (typeof window !== "undefined") window.Ops = Ops;
