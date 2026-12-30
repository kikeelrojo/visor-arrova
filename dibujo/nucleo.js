"use strict";
/* nucleo.js · geometría, atributos y pintado (pantalla y PDF) de la app de dibujo arrova.
   Todo en mm. Los atributos y recursos son los de Vectorworks (biblioteca.json). */

/* ======================================================================== utilidades */
const $ = id => document.getElementById(id);
const ls = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };
const nid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clon = o => JSON.parse(JSON.stringify(o));
const esc = t => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const PT = 25.4 / 72;                                   // mm por punto
const rad = g => g * Math.PI / 180, grad = r => r * 180 / Math.PI;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r3 = x => Math.round(x * 1000) / 1000;

/* ======================================================================== biblioteca y documento */
let BIB = {lineas: {}, tramas: {}, clases: {}};
let D = null;
const ORDEN_CL = ["l-0.05", "l-0.13", "l-0.18", "l-dotted", "l-dashed", "l-text", "Dimension"];
function defClase(n) { return (D && D.clases && D.clases[n]) || BIB.clases[n] || {lw: 0.05}; }
const papelDe = h => (h && h.papel) || (D && D.papel) || [841, 594];

/* ======================================================================== geometría de objetos */
// Vértices de polilínea: [x, y] (esquina) o [x, y, "arco", r] (como ArcTo de Vectorworks: el vértice es el punto de control).
function filete(A, P, B, r, dmax) {
  const u1 = [A[0] - P[0], A[1] - P[1]], u2 = [B[0] - P[0], B[1] - P[1]], l1 = Math.hypot(...u1), l2 = Math.hypot(...u2);
  if (l1 < 1e-9 || l2 < 1e-9 || !(r > 0)) return null;
  if (dmax === undefined) dmax = Math.min(l1, l2);
  u1[0] /= l1; u1[1] /= l1; u2[0] /= l2; u2[1] /= l2;
  const cos = u1[0] * u2[0] + u1[1] * u2[1], th = Math.acos(Math.max(-1, Math.min(1, cos)));
  if (th < 1e-6 || Math.PI - th < 1e-6) return null;
  let d = r / Math.tan(th / 2); d = Math.min(d, dmax); const rr = d * Math.tan(th / 2);
  const t1 = [P[0] + u1[0] * d, P[1] + u1[1] * d], t2 = [P[0] + u2[0] * d, P[1] + u2[1] * d];
  const bis = [u1[0] + u2[0], u1[1] + u2[1]], lb = Math.hypot(...bis), h = rr / Math.sin(th / 2);
  const c = [P[0] + bis[0] / lb * h, P[1] + bis[1] / lb * h];
  const a0 = Math.atan2(t1[1] - c[1], t1[0] - c[0]), a1 = Math.atan2(t2[1] - c[1], t2[0] - c[0]);
  let ba = a1 - a0; while (ba > Math.PI) ba -= 2 * Math.PI; while (ba < -Math.PI) ba += 2 * Math.PI;
  return {t1, t2, c, r: rr, a0: grad(a0), ba: grad(ba)};
}
/* ---- NURBS. Curvas y superficies con nudos uniformes y extremos en los puntos de control, que son los que pone Vectorworks (CreateNurbsCurve, CreateNurbsSurface).
   curva3 {P: [[x, y, z]…], g: grado}: cerrada si acaba donde empieza.
   superficie {P: [fila u][columna v] = [x, y, z], gu, gv, grosor? (Shell, hacia la normal u×v), tapas? (sólido: cierra los extremos en v), iso: isolíneas, de?: de qué curvas sale} */
