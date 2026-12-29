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
          // nunca se tuerce una línea para cerrar: el extremo corre por su propia dirección (de lado, como mucho 1 mm o un 0,2 % de su largo)
          const us = [(P[0] - Q[0]) / L, (P[1] - Q[1]) / L], recta = E => Math.abs(cruz(us, sub(E, P))) <= Math.max(1, 0.002 * L);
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
              const pr = lerp(x.a, x.b, t), d = dist(P, pr); if (d > tol || !recta(pr)) continue;
              if (!mejor || d < Math.abs(mejor.d)) mejor = {d, p: pr};
            }
          }
          if (!mejor) {                                                   // a otro extremo suelto cerca
            for (const j of R.cerca(P, tol)) {
              if (j === i || !S[j].cont) continue; const x = S[j];
              for (const [kk, E] of [[0, x.a], [1, x.b]]) { if (deg[j][kk]) continue; const d = dist(P, E); if (d > tol || d < EPS) continue;
                // esquina que no llega: los dos extremos van al cruce de las dos rectas
                const O = kk ? x.a : x.b, Lx = dist(O, E); if (Lx < EPS) continue; const ux = [(E[0] - O[0]) / Lx, (E[1] - O[1]) / Lx], X = Math.abs(cruz(us, ux)) > 0.2 ? cruceRectas(P, us, E, ux) : null;
                if (X && dist(X, P) <= tol && dist(X, E) <= tol) { if (!mejor || d < Math.abs(mejor.d)) mejor = {d, p: X, otro: [x, kk]}; }
                else if (recta(E) && (!mejor || d < Math.abs(mejor.d))) mejor = {d, p: E.slice()}; }
            }
          }
          if (mejor && Math.abs(mejor.d) > 1e-3) { if (k) s.b = mejor.p; else s.a = mejor.p; if (mejor.otro) { const [x, kk] = mejor.otro; if (kk) x.b = mejor.p.slice(); else x.a = mejor.p.slice(); } n++; }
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
      if (Math.abs(A) < 50 && c.length <= 4) continue;                // astillas (lados casi superpuestos): ni cara ni agujero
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
  // ¿dibuja el autor los muros con línea de corte? Longitud de líneas gruesas que tienen otra gruesa paralela enfrente a distancia
  // de muro (8 cm a 80 cm): las dos caras de un muro. La línea del solar sola no cuenta.
  function cortesEnPareja(T) {
    const G = T.filter(s => s.cont && s.lw >= 0.1 && !LIGERAS.test(s.clase) && dist(s.a, s.b) >= 300), R = rejilla(G, 1000);
    let total = 0;
    G.forEach((s, i) => {
      const L = dist(s.a, s.b), u = [(s.b[0] - s.a[0]) / L, (s.b[1] - s.a[1]) / L], n = [-u[1], u[0]]; let mejor = 0;
      for (const j of R.cerca(lerp(s.a, s.b, 0.5), L / 2 + 800)) {
        if (j === i) continue; const x = G[j], v = sub(x.b, x.a), Lx = len(v); if (Math.abs(cruz(u, [v[0] / Lx, v[1] / Lx])) > 0.02) continue;
        const d = Math.abs(punto(sub(x.a, s.a), n)); if (d < 80 || d > 800) continue;
        const t0 = punto(sub(x.a, s.a), u), t1 = punto(sub(x.b, s.a), u), sol = Math.min(L, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
        if (sol > mejor) mejor = sol;
      }
      if (mejor >= 300) total += mejor;
    });
    return total;
  }
  // un punto que cae dentro de la cara (junto a su arista más larga, hacia dentro)
  function puntoDentro(f) {
    let b = null, Lb = -1; for (const h of f.c) { const L = dist(h.desde.p, h.hacia.p); if (L > Lb) { Lb = L; b = h; } }
    const u = sub(b.hacia.p, b.desde.p), L = len(u), n = [-u[1] / L, u[0] / L], d = Math.min(5, Math.max(0.5, f.ancho / 4));
    const m = lerp(b.desde.p, b.hacia.p, 0.5); return [m[0] + n[0] * d, m[1] + n[1] * d];
  }
  // peldaños: cuatro o más piezas rectangulares iguales, de huella (20-40 cm) por ancho de escalera (60-160 cm), pegadas por su lado
  // largo. Aunque vayan a línea de corte no son muro. (Las piezas de Ytong de un muro se tocan por el lado corto.)
  function peldanos(R) {
    const lados = f => { const s = f.P / 2, d = s * s - 4 * f.Aneta; if (d < 0) return null; const l = (s + Math.sqrt(d)) / 2, w = s - l; return {l, w}; };
    const P = R.caras.filter(f => { if (f.huecos && f.huecos.length) return false; const x = lados(f); if (!x) return false; f._lw = x; return x.w >= 180 && x.w <= 420 && x.l >= 600 && x.l <= 1700; });
    const de = new Map(); for (const f of P) for (const h of f.c) de.set(h, f);
    const vec = new Map(P.map(f => [f, []]));
    for (const f of P) {
      const largo = new Map();
      for (const h of f.c) { const g = de.get(h.par); if (!g || g === f) continue; largo.set(g, (largo.get(g) || 0) + dist(h.desde.p, h.hacia.p)); }
      for (const [g, L] of largo) if (L >= 0.6 * Math.min(f._lw.l, g._lw.l) && Math.abs(f._lw.l - g._lw.l) <= 0.12 * f._lw.l) vec.get(f).push(g);
    }
    const out = new Set(), visto = new Set();
    for (const f of P) {
      if (visto.has(f)) continue; const comp = [], pila = [f]; visto.add(f);
      while (pila.length) { const x = pila.pop(); comp.push(x); for (const y of vec.get(x)) if (!visto.has(y)) { visto.add(y); pila.push(y); } }
      if (comp.length >= 4) comp.forEach(x => out.add(x));
    }
    return out;
  }
  // junta de una pieza de Ytong: polilínea abierta de cara a cara del muro (12-42 cm) con su resalte en medio (2-8 cm)
  function esJuntaPieza(o) {
    if (!o || o.t !== "polilinea" || o.cerrada || !o.v || o.v.length < 5 || LIGERAS.test(o.clase || "")) return false;
    const P = poliAprox(o); if (!P) return false; const a = P[0], b = P[P.length - 1], L = dist(a, b); if (L < 120 || L > 420) return false;
    const n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; let m = 0, sg = 0;
    for (const p of P) { const d = punto(sub(p, a), n); if (Math.abs(d) > Math.abs(m)) m = d; } for (const p of P) { const d = punto(sub(p, a), n); if (d * m < -25) sg = 1; }
    return !sg && Math.abs(m) >= 20 && Math.abs(m) <= 80;
  }
  function clasifica(R, op, polMuro) {
    const emax = op.emax || 800;
    // caras dentro de un polígono de muro del autor: macizo seguro (no se agrupan con peldaños ni muebles que las toquen)
    const delAutor = new Set();
    if (polMuro && polMuro.length) for (const f of R.caras) { if (f.ancho > emax * 0.6) continue; const p = puntoDentro(f); if (polMuro.some(P => dentro(p, P))) delAutor.add(f); }
    // candidatas a macizo: caras estrechas que no son mobiliario; se agrupan las contiguas (un muro con sus acabados son varias
    // franjas) y el grupo es macizo si su contorno exterior está dibujado con línea de corte (gruesa) en su mayor parte
    const escalera = peldanos(R);
    let cand = R.caras.filter(f => !delAutor.has(f) && !escalera.has(f) && f.ancho <= emax * 0.6 && f.ligera < 0.3), de = new Map();
    // una franja estrecha cuyo borde libre (el que no toca otra franja) es línea fina no es muro: vidrio, alféizar, peldaño…
    const bordes = f => f.c.concat((f.huecos || []).flatMap(x => x.c));
    const enCand = new Set(cand.concat(op._aCorte ? [...delAutor] : []).flatMap(bordes));      // (lo que toca a un muro ya seguro no es borde libre)
    // (en los planos de arrova a 1:100 los muros van a línea fina: la franja de vidrio se distingue porque no llega a 40 mm)
    cand = cand.filter(f => { let p = 0, t = 0; for (const h of bordes(f)) { if (enCand.has(h.par)) continue; const L = dist(h.desde.p, h.hacia.p); t += L; if (h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase)) p += L; } return t === 0 || p / t >= 0.5 || (!op._aCorte && f.ancho >= 40); });     // sin borde libre: rodeada de franjas (la pieza central de un muro con acabados y juntas)
    cand.forEach((f, i) => { f.i = i; for (const h of bordes(f)) de.set(h, f); });
    // si los muros van a línea de corte, esa línea es el límite del muro: lo que hay al otro lado (la caja de una ventana, el
    // rellano de la escalera, una encimera) no se agrupa con él aunque sea igual de estrecho
    const deCorte = h => h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase);
    const padre = cand.map((_, i) => i), raiz = i => padre[i] === i ? i : (padre[i] = raiz(padre[i]));
    for (const f of cand) for (const h of f.c.concat((f.huecos || []).flatMap(x => x.c))) { const g = de.get(h.par); if (g && !(op._aCorte && (deCorte(h) || dist(h.desde.p, h.hacia.p) < 5))) padre[raiz(f.i)] = raiz(g.i); }
    const grupos = new Map(); cand.forEach(f => { const r = raiz(f.i); (grupos.get(r) || grupos.set(r, []).get(r)).push(f); });
    for (const f of R.caras) { f.tipo = delAutor.has(f) ? "macizo" : "objeto"; f.por = delAutor.has(f) ? "autor" : ""; }
    // cara a la que da cada arista (para saber si un grupo separa estancias)
    const caraDe = new Map(); for (const f of R.caras) for (const h of bordes(f)) caraDe.set(h, f);
    // dos vueltas: primero se ve si el autor dibuja los muros con línea de corte; si lo hace, una franja fina que no va a línea
    // de corte no es muro (marco de ventana, jardinera, peldaño), aunque tenga forma de muro
    const lect = [];
    for (const g of grupos.values()) {
      const ids = new Set(g); let pes = 0, tot = 0, separa = 0;
      for (const f of g) for (const h of bordes(f)) {
        if (ids.has(de.get(h.par)) || (op._aCorte && delAutor.has(caraDe.get(h.par)))) continue; const L = dist(h.desde.p, h.hacia.p); tot += L;
        if (h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase)) pes += L;
        const otra = caraDe.get(h.par); if (!otra || otra.ancho > emax * 0.6) separa += L;      // da al exterior o a una estancia
      }
      if (!tot) continue;
      const A = g.reduce((x, f) => x + f.Aneta, 0), ancho = 2 * A / tot, largo = tot / 2;
      // escalera, estantería, celosía: piezas iguales en fila (no es un muro aunque sea estrecho)
      const areas = g.map(f => f.Aneta).sort((a, b) => a - b), med = areas[Math.floor(areas.length / 2)];
      const repetido = g.length >= 3 && areas.filter(a => Math.abs(a - med) < med * 0.12).length >= Math.max(3, g.length * 0.6);
      // línea de corte gruesa (pero una escalera, piezas iguales en fila y ancha, no es un muro aunque vaya a línea gruesa)
      const dibujadoComoMuro = pes / tot >= 0.6 && !(repetido && ancho > 400);
      // una ventana en planta es una franja partida a lo largo (marco, vidrios: tiras finas); un muro, aunque lleve capas o el
      // símbolo del aislante cada poco, tiene la mayor parte de su masa en piezas casi tan anchas como él
      const anchoCaras = g.reduce((x, f) => x + f.ancho * f.Aneta, 0) / Math.max(1, A);
      // (y si el autor dibuja sus muros como polígonos cerrados, una franja que no lo es no se toma por muro)
      const pareceMuro = !(polMuro && polMuro.length) && anchoCaras >= 0.6 * ancho && !repetido && A >= 0.12e6 && largo >= 4 * ancho && ancho >= (op.emin || 50) * 0.8 && separa / tot >= 0.6;
      lect.push({g, dibujadoComoMuro, pareceMuro, largo, ids, pes, tot});
    }
    // un hueco entre muros (una encimera en su hornacina, una ventana entre jambas) también tiene línea de corte alrededor, pero es
    // la de los muros vecinos: lo que queda de su contorno, lo suyo, va a línea fina. Un muro tiene línea de corte propia
    if (op._aCorte) {
      const deG = new Map(); for (const x of lect) if (x.dibujadoComoMuro) for (const f of x.g) deG.set(f, x);
      const quita = lect.filter(x => {
        if (!x.dibujadoComoMuro) return false; let hs = 0;
        for (const f of x.g) for (const h of bordes(f)) { if (!deCorte(h)) continue; const o = caraDe.get(h.par), y = o && deG.get(o); if (y && y !== x) hs += dist(h.desde.p, h.hacia.p); }
        return hs > 0.15 * x.tot && (x.pes - hs) < 0.6 * (x.tot - hs);
      });
      for (const x of quita) x.dibujadoComoMuro = false;
    }
    const aLineaDeCorte = op._aCorte || lect.filter(x => x.dibujadoComoMuro).reduce((t, x) => t + x.largo, 0) >= 5000;
    for (const x of lect) if (x.dibujadoComoMuro || (x.pareceMuro && !aLineaDeCorte)) for (const f of x.g) { f.tipo = "macizo"; f.por = x.dibujadoComoMuro ? "grueso" : "forma"; }
    // una franja con las juntas de las piezas de Ytong dibujadas es muro aunque sus caras vayan a línea fina
    if (op._aCorte) for (const f of R.caras) {
      if (f.tipo === "macizo" || f.ancho < 50 || f.ancho > 260 || f.ligera >= 0.3) continue;
      if (bordes(f).some(h => (h.e.s.fuentes ? [...h.e.s.fuentes] : [h.e.s.o]).some(esJuntaPieza))) { f.tipo = "macizo"; f.por = "junta"; }
    }
    // con sus acabados: las franjas de menos de 2 cm que tiene pegadas
    if (op._aCorte) for (const f of R.caras) {
      if (f.tipo === "macizo" || f.ancho > 20 || f.ancho < 4) continue;
      let t = 0; for (const h of bordes(f)) { const g = caraDe.get(h.par); if (g && g.por === "junta") t += dist(h.desde.p, h.hacia.p); }
      if (t >= 0.25 * f.P / 2) { f.tipo = "macizo"; f.por = "acabado"; }
    }
    // …y al revés: lo que queda entre dos acabados que ya son muro, a 200 o a 300 uno de otro, es la hoja (aunque sus juntas estén dibujadas de otra manera)
    if (op._aCorte) for (const f of R.caras) {
      if (f.tipo === "macizo" || f.ancho < 50 || f.ancho > 260) continue;
      let t = 0, m = 0; const finas = []; for (const h of bordes(f)) { const l = dist(h.desde.p, h.hacia.p), g = caraDe.get(h.par); t += l; if (g && g.tipo === "macizo") { m += l; if (g.ancho <= 20 && l >= 200) finas.push(h); } }
      if (m < 0.55 * t || finas.length < 2) continue;
      if (finas.some(h => { const d = sub(h.hacia.p, h.desde.p), l = len(d), v = [d[0] / l, d[1] / l]; return finas.some(g => { const e = sub(g.hacia.p, g.desde.p), le = len(e); if ((e[0] * v[0] + e[1] * v[1]) / le > -0.999) return false; const o = Math.abs(cruz(v, sub(g.desde.p, h.desde.p))); return Math.abs(o - 200) < 4 || Math.abs(o - 300) < 4; }); })) { f.tipo = "macizo"; f.por = "hoja"; }
    }
    // tabique dibujado entero a línea fina: la hoja de 7 cm con sus dos acabados (1 cm de yeso o 1,5 de cerámica) a cada lado. Esas
    // medidas exactas solo las tiene un tabique, vaya con la línea que vaya
    for (const f of R.caras) {
      if (f.tipo === "macizo" || Math.abs(f.ancho - 70) > 8 || f.ligera >= 0.3 || f.P < 1200) continue;
      const lados = bordes(f).filter(h => dist(h.desde.p, h.hacia.p) >= 200).map(h => ({h, g: caraDe.get(h.par), L: dist(h.desde.p, h.hacia.p)}));
      const acab = lados.filter(x => x.g && x.g.ancho >= 8 && x.g.ancho <= 17 && x.g.ligera < 0.3);
      if (acab.reduce((t, x) => t + x.L, 0) < 0.8 * lados.reduce((t, x) => t + x.L, 0)) continue;
      const par = acab.some(({h}) => { const d = sub(h.hacia.p, h.desde.p), l = len(d), v = [d[0] / l, d[1] / l]; return acab.some(({h: g}) => { const e = sub(g.hacia.p, g.desde.p); return (e[0] * v[0] + e[1] * v[1]) / len(e) < -0.999 && Math.abs(Math.abs(cruz(v, sub(g.desde.p, h.desde.p))) - 70) < 2; }); });
      if (par) for (const g of [f, ...acab.map(x => x.g)]) if (g.tipo !== "macizo") { g.tipo = "macizo"; g.por = "tabique"; }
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
    r.muros = r.muros.filter(w => dist(w.a, w.b) >= Math.max(300, +w.e || 0));          // más corto que grueso: pilastra o testero, se queda como polígono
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
  // composición de un muro. 1) Si las líneas que el autor dibujó dentro forman exactamente un tipo de la biblioteca, ese.
  // 2) Si no, por su papel en el plano, como lo leería quien lo dibujó: fachada (da al exterior: revoco fuera, yeso dentro),
  // medianera (da al vecino: junta de contacto con el muro del vecino, yeso dentro), muro interior de carga o tabique (yeso a
  // las dos caras), con el tipo de ese papel cuyo espesor total coincide (±4 mm). El grosor de las líneas de acabado del dibujo
  // no manda (es grafismo): manda el tipo. Si ningún tipo de ese papel tiene ese espesor, no se inventa nada.
  const ESP_MEDIANERA = 220;
  function composicion(w, m, lado) {
    const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w), e0 = +w.e || 0, offs = [], usadas = [];
    for (const h of m.interiores) {
      const v = sub(h.hacia.p, h.desde.p), Lh = len(v); if (Lh < Math.min(300, L * 0.3)) continue;
      if (Math.abs(cruz(u, [v[0] / Lh, v[1] / Lh])) > 0.02) continue;
      const o = punto(sub(h.desde.p, w.a), n), t0 = punto(sub(h.desde.p, w.a), u), t1 = punto(sub(h.hacia.p, w.a), u);
      if (o >= oL - 0.5 || o <= oR + 0.5 || Math.max(t0, t1) < 0 || Math.min(t0, t1) > L) continue;
      if (!offs.some(x => Math.abs(x - o) < 1)) offs.push(o);
    }
    // lo que el muro pinta a partir de ahora: las líneas dibujadas dentro de su cuerpo (capas, juntas de piezas) y las que caen
    // sobre sus caras (la junta con el muro al que llega)
    // solo las que son del muro: las de acabado (paralelas, a menos de 2,5 cm de una cara), las que caen en las caras y las juntas
    // de las piezas (de cara a cara del núcleo, cortas a lo largo). Lo demás que haya dentro (el marco de una ventana, un
    // conducto) se conserva.
    const cuerpo = cuerpoMuro(w, [w]), enCuerpo = p => dentro(p, cuerpo) || cuerpo.some((q, k) => distSeg(p, q, cuerpo[(k + 1) % cuerpo.length]) < 1);
    const local = p => [punto(sub(p, w.a), u), punto(sub(p, w.a), n)];
    const esJunta = new Map();
    const junta = o => {
      if (esJunta.has(o)) return esJunta.get(o);
      const P = o.t === "linea" ? [o.a, o.b] : o.t === "polilinea" ? poliAprox(o) : null; let r = false;
      if (P && P.length >= 3) { const q = P.map(local), t0 = Math.min(...q.map(x => x[0])), t1 = Math.max(...q.map(x => x[0])), s0 = Math.min(...q.map(x => x[1])), s1 = Math.max(...q.map(x => x[1])); r = t1 - t0 <= 250 && s1 - s0 >= 0.6 * (oL - oR) - 60 && s0 >= oR - 2 && s1 <= oL + 2; }
      esJunta.set(o, r); return r;
    };
    const suyas = () => { const U = m.interiores.filter(h => {
      if (!enCuerpo(lerp(h.desde.p, h.hacia.p, 0.5))) return false;
      const v = sub(h.hacia.p, h.desde.p), Lh = len(v); if (Lh < 1e-6) return true;
      const paralela = Math.abs(cruz(u, [v[0] / Lh, v[1] / Lh])) <= 0.02, oh = punto(sub(h.desde.p, w.a), n);
      if (paralela && (Math.abs(oh - oL) < 1 || Math.abs(oh - oR) < 1) && Lh <= 350) return true;   // junta corta de un encuentro en T, sobre la cara
      if (h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase)) return false;            // una línea de corte dentro (un hueco, una hornacina) se queda
      if ((h.e.s.fuentes ? [...h.e.s.fuentes] : [h.e.s.o]).every(junta)) return true;      // la junta entera, también el quiebro de su resalte
      if (Math.abs(cruz(u, [v[0] / Lh, v[1] / Lh])) <= 0.02) {
        const o = punto(sub(h.desde.p, w.a), n);
        if (Math.abs(o - oL) < 1 || Math.abs(o - oR) < 1) return Lh <= 350;     // en la cara: solo la junta corta de un encuentro (una cara larga separa de otra cosa)
        return o >= oL - 25 || o <= oR + 25;                                      // acabado: 1-2 cm
      }
      return (h.e.s.fuentes ? [...h.e.s.fuentes] : [h.e.s.o]).every(junta);
    });
      // juntas de pieza hechas con líneas sueltas: trozos finos que se tocan y, juntos, van de cara a cara y ocupan poco a lo largo
      const ya = new Set(U), clave = p => Math.round(p[0]) + "," + Math.round(p[1]), nudo = new Map(), H = m.interiores.filter(h => {
        if (ya.has(h) || h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase) || !enCuerpo(lerp(h.desde.p, h.hacia.p, 0.5))) return false;
        const p = local(h.desde.p), q = local(h.hacia.p); return !(Math.abs(p[1] - q[1]) < 1 && (p[1] >= oL - 25 || p[1] <= oR + 25)); });
      H.forEach((h, i) => { for (const p of [h.desde.p, h.hacia.p]) { const k = clave(p); (nudo.get(k) || nudo.set(k, []).get(k)).push(i); } });
      const visto = new Set();
      H.forEach((_, i0) => { if (visto.has(i0)) return; const c = [i0]; visto.add(i0); for (let k = 0; k < c.length; k++) for (const p of [H[c[k]].desde.p, H[c[k]].hacia.p]) for (const j of nudo.get(clave(p))) if (!visto.has(j)) { visto.add(j); c.push(j); }
        if (c.length < 3) return; const q = c.flatMap(i => [local(H[i].desde.p), local(H[i].hacia.p)]), t = q.map(x => x[0]), z = q.map(x => x[1]), dt = Math.max(...t) - Math.min(...t);
        if (dt >= 15 && dt <= 250 && Math.max(...z) - Math.min(...z) >= 0.6 * (oL - oR) - 60) U.push(...c.map(i => H[i])); });
      return U; };
    if (offs.length) {
      const cortes = [oL].concat(offs.sort((a, b) => b - a), [oR]), capas = [];
      for (let i = 0; i + 1 < cortes.length; i++) capas.push({e: Math.round((cortes[i] - cortes[i + 1]) * 10) / 10});
      capas.forEach((c, i) => { c.m = c.e <= 30.5 ? (i === 0 || i === capas.length - 1 ? "yeso" : "cola") : "ytong"; });
      const igual = (x, l) => x.capas.length === l.length && x.capas.every((c, i) => (c.m === l[i].m || (c.e <= 30.5 && l[i].e <= 30.5)) && Math.abs(c.e - l[i].e) <= 1.5);
      // (solo los tipos de varias hojas: los sencillos se deciden por su papel, que el grosor de las líneas de acabado no lo dice)
      const t = MAT.muros.find(x => x.capas.length >= 4 && (igual(x, capas) || igual(x, capas.slice().reverse())));
      // tabique con 1 cm por una cara y 1,5 por la otra: la de 1,5 es la del cuarto húmedo, aunque no se vean los aparatos
      if (!t && capas.length === 3 && Math.abs(capas[1].e - 70) <= 2 && [capas[0].e, capas[2].e].sort((x, y) => x - y).every((e, i) => Math.abs(e - (i ? 15 : 10)) <= 1.5)) {
        const h = MAT.muros.find(x => /Tabique hall \/ baño 95/.test(x.n)); if (h) return {comp: h.n, voltear: capas[0].e > capas[2].e, deducida: true, papel: "tabique", usadas: suyas(), mojado: true};
      }
      if (t) { const exI = lado(w, 1), exD = lado(w, -1), fuera = k => k === "fuera" || k === "vecino"; return {comp: t.n, voltear: fuera(exD) && !fuera(exI), usadas: suyas()}; }
    }
    const izq = lado(w, 1), der = lado(w, -1);
    let papel, ext = 0;                                                  // ext: 1 si el exterior / el vecino queda a la izquierda de a→b
    if (izq === "fuera" || der === "fuera") { papel = "fachada"; ext = izq === "fuera" ? 1 : -1; if (izq === "fuera" && der === "fuera") papel = "fachada2"; }
    else if (izq === "vecino" || der === "vecino") { papel = "medianera"; ext = izq === "vecino" ? 1 : -1; }
    else papel = e0 >= 150 ? "interior" : "tabique";
    const filtro = {fachada: x => /Fachada/i.test(x.n) && !/zócalo|dos caras/i.test(x.n), fachada2: x => /dos caras al exterior/i.test(x.n),
      medianera: x => /Medianera/i.test(x.n) && !/patio|baño|aseo|zócalo|trasdosado/i.test(x.n),
      interior: x => /Interior de carga/i.test(x.n) && !/zócalo|baldosa/i.test(x.n), tabique: x => /Tabique/i.test(x.n) && !/hall|baño|doble/i.test(x.n)}[papel];
    // la medianera de una hoja de Ytong es siempre de 220 (junta + Ytong + yeso), mida lo que mida en el dibujo (209, 227…: es
    // imprecisión del dibujo). Se queda la cara del vecino, que es la que no se mueve; lo que sobra por dentro es recrecido.
    // (en baño y demás locales húmedos, 225: el acabado es cerámico, 5 de cola + 10 de pieza, y no 10 de mortero)
    const nominal = (re, e) => MAT.muros.filter(x => re.test(x.n) && !/zócalo|planta baja/i.test(x.n)).sort((a, b) => Math.abs(espesorCapas(a.capas) - e) - Math.abs(espesorCapas(b.capas) - e))[0];
    if (w._patio && !w._humeda) {
      const [pi, pd] = w._patio;
      if (papel === "fachada" && (ext === 1 ? pd : pi) && !(ext === 1 ? pi : pd)) { const t = nominal(/Fachada con las dos caras al exterior/, e0); if (t && Math.abs(espesorCapas(t.capas) - e0) <= 4) return {comp: t.n, voltear: ext === -1, deducida: true, papel, usadas: suyas()}; }
      if (papel === "medianera" && (ext === 1 ? pd : pi) && e0 >= 180 && e0 <= 260) { const t = nominal(/Medianera a patio/, ESP_MEDIANERA); if (t && espesorCapas(t.capas) === ESP_MEDIANERA) return {comp: t.n, voltear: ext === -1, deducida: true, papel, usadas: suyas(), fijaCara: true}; }
      if (papel === "interior" && e0 <= 231 && pi !== pd) {                 // la primera capa, el revoco, a la cara del patio
        const [mi, md] = w._mojado || [], t = (pi ? md : mi) ? nominal(/Exterior en baño o aseo/, 225) : nominal(/Exterior a patio o sin casa pegada/, 220);
        if (t && Math.abs(espesorCapas(t.capas) - e0) <= 6) return {comp: t.n, voltear: !pi, deducida: true, papel: "patio", usadas: suyas(), mojado: true};
      }
    }
    if (papel === "medianera" && w._humeda) { const t = MAT.muros.find(x => /Medianera en baño 225/.test(x.n)); if (t) return {comp: t.n, voltear: ext === -1, deducida: true, papel, usadas: suyas(), fijaCara: true}; }
    // interiores y tabiques: 10 de acabado por cara, y 5 más en la cara que da a un cuarto húmedo (90 → 95 → 100; 220 → 225)
    if (w._mojado && (papel === "interior" || papel === "tabique")) {
      const [mi, md] = w._mojado, re = papel === "tabique" ? (e0 >= 84 && e0 <= 106 ? (mi && md ? /entre cuartos húmedos 100/ : /hall \/ baño 95/) : null) : e0 >= 214 && e0 <= 231 && !(mi && md) ? /Interior de carga con baldosa 225/ : null;
      const t = re && MAT.muros.find(x => re.test(x.n)); if (t) return {comp: t.n, voltear: mi && !md, deducida: true, papel, usadas: suyas(), mojado: true};
    }
    if (papel === "medianera" && e0 >= 180 && e0 <= 260) {
      const t = MAT.muros.filter(filtro).sort((a, b) => Math.abs(espesorCapas(a.capas) - ESP_MEDIANERA) - Math.abs(espesorCapas(b.capas) - ESP_MEDIANERA))[0];
      if (t && Math.abs(espesorCapas(t.capas) - ESP_MEDIANERA) <= 1) return {comp: t.n, voltear: ext === -1, deducida: true, papel, usadas: suyas(), fijaCara: true};
    }
    const cand = MAT.muros.filter(x => filtro(x) && Math.abs(espesorCapas(x.capas) - e0) <= 4)
      .sort((a, b) => (/planta baja/i.test(a.n) ? 1 : 0) - (/planta baja/i.test(b.n) ? 1 : 0) || Math.abs(espesorCapas(a.capas) - e0) - Math.abs(espesorCapas(b.capas) - e0));
    // un muro de dentro, macizo y tan grueso que no es de Ytong: de hormigón (lo que lleve empotrado, un registro, no cambia lo que es)
    if (!cand.length && papel === "interior") cand.push(...MAT.muros.filter(x => /Muro de hormigón/.test(x.n) && Math.abs(espesorCapas(x.capas) - e0) <= 4));
    if (!cand.length) return null;
    // la primera capa del tipo es la de fuera (revoco, junta con el vecino): si lo de fuera queda a la derecha, se da la vuelta
    return {comp: cand[0].n, voltear: ext === -1, deducida: true, papel, usadas: suyas()};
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

  // tabique doble con una puerta corredera guardada dentro: dos hojas de 7 cm, cada una con su acabado de 1 cm por fuera, y entre
  // ellas el hueco de la puerta (4-12 cm). Seis líneas paralelas a 10 | 70 | hueco | 70 | 10: no hay otra cosa que se dibuje así.
  // Se leen como dos muros de 8 cm; la puerta y lo demás que haya se queda como está
  function tabiquesDobles(objs, enTodo) {
    const L = [], muros = [], usadas = new Set(), lotes = [];
    const rec = o => { if (o.bloq || o.estudio || o.t === "grupo") return; const p = o.t === "linea" ? [o.a, o.b] : o.t === "polilinea" && !o.cerrada && o.v.length === 2 && !o.v[0][2] ? o.v : null; if (p && !LIGERAS.test(o.clase || "") && continua(o)) L.push({o, a: p[0], b: p[1], L: dist(p[0], p[1])}); };
    objs.forEach(rec);
    const G = L.filter(x => x.L >= 600), R = rejilla(G, 1000);
    for (const x of G) {
      if (usadas.has(x.o)) continue;
      const u = [(x.b[0] - x.a[0]) / x.L, (x.b[1] - x.a[1]) / x.L], n = [-u[1], u[0]], cerca = [];
      for (const j of R.cerca(lerp(x.a, x.b, 0.5), x.L / 2 + 400)) {
        const y = G[j]; if (y === x || usadas.has(y.o)) continue; const v = sub(y.b, y.a); if (Math.abs(cruz(u, v)) / y.L > 0.004) continue;
        const o = (punto(sub(y.a, x.a), n) + punto(sub(y.b, x.a), n)) / 2, t = [punto(sub(y.a, x.a), u), punto(sub(y.b, x.a), u)].sort((p, q) => p - q);
        if (Math.min(x.L, t[1]) - Math.max(0, t[0]) >= 0.9 * Math.max(x.L, y.L)) cerca.push({y, o, t});
      }
      for (const sg of [1, -1]) {
        const en = d => cerca.find(c => Math.abs(c.o * sg - d) < 2), l1 = en(10), l2 = en(80); if (!l1 || !l2) continue;
        const l3 = cerca.filter(c => c.o * sg > 118 && c.o * sg < 202).find(c => en(c.o * sg + 70) && en(c.o * sg + 80)); if (!l3) continue;
        const h = l3.o * sg, l4 = en(h + 70), l5 = en(h + 80);
        for (const [fuera, dentro_, d0, d1] of [[null, l2, 0, 80], [l5, l3, h + 80, h]]) {
          const t = (fuera ? [fuera.t, dentro_.t] : [[0, x.L], dentro_.t]), t0 = (t[0][0] + t[1][0]) / 2, t1 = (t[0][1] + t[1][1]) / 2, c = sg * (d0 + d1) / 2;
          let a = [x.a[0] + u[0] * t0 + n[0] * c, x.a[1] + u[1] * t0 + n[1] * c], b = [x.a[0] + u[0] * t1 + n[0] * c, x.a[1] + u[1] * t1 + n[1] * c];
          if (sg * (d0 - d1) < 0) [a, b] = [b, a];                      // el acabado (la primera capa) queda a la izquierda de a→b
          muros.push({id: nid(), t: "muro", a: r2(a), b: r2(b), e: 80, alin: "centro", aberturas: [], comp: "BIM T4 Hoja de tabique doble 80", papel: "tabique", deducida: true});
        }
        const antes = new Set(usadas); for (const o of [x.o, l1.y.o, l2.y.o, l3.y.o, l4.y.o, l5.y.o]) usadas.add(o);
        // los testeros: líneas cortas atravesadas, con sus dos extremos en caras de las hojas
        for (const y of L) { if (y.L > h + 85 || usadas.has(y.o)) continue; const z = [y.a, y.b].map(q => { const d = sub(q, x.a); return [punto(d, u), punto(d, n) * sg]; });
          if (z.every(q => q[1] > -3 && q[1] < h + 83) && Math.abs(z[0][1] - z[1][1]) > 5 && [0, x.L].some(e => z.every(q => Math.abs(q[0] - e) < 40))) usadas.add(y.o); }
        lotes.push([...usadas].filter(o => !antes.has(o)));
        break;
      }
    }
    // solo en las plantas: en una sección, esas seis líneas pueden ser un suelo
    if (muros.length && !enTodo) { const D = dibujos(objs), p = muros[0] && (w => D.some(x => x.planta && w.a[0] >= x.caja[0] && w.a[0] <= x.caja[2] && w.a[1] >= x.caja[1] && w.a[1] <= x.caja[3]));
      if (!muros.every(p)) { const van = []; for (let i = 0; i < muros.length; i += 2) if (p(muros[i])) van.push(i / 2); return {muros: van.flatMap(i => muros.slice(2 * i, 2 * i + 2)), usadas: new Set(van.flatMap(i => lotes[i]))}; } }
    return {muros, usadas};
  }
  // cajón de una corredera empotrada: dentro del grueso del muro, una U (dos líneas largas y el fondo) con la hoja dentro. Se
  // quita del dibujo y se cierra la boca, para que el muro se lea macizo hasta la jamba; la hoja se guarda para leer la puerta
  function cajones(S) {
    const cont = S.filter(s => s.cont), out = [], usadas = new Set(), R = rejilla(cont, 500);
    for (const k of cont) {
      const lk = dist(k.a, k.b); if (lk < 20 || lk > 200 || usadas.has(k)) continue;
      const v = [(k.b[0] - k.a[0]) / lk, (k.b[1] - k.a[1]) / lk], vec = R.cerca(k.a, 2100).map(j => cont[j]).filter(x => x !== k && !usadas.has(x));
      const desdeP = (p, x) => dist(x.a, p) < 1 ? x.b : dist(x.b, p) < 1 ? x.a : null;
      const rama = p => vec.map(x => ({x, q: desdeP(p, x)})).filter(z => z.q && dist(p, z.q) > 350 && dist(p, z.q) < 2050 && Math.abs(punto(sub(z.q, p), v)) < 0.01 * dist(p, z.q));
      for (const A of rama(k.a)) for (const B of rama(k.b)) {
        const c = dist(k.a, A.q); if (Math.abs(c - dist(k.b, B.q)) > 5) continue; const u = [(A.q[0] - k.a[0]) / c, (A.q[1] - k.a[1]) / c]; if (punto(sub(B.q, k.b), u) < 0) continue;
        const loc = p => { const d = sub(p, k.a); return [punto(d, u), punto(d, v)]; };
        const Z = vec.filter(x => x !== A.x && x !== B.x && !usadas.has(x)).map(x => ({x, p: loc(x.a), q: loc(x.b)}));
        const dentroU = Z.filter(z => [z.p, z.q].every(e => e[0] > 1 && e[0] < c + 15 && e[1] > 2 && e[1] < lk - 2)), larg = dentroU.filter(z => Math.abs(z.p[0] - z.q[0]) > 0.85 * c && Math.abs(z.p[1] - z.q[1]) < 3), tes = dentroU.filter(z => Math.abs(z.p[0] - z.q[0]) < 3);
        if (larg.length !== 2 || tes.length < 1 || tes.length > 2 || dentroU.length !== larg.length + tes.length) continue;
        const cara = s => Z.some(z => Math.abs(z.p[1] - z.q[1]) < 3 && (s < 0 ? z.p[1] < -5 && z.p[1] > -160 : z.p[1] > lk + 5 && z.p[1] < lk + 160) && Math.min(z.p[0], z.q[0]) < 30 && Math.max(z.p[0], z.q[0]) > c - 30);
        if (!cara(-1) || !cara(1)) continue;
        const quita = [k, A.x, B.x, ...dentroU.map(z => z.x)]; quita.forEach(x => usadas.add(x));
        const ls = larg.map(z => z.p[1]), xs = larg.flatMap(z => [z.p[0], z.q[0]]), P = (t, o) => [k.a[0] + u[0] * t + v[0] * o, k.a[1] + u[1] * t + v[1] * o], q = [P(Math.min(...xs), ls[0]), P(Math.max(...xs), ls[0]), P(Math.max(...xs), ls[1]), P(Math.min(...xs), ls[1])];
        out.push({quita, boca: Object.assign({}, k, {a: A.q, b: B.q}), hoja: q.map((p, i) => ({t: "linea", a: p, b: q[(i + 1) % 4], clase: larg[0].x.clase, linea: larg[0].x.o.linea}))});
        break;
      }
    }
    return out;
  }
  function redibujar(todos, op) {
    const dobles = (op || {}).muros === "no" ? {muros: [], usadas: new Set()} : tabiquesDobles(todos, (op || {}).muros === "si"), objs = dobles.usadas.size ? todos.filter(o => !dobles.usadas.has(o)) : todos;
    op = Object.assign({escala: 50}, op || {});
    const tol = op.tol || tolDe(op.escala), dudas = [];
    const {S: S0, otros, fuera} = segmentosDe(objs), caj = op._sinCajones || op.muros === "no" ? [] : cajones(S0), deCaj = new Set(caj.flatMap(c => c.quita));
    const S = caj.length ? S0.filter(s => !deCaj.has(s)).concat(caj.map(c => c.boca)) : S0;
    if (!S.length) return {nuevos: [], quitar: [], dudas, resumen: {lineas: 0}};
    let T = juntaAlineados(S, tol);
    const cerrados = cierraExtremos(T, tol, dudas);
    T = suelda(absorbe(juntaAlineados(T, tol), 1), 1);
    const E = suelda(partir(T), 1), G = grafo(E), R = recintos(G);
    if (op.debug) { const z = x => ({a: x.a, b: x.b, clase: x.clase || (x.s && x.s.clase), lw: x.lw || (x.s && x.s.lw)}); op.debug.S0 = S.map(z); op.debug.T = T.map(z); op.debug.E = E.map(z); op.debug.sueltas = G.sueltas.map(z); }
    op._aCorte = cortesEnPareja(T) >= 8000;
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
        if (m.caras.some(f => f.por === "junta") || !cont.length || !cont.every(h => fz(h).some(o => simple(dentroDe.get(o) === o ? o : null)))) return true;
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
    // las discontinuas solo cuentan como recorrido de una corredera (los huecos de paso no se deducen de ellas)
    const recorr = new Map(); for (const s of T) if (!s.cont) { const l = {t: "linea", a: s.a, b: s.b, clase: s.clase, linea: s.o.linea, _disc: true}; recorr.set(s, l); otrosL.push(l); }
    for (const c of caj) otrosL.push(...c.hoja);
    // objeto que da la línea a un macizo: el de su contorno (la gruesa solo si domina, como en claseMuro)
    const claseContorno = m => { const ex = m.aristas.filter(h => !cubre(h)), pes = ex.filter(h => h.e.s.lw >= 0.1), Lp = pes.reduce((t, h) => t + dist(h.desde.p, h.hacia.p), 0), Lt = ex.reduce((t, h) => t + dist(h.desde.p, h.hacia.p), 0); const ej = mayoria(Lp >= 0.6 * Lt && pes.length ? pes : ex.length ? ex : m.aristas); return ej && (ej.o || ej); };
    const cubre = h => { const a = caraDe.get(h), b = caraDe.get(h.par); return a && b && a.tipo === "macizo" && b.tipo === "macizo"; };    // línea interior del macizo
    // clase de los muros: la más fina que use el contorno de los macizos en buena parte; las líneas más gruesas del contorno (la
    // de corte, la del solar) se conservan encima, así que el plano se ve igual aunque cada cara de un muro vaya con su línea
    const claseMuro = (() => { const t = new Map(); let tot = 0; for (const m of Ms) for (const h of m.aristas) { if (cubre(h)) continue; const k = h.e.s.clase + "|" + h.e.s.lw, L = dist(h.desde.p, h.hacia.p); t.set(k, (t.get(k) || 0) + L); tot += L; } let b = null, lw = Infinity; for (const [k, L] of t) { const [c, w] = k.split("|"); if (L >= 0.1 * tot && +w < lw) { lw = +w; b = c; } } return b || "l-0.13"; })();
    const lwMuro = +atrib({clase: claseMuro}).lw || 0.05;
    for (const w of dobles.muros) w.clase = claseMuro;
    let pilares = Ms.filter(esPilar), MsM = Ms.filter(m => !pilares.includes(m));
    const W = MsM.length ? murosDeMacizos(MsM, otrosL, claseMuro) : {muros: [], usados: []};
    // el machón entre dos ventanas parece un pilar, pero va en línea con la fachada y tiene su espesor: es un trozo de ese muro
    for (const m of pilares.slice()) {
      const W1 = murosDeMacizos([m], [], claseMuro).muros.filter(x => W.muros.some(w => {
        const e = ejeMuro(w), c = (w1 => { const v = ejeMuro(w1), [l, r] = carasMuro(w1), q = lerp(w1.a, w1.b, 0.5); return [q[0] + v.n[0] * (l + r) / 2, q[1] + v.n[1] * (l + r) / 2]; })(x), [wl, wr] = carasMuro(w);
        return Math.abs(cruz(e.u, ejeMuro(x).u)) < 0.01 && Math.abs(w.e - x.e) <= 5 && Math.abs(punto(sub(c, w.a), e.n) - (wl + wr) / 2) <= 5;
      }));
      if (W1.length !== 1) continue;
      W.muros.push(W1[0]); MsM.push(m); pilares = pilares.filter(x => x !== m);
    }
    // 2ª pasada: donde las caras del macizo no son paralelas (medianera irregular, cuña contra el muro viejo, armario metido en el
    // muro), las líneas de corte que quedan dentro del macizo también hacen de cara: el muro de verdad es lo cortado entre ellas,
    // y lo demás queda como polígono (relleno, contacto con el vecino)
    if (MsM.length) {
      // también las líneas finas interiores (la cara de la hoja de Ytong cuando detrás hay una cuña de relleno), pero con menos
      // prioridad que las de corte
      const cortada = h => h.e.s.lw >= 0.1 && !LIGERAS.test(h.e.s.clase) && h.e.s.cont !== false;
      const util = h => !LIGERAS.test(h.e.s.clase) && h.e.s.cont !== false && dist(h.desde.p, h.hacia.p) >= 100;
      for (const m of MsM) {
        const extraM = m.interiores.filter(util); if (!extraM.length) continue;
        let resto; try { resto = W.muros.length ? window.PC.difference(m.poli, ...W.muros.map(w => { const c = cuerpoMuro(w, W.muros); return [c.concat([c[0]])]; })) : m.poli; } catch (e) { continue; }
        for (const pol of resto) {
          const r0 = pol[0].slice(0, -1), A = Math.abs(areaC(r0)) - pol.slice(1).reduce((t, r) => t + Math.abs(areaC(r.slice(0, -1))), 0); if (A < 0.3e6) continue;
          const extra = [];
          for (const h of extraM) {
            const p = lerp(h.desde.p, h.hacia.p, 0.5); if (!dentro(p, r0) || pol.slice(1).some(r => dentro(p, r.slice(0, -1)))) continue;
            const o = {clase: claseMuro, _macizo: {poli: [pol]}, _fina: !cortada(h)};
            extra.push({o, p: h.desde.p, q: h.hacia.p}, {o, p: h.hacia.p, q: h.desde.p});
          }
          if (!extra.length) continue;
          const anillos = pol.map((r, k) => { let v = r.slice(0, -1); if ((k === 0) !== (areaC(v) > 0)) v = v.reverse(); return {t: "polilinea", cerrada: true, v, clase: claseMuro, _orientado: true, _macizo: {poli: [pol]}}; });
          const r2 = murosDesdeDibujo(anillos, otrosL, {saltoMax: 350, extra, finasEntreSi: !op._aCorte});
          for (const w of r2.muros) if (dist(w.a, w.b) >= Math.max(600, 2 * w.e)) W.muros.push(w);
          W.usados.push(...r2.usados);
        }
      }
      unirExtremos(W.muros);
    }
    const exteriorDe = w => {
      // la cara de un muro que da al exterior: la que mira a un borde exterior del dibujo (fuera de toda cara)
      const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w), m = [w.a[0] + u[0] * L / 2, w.a[1] + u[1] * L / 2];
      const fuera_ = p => !R.caras.some(f => f.tipo !== "macizo" && dentro(p, f.pts) && !(f.huecos || []).some(h => dentro(p, h.pts))) && !Ms.some(mm => mm.poli.some(pol => dentro(p, pol[0]) && !pol.slice(1).some(r => dentro(p, r))));
      const pI = [m[0] + n[0] * (oL + 50), m[1] + n[1] * (oL + 50)], pD = [m[0] + n[0] * (oR - 50), m[1] + n[1] * (oR - 50)];
      return fuera_(pI) ? "izq" : fuera_(pD) ? "der" : null;
    };
    // qué hay a cada lado de un muro, a 15 cm de su cara: "fuera" (nada dibujado), "vecino" (un recinto grande que no está
    // rodeado de muros: el solar o el edificio de al lado), "estancia" (un recinto de la casa) o "macizo" (otro muro que llega)
    const fracMac = new Map(); for (const f of R.caras) { let t = 0, mm = 0; for (const h of f.c) { const L = dist(h.desde.p, h.hacia.p); t += L; const g = caraDe.get(h.par); if (g && g.tipo === "macizo") mm += L; } fracMac.set(f, t ? mm / t : 0); }
    // recintos grandes dibujados como polígono cerrado (el solar, los edificios vecinos): si lo que hay al otro lado de la cara
    // está en uno que no contiene al muro, es el vecino
    const grandes = []; for (const o of objs) { if (!(o.t === "rect" || (o.t === "polilinea" && o.cerrada)) || LIGERAS.test(o.clase || "") || !continua(o)) continue; const P = o.t === "rect" ? esquinasRect(o) : poliAprox(o); if (P && Math.abs(areaC(P)) > 8e6) grandes.push(P); }
    const ladoDe = (w, s) => {
      const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w);
      const mid = [w.a[0] + u[0] * L / 2, w.a[1] + u[1] * L / 2], suyos = grandes.filter(P => dentro(mid, P));
      const votos = {};
      for (const t of [0.25, 0.5, 0.75]) {
        const m0 = [w.a[0] + u[0] * L * t, w.a[1] + u[1] * L * t];
        // si al otro lado sigue habiendo macizo (la cuña de la medianera, otra hoja), se mira más allá (hasta 1,5 m)
        let o = s > 0 ? oL + 150 : oR - 150, p, f;
        for (let paso = 0; paso < 16; paso++) {
          p = [m0[0] + n[0] * o, m0[1] + n[1] * o];
          f = R.caras.filter(f => dentro(p, f.pts) && !(f.huecos || []).some(h => dentro(p, h.pts))).sort((a, b) => a.A - b.A)[0];
          if (!f || f.tipo !== "macizo") break;
          o += s > 0 ? 100 : -100;
        }
        const ajeno = grandes.some(P => !suyos.includes(P) && dentro(p, P)) && !suyos.some(P => dentro(p, P));
        const k = ajeno ? "vecino" : !f ? "fuera" : f.tipo === "macizo" ? "macizo" : (f.tipo === "estancia" || fracMac.get(f) >= 0.3 || f.Aneta < 15e6) ? "estancia" : "vecino";
        votos[k] = (votos[k] || 0) + 1;
      }
      return Object.keys(votos).sort((a, b) => votos[b] - votos[a])[0];
    };
    const enMacizo = (mm, w) => [0.1, 0.3, 0.5, 0.7, 0.9].some(t => { const [oL, oR] = carasMuro(w), {n} = ejeMuro(w), q = lerp(w.a, w.b, t), o = (oL + oR) / 2, p = [q[0] + n[0] * o, q[1] + n[1] * o]; return mm.poli.some(pol => dentro(p, pol[0]) && !pol.slice(1).some(r => dentro(p, r))); });
    const enMac = p => Ms.some(mm => mm.poli.some(pol => dentro(p, pol[0]) && !pol.slice(1).some(r => dentro(p, r))));
    const ladoW = (w, sg) => w._med ? (sg > 0 ? "vecino" : "estancia") : ladoDe(w, sg);      // la medianera leída desde la línea del vecino ya sabe sus lados
    // medianeras: se leen desde la línea del vecino (línea de corte con el vecino a un lado y macizo al otro), no juntando trozos.
    // Es un solo muro de punta a punta, aunque por dentro lleve pegados armarios, cuñas u otros muros que parten su cara interior
    {
      const nuevas = [], paso = 25, E220 = ESP_MEDIANERA;
      for (const s of T) {
        if (!s.cont || s.lw < 0.1 || LIGERAS.test(s.clase)) continue;
        const L = dist(s.a, s.b); if (L < 600) continue;
        for (const sg of [1, -1]) {
          const A = sg > 0 ? s.a : s.b, B = sg > 0 ? s.b : s.a, u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = [-u[1], u[0]];      // vecino a la izquierda de A→B
          const P = (t, o) => [A[0] + u[0] * t + n[0] * o, A[1] + u[1] * t + n[1] * o];
          const masa = t => enMac(P(t, -40)) && enMac(P(t, -110)) && enMac(P(t, -180));
          // para no cortar la hoja donde el dibujo deja una pieza a línea fina (el arranque de una escalera): vale si es una franja de su ancho
          const hoja = t => masa(t) || [-40, -110, -180].every(o => { const p = P(t, o); return enMac(p) || R.caras.some(f => f.tipo === "objeto" && f.ligera < 0.3 && f.ancho >= 60 && f.ancho <= 260 && dentro(p, f.pts) && !(f.huecos || []).some(h => dentro(p, h.pts))); });
          const vecinoEn = t => ladoDe({a: P(t - 60, -110), b: P(t + 60, -110), e: 220, alin: "centro"}, 1) === "vecino" && !enMac(P(t, 20));
          const tramos = []; let ini = null, ult = null;
          for (let t = paso / 2; t < L; t += paso) { if (masa(t)) { if (ini === null) ini = t; ult = t; } else if (ini !== null && t - ult > 100) { tramos.push([ini, ult]); ini = null; } }
          if (ini !== null) tramos.push([ini, ult]);
          for (let [t0, t1] of tramos) {
            if (t1 - t0 < 300) continue;
            let v = 0, k = 0; for (let t = t0 + 60; t < t1; t += Math.max(100, (t1 - t0) / 12)) { k++; if (vecinoEn(t)) v++; }
            if (v < 0.5 * k) continue;
            t0 = t0 < paso ? 0 : t0 - paso / 2; t1 = t1 > L - paso ? L : t1 + paso / 2;
            // sigue más allá de la línea mientras siga la hoja (llega hasta el fondo de un encuentro)
            let x0 = t0, x1 = t1; while (t0 - x0 < 1500 && hoja(x0 - paso)) x0 -= paso; while (x1 - t1 < 1500 && hoja(x1 + paso)) x1 += paso;
            // caras de dentro dibujadas (la hoja del dibujo puede medir 209, 227…)
            const caras = new Map();
            for (const x of T) { if (!x.cont) continue; const d = sub(x.b, x.a), Lx = len(d); if (Lx < 100 || Math.abs(cruz(u, [d[0] / Lx, d[1] / Lx])) > 0.01) continue;
              const o = punto(sub(lerp(x.a, x.b, 0.5), A), n); if (o > -200 || o < -245) continue; const q0 = punto(sub(x.a, A), u), q1 = punto(sub(x.b, A), u), sol = Math.min(x1, Math.max(q0, q1)) - Math.max(x0, Math.min(q0, q1));
              if (sol > 100) { const c = Math.round(o * 2) / 2; caras.set(c, (caras.get(c) || 0) + sol); } }
            nuevas.push({t: "muro", a: r2(P(x0, 0)), b: r2(P(x1, 0)), e: E220, alin: "der", clase: claseMuro, aberturas: [], _med: true, _caras: [...caras].sort((p, q) => q[1] - p[1])});
          }
        }
      }
      // tramos de la misma línea que se tocan o se solapan: un solo muro
      nuevas.sort((p, q) => dist(q.a, q.b) - dist(p.a, p.b));
      for (let i = 0; i < nuevas.length; i++) for (let j = i + 1; j < nuevas.length; j++) {
        const w = nuevas[i], x = nuevas[j], {u, n, L} = ejeMuro(w), v = ejeMuro(x).u;
        if (Math.abs(cruz(u, v)) > 0.02 || punto(u, v) < 0 || Math.abs(punto(sub(lerp(x.a, x.b, 0.5), w.a), n)) > 15) continue;
        const t0 = punto(sub(x.a, w.a), u), t1 = punto(sub(x.b, w.a), u); if (t0 > L + 250 || t1 < -250) continue;
        const a = w.a; w.a = r2([a[0] + u[0] * Math.min(0, t0), a[1] + u[1] * Math.min(0, t0)]); w.b = r2([a[0] + u[0] * Math.max(L, t1), a[1] + u[1] * Math.max(L, t1)]);
        for (const c of x._caras) if (!w._caras.some(d => Math.abs(d[0] - c[0]) < 1)) w._caras.push(c);
        nuevas.splice(j, 1); j = i;
      }
      for (let i = nuevas.length - 1; i >= 0; i--) if (dist(nuevas[i].a, nuevas[i].b) < 600) nuevas.splice(i, 1);
      for (const w of nuevas) {
        const {u, n, L} = ejeMuro(w);
        W.muros = W.muros.filter(x => {
          const ex = ejeMuro(x), [oL, oR] = carasMuro(x); if (Math.abs(cruz(u, ex.u)) > 0.03) return true;
          const q = lerp(x.a, x.b, 0.5), c = [q[0] + ex.n[0] * (oL + oR) / 2, q[1] + ex.n[1] * (oL + oR) / 2], o = punto(sub(c, w.a), n); if (o > 0 || o < -260) return true;
          const t0 = punto(sub(x.a, w.a), u), t1 = punto(sub(x.b, w.a), u), sol = Math.min(L, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)); if (sol < 0.5 * ex.L) return true;
          for (const ab of x.aberturas || []) { const p = [x.a[0] + ex.u[0] * ab.pos, x.a[1] + ex.u[1] * ab.pos]; w.aberturas.push(Object.assign({}, ab, {pos: Math.round(punto(sub(p, w.a), u) * 1000) / 1000})); }
          return false;
        });
      }
      W.muros.push(...nuevas);
      // muros alineados del mismo espesor con macizo entre los dos: es el mismo muro (otro que llega en T le parte la cara)
      const cen = w => { const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w), o = (oL + oR) / 2; return {u, n, L, a: [w.a[0] + n[0] * o, w.a[1] + n[1] * o]}; };
      for (let otra = true; otra;) {
        otra = false;
        busca: for (const w of W.muros) for (const x of W.muros) {
          if (w === x || w._med || x._med || dist(x.a, x.b) > dist(w.a, w.b) || Math.abs(w.e - x.e) > 15 || (x.aberturas || []).length) continue;
          const c = cen(w), d = cen(x); if (Math.abs(cruz(c.u, d.u)) > 0.01) continue;
          const xb = [d.a[0] + d.u[0] * d.L, d.a[1] + d.u[1] * d.L], o = punto(sub(lerp(d.a, xb, 0.5), c.a), c.n); if (Math.abs(o) > 12) continue;
          const q = [punto(sub(d.a, c.a), c.u), punto(sub(xb, c.a), c.u)].sort((p, r) => p - r), g0 = q[0] > c.L ? c.L : q[1], g1 = q[0] > c.L ? q[0] : 0;
          let ok = g1 - g0 <= 600; for (let t = g0; ok && t < g1; t += 20) if (!enMac([c.a[0] + c.u[0] * t, c.a[1] + c.u[1] * t])) ok = false;
          if (!ok) continue;
          const n0 = Math.min(0, q[0]), n1 = Math.max(c.L, q[1]), a0 = w.a;
          for (const ab of w.aberturas || []) ab.pos = Math.round((ab.pos - n0) * 1000) / 1000;
          w.a = r2([a0[0] + c.u[0] * n0, a0[1] + c.u[1] * n0]); w.b = r2([a0[0] + c.u[0] * n1, a0[1] + c.u[1] * n1]);
          W.muros = W.muros.filter(y => y !== x); otra = true; break busca;
        }
      }
      // un muro que se queda corto (su cara interior la parte otro muro, un armario) sigue mientras siga su masa
      for (const w of W.muros) {
        if (w._med) continue;
        for (const ext of ["a", "b"]) {
          const {u, n} = ejeMuro(w), [oL, oR] = carasMuro(w), sg = ext === "a" ? -1 : 1, P0 = w[ext], e = oL - oR;
          const P = (t, o) => [P0[0] + u[0] * sg * t + n[0] * o, P0[1] + u[1] * sg * t + n[1] * o], om = (oL + oR) / 2;
          if (W.muros.some(x => { if (x === w) return false; const ex = ejeMuro(x), [xL, xR] = carasMuro(x), q = sub(P(0, om), x.a), t = punto(q, ex.u), o = punto(q, ex.n); return Math.abs(cruz(u, ex.u)) > 0.05 && t > -xL + xR && t < ex.L + xL - xR && o < xL + 5 && o > xR - 5; })) continue;
          let t = 0; while (t < 1500 && [0.12, 0.5, 0.88].every(k => enMac(P(t + 20, oR + e * k)))) t += 20;
          if (t < 20) continue;
          for (let i = 0; i < 20 && [0.12, 0.5, 0.88].every(k => enMac(P(t + 1, oR + e * k))); i++) t += 1;      // y lo que falte hasta el testero, al milímetro
          // un tabique se para en el trasdosado: solo lo atraviesa si sus dos caras están dibujadas hasta el fondo
          if (w.e < 150 && ![oL, oR].every(o => { const A = P(0, o); let c = 0; for (const s of T) { if (!s.cont) continue; const p = sub(s.a, A), q = sub(s.b, A); if (Math.abs(punto(p, n)) > 18 || Math.abs(punto(q, n)) > 18) continue; const p1 = punto(p, u) * sg, q1 = punto(q, u) * sg; c += Math.max(0, Math.min(t, Math.max(p1, q1)) - Math.max(0, Math.min(p1, q1))); } return c > 0.5 * t; })) continue;
          if (ext === "a") for (const ab of w.aberturas || []) ab.pos = Math.round((ab.pos + t) * 1000) / 1000;
          w[ext] = r2(P(t, 0));
        }
      }
      unirExtremos(W.muros);
      // locales húmedos: donde hay aparatos sanitarios junto a la cara
      const sanit = []; { const rec = o => { if (o.t === "grupo") return o.objetos.forEach(rec); if (/sanitar|aparato/i.test(o.clase || "")) { const P = o.t === "linea" ? [o.a, o.b] : o.t === "rect" ? esquinasRect(o) : o.t === "polilinea" ? poliAprox(o) : o.c ? [o.c] : []; if (P) sanit.push(...P); } }; objs.forEach(rec); }
      // grifos (circulito de 15-30 de radio con su caño, dos trazos cortos al lado): donde hay uno hay encimera, cocina o lavandería
      const grifos = []; { const arcos = [], cortas = []; const rec = o => { if (o.t === "grupo") return o.objetos.forEach(rec); if (o.t === "arco" && o.r >= 12 && o.r <= 32 && Math.abs(+o.barrido) >= 359) arcos.push(o.c); else if (o.t === "linea" && dist(o.a, o.b) >= 40 && dist(o.a, o.b) <= 260) cortas.push(lerp(o.a, o.b, 0.5)); }; objs.forEach(rec);
        for (const c of arcos) if (cortas.filter(m => dist(c, m) > 60 && dist(c, m) < 340).length >= 2) grifos.push(c); }
      const encimera = (w, sg) => { const {u, n, L} = ejeMuro(w), f = carasMuro(w)[sg > 0 ? 0 : 1]; return grifos.some(p => { const q = sub(p, w.a), t = punto(q, u), d = (punto(q, n) - f) * sg; return d > 0 && d < 900 && t > -3500 && t < L + 3500; }); };
      const cerca = (w, sg, t0, t1) => { const {u, n} = ejeMuro(w), [oL, oR] = carasMuro(w), f = sg > 0 ? oL : oR;
        return sanit.some(p => { const q = sub(p, w.a), t = punto(q, u), d = (punto(q, n) - f) * sg; if (t < t0 + 20 || t > t1 - 20 || d < -12 || d > 1600) return false;
          for (let x = 30; x < d - 10; x += 30) if (enMac([w.a[0] + u[0] * t + n[0] * (f + sg * x), w.a[1] + u[1] * t + n[1] * (f + sg * x)])) return false; return true; }); };
      // (en los tabiques también si el autor ya dibujó 15 de acabado en esa cara)
      const quinceEn = (w, sg) => { const {u, n, L} = ejeMuro(w), f = carasMuro(w)[sg > 0 ? 0 : 1]; let cara = false, t = 0; for (const s of T) { if (!s.cont) continue; const d = sub(s.b, s.a), Ls = len(d); if (Ls < 100 || Math.abs(cruz(u, [d[0] / Ls, d[1] / Ls])) > 0.012) continue;
          const o = (f - punto(sub(lerp(s.a, s.b, 0.5), w.a), n)) * sg; if (o < 13 || o > 17.5) continue; const p = punto(sub(s.a, w.a), u), q = punto(sub(s.b, w.a), u); t += Math.max(0, Math.min(L, Math.max(p, q)) - Math.max(0, Math.min(p, q))); } return t > 0.5 * L; };
      // tabique al que el dibujo le quita unos milímetros de una cara (líneas casi superpuestas): si hay línea de corte a 90 de la otra, es de 90
      if (op._aCorte) for (const w of W.muros) if (!w._med && w.e >= 74 && w.e < 86 && dist(w.a, w.b) >= 1000 && (w.alin || "centro") === "centro") {
        const {u, n, L} = ejeMuro(w); let ok = null;
        for (const sg of [1, -1]) { let t = 0; const o = sg * (90 - w.e / 2); for (const s of T) { if (!s.cont || s.lw < 0.1 || LIGERAS.test(s.clase)) continue; const p = sub(s.a, w.a), q = sub(s.b, w.a); if (Math.abs(punto(p, n) - o) > 1.5 || Math.abs(punto(q, n) - o) > 1.5) continue; t += Math.max(0, Math.min(L, Math.max(punto(p, u), punto(q, u))) - Math.max(0, Math.min(punto(p, u), punto(q, u)))); } if (t > 0.25 * L) ok = sg; }
        if (ok) { const d = ok * (90 - w.e) / 2; w.a = r2([w.a[0] + n[0] * d, w.a[1] + n[1] * d]); w.b = r2([w.b[0] + n[0] * d, w.b[1] + n[1] * d]); w.e = 90; }
      }
      for (const w of W.muros) if (!w._med && (w.e >= 84 && w.e <= 106 || w.e >= 214 && w.e <= 231)) { const L = dist(w.a, w.b), f = sg => cerca(w, sg, 0, L) || (quinceEn(w, sg) && (w.e < 150 || cerca(w, sg, -600, L + 600))), i = f(1), d = f(-1); if (i || d) w._mojado = [i, d]; }
      // patios: un muro de carga de 200 con 10 de revoco en una cara y 15 de acabado en la otra, sin nada delante de la cara de 10, da
      // a un patio (Enrique, 22-dic). Desde ahí se ve el resto: los demás muros que dan al mismo patio
      let daPatio = () => false;                                          // (muro, cara, tramo) → ese tramo de la cara da a un patio
      { const acabado = (w, sg, g0, g1) => { const {u, n, L} = ejeMuro(w), f = carasMuro(w)[sg > 0 ? 0 : 1]; let t = 0; for (const s of T) { if (!s.cont) continue; const d = sub(s.b, s.a), Ls = len(d); if (Ls < 100 || Math.abs(cruz(u, [d[0] / Ls, d[1] / Ls])) > 0.012) continue;
          const o = (f - punto(sub(lerp(s.a, s.b, 0.5), w.a), n)) * sg; if (o < g0 || o > g1) continue; const p = punto(sub(s.a, w.a), u), q = punto(sub(s.b, w.a), u); t += Math.max(0, Math.min(L, Math.max(p, q)) - Math.max(0, Math.min(p, q))); } return t > 0.5 * L; };
        const cosas = []; { const rec = o => { if (o.t === "grupo") return o.objetos.forEach(rec); const P = o.t === "rect" ? esquinasRect(o) : o.t === "polilinea" && o.cerrada ? poliAprox(o) : null; if (P && P.length > 2 && Math.abs(areaC(P)) < 8e6) cosas.push({P, c: cajaPts(P)}); }; objs.forEach(rec); }
        const ocupado = p => enMac(p) || cosas.some(x => p[0] > x.c[0] && p[0] < x.c[2] && p[1] > x.c[1] && p[1] < x.c[3] && dentro(p, x.P));
        const delante = (w, sg, d, paso, t0, t1) => { const {u, n, L} = ejeMuro(w), f = carasMuro(w)[sg > 0 ? 0 : 1], out = []; t0 = t0 || 0; t1 = t1 || L; for (let t = t0 + Math.min(150, (t1 - t0) / 2); t < t1; t += paso) out.push([w.a[0] + u[0] * t + n[0] * (f + sg * d), w.a[1] + u[1] * t + n[1] * (f + sg * d)]); return out; };
        const patio = [];
        for (const w of W.muros) if (!w._med && w.e >= 222 && w.e <= 229 && dist(w.a, w.b) >= 600) for (const sg of [1, -1]) {
          if (w._mojado && w._mojado[sg > 0 ? 0 : 1] || !acabado(w, sg, 7, 12.5) || !acabado(w, -sg, 13, 17.5)) continue;
          const q = [150, 400, 650, 900].flatMap(d => delante(w, sg, d, 200)); if (q.filter(ocupado).length > 0.15 * q.length) continue;
          (w._patio = w._patio || [false, false])[sg > 0 ? 0 : 1] = true; if (encimera(w, -sg)) (w._mojado = w._mojado || [false, false])[sg > 0 ? 1 : 0] = true; patio.push(...delante(w, sg, 250, 400));
        }
        if (patio.length) {
          const ejes = W.muros.map(w => { const {n} = ejeMuro(w), [oL, oR] = carasMuro(w), o = (oL + oR) / 2; return {w, a: [w.a[0] + n[0] * o, w.a[1] + n[1] * o], b: [w.b[0] + n[0] * o, w.b[1] + n[1] * o]}; });
          const corta = (p, q, a, b) => { const s = (x, y, z) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]); return s(p, q, a) * s(p, q, b) < 0 && s(a, b, p) * s(a, b, q) < 0; };
          daPatio = (w, sg, t0, t1) => {
            const P = delante(w, sg, 150, 300, t0, t1); let si = 0;
            for (const p of P) { const c = patio.filter(q => dist(p, q) < 12000); if (c.length && c.length > 0.7 * patio.filter(q => dist(p, q) < 20000).length && c.filter(q => !ejes.some(x => corta(p, q, x.a, x.b))).length > 0.6 * c.length) si++; }
            return si > 0.7 * P.length;
          };
          for (const w of W.muros) if (!w._med && w.e >= 150) for (const sg of [1, -1]) if (!(w._patio && w._patio[sg > 0 ? 0 : 1]) && daPatio(w, sg)) (w._patio = w._patio || [false, false])[sg > 0 ? 0 : 1] = true;
        } }
      // un «muro» de más de 330 con la cara de dentro de la fábrica dibujada a 205-217 de un lado y la de una hoja a 75-92 del otro no es un muro
      // macizo: es un muro de carga con un trasdosado y su cámara (un WC empotrado). El muro es la fábrica; si es la prolongación de otro, son uno
      for (const w of W.muros.slice()) {
        if (w._med || w.e < 330 || w.e > 700 || (w.aberturas || []).length) continue; const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w); if (L < 400) continue;
        const cubre = (o0, o1) => { let t = 0; for (const s of T) { if (!s.cont) continue; const p = sub(s.a, w.a), q = sub(s.b, w.a), a = punto(p, n), b = punto(q, n); if (Math.abs(a - b) > 4 || (a + b) / 2 < Math.min(o0, o1) || (a + b) / 2 > Math.max(o0, o1)) continue; const x = punto(p, u), y = punto(q, u); t = Math.max(t, Math.min(L, Math.max(x, y)) - Math.max(0, Math.min(x, y))); } return t > 0.7 * L; };
        for (const sg of [1, -1]) { const f = sg > 0 ? oL : oR, g = sg > 0 ? oR : oL; if (!cubre(f - sg * 205, f - sg * 217) || !cubre(g + sg * 75, g + sg * 92)) continue;
          const o = f - sg * 110, P = q => { const t = punto(sub(q, w.a), u); return r2([w.a[0] + u[0] * t + n[0] * o, w.a[1] + u[1] * t + n[1] * o]); }, a0 = w.a, b0 = w.b, na = P(a0), nb = P(b0);
          const sigue = W.muros.find(x => { if (x === w || x._med || Math.abs(x.e - 220) > 12) return false; const X = ejeMuro(x); if (Math.abs(cruz(u, X.u)) > 0.01) return false; const [xL, xR] = carasMuro(x), m = [x.a[0] + X.n[0] * (xL + xR) / 2, x.a[1] + X.n[1] * (xL + xR) / 2]; return Math.abs(punto(sub(m, w.a), n) - o) < 8 && [x.a, x.b].some(q => dist(q, na) < 300 || dist(q, nb) < 300); });
          const llega = W.muros.filter(x => x !== w && x !== sigue).flatMap(x => ["a", "b"].filter(k => (dist(x[k], a0) < 3 || dist(x[k], b0) < 3) && Math.abs(cruz(u, ejeMuro(x).u)) > 0.3).map(k => [x, k]));
          const Q = (t, x) => [a0[0] + u[0] * t + n[0] * x, a0[1] + u[1] * t + n[1] * x], c0 = f - sg * 150, c1 = g - sg * 3;      // de dentro del muro a la cara de la hoja
          (W.trasdos = W.trasdos || []).push({w: sigue || w, zona: [Q(-5, c0), Q(L + 5, c0), Q(L + 5, c1), Q(-5, c1)]});
          let eje = {p: na, u};
          if (sigue) { const X = ejeMuro(sigue), k = Math.min(dist(sigue.a, na), dist(sigue.a, nb)) < Math.min(dist(sigue.b, na), dist(sigue.b, nb)) ? "a" : "b", lejos = dist(sigue[k], na) > dist(sigue[k], nb) ? na : nb, t = punto(sub(lejos, sigue.a), X.u);
            if (k === "a") for (const ab of sigue.aberturas || []) ab.pos -= t; sigue[k] = r2([sigue.a[0] + X.u[0] * t, sigue.a[1] + X.u[1] * t]); W.muros.splice(W.muros.indexOf(w), 1); eje = {p: sigue.a, u: X.u}; }
          else { w.a = na; w.b = nb; w.e = 220; w.alin = "centro"; }
          for (const [x, k] of llega) { const X = ejeMuro(x), c = cruz(X.u, eje.u); const t = cruz(sub(eje.p, x[k]), eje.u) / c; x[k] = r2([x[k][0] + X.u[0] * t, x[k][1] + X.u[1] * t]); if (k === "a") for (const ab of x.aberturas || []) ab.pos -= t; }
          break; }
      }
      // la medianera cambia de acabado donde llega un tabique: cada local, el suyo (y el revoco si da al patio). Húmedo si hay aparatos o si el autor ya dibujó
      // 15 de acabado (cara a 15 de la hoja) en la mayor parte del tramo
      for (const w of W.muros.filter(x => x._med)) {
        const {u, n, L} = ejeMuro(w), par = [], perp = [];
        for (const s of T) { if (!s.cont) continue; const d = sub(s.b, s.a), Ls = len(d), c = Math.abs(cruz(u, [d[0] / Ls, d[1] / Ls])), A = [punto(sub(s.a, w.a), u), punto(sub(s.a, w.a), n)], B = [punto(sub(s.b, w.a), u), punto(sub(s.b, w.a), n)];
          if (c < 0.01 && Ls > 100 && !LIGERAS.test(s.clase)) { const o = (A[1] + B[1]) / 2; if (o < -190 && o > -235) par.push({o, t0: Math.min(A[0], B[0]), t1: Math.max(A[0], B[0])}); }
          else if (c > 0.9 && Ls >= 700) { const p = A[1] > B[1] ? A : B; if (p[1] < -195 && p[1] > -245) perp.push(p[0]); } }
        const cortes = [], medio = new Map();
        for (const x of W.muros) { if (x === w || x._med && Math.abs(cruz(u, ejeMuro(x).u)) < 0.05 || Math.abs(cruz(u, ejeMuro(x).u)) < 0.3) continue; for (const p of [x.a, x.b]) { const q = sub(p, w.a), t = punto(q, u), o = punto(q, n); if (o < 30 && o > -260 && t > 150 && t < L - 150) { cortes.push(t); medio.set(t, x.e / 2 / Math.max(0.3, Math.abs(cruz(u, ejeMuro(x).u)))); } } }
        perp.sort((p, q) => p - q); for (let i = 0; i + 1 < perp.length; i++) { const d = perp[i + 1] - perp[i]; if (d >= 55 && d <= 125) { const t = (perp[i] + perp[i + 1]) / 2; if (t > 150 && t < L - 150 && !cortes.some(c => Math.abs(c - t) < 130)) cortes.push(t), medio.set(t, d / 2); } }
        cortes.sort((p, q) => p - q);
        const lim = [0, ...cortes, L], tr = [];
        for (let i = 0; i + 1 < lim.length; i++) {
          const t0 = lim[i], t1 = lim[i + 1]; if (t1 - t0 < 1) continue; let k = 0, quince = 0;
          for (let t = t0 + 25; t < t1; t += 50) { k++; const c = par.filter(p => p.t0 <= t && p.t1 >= t).map(p => p.o); if (c.some(a => a < -222 && a > -230 && c.some(b => b - a > 13 && b - a < 17.5))) quince++; }
          const h = cerca(w, -1, t0, t1) || quince > 0.5 * k, p = !h && daPatio(w, -1, t0, t1); const z = tr[tr.length - 1]; if (z && z.h === h && z.p === p) z.t1 = t1; else tr.push({t0, t1, h, p});
        }
        if (tr.length === 1) { if (tr[0].h) w._humeda = true, w.e = 225; if (tr[0].p) w._patio = [false, true]; continue; }
        // el corte entre tramos cae a 3 mm de la cara del tabique que los separa, por dentro (el tabique llega entero a un solo tramo, y el resalte de 5 mm no se ve)
        const P = t => r2([w.a[0] + u[0] * t, w.a[1] + u[1] * t]), sep = tr.map((z, i) => i ? z.t0 + Math.max(25, (medio.get(z.t0) || 0) - 3) : 0).concat([L]);
        const trozos = tr.map((z, i) => Object.assign({}, w, {a: i ? P(sep[i]) : w.a, b: i + 1 < tr.length ? P(sep[i + 1]) : w.b, e: z.h ? 225 : 220, _humeda: z.h, _patio: z.p ? [false, true] : undefined, _med: true,
          aberturas: (w.aberturas || []).filter(ab => ab.pos >= sep[i] && ab.pos < sep[i + 1]).map(ab => Object.assign({}, ab, {pos: Math.round((ab.pos - sep[i]) * 1000) / 1000}))}));
        W.muros.splice(W.muros.indexOf(w), 1, ...trozos);
      }
      // el muro que atraviesa una medianera hasta su cara de dentro acaba en ella: si ese tramo se ha quedado en 220, los 5 mm de más asomarían
      for (const w of W.muros) if (w._med) { const {u, n, L} = ejeMuro(w); for (const x of W.muros) { if (x === w) continue; const X = ejeMuro(x), c = punto(X.u, n); if (Math.abs(c) < 0.3) continue;
        for (const [k, z] of [["a", "b"], ["b", "a"]]) { const o = punto(sub(x[k], w.a), n), t = punto(sub(x[k], w.a), u); if (t < 2 || t > L - 2 || o > -w.e - 1 || o < -w.e - 12 || punto(sub(x[z], w.a), n) < -w.e + 50) continue;
          const d = (-w.e - o) / c; x[k] = r2([x[k][0] + X.u[0] * d, x[k][1] + X.u[1] * d]); if (k === "a") for (const ab of x.aberturas || []) ab.pos -= d; } } }
    }
    // trasdosado: lo pegado a una medianera no es masa, es una hoja de Ytong de 70 con su acabado y una cámara detrás. La hoja va con el
    // muro (se mide y se exporta) y la cámara queda hueca. El grueso de la hoja se toma del dibujo si está; si no, 70 + 10
    const trasdosado = (w, r) => {
      // las rebabas de 1-2 mm a los lados de los tabiques que llegan a la hoja no son hoja
      { const {u} = ejeMuro(w), lat = W.muros.filter(x => x !== w && !(x.recrecido || []).length && Math.abs(cruz(u, ejeMuro(x).u)) > 0.3).flatMap(x => { const c = cuerpoMuro(x, W.muros), n = ejeMuro(x).n; return [[c[0], c[1]], [c[3], c[2]]].map(([a, b]) => [[[a[0] + n[0] * 2.5, a[1] + n[1] * 2.5], [b[0] + n[0] * 2.5, b[1] + n[1] * 2.5], [b[0] - n[0] * 2.5, b[1] - n[1] * 2.5], [a[0] - n[0] * 2.5, a[1] - n[1] * 2.5], [a[0] + n[0] * 2.5, a[1] + n[1] * 2.5]]]); });
        try { const g = lat.length ? window.PC.difference([r.concat([r[0]])], ...lat).filter(p => Math.abs(areaC(p[0].slice(0, -1))) > 5000) : []; if (g.length === 1 && g[0].length === 1) r = g[0][0].slice(0, -1); } catch (e) { /* tal cual */ } }
      const R0 = areaC(r) > 0 ? r : r.slice().reverse(), c = cuerpoMuro(w, W.muros), N = R0.length, lados = [];
      const toca = q => c.some((p, j) => distSeg(q, p, c[(j + 1) % c.length]) < 12), libres = [];
      for (let i = 0; i < N; i++) {
        const a = R0[i], b = R0[(i + 1) % N], L = dist(a, b); if (L < 1) continue; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1], u[0]], fuera = q => enMac([q[0] - n[0] * 15, q[1] - n[1] * 15]), q = lerp(a, b, 0.5);
        if (!toca(q)) { if (!fuera(q)) libres.push([a, b]); continue; }      // toca la medianera u otro muro: ahí no hay hoja
        let t0 = null; const K = Math.ceil(L / 5);                            // …salvo en lo que el lado sigue más allá del muro (la vuelta de la hoja en un hueco)
        for (let k = 0; k <= K; k++) { const p = lerp(a, b, (k + 0.5) / K), si = k < K && !toca(p) && !fuera(p); if (si && t0 === null) t0 = k / K; else if (!si && t0 !== null) { if ((k / K - t0) * L >= 40) libres.push([lerp(a, b, t0), lerp(a, b, k / K)]); t0 = null; } }
      }
      for (const [a, b] of libres) {
        const L = dist(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1], u[0]];
        let g = null, mejor = 0; for (const s of T) { const d = sub(s.b, s.a), Ls = len(d); if (Ls < 100 || Math.abs(cruz(u, [d[0] / Ls, d[1] / Ls])) > 0.02) continue; const o = punto(sub(lerp(s.a, s.b, 0.5), a), n); if (o < 60 || o > 115) continue;
          const t0 = punto(sub(s.a, a), u), t1 = punto(sub(s.b, a), u), sol = Math.min(L, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)); if (sol > mejor) { mejor = sol; g = o; } }
        lados.push({a, b, u, n, L, g: mejor > 0.4 * L ? g : null});
      }
      if (!lados.length) return null;
      const gs = lados.filter(l => l.g).map(l => l.g).sort((p, q) => p - q), g0 = gs.length ? gs[Math.floor(gs.length / 2)] : 80;
      // cada tira se prolonga en la esquina el grueso de la hoja vecina, no el suyo: así la de un tabique no asoma por detrás de la hoja en que apoya
      const tiras = lados.map(l => { const g = l.g || g0, gv = p => { const x = lados.find(m => m !== l && (dist(m.a, p) < 2 || dist(m.b, p) < 2)); return x ? x.g || g0 : g; }, e0 = gv(l.a), e1 = gv(l.b), P = (t, o) => [l.a[0] + l.u[0] * t + l.n[0] * o, l.a[1] + l.u[1] * t + l.n[1] * o], v = [P(-e0, -1), P(l.L + e1, -1), P(l.L + e1, g), P(-e0, g)]; return [v.concat([v[0]])]; });
      try {
        const base = [R0.concat([R0[0]])], piel = window.PC.intersection(base, window.PC.union(...tiras)), cam = window.PC.difference(base, piel).filter(p => { const A = Math.abs(areaC(p[0].slice(0, -1))), P = p[0].slice(0, -1).reduce((t, q, i, a) => t + dist(q, a[(i + 1) % a.length]), 0); return A > 0.03e6 && 2 * A / P > 20; });
        if (!cam.length || piel.some(p => p.length > 1)) return null;
        const piel2 = window.PC.difference(base, ...cam);                    // las astillas de cámara se quedan en la hoja
        return piel2.some(p => p.length > 1) ? null : {dibujada: gs.length > 0, piel: piel2.map(p => p[0].slice(0, -1).map(r2)), camaras: cam.map(p => p[0].slice(0, -1).map(r2))};
      } catch (e) { return null; }
    };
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
    const finos = new Set(), carasMovidas = [], fijadas = [];
    const dosCarasDeCorte = w => { const {u, n, L} = ejeMuro(w); return carasMuro(w).every(o => { let t = 0; for (const x of T) { if (!x.cont || x.lw < 0.1 || LIGERAS.test(x.clase)) continue; const p = sub(x.a, w.a), q = sub(x.b, w.a); if (Math.abs(punto(p, n) - o) > 6 || Math.abs(punto(q, n) - o) > 6) continue; t += Math.max(0, Math.min(L, Math.max(punto(p, u), punto(q, u))) - Math.max(0, Math.min(punto(p, u), punto(q, u)))); } return t >= 0.7 * L; }); };
    const aplica = (w, c) => {
      if (c.voltear) volteaMuro(w); for (const h of c.usadas || []) interioresUsadas.add(h), interioresUsadas.add(h.par); delete c.voltear; delete c.usadas;
      // medianera a su espesor: la cara del vecino (a la izquierda, ya volteado) pasa a ser la línea del muro
      const fija = c.fijaCara, eAntes = +w.e || 0;
      if (fija) { const {n} = ejeMuro(w), oL = carasMuro(w)[0]; w.a = r2([w.a[0] + n[0] * oL, w.a[1] + n[1] * oL]); w.b = r2([w.b[0] + n[0] * oL, w.b[1] + n[1] * oL]); w.alin = "der"; fijadas.push(w); }
      const mojado = c.mojado; delete c.mojado;
      delete c.fijaCara; Object.assign(w, c); w.e = Math.round(espesorCapas(capasMuro(w)) * 10) / 10;
      // si estaba dibujado sin los 5 mm del cerámico, crece hacia el cuarto húmedo (a la derecha, ya volteado): la cara seca no se mueve
      if (mojado && Math.abs(w.e - eAntes) > 3 && (w.alin || "centro") === "centro") {
        const {n} = ejeMuro(w), d = (eAntes - w.e) / 2, q = [w.a[0] + n[0] * eAntes / 2, w.a[1] + n[1] * eAntes / 2]; w.a = r2([w.a[0] + n[0] * d, w.a[1] + n[1] * d]); w.b = r2([w.b[0] + n[0] * d, w.b[1] + n[1] * d]);
        carasMovidas.push(Object.assign({w, a: q, oAntes: -eAntes, oAhora: -w.e, e: w.e}, ejeMuro(w)));
      }
      if (fija && Math.abs(w.e - eAntes) > 0.2) carasMovidas.push(Object.assign({w, a: w.a, oAntes: -eAntes, oAhora: -w.e, e: w.e}, ejeMuro(w)));
    };
    for (const w of W.muros) {
      const m = Ms.find(mm => enMacizo(mm, w));
      if (m) { const c = composicion(w, m, ladoW); if (c) aplica(w, c); }
      // las caras de dentro que había dibujadas (209, 227…) pasan a la de 220
      if (w._med) { for (const [o] of w._caras) if (Math.abs(o + w.e) > 0.2) carasMovidas.push(Object.assign({w, a: w.a, oAntes: o, oAhora: -w.e, e: w.e}, ejeMuro(w))); }
      delete w._med; delete w._caras; delete w._humeda; delete w._mojado; delete w._patio;
      // relleno: solo si el macizo ya estaba relleno (polígono cerrado con relleno); si eran líneas, el muro va a línea (en
      // «sencillo» se ve solo el perímetro, como estaba dibujado)
      if (m) { const ej = claseContorno(m), r = raizDe.get(ej) || ej, cerr = r && (r.t === "rect" || (r.t === "polilinea" && r.cerrada)); if (!(cerr && atrib(r).relleno)) w.relleno = null; }
      // un «muro» de menos de 85 mm que no es ningún tipo de la biblioteca (el tabique más fino es de 88) es otra cosa: un marco,
      // un vierteaguas, una banda de junta. Se queda como polígono.
      // (salvo que tenga las dos caras a línea de corte y sea largo: entonces es un tabique fino)
      if (!w.comp && !w.capas && (+w.e || 0) < 85 && !(op._aCorte && w.e >= 60 && dist(w.a, w.b) >= 1000 && dosCarasDeCorte(w))) { finos.add(w); continue; }
      w.id = nid(); nuevos.push(w);
    }
    // un tramo de la misma hoja que no se ha podido leer solo (a su lado hay un armario, una cuña: no se ve el vecino) pero sigue
    // en línea con una medianera es esa medianera
    for (const w of W.muros) {
      if (w.comp || w.capas || finos.has(w) || !(w.e >= 180 && w.e <= 260)) continue;
      const {u, n} = ejeMuro(w), [wL, wR] = carasMuro(w), q = lerp(w.a, w.b, 0.5), c0 = [q[0] + n[0] * (wL + wR) / 2, q[1] + n[1] * (wL + wR) / 2];
      const x = fijadas.find(x => { const ex = ejeMuro(x), o = punto(sub(c0, x.a), ex.n), t = punto(sub(c0, x.a), ex.u); return Math.abs(cruz(ex.u, u)) <= 0.02 && o <= 20 && o >= -x.e - 20 && t >= -800 && t <= ex.L + 800; });
      const m = x && Ms.find(mm => enMacizo(mm, w)); if (!m) continue;
      const vec = punto(u, ejeMuro(x).u) > 0 ? 1 : -1;                    // el vecino, al mismo lado que en la medianera de al lado
      const c = composicion(w, m, (ww, sg) => sg === vec ? "vecino" : "estancia"); if (c && c.papel === "medianera") aplica(w, c);
    }
    if (finos.size) { const resto = W.muros.filter(w => !finos.has(w)); W.muros.length = 0; W.muros.push(...resto); }
    // una medianera llevada a su espesor cambia de línea de referencia: se vuelven a unir los extremos (esquinas y T)
    if (carasMovidas.length) unirExtremos(W.muros);
    // la esquina de uno de hormigón con uno de Ytong no va a inglete: el de hormigón la ocupa entera y el otro llega a él
    const deHormigon = w => /Muro de hormigón/.test(w.comp || "");
    // la caja que lleva dentro (un registro de agua, dibujado como un rectángulo) va sin trama; el rectángulo sigue siendo el del dibujo
    for (const w of W.muros) if (deHormigon(w)) for (const o of objs) {
      const v = anilloObj(o); if (!v || v.length < 3) continue; const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w), A = Math.abs(areaC(v));
      if (A < 1e4 || A > 0.6 * L * w.e || !v.every(q => { const d = sub(q, w.a), t = punto(d, u), x = punto(d, n); return t > -2 && t < L + 2 && x < oL + 2 && x > oR - 2; })) continue;
      if (dist(v[0], v[v.length - 1]) < 0.01) v.pop(); w.camaras = (w.camaras || []).concat([v.map(r2)]);
    }
    for (const w of W.muros) if (deHormigon(w)) for (const [k, z] of [["a", "b"], ["b", "a"]]) {
      const {u} = ejeMuro(w), x = W.muros.find(y => y !== w && !deHormigon(y) && [y.a, y.b].some(q => dist(q, w[k]) < 3) && Math.abs(cruz(u, ejeMuro(y).u)) > 0.5); if (!x) continue;
      const X = ejeMuro(x), sg = k === "b" ? 1 : -1, c = punto(u, X.n) * sg, o = punto(sub(w[k], x.a), X.n), [xL, xR] = carasMuro(x), t = ((c > 0 ? xL : xR) - o) / c;
      if (t > 0.5) { w[k] = r2([w[k][0] + u[0] * sg * t, w[k][1] + u[1] * sg * t]); if (k === "a") for (const ab of w.aberturas || []) ab.pos += t; }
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
    // medianera que adelgazó al llevarla a su espesor (227 → 220): la franja entre la cara dibujada y la nueva deja de ser macizo
    // (la estancia gana esos milímetros), pero lo que estaba pegado a la cara dibujada (una cuña, un armario) sigue pegado al muro
    const adelgazo = new Map(carasMovidas.filter(c => c.oAntes < c.oAhora - 0.2).map(c => [c.w, c]));
    const franja = (c, t0, t1) => { const P = (t, o) => [c.a[0] + c.u[0] * t + c.n[0] * o, c.a[1] + c.u[1] * t + c.n[1] * o]; return [P(t0, c.oAhora + 0.5), P(t1, c.oAhora + 0.5), P(t1, c.oAntes - 0.5), P(t0, c.oAntes - 0.5)]; };
    const cuerpoExt = w => {
      const cp = cuerpoMuro(w, W.muros), c = adelgazo.get(w); if (!c) return cp;
      const d = c.oAntes - c.oAhora; return [[cp[0][0] + c.n[0] * d, cp[0][1] + c.n[1] * d], [cp[1][0] + c.n[0] * d, cp[1][1] + c.n[1] * d], cp[2], cp[3]];
    };
    const pegaAlMuro = (w, r) => {                    // un trozo pegado a la cara dibujada se alarga hasta la cara nueva del muro
      const c = adelgazo.get(w); if (!c) return r;
      const ts = r.map(p => punto(sub(p, c.a), c.u)), t0 = Math.max(Math.min(...ts), -c.e), t1 = Math.min(Math.max(...ts), c.L + c.e); if (t1 - t0 < 1) return r;
      try { const u = window.PC.union([r.concat([r[0]])], [franja(c, t0, t1).concat([franja(c, t0, t1)[0]])]); const g = u.map(x => x[0]).sort((x, y) => Math.abs(areaC(y)) - Math.abs(areaC(x)))[0]; return g ? g.slice(0, -1) : r; } catch (e) { return r; }
    };
    for (const m of MsM) {
      const tapado = W.muros.filter(w => enMacizo(m, w));
      for (const h of m.aristas) cubiertas.add(h), cubiertas.add(h.par);
      let resto = m.poli;
      if (tapado.length) { try { resto = window.PC.difference(m.poli, ...tapado.map(w => { const c = cuerpoExt(w); return [c.concat([c[0]])]; })); } catch (e) { resto = []; } }
      // el trasdosado de un muro de carga (visto arriba) se separa de las rebabas de 2-3 mm que quedan a lo largo de los muros (dibujados a 227, son de 225)
      for (const q of W.trasdos || []) if (tapado.includes(q.w)) { try {
        const z = q.zona.concat([q.zona[0]]), hoja = window.PC.difference(window.PC.intersection(m.poli, [z]), ...tapado.map(w => { const c = cuerpoExt(w); return [c.concat([c[0]])]; }));
        resto = window.PC.difference(resto, [z]).concat(hoja);
      } catch (e) { /* se queda como estaba */ } }
      for (const pol of resto) {
        const A = Math.abs(areaC(pol[0].slice(0, -1))) - pol.slice(1).reduce((s, r) => s + Math.abs(areaC(r.slice(0, -1))), 0);
        const P = pol.reduce((t, r) => t + r.slice(0, -1).reduce((x, q, i, a) => x + dist(q, a[(i + 1) % a.length]), 0), 0);
        if (A < 2500 || 2 * A / P < 8) continue;                                       // rebabas de las uniones y franjas de menos de 8 mm
        const ej = claseContorno(m), base = atributos(ej || {clase: claseMuro});
        base.relleno = null;                                                        // un resto de macizo no se rellena: no tapa lo que lleva dentro
        // contorno con líneas distintas (p. ej. la del solar, gruesa, en un lado): el polígono va sin línea y cada tramo del
        // contorno sale con la suya, para que se vea igual que antes
        if (!uniforme(m.aristas.filter(h => !cubre(h)))) { base.linea = "sin"; restoMixto.push({m, tapado}); }
        // resto pegado a un muro (la cuña de una medianera, el recrecido de una fachada): es parte de ese muro, se apunta en «muro»
        // para que cuente con él en las mediciones
        const pegado = tapado.map(w => { const c = cuerpoExt(w); let L = 0; const r = pol[0].slice(0, -1); for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], mm = lerp(a, b, 0.5); if (c.some((p, k) => k % 2 === 0 && distSeg(mm, p, c[(k + 1) % c.length]) < 1)) L += dist(a, b); } return {w, L}; })   // (contra sus caras, no contra el testero)
          .sort((x, y) => (y.w.papel === "medianera" && y.L >= 300) - (x.w.papel === "medianera" && x.L >= 300) || y.L - x.L)[0];
        // pegado a un muro y macizo (una cuña, un recrecido, un machón): es parte de ese muro (la medianera es un solo muro aunque
        // en un tramo sea más gruesa); el muro lo dibuja, lo mide y lo exporta con él
        // un armario metido en el muro es un hueco del muro, no masa: se distingue porque lleva cosas dibujadas dentro (el mueble,
        // las baldas); un machón es macizo, sin nada dentro
        const r0 = pol[0].slice(0, -1), Ldentro = m.interiores.reduce((t, h) => { const q = lerp(h.desde.p, h.hacia.p, 0.5); if (!dentro(q, r0) || r0.some((a, i) => distSeg(q, a, r0[(i + 1) % r0.length]) < 5)) return t; return t + dist(h.desde.p, h.hacia.p); }, 0);
        const armario = 2 * A / P > 250 && Ldentro >= 0.3 * P;
        const deLado = pegado && pegado.L >= 0.25 * P / 2;      // un marco o un tabique que solo toca el muro de punta no es parte suya
        // (contra otro muro de carga solo si la hoja del trasdosado está dibujada: el de una cisterna empotrada, por ejemplo)
        const tdOtro = pegado && pegado.L >= 300 && deLado && pegado.w.papel !== "medianera" && pegado.w.e >= 200 ? trasdosado(pegado.w, pegaAlMuro(pegado.w, r0).map(r2)) : null;
        if (pegado && pegado.L >= 300 && deLado && (pegado.w.papel === "medianera" || tdOtro && tdOtro.dibujada)) {
          const v = pegaAlMuro(pegado.w, r0).map(r2), td = tdOtro || trasdosado(pegado.w, v), w = pegado.w;
          w.recrecido = (w.recrecido || []).concat(td ? td.piel : [v]); if (td) {
            w.camaras = (w.camaras || []).concat(td.camaras);
            // las líneas de la hoja y de la cámara ya las dibuja el muro
            const enP = (p, r) => dentro(p, r), junto2 = (p, r) => r.some((q, i) => distSeg(p, q, r[(i + 1) % r.length]) < 3);
            for (const h of m.interiores) { const p = lerp(h.desde.p, h.hacia.p, 0.5); if (h.e.s.lw < 0.1 && (td.piel.some(r => enP(p, r) || junto2(p, r)) || td.camaras.some(r => junto2(p, r)))) interioresUsadas.add(h), interioresUsadas.add(h.par); }
          }
          continue;
        }
        if (pegado && pegado.L >= 300 && deLado && !armario) { (pegado.w.recrecido = pegado.w.recrecido || []).push(pegaAlMuro(pegado.w, r0).map(r2)); continue; }
        // armario metido en el muro: polígono aparte, pero dibujado con el muro (sin la línea entre los dos, que no estaba); su
        // contorno sale con las líneas que tenía. Con «Join to Wall» pasa a ser del muro.
        if (pegado && pegado.L >= 300 && deLado) { base.junto = pegado.w.id; if (base.linea !== "sin") { base.linea = "sin"; restoMixto.push({m, tapado}); } }
        nuevos.push(desde(Object.assign({id: nid(), t: "polilinea", cerrada: true, v: (base.junto ? pegaAlMuro(pegado.w, r0) : r0).map(r2)}, base), ej && ej.o));
        if (!tapado.length && A > 0.25e6) dudas.push({p: pol[0][0].slice(), t: "macizo de " + (A / 1e6).toFixed(2).replace(".", ",") + " m² que no se ha podido leer como muro: se deja como polígono"});
      }
    }
    // objetos cerrados → polilíneas cerradas (con la clase y el grosor de la línea que más contorno pone)
    const usadosOtros = new Set(W.usados);
    if (caj.some(c => !c.hoja.some(l => usadosOtros.has(l)))) return redibujar(todos, Object.assign({}, op, {_sinCajones: true}));     // no era una puerta: se queda dibujado como estaba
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
      if (esMacizo(h) && !cubre(h) && h.e.s.lw > lwMuro + 1e-9 && !deQuedan(h)) { libres.push(h.e); continue; }   // línea gruesa del contorno: encima del muro
      if (cubiertas.has(h) || cubiertas.has(h.par) || esMacizo(h) || usadosOtros.has(pseudo.get(h)) || deQuedan(h)) continue;
      libres.push(h.e);
    }
    const deQuedanS = s => (s.fuentes ? [...s.fuentes] : [s.o]).every(cerradoQueda);
    for (const e of G.sueltas) if (!deQuedanS(e.s) && !otrosL.some(l => l._e === e && usadosOtros.has(l))) libres.push(e);
    for (const s of T) if (!s.cont && !deQuedanS(s) && !usadosOtros.has(recorr.get(s))) libres.push({a: s.a, b: s.b, s});
    // las líneas que acababan en la cara de dentro de una medianera llevada a su espesor (o que eran esa cara) pasan a la cara nueva
    const aCaraNueva = e => {
      if (!carasMovidas.length) return e;
      let A = e.a, B = e.b; const d = sub(B, A), Ld = len(d); if (Ld < 1e-6) return e; const v = [d[0] / Ld, d[1] / Ld];
      for (const m of carasMovidas) {
        const mueve = p => {
          const t = punto(sub(p, m.a), m.u), o = punto(sub(p, m.a), m.n);
          if (Math.abs(o - m.oAntes) > 1.5 || t < -m.e - 5 || t > m.L + m.e + 5) return p;
          const dn = punto(v, m.n);
          if (Math.abs(cruz(m.u, v)) <= 0.02) return [p[0] + m.n[0] * (m.oAhora - m.oAntes), p[1] + m.n[1] * (m.oAhora - m.oAntes)];
          const k = (m.oAhora - o) / dn; return [p[0] + v[0] * k, p[1] + v[1] * k];
        };
        A = mueve(A); B = mueve(B);
      }
      return A === e.a && B === e.b ? e : Object.assign({}, e, {a: A, b: B});
    };
    for (const c of cadenas([...new Set(libres)].map(aCaraNueva))) {
      if (W.usados.includes(c.e.s.o) && c.e.s.o.t === "arco") continue;
      if (c.v.reduce((t, p, i) => i ? t + dist(p, c.v[i - 1]) : 0, 0) < 1) continue;   // restos de menos de 1 mm
      // una línea que dibujaban varios objetos (duplicados fundidos) se veía si lo hacía el de más arriba: va en su sitio
      nuevos.push(desde(Object.assign({id: nid(), t: "polilinea", cerrada: false, v: c.v.map(r2)}, atributos(c.e.s.o)), ultimo(c.es.flatMap(e => fuentesE(e)))));
    }
    // arcos: los de las puertas leídas se quitan (los dibuja la puerta); los demás se quedan como estaban
    const quitar = objs.filter(o => !fuera.includes(o) && !(o.t === "arco" && !W.usados.includes(o)) && !cerradoQueda(o)).concat([...dobles.usadas]); nuevos.push(...dobles.muros);
    const resumen = {lineas: S.length, cerrados, muros: W.muros.length + dobles.muros.length, puertas: W.muros.reduce((s, w) => s + w.aberturas.filter(a => a.tipo === "puerta").length, 0),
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
