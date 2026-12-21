"use strict";
/* redibujo.js · «Rehacer en polilíneas»: redibuja un plano 2D hecho a líneas como lo dejaría un delineante.
   1. Limpia: quita duplicados y solapes, junta tramos alineados, suelda extremos casi coincidentes, alarga o recorta las
      líneas que se quedan cortas o se pasan de un cruce (con una tolerancia que depende de la escala).
   2. Monta el grafo plano de las líneas continuas y saca sus recintos cerrados.
   3. Lee el plano: los recintos estrechos dibujados con línea de corte (gruesa) son macizos de muro; los anchos rodeados de
      muro, estancias; el resto (mobiliario, aparatos, pilares…), objetos cerrados.
   4. Rehace: los macizos pasan a muros (con sus puertas y ventanas, y su composición si las líneas interiores dibujan
      revoco, yeso o trasdosado), los objetos a polilíneas cerradas y lo demás a polilíneas abiertas unidas en cadenas.
      Lo que no se puede resolver con seguridad no se inventa: se deja como estaba y se apunta en «dudas» con su sitio.
   Necesita nucleo.js, muros.js y materiales.js. */
const RED = (() => {
  const EPS = 1e-6;
  const tolDe = esc => Math.min(40, Math.max(5, 0.4 * (+esc || 50)));          // 1:50 → 20 mm, 1:100 → 40 mm
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1]], len = v => Math.hypot(v[0], v[1]);
  const cruz = (a, b) => a[0] * b[1] - a[1] * b[0], punto = (a, b) => a[0] * b[0] + a[1] * b[1];
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const LIGERAS = /mobil|furniture|sanitar|aparato|cocina|equip|text|cota|dimension|rotul|hatch|trama|aux|0\.03/i;

  /* ---------------------------------------------------------------- segmentos de partida */
  function continua(o) { const l = atrib(o).linea; return !l || l === "sin" || !guionesDe(l); }
  function grosor(o) { return +atrib(o).lw || 0.05; }
  function segmentosDe(objs) {
    const S = [], otros = [], fuera = [];
    const mete = (o, a, b) => { if (dist(a, b) > 0.5) S.push({a: [a[0], a[1]], b: [b[0], b[1]], o, lw: grosor(o), cont: continua(o), clase: o.clase || ""}); };
    const rec = o => {
      if (o.bloq || o.estudio) { fuera.push(o); return; }
      if (o.t === "grupo") { o.objetos.forEach(rec); return; }
      if (o.t === "linea") { mete(o, o.a, o.b); return; }
      if (o.t === "rect" || (o.t === "polilinea" && o.v && o.v.length > 1)) {
        const P = o.t === "rect" ? esquinasRect(o) : poliAprox(o); if (!P || P.length < 2) { fuera.push(o); return; }
        for (let i = 0; i + 1 < P.length; i++) mete(o, P[i], P[i + 1]);
        if (o.t === "rect" || o.cerrada) mete(o, P[P.length - 1], P[0]);
        return;
      }
      if (o.t === "arco") { otros.push(o); return; }
      fuera.push(o);                                                     // textos, cotas, símbolos, círculos, muros…: no se tocan
    };
    objs.forEach(rec);
    return {S, otros, fuera};
  }

  /* ---------------------------------------------------------------- rejilla espacial */
  function rejilla(S, celda) {
    const M = new Map(), k = (i, j) => i + "," + j;
    S.forEach((s, n) => {
      const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / celda), x1 = Math.floor(Math.max(s.a[0], s.b[0]) / celda);
      const y0 = Math.floor(Math.min(s.a[1], s.b[1]) / celda), y1 = Math.floor(Math.max(s.a[1], s.b[1]) / celda);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) { (M.get("*") || M.set("*", []).get("*")).push(n); return; }
      for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const c = k(i, j); (M.get(c) || M.set(c, []).get(c)).push(n); }
    });
    return {
      cerca(p, r) {
        const out = new Set(M.get("*") || []);
        for (let i = Math.floor((p[0] - r) / celda); i <= Math.floor((p[0] + r) / celda); i++)
          for (let j = Math.floor((p[1] - r) / celda); j <= Math.floor((p[1] + r) / celda); j++) for (const n of M.get(k(i, j)) || []) out.add(n);
        return [...out];
      },
      pares() { const vistos = new Set(), out = []; for (const l of M.values()) for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) { const a = Math.min(l[x], l[y]), b = Math.max(l[x], l[y]), c = a * 1e7 + b; if (!vistos.has(c)) { vistos.add(c); out.push([a, b]); } } return out; }
    };
  }

  /* ---------------------------------------------------------------- 1. limpieza */
  function juntaAlineados(S, tol) {
    // tramos sobre la misma recta (ángulo y desvío < 0,5 mm): solapes, duplicados y cortes pequeños se funden en uno
    // agrupación por cercanía (no por casillas redondeadas: dos líneas a 0,2 mm pueden caer en casillas distintas y quedarse
    // las dos, casi superpuestas, dejando recintos de una décima y extremos colgando)
    const grupos = new Map(), out = [], conAng = [];
    for (const s of S) {
      let u = sub(s.b, s.a); const L = len(u); u = [u[0] / L, u[1] / L];
      if (u[0] < -EPS || (Math.abs(u[0]) < EPS && u[1] < 0)) { u = [-u[0], -u[1]]; [s.a, s.b] = [s.b, s.a]; }
      conAng.push({s, ang: Math.atan2(u[1], u[0]), tipo: s.cont + "|" + (s.cont ? "" : s.o.linea)});       // [-π/2, π/2]
    }
    conAng.sort((x, y) => x.ang - y.ang);
    const porAng = []; for (const x of conAng) { const g = porAng[porAng.length - 1]; if (g && x.ang - g[g.length - 1].ang < 2e-4) g.push(x); else porAng.push([x]); }
    if (porAng.length > 1 && porAng[0][0].ang + Math.PI - porAng[porAng.length - 1].slice(-1)[0].ang < 2e-4) {   // casi vertical: -π/2 y π/2 son la misma recta
      const ult = porAng.pop(); for (const x of ult) { [x.s.a, x.s.b] = [x.s.b, x.s.a]; x.ang -= Math.PI; } porAng[0] = ult.concat(porAng[0]);
    }
    let gid = 0;
    for (const ga of porAng) {
      const am = ga.reduce((t, x) => t + x.ang, 0) / ga.length, u = [Math.cos(am), Math.sin(am)], n = [-u[1], u[0]];
      const porTipo = new Map(); for (const x of ga) (porTipo.get(x.tipo) || porTipo.set(x.tipo, []).get(x.tipo)).push(x);
      for (const lt of porTipo.values()) {
        const L = lt.map(x => ({s: x.s, off: (punto(x.s.a, n) + punto(x.s.b, n)) / 2})).sort((x, y) => x.off - y.off);
        let g = null, prev = null;
        for (const x of L) { if (!g || x.off - prev > 0.5) { g = {u, n, l: []}; grupos.set(gid++, g); } g.l.push(x.s); prev = x.off; }
      }
    }
    for (const g of grupos.values()) {
      const iv = g.l.map(s => ({t0: punto(s.a, g.u), t1: punto(s.b, g.u), s})).sort((x, y) => x.t0 - y.t0);
      let cur = null;
      const fu = s => new Set(s.fuentes || [s.o]);                     // objetos originales de un tramo (también tras fundirlo antes)
      const igual = (p, q) => p.lw === q.lw && p.clase === q.clase && p.o.linea === q.o.linea;
      for (const x of iv) {
        if (cur && !igual(cur.s, x.s)) {
          // distinta línea (p. ej. la hoja de una puerta sobre la cara del tabique): no se funden; lo que se solapa se queda con la
          // más gruesa, y lo que sigue, con la suya
          if (x.t0 < cur.t1 - 0.5) {
            if (x.s.lw > cur.s.lw) { const resto = cur.t1 > x.t1 ? {t0: x.t1, t1: cur.t1, s: cur.s, fuentes: fu(cur.s)} : null; cur.t1 = x.t0; if (cur.t1 - cur.t0 > 0.5) out.push(cur); cur = {t0: x.t0, t1: x.t1, s: x.s, fuentes: fu(x.s)}; if (resto) { out.push(cur); cur = resto; } continue; }
            if (x.t1 <= cur.t1) continue;
            x.t0 = cur.t1;
          }
          out.push(cur); cur = {t0: x.t0, t1: x.t1, s: x.s, fuentes: fu(x.s)}; continue;
        }
        // se funde si se solapa o el corte es pequeño (no en las líneas de corte de los muros: un hueco de 3 cm puede ser una junta)
        if (cur && x.t0 <= cur.t1 + (x.s.lw >= 0.1 ? 0.5 : tol * 0.5)) { if (x.t1 > cur.t1) cur.t1 = x.t1; for (const f of fu(x.s)) cur.fuentes.add(f); continue; }
        if (cur) out.push(cur);
        cur = {t0: x.t0, t1: x.t1, s: x.s, fuentes: fu(x.s)};
      }
      if (cur) out.push(cur);
      for (const c of out.splice(0)) {
        if (g.off === undefined) { let w = 0, o = 0; for (const x of g.l) { const L = dist(x.a, x.b); w += L; o += L * (punto(x.a, g.n) + punto(x.b, g.n)) / 2; } g.off = o / w; }
        const off = g.off, P = t => [g.u[0] * t + g.n[0] * off, g.u[1] * t + g.n[1] * off];
        S.push && 0;
        c.r = Object.assign({}, c.s, {a: P(c.t0), b: P(c.t1), fuentes: c.fuentes});
        g.res = (g.res || []).concat([c.r]);
      }
    }
    return [...grupos.values()].flatMap(g => g.res || []);
  }
  function grados(S, r) {
    const R = rejilla(S, Math.max(r * 8, 200)), deg = S.map(() => [0, 0]);
    S.forEach((s, i) => {
      for (const [k, P] of [[0, s.a], [1, s.b]]) for (const j of R.cerca(P, r)) {
        if (j === i) continue; const x = S[j];
        if (dist(P, x.a) < r || dist(P, x.b) < r || distSeg(P, x.a, x.b) < r) deg[i][k]++;
      }
    });
    return deg;
  }
  const distSeg = (p, a, b) => { const v = sub(b, a), L2 = punto(v, v); if (L2 < EPS) return dist(p, a); const t = Math.max(0, Math.min(1, punto(sub(p, a), v) / L2)); return dist(p, lerp(a, b, t)); };
  function cruceSegs(a, b, c, d, holgura) {           // cruce de las rectas ab y cd, con sus parámetros
    const r = sub(b, a), s = sub(d, c), den = cruz(r, s); if (Math.abs(den) < EPS) return null;
    const t = cruz(sub(c, a), s) / den, u = cruz(sub(c, a), r) / den, La = len(r), Lc = len(s), h = holgura || 0;
    if (u < -h / Lc || u > 1 + h / Lc) return null;
    return {p: [a[0] + r[0] * t, a[1] + r[1] * t], t, u, La, Lc};
  }
  // extremos sueltos: se alargan o recortan hasta el cruce más cercano (dentro de la tolerancia), o se llevan a la línea de al lado
  function cierraExtremos(S, tol, dudas) {
    let cambios = 0;
    for (let pasada = 0; pasada < 3; pasada++) {
      // un extremo a menos de 1 mm de otra línea ya está unido (al fundir tramos la recta común se mueve unas décimas);
      // el ajuste fino lo hace partir() al cortar en los cruces
      const deg = grados(S, 1), R = rejilla(S, Math.max(tol * 8, 200));
      let n = 0;
      S.forEach((s, i) => {
        if (!s.cont) return;
        for (const k of [0, 1]) {
          if (deg[i][k]) continue;
          const P = k ? s.b : s.a, Q = k ? s.a : s.b, L = dist(P, Q); if (L < EPS) continue;
          let mejor = null;
          for (const j of R.cerca(P, tol * 1.5)) {
            if (j === i || !S[j].cont) continue; const x = S[j];
            const c = cruceSegs(Q, P, x.a, x.b, 0); if (!c) continue;
            const d = (c.t - 1) * L;                                     // >0: hay que alargar; <0: recortar lo que se pasa
            if (d > tol || d < -tol || c.t < 0.2) continue;
            if (!mejor || Math.abs(d) < Math.abs(mejor.d)) mejor = {d, p: c.p};
          }
          if (!mejor) {                                                   // a la línea de al lado (T), en perpendicular
            for (const j of R.cerca(P, tol)) {
              if (j === i || !S[j].cont) continue; const x = S[j], v = sub(x.b, x.a), L2 = punto(v, v); if (L2 < EPS) continue;
              const t = punto(sub(P, x.a), v) / L2; if (t < 0 || t > 1) continue;
              const pr = lerp(x.a, x.b, t), d = dist(P, pr); if (d > tol) continue;
              if (!mejor || d < Math.abs(mejor.d)) mejor = {d, p: pr};
            }
          }
          if (!mejor) {                                                   // a otro extremo suelto cerca
            for (const j of R.cerca(P, tol)) {
              if (j === i || !S[j].cont) continue; const x = S[j];
              for (const [kk, E] of [[0, x.a], [1, x.b]]) { if (deg[j][kk]) continue; const d = dist(P, E); if (d > tol || d < EPS) continue; if (!mejor || d < Math.abs(mejor.d)) mejor = {d, p: E.slice()}; }
            }
          }
          if (mejor && Math.abs(mejor.d) > 1e-3) { if (k) s.b = mejor.p; else s.a = mejor.p; n++; }
          else if (!mejor && s.lw >= 0.1) {                              // línea de corte que no llega a nada: ¿hueco a 1-3 tolerancias?
            for (const j of R.cerca(P, tol * 3)) { if (j === i || !S[j].cont || S[j].lw < 0.1) continue; if (distSeg(P, S[j].a, S[j].b) < tol * 3) { dudas.push({p: P.slice(), t: "línea de corte que no cierra (queda a " + Math.round(distSeg(P, S[j].a, S[j].b)) + " mm)"}); break; } }
          }
        }
      });
      cambios += n; if (!n) break;
    }
    return cambios;
  }

  // un tramo que queda entero bajo otra línea (a menos de r) es un duplicado casi exacto: se queda la más gruesa (o la más larga)
  function absorbe(S, r) {
    const R = rejilla(S, 500), fuera = new Set();
    S.forEach((s, i) => {
      if (!s.cont) return;
      for (const j of R.cerca(lerp(s.a, s.b, 0.5), dist(s.a, s.b) / 2 + r)) {
        if (j === i || fuera.has(j)) continue; const x = S[j]; if (!x.cont) continue;
        if (distSeg(s.a, x.a, x.b) > r || distSeg(s.b, x.a, x.b) > r) continue;
        if (x.lw < s.lw || (x.lw === s.lw && dist(x.a, x.b) < dist(s.a, s.b))) continue;
        fuera.add(i); if (x.fuentes && s.fuentes) for (const f of s.fuentes) x.fuentes.add(f); break;
      }
    });
    return S.filter((_, i) => !fuera.has(i));
  }
  // extremos a menos de r (1 mm) entre sí se sueldan en uno: el propio autor deja vértices a décimas de milímetro
  function suelda(S, r) {
    const P = []; S.forEach(s => { P.push([s, "a"], [s, "b"]); });
    const celda = new Map(), k = p => Math.floor(p[0] / r) + "," + Math.floor(p[1] / r);
    const padre = P.map((_, i) => i), raiz = i => padre[i] === i ? i : (padre[i] = raiz(padre[i]));
    P.forEach(([s, e], i) => { const p = s[e], cx = Math.floor(p[0] / r), cy = Math.floor(p[1] / r);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of celda.get((cx + dx) + "," + (cy + dy)) || []) { const q = P[j][0][P[j][1]]; if (dist(p, q) < r) padre[raiz(i)] = raiz(j); }
      const kk = k(p); (celda.get(kk) || celda.set(kk, []).get(kk)).push(i); });
    const grupos = new Map(); P.forEach((_, i) => { const g = raiz(i); (grupos.get(g) || grupos.set(g, []).get(g)).push(i); });
    for (const g of grupos.values()) { if (g.length < 2) continue; let x = 0, y = 0; for (const i of g) { const p = P[i][0][P[i][1]]; x += p[0]; y += p[1]; } x /= g.length; y /= g.length; for (const i of g) P[i][0][P[i][1]] = [x, y]; }
    return S.filter(s => dist(s.a, s.b) > 0.05);
  }

  /* ---------------------------------------------------------------- 2. grafo plano y recintos */
  function partir(S) {
    const R = rejilla(S, 500), cortes = S.map(() => [0, 1]);
    for (const [i, j] of R.pares()) {
      const s = S[i], x = S[j]; if (!s.cont || !x.cont) continue;
      // holgura de 1 mm: al fundir tramos alineados la recta común puede moverse unas décimas y dejar un extremo en T a punto
      // de tocar; ese extremo se lleva al cruce (si no, la línea queda colgando y el recinto no se cierra)
      const c = cruceSegs(s.a, s.b, x.a, x.b, 1); if (!c) continue;
      if (c.t < -1 / c.La || c.t > 1 + 1 / c.La) continue;
      cortes[i].push(c.t); cortes[j].push(c.u);
      // solapes colineales ya están fundidos; los extremos que tocan el interior también cortan
    }
    const out = [];
    S.forEach((s, i) => {
      if (!s.cont) return;
      let ts = [...new Set(cortes[i].map(t => Math.round(t * 1e9) / 1e9))].sort((x, y) => x - y);
      if (ts[0] < 0) ts = ts.filter(t => t !== 0); if (ts[ts.length - 1] > 1) ts = ts.filter(t => t !== 1);   // extremo llevado al cruce
      ts = ts.filter((t, k) => !k || (t - ts[k - 1]) * dist(s.a, s.b) > 0.05);
      for (let k = 0; k + 1 < ts.length; k++) { const a = lerp(s.a, s.b, ts[k]), b = lerp(s.a, s.b, ts[k + 1]); if (dist(a, b) > 0.05) out.push({a, b, s}); }
    });
    return out;
  }
  function grafo(E) {
    const nodos = new Map(), clave = p => Math.round(p[0] * 20) + "," + Math.round(p[1] * 20);     // 0,05 mm
    const nodo = p => { const k = clave(p); if (!nodos.has(k)) nodos.set(k, {p: [p[0], p[1]], h: []}); return nodos.get(k); };
    const aristas = [];
    for (const e of E) {
      const A = nodo(e.a), B = nodo(e.b); if (A === B) continue;
      if (A.h.some(h => h.hacia === B)) continue;                         // arista repetida
      const h1 = {desde: A, hacia: B, e}, h2 = {desde: B, hacia: A, e}; h1.par = h2; h2.par = h1;
      A.h.push(h1); B.h.push(h2); aristas.push(h1);
    }
    // podar ramas sueltas (árboles colgando): no cierran nada y ensucian los recintos; se apartan como líneas sueltas
    const sueltas = [];
    let cambio = true;
    while (cambio) {
      cambio = false;
      for (const n of nodos.values()) if (n.h.length === 1) {
        const h = n.h[0]; sueltas.push(h.e); n.h = []; h.hacia.h = h.hacia.h.filter(x => x !== h.par); h.quitada = h.par.quitada = true; cambio = true;
      }
    }
    for (const n of nodos.values()) n.h.sort((x, y) => Math.atan2(x.hacia.p[1] - n.p[1], x.hacia.p[0] - n.p[0]) - Math.atan2(y.hacia.p[1] - n.p[1], y.hacia.p[0] - n.p[0]));
    // ciclos: al llegar a un nodo, se sale por la arista siguiente en sentido horario a la de vuelta (cara a la izquierda)
    const ciclos = [];
    for (const n of nodos.values()) for (const h0 of n.h) {
      if (h0.visto) continue;
      const c = []; let h = h0, guard = 0;
      while (!h.visto && guard++ < 200000) {
        h.visto = true; c.push(h);
        const m = h.hacia, i = m.h.indexOf(h.par); h = m.h[(i - 1 + m.h.length) % m.h.length];
      }
      if (c.length > 2) ciclos.push(c);
    }
    return {nodos, ciclos, sueltas, aristas: aristas.filter(h => !h.quitada)};
  }
  const areaC = pts => { let s = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
  function dentro(p, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function recintos(G) {
    const caras = [], agujeros = [];
    for (const c of G.ciclos) {
      const pts = c.map(h => h.desde.p), A = areaC(pts);
      (A > 1e-3 ? caras : agujeros).push({c, pts, A: Math.abs(A)});
    }
    // cada contorno en sentido horario (agujero de una cara o borde exterior de un trozo) va a la cara más pequeña que lo contiene
    caras.sort((x, y) => x.A - y.A);
    for (const a of agujeros) {
      const p = a.pts.reduce((m, q) => q[0] < m[0] ? q : m, a.pts[0]), test = [p[0] - 1e-3, p[1] + 1e-4];
      const f = caras.find(f => f.A > a.A - 1e-6 && dentro(test, f.pts) && !a.c.some(h => f.c.includes(h.par) && false));
      if (f) (f.huecos = f.huecos || []).push(a); else a.exterior = true;
    }
    for (const f of caras) {
      const hs = f.huecos || [], A = f.A - hs.reduce((s, h) => s + h.A, 0);
      const P = [f].concat(hs).reduce((s, x) => s + x.c.reduce((t, h) => t + dist(h.desde.p, h.hacia.p), 0), 0);
      f.Aneta = A; f.P = P; f.ancho = 2 * A / P;
      let pes = 0, lig = 0, tot = 0;
      for (const h of f.c.concat(hs.flatMap(x => x.c))) { const L = dist(h.desde.p, h.hacia.p), s = h.e.s; tot += L; if (s.lw >= 0.1 && !LIGERAS.test(s.clase)) pes += L; if (LIGERAS.test(s.clase)) lig += L; }
      f.pesada = tot ? pes / tot : 0; f.ligera = tot ? lig / tot : 0;
    }
    return {caras, exteriores: agujeros.filter(a => a.exterior)};
  }

  /* ---------------------------------------------------------------- dibujos de la capa: plantas y lo demás */
  // una capa puede tener varios dibujos (plantas, secciones, alzados, detalles), separados por blanco. Solo en las plantas se
  // leen muros: en una sección, un forjado o una viga cortados parecen muros y no lo son. Una planta se reconoce por lo que
  // solo sale en planta: puertas con su barrido, mobiliario, aparatos sanitarios, círculos de giro o muros ya hechos.
  function dibujos(objs) {
    const cajas = [], hueco = 1500;
    const rec = o => { const b = cajaObj(o); if (b && isFinite(b[0]) && b[2] - b[0] < 80000 && b[3] - b[1] < 80000) cajas.push({o, b}); };
    objs.forEach(rec);
    const padre = cajas.map((_, i) => i), raiz = i => padre[i] === i ? i : (padre[i] = raiz(padre[i]));
    const C = 5000, celdas = new Map();
    cajas.forEach((x, i) => { for (let cx = Math.floor((x.b[0] - hueco) / C); cx <= Math.floor((x.b[2] + hueco) / C); cx++) for (let cy = Math.floor((x.b[1] - hueco) / C); cy <= Math.floor((x.b[3] + hueco) / C); cy++) { const k = cx + "," + cy; (celdas.get(k) || celdas.set(k, []).get(k)).push(i); } });
    for (const l of celdas.values()) for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) { const A = cajas[l[a]].b, B = cajas[l[b]].b; if (A[0] - hueco <= B[2] && B[0] - hueco <= A[2] && A[1] - hueco <= B[3] && B[1] - hueco <= A[3]) padre[raiz(l[a])] = raiz(l[b]); }
    const g = new Map(); cajas.forEach((x, i) => { const r = raiz(i); (g.get(r) || g.set(r, []).get(r)).push(x); });
    const dePlanta = o => o.t === "muro" || /mobil|furniture|sanitar|habitab|aparato/i.test(o.clase || "") || (o.t === "arco" && ((+o.barrido >= 359) || (Math.abs(+o.barrido - 90) < 15 && o.r >= 500 && o.r <= 1300)));
    return [...g.values()].map(xs => ({caja: xs.reduce((m, x) => [Math.min(m[0], x.b[0]), Math.min(m[1], x.b[1]), Math.max(m[2], x.b[2]), Math.max(m[3], x.b[3])], [Infinity, Infinity, -Infinity, -Infinity]), planta: xs.some(x => dePlanta(x.o))}));
  }

  /* ---------------------------------------------------------------- 3. lectura del plano */
  // polígonos cerrados que el autor ya dibujó como masa de muro: estrechos (como un muro) y largos, de línea continua y no
  // de mobiliario. Es la pista más fiable: en los planos a 1:100 los muros suelen ir a línea fina, pero en polilínea cerrada.
  function poligonosMuro(objs, op) {
    const emax = op.emax || 800, emin = op.emin || 50, out = [];
    const rec = o => {
      if (o.bloq || o.estudio) return;
      if (o.t === "grupo") { o.objetos.forEach(rec); return; }
      if (!(o.t === "polilinea" && o.cerrada) || LIGERAS.test(o.clase || "") || !continua(o)) return;
      const P = poliAprox(o); if (!P || P.length < 4) return;
      const A = Math.abs(areaC(P)); let L = 0; for (let i = 0; i < P.length; i++) L += dist(P[i], P[(i + 1) % P.length]);
      const ancho = 2 * A / L;
      if (ancho >= emin * 0.8 && ancho <= emax * 0.6 && L >= 2500 && L / 2 >= 6 * ancho) out.push(P);
    };
    objs.forEach(rec);
    return out;
  }
  // un punto que cae dentro de la cara (junto a su arista más larga, hacia dentro)
  function puntoDentro(f) {
    let b = null, Lb = -1; for (const h of f.c) { const L = dist(h.desde.p, h.hacia.p); if (L > Lb) { Lb = L; b = h; } }
    const u = sub(b.hacia.p, b.desde.p), L = len(u), n = [-u[1] / L, u[0] / L], d = Math.min(5, Math.max(0.5, f.ancho / 4));
    const m = lerp(b.desde.p, b.hacia.p, 0.5); return [m[0] + n[0] * d, m[1] + n[1] * d];
  }
  function clasifica(R, op, polMuro) {
    const emax = op.emax || 800;
    // caras dentro de un polígono de muro del autor: macizo seguro (no se agrupan con peldaños ni muebles que las toquen)
    const delAutor = new Set();
    if (polMuro && polMuro.length) for (const f of R.caras) { if (f.ancho > emax * 0.6) continue; const p = puntoDentro(f); if (polMuro.some(P => dentro(p, P))) delAutor.add(f); }
    // candidatas a macizo: caras estrechas que no son mobiliario; se agrupan las contiguas (un muro con sus acabados son varias
    // franjas) y el grupo es macizo si su contorno exterior está dibujado con línea de corte (gruesa) en su mayor parte
    let cand = R.caras.filter(f => !delAutor.has(f) && f.ancho <= emax * 0.6 && f.ligera < 0.3), de = new Map();
    // una franja estrecha cuyo borde libre (el que no toca otra franja) es línea fina no es muro: vidrio, alféizar, peldaño…
    const bordes = f => f.c.concat((f.huecos || []).flatMap(x => x.c));
    const enCand = new Set(cand.flatMap(bordes));
    // (en los planos de arrova a 1:100 los muros van a línea fina: la franja de vidrio se distingue porque no llega a 40 mm)
    cand = cand.filter(f => { let p = 0, t = 0; for (const h of bordes(f)) { if (enCand.has(h.par)) continue; const L = dist(h.desde.p, h.hacia.p); t += L; if (h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase)) p += L; } return t > 0 && (p / t >= 0.5 || f.ancho >= 40); });
    cand.forEach((f, i) => { f.i = i; for (const h of bordes(f)) de.set(h, f); });
    const padre = cand.map((_, i) => i), raiz = i => padre[i] === i ? i : (padre[i] = raiz(padre[i]));
    for (const f of cand) for (const h of f.c.concat((f.huecos || []).flatMap(x => x.c))) { const g = de.get(h.par); if (g) padre[raiz(f.i)] = raiz(g.i); }
    const grupos = new Map(); cand.forEach(f => { const r = raiz(f.i); (grupos.get(r) || grupos.set(r, []).get(r)).push(f); });
    for (const f of R.caras) { f.tipo = delAutor.has(f) ? "macizo" : "objeto"; f.por = delAutor.has(f) ? "autor" : ""; }
    // cara a la que da cada arista (para saber si un grupo separa estancias)
    const caraDe = new Map(); for (const f of R.caras) for (const h of bordes(f)) caraDe.set(h, f);
    for (const g of grupos.values()) {
      const ids = new Set(g); let pes = 0, tot = 0, separa = 0;
      for (const f of g) for (const h of bordes(f)) {
        if (ids.has(de.get(h.par))) continue; const L = dist(h.desde.p, h.hacia.p); tot += L;
        if (h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase)) pes += L;
        const otra = caraDe.get(h.par); if (!otra || otra.ancho > emax * 0.6) separa += L;      // da al exterior o a una estancia
      }
      if (!tot) continue;
      const A = g.reduce((x, f) => x + f.Aneta, 0), ancho = 2 * A / tot, largo = tot / 2;
      // escalera, estantería, celosía: piezas iguales en fila (no es un muro aunque sea estrecho)
      const areas = g.map(f => f.Aneta).sort((a, b) => a - b), med = areas[Math.floor(areas.length / 2)];
      const repetido = g.length >= 3 && areas.filter(a => Math.abs(a - med) < med * 0.12).length >= Math.max(3, g.length * 0.6);
      const dibujadoComoMuro = pes / tot >= 0.6;                                              // línea de corte gruesa
      // una ventana en planta es una franja partida a lo largo (marco, vidrios: tiras finas); un muro, aunque lleve capas o el
      // símbolo del aislante cada poco, tiene la mayor parte de su masa en piezas casi tan anchas como él
      const anchoCaras = g.reduce((x, f) => x + f.ancho * f.Aneta, 0) / Math.max(1, A);
      // (y si el autor dibuja sus muros como polígonos cerrados, una franja que no lo es no se toma por muro)
      const pareceMuro = !(polMuro && polMuro.length) && anchoCaras >= 0.6 * ancho && !repetido && A >= 0.12e6 && largo >= 4 * ancho && ancho >= (op.emin || 50) * 0.8 && separa / tot >= 0.6;
      if (dibujadoComoMuro || pareceMuro) for (const f of g) { f.tipo = "macizo"; f.por = dibujadoComoMuro ? "grueso" : "forma"; }
    }
    // banda fina (≤ 100 mm) entre un macizo y una línea de corte gruesa (la del solar o la del vecino): es una hoja más del
    // muro (aislamiento, junta, trasdosado del vecino) y va con él
    {
      const esM = new Set(R.caras.filter(f => f.tipo === "macizo"));
      for (const f of R.caras) {
        if (f.tipo === "macizo" || f.ancho < 15 || f.ancho > 100 || f.Aneta < 0.05e6) continue;
        let tot = 0, m = 0, g = 0;
        for (const h of bordes(f)) { const L = dist(h.desde.p, h.hacia.p); tot += L; if (esM.has(caraDe.get(h.par))) m += L; else if (h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase)) g += L; }
        if (tot && m / tot >= 0.35 && g / tot >= 0.35) { f.tipo = "macizo"; f.por = "banda"; }
      }
    }
    // estancias: caras anchas cuyo borde es macizo en su mayor parte
    const deMacizo = new Set(); for (const f of R.caras) if (f.tipo === "macizo") for (const h of f.c.concat((f.huecos || []).flatMap(x => x.c))) deMacizo.add(h);
    for (const f of R.caras) if (f.tipo === "objeto" && f.ancho > emax * 0.6) {
      let m = 0, t = 0; for (const h of f.c.concat((f.huecos || []).flatMap(x => x.c))) { const L = dist(h.desde.p, h.hacia.p); t += L; if (deMacizo.has(h.par)) m += L; }
      if (t && m / t > 0.5) f.tipo = "estancia";
    }
  }
  // macizos contiguos (separados solo por líneas interiores: acabados, trasdosados, piezas) se funden en uno
  function macizos(R) {
    const M = R.caras.filter(f => f.tipo === "macizo"), de = new Map(); M.forEach((f, i) => { f.i = i; for (const h of f.c.concat((f.huecos || []).flatMap(x => x.c))) de.set(h, f); });
    const padre = M.map((_, i) => i), raiz = i => padre[i] === i ? i : (padre[i] = raiz(padre[i]));
    const interiores = [];
    for (const f of M) for (const h of f.c.concat((f.huecos || []).flatMap(x => x.c))) { const g = de.get(h.par); if (g && g !== f) { padre[raiz(f.i)] = raiz(g.i); if (h.desde.p[0] < h.hacia.p[0] || (h.desde.p[0] === h.hacia.p[0] && h.desde.p[1] < h.hacia.p[1])) interiores.push(h); } }
    const grupos = new Map(); M.forEach(f => { const r = raiz(f.i); (grupos.get(r) || grupos.set(r, []).get(r)).push(f); });
    const out = [];
    for (const caras of grupos.values()) {
      let poli;
      try { poli = window.PC.union(...caras.map(f => [f.pts.concat([f.pts[0]])].concat((f.huecos || []).map(h => h.pts.slice().reverse().concat([h.pts[h.pts.length - 1]]))))); } catch (e) { continue; }
      const ids = new Set(caras);
      out.push({caras, poli, interiores: interiores.filter(h => ids.has(de.get(h))), aristas: caras.flatMap(f => f.c.concat((f.huecos || []).flatMap(x => x.c)))});
    }
    return out;
  }

  /* ---------------------------------------------------------------- 4. muros y composición */
  function anillosMacizo(m) {
    const out = [];
    for (const pol of m.poli) pol.forEach((r, k) => { let A = r.slice(0, -1); const s = areaC(A); if ((k === 0) !== (s > 0)) A = A.reverse(); out.push(A); });
    return out;                                                         // contorno antihorario y huecos horarios: el macizo a la izquierda
  }
  function murosDeMacizos(Ms, otros, clase) {
    const objs = [];
    for (const m of Ms) for (const A of anillosMacizo(m)) objs.push({t: "polilinea", cerrada: true, v: A, clase, _orientado: true, _macizo: m});
    const r = murosDesdeDibujo(objs, otros, {saltoMax: 350});
    r.muros = r.muros.filter(w => dist(w.a, w.b) > Math.max(20, (+w.e || 0) * 0.5));
    return r;
  }
  // pilar: macizo de un solo contorno, compacto y pequeño (no es un muro aunque tenga caras enfrentadas)
  function esPilar(m) {
    if (m.poli.length !== 1 || m.poli[0].length !== 1) return false;
    const A = m.poli[0][0].slice(0, -1), c = cajaPts(A), w = c[2] - c[0], h = c[3] - c[1];
    return Math.max(w, h) <= 1000 && Math.max(w, h) / Math.max(1, Math.min(w, h)) < 2.5 && Math.abs(areaC(A)) > 0.6 * w * h;
  }
  // dar la vuelta a un muro (para que su composición coincida con un tipo): extremos, huecos y sentido de las puertas
  function volteaMuro(w) {
    const L = dist(w.a, w.b); [w.a, w.b] = [w.b, w.a];
    for (const ab of w.aberturas || []) { ab.pos = Math.round((L - ab.pos) * 1000) / 1000; if (ab.tipo === "puerta") { ab.abre = -(ab.abre || 1); ab.bisagra = ab.bisagra === "b" ? "a" : "b"; } }
    if (w.alin === "izq") w.alin = "der"; else if (w.alin === "der") w.alin = "izq";
  }
  // capas de un muro a partir de las líneas interiores de su macizo paralelas al eje (revoco, yeso, trasdosados…)
  function composicion(w, m, exterior) {
    const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w), offs = [], usadas = [];
    for (const h of m.interiores) {
      const v = sub(h.hacia.p, h.desde.p), Lh = len(v); if (Lh < Math.min(300, L * 0.3)) continue;
      if (Math.abs(cruz(u, [v[0] / Lh, v[1] / Lh])) > 0.02) continue;
      const o = punto(sub(h.desde.p, w.a), n), t0 = punto(sub(h.desde.p, w.a), u), t1 = punto(sub(h.hacia.p, w.a), u);
      if (o >= oL - 0.5 || o <= oR + 0.5 || Math.max(t0, t1) < 0 || Math.min(t0, t1) > L) continue;
      if (!offs.some(x => Math.abs(x - o) < 1)) offs.push(o);
      usadas.push(h);
    }
    if (!offs.length) {
      // sin líneas interiores: si el espesor es el de un tipo de la biblioteca acorde con su sitio (fachada / interior), ese tipo
      const ext0 = exterior(w), e0 = +w.e || 0, cara = c => c.m;
      const cand = MAT.muros.filter(x => Math.abs(espesorCapas(x.capas) - e0) <= 1.5 && !/zócalo|baño|aseo|patio|medianera|trasdosado|dos caras/i.test(x.n));
      const vale = (x, l) => { const a = cara(l[0]), b = cara(l[l.length - 1]); return ext0 === "izq" ? a === "revoco" && b === "yeso" : ext0 === "der" ? a === "yeso" && b === "revoco" : a === "yeso" && b === "yeso"; };
      const enCara = h => { const v = sub(h.hacia.p, h.desde.p), Lh = len(v); if (Lh < 0.5 || Math.abs(cruz(u, [v[0] / Lh, v[1] / Lh])) > 0.02) return false; const o = punto(sub(h.desde.p, w.a), n), t0 = punto(sub(h.desde.p, w.a), u), t1 = punto(sub(h.hacia.p, w.a), u); return Math.max(t0, t1) > -e0 && Math.min(t0, t1) < L + e0 && (Math.abs(o - oL) < 1 || Math.abs(o - oR) < 1); };
      const usadasC = m.interiores.filter(enCara);
      const t = cand.find(x => vale(x, x.capas)); if (t) return {comp: t.n, deducida: true, usadas: usadasC};
      const tv = cand.find(x => vale(x, x.capas.slice().reverse())); if (tv) return {comp: tv.n, deducida: true, voltear: true, usadas: usadasC};
      return null;
    }
    const cortes = [oL].concat(offs.sort((a, b) => b - a), [oR]), capas = [];
    for (let i = 0; i + 1 < cortes.length; i++) capas.push({e: Math.round((cortes[i] - cortes[i + 1]) * 10) / 10});
    // materiales: lo fino (≤ 30 mm) en una cara es revoco por fuera y yeso por dentro; la hoja principal, Ytong (lo de arrova);
    // entre dos hojas, la franja ancha es cámara; si una hoja es de ≤ 100 mm junto a una cámara, trasdosado de Ytong 70
    const ext = exterior(w);                                            // "izq" | "der" | null
    const imax = capas.reduce((m, c, i) => c.e > capas[m].e ? i : m, 0);
    capas.forEach((c, i) => {
      if (c.e <= 30.5) c.m = (i === 0 && ext === "izq") || (i === capas.length - 1 && ext === "der") ? "revoco" : (i === 0 || i === capas.length - 1 ? "yeso" : "cola");
      else c.m = "ytong";
    });
    const gruesas = capas.map((c, i) => [c, i]).filter(([c]) => c.e > 30.5);
    if (gruesas.length >= 3) { const [c] = gruesas.reduce((a, b) => (b[1] !== imax && (a[1] === imax || b[0].e > a[0].e)) ? b : a, gruesas[0]); c.m = "camara"; }
    // ¿es un tipo de la biblioteca? mismos materiales y espesores (±1,5 mm)
    const igual = (x, l) => x.capas.length === l.length && x.capas.every((c, i) => c.m === l[i].m && Math.abs(c.e - l[i].e) <= 1.5);
    // aceptada la composición, también son suyas las piezas cortas de esas mismas líneas (junto a los encuentros en T) y las
    // que caen sobre las caras del muro (la junta entre dos muros que se tocan)
    const sobre = h => { const v = sub(h.hacia.p, h.desde.p), Lh = len(v); if (Lh < 0.5 || Math.abs(cruz(u, [v[0] / Lh, v[1] / Lh])) > 0.02) return false; const o = punto(sub(h.desde.p, w.a), n), t0 = punto(sub(h.desde.p, w.a), u), t1 = punto(sub(h.hacia.p, w.a), u); if (Math.max(t0, t1) < -(+w.e || 0) || Math.min(t0, t1) > L + (+w.e || 0)) return false; return offs.concat([oL, oR]).some(x => Math.abs(x - o) < 1); };
    for (const h of m.interiores) if (!usadas.includes(h) && sobre(h)) usadas.push(h);
    const t = MAT.muros.find(x => igual(x, capas)); if (t) return {comp: t.n, usadas};
    const tv = MAT.muros.find(x => igual(x, capas.slice().reverse())); if (tv) return {comp: tv.n, voltear: true, usadas};
    // las líneas interiores no forman un tipo conocido: no se inventa la composición (el muro queda con su espesor y las
    // líneas se conservan tal cual, que pueden ser un conducto, una junta o un detalle)
    return null;
  }

  /* ---------------------------------------------------------------- 5. salida */
  function cadenas(E) {
    // aristas sueltas → polilíneas abiertas: se encadenan por sus extremos (nodos de grado 2) con la misma clase y grosor
    const porNodo = new Map(), k = p => Math.round(p[0] * 20) + "," + Math.round(p[1] * 20);
    E.forEach((e, i) => { for (const p of [e.a, e.b]) { const c = k(p); (porNodo.get(c) || porNodo.set(c, []).get(c)).push(i); } });
    const usado = new Set(), out = [];
    const mismo = (x, y) => x.s.clase === y.s.clase && x.s.lw === y.s.lw && x.s.o.linea === y.s.o.linea;
    for (let i = 0; i < E.length; i++) {
      if (usado.has(i)) continue;
      usado.add(i); let pts = [E[i].a, E[i].b]; const usadosAqui = [E[i]];
      for (const lado of [1, 0]) {
        for (;;) {
          const fin = lado ? pts[pts.length - 1] : pts[0], l = (porNodo.get(k(fin)) || []).filter(j => !usado.has(j));
          if ((porNodo.get(k(fin)) || []).length !== 2 || l.length !== 1 || !mismo(E[i], E[l[0]])) break;
          const j = l[0], e = E[j]; usado.add(j); usadosAqui.push(e); const sig = dist(e.a, fin) < dist(e.b, fin) ? e.b : e.a;
          if (lado) pts.push(sig); else pts.unshift(sig);
        }
      }
      // tramos alineados seguidos se quedan en uno
      const v = [pts[0]]; for (let q = 1; q < pts.length; q++) { if (q + 1 < pts.length && Math.abs(cruz(sub(pts[q], v[v.length - 1]), sub(pts[q + 1], pts[q]))) < 1e-6 * dist(pts[q], v[v.length - 1]) * dist(pts[q + 1], pts[q])) continue; v.push(pts[q]); }
      out.push({v, e: E[i], es: [...usadosAqui]});
    }
    return out;
  }
  const r2 = p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
  function atributos(o) { const x = {clase: o.clase}; for (const k of ["lw", "linea", "pluma", "relleno"]) if (o[k] !== undefined) x[k] = o[k]; return x; }
  function mayoria(hs) { const c = new Map(); for (const h of hs) { const o = h.e.s.o, L = dist(h.desde.p, h.hacia.p); c.set(o, (c.get(o) || 0) + L); } let m = null, b = -1; for (const [o, L] of c) if (L > b) { b = L; m = o; } return m; }

  function redibujar(objs, op) {
    op = Object.assign({escala: 50}, op || {});
    const tol = op.tol || tolDe(op.escala), dudas = [];
    const {S, otros, fuera} = segmentosDe(objs);
    if (!S.length) return {nuevos: [], quitar: [], dudas, resumen: {lineas: 0}};
    let T = juntaAlineados(S, tol);
    const cerrados = cierraExtremos(T, tol, dudas);
    T = suelda(absorbe(juntaAlineados(T, tol), 1), 1);
    const E = partir(T), G = grafo(E), R = recintos(G);
    if (op.debug) { const z = x => ({a: x.a, b: x.b, clase: x.clase || (x.s && x.s.clase), lw: x.lw || (x.s && x.s.lw)}); op.debug.S0 = S.map(z); op.debug.T = T.map(z); op.debug.E = E.map(z); op.debug.sueltas = G.sueltas.map(z); }
    clasifica(R, op, poligonosMuro(objs, op));
    let Ms = macizos(R);
    // fuera de las plantas no se hacen muros (op.muros: "auto" por defecto, "si" para forzarlos, "no" para no hacer ninguno)
    const modoMuros = op.muros || "auto";
    let sinPlanta = 0;
    if (modoMuros !== "si") {
      const D = modoMuros === "no" ? [] : dibujos(objs), enPlanta = p => D.some(x => x.planta && p[0] >= x.caja[0] - 1 && p[0] <= x.caja[2] + 1 && p[1] >= x.caja[1] - 1 && p[1] <= x.caja[3] + 1);
      Ms = Ms.filter(m => { const p = m.caras[0] && puntoDentro(m.caras[0]); if (p && enPlanta(p)) return true; for (const f of m.caras) f.tipo = "objeto"; sinPlanta++; return false; });
    }
    // un macizo cuyo contorno es entero de rectángulos (o polígonos de 4 lados) que ya estaban cerrados no se pasa a muro: puede
    // ser un forjado o una viga en sección, un banco, un pilar… Se queda como estaba (con «Crear muros» se hace a propósito)
    {
      const simple = o => o && (o.t === "rect" || (o.t === "polilinea" && o.cerrada && o.v && o.v.length <= 5));
      const dentroDe = new Map(); const mk = (o, r) => { dentroDe.set(o, r); if (o.t === "grupo") o.objetos.forEach(x => mk(x, r)); }; objs.forEach(o => mk(o, o));
      const fz = h => h.e.s.fuentes ? [...h.e.s.fuentes] : [h.e.s.o];
      Ms = Ms.filter(m => {
        const ids = new Set(m.caras), cont = m.aristas.filter(h => !ids.has((R.caras.find(f => f.c.includes(h.par) || (f.huecos || []).some(x => x.c.includes(h.par))))));
        if (!cont.length || !cont.every(h => fz(h).some(o => simple(dentroDe.get(o) === o ? o : null)))) return true;
        for (const f of m.caras) f.tipo = "objeto";
        return false;
      });
    }
    if (op.debug) op.debug.macizos = Ms.map(m => m.poli), op.debug.caras = R.caras.map(f => ({pts: f.pts, tipo: f.tipo, ancho: f.ancho, por: f.por, A: f.Aneta}));
    // muros desde los macizos; lo que no se reconoce como muro se queda como polígono cerrado (pilar, macizo raro)
    // para leer puertas y ventanas: los arcos y todas las aristas que no son de macizo (vidrios, hojas, alféizares…)
    const caraDe = new Map();
    for (const f of R.caras) for (const h of f.c.concat((f.huecos || []).flatMap(x => x.c))) caraDe.set(h, f);
    const esMacizo = h => [caraDe.get(h), caraDe.get(h.par)].some(f => f && f.tipo === "macizo");
    const pseudo = new Map(), otrosL = otros.slice();
    for (const h of G.aristas) if (!esMacizo(h)) { const l = {t: "linea", a: h.desde.p, b: h.hacia.p, clase: h.e.s.clase, linea: h.e.s.o.linea, _h: h}; pseudo.set(h, l); pseudo.set(h.par, l); otrosL.push(l); }
    for (const e of G.sueltas) otrosL.push({t: "linea", a: e.a, b: e.b, clase: e.s.clase, linea: e.s.o.linea, _e: e});
    // clase de los muros: la de su contorno (la gruesa si el autor usa línea de corte; si no, la que él usó, para que se vea igual)
    // objeto que da la línea a un macizo: el de su contorno (la gruesa solo si domina, como en claseMuro)
    const claseContorno = m => { const ex = m.aristas.filter(h => !cubre(h)), pes = ex.filter(h => h.e.s.lw >= 0.1), Lp = pes.reduce((t, h) => t + dist(h.desde.p, h.hacia.p), 0), Lt = ex.reduce((t, h) => t + dist(h.desde.p, h.hacia.p), 0); const ej = mayoria(Lp >= 0.6 * Lt && pes.length ? pes : ex.length ? ex : m.aristas); return ej && (ej.o || ej); };
    const cubre = h => { const a = caraDe.get(h), b = caraDe.get(h.par); return a && b && a.tipo === "macizo" && b.tipo === "macizo"; };    // línea interior del macizo
    const claseMuro = (() => { const c = new Map(), t = new Map(); for (const m of Ms) for (const h of m.aristas) { if (cubre(h)) continue; const k = h.e.s.clase, L = dist(h.desde.p, h.hacia.p); t.set(k, (t.get(k) || 0) + L); if (h.e.s.lw >= 0.1) c.set(k, (c.get(k) || 0) + L); } const mx = M => { let b = null, x = -1; for (const [k, L] of M) if (L > x) { x = L; b = k; } return [b, x]; }; const [bc, xc] = mx(c), [bt, xt] = mx(t); return bc && xc >= 0.6 * [...t.values()].reduce((a, b) => a + b, 0) ? bc : (bt || "l-0.13"); })();
    const pilares = Ms.filter(esPilar), MsM = Ms.filter(m => !pilares.includes(m));
    const W = MsM.length ? murosDeMacizos(MsM, otrosL, claseMuro) : {muros: [], usados: []};
    const exteriorDe = w => {
      // la cara de un muro que da al exterior: la que mira a un borde exterior del dibujo (fuera de toda cara)
      const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w), m = [w.a[0] + u[0] * L / 2, w.a[1] + u[1] * L / 2];
      const fuera_ = p => !R.caras.some(f => f.tipo !== "macizo" && dentro(p, f.pts) && !(f.huecos || []).some(h => dentro(p, h.pts))) && !Ms.some(mm => mm.poli.some(pol => dentro(p, pol[0]) && !pol.slice(1).some(r => dentro(p, r))));
      const pI = [m[0] + n[0] * (oL + 50), m[1] + n[1] * (oL + 50)], pD = [m[0] + n[0] * (oR - 50), m[1] + n[1] * (oR - 50)];
      return fuera_(pI) ? "izq" : fuera_(pD) ? "der" : null;
    };
    const enMacizo = (mm, w) => [0.1, 0.3, 0.5, 0.7, 0.9].some(t => { const p = lerp(w.a, w.b, t); return mm.poli.some(pol => dentro(p, pol[0]) && !pol.slice(1).some(r => dentro(p, r))); });
    const nuevos = [], cubiertas = new Set(), interioresUsadas = new Set();
    // cada objeto nuevo recuerda de qué objeto original sale, para dejarlo en su sitio en el orden de dibujo (un mueble con
    // relleno tapa lo que tiene debajo: si se pone encima de todo, oculta líneas que se veían)
    const raizDe = new Map(); const marca = (o, r) => { raizDe.set(o, r); if (o.t === "grupo") o.objetos.forEach(x => marca(x, r)); }; objs.forEach(o => marca(o, o));
    const orden = new Map(objs.map((o, i) => [o, i]));
    const fuentesE = e => e.s.fuentes ? [...e.s.fuentes] : [e.s.o];
    const ultimo = os => os.reduce((m, o) => { const i = orden.get(raizDe.get(o) || o); return i !== undefined && i > m[0] ? [i, o] : m; }, [-1, os[0]])[1];
    const desde = (n, o) => { if (o && raizDe.has(o)) Object.defineProperty(n, "_desde", {value: raizDe.get(o), enumerable: false, writable: true}); return n; };
    // los objetos que ya eran cerrados (rectángulos, polilíneas cerradas) y no forman parte de un muro se dejan tal cual: ya
    // están bien dibujados, y rehacerlos a partir de sus recintos los partiría por donde los cruza otra línea (una silla
    // sobre el canto de la mesa) y cambiaría lo que tapan
    const fuentesDe = h => h.e.s.fuentes ? [...h.e.s.fuentes] : [h.e.s.o];
    // un objeto cerrado es parte del muro si lo de dentro es macizo (un mueble arrimado al muro comparte un lado, pero no es muro)
    const carasMacizo = R.caras.filter(f => f.tipo === "macizo");
    const enMacizoP = p => carasMacizo.some(f => dentro(p, f.pts) && !(f.huecos || []).some(h => dentro(p, h.pts)));
    const enMuro = new Set();
    for (const o of objs) {
      if (!(o.t === "rect" || (o.t === "polilinea" && o.cerrada))) continue;
      let P = o.t === "rect" ? esquinasRect(o) : poliAprox(o); if (!P || P.length < 3) continue;
      if (areaC(P) < 0) P = P.slice().reverse();
      let n = 0, si = 0;                                                  // puntos junto a cada lado, por dentro
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], L = dist(a, b); if (L < 1) continue; const m = lerp(a, b, 0.5), d = Math.min(5, L / 4); const p = [m[0] - (b[1] - a[1]) / L * d, m[1] + (b[0] - a[0]) / L * d]; if (!dentro(p, P)) continue; n++; if (enMacizoP(p)) si++; }
      if (n && si > n / 2) enMuro.add(o);
    }
    const cerradoQueda = o => { const r = raizDe.get(o) || o; return r === o && (r.t === "rect" || (r.t === "polilinea" && r.cerrada)) && !enMuro.has(r); };
    const deQuedan = h => fuentesDe(h).every(cerradoQueda);
    for (const w of W.muros) {
      const m = Ms.find(mm => enMacizo(mm, w));
      if (m) { const c = composicion(w, m, exteriorDe); if (c) { if (c.voltear) volteaMuro(w); for (const h of c.usadas || []) interioresUsadas.add(h), interioresUsadas.add(h.par); delete c.voltear; delete c.usadas; Object.assign(w, c); w.e = Math.round(espesorCapas(capasMuro(w)) * 10) / 10; } }
      // relleno: solo si el macizo ya estaba relleno (polígono cerrado con relleno); si eran líneas, el muro va a línea (en
      // «sencillo» se ve solo el perímetro, como estaba dibujado)
      if (m) { const ej = claseContorno(m), r = raizDe.get(ej) || ej, cerr = r && (r.t === "rect" || (r.t === "polilinea" && r.cerrada)); if (!(cerr && atrib(r).relleno)) w.relleno = null; }
      w.id = nid(); nuevos.push(w);
    }
    for (const m of pilares) {
      for (const h of m.aristas) cubiertas.add(h), cubiertas.add(h.par);
      if (m.aristas.every(deQuedan)) continue;                                        // pilar que ya era un objeto cerrado
      const ej = claseContorno(m);
      nuevos.push(desde(Object.assign({id: nid(), t: "polilinea", cerrada: true, v: simplifica(m.poli[0][0].slice(0, -1)).map(r2)}, atributos(ej.o || ej)), ej.o));
    }
    // macizos que no han dado muro (o solo en parte): se quedan como polígonos cerrados, con aviso si son grandes
    const claveAt = h => { const o = h.e.s.o; return [o.clase, atrib(o).lw, o.linea || "", o.pluma ? o.pluma.join() : ""].join("|"); };
    const uniforme = hs => new Set(hs.map(claveAt)).size <= 1, restoMixto = [];
    for (const m of MsM) {
      const tapado = W.muros.filter(w => enMacizo(m, w));
      for (const h of m.aristas) cubiertas.add(h), cubiertas.add(h.par);
      let resto = m.poli;
      if (tapado.length) { try { resto = window.PC.difference(m.poli, ...tapado.map(w => { const c = cuerpoMuro(w, W.muros); return [c.concat([c[0]])]; })); } catch (e) { resto = []; } }
      for (const pol of resto) {
        const A = Math.abs(areaC(pol[0].slice(0, -1))) - pol.slice(1).reduce((s, r) => s + Math.abs(areaC(r.slice(0, -1))), 0);
        const P = pol.reduce((t, r) => t + r.slice(0, -1).reduce((x, q, i, a) => x + dist(q, a[(i + 1) % a.length]), 0), 0);
        if (A < 2500 || 2 * A / P < 8) continue;                                       // rebabas de las uniones y franjas de menos de 8 mm
        const ej = claseContorno(m), base = atributos(ej || {clase: claseMuro});
        // contorno con líneas distintas (p. ej. la del solar, gruesa, en un lado): el polígono va sin línea y cada tramo del
        // contorno sale con la suya, para que se vea igual que antes
        if (!uniforme(m.aristas.filter(h => !cubre(h)))) { base.linea = "sin"; restoMixto.push({m, tapado}); }
        nuevos.push(desde(Object.assign({id: nid(), t: "polilinea", cerrada: true, v: pol[0].slice(0, -1).map(r2)}, base), ej && ej.o));
        if (!tapado.length && A > 0.25e6) dudas.push({p: pol[0][0].slice(), t: "macizo de " + (A / 1e6).toFixed(2).replace(".", ",") + " m² que no se ha podido leer como muro: se deja como polígono"});
      }
    }
    // objetos cerrados → polilíneas cerradas (con la clase y el grosor de la línea que más contorno pone)
    const usadosOtros = new Set(W.usados);
    for (const f of R.caras) {
      if (f.tipo !== "objeto") continue;
      if (f.c.length && f.c.every(h => usadosOtros.has(pseudo.get(h)) || esMacizo(h))) { for (const h of f.c) cubiertas.add(h); continue; }   // es el vidrio de una ventana ya leída
      if (f.c.every(deQuedan)) { for (const h of f.c) cubiertas.add(h); continue; }     // recinto hecho solo de objetos que ya eran cerrados
      // un recinto pasa a polilínea cerrada solo si todo su contorno es de la misma línea (clase, grosor, tipo): si no, al
      // darle una sola clase cambiaría el grosor de algún lado; entonces sus lados se quedan como polilíneas abiertas
      if (!uniforme(f.c.concat((f.huecos || []).flatMap(x => x.c)))) continue;
      for (const h of f.c) cubiertas.add(h);
      // si sale de líneas sueltas no llevaba relleno (una línea no rellena): la polilínea nueva tampoco, para que no tape nada
      const ej = mayoria(f.c), base = atributos(ej.o || ej), orig = raizDe.get(ej.o) || ej.o;
      const igualQueOrig = orig && (orig.t === "rect" || (orig.t === "polilinea" && orig.cerrada)) && (() => { const P = orig.t === "rect" ? esquinasRect(orig) : poliAprox(orig); return P && Math.abs(Math.abs(areaC(P)) - f.Aneta) < Math.max(100, f.Aneta * 0.01); })();
      if (!igualQueOrig) base.relleno = null;
      nuevos.push(desde(Object.assign({id: nid(), t: "polilinea", cerrada: true, v: simplifica(f.pts).map(r2)}, base), ultimo(f.c.flatMap(h => fuentesE(h.e)))));
    }
    // aristas que no están en ningún muro ni objeto (bordes entre estancias, escaleras, líneas sueltas, discontinuas) → cadenas
    const libres = [], interiores = new Set(Ms.flatMap(m => m.interiores));
    for (const {m, tapado} of restoMixto) {
      const cuerpos = tapado.map(w => cuerpoMuro(w, W.muros));
      for (const h of m.aristas) { if (cubre(h)) continue; const p = lerp(h.desde.p, h.hacia.p, 0.5); if (cuerpos.some(c => dentro(p, c))) continue; libres.push(h.e); }
    }
    for (const h of G.aristas) {
      const interior = interiores.has(h) || interiores.has(h.par);          // línea dentro de un macizo: se conserva salvo que sea una capa del muro
      if (interior) { if (!interioresUsadas.has(h)) libres.push(h.e); continue; }
      if (cubiertas.has(h) || cubiertas.has(h.par) || esMacizo(h) || usadosOtros.has(pseudo.get(h)) || deQuedan(h)) continue;
      libres.push(h.e);
    }
    const deQuedanS = s => (s.fuentes ? [...s.fuentes] : [s.o]).every(cerradoQueda);
    for (const e of G.sueltas) if (!deQuedanS(e.s) && !otrosL.some(l => l._e === e && usadosOtros.has(l))) libres.push(e);
    for (const s of T) if (!s.cont && !deQuedanS(s)) libres.push({a: s.a, b: s.b, s});
    for (const c of cadenas(libres)) {
      if (W.usados.includes(c.e.s.o) && c.e.s.o.t === "arco") continue;
      if (c.v.reduce((t, p, i) => i ? t + dist(p, c.v[i - 1]) : 0, 0) < 1) continue;   // restos de menos de 1 mm
      // una línea que dibujaban varios objetos (duplicados fundidos) se veía si lo hacía el de más arriba: va en su sitio
      nuevos.push(desde(Object.assign({id: nid(), t: "polilinea", cerrada: false, v: c.v.map(r2)}, atributos(c.e.s.o)), ultimo(c.es.flatMap(e => fuentesE(e)))));
    }
    // arcos: los de las puertas leídas se quitan (los dibuja la puerta); los demás se quedan como estaban
    const quitar = objs.filter(o => !fuera.includes(o) && !(o.t === "arco" && !W.usados.includes(o)) && !cerradoQueda(o));
    const resumen = {lineas: S.length, cerrados, muros: W.muros.length, puertas: W.muros.reduce((s, w) => s + w.aberturas.filter(a => a.tipo === "puerta").length, 0),
      ventanas: W.muros.reduce((s, w) => s + w.aberturas.filter(a => a.tipo === "ventana").length, 0), conCapas: W.muros.filter(w => w.capas || w.comp).length,
      sinPlanta, objetos: R.caras.filter(f => f.tipo === "objeto").length, estancias: R.caras.filter(f => f.tipo === "estancia").length, tol};
    { const vistas = new Set(); for (let i = dudas.length - 1; i >= 0; i--) { const k = Math.round(dudas[i].p[0]) + "," + Math.round(dudas[i].p[1]) + dudas[i].t; if (vistas.has(k)) dudas.splice(i, 1); else vistas.add(k); } }
    return {nuevos, quitar, dudas, resumen, estancias: R.caras.filter(f => f.tipo === "estancia").map(f => ({v: f.pts.map(r2), huecos: (f.huecos || []).map(h => h.pts.map(r2))}))};
  }
  // la capa tras el redibujo: cada objeto nuevo entra donde estaba el original del que sale (los muros, al fondo)
  function coloca(lista, r) {
    const quitar = new Set(r.quitar), porFuente = new Map(), muros = [], sueltos = [];
    for (const n of r.nuevos) { if (n.t === "muro") muros.push(n); else if (n._desde) (porFuente.get(n._desde) || porFuente.set(n._desde, []).get(n._desde)).push(n); else sueltos.push(n); }
    const out = muros.slice();
    for (const o of lista) { for (const n of porFuente.get(o) || []) out.push(n); porFuente.delete(o); if (!quitar.has(o)) out.push(o); }
    for (const l of porFuente.values()) out.push(...l);
    return out.concat(sueltos);
  }
  function simplifica(pts) {
    const v = []; const n = pts.length;
    for (let i = 0; i < n; i++) { const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n]; if (Math.abs(cruz(sub(b, a), sub(c, b))) < 1e-6 * dist(a, b) * dist(b, c) && punto(sub(b, a), sub(c, b)) > 0) continue; v.push(b); }
    return v.length >= 3 ? v : pts;
  }
  return {redibujar, coloca, tolDe, _int: {segmentosDe, juntaAlineados, cierraExtremos, partir, grafo, recintos, clasifica, macizos}};
})();
if (typeof window !== "undefined") window.RED = RED;