const NU = {
  grado: (n, g) => Math.max(1, Math.min(g || 3, n - 1)),
  nudo: (i, n, g) => Math.max(0, Math.min(n - g, i - g)),
  base(n, g, u) {                                          // u en [0, n − g] → primer punto que cuenta y sus pesos
    const s = Math.min(n - g - 1, Math.max(0, Math.floor(u))) + g, N = [1], L = [], R = [];
    for (let j = 1; j <= g; j++) { L[j] = u - NU.nudo(s + 1 - j, n, g); R[j] = NU.nudo(s + j, n, g) - u; let q = 0; for (let k = 0; k < j; k++) { const t = N[k] / (R[k + 1] + L[j - k]); N[k] = q + R[k + 1] * t; q = L[j - k] * t; } N[j] = q; }
    return [s - g, N];
  },
  punto(P, g, u) { g = NU.grado(P.length, g); const [i, N] = NU.base(P.length, g, u), r = [0, 0, 0]; N.forEach((w, k) => { for (let c = 0; c < 3; c++) r[c] += w * (P[i + k][c] || 0); }); return r; },
  greville(n, g) { g = NU.grado(n, g); return Array.from({length: n}, (_, i) => { let q = 0; for (let k = 1; k <= g; k++) q += NU.nudo(i + k, n, g); return q / g; }); },
  parte(n, g, k, tuerce) { g = NU.grado(n, g); const m = n - g, d = g === 1 ? (tuerce ? Math.max(1, Math.ceil(12 / m)) : 1) : k || Math.max(3, Math.min(12, Math.ceil(24 / m))); return Array.from({length: m * d + 1}, (_, i) => i / d); },
  // la curva (o las filas de una superficie) que pasa por los puntos Q en los parámetros de Greville
  ajusta(Q, g) {
    const n = Q.length; g = NU.grado(n, g); if (g === 1) return Q.map(q => q.slice()); const t = NU.greville(n, g), d = Q[0].length, A = t.map((u, i) => { const f = new Array(n).fill(0), [a, N] = NU.base(n, g, u); N.forEach((w, k) => f[a + k] = w); return f.concat(Q[i]); });
    for (let c = 0; c < n; c++) { let p = c; for (let i = c + 1; i < Math.min(n, c + g + 2); i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i; [A[c], A[p]] = [A[p], A[c]]; for (let i = c + 1; i < Math.min(n, c + g + 2); i++) { const f = A[i][c] / A[c][c]; if (f) for (let j = c; j < n + d; j++) A[i][j] -= f * A[c][j]; } }
    for (let c = n - 1; c >= 0; c--) for (let k = 0; k < d; k++) { let q = A[c][n + k]; for (let j = c + 1; j < n; j++) q -= A[c][j] * A[j][n + k]; A[c][n + k] = q / A[c][c]; }
    return A.map(f => f.slice(n));
  },
  poli(o) { return NU.parte(o.P.length, o.g).map(u => NU.punto(o.P, o.g, u)); },
  igual: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-3,
  cerrada: o => o.P.length > 3 && NU.igual(o.P[0], o.P[o.P.length - 1]),
  // la superficie en una malla de puntos: M[i][j]
  malla(o, ku, kv) {
    const nu = o.P.length, nv = o.P[0].length, gu = NU.grado(nu, o.gu), gv = NU.grado(nv, o.gv);
    // recta en un sentido y girando en el otro (paños alabeados): también se parte a lo recto
    let t = false; if (!ku && (gu === 1 || gv === 1)) for (let i = 1; i < nu && !t; i++) for (let j = 1; j < nv; j++) { const [a, b, c, d] = [o.P[i - 1][j - 1], o.P[i][j - 1], o.P[i][j], o.P[i - 1][j]]; if (Math.hypot(a[0] + c[0] - b[0] - d[0], a[1] + c[1] - b[1] - d[1], a[2] + c[2] - b[2] - d[2]) > 0.5 && NU.alabeo(a, b, c, d) > 0.05) { t = true; break; } }
    const cu = o.P[0].every((q, j) => NU.igual(q, o.P[nu - 1][j])), cv = o.P.every(f => NU.igual(f[0], f[nv - 1])), iso = ku ? 0 : o.iso === undefined ? ISO0 : o.iso;
    // las isolíneas pasan por puntos propios de la malla, repartidas por igual
    const con = (p, m, g, cerr) => { if (!(iso > 0) || g === 1 && !t) return [p, []]; const I = Array.from({length: iso}, (_, k) => cerr ? k * m / iso : (k + 1) * m / (iso + 1)), d = p[1] - p[0], q = p.filter(x => !I.some(y => Math.abs(x - y) < d * 0.35) || x === 0 || x === m || g === 1 && x === Math.round(x)); for (const y of I) if (!q.some(x => Math.abs(x - y) < 1e-9)) q.push(y); q.sort((a, b) => a - b); return [q, I.map(y => q.findIndex(x => Math.abs(x - y) < 1e-9))]; };
    const [pu, iu] = con(NU.parte(nu, gu, ku, t), nu - gu, gu, cu), [pv, iv] = con(NU.parte(nv, gv, kv, t), nv - gv, gv, cv), F = o.P.map(f => pv.map(v => NU.punto(f, gv, v)));
    return {M: pu.map(u => pv.map((_, j) => NU.punto(F.map(f => f[j]), gu, u))), iu, iv, cu, cv};
  },
  // cuánto se sale el punto d del plano de a, b, c
  alabeo(a, b, c, d) { const u = [0, 1, 2].map(k => b[k] - a[k]), w = [0, 1, 2].map(k => c[k] - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n); return l < 1e-6 ? 0 : Math.abs(n.reduce((s, x, k) => s + x * (d[k] - a[k]), 0)) / l; },
  puntos: o => o.t === "curva3" ? o.P : o.P.flat(),
};
const ISO0 = 4;
// Recorrido de un objeto: lista de tramos {l:[p,q]} o {a:{c,r,a0,ba}}; cerrado o no
function recorrido(o) {
  const T = [];
  switch (o.t) {
    case "linea": return {T: [{l: [o.a, o.b]}], cerrado: false};
    case "rect": {
      if (o.r > 0) return recorrido(rectAPoli(o));
      const p = esquinasRect(o); for (let i = 0; i < 4; i++) T.push({l: [p[i], p[(i + 1) % 4]]}); return {T, cerrado: true};
    }
    case "curva3": { const p = NU.poli(o); for (let i = 1; i < p.length; i++) T.push({l: [p[i - 1], p[i]]}); return {T, cerrado: false}; }
    case "circulo": return {T: [{a: {c: o.c, r: o.r, a0: 0, ba: 360}}], cerrado: true};
    case "arco": return {T: [{a: {c: o.c, r: o.r, a0: o.ini, ba: o.barrido}}], cerrado: false};
    case "ovalo": return {T: [{e: o}], cerrado: true};
    case "polilinea": return recorridoPoli(o.v, !!o.cerrada);
    case "muro": { const p = o.arco ? contCurvo(o) : rectMuro(o); for (let i = 0; i < p.length; i++) T.push({l: [p[i], p[(i + 1) % p.length]]}); return {T, cerrado: true}; }
  }
  return {T, cerrado: false};
}
/* Polilínea con los tipos de vértice de Vectorworks: esquina [x,y] · arco [x,y,"arco",r] (r 0 = lo mayor posible)
   · bézier [x,y,"bezier"] (punto de control: B-spline cuadrática, pasa por los puntos medios entre controles seguidos)
   · cúbico [x,y,"cubica"] (la curva pasa por el vértice: spline cúbica). Tramos: {l}, {a} o {b:[P0,C1,C2,P3]} */
function tipoV(v, i, n, cerr) { if (!cerr && (i === 0 || i === n - 1)) return "c"; const t = v[i][2]; return t === "arco" ? "a" : t === "bezier" ? "b" : t === "cubica" ? "s" : "c"; }
function recorridoPoli(v, cerr) {
  const n = v.length, T = []; if (n < 2) return {T, cerrado: cerr};
  const tp = v.map((_, i) => tipoV(v, i, n, cerr)), P = i => [v[(i + n) % n][0], v[(i + n) % n][1]];
  const ent = [], sal = [], arcos = [];
  for (let i = 0; i < n; i++) {
    ent[i] = sal[i] = P(i);
    if (tp[i] !== "a") continue;
    const A = P(i - 1), B = P(i + 1), l1 = dist(A, P(i)), l2 = dist(B, P(i));
    let r = +v[i][3];
    const lim1 = tp[(i - 1 + n) % n] === "a" ? l1 / 2 : l1, lim2 = tp[(i + 1) % n] === "a" ? l2 / 2 : l2;
    const f = filete(A, P(i), B, r > 0 ? r : Infinity, Math.min(lim1, lim2));
    if (f) { ent[i] = f.t1; sal[i] = f.t2; arcos[i] = f; }
  }
  const anclas = []; for (let i = 0; i < n; i++) if (tp[i] !== "b") anclas.push(i);
  const quad = (S, C, E) => T.push({b: [S, [S[0] + 2 / 3 * (C[0] - S[0]), S[1] + 2 / 3 * (C[1] - S[1])], [E[0] + 2 / 3 * (C[0] - E[0]), E[1] + 2 / 3 * (C[1] - E[1])], E]});
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (!anclas.length) {                                   // cerrada y todo bézier: B-spline cuadrática cerrada
    for (let i = 0; i < n; i++) quad(mid(P(i - 1), P(i)), P(i), mid(P(i), P(i + 1)));
    return {T, cerrado: true};
  }
  const tramos = cerr ? anclas.length : anclas.length - 1;
  for (let k = 0; k < tramos; k++) {
    const i = anclas[k], j = anclas[(k + 1) % anclas.length];
    if (arcos[i]) T.push({a: {c: arcos[i].c, r: arcos[i].r, a0: arcos[i].a0, ba: arcos[i].ba}});
    const ctl = []; for (let m = (i + 1) % n; m !== j; m = (m + 1) % n) ctl.push(P(m));
    const S = sal[i], E = ent[j];
    if (ctl.length) {
      let a = S; for (let q = 0; q < ctl.length; q++) { const b = q === ctl.length - 1 ? E : mid(ctl[q], ctl[q + 1]); quad(a, ctl[q], b); a = b; }
    } else if (tp[i] === "s" || tp[j] === "s") {
      // spline cúbica (Catmull-Rom) por los vértices; en una esquina la tangente apunta al tramo
      const ia = anclas[(k - 1 + anclas.length) % anclas.length], jb = anclas[(k + 2) % anclas.length];
      const hayA = cerr || k > 0, hayB = cerr || k + 2 < anclas.length;
      const A0 = tp[i] === "s" && hayA ? (arcos[ia] ? sal[ia] : P(ia)) : [2 * S[0] - E[0], 2 * S[1] - E[1]];
      const B0 = tp[j] === "s" && hayB ? (arcos[jb] ? ent[jb] : P(jb)) : [2 * E[0] - S[0], 2 * E[1] - S[1]];
      const ti = tp[i] === "s" ? [(E[0] - A0[0]) / 6, (E[1] - A0[1]) / 6] : [(E[0] - S[0]) / 3, (E[1] - S[1]) / 3];
      const tj = tp[j] === "s" ? [(B0[0] - S[0]) / 6, (B0[1] - S[1]) / 6] : [(E[0] - S[0]) / 3, (E[1] - S[1]) / 3];
      T.push({b: [S, [S[0] + ti[0], S[1] + ti[1]], [E[0] - tj[0], E[1] - tj[1]], E]});
    } else if (dist(S, E) > 1e-9) T.push({l: [S, E]});
  }
  if (!cerr && arcos[anclas[anclas.length - 1]]) { const f = arcos[anclas[anclas.length - 1]]; T.push({a: {c: f.c, r: f.r, a0: f.a0, ba: f.ba}}); }
  return {T, cerrado: cerr};
}
function ptBez(b, t) { const u = 1 - t; return [u * u * u * b[0][0] + 3 * u * u * t * b[1][0] + 3 * u * t * t * b[2][0] + t * t * t * b[3][0], u * u * u * b[0][1] + 3 * u * u * t * b[1][1] + 3 * u * t * t * b[2][1] + t * t * t * b[3][1]]; }
function ptsBez(b, n) { n = n || 24; const out = []; for (let i = 0; i <= n; i++) out.push(ptBez(b, i / n)); return out; }
function largoBez(b) { const p = ptsBez(b, 32); let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i - 1], p[i]); return L; }
function esquinasRect(o) { const g = o.giro || 0; const c = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], w = Math.abs(o.b[0] - o.a[0]) / 2, h = Math.abs(o.b[1] - o.a[1]) / 2; const R = q => rotP(q, c, g); return [R([c[0] - w, c[1] - h]), R([c[0] + w, c[1] - h]), R([c[0] + w, c[1] + h]), R([c[0] - w, c[1] + h])]; }
function rectAPoli(o) { const p = esquinasRect(o); return {t: "polilinea", cerrada: true, v: p.map(q => o.r > 0 ? [q[0], q[1], "arco", o.r] : q)}; }
function rotP(p, c, g) { if (!g) return [p[0], p[1]]; const r = rad(g), co = Math.cos(r), si = Math.sin(r), x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * co - y * si, c[1] + x * si + y * co]; }
function ptsArco(c, r, a0, ba, n) { n = n || Math.max(6, Math.ceil(Math.abs(ba) / 8)); const out = []; for (let i = 0; i <= n; i++) { const a = rad(a0 + ba * i / n); out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); } return out; }
function ptsOvalo(o, n) { n = n || 72; const out = []; for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; out.push(rotP([o.c[0] + o.rx * Math.cos(a), o.c[1] + o.ry * Math.sin(a)], o.c, o.giro || 0)); } return out; }
// polígono aproximado (para caja, selección, imán)
function poliAprox(o) {
  const {T} = recorrido(o), out = [];
  for (const t of T) { if (t.l) { if (!out.length) out.push(t.l[0]); out.push(t.l[1]); } else if (t.a) { const p = ptsArco(t.a.c, t.a.r, t.a.a0, t.a.ba); if (out.length) p.shift(); out.push(...p); } else if (t.b) { const p = ptsBez(t.b); if (out.length) p.shift(); out.push(...p); } else if (t.e) out.push(...ptsOvalo(t.e)); }
  return out;
}
function puntosObj(o) {               // puntos característicos (imán)
  switch (o.t) {
    case "linea": return [o.a, o.b];
    case "polilinea": return o.v.concat((o.huecos || []).flat()).map(v => [v[0], v[1]]);
    case "rect": return esquinasRect(o).concat([[(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2]]);
    case "circulo": return [o.c, [o.c[0] + o.r, o.c[1]], [o.c[0] - o.r, o.c[1]], [o.c[0], o.c[1] + o.r], [o.c[0], o.c[1] - o.r]];
    case "ovalo": return [o.c].concat([0, 90, 180, 270].map(a => rotP([o.c[0] + o.rx * Math.cos(rad(a)), o.c[1] + o.ry * Math.sin(rad(a))], o.c, o.giro || 0)));
    case "arco": return [o.c, [o.c[0] + o.r * Math.cos(rad(o.ini)), o.c[1] + o.r * Math.sin(rad(o.ini))], [o.c[0] + o.r * Math.cos(rad(o.ini + o.barrido)), o.c[1] + o.r * Math.sin(rad(o.ini + o.barrido))]];
    case "texto": case "tabla": case "imagen": case "locus": return [o.p];
    case "escalera": return [o.p].concat(plantaEsc(o).items.flatMap(x => x.v));
    case "simbolo": return [o.p].concat(expandeSimbolo(o, escalaPintado).flatMap(puntosObj));
    case "cota": return [o.a, o.b];
    case "cadena": return o.pts;
    case "cotar": case "cotang": return [o.c]; case "llamada": case "nivel": case "norte": case "escalag": return [o.p];
    case "eje": case "pendiente": case "ruptura": return [o.a, o.b]; case "detalle": return esquinasRect(o);
    case "grupo": return o.objetos.flatMap(puntosObj);
    case "extrusion": return o.v.map(v => [v[0], v[1]]);
    case "solido": case "barrido": case "superficie": return (o.plano || []).flat();
    case "curva3": return NU.poli(o).filter((_, i, l) => i === 0 || i === l.length - 1 || o.g === 1).map(q => [q[0], q[1]]);
    case "muro": if (o.arco) { const A = arcoMuro(o), l = tramosMuro(o), p = rectMuro(l[0]), q = rectMuro(l[l.length - 1]); return [o.a, o.b, enArco(A, A.L / 2), A.c, p[0], p[3], q[1], q[2]]; } return [o.a, o.b].concat(rectMuro(o));
    case "rampa": { const R = trazaRampa(o); return o.v.concat(R && !R.corta ? R.piezas.flatMap(q => q.v) : []); } case "barandilla": return o.v.map(p => [p[0], p[1]]); case "cubierta": return o.v.concat(faldones(o).caras.flatMap(c => c.pol)); case "terreno": return o.borde || [];
  }
  return [];
}
function segmentosObj(o) {            // tramos rectos (imán: medios y cruces; recortar)
  if (o.t === "grupo") return o.objetos.flatMap(segmentosObj);
  if (o.t === "simbolo") return expandeSimbolo(o, escalaPintado).flatMap(segmentosObj);
  if (o.t === "escalera") return expandeEscalera(o, escalaPintado).flatMap(segmentosObj);
  if (o.t === "extrusion") return segmentosObj({t: "polilinea", v: o.v, cerrada: true});
  if (o.t === "solido" || o.t === "barrido" || o.t === "superficie") return o.plano || [];
  if (o.t === "eje" || o.t === "ruptura" || o.t === "pendiente") return [[o.a, o.b]];
  if (o.t === "texto" || o.t === "cota" || o.t === "cadena" || ANOTX.includes(o.t)) return [];
  if (o.t === "muro") { if (o.arco) return tramosMuro(o).flatMap(x => { const r = rectMuro(x); return [[x.a, x.b], [r[0], r[1]], [r[3], r[2]]]; }); const r = rectMuro(o); return [[o.a, o.b], [r[0], r[1]], [r[3], r[2]]]; }
  if (o.t === "terreno") return o.borde ? o.borde.map((p, i) => [p, o.borde[(i + 1) % o.borde.length]]) : [];      // sus curvas no enganchan: se dibuja encima como si no estuvieran
  if (FORMAS.includes(o.t)) return expandeForma(o, escalaPintado).filter(x => x.t !== "texto").flatMap(segmentosObj);
  const s = recorrido(o).T.filter(t => t.l).map(t => t.l);
  for (const h of o.huecos || []) s.push(...recorrido({t: "polilinea", v: h, cerrada: true}).T.filter(t => t.l).map(t => t.l));
  return s;
}
function cajaPts(p) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of p) { if (q[0] < x0) x0 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[0] > x1) x1 = q[0]; if (q[1] > y1) y1 = q[1]; } return [x0, y0, x1, y1]; }
function cajaObj(o) {
  if (o.t === "grupo") return cajaPts(o.objetos.map(cajaObj).flatMap(c => [[c[0], c[1]], [c[2], c[3]]]));
  if (o.t === "texto") return cajaTexto(o);
  if (o.t === "simbolo") return cajaPts(expandeSimbolo(o, escalaPintado).map(cajaObj).flatMap(c => isFinite(c[0]) ? [[c[0], c[1]], [c[2], c[3]]] : []));
  if (o.t === "escalera") return cajaPts(plantaEsc(o).items.filter((x, i, l) => (o.caso || "arranque") !== "arranque" || o.sobre !== "nada" || corteEsc(o, l) < 0 || i < corteEsc(o, l)).flatMap(x => x.v));
  if (o.t === "terreno") { const m = mallaTerreno(o); return m.caja || (m.caja = cajaPts(m.T.length ? m.T.flatMap(t => t.map(i => m.V[i])) : m.V)); }
  if (FORMAS.includes(o.t)) return cajaPts(expandeForma(o, escalaPintado).map(cajaObj).flatMap(c => [[c[0], c[1]], [c[2], c[3]]]));
  if (o.t === "tabla") return cajaPts(expandeTabla(o, escalaPintado).map(cajaObj).flatMap(c => [[c[0], c[1]], [c[2], c[3]]]));
  if (o.t === "imagen") return [o.p[0], o.p[1], o.p[0] + o.w, o.p[1] + o.h];
  if (o.t === "locus") { const d = 1.5 * (escalaPintado || 1); return [o.p[0] - d, o.p[1] - d, o.p[0] + d, o.p[1] + d]; }
  if (ANOTX.includes(o.t)) return cajaPts(expandeAnot(o, escalaPintado).map(cajaObj).flatMap(c => [[c[0], c[1]], [c[2], c[3]]]));
  if (o.t === "cota" || o.t === "cadena") return cajaPts(lineasCota(o).flat());
  if (o.t === "extrusion") return cajaPts(o.v);
  if (o.t === "barrido") { const m = Math.max(0, ...o.v.map(q => Math.abs(q[0]))); return o.plano && o.plano.length ? cajaPts(o.plano.flat()) : [o.c[0] - m, o.c[1] - m, o.c[0] + m, o.c[1] + m]; }
  if (o.t === "superficie") return o.plano && o.plano.length ? cajaPts(o.plano.flat()) : cajaPts(o.P.flat());
  if (o.t === "solido") return o.plano && o.plano.length ? cajaPts(o.plano.flat()) : cajaPts(componentes(o).flatMap(x => { const c = cajaObj(x); return [[c[0], c[1]], [c[2], c[3]]]; }));
  // caja exacta: extremos de líneas, arcos (incluidos sus puntos a 0/90/180/270°) y elipses
  const P = [];
  for (const t of recorrido(o).T) {
    if (t.l) P.push(t.l[0], t.l[1]);
    else if (t.a) { const {c, r, a0, ba} = t.a, A = q => [c[0] + r * Math.cos(rad(q)), c[1] + r * Math.sin(rad(q))]; P.push(A(a0), A(a0 + ba)); const lo = Math.min(a0, a0 + ba), hi = Math.max(a0, a0 + ba); for (let q = Math.ceil(lo / 90) * 90; q <= hi; q += 90) P.push(A(q)); }
    else if (t.b) P.push(...ptsBez(t.b, 32));
    else if (t.e) { const e = t.e, g = rad(e.giro || 0), hx = Math.hypot(e.rx * Math.cos(g), e.ry * Math.sin(g)), hy = Math.hypot(e.rx * Math.sin(g), e.ry * Math.cos(g)); P.push([e.c[0] - hx, e.c[1] - hy], [e.c[0] + hx, e.c[1] + hy]); }
  }
  return P.length ? cajaPts(P) : cajaPts(poliAprox(o));
}
function distSeg(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
function cruce(a, b, c, d, infinito) { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-12) return null; const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den; if (!infinito && (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9)) return null; return [a[0] + t * r[0], a[1] + t * r[1], t, u]; }
function dentro(p, pol) { let c = false; for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) { const a = pol[i], b = pol[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function distObj(p, o) {
  if (o.t === "grupo") return Math.min(...o.objetos.map(x => distObj(p, x)));
  if (o.t === "simbolo") return Math.min(...expandeSimbolo(o, escalaPintado).map(x => distObj(p, x)));
  if (o.t === "escalera") return Math.min(...expandeEscalera(o, escalaPintado).map(x => distSeg(p, x.a, x.b)));
  if (o.t === "locus") return dist(p, o.p);
  if (o.t === "terreno") { let m = Infinity; for (const c of curvasTerreno(o)) { const v = c.v; for (let i = 1; i < v.length; i++) { const d = distSeg(p, v[i - 1], v[i]); if (d < m) m = d; } } if (o.borde) o.borde.forEach((q, i) => { m = Math.min(m, distSeg(p, q, o.borde[(i + 1) % o.borde.length])); }); return m; }
  if (FORMAS.includes(o.t)) return Math.min(...expandeForma(o, escalaPintado).map(x => distObj(p, x)));
  if (ANOTX.includes(o.t)) return Math.min(...expandeAnot(o, escalaPintado).map(x => distObj(p, x)));
  if (o.t === "tabla" || o.t === "imagen") { const b = cajaObj(o); return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] ? 0 : Infinity; }
  if (o.t === "texto") { const b = cajaTexto(o); return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] ? 0 : Infinity; }
  if (o.t === "cota" || o.t === "cadena") { let m = Infinity; for (const [a, b] of lineasCota(o)) m = Math.min(m, distSeg(p, a, b)); return m; }
  if (o.t === "solido" || o.t === "barrido" || o.t === "superficie") { let m = Infinity; for (const [a, b] of (o.plano || [])) m = Math.min(m, distSeg(p, a, b)); return m; }
  if (o.t === "muro" && o.arco) return Math.min(...tramosMuro(o).map(x => distObj(p, x)));
  if (o.t === "muro") { const r = rectMuro(o); if (dentro(p, r)) return 0; let m = Infinity; for (let i = 0; i < 4; i++) m = Math.min(m, distSeg(p, r[i], r[(i + 1) % 4])); for (const s of (o.aberturas || []).flatMap(ab => simbolosAbertura(o, ab))) m = Math.min(m, distObj(p, s)); return m; }
  const pol = o.t === "extrusion" ? o.v : poliAprox(o); let m = Infinity;
  for (let i = 0; i < pol.length - 1; i++) m = Math.min(m, distSeg(p, pol[i], pol[i + 1]));
  const cerr = o.t === "extrusion" || recorrido(o).cerrado;
  for (const h of o.huecos || []) { const q = poliAprox({t: "polilinea", v: h, cerrada: true}); for (let i = 0; i < q.length; i++) m = Math.min(m, distSeg(p, q[i], q[(i + 1) % q.length])); }
  if (cerr && pol.length > 2) { m = Math.min(m, distSeg(p, pol[pol.length - 1], pol[0])); if (dentro(p, pol) && atrib(o).relleno) m = Math.min(m, 1e-6); }
  return m;
}

