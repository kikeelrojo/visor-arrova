"use strict";
/* tresd.js · sólidos (extrusiones y sus sumas, restas e intersecciones), axonometría y líneas vistas («Crear vista 2D» y planta de los sólidos).
   Usa lib3d.js (three.js + three-bvh-csg + three-mesh-bvh, en el global T3). */
const Tres = (() => {
  const {THREE, OrbitControls, mergeVertices, Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION} = T3;
  const evaluador = new Evaluator(); evaluador.attributes = ["position", "normal"]; evaluador.useGroups = false;
  let ren = null, escena = null, cam = null, ctl = null, abiertoYa = false, grupo = null, caja = null;
  const div = $("v3d");

  /* ---- geometría de un sólido */
  function geoExtrusion(o) {
    const v = o.v.map(q => new THREE.Vector2(q[0], q[1])); if (THREE.ShapeUtils.isClockWise(v)) v.reverse();
    const forma = new THREE.Shape(v);
    for (const h of o.huecos || []) { const hv = h.map(q => new THREE.Vector2(q[0], q[1])); if (!THREE.ShapeUtils.isClockWise(hv)) hv.reverse(); forma.holes.push(new THREE.Path(hv)); }
    const g = new THREE.ExtrudeGeometry(forma, {depth: o.h, bevelEnabled: false, curveSegments: 1});
    g.translate(0, 0, o.z0 || 0); g.deleteAttribute("uv");
    return g;
  }
  const cache = new Map();                                       // clave → geometría (para no repetir booleanas)
  function deTri(P) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g; }
  // barrido (Sweep): perfil v [[r, z]] alrededor de un eje vertical en c, desde ini, ang grados
  function geoBarrido(o) {
    let v = o.v.map(q => [Math.max(0, q[0]), q[1] + (o.z0 || 0)]); if (area2(v) < 0) v = v.reverse(); const ang = Math.min(360, o.ang || 360), ent = ang > 359.999, n = Math.max(3, Math.ceil(ang / (o.paso || 7.5))), P = [], m = v.length;
    const pt = (q, i) => { const a = rad((o.ini || 0) + ang * (ent ? i % n : i) / n); return [o.c[0] + q[0] * Math.cos(a), o.c[1] + q[0] * Math.sin(a), q[1]]; }, tri = (a, b, c) => { const ig = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 1e-6; if (!ig(a, b) && !ig(b, c) && !ig(a, c)) P.push(...a, ...b, ...c); };
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = v[j], b = v[(j + 1) % m]; if (a[0] < 1e-9 && b[0] < 1e-9) continue; const A = pt(a, i), B = pt(b, i), C = pt(b, i + 1), E = pt(a, i + 1); tri(A, E, C); tri(A, C, B); }
    if (!ent) { const f = THREE.ShapeUtils.triangulateShape(v.map(q => new THREE.Vector2(q[0], q[1])), []); for (const [a, b, c] of f) { tri(pt(v[a], 0), pt(v[b], 0), pt(v[c], 0)); tri(pt(v[a], n), pt(v[c], n), pt(v[b], n)); } }
    return deTri(P);
  }
  const area2 = v => v.reduce((s, p, i) => { const q = v[(i + 1) % v.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  /* Fillet y Chamfer de aristas: a la pieza se le resta, en cada arista, una cuña a lo largo (cuch: origen p, dirección e, ejes u y w de la sección, largo L y sección pol).
     Se calculan de la pieza y de las aristas elegidas; quedan guardadas para que Vectorworks haga lo mismo */
  const V3 = q => new THREE.Vector3(q[0], q[1], q[2]), arr3 = v => [v.x, v.y, v.z];
  function calculaCuch(o) {
    const g = geoSolido(o.a), malla = new THREE.Mesh(g, new THREE.MeshBasicMaterial({side: THREE.DoubleSide})), AR = aristas(g, null), ray = new THREE.Raycaster(), out = []; malla.updateMatrixWorld();
    const dentro = p => { let v = 0; for (const d of [[0.5773, 0.5779, 0.5768], [-0.311, 0.72, 0.62], [0.13, -0.41, 0.9]]) { ray.set(p, new THREE.Vector3(...d).normalize()); const h = ray.intersectObject(malla, false), t = []; for (const x of h) if (!t.length || x.distance - t[t.length - 1] > 1e-3) t.push(x.distance); if (t.length % 2) v++; } return v >= 2; };
    for (const [A0, B0] of o.aristas) {
      const A = V3(A0), B = V3(B0), e = B.clone().sub(A), L = e.length(); if (L < 1e-3) continue; e.divideScalar(L); const mid = A.clone().add(B).multiplyScalar(0.5);
      const c = AR.find(([p, q, n1, n2]) => { if (!n2) return false; const P1 = V3(p), d = V3(q).sub(P1), l = d.length(); d.divideScalar(l); if (Math.abs(d.dot(e)) < 0.9999) return false; const t = mid.clone().sub(P1).dot(d); return t > -0.5 && t < l + 0.5 && P1.addScaledVector(d, t).distanceTo(mid) < 0.5; }); if (!c) continue;
      const n1 = c[2].clone(), n2 = c[3].clone(), u1 = n2.clone().negate().addScaledVector(n1, n2.dot(n1)), u2 = n1.clone().negate().addScaledVector(n2, n1.dot(n2)); if (u1.length() < 1e-6) continue; u1.normalize(); u2.normalize();
      const dl = Math.min(o.r * 0.2, 2), q = mid.clone().addScaledVector(u1, dl).addScaledVector(n1, -dl * 0.3), qf = mid.clone().addScaledVector(u1, dl).addScaledVector(n1, dl * 0.3); if (!dentro(q) || dentro(qf)) continue;      // rincón: ahí no se redondea
      const u = u1, w = e.clone().cross(u).normalize(); if (w.dot(u2) < 0) w.negate(); const th = Math.acos(Math.max(-1, Math.min(1, u1.dot(u2)))), en = (d, f) => [d * Math.cos(f), d * Math.sin(f)], ex = Math.max(1, o.r * 0.1), pol = [], N1 = [n1.dot(u), n1.dot(w)], N2 = [n2.dot(u), n2.dot(w)];
      if (o.op === "chaflan") pol.push(en(o.r, 0), en(o.r, th));
      else { const t = o.r / Math.tan(th / 2), C = en(o.r / Math.sin(th / 2), th / 2), a0 = Math.atan2(-C[1], t - C[0]), T2 = en(t, th); let a1 = Math.atan2(T2[1] - C[1], T2[0] - C[0]), d = a1 - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; const n = Math.max(3, Math.ceil(Math.abs(d) / rad(7.5))); for (let i = 0; i <= n; i++) pol.push([C[0] + o.r * Math.cos(a0 + d * i / n), C[1] + o.r * Math.sin(a0 + d * i / n)]); }
      const z = pol[pol.length - 1], p0 = pol[0]; pol.push([z[0] + N2[0] * ex, z[1] + N2[1] * ex], [(N1[0] + N2[0]) * ex, (N1[1] + N2[1]) * ex], [p0[0] + N1[0] * ex, p0[1] + N1[1] * ex]); const ext = 0.05;
      out.push({p: arr3(A.clone().addScaledVector(e, -ext)).map(r3), e: arr3(e), u: arr3(u), w: arr3(w), L: r3(L + 2 * ext), pol: pol.map(q2 => q2.map(r3))});
    }
    return out;
  }
  function geoCuch(q) {
    const e = V3(q.e), u = V3(q.u), w = V3(q.w), p = V3(q.p), izq = u.clone().cross(w).dot(e) < 0, pol = area2(q.pol) < 0 ? q.pol.slice().reverse() : q.pol, n = pol.length, P = [], tri = (a, b, c) => izq ? P.push(...a, ...c, ...b) : P.push(...a, ...b, ...c);
    const pt = (x, z) => arr3(p.clone().addScaledVector(u, x[0]).addScaledVector(w, x[1]).addScaledVector(e, z * q.L));
    for (let i = 0; i < n; i++) { const a = pol[i], b = pol[(i + 1) % n]; tri(pt(a, 0), pt(b, 0), pt(b, 1)); tri(pt(a, 0), pt(b, 1), pt(a, 1)); }
    for (const f of THREE.ShapeUtils.triangulateShape(pol.map(x => new THREE.Vector2(x[0], x[1])), [])) { let [a, b, c] = f.map(x => pol[x]); if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) [b, c] = [c, b]; tri(pt(a, 1), pt(b, 1), pt(c, 1)); tri(pt(a, 0), pt(c, 0), pt(b, 0)); }
    return deTri(P);
  }
  /* ---- superficies NURBS: la malla de la propia superficie, con espesor (Shell) o con los extremos cerrados (sólido) */
  function normal3(l) { const n = new THREE.Vector3(); l.forEach((a, i) => { const b = l[(i + 1) % l.length]; n.x += (a[1] - b[1]) * (a[2] + b[2]); n.y += (a[2] - b[2]) * (a[0] + b[0]); n.z += (a[0] - b[0]) * (a[1] + b[1]); }); return n.lengthSq() > 1e-12 ? n.normalize() : new THREE.Vector3(0, 0, 1); }
  // la malla desplazada t: cada punto va a donde se cortan las caras desplazadas que lo tocan (en las esquinas, a inglete)
  function desplaza(G, t) {
    const {M, cu, cv} = G, m = M.length - 1, n = M[0].length - 1, C = []; for (let i = 0; i < m; i++) { C.push([]); for (let j = 0; j < n; j++) { const a = M[i][j], b = M[i + 1][j], c = M[i + 1][j + 1], d = M[i][j + 1], u = V3(c).sub(V3(a)), w = V3(d).sub(V3(b)), x = u.cross(w); C[i].push(x.lengthSq() > 1e-9 ? x.normalize() : null); } }
    const ci = i => cu ? (i + m) % m : i, cj = j => cv ? (j + n) % n : j, Q = M.map(f => f.map(q => q.slice()));
    for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) {
      const N = []; for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) { const f = C[ci(a)], x = f && f[cj(b)]; if (x) N.push(x); } if (!N.length) continue;
      const e = 1e-5 * N.length, A = [[e, 0, 0], [0, e, 0], [0, 0, e]], B = [0, 0, 0]; for (const x of N) { const v = [x.x, x.y, x.z]; for (let a = 0; a < 3; a++) { B[a] += v[a]; for (let b = 0; b < 3; b++) A[a][b] += v[a] * v[b]; } }
      const S = new THREE.Matrix3().set(...A[0], ...A[1], ...A[2]).invert(), d = new THREE.Vector3(...B).applyMatrix3(S); if (d.length() > 4) d.setLength(4); Q[i][j] = [M[i][j][0] + d.x * t, M[i][j][1] + d.y * t, M[i][j][2] + d.z * t];
    }
    if (cu) Q[m] = Q[0].map(q => q.slice()); if (cv) for (const f of Q) f[n] = f[0].slice(); return Q;
  }
  function mallaSup(o) { const G = NU.malla(o), m = G.M.length - 1, n = G.M[0].length - 1; if (G.cu) G.M[m] = G.M[0].map(q => q.slice()); if (G.cv) for (const f of G.M) f[n] = f[0].slice(); if (o.grosor) G.Q = desplaza(G, o.grosor); return G; }
  function geoSup(o) {
    const G = mallaSup(o), {M, Q, cu, cv} = G, m = M.length - 1, n = M[0].length - 1; let P = []; const ig = (x, y) => Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) < 1e-6, tri = (a, b, c) => { if (!ig(a, b) && !ig(b, c) && !ig(a, c)) P.push(...a, ...b, ...c); }, cuad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
    const piel = (S, inv) => { for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) inv ? cuad(S[i][j], S[i][j + 1], S[i + 1][j + 1], S[i + 1][j]) : cuad(S[i][j], S[i + 1][j], S[i + 1][j + 1], S[i][j + 1]); };
    let abierta = true; if (Q) { abierta = false; piel(Q); piel(M, true); if (!cu) for (let j = 0; j < n; j++) { cuad(M[0][j], Q[0][j], Q[0][j + 1], M[0][j + 1]); cuad(M[m][j], M[m][j + 1], Q[m][j + 1], Q[m][j]); } if (!cv) for (let i = 0; i < m; i++) { cuad(M[i][0], M[i + 1][0], Q[i + 1][0], Q[i][0]); cuad(M[i][n], Q[i][n], Q[i + 1][n], M[i + 1][n]); } }
    else { piel(M); if (cu && cv) abierta = false; else if (o.tapas && cu) { abierta = false; for (const [j, fin] of [[0, 0], [n, 1]]) {
      const l = M.slice(0, m).map(f => f[j]).filter((q, i, L) => !ig(q, L[(i + 1) % L.length])); if (l.length < 3) continue; const N = normal3(l), ex = Math.abs(N.z) < 0.9 ? new THREE.Vector3(0, 0, 1).cross(N).normalize() : new THREE.Vector3(0, 1, 0).cross(N).normalize(), ey = N.clone().cross(ex), p2 = l.map(q => new THREE.Vector2(V3(q).dot(ex), V3(q).dot(ey)));
      for (let [a, b, c] of THREE.ShapeUtils.triangulateShape(p2, [])) { if ((p2[b].x - p2[a].x) * (p2[c].y - p2[a].y) - (p2[b].y - p2[a].y) * (p2[c].x - p2[a].x) < 0) [b, c] = [c, b]; fin ? tri(l[a], l[b], l[c]) : tri(l[a], l[c], l[b]); } } } }
    if (!abierta && volumen(P) < 0) { const R = []; for (let i = 0; i < P.length; i += 9) R.push(...P.slice(i, i + 3), ...P.slice(i + 6, i + 9), ...P.slice(i + 3, i + 6)); P = R; }
    const g = deTri(P); g.userData.abierta = abierta; return g;
  }
  function volumen(P) { let v = 0; for (let i = 0; i < P.length; i += 9) { const [a, b, c, d, e, f, g, h, k] = P.slice(i, i + 9); v += a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g); } return v / 6; }
  // superficie (m²·1e6) y volumen de una pieza, de su malla
  function medidas(o) { const g = geoSolido(o), gg = g.index ? g.toNonIndexed() : g, P = Array.from(gg.attributes.position.array); let A = 0; for (let i = 0; i < P.length; i += 9) A += new THREE.Vector3(P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]).cross(new THREE.Vector3(P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2])).length() / 2; return {area: A, vol: g.userData.abierta ? 0 : Math.abs(volumen(P)), abierta: !!g.userData.abierta}; }
  // curvas NURBS e isolíneas: líneas que no salen de las caras
  const CERO = new THREE.Vector3();
  function lineasPropias(o) {
    const dz = o._dz || 0, out = [], raya = l => { for (let i = 1; i < l.length; i++) if (Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1], l[i][2] - l[i - 1][2]) > 1e-6) out.push([[l[i - 1][0], l[i - 1][1], l[i - 1][2] + dz], [l[i][0], l[i][1], l[i][2] + dz], CERO, null]); };
    if (o._lin) for (const l of o._lin) raya(l); if (o.t === "curva3") raya(NU.poli(o)); if (o.t !== "superficie") return out;
    const G = mallaSup(o); for (const S of [G.M, G.Q]) if (S) { for (const i of G.iu) raya(S[i]); for (const j of G.iv) raya(S.map(f => f[j])); } return out;
  }
  // el terreno visto de lado (alzados y secciones): su horizonte, no las curvas, que de perfil son rayas sueltas
  function horizonte(s, g, hacia) { const F = [], A = aristas(g, hacia, F), out = lineasPropias(Object.assign({}, s, {_lin: s._lin.slice(s._ncur)})), v = new Set(); for (const [a, b, n1, n2] of A.concat(F)) if (n2 && (n1.dot(hacia) > 1e-6) !== (n2.dot(hacia) > 1e-6)) { const k = a.concat(b).map(Math.round).join(); if (!v.has(k)) { v.add(k); out.push([a, b, CERO, null]); } } return out; }
  const aristasDe = (s, g, hacia, F) => s._ncur !== undefined && hacia && Math.abs(hacia.z) < 0.02 && g.attributes.position.count ? horizonte(s, g, hacia) : (g.attributes.position.count && !s._solo && g.attributes.position.count ? aristas(g, hacia, F) : []).concat(lineasPropias(s));
  const CANTO = new Set(["redondeo", "chaflan"]);
  // poliedro {V, C} (muros.js) → triángulos; las caras de más de cuatro lados son las tapas de un prisma vertical: se parten en planta
  function trisCuerpo(q) {
    const P = [], V = q.V, pon = (a, b, c) => P.push(...V[a], ...V[b], ...V[c]); for (const c of q.C) {
      if (c.length === 3) { pon(...c); continue; } const v = c.map(i => new THREE.Vector2(V[i][0], V[i][1])); let ar = 0; v.forEach((p, i) => { const s = v[(i + 1) % v.length]; ar += p.x * s.y - s.x * p.y; }); if (c.length === 4 && Math.abs(ar) < 1) { pon(c[0], c[1], c[2]); pon(c[0], c[2], c[3]); continue; }
      for (let [i, j, k] of THREE.ShapeUtils.triangulateShape(v, [])) { if (((v[j].x - v[i].x) * (v[k].y - v[i].y) - (v[j].y - v[i].y) * (v[k].x - v[i].x) > 0) !== (ar > 0)) [j, k] = [k, j]; pon(c[i], c[j], c[k]); }
    } return P;
  }
  function geoSolido(o) {
    if (o._fina) return deTri([]); if (o._geo) return o._geo.clone(); if (o._cuerpos) { const g = deTri(o._cuerpos.flatMap(trisCuerpo)); if (o._dz) g.translate(0, 0, o._dz); return g; } if (o._prismas) { const g = unir(o._prismas.map(geoCuch)); if (o._dz) g.translate(0, 0, o._dz); g.computeVertexNormals(); return g; } if (o._muros) return unir(o._muros.map(geoSolido));
    if (o._dz) { const g = geoSolido(Object.assign({}, o, {_dz: 0})); g.translate(0, 0, o._dz); return g; }
    if (o.t === "extrusion") return geoExtrusion(o); if (o.t === "barrido") return geoBarrido(o); if (o.t === "superficie") return geoSup(o); if (o.t === "curva3") return deTri([]);
    if (CANTO.has(o.op)) {
      if (!o.cuch) o.cuch = calculaCuch(o); const k = JSON.stringify([o.op, o.a, o.cuch], (key, v) => key === "plano" || key === "id" || key === "clase" || key === "nombre" ? undefined : v); if (cache.has(k)) return cache.get(k).clone();
      let A = new Brush(geoSolido(o.a)); A.updateMatrixWorld(); for (const q of o.cuch) { const B = new Brush(geoCuch(q)); B.updateMatrixWorld(); const x = evaluador.evaluate(A, B, SUBTRACTION); if (x.geometry.clearGroups) x.geometry.clearGroups(); A = new Brush(x.geometry); A.updateMatrixWorld(); }
      if (cache.size > 200) cache.clear(); cache.set(k, A.geometry.clone()); return A.geometry;
    }
    const k = JSON.stringify([o.op, o.a, o.b], (key, v) => key === "plano" || key === "id" || key === "clase" || key === "nombre" ? undefined : v);
    if (cache.has(k)) return cache.get(k).clone();
    const A = new Brush(geoSolido(o.a)), B = new Brush(geoSolido(o.b)); A.updateMatrixWorld(); B.updateMatrixWorld();
    const r = evaluador.evaluate(A, B, {suma: ADDITION, resta: SUBTRACTION, interseccion: INTERSECTION}[o.op]);
    const g = r.geometry; if (g.clearGroups) g.clearGroups();
    if (cache.size > 200) cache.clear(); cache.set(k, g.clone());
    return g;
  }
  function solidosDe(lista, out) { for (const o of lista) { if (["extrusion", "solido", "barrido", "superficie", "curva3"].includes(o.t)) out.push(o); if (o.t === "grupo") solidosDe(o.objetos, out); } return out; }

  /* ---- aristas para dibujar. Las booleanas dejan caras trianguladas con vértices en T, así que no se mira la vecindad de
     triángulos: se agrupan las caras planas por plano, y en cada recta se cuenta cuántas veces cubre cada plano cada tramo.
     Un tramo cubierto una vez por un plano es su borde. Si en ese tramo se encuentran planos que forman más de 20°, es arista;
     si son casi paralelos (facetas de un cilindro), solo se dibuja cuando es silueta para la vista. */
  function aristas(geo, haciaCam, suaves) {
    const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position.array, nt = P.length / 9;
    const bb = new THREE.Box3().setFromBufferAttribute(g.attributes.position), tam = Math.max(...bb.getSize(new THREE.Vector3()).toArray()) || 1000;
    const tolD = tam * 2e-6 + 1e-3, tolA = 2e-4;
    const regiones = new Map(), rectas = new Map(), normR = [], distR = [];
    const rd = (x, t) => Math.round(x / t);
    for (let f = 0; f < nt; f++) {
      const A = [P[9 * f], P[9 * f + 1], P[9 * f + 2]], B = [P[9 * f + 3], P[9 * f + 4], P[9 * f + 5]], C = [P[9 * f + 6], P[9 * f + 7], P[9 * f + 8]];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const ln = Math.hypot(...n); if (ln < 1e-9) continue; n = n.map(x => x / ln);
      const d = n[0] * A[0] + n[1] * A[1] + n[2] * A[2], kr = rd(n[0], tolA) + "," + rd(n[1], tolA) + "," + rd(n[2], tolA) + "," + rd(d, tolD * 50);
      let r = regiones.get(kr); if (r === undefined) { r = normR.length; regiones.set(kr, r); normR.push(new THREE.Vector3(...n)); distR.push(d); }
      for (const [p, q] of [[A, B], [B, C], [C, A]]) {
        let w = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; const lw = Math.hypot(...w); if (lw < 1e-6) continue; w = w.map(x => x / lw);
        const sg = w[0] < -1e-9 || (Math.abs(w[0]) <= 1e-9 && (w[1] < -1e-9 || (Math.abs(w[1]) <= 1e-9 && w[2] < 0))) ? -1 : 1; w = w.map(x => x * sg);
        const tp = p[0] * w[0] + p[1] * w[1] + p[2] * w[2], tq = q[0] * w[0] + q[1] * w[1] + q[2] * w[2];
        const o = [p[0] - w[0] * tp, p[1] - w[1] * tp, p[2] - w[2] * tp];             // punto de la recta más cercano al origen
        const kl = rd(w[0], tolA) + "," + rd(w[1], tolA) + "," + rd(w[2], tolA) + "|" + rd(o[0], tolD * 50) + "," + rd(o[1], tolD * 50) + "," + rd(o[2], tolD * 50);
        let L = rectas.get(kl); if (!L) { L = {w, o, tr: []}; rectas.set(kl, L); }
        L.tr.push([Math.min(tp, tq), Math.max(tp, tq), r]);
      }
    }
    const cosP = Math.cos(20 * Math.PI / 180), out = [];
    for (const {w, o, tr} of rectas.values()) {
      const cortes = [...new Set(tr.flatMap(t => [t[0], t[1]]))].sort((a, b) => a - b);
      let actual = null;
      const cierra = () => { if (actual) { const A = [o[0] + w[0] * actual.t0, o[1] + w[1] * actual.t0, o[2] + w[2] * actual.t0], B = [o[0] + w[0] * actual.t1, o[1] + w[1] * actual.t1, o[2] + w[2] * actual.t1]; out.push([A, B, normR[actual.r1], actual.r2 != null ? normR[actual.r2] : null]); actual = null; } };
      for (let i = 0; i < cortes.length - 1; i++) {
        const t0 = cortes[i], t1 = cortes[i + 1], tm = (t0 + t1) / 2; if (t1 - t0 < 1e-6) continue;
        const cuenta = new Map(); for (const t of tr) if (t[0] <= tm && t[1] >= tm) cuenta.set(t[2], (cuenta.get(t[2]) || 0) + 1);
        let borde = [...cuenta].filter(([, c]) => c % 2 === 1).map(([r]) => r);
        // dos piezas que se tocan cara con cara: por la junta no hay arista
        for (let a = 0; a < borde.length; a++) { const b = borde.findIndex((x, i) => i > a && normR[x].dot(normR[borde[a]]) < -0.99999 && Math.abs(distR[x] + distR[borde[a]]) < tolD * 50); if (b > 0) { borde = borde.filter((_, i) => i !== a && i !== b); a = -1; } }
        let dibuja = false, r1 = borde[0], r2 = borde.length > 1 ? borde[1] : null;
        if (borde.length === 1) dibuja = true;
        else if (borde.length >= 2) {
          let minCos = 1; for (let a = 0; a < borde.length; a++) for (let b = a + 1; b < borde.length; b++) { const c = normR[borde[a]].dot(normR[borde[b]]); if (c < minCos) { minCos = c; r1 = borde[a]; r2 = borde[b]; } }
          if (minCos < cosP) dibuja = true;
          else if (haciaCam && (normR[r1].dot(haciaCam) > 0) !== (normR[r2].dot(haciaCam) > 0)) dibuja = true;
        }
        if (!dibuja && suaves && borde.length >= 2) { const P = t => [o[0] + w[0] * t, o[1] + w[1] * t, o[2] + w[2] * t]; suaves.push([P(t0), P(t1), normR[r1], normR[r2]]); }
        if (dibuja) { if (actual && Math.abs(actual.t1 - t0) < 1e-6 && actual.r1 === r1) actual.t1 = t1; else { cierra(); actual = {t0, t1, r1, r2}; } }
        else cierra();
      }
      cierra();
    }
    return out;
  }
  function unir(geos) {
    let n = 0; const nn = geos.map(g => g.index ? g.toNonIndexed() : g); for (const g of nn) n += g.attributes.position.array.length;
    const pos = new Float32Array(n); let k = 0; for (const g of nn) { pos.set(g.attributes.position.array, k); k += g.attributes.position.array.length; }
    const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); return out;
  }
  /* ---- líneas vistas de unos sólidos mirando en una dirección: [[x,y],[x,y]] en el plano de la vista (der, arr) */
  function lineasVistas(sol, haciaCam, der, arr, conOcultas, alambre, porPieza) {
    const geos = sol.map(geoSolido);
    const todo = unir(geos), hayC = todo.attributes.position.count > 0; if (hayC) todo.computeBoundsTree();
    const malla = new THREE.Mesh(todo, new THREE.MeshBasicMaterial({side: THREE.DoubleSide}));
    const bb = new THREE.Box3().setFromBufferAttribute(todo.attributes.position); for (const o of sol) if (o.t === "curva3") for (const q of o.P) bb.expandByPoint(V3(q)); const s = bb.getSize(new THREE.Vector3()), tam = Math.max(s.x, s.y, s.z) || 1000, eps = tam * 1e-5;
    const ray = new THREE.Raycaster(); ray.firstHitOnly = true; ray.far = tam * 10;
    const tmp = new THREE.Vector3(), tmpN = new THREE.Vector3();
    const proy = p => [p[0] * der.x + p[1] * der.y + p[2] * der.z, p[0] * arr.x + p[1] * arr.y + p[2] * arr.z];
    const lineas = [], ocultas = [], trozos = [];
    for (const [ig, g] of geos.entries()) { for (const [A, B, n1, n2] of aristasDe(sol[ig], g, haciaCam)) {
      if (alambre) { const pa = proy(A), pb = proy(B); if (dist(pa, pb) > tam * 1e-6) lineas.push([pa, pb]); continue; }
      tmpN.copy(n1); if (n2) tmpN.add(n2); if (tmpN.lengthSq() > 1e-12) tmpN.normalize();
      const tapado = t => { if (!hayC) return false; tmp.set(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t).addScaledVector(haciaCam, eps * 30).addScaledVector(tmpN, eps * 10); ray.set(tmp, haciaCam); return ray.intersectObject(malla, false).length > 0; };
      const L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); if (L < 1e-6) continue;
      const pa = proy(A), pb = proy(B); if (dist(pa, pb) < tam * 1e-6) continue;          // arista de canto respecto a la vista
      const n = Math.max(4, Math.min(200, Math.ceil(L / (tam / 400))));
      const P = t => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
      let prevV = !tapado(0), prevT = 0, ini = 0;
      for (let i = 1; i <= n; i++) {
        const t = i / n, vis = !tapado(t);
        if (vis !== prevV) { let lo = prevT, hi = t; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (!tapado(m) === prevV) lo = m; else hi = m; } const tc = (lo + hi) / 2; (prevV ? lineas : ocultas).push([proy(P(ini)), proy(P(tc))]); ini = tc; }
        prevV = vis; prevT = t;
      }
      (prevV ? lineas : ocultas).push([proy(P(ini)), proy(P(1))]);
    } if (porPieza) trozos.push([lineas.splice(0), ocultas.splice(0)]); }
    if (hayC) todo.disposeBoundsTree(); todo.dispose(); geos.forEach(g => g.dispose());
    const limpia = L => fusiona(L.filter(l => dist(l[0], l[1]) > tam * 2e-5), tam * 1e-5).map(l => [[r3(l[0][0]), r3(l[0][1])], [r3(l[1][0]), r3(l[1][1])]]);
    if (porPieza) return trozos.map(([l, o]) => { const v = limpia(l); return {vis: v, ocu: conOcultas ? restaSolapes(limpia(o), v, tam * 1e-4) : []}; });
    const vis = limpia(lineas);
    if (!conOcultas) return vis;
    // una arista oculta que coincide con una vista (p. ej. la de atrás, justo debajo) no se dibuja: ya está la continua
    return {vis, ocu: restaSolapes(limpia(ocultas), vis, tam * 1e-4)};
  }
  function restaSolapes(ocu, vis, tol) {
    const out = [];
    for (const o of ocu) {
      const u = [o[1][0] - o[0][0], o[1][1] - o[0][1]], L = Math.hypot(...u); if (L < 1e-9) continue; u[0] /= L; u[1] /= L;
      let tramos = [[0, L]];
      for (const v of vis) {
        const lin = p => Math.abs((p[0] - o[0][0]) * u[1] - (p[1] - o[0][1]) * u[0]) < tol; if (!(lin(v[0]) && lin(v[1]))) continue;
        const a = (v[0][0] - o[0][0]) * u[0] + (v[0][1] - o[0][1]) * u[1], b = (v[1][0] - o[0][0]) * u[0] + (v[1][1] - o[0][1]) * u[1], lo = Math.min(a, b) - tol, hi = Math.max(a, b) + tol;
        tramos = tramos.flatMap(([x, y]) => hi <= x || lo >= y ? [[x, y]] : [[x, lo], [hi, y]].filter(([p, q]) => q - p > tol));
      }
      for (const [x, y] of tramos) out.push([[r3(o[0][0] + u[0] * x), r3(o[0][1] + u[1] * x)], [r3(o[0][0] + u[0] * y), r3(o[0][1] + u[1] * y)]]);
    }
    return out;
  }
  // une tramos colineales que se tocan o solapan (las caras trianguladas parten las aristas)
  function fusiona(L, tol) {
    const grupos = new Map();
    for (const l of L) {
      let ang = Math.atan2(l[1][1] - l[0][1], l[1][0] - l[0][0]); ang = ((ang % Math.PI) + Math.PI) % Math.PI; if (Math.PI - ang < 1e-6) ang = 0;
      const n = [-Math.sin(ang), Math.cos(ang)], d = l[0][0] * n[0] + l[0][1] * n[1];
      const k = Math.round(ang * 2e4) + "_" + Math.round(d / (tol * 100));
      let g = grupos.get(k); if (!g) { g = {u: [Math.cos(ang), Math.sin(ang)], l: []}; grupos.set(k, g); } g.l.push(l);
    }
    const out = [];
    for (const {u, l} of grupos.values()) {
      const tr = l.map(x => { const t0 = x[0][0] * u[0] + x[0][1] * u[1], t1 = x[1][0] * u[0] + x[1][1] * u[1]; return t0 <= t1 ? [t0, t1, x[0], x[1]] : [t1, t0, x[1], x[0]]; }).sort((a, b) => a[0] - b[0]);
      let cur = null;
      for (const t of tr) { if (cur && t[0] <= cur[1] + tol * 20) { if (t[1] > cur[1]) { cur[1] = t[1]; cur[3] = t[3]; } } else { if (cur) out.push([cur[2], cur[3]]); cur = t.slice(); } }
      if (cur) out.push([cur[2], cur[3]]);
    }
    return out;
  }
  /* ---- planta de un sólido (lo que se ve desde arriba): se guarda en o.plano para dibujarlo en 2D */
  function planta(o) { try { o.plano = lineasVistas([o], new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)); } catch (e) { console.error(e); o.plano = null; } return o; }
  function booleana(op, lista) {
    // suma e intersección: todos con todos; resta: al primero se le restan los demás (como en Vectorworks)
    let r = lista[0];
    for (let i = 1; i < lista.length; i++) r = {id: nid(), t: "solido", op, clase: lista[0].clase, a: r, b: lista[i]};
    return planta(r);
  }

  /* ---- vista axonométrica: además de mirar, se elige, se mueve, se empuja y se redondea sobre el propio modelo */
  const AZUL = 0x0040ff; let piezas = new Map(), vivo = null, h3 = "sel", dist3 = 0, elegidas = [], gestoM = null, ultima = null, tRef = 0;
  function prepara() {
    if (ren) return;
    ren = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true});
    ren.setPixelRatio(window.devicePixelRatio || 1); ren.setClearColor(0xffffff, 1); div.appendChild(ren.domElement);
    escena = new THREE.Scene(); cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e7, 1e7); cam.up.set(0, 0, 1); vivo = new THREE.Group(); vivo.renderOrder = 5; escena.add(vivo);
    // antes que OrbitControls: si el gesto es de edición, la cámara no se mueve
    const el = ren.domElement; el.addEventListener("pointerdown", baja, true); el.addEventListener("pointermove", mueve, true); el.addEventListener("pointerup", sube, true); el.addEventListener("pointercancel", sube, true); el.addEventListener("dblclick", doble);
    // el zoom de la rueda va a la velocidad de la planta y hacia el cursor; con los dedos (tableta) sigue al gesto
    el.addEventListener("wheel", ev => { const d = Math.abs(ev.deltaY) * [1, 16, 100][ev.deltaMode || 0] * (ev.ctrlKey ? 10 : 1); if (d) ctl.zoomSpeed = Math.abs(Math.log(factorRueda(ev))) / (d * 0.01 * -Math.log(0.95)); }, true);
    ctl = new OrbitControls(cam, ren.domElement); ctl.enableDamping = false; ctl.screenSpacePanning = true; ctl.zoomToCursor = true; ctl.addEventListener("change", () => { siluetas(); flechas(); pinta(); }); el.addEventListener("wheel", () => { ctl.zoomSpeed = 1; });
  }
  function tam() { if (!ren || !abiertoYa) return; const r = div.getBoundingClientRect(); ren.setSize(r.width, r.height); const k = r.width / r.height, h = cam.userData.h || 10000; cam.left = -h * k / 2; cam.right = h * k / 2; cam.top = h / 2; cam.bottom = -h / 2; cam.updateProjectionMatrix(); flechas(); pinta(); }
  function pinta() { if (ren && abiertoYa) { pagina3d(); ren.render(escena, cam); } }
  // la hoja (vport.js), también aquí: en el plano de la pantalla y centrada en el modelo, para exportar la vista tal cual (Export Page to PDF)
  let marcoP = null;
  const paginaVista = () => { const v = {vista: vistaAct, dir: dirActual()}, B = baseVP({vista3d: v}), c = caja.getCenter(new THREE.Vector3()); return {vista3d: v, B, c, p: [c.dot(B.der), c.dot(B.arr)]}; };
  function pagina3d() {
    if (!marcoP) { marcoP = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({color: 0xcacac6, depthTest: false, depthWrite: false})); marcoP.renderOrder = -10; marcoP.frustumCulled = false; escena.add(marcoP); }
    const g = paginaDe(); marcoP.visible = g.ver !== false && !caja.isEmpty(); if (!marcoP.visible) return; const {B, c} = paginaVista(), e = capaAct().escala, w = g.papel[0] * e / 2, h = g.papel[1] * e / 2;
    marcoP.geometry.setFromPoints([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => c.clone().addScaledVector(B.der, x * w).addScaledVector(B.arr, y * h)));
  }
  function encuadraPagina3() { const g = paginaDe(), e = capaAct().escala, r = div.getBoundingClientRect(), H0 = cam.userData.h || 10000; ctl.target.copy(caja.getCenter(new THREE.Vector3())); const d = new THREE.Vector3(); cam.getWorldDirection(d); const s = caja.getSize(new THREE.Vector3()); cam.position.copy(ctl.target).addScaledVector(d, -2 * (Math.max(s.x, s.y, s.z) || 1000)); cam.zoom = 0.9 * Math.min(H0 / (g.papel[1] * e), H0 * r.width / (r.height || 1) / (g.papel[0] * e)); cam.updateProjectionMatrix(); ctl.update(); pinta(); }
  const verCl = o => typeof claseVis === "undefined" || claseVis[o.clase || "l-0.05"] !== 2;
  function solidosDeCapa(c, todas) { const dz = +c.cota || 0; return solidosDe(c.objetos, []).filter(o => todas || verCl(o)).map(o => dz ? Object.assign({}, o, {_dz: dz}) : o).concat(murosDe(c, todas), escalerasDe(c, todas), formasDe(c, todas)); }
  // el cuerpo de las escaleras (muros.js): sus prismas, a la cota de la capa
  const escalerasDe = (c, todas) => { const out = [], pon = l => { for (const o of l) { if (o.t === "grupo") pon(o.objetos); else if (o.t === "escalera" && cuerpoEsc(o) && (todas || verCl(o))) out.push({t: "solido", op: "suma", clase: o.clase, _muros: prismasEsc(Object.assign({}, o, {z0: (+o.z0 || 0) + (+c.cota || 0)})).map(q => ({t: "solido", _prismas: [q]}))}); } }; pon(c.objetos); return out; };
  // rampas, barandillas, cubiertas (con las aristas de cambio de pendiente, por poca que sea) y terreno (sus curvas, no los triángulos)
  const formasDe = (c, todas) => { const out = [], dz = +c.cota || 0, sube = l => dz ? l.map(q => [q[0], q[1], q[2] + dz]) : l, pon = l => { for (const o of l) { if (o.t === "grupo") { pon(o.objetos); continue; } if (!FORMAS.includes(o.t) || o.estudio || !todas && !verCl(o)) continue; let B; try { B = cuerposForma(o); } catch (e) { console.error(e); continue; } if (!B.length) continue; const s = {t: "solido", op: "suma", clase: o.clase, _k: claveG(o) + dz}; if (o.t === "terreno") { const l = lineas3Terreno(o); Object.assign(s, {_cuerpos: B, _dz: dz, _lin: l, _ncur: l.curvas, _solo: true}); } else { const F = B.filter(q => q.fina); if (F.length) out.push({t: "solido", clase: o.clase, _k: "f" + s._k, _fina: F.map(q => ({t: "solido", _cuerpos: [q], _dz: dz})), _lin: F.map(q => sube(q.fina)), _solo: true});      // los barrotes, a línea: un trazo cada uno
        s._muros = B.filter(q => !q.fina).map(q => ({t: "solido", _cuerpos: [q], _dz: dz})); if (o.t === "cubierta") s._lin = aristasCubierta(o).map(([p, q, c]) => { const t = (+o.esp || FORMA.cubierta.esp) * Math.hypot(1, c.pend || 0); return sube([[p[0], p[1], c.z(p) + t], [q[0], q[1], c.z(q) + t]]); }); else if (o.t !== "barandilla") s._lin = B.flatMap(q => { const n = q.V.length / 2; return q.V.slice(n).map((p, i) => sube([p, q.V[n + (i + 1) % n]])); }); } out.push(s); } }; pon(c.objetos); return out; };
  const murosDe = (c, todas) => { const l = extrusionesMuros(c.objetos.filter(o => todas || verCl(o)), c), g = new Map(); for (const x of l) { const k = (x.clase || "") + JSON.stringify(x.relleno || null); if (!g.has(k)) g.set(k, []); g.get(k).push(x); } return [...g.values()].map(m => ({t: "solido", op: "suma", clase: m[0].clase, relleno: m[0].relleno, _muros: m, _muro: true})); };
  function solidosVisibles() { const out = []; for (const c of D.capas) if (c === capaAct() || visCapa(c) !== 2) out.push(...solidosDeCapa(c)); return out; }
  const ids3 = new WeakMap(); let nId3 = 0; const idArr = a => { if (!a || typeof a !== "object") return a; let i = ids3.get(a); if (!i) ids3.set(a, i = ++nId3); return "#" + i; };
  const claveG = o => o._k || JSON.stringify(o, function (k, v) { return k === "curvas" || k === "puntos" ? idArr(v) : k === "objetos" && this.t !== "grupo" || ["malla", "lin", "plano", "id", "clase", "nombre", "lw", "pluma", "linea", "relleno", "bloq", "cuch", "de"].includes(k) ? undefined : v; });
  const matC = new THREE.MeshBasicMaterial({color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide});
  const matL = c => new THREE.LineBasicMaterial({color: c}), mN = matL(0x000000), mG = matL(0xaaaaaa), mS = matL(0xf08000), mA = new THREE.LineBasicMaterial({color: AZUL, depthTest: false, transparent: true}), mF = new THREE.MeshBasicMaterial({color: AZUL, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1});
  // lo que se ve: un sólido por pieza, cada uno con su objeto de la lista en edición (o ninguno si es de otra capa o un muro)
  function lista3() {
    const out = []; for (const c of D.capas) {
      const act = c === capaAct(); if (!act && visCapa(c) === 2) continue; const dz = +c.cota || 0;
      const pon = (o, raiz) => { if (o.t === "grupo") { const dentroE = pilaGrupo.includes(o); o.objetos.forEach(x => pon(x, dentroE ? null : raiz || o)); return; } if (!["extrusion", "solido", "barrido", "superficie", "curva3"].includes(o.t) || !verCl(o)) return; out.push({s: dz ? Object.assign({}, o, {_dz: dz}) : o, o, raiz: raiz || o, c, act}); };
      c.objetos.forEach(o => pon(o, null)); for (const m of murosDe(c).concat(escalerasDe(c), formasDe(c))) out.push({s: m, o: null, raiz: null, c, act, muro: true});
    } return out;
  }
  function planos2D() {
    const g = [], a = [], cerr = []; let n = 0; for (const c of D.capas) { const act = c === capaAct(); if (!act && visCapa(c) === 2) continue; const dz = +c.cota || 0; escalaPintado = c.escala;
      const pon = o => { if (n > 40000) return; if (o.t === "grupo") { o.objetos.forEach(pon); return; } if (["extrusion", "solido", "barrido", "superficie", "curva3", "texto", "cota", "cadena", "imagen", "tabla", "muro", "escalera", "locus", ...FORMAS, ...ANOTX].includes(o.t) || !verCl(o) || o.linea === "sin") return; let P; try { P = o.t === "simbolo" ? segmentosObj(o) : (p => p.slice(1).map((q, i) => [p[i], q]))(poliAprox(o)); } catch (e) { return; } for (const [p, q] of P) { (act ? a : g).push(p[0], p[1], dz, q[0], q[1], dz); n++; } if (act && listaEdit().includes(o) && ["rect", "circulo", "ovalo", "polilinea"].includes(o.t) && (o.t !== "polilinea" || o.cerrada)) cerr.push(o); };
      c.objetos.forEach(pon); } return {g, a, cerr};
  }
  const lineasG = (P, m) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); return new THREE.LineSegments(g, m); };
  const tira = x => x.traverse(y => { if (y.geometry) y.geometry.dispose(); });
  function construye() {
    if (!grupo) { grupo = new THREE.Group(); escena.add(grupo); } const hay = new Map(); for (const p of piezas.values()) { const l = hay.get(p.k) || []; l.push(p); hay.set(p.k, l); } const nuevas = new Map(); let i = 0;
    for (const x of lista3()) {
      const k = claveG(x.s), l = hay.get(k); let p = l && l.pop();
      if (!p) { let g; try { g = geoSolido(x.s); } catch (e) { console.error(e); continue; } const F = [], A = aristasDe(x.s, g, null, F), m = new THREE.Mesh(g, matC), P = []; for (const [a, b] of A) P.push(...a, ...b); const L = lineasG(P, mN); p = {k, m, L, A, F, S: null, curva: x.s.t === "curva3" || !!x.s._fina}; grupo.add(m); grupo.add(L); }
      Object.assign(p, {o: x.o, raiz: x.raiz, c: x.c, act: x.act, muro: x.muro}); p.m.userData.p = p; nuevas.set(i++, p);
    }
    for (const l of hay.values()) for (const p of l) for (const x of [p.m, p.L, p.S]) if (x) { grupo.remove(x); tira(x); } piezas = nuevas;
    for (const x of grupo.children.filter(x => x.userData.dos)) { grupo.remove(x); tira(x); } const d2 = planos2D();
    for (const [P, m] of [[d2.g, mG], [d2.a, matL(0x777777)]]) if (P.length) { const l = lineasG(P, m); l.userData.dos = 1; grupo.add(l); }
    const dz = +capaAct().cota || 0; for (const o of d2.cerr.slice(0, 400)) { let v; try { v = dedup(poliAprox(o)); } catch (e) { continue; } if (v.length > 2 && Math.hypot(v[0][0] - v[v.length - 1][0], v[0][1] - v[v.length - 1][1]) < 1e-6) v.pop(); if (v.length < 3) continue; const f = new THREE.Shape(v.map(q => new THREE.Vector2(q[0], q[1]))); const m = new THREE.Mesh(new THREE.ShapeGeometry(f), new THREE.MeshBasicMaterial({visible: false, side: THREE.DoubleSide})); m.position.z = dz; m.userData = {dos: 1, plano: o, v}; grupo.add(m); }
    caja = new THREE.Box3(); for (const p of piezas.values()) caja.expandByObject(p.curva ? p.L : p.m); if (caja.isEmpty()) caja.setFromObject(grupo); marcaSel();
  }
  // el perfil de lo curvo (cilindros, redondeos) depende de por dónde se mira: se rehace al girar
  function siluetas() { const d = new THREE.Vector3(); cam.getWorldDirection(d); for (const p of piezas.values()) { if (p.S) { grupo.remove(p.S); tira(p.S); p.S = null; } if (!p.F.length) continue; const P = []; for (const [a, b, n1, n2] of p.F) if ((n1.dot(d) > 1e-6) !== (n2.dot(d) > 1e-6)) P.push(...a, ...b); if (P.length) { p.S = lineasG(P, p.L.material); p.S.position.copy(p.L.position); grupo.add(p.S); } } }
  function marcaSel() { if (!abiertoYa) return; for (const p of piezas.values()) p.L.material = p.raiz && selec.has(p.raiz) ? mS : p.act ? mN : mG; siluetas(); red(); flechas(); pinta(); }
  function refresca() { if (!abiertoYa) return; cancelAnimationFrame(tRef); tRef = requestAnimationFrame(() => { if (vista.tipo !== "capa") { cerrar(); return; } construye(); }); }

  /* ---- apuntar */
  const rayo = new THREE.Raycaster();
  const aNdc = ev => { const r = ren.domElement.getBoundingClientRect(); return new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, 1 - (ev.clientY - r.top) / r.height * 2); };
  const aPant = p => { const q = (p.isVector3 ? p.clone() : V3(p)).project(cam), r = ren.domElement.getBoundingClientRect(); return [(q.x + 1) / 2 * r.width, (1 - q.y) / 2 * r.height]; };
  const pxEv = ev => { const r = ren.domElement.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  const porPx = () => (cam.top - cam.bottom) / cam.zoom / div.getBoundingClientRect().height;
  function toca(ev, conPlanos) {
    // la cámara ortogonal tiene el plano cercano detrás: el rayo sale de fuera del modelo
    rayo.setFromCamera(aNdc(ev), cam); const d = rayo.ray.direction.clone(); rayo.ray.origin.addScaledVector(d, -rayo.ray.origin.clone().sub(caja.getCenter(new THREE.Vector3())).dot(d) - 1e6); rayo.near = 0; rayo.far = Infinity;
    const M1 = [...piezas.values()].filter(p => !p.curva).map(p => p.m), h = rayo.intersectObjects(M1, false)[0]; let r = h ? {p: h.object.userData.p, q: h.point, n: h.face.normal.clone(), d: h.distance} : null;
    if (conPlanos) { const k = rayo.intersectObjects(grupo.children.filter(x => x.userData.plano), false).sort((a, b) => a.distance - b.distance || area2(a.object.userData.v) - area2(b.object.userData.v))[0]; if (k && (!r || k.distance <= r.d + 0.5)) r = {plano: k.object.userData.plano, m: k.object, q: k.point, n: new THREE.Vector3(0, 0, 1), d: k.distance}; }
    // una curva se elige por cercanía en la pantalla
    if (![...piezas.values()].some(p => p.curva)) return r; const e = pxEv(ev); let md = document.documentElement.classList.contains("tactil") ? 16 : 7; for (const p of piezas.values()) if (p.curva) for (const [a, b] of p.A) { const x = distSeg(e, aPant(a), aPant(b)); if (x < md) { md = x; r = {p, q: V3(a).add(V3(b)).multiplyScalar(0.5), n: new THREE.Vector3(0, 0, 1), d: 0}; } } return r;
  }
  function tocaArista(ev) { const e = pxEv(ev); let m = null, md = document.documentElement.classList.contains("tactil") ? 18 : 9; const t = toca(ev); for (const p of piezas.values()) { if (!p.act || !p.raiz) continue; for (const a of p.A) { if (!a[3]) continue; const d = distSeg(e, aPant(a[0]), aPant(a[1])); if (d < md) { const mid = V3(a[0]).add(V3(a[1])).multiplyScalar(0.5); const prof = mid.clone().sub(rayo.ray.origin).dot(rayo.ray.direction); if (t && t.p !== p && prof > t.d + 1) continue; md = d; m = {p, a}; } } } return m; }
  function vertices3(salvo) { const s = []; for (const p of piezas.values()) if (!salvo || !salvo.has(p.raiz)) for (const [a, b] of p.A) { s.push(a, b); } return s; }
  function cercano(ev, V, tol) { const e = pxEv(ev); let m = null, md = tol || 10; for (const v of V) { const q = aPant(v), d = Math.hypot(q[0] - e[0], q[1] - e[1]); if (d < md) { md = d; m = v; } } return m; }

  /* ---- flechas X, Y, Z de lo elegido */
  function flechas() {
    if (!vivo) return; for (const x of vivo.children.filter(x => x.userData.fl)) { vivo.remove(x); tira(x); } if (div.hidden) return; if (!abiertoYa || (h3 !== "sel" && !(h3 === "puntos" && ptsAct().length)) || gestoM) return;
    const l = [...piezas.values()].filter(p => p.raiz && selec.has(p.raiz)); if (!l.length) return; const b = new THREE.Box3(); l.forEach(p => b.expandByObject(p.curva ? p.L : p.m)); if (h3 === "puntos") { b.makeEmpty(); ptsAct().forEach(q => b.expandByPoint(V3(q))); } const c = b.getCenter(new THREE.Vector3()), L = 70 * porPx();
    for (const [e, k] of [[[1, 0, 0], "x"], [[0, 1, 0], "y"], [[0, 0, 1], "z"]]) { const d = V3(e), z = c.clone().addScaledVector(d, L), dir = new THREE.Vector3(); cam.getWorldDirection(dir); if (Math.abs(dir.dot(d)) > 0.985) continue; const t = d.clone().cross(dir).normalize(), P = [...arr3(c), ...arr3(z)]; for (const s of [1, -1]) P.push(...arr3(z), ...arr3(z.clone().addScaledVector(d, -L * 0.14).addScaledVector(t, s * L * 0.06))); const o = lineasG(P, mA); o.renderOrder = 6; o.userData = {fl: k, d, c, z}; vivo.add(o); }
  }
  function tocaFlecha(ev) { const e = pxEv(ev), tol = document.documentElement.classList.contains("tactil") ? 20 : 9; let m = null, md = tol; for (const x of vivo.children) if (x.userData.fl) { const d = distSeg(e, aPant(x.userData.c.clone().lerp(x.userData.z, 0.25)), aPant(x.userData.z)); if (d < md) { md = d; m = x.userData; } } return m; }
  const limpiaV = q => { for (const x of vivo.children.filter(x => x.userData[q])) { vivo.remove(x); if (x.geometry) x.geometry.dispose(); } };
  function resaltaCara(t) {
    limpiaV("cara"); if (!t) { pinta(); return; } const P = [], g = t.p ? t.p.m.geometry : t.m.geometry, gg = g.index ? g.toNonIndexed() : g, A = gg.attributes.position.array, d = t.n.dot(t.q), dz = t.p ? 0 : t.m.position.z;
    for (let i = 0; i < A.length; i += 9) { const a = new THREE.Vector3(A[i], A[i + 1], A[i + 2] + dz), b = new THREE.Vector3(A[i + 3], A[i + 4], A[i + 5] + dz), c = new THREE.Vector3(A[i + 6], A[i + 7], A[i + 8] + dz), n = b.clone().sub(a).cross(c.clone().sub(a)); if (n.length() < 1e-9) continue; n.normalize(); if (Math.abs(n.dot(t.n)) > 0.9995 && Math.abs(a.dot(t.n) - d) < 0.5 && Math.abs(b.dot(t.n) - d) < 0.5) P.push(...arr3(a), ...arr3(b), ...arr3(c)); }
    const m = new THREE.Mesh(new THREE.BufferGeometry(), mF); m.geometry.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); m.userData.cara = 1; vivo.add(m); pinta();
  }
  function resaltaAristas(l) { limpiaV("ari"); const P = []; for (const a of l) P.push(...a[0], ...a[1]); if (P.length) { const x = lineasG(P, mA); x.renderOrder = 6; x.userData.ari = 1; vivo.add(x); } pinta(); }

  /* ---- Push/Pull: qué parte del sólido es la cara tocada y cómo cambia al moverla d mm hacia fuera */
  function parteCara(o, q, n) {
    for (const x of componentes(o)) {
      if (x.t !== "extrusion") continue; const z0 = x.z0 || 0, z1 = z0 + x.h, tol = 0.6;
      if (Math.abs(n.z) > 0.999) { const v = x.v.map(p => [p[0], p[1]]), en = dentro([q.x, q.y], v) || v.some((p, i) => distSeg([q.x, q.y], p, v[(i + 1) % v.length]) < tol); if (en && Math.abs(q.z - z1) < tol) return {x, que: "alto", s: n.z}; if (en && Math.abs(q.z - z0) < tol) return {x, que: "bajo", s: n.z}; continue; }
      if (Math.abs(n.z) > 1e-3 || q.z < z0 - tol || q.z > z1 + tol) continue;
      for (const [k, an] of [x.v].concat(x.huecos || []).entries()) for (let i = 0; i < an.length; i++) { const a = an[i], b = an[(i + 1) % an.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue; const m = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; if (Math.abs(Math.abs(m[0] * n.x + m[1] * n.y) - 1) > 1e-3 || distSeg([q.x, q.y], a, b) > tol) continue; return {x, que: "lado", k, i, n: [n.x, n.y]}; }
    } return null;
  }
  const redondo = v => { if (v.length < 12) return null; const c = [v.reduce((s, p) => s + p[0], 0) / v.length, v.reduce((s, p) => s + p[1], 0) / v.length], r = dist(v[0], c); return v.every(p => Math.abs(dist(p, c) - r) < r * 1e-3 + 0.01) ? {c, r} : null; };
  const giroEn = (v, i) => { const n = v.length, a = v[(i + n - 1) % n], b = v[i], c = v[(i + 1) % n], g = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); return Math.abs(((g + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); };
  function mueveCara(x, f, d) {                             // cambia x (una extrusión) en su sitio; devuelve lo que de verdad se ha movido
    if (f.que === "alto") { d = Math.max(d * f.s, 1 - x.h); x.h = r3(x.h + d); return d * f.s; } if (f.que === "bajo") { const e = Math.min(d * f.s, x.h - 1); x.z0 = r3((x.z0 || 0) + e); x.h = r3(x.h - e); return e * f.s; }
    const v = f.k ? x.huecos[f.k - 1] : x.v, R = redondo(v), n = v.length, i = f.i, j = (i + 1) % n;
    if (R) { const fuera = (v[i][0] - R.c[0]) * f.n[0] + (v[i][1] - R.c[1]) * f.n[1] > 0 ? 1 : -1, k = Math.max(0.01, (R.r + d * fuera) / R.r); v.forEach(p => { p[0] = r3(R.c[0] + (p[0] - R.c[0]) * k); p[1] = r3(R.c[1] + (p[1] - R.c[1]) * k); }); return d; }
    const h = (i + n - 1) % n, l = (j + 1) % n, a = [v[i][0] + f.n[0] * d, v[i][1] + f.n[1] * d], b = [v[j][0] + f.n[0] * d, v[j][1] + f.n[1] * d], par = (p, q, r2, s) => { const u = [q[0] - p[0], q[1] - p[1]], w = [s[0] - r2[0], s[1] - r2[1]]; return Math.abs(u[0] * w[1] - u[1] * w[0]) < 0.02 * Math.hypot(...u) * Math.hypot(...w); };
    const pa = par(v[h], v[i], v[i], v[j]), pb = par(v[j], v[l], v[i], v[j]), A = pa ? a : cruce(v[h], v[i], a, b, true), B = pb ? b : cruce(v[j], v[l], a, b, true); if (!A || !B) return 0; const q = p => [r3(p[0]), r3(p[1])], nv = [];
    v.forEach((p, m) => { if (m === i) { if (pa) nv.push(p.slice()); nv.push(q(A)); } else if (m === j) { nv.push(q(B)); if (pb) nv.push(p.slice()); } else nv.push(p); }); v.splice(0, v.length, ...nv); return d;
  }
  function arregla(o, q, n, d) { const w = x => { if (x.t !== "solido") return; w(x.a); if (x.b) w(x.b); if (x.aristas) { const D0 = n.dot(q); for (const l of x.aristas) for (const p of l) if (Math.abs(n.x * p[0] + n.y * p[1] + n.z * p[2] - D0) < 0.6) { p[0] = r3(p[0] + n.x * d); p[1] = r3(p[1] + n.y * d); p[2] = r3(p[2] + n.z * d); } delete x.cuch; } }; w(o); if (o.t !== "extrusion") planta(o); }

  /* ---- gestos */
  const imanN = d => { const e = porPx() * 6, paso = [1, 5, 10, 50, 100, 500, 1000].find(x => x >= e / 2) || 1000; return Math.round(d / paso) * paso; };
  const txt3 = t => { const e = $("ayuda"); if (e) e.textContent = t; };
  const AYUDA3 = {sel: "Click to select · drag it to move it, or an arrow for one axis (snaps to corners) · double click: edit a solid · drag outside: orbit", puntos: "Click a control point and drag it, or use the arrows · Shift: several points · or type its X, Y, Z", push: "Drag a face to push or pull it · also a closed 2D shape, to extrude it · then type the exact distance", redondeo: "Click the edges and then Apply", chaflan: "Click the edges and then Apply"};
  function ayuda3() { txt3(AYUDA3[h3]); }
  function pon3(h) { h3 = h; elegidas = []; limpiaV("cara"); limpiaV("ari"); ultima = null; elP = []; barra3(); red(); flechas(); ayuda3(); pinta(); }
  function barra3() {
    let b = $("barra3"); if (!b) { b = document.createElement("div"); b.id = "barra3"; div.appendChild(b); b.addEventListener("pointerdown", e => e.stopPropagation()); }
    const pu = h3 === "puntos" && ptsAct(), L = {sel: "Select", puntos: "Reshape", push: "Push/Pull", redondeo: "Fillet Edge", chaflan: "Chamfer Edge"}, canto = h3 === "redondeo" || h3 === "chaflan"; b.innerHTML = Object.entries(L).map(([k, t]) => '<button class="btn" data-h3="' + k + '" aria-pressed="' + (h3 === k) + '">' + t + '</button>').join("") + (canto ? '<label>' + (h3 === "redondeo" ? "Radius" : "Setback") + '<input id="d3" inputmode="decimal" value="' + nfmt(opt["r_" + h3] || 50) + '"></label><button class="btn" id="b3ok"' + (elegidas.length ? "" : " disabled") + '>Apply' + (elegidas.length ? " (" + elegidas.length + ")" : "") + '</button>' : '<label' + (ultima ? "" : ' style="' + (h3 === "puntos" ? "display:none" : "visibility:hidden") + '"') + '>Distance<input id="d3" inputmode="decimal" value="' + (ultima ? nfmt(r3(ultima.d)) : "") + '"></label>') + (pu && pu.length ? ["X", "Y", "Z"].map((t, i) => '<label>' + t + '<input data-p3="' + i + '" inputmode="decimal" value="' + (pu.every(q => Math.abs(q[i] - pu[0][i]) < 5e-3) ? nfmt(pu[0][i]) : "") + '"></label>').join("") : "") + (pilaGrupo.length ? '<button class="btn" id="b3sal">Exit ' + (pilaGrupo[pilaGrupo.length - 1]._sol ? "Solid" : "Group") + '</button>' : "");
    b.querySelectorAll("[data-h3]").forEach(x => x.onclick = () => pon3(x.dataset.h3)); const i = $("d3"); i.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") { i.blur(); if (canto) aplicaCanto(); } }; i.onchange = () => { const n = pnum(i.value); if (!isFinite(n)) return; if (canto) { if (n > 0) { opt["r_" + h3] = n; guardaOpt(); } return; } if (ultima) ultima.repite(n); }; b.querySelectorAll("[data-p3]").forEach(i => { i.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") i.blur(); }; i.onchange = () => { const n = pnum(i.value); if (!isFinite(n)) return; marca(); const c = +i.dataset.p3; for (const q of ptsAct()) q[c] = r3(n); finPts(); }; });
    if ($("b3ok")) $("b3ok").onclick = aplicaCanto; if ($("b3sal")) $("b3sal").onclick = () => { salirGrupo(); refresca(); barra3(); };
  }
  function planoGesto(q, d) { const n = new THREE.Vector3(); cam.getWorldDirection(n); if (d) { n.addScaledVector(d, -n.dot(d)).normalize(); } else if (Math.abs(n.z) > 0.12) n.set(0, 0, 1); else { n.z = 0; if (Math.abs(n.x) > Math.abs(n.y)) n.set(1, 0, 0); else n.set(0, 1, 0); } return new THREE.Plane().setFromNormalAndCoplanarPoint(n, q); }
  function enPlano(ev, pl) { rayo.setFromCamera(aNdc(ev), cam); const d = rayo.ray.direction, k = pl.normal.dot(d); if (Math.abs(k) < 1e-9) return null; const t = -(pl.normal.dot(rayo.ray.origin) + pl.constant) / k; return rayo.ray.origin.clone().addScaledVector(d, t); }
  /* ---- Reshape: los puntos de control de la curva o la superficie elegida, sobre el modelo */
  let elP = [];                                              // [objeto, u, v] de cada punto elegido
  const nurbsSel = () => { const l = []; const r = o => { if (o.t === "grupo") o.objetos.forEach(r); else if ((o.t === "curva3" || o.t === "superficie") && !o.bloq) l.push(o); }; selec.forEach(r); return l; };
  const deP = ([o, i, j]) => o.t === "curva3" ? o.P[i] : (o.P[i] || [])[j], dzA = () => +capaAct().cota || 0, todosP = () => nurbsSel().flatMap(o => o.t === "curva3" ? o.P.map((_, i) => [o, i, 0]) : o.P.flatMap((f, i) => f.map((_, j) => [o, i, j])));
  function ptsAct() { const v = new Set(nurbsSel()), out = new Set(); elP = elP.filter(x => v.has(x[0]) && deP(x)); for (const x of elP) { const p = deP(x); for (const q of NU.puntos(x[0])) if (NU.igual(p, q)) out.add(q); } return [...out]; }      // los que coinciden (una superficie cerrada) van juntos
  function red() {
    if (!vivo) return; for (const x of vivo.children.filter(x => x.userData.red)) { vivo.remove(x); if (x.geometry) x.geometry.dispose(); } if (!abiertoYa || h3 !== "puntos") return; const dz = dzA(), L = [], A = [], B = [], ac = new Set(ptsAct()), p = q => [q[0], q[1], q[2] + dz];
    for (const o of nurbsSel()) { const F = o.t === "curva3" ? [o.P] : o.P.concat(o.P[0].map((_, j) => o.P.map(f => f[j]))); for (const f of F) for (let i = 1; i < f.length; i++) L.push(...p(f[i - 1]), ...p(f[i])); for (const q of NU.puntos(o)) (ac.has(q) ? B : A).push(...p(q)); }
    const l = lineasG(L, new THREE.LineBasicMaterial({color: 0x9db4ff, depthTest: false, transparent: true})); l.renderOrder = 5; l.userData.red = 1; vivo.add(l); const t = document.documentElement.classList.contains("tactil") ? 11 : 7;
    for (const [P, c, z] of [[A, AZUL, t], [B, 0xf08000, t + 3]]) if (P.length) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); const x = new THREE.Points(g, new THREE.PointsMaterial({color: c, size: z, sizeAttenuation: false, depthTest: false, transparent: true})); x.renderOrder = 6; x.userData.red = 1; vivo.add(x); }
  }
  function tocaPunto(ev) { const e = pxEv(ev), dz = dzA(); let m = null, md = document.documentElement.classList.contains("tactil") ? 20 : 10; for (const x of todosP()) { const q = deP(x), s = aPant([q[0], q[1], q[2] + dz]), d = Math.hypot(s[0] - e[0], s[1] - e[1]); if (d < md) { md = d; m = x; } } return m; }
  function finPts() { for (const o of new Set(elP.map(x => x[0]))) { delete o.de; if (o.t === "superficie") planta(o); } cambiado(); construye(); red(); flechas(); barra3(); pinta(); }
  let g3 = null, punteros = new Set();
  function baja(ev) {
    if (ev.target !== ren.domElement) return; punteros.add(ev.pointerId); if (punteros.size > 1) { g3 = null; gestoM = null; return; } if (ev.button) return; g3 = {x: ev.clientX, y: ev.clientY, clic: true}; ultimoEv = ev;
    if (h3 === "sel") { const f = tocaFlecha(ev), t = f ? null : toca(ev); if (f) { ctl.enabled = false; const q = f.c.clone(), pl = planoGesto(q, f.d); g3.mover = {pl, ini: enPlano(ev, pl), eje: f.d, base: q}; } else if (t && t.p.raiz && selec.has(t.p.raiz)) { ctl.enabled = false; const v = cercano(ev, t.p.A.flatMap(a => [a[0], a[1]]), 12), q = v ? V3(v) : t.q, pl = planoGesto(q); g3.mover = {pl, ini: enPlano(ev, pl), base: q}; } }
    if (h3 === "puntos") { const f = tocaFlecha(ev), x = f ? null : tocaPunto(ev); if (f || x) { ctl.enabled = false; if (x) { const q0 = deP(x), i = elP.findIndex(y => deP(y) === q0); if (ev.shiftKey) { if (i >= 0) elP.splice(i, 1); else elP.push(x); } else if (i < 0) elP = [x]; ultima = null; barra3(); red(); flechas(); pinta(); } g3.enP = true; const q = f ? f.c.clone() : V3(deP(x)).add(new THREE.Vector3(0, 0, dzA())); if (ptsAct().length) { const pl = planoGesto(q, f && f.d); g3.mover = {pl, ini: enPlano(ev, pl), eje: f && f.d, base: q, pts: true}; } } }
    if (h3 === "push") { const t = toca(ev, true); if (t && prepCara(t)) { ctl.enabled = false; const pl = planoGesto(t.q, t.n); g3.cara = Object.assign(t, {pl, ini: enPlano(ev, pl)}); } }
  }
  let ultimoEv = null;
  function prepCara(t) {
    if (t.plano) { if (t.plano.bloq) return false; t.f = {que: "nuevo"}; return true; } const p = t.p; if (!p.raiz) { toast(p.muro ? "The height of a wall is changed in Object Info" : "That solid is not editable here"); return false; } if (!p.act || p.o.bloq) { toast(p.act ? "It is locked" : "It is in the layer «" + p.c.n + "»: make it active first"); return false; }
    const dz = +p.c.cota || 0, q = t.q.clone(); q.z -= dz; t.ql = q; t.f = parteCara(p.o, q, t.n); if (!t.f) { toast("Only flat faces of extrudes can be pushed"); return false; }
    if (t.f.que === "lado") { const v = t.f.k ? t.f.x.huecos[t.f.k - 1] : t.f.x.v, i = t.f.i; if (!redondo(v) && giroEn(v, i) < 0.36 && giroEn(v, i) > 0.01 && giroEn(v, (i + 1) % v.length) < 0.36 && giroEn(v, (i + 1) % v.length) > 0.01) { toast("That face is curved: use Reshape in Top/Plan"); return false; } } return true;
  }
  function mueve(ev) {
    if (!g3) { if (punteros.size) return; if (h3 === "push") { const t = toca(ev, true); resaltaCara(t && (t.plano || t.p.raiz && t.p.act) ? t : null); } else if (h3 === "redondeo" || h3 === "chaflan") { const a = tocaArista(ev); resaltaAristas(elegidas.map(x => x.a).concat(a ? [a.a] : [])); } else ren.domElement.style.cursor = tocaFlecha(ev) ? "move" : ""; return; }
    if (g3.clic && Math.hypot(ev.clientX - g3.x, ev.clientY - g3.y) < 5) return; g3.clic = false; if (!g3.mover && !g3.cara) return; ev.stopImmediatePropagation(); ev.preventDefault();
    if (g3.mover) {
      const m = g3.mover, q = enPlano(ev, m.pl); if (!q || !m.ini) return; let d = q.sub(m.ini); if (!m.hecho) { marca(); m.hecho = true; gestoM = true; limpiaV("fl"); m.ori = m.pts ? ptsAct().map(q => [q, q.slice()]) : [...selec].filter(o => !o.bloq).map(o => [o, clon(o)]); m.V = vertices3(new Set(selec)); }
      const v = cercano(ev, m.V); if (m.eje) d = m.eje.clone().multiplyScalar(d.dot(m.eje)); if (v) { const w = V3(v).sub(m.base); d = m.eje ? m.eje.clone().multiplyScalar(w.dot(m.eje)) : w; } else { if (ev.shiftKey && !m.eje) { const a = [d.x, d.y, d.z].map(Math.abs), k = a.indexOf(Math.max(...a)); d = new THREE.Vector3(k === 0 ? d.x : 0, k === 1 ? d.y : 0, k === 2 ? d.z : 0); } d.set(imanN(d.x), imanN(d.y), imanN(d.z)); }
      m.d = d; if (m.pts) { ponPts(m.ori, d); txt3("ΔX " + nfmt(r3(d.x)) + " · ΔY " + nfmt(r3(d.y)) + " · ΔZ " + nfmt(r3(d.z)) + (v ? " · corner" : "")); if (!m.pide) { m.pide = requestAnimationFrame(() => { m.pide = 0; if (g3 && g3.mover === m) { construye(); red(); pinta(); } }); } return; } ponMov(m.ori, d); for (const p of piezas.values()) if (p.raiz && selec.has(p.raiz)) for (const x of [p.m, p.L, p.S]) if (x) x.position.copy(d); txt3("ΔX " + nfmt(r3(d.x)) + " · ΔY " + nfmt(r3(d.y)) + " · ΔZ " + nfmt(r3(d.z)) + (v ? " · corner" : "")); pinta(); return;
    }
    const c = g3.cara, q = enPlano(ev, c.pl); if (!q || !c.ini) return; let d = q.sub(c.ini).dot(c.n); const v = cercano(ev, vertices3()); if (v) { const w = V3(v).sub(c.q).dot(c.n); if (Math.abs(w) > 0.5) d = w; else d = imanN(d); } else d = imanN(d); c.d = d;
    limpiaV("fan"); if (d) { const x = vivo.children.find(y => y.userData.cara); if (x) { x.position.copy(c.n.clone().multiplyScalar(d)); } const L = lineasG([...arr3(c.q), ...arr3(c.q.clone().addScaledVector(c.n, d))], mA); L.userData.fan = 1; vivo.add(L); } txt3("Distance " + nfmt(r3(d))); pinta();
  }
  function ponPts(ori, d) { for (const [q, q0] of ori) { q[0] = r3(q0[0] + d.x); q[1] = r3(q0[1] + d.y); q[2] = r3(q0[2] + d.z); } }
  function ponMov(ori, d) { d = new THREE.Vector3(r3(d.x), r3(d.y), r3(d.z)); for (const [o, o0] of ori) { const n = clon(o0); if (d.x || d.y) mueveObj(n, d.x, d.y); if (d.z) subeObj(n, d.z); Object.keys(o).forEach(k => delete o[k]); Object.assign(o, n); } }
  function sube(ev) {
    punteros.delete(ev.pointerId); ctl.enabled = true; const g = g3; g3 = null; gestoM = null; limpiaV("fan"); if (!g) return;
    if (g.enP && g.clic) { flechas(); pinta(); return; }
    if (g.mover && g.mover.pts) { const m = g.mover; if (!m.hecho) return; const u = m.d.length() > 1e-9 ? m.d.clone().normalize() : new THREE.Vector3(1, 0, 0); ultima = {d: m.d.length(), repite(n) { ponPts(m.ori, u.clone().multiplyScalar(n)); this.d = n; finPts(); }}; finPts(); ayuda3(); return; }
    if (g.clic) { if (g.cara || g.mover) limpiaV("cara"); clic3(ev); return; }
    if (g.mover && g.mover.hecho) { const m = g.mover; for (const p of piezas.values()) for (const x of [p.m, p.L, p.S]) if (x) x.position.set(0, 0, 0); const u = m.d.length() > 1e-9 ? m.d.clone().normalize() : new THREE.Vector3(1, 0, 0); ultima = {d: m.d.length(), repite(n) { ponMov(m.ori, u.clone().multiplyScalar(n)); this.d = n; cambiado(); refresca(); }}; for (const p of piezas.values()) p.k = p.raiz && selec.has(p.raiz) ? null : p.k; cambiado(); construye(); barra3(); ayuda3(); return; }
    if (g.cara) { limpiaV("cara"); if (g.cara.d) aplicaCara(g.cara, g.cara.d); else pinta(); ayuda3(); }
  }
  function aplicaCara(c, d) {
    marca(); const l = listaEdit();
    if (c.plano) {
      const o = c.plano, i = l.indexOf(o); if (i < 0) return; const v = dedup(poliAprox(o)); if (v.length > 2 && Math.hypot(v[0][0] - v[v.length - 1][0], v[0][1] - v[v.length - 1][1]) < 1e-6) v.pop(); const n = {id: nid(), t: "extrusion", clase: o.clase, v: v.map(q => [r3(q[0]), r3(q[1])]), z0: d < 0 ? r3(d) : 0, h: r3(Math.abs(d))}; for (const k of ["lw", "linea", "pluma", "relleno", "nombre"]) if (o[k] !== undefined) n[k] = clon(o[k]); if (o.huecos) n.huecos = o.huecos.map(h => dedup(poliAprox({t: "polilinea", v: h, cerrada: true})).slice(0, -1));
      l[i] = n; selec.clear(); selec.add(n); ultima = {d, repite(x) { if (!x) return; n.z0 = x < 0 ? r3(x) : 0; n.h = r3(Math.abs(x)); this.d = x; cambiado(); refresca(); }};
    } else {
      const o = c.p.raiz.t === "grupo" ? c.p.o : c.p.raiz, o0 = clon(o), f0 = c.f, ix = componentes(o).indexOf(f0.x), pon = x => { const n = clon(o0); Object.keys(o).forEach(k => delete o[k]); Object.assign(o, n); const y = componentes(o)[ix], m = mueveCara(y, f0, x); arregla(o, c.ql, c.n, m); return m; };
      const m = pon(d); selec.clear(); selec.add(c.p.raiz); ultima = {d: m, repite(x) { this.d = pon(x); cambiado(); refresca(); }};
    } cambiado(); construye(); barra3();
  }
  function clic3(ev) {
    if (h3 === "redondeo" || h3 === "chaflan") { const a = tocaArista(ev); if (!a) return; const i = elegidas.findIndex(x => x.a === a.a); if (i >= 0) elegidas.splice(i, 1); else { if (elegidas.length && elegidas[0].p !== a.p) elegidas = []; elegidas.push(a); } resaltaAristas(elegidas.map(x => x.a)); barra3(); return; }
    const t = toca(ev, true); let o = t && (t.plano || t.p.raiz); if (t && t.p && !t.p.act && t.p.raiz && estadoCapa(t.p.c).mod) { vista.capa = t.p.c.id; pintaBarra(); pintaPila(); } else if (t && t.p && !t.p.act) o = null;
    if (!ev.shiftKey) selec.clear(); if (o) { if (selec.has(o)) selec.delete(o); else selec.add(o); } ultima = null; elP = []; barra3(); red(); pintaInfo(); marcaSel();
  }
  function doble(ev) { if (h3 !== "sel") return; const t = toca(ev); const o = t && t.p.act && t.p.raiz; if (!o) { if (!t && pilaGrupo.length) { salirGrupo(); refresca(); barra3(); } return; } if (o.t === "grupo") { pilaGrupo.push(o); selec.clear(); pintaTodo(); refresca(); barra3(); } else if (o.t === "solido" || o.t === "superficie" && o.de) { editaSolido(o); barra3(); } else if (o.t === "superficie" || o.t === "curva3") { selec.clear(); selec.add(o); pon3("puntos"); marcaSel(); } }
  function aplicaCanto() {
    if (!elegidas.length) return; const n = pnum($("d3").value); if (!(n > 0)) return; opt["r_" + h3] = n; guardaOpt(); const p = elegidas[0].p, o = p.raiz.t === "grupo" ? p.o : p.raiz, dz = +p.c.cota || 0; if (o.bloq) { toast("It is locked"); return; } const ar = elegidas.map(x => [x.a[0], x.a[1]].map(q => [r3(q[0]), r3(q[1]), r3(q[2] - dz)])), donde = l => { const i = l.indexOf(o); return i >= 0 ? [l, i] : l.reduce((r, y) => r || (y.t === "grupo" ? donde(y.objetos) : null), null); }, d = donde(listaEdit()); if (!d) return;
    marca(); const base = clon(o); delete base.id; delete base.plano; const s = {id: o.id, t: "solido", op: h3, clase: o.clase, a: base, aristas: ar, r: n}; for (const k of ["lw", "linea", "pluma", "relleno", "nombre"]) if (o[k] !== undefined) s[k] = clon(o[k]);
    try { s.cuch = calculaCuch(s); geoSolido(s); } catch (e) { console.error(e); hist.pop(); toast("Those edges could not be worked out"); return; } if (!s.cuch.length) { hist.pop(); toast("Those edges are inside corners or not flat: they cannot be done"); return; }
    planta(s); d[0][d[1]] = s; selec.clear(); selec.add(s); elegidas = []; limpiaV("ari"); cambiado(); construye(); barra3(); if (s.cuch.length < ar.length) toast(ar.length - s.cuch.length + " of the edges could not be done");
  }
  /* ---- viewports 3D y secciones: líneas vistas del modelo en el plano de la vista, hechas del mismo modelo y al día con él */
  const Z = new THREE.Vector3(0, 0, 1);
  function baseVP(v) {
    if (v.corte) { const {a, b} = v.corte, L = dist(a, b) || 1, der = new THREE.Vector3((b[0] - a[0]) / L, (b[1] - a[1]) / L, 0), hacia = new THREE.Vector3(der.y, -der.x, 0); return {der, arr: Z.clone(), hacia, o: a[0] * der.x + a[1] * der.y}; }
    const d = v.vista3d.dir || DIRS[v.vista3d.vista] || DIRS["Right Isometric"], hacia = new THREE.Vector3(...d).normalize(); let arr = Z.clone().addScaledVector(hacia, -hacia.z); if (arr.length() < 1e-2) { hacia.set(0, 0, Math.sign(hacia.z)); arr = new THREE.Vector3(0, hacia.z, 0); } arr.normalize(); return {der: arr.clone().cross(hacia).normalize(), arr, hacia, o: 0};
  }
  function cadenas(S) {                                      // segmentos sueltos → contornos cerrados
    const k = p => Math.round(p[0] * 20) + "," + Math.round(p[1] * 20), m = new Map(); for (const s of S) { if (k(s[0]) === k(s[1])) continue; for (const i of [0, 1]) { const q = k(s[i]); if (!m.has(q)) m.set(q, []); m.get(q).push(s); } } const us = new Set(), out = [];
    for (const s of S) { if (us.has(s) || k(s[0]) === k(s[1])) continue; us.add(s); const v = [s[0], s[1]]; for (;;) { const f = v[v.length - 1], n = (m.get(k(f)) || []).find(x => !us.has(x)); if (!n) break; us.add(n); v.push(k(n[0]) === k(f) ? n[1] : n[0]); if (k(v[v.length - 1]) === k(v[0])) break; } if (v.length > 3 && k(v[0]) === k(v[v.length - 1])) { v.pop(); out.push(v); } } return out;
  }
  function rodaja(g, B, a) {                                 // la cara cortada de una geometría: anillos en (x de la sección, z)
    const G = g.index ? g.toNonIndexed() : g, P = G.attributes.position.array, n = B.hacia.clone().negate(), d0 = n.x * a[0] + n.y * a[1] + 0.0137, S = [], pr = p => [p[0] * B.der.x + p[1] * B.der.y - B.o, p[2]];
    for (let i = 0; i < P.length; i += 9) { const T = [0, 3, 6].map(j => [P[i + j], P[i + j + 1], P[i + j + 2]]), D1 = T.map(p => p[0] * n.x + p[1] * n.y - d0), c = []; for (let j = 0; j < 3; j++) { const x = D1[j], y = D1[(j + 1) % 3]; if (x > 0 !== y > 0) { const t = x / (x - y), p = T[j], q = T[(j + 1) % 3]; c.push(pr([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t])); } } if (c.length === 2) S.push(c); }
    return cadenas(S);
  }
  // una superficie sin espesor, por el plano del corte: lo que queda delante y la línea cortada
  function recortaAbierta(g, d, pf) {
    const A = g.attributes.position.array, P = [], corte = []; let entera = true; for (let i = 0; i < A.length; i += 9) {
      let l = [0, 3, 6].map(j => [A[i + j], A[i + j + 1], A[i + j + 2]]); for (const [f, esC] of [[q => d(q) - 0.0137, 1], [q => pf - d(q), 0]]) { const D1 = l.map(f); if (D1.every(x => x >= 0)) continue; entera = false; const z = [], c = []; l.forEach((p, k) => { const q = l[(k + 1) % l.length], x = D1[k], y = D1[(k + 1) % l.length]; if (x >= 0) z.push(p); if (x >= 0 !== y >= 0) { const t = x / (x - y), e = p.map((v2, m) => v2 + (q[m] - v2) * t); z.push(e); c.push(e); } }); if (esC && c.length === 2) corte.push(c); l = z; if (!l.length) break; }
      for (let k = 2; k < l.length; k++) P.push(...l[0], ...l[k - 1], ...l[k]); } return {P, corte, entera};
  }
  const simplifica = r => r.filter((p, i) => { const a = r[(i + r.length - 1) % r.length], b = r[(i + 1) % r.length]; return distSeg(p, a, b) > 0.05; });
  function calculaVP(v) {
    const B = baseVP(v), w = v.corte || v.vista3d, piezas3 = [], out = []; for (const c of capasDeVP(v)) { const cg = visCapaVP(v, c.n) === 1; for (const s of solidosDeCapa(c, true)) if (visClaseVP(v, s.clase || "l-0.05") !== 2) piezas3.push({s, cg}); } if (!piezas3.length) return [];
    let sol = piezas3; const mk = (o, cg) => { o.id = nid(); if (cg) o._gris = true; out.push(o); };
    const rayas = [];
    if (v.corte) {
      const {a} = w, n = B.hacia.clone().negate(), todo = new THREE.Box3(), G = piezas3.map(x => (x.s._muros || [x.s]).map(y => geoSolido(x.s._muros ? y : x.s))); for (const l of G) for (const g of l) { g.computeBoundingBox(); todo.union(g.boundingBox); } const R = todo.getSize(new THREE.Vector3()).length() * 2 + Math.abs(todo.min.x) + Math.abs(todo.min.y) + dist(a, [0, 0]) + 1000, pf = w.prof > 0 ? w.prof : R, zl = todo.min.z - 1000, q = (x, y) => [a[0] + B.der.x * x + n.x * y, a[1] + B.der.y * x + n.y * y];
      const caja3 = new Brush(geoExtrusion({v: [q(-R, 0), q(R, 0), q(R, pf), q(-R, pf)], z0: zl, h: todo.max.z - zl + 1000})); caja3.updateMatrixWorld(); const cortes = new Map(); sol = [];
      const recLin = s => { const D3 = p => (p[0] - a[0]) * n.x + (p[1] - a[1]) * n.y, dz = s._dz || 0, lin = []; for (const l of s._lin) for (let k = 1; k < l.length; k++) { let p = l[k - 1], q3 = l[k], fuera = false; for (const f of [z => D3(z) - 0.02, z => pf - D3(z)]) { const u = f(p), w2 = f(q3); if (u < 0 && w2 < 0) { fuera = true; break; } if (u < 0 || w2 < 0) { const t = u / (u - w2), m = p.map((v2, j) => v2 + (q3[j] - v2) * t); if (u < 0) p = m; else q3 = m; } } if (!fuera) lin.push([[p[0], p[1], p[2] + dz], [q3[0], q3[1], q3[2] + dz]]); } return lin; };
      piezas3.forEach((x, i) => { const queda = []; if (x.s.t === "curva3") return; if (x.s._fina) { const l = recLin(x.s); if (l.length) sol.push({s: {t: "solido", clase: x.s.clase, _geo: deTri([]), _lin: l, _solo: true}, cg: x.cg}); return; }
        if (G[i][0].userData.abierta) { const R0 = recortaAbierta(G[i][0], q3 => (q3[0] - a[0]) * n.x + (q3[1] - a[1]) * n.y, pf); for (const [p, q2] of R0.corte) { const f = z => [r3(z[0] * B.der.x + z[1] * B.der.y - B.o), r3(z[2])]; rayas.push(Object.assign({t: "linea", clase: w.clase || "l-0.18", a: f(p), b: f(q2), id: nid()}, x.cg ? {_gris: true} : {})); } if (R0.entera) sol.push(x); else if (R0.P.length) sol.push({s: {t: "solido", clase: x.s.clase, _geo: deTri(R0.P)}, cg: x.cg}); return; }
        for (const g of G[i]) { const P = g.attributes.position.array; let lo = Infinity, hi = -Infinity; for (let j = 0; j < P.length; j += 3) { const d = (P[j] - a[0]) * n.x + (P[j + 1] - a[1]) * n.y; if (d < lo) lo = d; if (d > hi) hi = d; } if (hi <= 0.01 || lo >= pf) continue; if (lo < -0.01 && hi > 0.01) { const r = rodaja(g, B, a), k = JSON.stringify([x.s.relleno || null, x.cg]); if (!cortes.has(k)) cortes.set(k, {rel: x.s.relleno, cg: x.cg, l: []}); if (r.length) cortes.get(k).l.push(r); } if (lo >= -0.01 && hi <= pf + 0.01) { queda.push(g); continue; } const A = new Brush(g); A.updateMatrixWorld(); const e = evaluador.evaluate(A, caja3, INTERSECTION).geometry; if (e.clearGroups) e.clearGroups(); if (e.attributes.position && e.attributes.position.count) queda.push(e); } if (queda.length === 1 && !x.s._muros && queda[0] === G[i][0]) sol.push(x); else if (queda.length && x.s._lin) { const lin = recLin(x.s), nc = x.s._ncur === undefined ? undefined : recLin(Object.assign({}, x.s, {_lin: x.s._lin.slice(0, x.s._ncur)})).length; sol.push({s: {t: "solido", clase: x.s.clase, _geo: queda.length > 1 ? unir(queda) : queda[0], _lin: lin, _ncur: nc, _solo: x.s._solo}, cg: x.cg}); } else if (queda.length) sol.push({s: {t: "solido", clase: x.s.clase, _geo: queda.length > 1 ? unir(queda) : queda[0]}, cg: x.cg}); });
      for (const {rel, cg, l} of cortes.values()) {
        let P; const cerr = r => r.concat([r[0]]); try { P = window.PC.union(...l.map(rs => window.PC.xor(...rs.map(r => [cerr(r)])))); } catch (e) { P = l.flatMap(rs => rs.map(r => [cerr(r)])); }
        for (const pol of P) { const an = pol.map(r => simplifica(r.slice(0, -1)).map(p => [r3(p[0]), r3(p[1])])).filter(r => r.length > 2 && Math.abs(area2(r)) > 1); if (!an.length) continue; const o = {t: "polilinea", cerrada: true, clase: w.clase || "l-0.18", v: an[0], relleno: rel || (w.trama ? {trama: w.trama} : {color: [255, 255, 255]}), _corte: true}; if (an.length > 1) o.huecos = an.slice(1); mk(o, cg); }
      }
    }
    const cort = out.splice(0); if (sol.length) lineasVistas(sol.map(x => x.s), B.hacia, B.der, B.arr, w.modo === "discontinua", w.modo === "alambre", true).forEach(({vis, ocu}, i) => { const x = sol[i], cl = x.s.clase || "l-0.05", f = p => [r3(p[0] - B.o), p[1]]; for (const [p, q] of vis) mk({t: "linea", clase: v.corte ? w.claseV || "l-0.05" : cl, a: f(p), b: f(q)}, x.cg); for (const [p, q] of ocu) mk({t: "linea", clase: w.claseO || "l-dotted", a: f(p), b: f(q)}, x.cg); });
    // las líneas que caen en el borde de lo cortado ya las dibuja el corte
    if (cort.length) { const S = cort.flatMap(o => [o.v].concat(o.huecos || []).flatMap(r => r.map((p, i) => [p, r[(i + 1) % r.length]]))), en = p => S.some(([a, b]) => distSeg(p, a, b) < 0.6); const l = out.filter(o => !(en(o.a) && en(o.b) && en([(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2]))); return l.concat(cort, rayas); } return out.concat(rayas);
  }
  const memo3 = new Map(); let forzar = false;
  function claveVP(v) { return JSON.stringify([v.corte || v.vista3d, capasDeVP(v).map(c => [c.n, c.cota, c.altMuro, visCapaVP(v, c.n), c.objetos.filter(o => ["extrusion", "solido", "barrido", "muro", "escalera", "grupo", "superficie", "curva3", ...FORMAS].includes(o.t)).map(o => [o.clase, visClaseVP(v, o.clase || "l-0.05"), o.relleno, claveG(o)])])]); }
  function deVP(v) {                                          // lo último calculado; si el modelo ha cambiado, se rehace (enseguida, o al momento al exportar)
    let e = memo3.get(v.id); const ver = verDoc; if (e && e.D === D && e.ver === ver && e.l && e.v === JSON.stringify(v.corte || v.vista3d) && !forzar) return e.l; const k = claveVP(v); if (e && e.k === k) { e.ver = ver; e.D = D; e.v = JSON.stringify(v.corte || v.vista3d); return e.l; }
    const haz = () => { let l; try { l = calculaVP(v); } catch (x) { console.error(x); l = []; } memo3.set(v.id, {k, ver, D, l, v: JSON.stringify(v.corte || v.vista3d)}); return l; }; if (forzar) return haz();
    if (!e || e.pide !== k) { if (!e) { e = {l: null}; memo3.set(v.id, e); } e.pide = k; const D0 = D; setTimeout(() => { if (D !== D0 || !D.hojas.some(h => (h.viewports || []).includes(v))) { e.pide = null; return; } haz(); pedir(); }, 20); } return e.l;
  }
  LIN3D = deVP; const alMomento = f => { const a = forzar; forzar = true; try { return f(); } finally { forzar = a; } };
  // recorte que abarca lo que se ve, sin mover el centro del papel
  function encuadraVP(v) { const l = alMomento(() => sinMias(() => deVP(v))); if (!l || !l.length) return false; const c = cajaPts(l.flatMap(o => o.v || [o.a, o.b])), m = Math.max(c[2] - c[0], c[3] - c[1]) * 0.04 + 1; v.recorte = [[c[0] - m, c[1] - m], [c[2] + m, c[1] - m], [c[2] + m, c[3] + m], [c[0] - m, c[3] + m]].map(q => q.map(r3)); return true; }
  const dirActual = () => { const d = new THREE.Vector3(); cam.getWorldDirection(d); return arr3(d.negate()).map(x => Math.round(x * 1e6) / 1e6); };
  // vistas estándar de Vectorworks (Z arriba; Front mira hacia +Y). Arrastrar orbita, dos dedos/rueda acerca, como Flyover
  const DIRS = {"Top": [0, -1e-4, 1], "Bottom": [0, -1e-4, -1], "Front": [0, -1, 0], "Back": [0, 1, 0], "Left": [-1, 0, 0], "Right": [1, 0, 0],
    "Right Isometric": [1, -1, 1], "Left Isometric": [-1, -1, 1], "Right Rear Isometric": [1, 1, 1], "Left Rear Isometric": [-1, 1, 1]};
  let vistaAct = "Right Isometric";
  function abrir(v) {
    if (vista.tipo !== "capa") irVista("capa");
    const yaAbierto = abiertoYa; prepara(); abiertoYa = true; if (!yaAbierto) construye();
    if (caja.isEmpty()) { abiertoYa = false; toast("Nothing to see in 3D yet: draw a closed shape or walls first"); return; }
    div.hidden = false; cv.style.visibility = "hidden"; $("axoEd").hidden = false; vistaAct = DIRS[v] ? v : vistaAct;
    const c = caja.getCenter(new THREE.Vector3()), s = caja.getSize(new THREE.Vector3()), R = Math.max(s.x, s.y, s.z) || 1000, d = new THREE.Vector3(...DIRS[vistaAct]).normalize();
    ctl.target.copy(c); cam.position.set(c.x + d.x * R * 2, c.y + d.y * R * 2, c.z + d.z * R * 2); if (!yaAbierto) { const r = div.getBoundingClientRect(); cam.userData.h = R * 1.8 * Math.max(1, 1.15 * r.height / (r.width || 1)); cam.zoom = 1; } ctl.update(); tam(); barra3(); ayuda3(); marcaSel();
    if ($("selVista3d")) $("selVista3d").value = vistaAct;
  }
  function cerrar() { if (!abiertoYa) return; abiertoYa = false; div.hidden = true; cv.style.visibility = ""; $("axoEd").hidden = true; elegidas = []; h3 = "sel"; ayuda(); pedir(); }
  // el cuadro de Vectorworks: Wireframe / Hidden Line / Dashed Hidden Line y la clase de lo oculto
  async function pideLineas(titulo, extra, modo0, clase0) {
    const oc = opt.ocultas || {modo: "oculta", clase: "l-dotted"}, m0 = modo0 || oc.modo, c0 = clase0 || oc.clase, ra = (n, k, t) => '<label><input type="radio" name="' + n + '" ' + (m0 === k ? "checked" : "") + '> ' + t + '</label>';
    const r = await dialogo(titulo, ra("m_w", "alambre", "Wireframe") + ra("m_h", "oculta", "Hidden Line") + ra("m_d", "discontinua", "Dashed Hidden Line") +
      '<label style="margin-top:10px">Hidden lines class<select name="cl">' + clasesLista().map(c => '<option' + (c === c0 ? " selected" : "") + '>' + esc(c) + '</option>').join("") + '</select></label>' + (extra || ""),
      [["Cancel", null], ["OK", 1]], m => { const rs = [...m.querySelectorAll("input[type=radio]")]; rs.forEach(x => x.onchange = () => rs.forEach(y => y.checked = y === x)); });
    if (!r) return null; r.modo = r.f.m_w ? "alambre" : r.f.m_d ? "discontinua" : "oculta"; opt.ocultas = {modo: r.modo, clase: r.f.cl}; guardaOpt(); return r;
  }
  // los sólidos y muros elegidos (también dentro de un grupo)
  function solidosElegidos() { const c = capaAct(), l = listaEdit().filter(o => selec.has(o)); return l.length ? solidosDeCapa(Object.assign({}, c, {objetos: l})) : []; }
  async function vista2d() {
    if (!abiertoYa) return;
    const eleg = solidosElegidos();
    const r = await pideLineas("Convert Copy to Lines", eleg.length ? '<label>Objects<select name="que"><option value="sel">Selected</option><option value="todo">All visible</option></select></label>' : "");
    if (!r) return; const modo = r.modo, piezasL = eleg.length && r.f.que === "sel" ? eleg : solidosVisibles();
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir); const haciaCam = dir.clone().negate();
    const der = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), arr = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    toast("Calculating…", 8000);
    setTimeout(() => {
      const res = lineasVistas(piezasL, haciaCam, der, arr, modo === "discontinua", modo === "alambre");
      const vis = Array.isArray(res) ? res : res.vis, ocu = Array.isArray(res) ? [] : res.ocu;
      if (!vis.length) { toast("No lines"); return; }
      const cajaL = cajaPts(vis.concat(ocu).flat()); let cajaM = null; for (const o of capaAct().objetos) { escalaPintado = capaAct().escala; const q = cajaObj(o); if (isFinite(q[0])) cajaM = cajaM ? [Math.min(cajaM[0], q[0]), Math.min(cajaM[1], q[1]), Math.max(cajaM[2], q[2]), Math.max(cajaM[3], q[3])] : q; } cajaM = cajaM || [0, 0, 0, 0];
      const dx = cajaM[2] + (cajaM[2] - cajaM[0]) * 0.2 + 1000 - cajaL[0], dy = cajaM[1] - cajaL[1];
      marca();
      const nombre = "Iso " + new Date().toLocaleDateString("es-ES", {day: "2-digit", month: "2-digit"}) + " " + new Date().toLocaleTimeString("es-ES", {hour: "2-digit", minute: "2-digit"});
      const linea = (a, b, cl) => ({id: nid(), t: "linea", clase: cl, a: [r3(a[0] + dx), r3(a[1] + dy)], b: [r3(b[0] + dx), r3(b[1] + dy)]});
      const objs = vis.map(([a, b]) => linea(a, b, $("selClase").value || "l-0.05")).concat(ocu.map(([a, b]) => linea(a, b, r.f.cl)));
      // como Vectorworks: el resultado queda agrupado
      const capa = {id: nid(), n: nombre, escala: capaAct().escala, vis: 0, objetos: [{id: nid(), t: "grupo", clase: "None", objetos: objs}]};
      D.capas.push(capa); cerrar(); irVista(capa.id); cambiado();
      toast("Converted: " + vis.length + " visible" + (ocu.length ? " + " + ocu.length + " hidden (" + r.f.cl + ")" : "") + " lines in layer «" + nombre + "»", 5000);
    }, 30);
  }
  // trozos de un segmento que caen dentro del recorte
  function recortaSeg(a, b, R) {
    const ts = [0, 1], dx = b[0] - a[0], dy = b[1] - a[1]; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length], ex = q[0] - p[0], ey = q[1] - p[1], d = dx * ey - dy * ex; if (Math.abs(d) < 1e-9) continue; const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / d, u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / d; if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t); }
    ts.sort((x, y) => x - y); const at = t => [a[0] + dx * t, a[1] + dy * t], en = p => dentro(p, R), out = [];
    for (let i = 1; i < ts.length; i++) { if (ts[i] - ts[i - 1] < 1e-9 || !en(at((ts[i] + ts[i - 1]) / 2))) continue; const u = out[out.length - 1]; if (u && u[1] === ts[i - 1]) u[1] = ts[i]; else out.push([ts[i - 1], ts[i]]); } return out.map(([x, y]) => [at(x), at(y)]);
  }
  // un viewport 3D o una sección → grupo de líneas en la hoja, en mm de papel
  function lineasVP(h, v, modo, claseO) {
    const w = Object.assign({}, v.corte || v.vista3d, {modo, claseO}), v1 = Object.assign({}, v, v.corte ? {corte: w} : {vista3d: w}), R = recorteVP(v), g0 = geoVP(Object.assign({}, v, {giro: 0})), gir = v.giro ? M.girar(v.centro, v.giro) : null, cerr = r => r.concat([r[0]]), out = [];
    for (const o of calculaVP(v1)) {
      if (visClaseVP(v, o.clase || "l-0.05") === 2) continue; const b = Object.assign({}, o, (v.estilos || {})[o.clase]); delete b._gris; delete b._corte; if (o._gris || visClaseVP(v, o.clase || "l-0.05") === 1) b.pluma = [175, 175, 175];
      if (o.t === "linea") for (const [p, q] of recortaSeg(o.a, o.b, R)) out.push(Object.assign({}, b, {id: nid(), a: p, b: q}));
      else for (const P of window.PC.intersection([[cerr(o.v.map(p => [p[0], p[1]]))].concat((o.huecos || []).map(cerr))], [[cerr(R)]])) { const x = Object.assign({}, b, {id: nid(), v: P[0].slice(0, -1)}); delete x.huecos; if (P.length > 1) x.huecos = P.slice(1).map(r => r.slice(0, -1)); out.push(x); }
    }
    const pasa = o => { const x = DWG.aPapel(o, g0.S, v.escala); return gir ? transformar(x, gir) : x; };
    return {lineas: out.map(pasa), anot: (v.anotaciones || []).concat(ejesDeVP(v)).flatMap(o => ANOTX.includes(o.t) ? expandeAnot(o, v.escala) : [o]).map(pasa).concat(v.borde ? [{t: "polilinea", clase: v.borde, cerrada: true, relleno: null, v: geoVP(v).pol.map(p => p.slice())}] : [], v.rotulo ? rotuloVP(h, v).map(clon) : [])};
  }
  async function vpALineas(v) {
    const h = hojaAct(); if (!h || !(h.viewports || []).includes(v)) return; const w = v.corte || v.vista3d;
    const r = await pideLineas("Convert to Lines", '<label>Viewport<select name="que"><option value="copia">Keep it (lines beside it)</option><option value="cambia">Replace it with the lines</option></select></label>', w.modo || "oculta", w.claseO); if (!r) return;
    if (v.bloq && r.f.que === "cambia") { toast("It is locked"); return; }
    toast("Calculating…", 8000); await new Promise(x => setTimeout(x, 30)); const L = sinMias(() => lineasVP(h, v, r.modo, r.f.cl)); if (!L.lineas.length) { toast("No lines"); return; }
    marca(); const cambia = r.f.que === "cambia", g = {id: nid(), t: "grupo", clase: "None", objetos: L.lineas.concat(cambia ? L.anot : [])}; g.objetos.forEach(o => o.id = nid());
    if (cambia) h.viewports.splice(h.viewports.indexOf(v), 1); else { const c = geoVP(v).marco; const T = M.mover(c[1][0] - c[0][0] + 10, 0); g.objetos = g.objetos.map(o => transformar(o, T)); }
    h.objetos = h.objetos || []; h.objetos.push(g); selec.clear(); selec.add(g); cambiado(); pintaPaletas(); toast(L.lineas.length + " lines, grouped");
  }
  /* ---- STL binario a escala: triángulos de los sólidos (mm), ×f, apoyado en z = 0 y en la esquina 0,0 */
  function triangulos(lista) {
    const T = [];
    for (const o of lista) { let g; try { g = o._fina ? unir(o._fina.map(geoSolido)) : geoSolido(o); } catch (e) { console.error(e); continue; } const gg = g.index ? g.toNonIndexed() : g, P = gg.getAttribute("position"); for (let i = 0; i < P.count; i += 3) T.push([[P.getX(i), P.getY(i), P.getZ(i)], [P.getX(i + 1), P.getY(i + 1), P.getZ(i + 1)], [P.getX(i + 2), P.getY(i + 2), P.getZ(i + 2)]]); }
    return T;
  }
  function cajaTri(T) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const t of T) for (const v of t) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } return {lo, hi, tam: hi.map((h, k) => h - lo[k])}; }
  function stl(T, f, nombre) {
    const {lo} = cajaTri(T), buf = new ArrayBuffer(84 + 50 * T.length), dv = new DataView(buf);
    const cab = ("arrova dibujo · " + nombre).slice(0, 79); for (let i = 0; i < cab.length; i++) dv.setUint8(i, cab.charCodeAt(i) & 127);
    dv.setUint32(80, T.length, true); let o = 84;
    for (const t of T) {
      const q = t.map(v => [(v[0] - lo[0]) * f, (v[1] - lo[1]) * f, (v[2] - lo[2]) * f]);
      const u = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], w = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const L = Math.hypot(...n) || 1; n = n.map(x => x / L);
      for (const x of n) { dv.setFloat32(o, x, true); o += 4; }
      for (const v of q) for (const x of v) { dv.setFloat32(o, x, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return buf;
  }
  // para las pruebas: punto del modelo → pantalla, y las flechas
  const _pt = p => { const q = aPant(p), r = ren.domElement.getBoundingClientRect(); return [q[0] + r.left, q[1] + r.top]; }, _fl = k => { const f = vivo.children.find(x => x.userData.fl === k).userData; return [_pt(arr3(f.c.clone().lerp(f.z, 0.8))), _pt(arr3(f.z.clone().addScaledVector(f.d, 1000)))]; };
  return {paginaVista, encuadraPagina3, nombreVista: () => vistaAct, alMomento, encuadraVP, deVP, calculaVP, dirActual, hayVista: () => !!cam, DIRS: () => Object.keys(DIRS), _pt, _fl, triangulos, cajaTri, stl, solidosVisibles: () => solidosVisibles(), refresca, marcaSel, pon3: h => { pon3(h); }, geoSolido, aristas, lineasVistas, solidosDeCapa, calculaCuch, medidas, mallaSup, herr3: () => h3, _pp: (o, i, j) => { const q = deP([o, i, j]); return _pt([q[0], q[1], q[2] + dzA()]); }, abrir, cerrar, tam, vista2d, vpALineas, abierto: () => abiertoYa, booleana, planta, solidosDe};
})();
window.Tres = Tres;
$("bSalirAxo").onclick = () => Tres.cerrar();
$("selVista3d").onchange = e => { if (e.target.value === "Top/Plan") Tres.cerrar(); else Tres.abrir(e.target.value); };
$("bVista2d").onclick = () => Tres.vista2d();
