"use strict";
/* nurbs.js · curvas y superficies libres, como en Vectorworks: Convert to NURBS Curve, Loft Surface, Create Surface from Curves, Extrude Along Path,
   NURBS Surface y Shell. La superficie es siempre una rejilla de puntos de control (nucleo.js, NU), la misma que se crea en Vectorworks; `de` guarda las
   curvas de las que sale, para poder editarlas y rehacerla. */
const Nurbs = (() => {
  const v = {s: (a, b) => a.map((x, i) => x - b[i]), m: (a, b) => a.map((x, i) => x + b[i]), k: (a, f) => a.map(x => x * f), p: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], x: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l: a => Math.hypot(...a), n: a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }};
  const d3 = (a, b) => v.l(v.s(a, b)), P3 = q => q.map(r3), CON = ["clase", "lw", "linea", "pluma", "relleno", "nombre"], dePiezas = ["linea", "polilinea", "rect", "circulo", "ovalo", "arco", "curva3"];
  const limpia = l => l.filter((q, i) => !i || d3(q, l[i - 1]) > 1e-3);
  // puntos a unas fracciones de la longitud
  function enLargo(l, F) { const L = [0]; for (let i = 1; i < l.length; i++) L.push(L[i - 1] + d3(l[i], l[i - 1])); const T = L[L.length - 1]; let i = 1; return F.map(f => { const s = f * T; if (i > 1 && L[i - 1] > s) i = 1; while (i < l.length - 1 && L[i] < s) i++; const t = L[i] > L[i - 1] ? (s - L[i - 1]) / (L[i] - L[i - 1]) : 0; return l[i - 1].map((x, c) => x + (l[i][c] - x) * Math.max(0, Math.min(1, t))); }); }
  const largo = l => l.slice(1).reduce((s, q, i) => s + d3(q, l[i]), 0), fraccs = l => { const T = largo(l) || 1; let s = 0; return l.map((q, i) => (s += i ? d3(q, l[i - 1]) : 0) / T); };
  const giros = (l, cerr) => { const n = l.length, g = []; for (let i = cerr ? 0 : 1; i < n - 1; i++) { const a = i ? l[i - 1] : l[n - 2], u = v.n(v.s(l[i], a)), w = v.n(v.s(l[i + 1], l[i])); g.push(Math.acos(Math.max(-1, Math.min(1, v.p(u, w)))) * 180 / Math.PI); } return g; };
  const suave = (l, cerr) => l.length > 8 && Math.max(...giros(l, cerr)) < 20;
  const greF = (n, g) => { g = NU.grado(n, g); return NU.greville(n, g).map(x => x / (n - g)); };
  // línea fina → curva cúbica que pasa por ella, con los puntos justos
  function cubica(l) { const T = largo(l), cerca = q => { let m = Infinity; for (let i = 1; i < l.length; i++) { const a = l[i - 1], u = v.s(l[i], a), k = v.p(u, u), t = k ? Math.max(0, Math.min(1, v.p(v.s(q, a), u) / k)) : 0; m = Math.min(m, d3(q, v.m(a, v.k(u, t)))); } return m; }; let P; for (const n of [6, 8, 12, 16, 24, 36, 54]) { P = NU.ajusta(enLargo(l, greF(n, 3)), 3); if (Math.max(...NU.parte(n, 3, 4).map(u => cerca(NU.punto(P, 3, u)))) < Math.max(0.05, T * 5e-5)) break; } if (d3(l[0], l[l.length - 1]) < 1e-3) P[P.length - 1] = P[0].slice(); return P; }
  const fina = c => c.g === 1 ? c.P : NU.parte(c.P.length, c.g, 12).map(u => NU.punto(c.P, c.g, u));

  /* ---- de una figura plana a una curva 3D: tumbada a la cota z o de pie (la Y del dibujo es la altura, sobre su borde de abajo) */
  function aCurva(o, z, pie) {
    if (o.t === "curva3") return {t: "curva3", P: clon(o.P), g: o.g}; const cerr = recorrido(o).cerrado; let l = o.t === "linea" ? [o.a, o.b] : anillo(o); l = l.map(q => [q[0], q[1], 0]); if (cerr) l.push(l[0].slice()); l = limpia(l); const y0 = cajaPts(l)[1];
    l = l.map(q => pie ? [q[0], y0, q[1] - y0 + z] : [q[0], q[1], z]); return suave(l, cerr) ? {t: "curva3", P: cubica(l).map(P3), g: 3} : {t: "curva3", P: l.map(P3), g: 1};
  }
  const cerr = c => NU.cerrada(c), curva = (c, base) => { const o = {id: nid(), t: "curva3", clase: "l-0.05", P: c.P, g: c.g}; for (const k of CON) if (base && base[k] !== undefined && k !== "relleno") o[k] = clon(base[k]); return o; };

  /* ---- Loft: las curvas, una tras otra, con los mismos puntos y sin retorcerse */
  function casa(C) {
    C = C.map(c => ({P: clon(c.P), g: c.g})); const todas = C.every(cerr), centro = l => v.k(l.reduce(v.m, [0, 0, 0]), 1 / l.length);
    const mismas = C.every(c => c.g === C[0].g && c.P.length === C[0].P.length);
    let ant = null; for (const c of C) {
      if (!todas) { if (ant) { const a = ant.P, n = a.length - 1, m = c.P.length - 1; if (d3(a[0], c.P[0]) + d3(a[n], c.P[m]) > d3(a[0], c.P[m]) + d3(a[n], c.P[0]) + 1e-6) c.P.reverse(); } ant = c; continue; }
      const nor = l => l.slice(1).reduce((s, q, i) => v.m(s, v.x(v.s(l[i], l[0]), v.s(q, l[0]))), [0, 0, 0]);
      if (ant) {
        if (v.p(nor(ant.P), nor(c.P)) < 0) c.P.reverse();
        // el principio de cada curva, enfrente del de la anterior
        const l = c.g === 1 || mismas && c.g === 1 ? c.P.slice(0, -1) : fina(c).slice(0, -1), ca = centro((ant.g === 1 ? ant.P : fina(ant)).slice(0, -1)), cc = centro(l), ia = v.s(ant.P[0], ca), k = v.l(v.s(l[0], cc)) / (v.l(ia) || 1); let m = 0, md = Infinity; l.forEach((q, i) => { const d = d3(v.s(q, cc), v.k(ia, k)); if (d < md - 1e-6) { md = d; m = i; } });
        if (m) { const g = l.slice(m).concat(l.slice(0, m)); g.push(g[0].slice()); if (c.g === 1) c.P = g; else { c.P = NU.ajusta(enLargo(g, greF(c.P.length, 3)), 3); c.P[c.P.length - 1] = c.P[0].slice(); } }
      } ant = c;
    }
    if (mismas) return {F: C.map(c => c.P), g: C[0].g};
    const l = C.map(fina); if (C.every((c, i) => c.g > 1 || suave(l[i], cerr(c)) || c.P.length === 2)) { const n = Math.max(8, ...C.map(c => c.g > 1 ? c.P.length : 0)); return {F: l.map((x, i) => { const P = NU.ajusta(enLargo(x, greF(n, 3)), 3); if (cerr(C[i])) P[n - 1] = P[0].slice(); return P; }), g: 3}; }
    // con esquinas: los vértices de todas, por la fracción de su longitud
    let F = [...new Set(l.flatMap(fraccs).map(x => Math.round(x * 1e5) / 1e5))].sort((a, b) => a - b); F = F.filter((x, i) => !i || x - F[i - 1] > 5e-4); F[F.length - 1] = 1; return {F: l.map(x => enLargo(x, F)), g: 1};
  }
  function rejilla(F, gu, ruled, cierra) {                    // F[v][u] secciones → P[u][v]
    if (cierra) F = F.concat([clon(F[0])]); const gv = ruled ? 1 : NU.grado(F.length, 3), P = F[0].map((_, i) => NU.ajusta(F.map(f => f[i]), gv).map(P3)); if (cierra) for (const f of P) f[f.length - 1] = f[0].slice(); return {P, gu: NU.grado(F[0].length, gu), gv};
  }
  const loft = de => { const {F, g} = casa(de.c); return rejilla(F, g, de.reglado, de.cierra && F.length > 2); };

  /* ---- Create Surface from Curves: 3 o 4 curvas que cierran un contorno (superficie de Coons); con 2, reglada entre ellas */
  function bordes(de) {
    if (de.c.length === 2) return loft({c: de.c, reglado: true}); const l = de.c.map(c => ({c, l: limpia(fina(c))})), tol = Math.max(...l.map(x => largo(x.l))) * 0.02 + 1, S = [l.shift()];
    while (l.length) { const f = S[S.length - 1].l.slice(-1)[0]; let m = null; for (const x of l) for (const inv of [0, 1]) { const d = d3(f, inv ? x.l[x.l.length - 1] : x.l[0]); if (!m || d < m.d) m = {x, inv, d}; } if (m.d > tol) return null; if (m.inv) m.x.l.reverse(); S.push(m.x); l.splice(l.indexOf(m.x), 1); }
    if (d3(S[S.length - 1].l.slice(-1)[0], S[0].l[0]) > tol) return null; if (S.length === 3) { const q = S[2].l[0]; S.splice(2, 0, {c: {g: 1, P: [q, q]}, l: [q, q]}); }
    const C = S.map(x => x.l); C[2].reverse(); C[3].reverse(); const g = i => [C[i], C[i + 2]].every(x => x.length === 2) ? 1 : 3, nu = g(0) === 1 ? 2 : 12, nv = g(1) === 1 ? 2 : 12, fu = greF(nu, g(0)), fv = greF(nv, g(1)), A = enLargo(C[0], fu), B = enLargo(C[2], fu), I = enLargo(C[3], fv), D1 = enLargo(C[1], fv);
    const Q = fu.map((s, i) => fv.map((t, j) => [0, 1, 2].map(k => (1 - t) * A[i][k] + t * B[i][k] + (1 - s) * I[j][k] + s * D1[j][k] - ((1 - s) * (1 - t) * A[0][k] + s * (1 - t) * A[nu - 1][k] + (1 - s) * t * B[0][k] + s * t * B[nu - 1][k]))));
    const H = Q.map(f => NU.ajusta(f, g(1))), P = H.map(f => f.map(() => null)); for (let j = 0; j < nv; j++) NU.ajusta(H.map(f => f[j]), g(0)).forEach((q, i) => P[i][j] = P3(q)); return {P, gu: g(0), gv: g(1)};
  }

  /* ---- Extrude Along Path: el perfil (su dibujo en planta) recorre el camino, siempre de pie; en las esquinas, a inglete */
  function camino(de) {
    const [cam, per] = de.c, l0 = limpia(fina(cam)), cc = cerr(cam), rec = cam.g === 1 && !suave(l0, cc), b = cajaPts(fina(per)), c0 = [(b[0] + b[2]) / 2, de.base ? b[1] : (b[1] + b[3]) / 2]; if (l0.length < 2) return null;
    const O = per.P.map(q => [q[0] - c0[0], q[1] - c0[1]]), marco = t => { let r = v.x(t, [0, 0, 1]); if (v.l(r) < 0.03) r = [1, 0, 0]; r = v.n(v.s(r, v.k(t, v.p(r, t)))); return [r, v.x(r, t)]; }, F = [];
    if (rec) {
      const n = l0.length, t = l0.slice(1).map((q, i) => v.n(v.s(q, l0[i]))), bis = i => i > 0 && i < n - 1 ? v.n(v.m(t[i - 1], t[i])) : cc ? v.n(v.m(t[n - 2], t[0])) : i ? t[n - 2] : t[0], al = (q, d, i) => { const N = bis(i), k = v.p(d, N); return Math.abs(k) < 0.05 ? q : v.m(q, v.k(d, v.p(v.s(l0[i], q), N) / k)); };
      const [r, u] = marco(t[0]); let S = O.map(o => al(v.m(l0[0], v.m(v.k(r, o[0]), v.k(u, o[1]))), t[0], 0)); F.push(S); for (let i = 1; i < n; i++) { S = S.map(q => al(q, t[i - 1], i)); F.push(S); } if (cc) F[n - 1] = clon(F[0]);
      return rejilla(F, per.g, true, false);
    }
    const n = Math.max(8, Math.min(48, cam.g > 1 ? (cam.P.length - 1) * 3 + 1 : 24)), fr = greF(n, 3), Q = enLargo(l0, fr), tan = fr.map(f => { const h = 0.002, a = cc ? (f - h + 1) % 1 : Math.max(0, f - h), z = cc ? (f + h) % 1 : Math.min(1, f + h); return v.n(v.s(enLargo(l0, [z])[0], enLargo(l0, [a])[0])); }), pie = tan.every(t => Math.abs(t[2]) < 0.97);
    let [r, u] = marco(tan[0]); Q.forEach((q, i) => { if (pie) [r, u] = marco(tan[i]); else if (i) { r = v.n(v.s(r, v.k(tan[i], v.p(r, tan[i])))); u = v.x(r, tan[i]); } F.push(O.map(o => v.m(q, v.m(v.k(r, o[0]), v.k(u, o[1]))))); }); if (cc && pie) F[n - 1] = clon(F[0]); return rejilla(F, per.g, false, false);
  }
  const HAZ = {loft, bordes, camino}, haz = de => HAZ[de.tipo](de);

  /* ---- órdenes de menú */
  const elegidas = () => [...selec].filter(o => dePiezas.includes(o.t) && !o.bloq);
  function pon(quitar, de, base, extra) {
    let r = null; try { r = haz(de); } catch (e) { console.error(e); } if (!r || r.P.some(f => f.some(q => q.some(x => !isFinite(x))))) { toast(de.tipo === "bordes" ? "Those curves do not close an outline: their ends have to touch" : "The surface could not be worked out with those curves"); return null; }
    marca(); const l = listaEdit(), o = Object.assign({id: nid(), t: "superficie"}, r, {de}, extra); for (const k of CON) if (base[k] !== undefined) o[k] = clon(base[k]); if (!o.clase) o.clase = "l-0.05"; if (o.tapas && !NU.malla(o, 1, 1).cu) { delete o.tapas; toast("Open profiles: it is a surface, not a solid"); }
    const i = Math.min(...quitar.map(x => l.indexOf(x)).filter(x => x >= 0).concat([l.length])); for (const x of quitar) if (l.includes(x)) l.splice(l.indexOf(x), 1); l.splice(i, 0, o); if (window.Tres) Tres.planta(o); selec.clear(); selec.add(o); cambiado(); if (window.Tres) { if (Tres.abierto()) Tres.refresca(); else Tres.abrir(); } return o;
  }
  async function aCurvas() {
    const s = elegidas().filter(o => o.t !== "curva3"); if (!s.length) { toast("Select lines, arcs, circles or polylines"); return; }
    const r = await dialogo("Convert to NURBS Curve", '<label>Position<select name="p"><option value="">Flat (as drawn)</option><option value="1">Upright (drawn as an elevation)</option></select></label><label>Z (mm)<input name="z" value="0" inputmode="decimal"></label>', [["Cancel", null], ["OK", 1]]); if (!r) return;
    marca(); const l = listaEdit(); for (const o of s) { const c = curva(aCurva(o, pnum(r.f.z) || 0, !!r.f.p), o); l[l.indexOf(o)] = c; selec.delete(o); selec.add(c); } cambiado(); if (window.Tres && Tres.abierto()) Tres.refresca(); toast("NURBS curve: Move 3D and Rotate 3D place it; Reshape, in the 3D view, moves its points", 5000);
  }
  async function dlgLoft() {
    const s = elegidas(); if (s.length < 2) { toast("Select two or more profiles, in order"); return; } const planas = s.filter(o => o.t !== "curva3");
    const r = await dialogo("Loft Surface", '<p style="margin:0 0 8px;font-size:12px">' + s.length + ' profiles, in the order they were selected</p>' + (planas.length > 1 ? '<label>Height between flat profiles (mm)<input name="z" value="3000" inputmode="decimal"></label>' : "") + '<label><input type="checkbox" name="r"> Ruled (straight between profiles)</label><label><input type="checkbox" name="c"> Closed (last to first)</label><label><input type="checkbox" name="s" checked> Create Solid (closed profiles)</label>', [["Cancel", null], ["OK", 1]]); if (!r) return;
    let k = 0; const h = pnum(r.f.z) || 0, de = {tipo: "loft", c: s.map(o => o.t === "curva3" ? aCurva(o) : aCurva(o, h * k++, false))}; if (r.f.r) de.reglado = true; if (r.f.c) de.cierra = true; pon(s, de, s[0], r.f.s && de.c.every(cerr) ? {tapas: true} : {});
  }
  function dlgBordes() { const s = elegidas(); if (s.length < 2 || s.length > 4) { toast("Select 2, 3 or 4 curves that make the outline of the surface"); return; } pon(s, {tipo: "bordes", c: s.map(o => aCurva(o, 0))}, s[0], {}); }
  async function dlgCamino() {
    const s = elegidas(); if (s.length !== 2) { toast("Select the path and the profile"); return; } const ce = o => o.t === "curva3" ? cerr(o) : recorrido(o).cerrado, largoDe = o => largo(fina(aCurva(o, 0))); let i = s[0].t === "curva3" !== (s[1].t === "curva3") ? s.findIndex(o => o.t === "curva3") : ce(s[0]) !== ce(s[1]) ? s.findIndex(o => !ce(o)) : largoDe(s[0]) >= largoDe(s[1]) ? 0 : 1; const nom = o => (TIPOS[o.t] || [o.t])[0] + " · " + fmtL(largoDe(o));
    const r = await dialogo("Extrude Along Path", '<label>Path<select name="i">' + s.map((o, k) => '<option value="' + k + '"' + (k === i ? " selected" : "") + '>' + esc(nom(o)) + '</option>').join("") + '</select></label><label>Path Z (mm)<input name="z" value="0" inputmode="decimal"></label><label>Profile<select name="b"><option value="">Centered on the path</option><option value="1">Sitting on the path</option></select></label>', [["Cancel", null], ["OK", 1]]); if (!r) return;
    i = +r.f.i; const p = s[1 - i]; if (p.t === "curva3" && new Set(p.P.map(q => q[2])).size > 1) { toast("The profile has to be flat"); return; } const de = {tipo: "camino", c: [aCurva(s[i], pnum(r.f.z) || 0, false), aCurva(p, 0)]}; if (r.f.b) de.base = true; pon(s, de, p, cerr(de.c[1]) ? {tapas: true} : {});
  }
  async function dlgRejilla() {
    const o = sel().find(x => ["rect", "polilinea", "circulo", "ovalo"].includes(x.t) && !x.bloq); if (!o) { toast("Select a rectangle: it is the outline of the surface"); return; } const r = await pideNum("NURBS Surface", [["u", "Points in U", 5], ["v", "Points in V", 5], ["z", "Z (mm)", 0]]); if (!r) return; const n = [r.u, r.v].map(x => Math.max(2, Math.min(40, Math.round(x)))), g = n.map(x => NU.grado(x, 3)), e = o.t === "rect" ? esquinasRect(o) : (c => [[c[0], c[1]], [c[2], c[1]], [c[2], c[3]], [c[0], c[3]]])(cajaObj(o));
    const f = n.map((x, i) => greF(x, g[i])), P = f[0].map(s => f[1].map(t => P3([0, 1].map(k => (1 - s) * (1 - t) * e[0][k] + s * (1 - t) * e[1][k] + s * t * e[2][k] + (1 - s) * t * e[3][k]).concat([r.z])))); marca(); const l = listaEdit(), x = {id: nid(), t: "superficie", P, gu: g[0], gv: g[1]}; for (const k of CON) if (o[k] !== undefined) x[k] = clon(o[k]); l[l.indexOf(o)] = x; if (window.Tres) Tres.planta(x); selec.clear(); selec.add(x); cambiado(); if (window.Tres) { Tres.abrir(); Tres.refresca(); Tres.pon3("puntos"); }
  }
  // Shell: espesor a una superficie; una extrusión se vacía por dentro
  function metido(V, d) { const n = V.length, a = V.reduce((s, p, i) => { const q = V[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2, w = V.map((p, i) => { const q = V[(i + 1) % n], L = dist(p, q) || 1, m = [-(q[1] - p[1]) / L * Math.sign(a) * d, (q[0] - p[0]) / L * Math.sign(a) * d]; return [[p[0] + m[0], p[1] + m[1]], [q[0] + m[0], q[1] + m[1]]]; }), R = w.map((s, i) => { const h = w[(i + n - 1) % n]; return cruce(h[0], h[1], s[0], s[1], true) || s[0]; }).map(q => [r3(q[0]), r3(q[1])]); const ok = R.every((p, i) => { const q = R[(i + 1) % n], A = V[i], B = V[(i + 1) % n]; return (q[0] - p[0]) * (B[0] - A[0]) + (q[1] - p[1]) * (B[1] - A[1]) > 0; }); return ok ? R : null; }
  async function dlgShell() {
    const s = sel().filter(o => (o.t === "superficie" || o.t === "extrusion") && !o.bloq); if (!s.length) { toast("Select a surface or an extrude"); return; } const ex = s.some(o => o.t === "extrusion"), sup = s.some(o => o.t === "superficie"), t0 = (s.find(o => o.grosor) || {}).grosor;
    const r = await dialogo("Shell", '<label>Thickness (mm)' + (sup ? " · negative: to the other side" : "") + '<input name="t" value="' + nfmt(t0 || 100) + '" inputmode="decimal"></label>' + (ex ? '<label>Open side of the extrudes<select name="a"><option value="arriba">Top</option><option value="abajo">Bottom</option><option value="ambas">Top and bottom</option><option value="">None</option></select></label>' : ""), [["Cancel", null], ["OK", 1]]); if (!r) return; const t = pnum(r.f.t); if (!t) return;
    marca(); const l = listaEdit(); let mal = 0; for (const o of s) {
      if (o.t === "superficie") { o.grosor = t; delete o.tapas; if (window.Tres) Tres.planta(o); continue; }
      const g = Math.abs(t), v2 = metido(dedup(o.v), g), ar = r.f.a === "arriba" || r.f.a === "ambas", ab = r.f.a === "abajo" || r.f.a === "ambas", z0 = (o.z0 || 0) + (ab ? -10 : g), z1 = (o.z0 || 0) + o.h + (ar ? 10 : -g); if (!v2 || o.huecos || z1 - z0 < 1) { mal++; continue; }
      const n = Tres.booleana("resta", [clon(o), {id: nid(), t: "extrusion", clase: o.clase, v: v2, z0: r3(z0), h: r3(z1 - z0)}]); for (const k of CON) if (o[k] !== undefined) n[k] = clon(o[k]); n.id = o.id; l[l.indexOf(o)] = n; selec.delete(o); selec.add(n);
    } cambiado(); if (window.Tres && Tres.abierto()) Tres.refresca(); if (mal) toast(mal + " extrudes are too thin for that thickness, or have holes");
  }
  async function girar3D() {
    const s = sel().filter(o => (o.t === "curva3" || o.t === "superficie") && !o.bloq); if (!s.length) { toast("Rotate 3D works on NURBS curves and surfaces"); return; }
    const r = await dialogo("Rotate 3D", '<label>Around<select name="e"><option value="0">X</option><option value="1">Y</option><option value="2">Z</option></select></label><label>Angle (degrees)<input name="a" value="90" inputmode="decimal"></label>', [["Cancel", null], ["OK", 1]]); if (!r) return; const a = rad(pnum(r.f.a) || 0), e = +r.f.e, i = (e + 1) % 3, j = (e + 2) % 3, T = s.flatMap(NU.puntos), c = [0, 1, 2].map(k => (Math.min(...T.map(q => q[k])) + Math.max(...T.map(q => q[k]))) / 2); c[2] = Math.min(...T.map(q => q[2]));
    marca(); for (const o of s) { for (const q of NU.puntos(o)) { const x = q[i] - c[i], y = q[j] - c[j]; q[i] = r3(c[i] + x * Math.cos(a) - y * Math.sin(a)); q[j] = r3(c[j] + x * Math.sin(a) + y * Math.cos(a)); } delete o.de; if (o.t === "superficie" && window.Tres) Tres.planta(o); } cambiado(); if (window.Tres && Tres.abierto()) Tres.refresca();
  }
  // Object Info
  function info(o) {
    if (o.t === "curva3") return fila("Degree · Points", [ro(NU.grado(o.P.length, o.g) + " · " + o.P.length + (cerr(o) ? " · closed" : ""))], true) + fila("Length", [ro(fmtL(largo(NU.poli(o))))], true) + '<div class="botones"><button class="btn" id="bNP">Reshape</button><button class="btn" id="bNR">Rotate 3D…</button></div>';
    let m = null; if (window.Tres) try { m = Tres.medidas(o); } catch (e) { /* */ } const G = NU.malla(o, 1, 1), z = NU.puntos(o).map(q => q[2]);
    return fila("Kind", [ro(({loft: "Loft", bordes: "From curves", camino: "Along path"})[(o.de || {}).tipo] || "NURBS")], true) + fila("Points U × V", [ro(o.P.length + " × " + o.P[0].length)], true) + fila("Bottom", [inp("nz", Math.min(...z))]) + fila("Shell Thickness", [inp("grosor", o.grosor || 0)]) + (G.cu && !G.cv && !o.grosor ? fila("Solid", ['<input type="checkbox" data-k="tapas"' + (o.tapas ? " checked" : "") + '>']) : "") + fila("Isolines", [inp("iso", o.iso === undefined ? ISO0 : o.iso)]) + (m ? fila("Surface Area", [ro(fmtA(m.area))], true) + (m.abierta ? "" : fila("Volume", [ro((m.vol / 1e9).toFixed(3).replace(".", ",") + " m³")], true)) : "") + '<div class="botones"><button class="btn" id="bNP">Reshape</button>' + (o.de ? '<button class="btn" id="bNE">Edit ' + (o.de.tipo === "camino" ? "Path and Profile" : "Curves") + '</button>' : "") + '<button class="btn" id="bNR">Rotate 3D…</button></div>';
  }
  function ata(o) { if ($("bNP")) $("bNP").onclick = () => { if (!Tres.abierto()) Tres.abrir(); Tres.pon3("puntos"); }; if ($("bNE")) $("bNE").onclick = () => editaSolido(o); if ($("bNR")) $("bNR").onclick = girar3D; }
  function cambia(o, k, n, val) { if (k === "nz") subeObj(o, n - Math.min(...NU.puntos(o).map(q => q[2]))); if (k === "grosor") { if (n) { o.grosor = n; delete o.tapas; } else delete o.grosor; } if (k === "iso") o.iso = Math.max(0, Math.min(40, Math.round(n))); if (k === "tapas") { if (val) o.tapas = true; else delete o.tapas; } if (window.Tres) Tres.planta(o); }
  return {aCurva, haz, curva, casa, aCurvas, dlgLoft, dlgBordes, dlgCamino, dlgRejilla, dlgShell, girar3D, info, ata, cambia, cubica};
})();