/* ---- transformaciones: matriz [a, b, c, d, e, f] → x' = a·x + c·y + e, y' = b·x + d·y + f */
const M = {
  mover: (dx, dy) => [1, 0, 0, 1, dx, dy],
  girar: (c, g) => { const r = rad(g), co = Math.cos(r), si = Math.sin(r); return [co, si, -si, co, c[0] - co * c[0] + si * c[1], c[1] - si * c[0] - co * c[1]]; },
  escalar: (c, fx, fy) => [fx, 0, 0, fy, c[0] * (1 - fx), c[1] * (1 - fy)],
  simetria: (p1, p2) => { const dx = p2[0] - p1[0], dy = p2[1] - p1[1], L = dx * dx + dy * dy || 1, a = (dx * dx - dy * dy) / L, b = 2 * dx * dy / L; return [a, b, b, -a, p1[0] - a * p1[0] - b * p1[1], p1[1] - b * p1[0] + a * p1[1]]; },
};
const mAp = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
function mInfo(m) { const det = m[0] * m[3] - m[1] * m[2], sx = Math.hypot(m[0], m[1]), sy = Math.abs(det) / (sx || 1), ang = grad(Math.atan2(m[1], m[0])); return {det, sx, sy, ang, espejo: det < 0, uniforme: Math.abs(sx - sy) < 1e-9 * Math.max(sx, 1)}; }
// aplica la matriz al objeto (en su sitio); devuelve el objeto (puede cambiar de tipo: rect girado → polilínea, círculo deformado → óvalo)
function transformar(o, m) {
  const I = mInfo(m), P = p => { const q = mAp(m, p); p[0] = q[0]; p[1] = q[1]; };
  switch (o.t) {
    case "linea": P(o.a); P(o.b); return o;
    case "polilinea": case "extrusion": for (const v of o.v.concat((o.huecos || []).flat())) { P(v); if (v[2] === "arco") v[3] = v[3] * Math.sqrt(I.sx * I.sy); } return o;
    case "rect": {
      const g = ((o.giro || 0) + I.ang) % 360, angOk = I.uniforme && !I.espejo || Math.abs(I.ang % 90) < 1e-6;
      if (angOk && !(o.giro) && Math.abs(I.ang % 90) < 1e-6) { const c = mAp(m, [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2]); let w = Math.abs(o.b[0] - o.a[0]) * I.sx / 2, h = Math.abs(o.b[1] - o.a[1]) * I.sy / 2; if (Math.abs(Math.abs(I.ang) % 180 - 90) < 1e-6) [w, h] = [Math.abs(o.b[1] - o.a[1]) * I.sx / 2, Math.abs(o.b[0] - o.a[0]) * I.sy / 2]; o.a = [c[0] - w, c[1] - h]; o.b = [c[0] + w, c[1] + h]; if (o.r) o.r *= Math.sqrt(I.sx * I.sy); return o; }
      const p = rectAPoli(o); Object.keys(o).forEach(k => { if (!["id", "clase", "lw", "linea", "pluma", "relleno", "bloq", "nombre"].includes(k)) delete o[k]; }); Object.assign(o, p); return transformar(o, m);
    }
    case "circulo": if (I.uniforme) { P(o.c); o.r *= I.sx; return o; } Object.assign(o, {t: "ovalo", rx: o.r, ry: o.r, giro: 0}); delete o.r; return transformar(o, m);
    case "ovalo": { P(o.c); if (I.uniforme) { o.rx *= I.sx; o.ry *= I.sx; o.giro = ((I.espejo ? I.ang - (o.giro || 0) : (o.giro || 0) + I.ang) % 360 + 360) % 360; } else { o.rx *= I.sx; o.ry *= I.sy; } return o; }
    case "arco": {
      const p1 = [o.c[0] + o.r * Math.cos(rad(o.ini)), o.c[1] + o.r * Math.sin(rad(o.ini))]; P(o.c); const q1 = mAp(m, p1);
      o.r *= Math.sqrt(I.sx * I.sy); let a = grad(Math.atan2(q1[1] - o.c[1], q1[0] - o.c[0]));
      if (I.espejo) { o.ini = a - o.barrido; } else o.ini = a;
      o.ini = (o.ini % 360 + 360) % 360; return o;
    }
    case "tabla": case "imagen": case "locus": P(o.p); return o;
    case "escalera": P(o.p); o.ang = (((I.espejo ? I.ang - (o.ang || 0) : (o.ang || 0) + I.ang) % 360) + 360) % 360; if (I.uniforme && I.sx !== 1) for (const k of ["ancho", "huella", "ojo"]) if (o[k]) o[k] = r3(o[k] * I.sx);
      if (I.espejo) { o.giros = (o.giros || []).map(g => g ? -g : 0); if (o.alin === "izq") o.alin = "der"; else if (o.alin === "der") o.alin = "izq"; } return o;
    case "simbolo": P(o.p); o.giro = ((o.giro || 0) + (I.espejo ? -I.ang : I.ang)) % 360; if (I.espejo) o.espejo = !o.espejo; if (I.uniforme) o.escala = r3((o.escala || 1) * I.sx); return o;
    case "texto": P(o.p); if (!I.espejo) o.giro = ((o.giro || 0) + I.ang) % 360; if (!I.uniforme || I.sx !== 1) o.pt = r3((o.pt || 6) * Math.sqrt(I.sx * I.sy)); return o;
    case "cota": { P(o.a); P(o.b); if (I.sx !== 1 || I.sy !== 1) o.d *= Math.sqrt(I.sx * I.sy); if (Math.abs(I.ang % 180) > 1e-6) { o.orient = "a"; } return o; }
    case "cadena": o.pts.forEach(P); return o;
    case "cotar": { P(o.c); const f = Math.sqrt(I.sx * I.sy); o.r *= f; o.ext = (o.ext || 0) * f; o.ang = I.espejo ? I.ang - o.ang : o.ang + I.ang; return o; }
    case "cotang": { P(o.c); o.r *= Math.sqrt(I.sx * I.sy); if (I.espejo) { const fin = I.ang - o.ini - o.barrido; o.ini = fin; } else o.ini += I.ang; return o; }
    case "llamada": P(o.p); P(o.q); return o;
    case "eje": case "pendiente": case "ruptura": case "detalle": P(o.a); P(o.b); return o;
    case "nivel": P(o.p); if (m[0] < -0.7) o.lado = -(o.lado || 1); return o;
    case "norte": P(o.p); o.ang = (((I.espejo ? I.ang - (o.ang === undefined ? 90 : o.ang) : (o.ang === undefined ? 90 : o.ang) + I.ang) % 360) + 360) % 360; return o;
    case "escalag": P(o.p); return o;
    case "rampa": o.v.forEach(P); if (I.uniforme && I.sx !== 1 && o.ancho) o.ancho = r3(o.ancho * I.sx); return o;
    case "barandilla": case "cubierta": o.v.forEach(P); return o;
    case "terreno": o.curvas = o.curvas.map(c => { const l = c[2].slice(), q = [0, 0]; for (let i = 0; i < l.length; i += 2) { q[0] = l[i]; q[1] = l[i + 1]; P(q); l[i] = r3(q[0]); l[i + 1] = r3(q[1]); } return [c[0], c[1], l]; }); o.puntos = (o.puntos || []).map(p => { const q = p.slice(); P(q); return q; }); if (o.borde) o.borde = o.borde.map(p => { const q = p.slice(); P(q); return q; }); return o;
    case "muro": { P(o.a); P(o.b); if (I.espejo && o.arco) o.arco = -o.arco; for (const k of ["recrecido", "camaras"]) if (o[k]) o[k] = o[k].map(r => r.map(q => { const x = q.slice(); P(x); return x; })); if (I.espejo) { if (o.alin === "izq") o.alin = "der"; else if (o.alin === "der") o.alin = "izq"; for (const ab of o.aberturas || []) ab.abre = -(ab.abre || 1); } return o; }
    case "grupo": o.objetos = o.objetos.map(x => transformar(x, m)); return o;
    case "barrido": { P(o.c); if (I.uniforme && I.sx !== 1) { for (const q of o.v) { q[0] *= I.sx; q[1] *= I.sx; } o.z0 = (o.z0 || 0) * I.sx; } if ((o.ang || 360) < 360) o.ini = I.espejo ? I.ang - (o.ini || 0) - o.ang : (o.ini || 0) + I.ang; if (o.plano) for (const l of o.plano) { P(l[0]); P(l[1]); } return o; }
    case "curva3": case "superficie": {
      const f = I.uniforme ? I.sx : 1; for (const q of NU.puntos(o)) { P(q); q[2] = (q[2] || 0) * f; } if (o.grosor) o.grosor *= f * (I.espejo ? -1 : 1);
      if (o.de) o.de.c.forEach((c, i) => { if (o.de.tipo === "camino" && i) { const b = cajaPts(c.P), w = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], z = mAp(m, w); for (const q of c.P) { q[0] = z[0] + (q[0] - w[0]) * f * (I.espejo ? -1 : 1); q[1] = z[1] + (q[1] - w[1]) * f; q[2] = (q[2] || 0) * f; } } else transformar(c, m); });
      if (o.plano) for (const l of o.plano) { P(l[0]); P(l[1]); } return o;
    }
    case "solido": o.a = transformar(o.a, m); if (o.b) o.b = transformar(o.b, m); if (o.aristas) for (const l of o.aristas) { P(l[0]); P(l[1]); }
      if (o.cuch) for (const q of o.cuch) { P(q.p); for (const k of ["e", "u", "w"]) { const x = q[k][0], y = q[k][1], f = 1 / (I.sx || 1); q[k][0] = (m[0] * x + m[2] * y) * f; q[k][1] = (m[1] * x + m[3] * y) * f; } }
      if (o.plano) for (const l of o.plano) { P(l[0]); P(l[1]); } return o;
  }
  return o;
}
// extrusiones que forman un sólido (en el orden del árbol)
function componentes(o) { return o.t === "solido" ? componentes(o.a).concat(o.b ? componentes(o.b) : []) : o.t === "extrusion" || o.t === "barrido" || o.t === "superficie" ? [o] : []; }
// sube o baja un objeto 3D (mm)
function subeObj(o, dz) {
  if (o.t === "curva3" || o.t === "superficie") { for (const q of NU.puntos(o)) q[2] = r3((q[2] || 0) + dz); if (o.de) o.de.c.forEach((c, i) => { if (!(o.de.tipo === "camino" && i)) subeObj(c, dz); }); }
  if (o.t === "extrusion" || o.t === "barrido") o.z0 = r3((o.z0 || 0) + dz); if (o.t === "grupo") o.objetos.forEach(x => subeObj(x, dz));
  if (o.t === "solido") { subeObj(o.a, dz); if (o.b) subeObj(o.b, dz); for (const l of o.aristas || []) { l[0][2] += dz; l[1][2] += dz; } for (const q of o.cuch || []) q.p[2] += dz; } return o;
}
function mueveObj(o, dx, dy) { return transformar(o, M.mover(dx, dy)); }
// convertir a polilínea (Modificar › Convertir)
function aPolilinea(o) {
  switch (o.t) {
    case "linea": return {t: "polilinea", cerrada: false, v: [o.a.slice(), o.b.slice()]};
    case "rect": return rectAPoli(o);
    case "circulo": { const c = o.c, r = o.r; return {t: "polilinea", cerrada: true, v: [[c[0] + r, c[1] - r, "arco", r], [c[0] + r, c[1] + r, "arco", r], [c[0] - r, c[1] + r, "arco", r], [c[0] - r, c[1] - r, "arco", r]]}; }
    case "ovalo": return {t: "polilinea", cerrada: true, v: ptsOvalo(o, 96)};
    case "arco": return {t: "polilinea", cerrada: false, v: ptsArco(o.c, o.r, o.ini, o.barrido)};
    case "polilinea": return o;
  }
  return null;
}

/* ======================================================================== atributos (los de Vectorworks: por clase o propios) */
let CLVP = null;                                     // Class Overrides del viewport que se está pintando: {clase: {lw, linea, pluma, relleno}}
function atrib(o) {
  let c = defClase(o.clase || "l-0.05"); if (CLVP && CLVP[o.clase || "l-0.05"]) c = Object.assign({}, c, CLVP[o.clase || "l-0.05"]);
  const linea = o.linea !== undefined ? o.linea : c.linea;
  let relleno = o.relleno !== undefined ? o.relleno : (c.relleno || null);
  // el relleno de la clase se pinta tal cual (p. ej. blanco en l-0.18): así se ve igual que en Vectorworks, que lo tapa todo igual
  return {lw: o.lw != null ? o.lw : (c.lw || 0.05), linea, pluma: o.pluma || c.pluma || [0, 0, 0], relleno};
}
function guionesDe(nombre) { if (!nombre) return null; if (nombre === "sin") return "sin"; const l = BIB.lineas[nombre]; return l && l.guiones && l.guiones.length ? l.guiones : null; }
// líneas de una trama en una caja; origen en el centro de la caja del objeto (como Vectorworks: GetFillOriginPoint = centro)
function lineasTrama(nombre, caja, e) {
  const t = BIB.tramas[nombre] || ((D.recursos || {}).tramas || {})[nombre]; if (!t) return [];
  const C = [(caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2];
  const f = t.unidad === "mundo" ? 1 : e * FAC.trama, out = [];
  for (const nv of t.niveles) {
    const a = rad(nv.ang), u = [Math.cos(a), Math.sin(a)], n = [-u[1], u[0]], esp = nv.esp * f; if (!(esp > 0)) continue;
    const o = [C[0] + nv.o[0] * f, C[1] + nv.o[1] * f], paso = [n[0] * esp + u[0] * (nv.desfase || 0) * f, n[1] * esp + u[1] * (nv.desfase || 0) * f];
    const esq = [[caja[0], caja[1]], [caja[2], caja[1]], [caja[0], caja[3]], [caja[2], caja[3]]];
    const pn = esq.map(q => (q[0] - o[0]) * n[0] + (q[1] - o[1]) * n[1]), pu = esq.map(q => q[0] * u[0] + q[1] * u[1]);
    const k0 = Math.floor(Math.min(...pn) / esp) - 1, k1 = Math.ceil(Math.max(...pn) / esp) + 1;
    if (k1 - k0 > 4000) return null;
    const tmin = Math.min(...pu), tmax = Math.max(...pu);
    for (let k = k0; k <= k1; k++) {
      const b = [o[0] + paso[0] * k, o[1] + paso[1] * k], tb = b[0] * u[0] + b[1] * u[1];
      if (!nv.periodo) { out.push([[b[0] + u[0] * (tmin - tb), b[1] + u[1] * (tmin - tb)], [b[0] + u[0] * (tmax - tb), b[1] + u[1] * (tmax - tb)], nv.lw, nv.color]); continue; }
      const P = nv.periodo * f, g = Math.max(nv.guion * f, 1e-4 * f), m0 = Math.floor((tmin - tb) / P) - 1, m1 = Math.ceil((tmax - tb) / P) + 1;
      if (m1 - m0 > 3000) return null;
      for (let m = m0; m <= m1; m++) { const s = m * P; out.push([[b[0] + u[0] * s, b[1] + u[1] * s], [b[0] + u[0] * (s + g), b[1] + u[1] * (s + g)], nv.lw, nv.color]); }
    }
  }
  return out;
}

/* ======================================================================== cotas (en mm de papel: e = escala con la que se ven) */
let escalaPintado = 1;
// Advanced Properties del viewport que se está pintando (Line Weight / Line Type / Hatch Line / Text Scale); 1 fuera de viewports
let FAC = {grosor: 1, tipo: 1, trama: 1, texto: 1};
// FACB: factor de grosor de toda la página (al exportar reducido manteniendo los grosores reales)
let FACB = {grosor: 1};
function facVP(v) { const a = (v && v.avanzado) || {}; return {grosor: (a.grosor || 1) * FACB.grosor, tipo: a.tipo || 1, trama: a.trama || 1, texto: a.texto || 1}; }
function tramosCota(o) { return o.t === "cadena" ? o.pts.slice(1).map((p, i) => [o.pts[i], p]) : [[o.a, o.b]]; }
function geoCota(o, a, b) {
  const or = o.orient || (Math.abs(a[0] - b[0]) < 1e-6 ? "v" : Math.abs(a[1] - b[1]) < 1e-6 ? "h" : "a");
  let p1, p2, ang, med;
  if (or === "h") { p1 = [a[0], a[1] + o.d]; p2 = [b[0], a[1] + o.d]; ang = 0; med = Math.abs(b[0] - a[0]); }
  else if (or === "v") { p1 = [a[0] + o.d, a[1]]; p2 = [a[0] + o.d, b[1]]; ang = 90; med = Math.abs(b[1] - a[1]); }
  else { const L0 = dist(a, b) || 1, n = [-(b[1] - a[1]) / L0, (b[0] - a[0]) / L0]; p1 = [a[0] + n[0] * o.d, a[1] + n[1] * o.d]; p2 = [b[0] + n[0] * o.d, b[1] + n[1] * o.d]; ang = grad(Math.atan2(b[1] - a[1], b[0] - a[0])); if (ang > 90 || ang <= -90) ang += 180; med = L0; }
  return {p1, p2, ang, med};
}
function lineasCota(o, e) {
  e = e || escalaPintado; const L = [];
  for (const [a, b] of tramosCota(o)) {
    const {p1, p2} = geoCota(o, a, b), sob = 1.0 * e;
    const ext = (pt, q) => { const L1 = dist(pt, q); if (L1 < 1e-6) return null; const u = [(q[0] - pt[0]) / L1, (q[1] - pt[1]) / L1]; return [[pt[0] + u[0] * Math.min(L1, 0.8 * e), pt[1] + u[1] * Math.min(L1, 0.8 * e)], [q[0] + u[0] * sob, q[1] + u[1] * sob]]; };
    const e1 = ext(a, p1), e2 = ext(b, p2); if (e1) L.push(e1); if (e2) L.push(e2);
    const Ld = dist(p1, p2) || 1, u = [(p2[0] - p1[0]) / Ld, (p2[1] - p1[1]) / Ld];
    L.push([[p1[0] - u[0] * e, p1[1] - u[1] * e], [p2[0] + u[0] * e, p2[1] + u[1] * e]]);
    const k = 0.9 * e, ob = [(u[0] - u[1]) * Math.SQRT1_2, (u[1] + u[0]) * Math.SQRT1_2];
    for (const p of [p1, p2]) L.push([[p[0] - ob[0] * k, p[1] - ob[1] * k], [p[0] + ob[0] * k, p[1] + ob[1] * k]]);
  }
  return L;
}
function textosCota(o, e) {
  e = e || escalaPintado;
  return tramosCota(o).map(([a, b]) => { const {p1, p2, ang, med} = geoCota(o, a, b); const m = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], r = rad(ang), sep = 0.7 * e; return {p: [m[0] - Math.sin(r) * sep, m[1] + Math.cos(r) * sep], ang, txt: o.texto ? {base: o.texto, sup: ""} : textoMedida(med), pt: o.pt || 6}; });
}
function textoMedida(mm) { const r = Math.round(mm); const m = Math.floor(r / 1000), resto = r - m * 1000, cm = Math.floor(resto / 10), sub = resto % 10; return {base: m + "," + String(cm).padStart(2, "0"), sup: sub ? String(sub) : ""}; }
// caja de texto aproximada (Helvetica): ancho medio 0,55 de la altura
function lineasTexto(o) { return String(o.txt == null ? "" : o.txt).split("\n"); }
function cajaTexto(o) {
  const e = escalaPintado, h = (o.pt || 6) * PT * e, ls = lineasTexto(o), w = Math.max(...ls.map(l => l.length)) * h * 0.55, il = h * (o.interlineado || 1.2), H = h + il * (ls.length - 1);
  const x = o.alin === "centro" ? -w / 2 : o.alin === "der" ? -w : 0;
  const y0 = -(H - h) - h * 0.25;
  const pts = [[x, y0], [x + w, y0], [x + w, h], [x, h]].map(q => rotP([o.p[0] + q[0], o.p[1] + q[1]], o.p, o.giro || 0));
  return cajaPts(pts);
}

/* ======================================================================== pintor (el mismo para pantalla y PDF) */
// L: lienzo; T: punto (unidades del objeto) → unidades del lienzo; k: mm de papel → lienzo; e: escala (mm del objeto por mm de papel)
function caminoObj(L, o, T) {
  const arcoBez = (c, r, a0, ba, primero) => {
    const n = Math.max(1, Math.ceil(Math.abs(ba) / 90)), st = ba / n;
    const P0 = [c[0] + r * Math.cos(rad(a0)), c[1] + r * Math.sin(rad(a0))];
    if (primero) L.moveTo(T(P0)); else L.lineTo(T(P0));
    for (let i = 0; i < n; i++) { const a1 = rad(a0 + st * i), a2 = rad(a0 + st * (i + 1)), k = 4 / 3 * Math.tan((a2 - a1) / 4); const A = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)], B = [c[0] + r * Math.cos(a2), c[1] + r * Math.sin(a2)]; L.bez(T([A[0] - k * r * Math.sin(a1), A[1] + k * r * Math.cos(a1)]), T([B[0] + k * r * Math.sin(a2), B[1] - k * r * Math.cos(a2)]), T(B)); }
  };
  const {T: tr, cerrado} = recorrido(o.t === "extrusion" ? {t: "polilinea", v: o.v, cerrada: true} : o);
  let primero = true;
  for (const t of tr) {
    if (t.l) { if (primero) L.moveTo(T(t.l[0])); else L.lineTo(T(t.l[0])); L.lineTo(T(t.l[1])); }
    else if (t.a) arcoBez(t.a.c, t.a.r, t.a.a0, t.a.ba, primero);
    else if (t.b) { if (primero) L.moveTo(T(t.b[0])); else L.lineTo(T(t.b[0])); L.bez(T(t.b[1]), T(t.b[2]), T(t.b[3])); }
    else if (t.e) { const p = ptsOvalo(t.e, 96); L.moveTo(T(p[0])); for (let i = 1; i < p.length; i++) L.lineTo(T(p[i])); }
    primero = false;
  }
  if (cerrado) L.close();
  if (cerrado && o.huecos) for (const h of o.huecos) { const sub = {t: "polilinea", v: h, cerrada: true}; let pr = true; for (const t of recorrido(sub).T) { if (t.l) { if (pr) L.moveTo(T(t.l[0])); else L.lineTo(T(t.l[0])); L.lineTo(T(t.l[1])); } else if (t.a) arcoBez(t.a.c, t.a.r, t.a.a0, t.a.ba, pr); else if (t.b) { if (pr) L.moveTo(T(t.b[0])); else L.lineTo(T(t.b[0])); L.bez(T(t.b[1]), T(t.b[2]), T(t.b[3])); } pr = false; } L.close(); }
  return cerrado;
}
function mezcla(c, k) { return c.map(x => Math.round(255 - (255 - x) * k)); }
function pintaObj(L, o, T, k, e, op) {
  op = op || {};
  if (o._oculto) return;
  if (o.estudio && !op._est) { if (op.sinEstudio) return; pintaObj(lienzoEstudio(L, k), o, T, k, e, Object.assign({}, op, {_est: true, color: op.color || [150, 150, 150]})); return; }
  escalaPintado = e;
  if (o.t === "muro") { pintaMuros(L, [o], T, k, e, () => op, true); return; }
  if (o.t === "grupo") { for (const x of o.objetos) pintaObj(L, x, T, k, e, op); return; }
  if (o.t === "simbolo") { for (const x of expandeSimbolo(o, e)) pintaObj(L, x, T, k, e, op); return; }
  if (o.t === "escalera") { for (const x of expandeEscalera(o, e)) pintaObj(L, x, T, k, e, op); return; }
  if (FORMAS.includes(o.t)) { for (const x of expandeForma(o, e)) pintaObj(L, x, T, k, e, op); return; }
  if (o.t === "tabla") { for (const x of expandeTabla(o, e)) pintaObj(L, x, T, k, e, op); return; }
  if (ANOTX.includes(o.t)) { for (const x of expandeAnot(o, e)) pintaObj(L, x, T, k, e, op); return; }
  if (o.t === "imagen") { if (L.imagen) L.imagen(o, T, op); return; }
  // locus: cruz de referencia (como en Vectorworks, no se imprime)
  if (o.t === "locus") { if (!L.loci) return; const q = T(o.p), d = 4; L.moveTo([q[0] - d, q[1] - d]); L.lineTo([q[0] + d, q[1] + d]); L.moveTo([q[0] - d, q[1] + d]); L.lineTo([q[0] + d, q[1] - d]); L.stroke(0.8, null, (op && op.color) || [0, 64, 255]); return; }
  const at = atrib(o), col = op.color || at.pluma;
  if (o.t === "texto") {
    const ls = lineasTexto(o), h = (o.pt || 6) * PT * FAC.texto, il = h * (o.interlineado || 1.2), g = rad(o.giro || 0);
    ls.forEach((l, i) => { const q = [o.p[0] + Math.sin(g) * il * i * e, o.p[1] - Math.cos(g) * il * i * e]; L.texto(T(q), l, h * k, !!o.negrita, o.alin || "izq", o.giro || 0, col, "", !!o.cursiva); });
    return;
  }
  if (o.t === "cota" || o.t === "cadena") {
    for (const [a, b] of lineasCota(o, e)) { L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(Math.max(at.lw, 0.05) * k * FAC.grosor, null, col); }
    for (const t of textosCota(o, e)) L.texto(T(t.p), t.txt.base, t.pt * k * PT * FAC.texto, false, "centro", t.ang, col, t.txt.sup);
    return;
  }
  if (o.t === "solido" || o.t === "barrido" || o.t === "superficie") { for (const [a, b] of (o.plano || [])) { L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(at.lw * k * FAC.grosor, null, col); } if (!o.plano && o.t === "superficie") { const {M: G} = NU.malla(o), n = G.length - 1, q = G[0].length - 1; for (const l of [G[0], G[n], G.map(f => f[0]), G.map(f => f[q])]) { l.forEach((p, i) => i ? L.lineTo(T(p)) : L.moveTo(T(p))); L.stroke(at.lw * k, null, col); } } else if (!o.plano) for (const x of componentes(o)) { caminoObj(L, x, T); L.stroke(at.lw * k, [1 * k, 1 * k], col); } return; }
  if ((o.material || o.acabado) && typeof pintaMaterialPoli === "function" && !op.sinRelleno && pintaMaterialPoli(L, o, T, k, e, op)) {
    caminoObj(L, o, T); const g0 = guionesDe(at.linea);                 // material y acabado en detalle (materiales.js), y el contorno
    if (g0 === "sin") { L.discard(); return; }
    L.stroke(at.lw * k * FAC.grosor, g0 ? g0.map(x => x * k * FAC.tipo) : null, col); return;
  }
  const cerrado = caminoObj(L, o, T);
  if (cerrado && at.relleno && !op.sinRelleno && !((o.material || o.acabado) && typeof detalleDe === "function")) {
    const r = at.relleno;
    if (r.trama && L.trama) { L.trama(r.trama, cajaObj(o), e); caminoObj(L, o, T); }
    else if (r.trama) {
      const lin = lineasTrama(r.trama, cajaObj(o), e);
      L.save(); L.clip();
      if (lin === null) L.fillSolid(op.color ? [150, 170, 255] : [205, 205, 205]);
      else for (const [a, b, lw, c] of lin) { L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(Math.max(lw || 0.05, 0.05) * k * FAC.grosor, null, op.color || (c && c.length ? c : [0, 0, 0]), true); }
      L.restore(); caminoObj(L, o, T);
    } else if (r.color) { L.fillSolid(op.color ? mezcla(op.color, 0.25) : (r.patron ? mezcla(r.color, 0.5) : r.color)); caminoObj(L, o, T); }
  }
  const g = guionesDe(at.linea);
  if (g === "sin") { L.discard(); return; }
  L.stroke(at.lw * k * FAC.grosor, g ? g.map(x => x * k * FAC.tipo) : null, col);
}

/* ---- objetos de estudio: a trazos, en gris claro (no salen en el PDF, las superficies, las comprobaciones ni el .vwx) */
function lienzoEstudio(L, k) { return Object.assign(Object.create(L), {stroke(w, dash, col, fina) { L.stroke(w, dash || [1.5 * k, 1 * k], col, fina); }, fillSolid(c) { L.fillSolid(mezcla(c, 0.35)); }}); }
/* ---- lienzo de pantalla (canvas 2D) */
function lienzoCanvas(ctx) {
  const css = c => "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
  let abierto = false;
  return {
    loci: true,
    moveTo(p) { if (!abierto) { ctx.beginPath(); abierto = true; } ctx.moveTo(p[0], p[1]); },
    lineTo(p) { if (!abierto) { ctx.beginPath(); abierto = true; ctx.moveTo(p[0], p[1]); } ctx.lineTo(p[0], p[1]); },
    bez(a, b, c) { ctx.bezierCurveTo(a[0], a[1], b[0], b[1], c[0], c[1]); },
    close() { ctx.closePath(); },
    stroke(w, dash, col, fina) { ctx.lineWidth = Math.max(w, fina ? 0.35 : 0.6); ctx.setLineDash(dash ? dash.map(x => Math.max(x, 0.01)) : []); ctx.lineCap = dash ? "butt" : "round"; ctx.lineJoin = "round"; ctx.strokeStyle = css(col); ctx.stroke(); abierto = false; },
    fillSolid(col) { ctx.fillStyle = css(col); ctx.fill(); abierto = false; },
    discard() { abierto = false; }, clip() { ctx.clip(); abierto = false; },
    save() { ctx.save(); }, restore() { ctx.restore(); abierto = false; },
    // plano de fondo (imagen): solo en pantalla y en el PDF rasterizado; nunca en el PDF vectorial
    imagen(o, T) { const im = imagenDe(o); if (!im) return; const a = T([o.p[0], o.p[1] + o.h]), b = T([o.p[0] + o.w, o.p[1] + o.h]), c = T(o.p); ctx.save(); ctx.globalAlpha = o.opacidad == null ? 0.5 : o.opacidad; ctx.transform(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]); ctx.drawImage(im, 0, 0, 1, 1); ctx.restore(); },
    texto(p, txt, hpx, negrita, alin, giro, col, sup, cursiva) {
      if (hpx < 1.0 || !txt) return;
      const f = s => (cursiva ? "italic " : "") + (negrita ? "bold " : "") + s.toFixed(2) + "px Helvetica, Arial, sans-serif";
      ctx.save(); ctx.translate(p[0], p[1]); if (giro) ctx.rotate(-rad(giro));
      ctx.font = f(hpx); const w = ctx.measureText(txt).width; let ws = 0; if (sup) { ctx.font = f(hpx * 0.6); ws = ctx.measureText(sup).width; ctx.font = f(hpx); }
      const x = alin === "centro" ? -(w + ws) / 2 : alin === "der" ? -(w + ws) : 0;
      ctx.fillStyle = css(col); ctx.textBaseline = "alphabetic"; ctx.fillText(txt, x, 0);
      if (sup) { ctx.font = f(hpx * 0.6); ctx.fillText(sup, x + w, -hpx * 0.4); }
      ctx.restore();
    }
  };
}
/* ---- lienzo PDF (jsPDF): vectorial, texto vivo */
function lienzoPdf(pdf) {
  return {
    moveTo(p) { pdf.moveTo(p[0], p[1]); }, lineTo(p) { pdf.lineTo(p[0], p[1]); },
    bez(a, b, c) { pdf.curveTo(a[0], a[1], b[0], b[1], c[0], c[1]); }, close() { pdf.close(); },
    stroke(w, dash, col) { pdf.setLineWidth(w); pdf.setLineDashPattern(dash || [], 0); pdf.setLineCap(dash ? 0 : 1); pdf.setLineJoin(1); pdf.setDrawColor(col[0], col[1], col[2]); pdf.stroke(); },
    fillSolid(col) { pdf.setFillColor(col[0], col[1], col[2]); pdf.fill(); },
    discard() { pdf.discardPath(); }, clip() { pdf.clip(); pdf.discardPath(); },
    save() { pdf.saveGraphicsState(); }, restore() { pdf.restoreGraphicsState(); },
    texto(p, txt, hmm, negrita, alin, giro, col, sup, cursiva) {
      if (!txt) return;
      pdf.setFont("helvetica", negrita ? (cursiva ? "bolditalic" : "bold") : (cursiva ? "italic" : "normal")); pdf.setTextColor(col[0], col[1], col[2]);
      const pt = hmm / PT; pdf.setFontSize(pt);
      const w = pdf.getTextWidth(txt); let ws = 0; if (sup) { pdf.setFontSize(pt * 0.6); ws = pdf.getTextWidth(sup); pdf.setFontSize(pt); }
      const dx = alin === "centro" ? -(w + ws) / 2 : alin === "der" ? -(w + ws) : 0, r = rad(giro || 0);
      const P = (x, y) => [p[0] + x * Math.cos(r) + y * Math.sin(r), p[1] - x * Math.sin(r) + y * Math.cos(r)];
      const q = P(dx, 0); pdf.text(txt, q[0], q[1], {angle: giro || 0, baseline: "alphabetic"});
      if (sup) { pdf.setFontSize(pt * 0.6); const s = P(dx + w, -hmm * 0.4); pdf.text(sup, s[0], s[1], {angle: giro || 0, baseline: "alphabetic"}); pdf.setFontSize(pt); }
    }
  };
}

/* ======================================================================== viewports */
// recorte: polígono en mm de modelo (2 puntos = rectángulo por esquinas opuestas). giro: grados, alrededor del centro del recorte
function recorteVP(v) { const R = v.recorte; if (R.length > 2) return R; const [a, b] = R; return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; }
function recorteRecto(v) { const R = recorteVP(v); if (R.length !== 4) return false; const c = cajaPts(R); return R.every(p => (Math.abs(p[0] - c[0]) < 1e-6 || Math.abs(p[0] - c[2]) < 1e-6) && (Math.abs(p[1] - c[1]) < 1e-6 || Math.abs(p[1] - c[3]) < 1e-6)); }
function geoVP(v) {
  const FR = cajaPts(v.recorte), Mc = [(FR[0] + FR[2]) / 2, (FR[1] + FR[3]) / 2], e = v.escala, g = rad(v.giro || 0), co = Math.cos(g), si = Math.sin(g);
  const S = p => { const x = (p[0] - Mc[0]) / e, y = (p[1] - Mc[1]) / e; return [v.centro[0] + x * co - y * si, v.centro[1] + x * si + y * co]; };
  const Minv = s => { const x = s[0] - v.centro[0], y = s[1] - v.centro[1]; return [Mc[0] + (x * co + y * si) * e, Mc[1] + (-x * si + y * co) * e]; };
  const pol = recorteVP(v).map(S), b = cajaPts(pol);
  return {FR, Mc, e, S, Minv, pol, marco: [[b[0], b[1]], [b[2], b[3]]]};
}
/* viewports con proyección: v.vista3d {vista, modo: "oculta" | "discontinua" | "alambre", claseO} y v.corte {a, b, prof, clase, trama, modo, claseO}. Las líneas las calcula
   tresd.js (LIN3D) y no se guardan: se rehacen solas al cambiar el modelo. El recorte va en mm del plano de la vista */
let LIN3D = null; const es3DVP = v => !!(v.vista3d || v.corte);
function capasDeVP(v) { const s = new Set(v.capas && v.capas.length ? v.capas : D.capas.map(c => c.n)), m = MIVIS && MIVIS[v.id] && MIVIS[v.id].capas; return D.capas.filter(c => m && c.n in m ? m[c.n] !== 2 : s.has(c.n)); }
// visibilidad en el viewport: 0 visible · 1 en gris · 2 invisible. Es del viewport: igual para todos y en el .vwx; encima, lo que cada uno oculte solo en su pantalla
let MIVIS = null;                                        // lo que quien mira ha ocultado solo para sí (app.js); null al exportar y en el servidor
function visClaseVP(v, c) { const m = MIVIS && MIVIS[v.id] && MIVIS[v.id].clases; if (m && c in m) return m[c]; if (v.clases && c in v.clases) return v.clases[c] === "gris" ? 1 : v.clases[c] ? 0 : 2; return c === "BIM-recintos" || /^3D/.test(c) ? 2 : 0; }
function visCapaVP(v, n) { const m = MIVIS && MIVIS[v.id] && MIVIS[v.id].capas; if (m && n in m) return m[n]; if (v.capas && v.capas.length && !v.capas.includes(n)) return 2; return (v.capasGris || []).includes(n) ? 1 : 0; }
// un lienzo en el que los textos giran con el viewport
function lienzoGirado(L, g) { return g ? Object.assign(Object.create(L), {texto(p, t, h, n, al, giro, col, sup, cur) { L.texto(p, t, h, n, al, (giro || 0) + g, col, sup, cur); }}) : L; }
/* El pintor de un viewport: el mismo en pantalla, PDF, imagen de Claude y miniaturas. op.gris: color de lo que va en gris; op.estudio: también lo de estudio; op.color: todo de ese color (al anotar encima) */
function pintaViewport(L, h, v, T, k, op) {
  const g = geoVP(v), Tm = p => T(g.S(p)), gris = op.gris === undefined ? [175, 175, 175] : op.gris, Lg = lienzoGirado(L, v.giro);
  const vis = o => visClaseVP(v, o.clase || "l-0.05");
  L.save(); g.pol.forEach((p, i) => i ? L.lineTo(T(p)) : L.moveTo(T(p))); L.close(); L.clip();
  FAC = facVP(v); CLVP = v.estilos || null;
  try {
    if (es3DVP(v)) { const l = LIN3D ? LIN3D(v) : (D.lin3d || {})[v.id], o3 = o => { const x = vis(o); if (x !== 2) pintaObj(Lg, o, Tm, k, v.escala, {color: op.color || (x === 1 || o._gris || o.enGris ? gris : null)}); }; if (l) l.forEach(o3); else pintaObj(Lg, {t: "texto", clase: "l-text", p: g.Mc, txt: LIN3D ? "Calculating the view…" : "3D view: open the drawing in the app to see it", pt: 8, alin: "centro"}, Tm, k, v.escala, {}); }
    else for (const c of capasDeVP(v)) {
      const cg = visCapaVP(v, c.n) === 1;
      const opVP = o => { const x = vis(o); return x === 2 || (o.estudio && !op.estudio) ? {oculto: true} : {color: op.color || (x === 1 || cg ? gris : null), sinEstudio: !op.estudio}; };
      pintaMuros(Lg, c.objetos, Tm, k, v.escala, opVP);
      for (const o of c.objetos) { if (o.t === "muro" && !o.estudio) continue; const x = opVP(o); if (x.oculto) continue; pintaObj(Lg, o, Tm, k, v.escala, x); }
    }
    L.restore();
    for (const o of ejesDeVP(v)) pintaObj(Lg, o, Tm, k, v.escala, {color: op.color || (o._gris ? gris : null)});
    for (const o of v.anotaciones || []) { const x = vis(o); if (x === 2 || (o.estudio && !op.estudio)) continue; pintaObj(Lg, o, Tm, k, v.escala, {color: op.colorAnot ? op.colorAnot(o) : x === 1 ? gris : null, sinEstudio: !op.estudio}); }
  } finally { FAC = facVP(null); CLVP = null; }
  if (v.borde) { const at = atrib({clase: v.borde}), gu = guionesDe(at.linea); g.pol.forEach((p, i) => i ? L.lineTo(T(p)) : L.moveTo(T(p))); L.close(); if (gu === "sin") L.discard(); else L.stroke(at.lw * k * FAC.grosor, gu ? gu.map(x => x * k) : null, at.pluma); }
  if (v.rotulo) for (const o of rotuloVP(h, v)) pintaObj(L, o, T, k, 1, {});
}
// título del dibujo (Drawing Label): número, título y escala, en la hoja (mm de papel). El número, si no se escribe, es el orden en la hoja
function numeroVP(h, v) { return v.rotulo && v.rotulo.num ? v.rotulo.num : String((h.viewports || []).filter(x => x.rotulo).indexOf(v) + 1); }
function rotuloVP(h, v) {
  const m = geoVP(v).marco, q = v.rotulo.pos || [0, -6], p = [m[0][0] + q[0], m[0][1] + q[1]], pt = v.rotulo.pt || 8, il = pt * PT * 1.25;
  const out = [{t: "texto", clase: "l-text", p, txt: numeroVP(h, v), pt, negrita: true, alin: "izq"}, {t: "texto", clase: "l-text", p: [p[0] + 6, p[1]], txt: v.titulo || v.n || "", pt, negrita: true, alin: "izq"}];
  if (v.rotulo.escala !== false) out.push({t: "texto", clase: "l-text", p: [p[0] + 6, p[1] - il], txt: "1_" + String(v.escala).replace(".", ","), pt, alin: "izq"});
  return out;
}

/* ---- cotas de radio, diámetro y ángulo, y llamadas: se dibujan con líneas, arcos y textos, y pasan a Vectorworks como lo que son
   cotar  {c, r, ang (grados), ext (lo que sale del círculo), diam, pt, texto}
   cotang {c, r (radio del arco de cota), ini, barrido, pt, texto}
   llamada {p (lo que señala), q (dónde va el texto), txt, pt, punta: "punto" | "flecha" | "nada"}: solo tramos rectos en horizontal y vertical */
/* Notas y ejes (Dims/Notes y Grid Line), también a tamaño de papel:
   eje       {a, b (clase l-eje), n (rótulo), globo: "ini" | "fin" | "ambos" | "no", diam (del globo, mm de papel), pt}
   nivel     {p, modo: "planta" | "alzado", z (mm; vacío en alzado: la altura de p sobre ref), ref (Y del ±0,00), lado: 1 | -1, largo (mm de papel), txt, pt}
   pendiente {a, b (hacia donde baja), valor, unidad: "%" | "°" | "1:n", txt, pt}
   norte     {p, ang (grados: hacia dónde está el norte), r (mm de papel), pt}
   escalag   {p, paso (mm reales por división), n (divisiones), esc (en una hoja: la escala del dibujo que mide), pt}
   ruptura   {a, b}
   detalle   {a, b (recuadro), n, hoja, pt} */
const ANOTX = ["cotar", "cotang", "llamada", "eje", "nivel", "pendiente", "norte", "escalag", "ruptura", "detalle"], NOTAS = ANOTX.slice(3);
const EJE = {diam: 7, pt: 6, linea: "ISO-10 Dashed Dotted", hombro: 2};
const nivelDe = o => o.z !== undefined && o.z !== null ? +o.z : o.p[1] - (o.ref || 0);
function txtNivel(mm) { const v = Math.round(mm / 10) / 100; return (v > 0 ? "+" : v < 0 ? "-" : "±") + Math.abs(v).toFixed(2).replace(".", ","); }
function txtPendiente(o) { const v = +o.valor || 0, t = String(Math.round(v * 100) / 100).replace(".", ","); return o.txt || (o.unidad === "1:n" ? "1:" + t : o.unidad === "°" ? t + "°" : t + " %"); }
// el rótulo que sigue: 1, 2, 3… · A, B… Z, AA… · E-1, E-2…
function sigRotulo(n) {
  n = String(n || ""); let m = n.match(/^(.*?)(\d+)$/); if (m) return m[1] + String(+m[2] + 1).padStart(m[2].length, "0");
  m = n.match(/^(.*?)([A-Z]+|[a-z]+)$/); if (!m) return n ? n + "1" : "1";
  const mi = m[2] === m[2].toLowerCase(), c = m[2].toUpperCase().split("").map(x => x.charCodeAt(0) - 65); let i = c.length - 1; while (i >= 0 && ++c[i] > 25) c[i--] = 0; if (i < 0) c.unshift(0);
  const r = c.map(x => String.fromCharCode(65 + x)).join(""); return m[1] + (mi ? r.toLowerCase() : r);
}
const angEje = o => ((grad(Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0])) % 180) + 180) % 180;
const mismaDir = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d) < 0.5; };
// rótulo libre para un eje nuevo: sigue la serie de los paralelos a él; la primera dirección va con números y la segunda con letras
function rotuloEje(lista, o) {
  const E = lista.filter(x => x.t === "eje" && x !== o), usados = new Set(E.map(x => x.n)), P = E.filter(x => mismaDir(angEje(x), angEje(o)));
  let n = P.length ? sigRotulo(P[P.length - 1].n) : E.length && E.every(x => /\d$/.test(x.n || "")) ? "A" : E.length ? "1" : Math.abs(angEje(o) - 90) < 45 ? "1" : "A"; for (let i = 0; usados.has(n) && i < 500; i++) n = sigRotulo(n); return n;
}
// «4000, 3x5000» → distancias
function luces(t) { if (Array.isArray(t)) return t.map(Number).filter(x => x > 0); const out = []; for (const x of String(t || "").replace(/\s*[x×*]\s*/gi, "x").split(/[;,\s]+/).filter(Boolean)) { const m = x.match(/^(\d+)x([\d.]+)$/), d = parseFloat(m ? m[2] : x); if (d > 0) for (let i = 0; i < (m ? +m[1] : 1); i++) out.push(d); } return out; }
/* una retícula entera: r = {x: luces entre los ejes verticales, y: entre los horizontales, vuelo, ang, nx, ny (primer rótulo), globoX, globoY}; p, el cruce de los dos primeros */
function reticula(r, p) {
  const X = [0], Y = [0]; for (const d of luces(r.x)) X.push(X[X.length - 1] + d); for (const d of luces(r.y)) Y.push(Y[Y.length - 1] + d);
  const v = r.vuelo === undefined ? 1500 : +r.vuelo, g = rad(r.ang || 0), P = (x, y) => [r3(p[0] + x * Math.cos(g) - y * Math.sin(g)), r3(p[1] + x * Math.sin(g) + y * Math.cos(g))], out = [];
  let n = r.nx || "1"; for (const x of X) { out.push({t: "eje", clase: "l-eje", a: P(x, -v), b: P(x, Y[Y.length - 1] + v), n, globo: r.globoX || "fin"}); n = sigRotulo(n); }
  n = r.ny || "A"; for (const y of Y) { out.push({t: "eje", clase: "l-eje", a: P(-v, y), b: P(X[X.length - 1] + v, y), n, globo: r.globoY || "ini"}); n = sigRotulo(n); } return out;
}
function crucesEjes(E) { const out = []; for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) { const c = cruce(E[i].a, E[i].b, E[j].a, E[j].b); if (c && !out.some(q => dist(q.p, c) < 1)) out.push({p: [r3(c[0]), r3(c[1])], ang: angEje(E[i]) > 45 && angEje(E[i]) <= 135 ? angEje(E[j]) : angEje(E[i])}); } return out; }
/* los ejes en una sección: los perpendiculares al corte, en vertical, con el globo por encima del recorte. Coordenadas del plano de la sección */
function ejesDeVP(v) {
  if (!v.corte || v.ejes === false) return []; const {a, b} = v.corte, L = dist(a, b) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], o0 = a[0] * u[0] + a[1] * u[1], F = cajaPts(v.recorte), e = v.escala, ya = new Set(), out = [];
  for (const c of capasDeVP(v)) for (const o of c.objetos) {
    if (o.t !== "eje" || o.estudio) continue; const vc = visClaseVP(v, o.clase || "l-eje"); if (vc === 2) continue; const l = dist(o.a, o.b) || 1; if (Math.abs((o.b[0] - o.a[0]) * u[0] + (o.b[1] - o.a[1]) * u[1]) / l > 0.02) continue;
    const x = r3(((o.a[0] + o.b[0]) * u[0] + (o.a[1] + o.b[1]) * u[1]) / 2 - o0), k = o.n + "|" + Math.round(x / 10); if (x < F[0] || x > F[2] || ya.has(k)) continue; ya.add(k);
    const n = Object.assign({}, o, {a: [x, F[1]], b: [x, F[3] + EJE.hombro * e], globo: "fin"}); delete n.id; if (vc === 1 || visCapaVP(v, c.n) === 1) n._gris = true; out.push(n);
  } return out;
}
function expandeAnot(o, e) {
  const cl = o.clase || (o.t === "eje" ? "l-eje" : o.t === "llamada" || NOTAS.includes(o.t) ? "l-text" : "Dimension"), out = [], pt = o.pt || 6, h = pt * PT * e, b = {clase: cl}; for (const k of ["lw", "linea", "pluma"]) if (o[k] !== undefined) b[k] = o[k];
  const lin = (a, c) => out.push(Object.assign({t: "linea", a, b: c}, b)), txt = (p, t, giro, alin) => out.push({t: "texto", clase: cl, p, txt: t, pt, giro: giro || 0, alin: alin || "centro"});
  const barra = (p, ang) => { const u = rad(ang + 45), q = 0.9 * e; lin([p[0] - q * Math.cos(u), p[1] - q * Math.sin(u)], [p[0] + q * Math.cos(u), p[1] + q * Math.sin(u)]); };
  const recto = a => { a = ((a % 360) + 360) % 360; return a > 90 && a <= 270 ? a - 180 : a > 270 ? a - 360 : a; };
  if (NOTAS.includes(o.t)) return expandeNota(o, e, {cl, out, pt, h, b, lin, txt, recto});
  if (o.t === "cotar") {
    const u = [Math.cos(rad(o.ang)), Math.sin(rad(o.ang))], P = d => [o.c[0] + u[0] * d, o.c[1] + u[1] * d], fin = o.r + Math.max(0, o.ext || 0), m = textoMedida(o.diam ? 2 * o.r : o.r);
    lin(P(o.diam ? -o.r : 0), P(fin)); barra(P(o.r), o.ang); if (o.diam) barra(P(-o.r), o.ang);
    const g = recto(o.ang), fuera = (o.ext || 0) > 4 * e, mt = P(fuera ? (o.r + fin) / 2 : o.diam ? 0 : o.r / 2), n = [-Math.sin(rad(g)), Math.cos(rad(g))];
    txt([mt[0] + n[0] * 0.7 * e, mt[1] + n[1] * 0.7 * e], o.texto || (o.diam ? "Ø " : "R ") + m.base + (m.sup ? "⁰¹²³⁴⁵⁶⁷⁸⁹"[m.sup] : ""), g);
  } else if (o.t === "cotang") {
    out.push(Object.assign({t: "arco", c: o.c, r: o.r, ini: o.ini, barrido: o.barrido}, b));
    for (const a of [o.ini, o.ini + o.barrido]) barra([o.c[0] + o.r * Math.cos(rad(a)), o.c[1] + o.r * Math.sin(rad(a))], a + 90);
    const am = o.ini + o.barrido / 2, g = recto(am - 90), arriba = Math.abs(((am - 90 - g) % 360 + 360) % 360) < 1, d = o.r + (arriba ? 0.7 * e : 0.7 * e + h * 0.72);
    txt([o.c[0] + d * Math.cos(rad(am)), o.c[1] + d * Math.sin(rad(am))], o.texto || String(Math.round(o.barrido * 10) / 10).replace(".", ",") + "°", g);
  } else {
    const p = o.p, q = o.q, codo = [p[0], q[1]], der = q[0] >= p[0], sep = 1 * e;
    if (Math.abs(q[1] - p[1]) > 1e-6) lin(p, codo); if (Math.abs(q[0] - p[0]) > 1e-6) lin(codo, q);
    const dir = Math.abs(q[1] - p[1]) > 1e-6 ? [0, Math.sign(q[1] - p[1])] : [der ? 1 : -1, 0], pu = o.punta || "punto";
    if (pu === "punto") out.push({t: "circulo", clase: cl, c: p, r: 0.35 * e, relleno: {color: [0, 0, 0]}});
    if (pu === "flecha") { const L1 = 1.6 * e, a = 0.35 * e, n = [-dir[1], dir[0]]; out.push({t: "polilinea", clase: cl, cerrada: true, relleno: {color: [0, 0, 0]}, v: [p.slice(), [p[0] + dir[0] * L1 + n[0] * a, p[1] + dir[1] * L1 + n[1] * a], [p[0] + dir[0] * L1 - n[0] * a, p[1] + dir[1] * L1 - n[1] * a]]}); }
    out.push({t: "texto", clase: cl, p: [q[0] + (der ? sep : -sep), q[1] - h * 0.36], txt: o.txt || "", pt, alin: der ? "izq" : "der", negrita: o.negrita, cursiva: o.cursiva});
  }
  return out;
}

function expandeNota(o, e, {cl, out, pt, h, b, lin, txt, recto}) {
  const NEGRO = {color: [0, 0, 0]}, fig = (v, extra) => out.push(Object.assign({t: "polilinea", cerrada: true, relleno: null, v}, b, extra)), T = (p, t, alin, extra) => out.push(Object.assign({t: "texto", clase: cl, p, txt: t, pt, alin: alin || "centro"}, extra));
  const dir = (a, c) => { const L = dist(a, c) || 1; return [(c[0] - a[0]) / L, (c[1] - a[1]) / L]; };
  if (o.t === "eje") {
    const u = dir(o.a, o.b), r = (o.diam || EJE.diam) / 2 * e, g = o.globo || "fin"; out.push(Object.assign({t: "linea", a: o.a, b: o.b}, cl === "l-eje" ? {} : {linea: EJE.linea}, b));
    for (const [si, p, s] of [[g === "ini" || g === "ambos", o.a, -1], [g === "fin" || g === "ambos", o.b, 1]]) if (si) { const c = [p[0] + u[0] * r * s, p[1] + u[1] * r * s]; out.push(Object.assign({t: "circulo", c, r, relleno: null}, b, {linea: null})); T([c[0], c[1] - h * 0.36], String(o.n || ""), "centro", {negrita: true}); }
  } else if (o.t === "nivel") {
    const s = o.lado === -1 ? -1 : 1, t = txtNivel(nivelDe(o)) + (o.txt ? "  " + o.txt : ""), p = o.p;
    if ((o.modo || "planta") === "planta") {
      const r = 1.1 * e; out.push(Object.assign({t: "circulo", c: p, r, relleno: null}, b)); for (const a of [0, 180]) fig([p.slice()].concat(ptsArco(p, r, a, 90, 8)), {relleno: NEGRO});
      T([p[0] + s * 2 * e, p[1] - h * 0.36], t, s > 0 ? "izq" : "der");
    } else { const w = 1.1 * e, a = 1.9 * e; lin(p, [p[0] + s * (o.largo || 14) * e, p[1]]); const x = p[0] + s * 1.6 * e; fig([[x, p[1]], [x + w, p[1] + a], [x - w, p[1] + a]]); T([x + s * 1.8 * e, p[1] + 0.8 * e], t, s > 0 ? "izq" : "der"); }
  } else if (o.t === "pendiente") {
    const u = dir(o.a, o.b), n = [-u[1], u[0]], q = o.b, L1 = 1.8 * e, w = 0.4 * e; lin(o.a, o.b); fig([q.slice(), [q[0] - u[0] * L1 + n[0] * w, q[1] - u[1] * L1 + n[1] * w], [q[0] - u[0] * L1 - n[0] * w, q[1] - u[1] * L1 - n[1] * w]], {relleno: NEGRO});
    const g = recto(grad(Math.atan2(u[1], u[0]))), m = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], k = [-Math.sin(rad(g)), Math.cos(rad(g))]; txt([m[0] + k[0] * 0.8 * e, m[1] + k[1] * 0.8 * e], txtPendiente(o), g);
  } else if (o.t === "norte") {
    const r = (o.r || 4) * e, a = rad(o.ang === undefined ? 90 : o.ang), u = [Math.cos(a), Math.sin(a)], P = d => [o.p[0] + u[0] * d, o.p[1] + u[1] * d], c = P(r + 1.4 * e + h * 0.5);
    out.push(Object.assign({t: "circulo", c: o.p, r, relleno: null}, b)); out.push(Object.assign({t: "linea", a: o.p.slice(), b: P(r)}, b, {lw: o.lw || 0.18})); T([c[0], c[1] - h * 0.36], "N", "centro", {negrita: true});
  } else if (o.t === "escalag") {
    const paso = +o.paso || 1000, d = o.esc ? paso / o.esc : paso, n = Math.max(1, Math.round(o.n || 5)), [x, y] = o.p, m = v => String(Math.round(v / 10) / 100).replace(".", ",");
    lin([x, y], [x + d * n, y]); for (let i = 0; i <= n; i++) { lin([x + d * i, y], [x + d * i, y + 1.2 * e]); T([x + d * i, y + 2 * e], m(paso * i) + (i === n ? " m" : ""), "centro"); if (i % 2 === 0 && i < n) out.push(Object.assign({t: "linea", a: [x + d * i, y], b: [x + d * (i + 1), y]}, b, {lw: 0.35})); }
  } else if (o.t === "ruptura") {
    const u = dir(o.a, o.b), n = [-u[1], u[0]], m = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], P = (x, y) => [m[0] + (u[0] * x + n[0] * y) * e, m[1] + (u[1] * x + n[1] * y) * e];
    out.push(Object.assign({t: "polilinea", cerrada: false, v: dist(o.a, o.b) > 4 * e ? [o.a.slice(), P(-1, 0), P(-0.4, 2), P(0.4, -2), P(1, 0), o.b.slice()] : [o.a.slice(), o.b.slice()]}, b));
  } else if (o.t === "detalle") {
    const x0 = Math.min(o.a[0], o.b[0]), x1 = Math.max(o.a[0], o.b[0]), y0 = Math.min(o.a[1], o.b[1]), y1 = Math.max(o.a[1], o.b[1]); fig([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], {clase: "l-dotted", linea: "ISO-07 Dotted", lw: o.lw || 0.07});
    T([x1 + 1.2 * e, y1 - h * 0.72], String(o.n || ""), "izq", {negrita: true}); if (o.hoja) T([x1 + 1.2 * e, y1 - h * 2], String(o.hoja), "izq");
  }
  return out;
}
// lo que Vectorworks no tiene igual se le pasa ya dibujado: al guardar (y en cada operación) se deja en o.objetos
function congelaDoc(doc) {
  const antes = D; D = doc; try {
    const r = (l, e) => { for (const o of l || []) { if (o.t === "grupo") r(o.objetos, e); if (o.t === "tabla") o.objetos = expandeTabla(o, e); if (NOTAS.includes(o.t)) o.objetos = expandeAnot(o, e); if (typeof FORMAS !== "undefined" && FORMAS.includes(o.t)) try { congelaForma(o, e); } catch (x) { o.objetos = []; o.malla = []; } } };
    for (const c of doc.capas || []) r(c.objetos, c.escala); for (const h of doc.hojas || []) { r(h.objetos, 1); for (const v of h.viewports || []) { r(v.anotaciones, v.escala); const E = ejesDeVP(v); if (E.length) v.ejesV = E.flatMap(o => expandeAnot(o, v.escala)); else delete v.ejesV; } }
  } finally { D = antes; }
}

/* ---- longitud y área de un objeto */
function longitudObj(o) {
  let L = 0;
  for (const t of recorrido(o).T) { if (t.l) L += dist(t.l[0], t.l[1]); else if (t.a) L += t.a.r * Math.abs(rad(t.a.ba)); else if (t.b) L += largoBez(t.b); else if (t.e) { const a = t.e.rx, b = t.e.ry, h = ((a - b) / (a + b)) ** 2; L += Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h))); } }
  return L;
}
function areaObj(o) {
  if (o.t === "circulo") return Math.PI * o.r * o.r;
  if (o.t === "ovalo") return Math.PI * o.rx * o.ry;
  if (o.t === "rect") { const w = Math.abs(o.b[0] - o.a[0]), h = Math.abs(o.b[1] - o.a[1]), r = Math.min(o.r || 0, w / 2, h / 2); return w * h - (4 - Math.PI) * r * r; }
  const {T, cerrado} = recorrido(o); if (!cerrado) return null;
  const P = [];
  for (const t of T) { if (t.l) { if (!P.length) P.push(t.l[0]); P.push(t.l[1]); } else if (t.a) { const q = ptsArco(t.a.c, t.a.r, t.a.a0, t.a.ba, Math.max(8, Math.ceil(Math.abs(t.a.ba) * 2))); if (P.length) q.shift(); P.push(...q); } else if (t.b) { const q = ptsBez(t.b, 48); if (P.length) q.shift(); P.push(...q); } }
  let A = 0; for (let i = 0; i < P.length; i++) { const p1 = P[i], p2 = P[(i + 1) % P.length]; A += p1[0] * p2[1] - p2[0] * p1[1]; }
  return Math.abs(A) / 2;
}
/* ---- superficies: polilíneas cerradas, rectángulos, círculos… con nombre de estancia (o.espacio) */
function areaNeta(o) { let A = areaObj(o.t === "extrusion" ? {t: "polilinea", v: o.v, cerrada: true} : o) || 0; for (const h of o.huecos || []) A -= areaObj({t: "polilinea", v: h, cerrada: true}) || 0; return A; }
function espaciosDoc(capasN) {
  const out = []; if (!D) return out;
  for (const c of D.capas) { if (capasN && capasN.length && !capasN.includes(c.n)) continue; const r = l => { for (const o of l) { if (o.t === "grupo") r(o.objetos); else if (o.espacio && !o.estudio) out.push({capa: c.n, nombre: o.espacio, area: areaNeta(o)}); } }; r(c.objetos); }
  return out;
}
// cuadro de superficies vivo: se recalcula al pintar; al guardar se congela en o.objetos para el paso a .vwx
function expandeTabla(o, e) {
  e = e || 1; const pt = o.pt || 6, fil = 4.2 * e, w1 = (o.ancho || 45) * e, w2 = 18 * e, x0 = o.p[0], out = [];
  let y = o.p[1];
  const txt = (p, t, extra) => out.push(Object.assign({t: "texto", clase: o.clase || "l-text", p, txt: t, pt}, extra || {}));
  const raya = (cl, yy) => out.push({t: "linea", clase: cl, a: [x0, yy], b: [x0 + w1 + w2, yy]});
  const m2 = a => (a / 1e6).toFixed(2).replace(".", ",");
  txt([x0, y - fil + 1.3 * e], o.titulo || "Superficies útiles", {negrita: true}); y -= fil;
  txt([x0, y - fil + 1.3 * e], "Estancia", {negrita: true}); txt([x0 + w1 + w2, y - fil + 1.3 * e], "m²", {negrita: true, alin: "der"}); y -= fil; raya("l-0.05", y);
  const esp = espaciosDoc(o.capas), capas = [...new Set(esp.map(x => x.capa))]; let total = 0;
  capas.forEach((cn, i) => {
    const filas = esp.filter(x => x.capa === cn); let sub = 0;
    if (capas.length > 1) { txt([x0, y - fil + 1.3 * e], cn, {cursiva: true}); y -= fil; }
    for (const f of filas) { txt([x0, y - fil + 1.3 * e], f.nombre); txt([x0 + w1 + w2, y - fil + 1.3 * e], m2(f.area), {alin: "der"}); y -= fil; sub += f.area; }
    if (capas.length > 1) { txt([x0, y - fil + 1.3 * e], "Subtotal"); txt([x0 + w1 + w2, y - fil + 1.3 * e], m2(sub), {alin: "der"}); y -= fil; }
    if (i < capas.length - 1) raya("l-dotted", y);
    total += sub;
  });
  raya("l-0.05", y);
  txt([x0, y - fil + 1.3 * e], "Total", {negrita: true}); txt([x0 + w1 + w2, y - fil + 1.3 * e], m2(total), {negrita: true, alin: "der"});
  return out;
}

// imágenes del documento (D.imagenes: id → dataURL), cargadas una vez
const IMG = new Map();
function imagenDe(o) {
  const src = D && D.imagenes && D.imagenes[o.img]; if (!src) return null;
  let im = IMG.get(o.img); if (!im || im._src !== src) { im = new Image(); im._src = src; im.onload = () => { if (typeof pedir === "function") pedir(); }; im.src = src; IMG.set(o.img, im); }
  return im.complete && im.naturalWidth ? im : null;
}

/* ---- símbolos (Resource Manager): D.simbolos[nombre] = {objetos (alrededor del punto de inserción 0,0), pagina: tamaño en mm de papel} */
function matSimbolo(o, e) {
  const f = (((D.simbolos || {})[o.nombre] || {}).pagina ? (e || 1) : 1) * (o.escala || 1); let m = M.escalar([0, 0], o.espejo ? -f : f, f);
  if (o.giro) { const g = M.girar([0, 0], o.giro); m = [g[0] * m[0] + g[2] * m[1], g[1] * m[0] + g[3] * m[1], g[0] * m[2] + g[2] * m[3], g[1] * m[2] + g[3] * m[3], 0, 0]; }
  m[4] += o.p[0]; m[5] += o.p[1]; return m;
}
function expandeSimbolo(o, e) {
  const def = D && D.simbolos && D.simbolos[o.nombre]; if (!def) return [];
  const m = matSimbolo(o, e);
  return def.objetos.map(x => { const c = transformar(clon(x), m); if (x.pt) c.pt = r3(x.pt * (o.escala || 1)); if (!c.clase || c.clase === "None") c.clase = o.clase || c.clase; for (const k of ["lw", "linea", "pluma", "relleno"]) if (c[k] === undefined && o[k] !== undefined) c[k] = clon(o[k]); return c; });
}
