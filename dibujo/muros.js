"use strict";
/* muros.js · muros, puertas, ventanas y huecos (BIM) de la app de dibujo arrova. Geometría y pintado, compartidos por la
   pantalla, el PDF, el SVG del servidor (Claude) y el paso a .vwx (que los convierte en muros, puertas, ventanas y
   espacios reales de Vectorworks).

   Muro: {t: "muro", a, b (eje), e (espesor), alin: "centro" | "izq" | "der" (el cuerpo a la izquierda o a la derecha de la
   línea dibujada, como la línea de control de Vectorworks), alt (altura; vacío = la de la capa), clase, relleno,
   aberturas: [{id, tipo: "puerta" | "ventana" | "hueco", pos (mm desde a hasta el centro), ancho, alto, antepecho,
   bisagra: "a" | "b" (lado de la jamba con las bisagras), abre: 1 | -1 (hacia la izquierda o la derecha de a→b), hojas: 1 | 2,
   mov (cómo se mueve una puerta; vacío = abatible): "vaiven" | "corredera" (por delante del muro) | "empotrada" (se guarda dentro)
   | "solapada" (hojas que se cruzan dentro del hueco, de 2 a 4) | "plegable"}]}. En las que corren o pliegan, bisagra es el lado al
   que se recogen y abre la cara del muro por la que van.
   Las uniones se resuelven solas: en L a inglete, en T hasta la cara del otro muro; el contorno se dibuja una vez por clase. */

const MURO = {alt: 2700, e: 300, puerta: {ancho: 800, alto: 2100}, ventana: {ancho: 1200, alto: 1200, antepecho: 900}, hueco: {ancho: 900, alto: 2100}};
const TOL_MURO = 2;                                           // mm: extremos que se tocan

/* ---- ejes y caras */
function ejeMuro(w) { const L = dist(w.a, w.b) || 1e-9, u = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L]; return {L, u, n: [-u[1], u[0]]}; }
// desplazamientos de las dos caras respecto a la línea dibujada (izquierda, derecha), con la normal izquierda de a→b
function carasMuro(w) { const e = +w.e || MURO.e; return w.alin === "izq" ? [e, 0] : w.alin === "der" ? [0, -e] : [e / 2, -e / 2]; }
const masN = (p, n, o) => [p[0] + n[0] * o, p[1] + n[1] * o];
function cruceRectas(p, u, q, v) { const den = u[0] * v[1] - u[1] * v[0]; if (Math.abs(den) < 1e-9) return null; const t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den; return [p[0] + u[0] * t, p[1] + u[1] * t]; }
function proyEje(w, p) { const {u, L} = ejeMuro(w); const t = (p[0] - w.a[0]) * u[0] + (p[1] - w.a[1]) * u[1]; return {t, L, d: Math.abs((p[0] - w.a[0]) * u[1] - (p[1] - w.a[1]) * u[0])}; }
// rectángulo del cuerpo sin uniones (selección, caja, imán)
function rectMuro(w, t0, t1) {
  const {u, n, L} = ejeMuro(w), [oL, oR] = carasMuro(w); if (t0 === undefined) { t0 = 0; t1 = L; }
  const A = [w.a[0] + u[0] * t0, w.a[1] + u[1] * t0], B = [w.a[0] + u[0] * t1, w.a[1] + u[1] * t1];
  return [masN(A, n, oR), masN(B, n, oR), masN(B, n, oL), masN(A, n, oL)];
}

/* ---- uniones: para cada extremo, el punto donde acaba cada cara */
function finCaras(w, extremo, lista) {
  const P = extremo === "a" ? w.a : w.b, {u: u0, n} = ejeMuro(w), u = extremo === "a" ? u0 : [-u0[0], -u0[1]];   // u: de P hacia dentro del muro
  const [oL, oR] = carasMuro(w), FL = masN(P, n, oL), FR = masN(P, n, oR);
  const otros = lista.filter(x => x !== w && x.t === "muro" && dist(x.a, x.b) > 1e-6);
  // en L: otro muro que acaba en el mismo punto
  const enL = otros.filter(x => dist(x.a, P) < TOL_MURO || dist(x.b, P) < TOL_MURO);
  if (enL.length === 1) {
    const x = enL[0], Q = dist(x.a, P) < TOL_MURO ? "a" : "b", {u: ux0, n: nx} = ejeMuro(x), ux = Q === "a" ? ux0 : [-ux0[0], -ux0[1]];
    const par = Math.abs(u[0] * ux[1] - u[1] * ux[0]) < 1e-3;
    if (!par) {
      const [xL, xR] = carasMuro(x);
      // cara interior: la que mira hacia el otro muro
      const izqDentro = n[0] * ux[0] + n[1] * ux[1] > 0, xIzqDentro = nx[0] * u[0] + nx[1] * u[1] > 0;
      const caraX = dentro_ => masN(P, nx, (dentro_ === xIzqDentro) ? xL : xR);
      const pL = cruceRectas(FL, u, caraX(izqDentro), ux), pR = cruceRectas(FR, u, caraX(!izqDentro), ux);
      if (pL && pR && dist(pL, P) < 20 * Math.max(+w.e || 0, +x.e || 0, 1) && dist(pR, P) < 20 * Math.max(+w.e || 0, +x.e || 0, 1)) return {L: pL, R: pR};
    }
    return {L: FL, R: FR};
  }
  if (enL.length > 1) {
    // tres o más muros en un punto: se alarga hasta la cara más lejana de los demás (la unión de cuerpos cierra el nudo)
    let tmax = 0; for (const x of enL) { const r = rectMuro(x); for (const q of r) { const t = -((q[0] - P[0]) * u[0] + (q[1] - P[1]) * u[1]); if (t > tmax) tmax = t; } }
    tmax = Math.min(tmax, Math.max(...enL.map(x => +x.e || 0)));
    return {L: [FL[0] - u[0] * tmax, FL[1] - u[1] * tmax], R: [FR[0] - u[0] * tmax, FR[1] - u[1] * tmax]};
  }
  // en T (o dibujado hasta la cara de otro): se alarga hasta la cara más lejana de ese muro
  for (const x of otros) {
    const pr = proyEje(x, P), [xL, xR] = carasMuro(x), {n: nx} = ejeMuro(x);
    if (pr.t < -TOL_MURO || pr.t > pr.L + TOL_MURO) continue;
    const s = (P[0] - x.a[0]) * nx[0] + (P[1] - x.a[1]) * nx[1];       // distancia con signo desde la línea de x
    if (s > xL + TOL_MURO || s < xR - TOL_MURO) continue;
    const cosA = Math.abs(u[0] * nx[0] + u[1] * nx[1]); if (cosA < 0.05) continue;   // paralelos: no es una T
    const {u: ux} = ejeMuro(x);
    const cara = (nx[0] * u[0] + nx[1] * u[1]) > 0 ? xR : xL;             // la cara del otro lado (hacia fuera de nuestro muro)
    const Q = masN(x.a, nx, cara);
    const pL = cruceRectas(FL, u, Q, ux), pR = cruceRectas(FR, u, Q, ux);
    if (pL && pR) return {L: pL, R: pR};
  }
  return {L: FL, R: FR};
}
// cuerpo del muro con sus uniones (polígono de 4 vértices)
function cuerpoMuro(w, lista) {
  lista = lista || [w];
  const A = finCaras(w, "a", lista), B = finCaras(w, "b", lista);
  return [A.R, B.R, B.L, A.L];
}
// huecos de las aberturas (rectángulos un poco más gruesos que el muro, para que corten limpio)
function rectAbertura(w, ab) {
  const {u, n} = ejeMuro(w), [oL, oR] = carasMuro(w), t0 = (+ab.pos || 0) - (+ab.ancho || 0) / 2, t1 = t0 + (+ab.ancho || 0), m = 1;
  const A = [w.a[0] + u[0] * t0, w.a[1] + u[1] * t0], B = [w.a[0] + u[0] * t1, w.a[1] + u[1] * t1];
  return [masN(A, n, oR - m), masN(B, n, oR - m), masN(B, n, oL + m), masN(A, n, oL + m)];
}

// puertas que corren: lo que ocupan recogidas. lados: las jambas hacia las que se guardan (una hoja, su lado; dos, los dos)
const PUERTA = {hoja: 40, aire: 20, solape: 50, cajon: 70};
const MOVS = ["vaiven", "corredera", "empotrada", "solapada", "plegable"];
const movDe = ab => ab.tipo === "puerta" && MOVS.includes(ab.mov) ? ab.mov : null;
const hojasDe = ab => movDe(ab) === "solapada" ? Math.min(4, Math.max(2, Math.round(+ab.hojas || 2))) : ab.hojas === 2 ? 2 : 1;
function ladosCorredera(w, ab) {
  const an = +ab.ancho || 0, t0 = (+ab.pos || 0) - an / 2, t1 = t0 + an, h = hojasDe(ab), r = an / h, largo = r + (movDe(ab) === "corredera" ? PUERTA.solape : 20);
  const izq = {jamba: t0, s: -1, r, desde: t0 - largo, hasta: t0}, der = {jamba: t1, s: 1, r, desde: t1, hasta: t1 + largo};
  return h === 2 ? [izq, der] : [ab.bisagra === "b" ? der : izq];
}
// grueso del cajón donde se guarda una empotrada: 70, o lo que deje el muro con 15 mm de forro por cada cara
function cajonDe(w) { const [oL, oR] = carasMuro(w), e = oL - oR; return Math.max(20, Math.min(PUERTA.cajon, e - 30)); }
// todo lo que una abertura quita al muro en planta: el hueco y, si la puerta se guarda dentro, su cajón (30 mm más hondo que la hoja)
function huecosAbertura(w, ab) {
  const out = [rectAbertura(w, ab)]; if (movDe(ab) !== "empotrada") return out;
  const {u, n} = ejeMuro(w), [oL, oR] = carasMuro(w), m = (oL + oR) / 2, g = cajonDe(w) / 2, P = (t, o) => [w.a[0] + u[0] * t + n[0] * o, w.a[1] + u[1] * t + n[1] * o];
  for (const l of ladosCorredera(w, ab)) { const x = l.s < 0 ? [l.desde - 10, l.jamba + 1] : [l.jamba - 1, l.hasta + 10]; out.push([P(x[0], m - g), P(x[1], m - g), P(x[1], m + g), P(x[0], m + g)]); }
  return out;
}

/* ---- símbolos de puertas, ventanas y huecos (líneas finas, como en una planta 1:50) */
function simbolosAbertura(w, ab) {
  const {u, n} = ejeMuro(w), [oL, oR] = carasMuro(w), an = +ab.ancho || 0, t0 = (+ab.pos || 0) - an / 2, t1 = t0 + an;
  const P = (t, o) => [w.a[0] + u[0] * t + n[0] * o, w.a[1] + u[1] * t + n[1] * o], out = [];
  const lin = (a, b, extra) => out.push(Object.assign({t: "linea", clase: "l-0.05", a, b}, extra || {}));
  if (ab.tipo === "ventana") {
    lin(P(t0, oL), P(t1, oL)); lin(P(t0, oR), P(t1, oR));                       // alféizar visto (bajo el corte)
    const m = (oL + oR) / 2, g = Math.min(15, Math.abs(oL - oR) / 6);
    lin(P(t0, m + g), P(t1, m + g)); lin(P(t0, m - g), P(t1, m - g));           // carpintería y vidrio
  } else if (ab.tipo === "hueco") {
    lin(P(t0, oL), P(t1, oL), {linea: "_dintel"}); lin(P(t0, oR), P(t1, oR), {linea: "_dintel"});   // dintel (por encima del corte)
  } else if (movDe(ab) && ab.mov !== "vaiven") {
    // las que corren se dibujan recogidas, con la hoja a línea fina y su recorrido a trazos, como en las plantas de Enrique
    const abre = ab.abre === -1 ? -1 : 1, m = (oL + oR) / 2, H = PUERTA.hoja, hojas = hojasDe(ab);
    const caja = (x0, x1, o0, o1) => { const q = [P(x0, o0), P(x1, o0), P(x1, o1), P(x0, o1)]; q.forEach((p, i) => lin(p, q[(i + 1) % 4])); };
    if (ab.mov === "solapada") {
      // cerrada: las hojas en dos carriles, alternadas (con cuatro, las dos del medio en el mismo), con 50 mm de solape
      const p = (an + (hojas === 4 ? 2 : hojas - 1) * PUERTA.solape) / hojas, g = Math.min(H, Math.abs(oL - oR) / 2 - 5);
      for (let i = 0; i < hojas; i++) { const x = t0 + i * p - (hojas === 4 ? [0, 1, 1, 2][i] : i) * PUERTA.solape, s = ((hojas === 4 ? i === 1 || i === 2 : i % 2) ? -1 : 1) * abre * (ab.bisagra === "b" ? -1 : 1); caja(x, x + p, m, m + s * g); }
    } else if (ab.mov === "plegable") {
      // a medio abrir, en acordeón: paneles de 60 cm como mucho, siempre en pareja, colgados de la guía
      const r = an / hojas, k = 2 * Math.max(1, Math.ceil(r / 1200 - 0.01)), p = r / k, c = p * 0.5, d = p * Math.sqrt(0.75);
      const pliega = (tj, s) => { let q = P(tj, m); for (let i = 1; i <= k; i++) { const z = P(tj + s * c * i, i % 2 ? m + abre * d : m); lin(q, z); q = z; } return tj + s * c * k; };
      const a = hojas === 2 || ab.bisagra !== "b" ? pliega(t0, 1) : t0, b = hojas === 2 || ab.bisagra === "b" ? pliega(t1, -1) : t1;
      lin(P(a, m), P(b, m), {linea: "_dintel"});
    } else {
      const g = ab.mov === "empotrada" ? Math.min(H, cajonDe(w) - 10) : H, o0 = ab.mov === "empotrada" ? m - g / 2 : abre > 0 ? oL + PUERTA.aire : oR - PUERTA.aire - g;
      for (const l of ladosCorredera(w, ab)) {
        caja(l.desde, l.hasta, o0, o0 + g);
        if (hojas === 2 && l.s > 0) continue;                                // dos hojas: un solo recorrido, de jamba a jamba
        const fin = hojas === 2 ? t1 : l.jamba - l.s * (l.r + (ab.mov === "corredera" ? PUERTA.solape : 0));
        lin(P(l.jamba, o0 + g / 2), P(fin, o0 + g / 2), {linea: "_dintel"});
      }
    }
  } else {
    const abre = ab.abre === -1 ? -1 : 1, cara = abre > 0 ? oL : oR, hojas = ab.hojas === 2 ? 2 : 1, r = an / hojas, vaiven = ab.mov === "vaiven";
    const hoja = (tb, haciaT) => {          // bisagra en la jamba tb; la hoja barre hacia haciaT
      const H = P(tb, cara), sgn = haciaT > tb ? 1 : -1, dirH = [n[0] * abre, n[1] * abre];
      const F = [H[0] + dirH[0] * r, H[1] + dirH[1] * r];
      lin(H, F);
      const a0 = grad(Math.atan2(dirH[1], dirH[0])), a1 = grad(Math.atan2(u[1] * sgn, u[0] * sgn));
      let ba = ((a1 - a0) % 360 + 540) % 360 - 180;
      out.push({t: "arco", clase: "l-0.05", c: H, r, ini: ba >= 0 ? a0 : a0 + ba, barrido: Math.abs(ba)});
      if (vaiven) { const H2 = P(tb, abre > 0 ? oR : oL), a2 = a0 + 180, b2 = -ba; out.push({t: "arco", clase: "l-0.05", c: H2, r, ini: b2 >= 0 ? a2 : a2 + b2, barrido: Math.abs(b2)}); }      // y hacia el otro lado
    };
    if (hojas === 2) { hoja(t0, t1); hoja(t1, t0); }
    else if (ab.bisagra === "b") hoja(t1, t0); else hoja(t0, t1);
  }
  return out;
}

/* ---- geometría de una lista de muros: cuerpos unidos por clase y relleno, menos los huecos */
const CACHE_MUROS = new Map();
function geoMuros(lista, conEstudio) {
  const muros = lista.filter(o => o.t === "muro" && !o._oculto && (conEstudio || !o.estudio) && dist(o.a, o.b) > 1e-6);
  if (!muros.length) return {grupos: [], simbolos: []};
  // polígonos «junto» a un muro (lo que queda de un macizo pegado al muro al redibujar: la parte irregular de una medianera, el
  // machón de una esquina): se dibujan con su muro, sin línea entre los dos
  const juntos = new Map(); for (const o of lista) if (o.junto && o.t === "polilinea" && o.cerrada && o.v && o.v.length > 2) (juntos.get(o.junto) || juntos.set(o.junto, []).get(o.junto)).push(o.v.map(q => [q[0], q[1]]));
  const clave = JSON.stringify(muros.map(w => [w.id, w.estudio, w.a, w.b, w.e, w.alin, w.clase, w.relleno, w.lw, w.linea, w.pluma, w.aberturas, w.recrecido, w.camaras, juntos.get(w.id)]));
  if (CACHE_MUROS.has(clave)) return CACHE_MUROS.get(clave);
  const grupos = new Map(), simbolos = [];
  const kw = w => JSON.stringify([w.clase, w.relleno, w.lw, w.linea, w.pluma]), claves = new Map(muros.map(w => [w, kw(w)])), varios = new Set(claves.values()).size > 1;
  for (const w of muros) {
    const k = claves.get(w);
    if (!grupos.has(k)) grupos.set(k, {ej: w, cuerpos: [], crudos: [], huecos: [], muros: []});
    const g = grupos.get(k); g.muros.push(w);
    const cp = cuerpoMuro(w, muros), c0 = [cp.concat([cp[0]])]; let c1 = [c0];
    // el que llega en T a un muro de otra clase se para en su cara: si no, se le vería cruzar por encima
    if (varios && typeof enT === "function") for (const v of muros) if (v !== w && claves.get(v) !== k && (enT(w, w.a, v, muros) || enT(w, w.b, v, muros))) { const cv = cuerpoMuro(v, muros); try { c1 = window.PC.difference(c1, [cv.concat([cv[0]])]).filter(p => { const c = cajaPts(p[0]); return Math.min(c[2] - c[0], c[3] - c[1]) > 1; }); } catch (e) { } }
    g.cuerpos.push(...c1); g.crudos.push(c0);
    for (const r of w.recrecido || []) if (r.length > 2) g.cuerpos.push([r.concat([r[0]])]), g.crudos.push([r.concat([r[0]])]);     // parte de espesor variable del mismo muro
    for (const r of juntos.get(w.id) || []) g.cuerpos.push([r.concat([r[0]])]), g.crudos.push([r.concat([r[0]])]);
    for (const ab of w.aberturas || []) { for (const ra of huecosAbertura(w, ab)) g.huecos.push([ra.concat([ra[0]])]); simbolos.push(...simbolosAbertura(w, ab).map(s => (s._de = w, s))); }
  }
  const out = {grupos: [], simbolos};
  // los huecos cortan todos los grupos (una puerta en un muro corta también el trozo del muro que lo cruza)
  const todosHuecos = [...grupos.values()].flatMap(g => g.huecos);
  for (const g of grupos.values()) {
    let poli = null;
    try { poli = window.PC.union(...g.cuerpos); if (todosHuecos.length) poli = window.PC.difference(poli, ...todosHuecos); } catch (e) { poli = g.cuerpos; }
    out.grupos.push({ej: g.ej, muros: g.muros, poli, crudos: g.crudos, huecos: todosHuecos});
  }
  if (CACHE_MUROS.size > 60) CACHE_MUROS.clear();
  CACHE_MUROS.set(clave, out);
  return out;
}
// polígonos de las estancias cerradas por los muros (sin contar los huecos): los agujeros de la unión de los cuerpos
function recintosMuros(lista) {
  const muros = lista.filter(o => o.t === "muro" && dist(o.a, o.b) > 1e-6); if (!muros.length) return [];
  let u; try { u = window.PC.union(...muros.map(w => [cuerpoMuro(w, muros).concat([cuerpoMuro(w, muros)[0]])]), ...muros.flatMap(w => (w.recrecido || []).concat(w.camaras || []).filter(r => r.length > 2).map(r => [r.concat([r[0]])]))); } catch (e) { return []; }
  const out = []; for (const pol of u) for (const r of pol.slice(1)) out.push(r.slice(0, -1).map(q => [r3(q[0]), r3(q[1])]));
  return out;
}

/* ---- 3D: los muros como extrusiones (la masa unida con sus huecos, más los antepechos y dinteles de las aberturas) */
function extrusionesMuros(lista, capa) {
  const muros = lista.filter(o => o.t === "muro" && !o.estudio && dist(o.a, o.b) > 1e-6); if (!muros.length) return [];
  const zc = +(capa && capa.cota) || 0, altC = +(capa && capa.altMuro) || MURO.alt, grupos = new Map(), out = [];
  for (const w of muros) { const k = (+w.alt || altC) + "|" + (+w.z0 || 0); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(w); }
  for (const [k, ws] of grupos) {
    const [alt, z0] = k.split("|").map(Number);
    let poli; try { poli = window.PC.union(...ws.map(w => { const c = cuerpoMuro(w, muros); return [c.concat([c[0]])]; })); const hs = ws.flatMap(w => (w.aberturas || []).flatMap(ab => huecosAbertura(w, ab).map(r => [r.concat([r[0]])]))); if (hs.length) poli = window.PC.difference(poli, ...hs); } catch (e) { continue; }
    for (const pol of poli) out.push({t: "extrusion", v: pol[0].slice(0, -1), huecos: pol.slice(1).map(r => r.slice(0, -1)), z0: zc + z0, h: alt, _muro: true, clase: ws[0].clase, relleno: ws[0].relleno});
    for (const w of ws) for (const ab of w.aberturas || []) {
      const {u, n} = ejeMuro(w), [oL, oR] = carasMuro(w), t0 = ab.pos - ab.ancho / 2, t1 = ab.pos + ab.ancho / 2;
      const A = [w.a[0] + u[0] * t0, w.a[1] + u[1] * t0], B = [w.a[0] + u[0] * t1, w.a[1] + u[1] * t1], v = [masN(A, n, oR), masN(B, n, oR), masN(B, n, oL), masN(A, n, oL)];
      const bajo = ab.tipo === "ventana" ? +ab.antepecho || 0 : 0, arriba = bajo + (+ab.alto || 0);
      if (bajo > 0) out.push({t: "extrusion", v, z0: zc + z0, h: Math.min(bajo, alt), _muro: true, clase: ws[0].clase, relleno: ws[0].relleno});
      if (arriba < alt) for (const q of [v].concat(huecosAbertura(w, ab).slice(1))) out.push({t: "extrusion", v: q, z0: zc + z0 + arriba, h: alt - arriba, _muro: true, clase: ws[0].clase, relleno: ws[0].relleno});
    }
  }
  return out;
}

// cuerpo de un muro con su recrecido (la parte de espesor variable: la cuña de una medianera): un solo contorno
function cuerpoCompleto(w, muros) {
  const c = cuerpoMuro(w, muros); if (!w.recrecido || !w.recrecido.length) return c;
  try { const u = window.PC.union([c.concat([c[0]])], ...w.recrecido.filter(r => r.length > 2).map(r => [r.concat([r[0]])])); if (u.length === 1) { const o = u[0][0].slice(0, -1); if (u[0].length > 1) o.huecos = u[0].slice(1).map(r => r.slice(0, -1)).filter(r => Math.abs(r.reduce((s, q, i) => s + q[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * q[1], 0)) > 2e3); return o; } } catch (e) {}      // (la cámara de un trasdosado es un hueco del cuerpo)
  return c;
}

/* ---- pintado */
function caminoAnillos(L, pol, T) { for (const anillo_ of pol) { anillo_.forEach((q, i) => i ? L.lineTo(T(q)) : L.moveTo(T(q))); L.close(); } }
// junta lo pegado a un muro (recrecidos, trasdosados y sus cámaras) con lo que tiene al lado, aunque entre los dos quede una rendija
// de décimas o de unos milímetros: a 1:100 sería una línea suelta en medio del muro. Solo cose los lados que tienen masa a las dos partes
function coseRendijas(poli, muros, g) {
  const piezas = muros.flatMap(w => (w.recrecido || []).concat(w.camaras || []).filter(r => r.length > 2)); if (!piezas.length) return poli;
  const masas = muros.map(w => cuerpoMuro(w, muros)).concat(piezas).map(v => ({v, c: cajaPts(v)})), en = p => masas.some(m => p[0] > m.c[0] && p[0] < m.c[2] && p[1] > m.c[1] && p[1] < m.c[3] && dentroPoli(p, m.v));
  const cose = [], r2 = q => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100];
  for (const v of piezas) {
    let A = 0; v.forEach((q, i) => { const s = v[(i + 1) % v.length]; A += q[0] * s[1] - s[0] * q[1]; }); const sg = A > 0 ? 1 : -1;
    v.forEach((a, i) => {
      const b = v[(i + 1) % v.length], L = dist(a, b); if (L < 1) return; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [u[1] * sg, -u[0] * sg], P = (t, o) => [a[0] + u[0] * t + n[0] * o, a[1] + u[1] * t + n[1] * o];
      const N = Math.max(2, Math.ceil(L / 40)), hasta = t => { for (let d = 1; d <= g; d += 2) if (en(P(t, d))) return d; return 0; };
      let t0 = null, dm = 0; for (let k = 0; k <= N; k++) { const t = Math.min(L - 0.5, Math.max(0.5, L * k / N)), d = k < N || t0 !== null ? hasta(t) : 0;
        if (d) { if (t0 === null) t0 = k ? t : 0; dm = Math.max(dm, d); }
        if ((!d || k === N) && t0 !== null) { const t1 = d ? L : L * (k - 1) / N; if (t1 - t0 > 5) { const q = [P(t0, -1), P(t1, -1), P(t1, dm), P(t0, dm)].map(r2); cose.push([q.concat([q[0]])]); } t0 = null; dm = 0; } }
    });
  }
  let out = poli; if (cose.length) try { out = window.PC.union(poli, ...cose); } catch (e) { for (const q of cose) try { out = window.PC.union(out, q); } catch (x) { } }
  return out.map(p => p.filter((an, i) => { if (!i) return true; let A = 0, L = 0; for (let j = 0; j + 1 < an.length; j++) { A += an[j][0] * an[j + 1][1] - an[j + 1][0] * an[j][1]; L += dist(an[j], an[j + 1]); } return Math.abs(A) / Math.max(L, 1e-9) >= g; }));      // y los agujeros más estrechos que g, fuera
}
// en «sencillo» (1:100) la masa construida es una sola: muros y tabiques son un continuo, sean de la clase que sean, con un único
// perímetro, sin cámaras ni rendijas, con la línea y el relleno del muro más grueso. Solo se separan los que llevan un relleno puesto a
// mano, otro tipo de línea u otro color (lo que se derriba, lo existente). La distinción, el apoyo del tabique en el muro, empieza en «intermedio» (1:50).
function gruposPintado(G, e, opDe) {
  const sen = w => typeof detalleDe === "function" && detalleDe(w, e) === "sencillo", out = [], M = new Map();
  for (const g of G.grupos) {
    const op = (opDe && opDe(g.ej)) || {}; if (op.oculto) continue;
    const at = atrib(g.ej); if (!g.muros.every(sen)) { out.push({g, op, at, lw: at.lw, ps: [g], cams: g.muros.filter(sen).flatMap(w => w.camaras || [])}); continue; }
    const rm = g.ej.relleno, propio = rm && !(rm.color && !rm.patron && !rm.trama && rm.color.every(c => c >= 250)), k = JSON.stringify([propio ? rm : 0, at.linea, at.pluma, op]), x = M.get(k), e_ = y => Math.max(...y.muros.map(w => +w.e || 0));
    if (x) { x.ps.push(g); x.lw = Math.max(x.lw, at.lw); if (e_(g) > e_(x.g)) { x.g = g; x.at = at; } } else { const y = {g, op, at, lw: at.lw, ps: [g], sen: true}; M.set(k, y); out.push(y); }
  }
  const cache = G._sen || (G._sen = new Map());
  return out.map(x => {
    const muros = x.ps.length > 1 ? x.ps.flatMap(g => g.muros) : x.g.muros; let poli = x.g.poli;
    if (x.cams && x.cams.length) try { poli = window.PC.union(poli, ...x.cams.map(c => [c.concat([c[0]])])); } catch (y) { }
    if (x.sen) {
      const k = e + "|" + x.ps.map(g => G.grupos.indexOf(g)).join(); poli = cache.get(k);
      if (!poli) { const cams = muros.flatMap(w => w.camaras || []); try { poli = window.PC.union(...x.ps.flatMap(g => x.ps.length > 1 ? g.crudos : [g.poli]), ...cams.map(c => [c.concat([c[0]])])); if (x.ps.length > 1) {
          const todos = G.grupos.flatMap(g => g.muros), ajenos = todos.filter(v => !muros.includes(v) && muros.some(w => enT(w, w.a, v, todos) || enT(w, w.b, v, todos))).map(v => { const c = cuerpoMuro(v, todos); return [c.concat([c[0]])]; });
          const q = x.g.huecos.concat(ajenos); if (q.length) poli = window.PC.difference(poli, ...q).filter(p => { const c = cajaPts(p[0]); return Math.min(c[2] - c[0], c[3] - c[1]) > 1; });
        } } catch (y) { poli = x.ps.flatMap(g => g.poli); } poli = coseRendijas(poli, muros, Math.min(20, 0.15 * e)); cache.set(k, poli); }
    }
    return {op: x.op, at: x.at, lw: x.lw, muros, poli, sen: x.sen};
  });
}
// contorno de un grupo sin los tramos en que toca a otro (el tabique de una clase contra el muro de otra): ahí no hay borde, la masa sigue
const CACHE_TRAZOS = new WeakMap();
function trazosContorno(g, grupos) {
  const anillos = g.poli.flatMap(p => p.map(a => ({cerrado: true, v: a.slice(0, -1)})));
  const otros = g.sen ? [] : grupos.filter(x => x !== g && x.poli !== g.poli && !x.sen); if (!otros.length) return anillos;
  const c0 = CACHE_TRAZOS.get(g.poli); if (c0 && c0.n === otros.length && c0.o.every((p, i) => p === otros[i].poli)) return c0.r;
  const E = otros.flatMap(x => x.poli.flatMap(p => p.flatMap(a => a.slice(0, -1).map((q, i) => [q, a[i + 1]])))), out = [];
  for (const {v} of anillos) {
    const trozos = []; let alguno = false;
    v.forEach((a, i) => {
      const b = v[(i + 1) % v.length], L = dist(a, b); if (L < 1e-6) return; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let libres = [[0, L]];
      for (const [p, q] of E) {
        const t0 = (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1], t1 = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1]; if (t0 <= t1 || t0 < 0.5 || t1 > L - 0.5) continue;      // solo lados enfrentados (sentido contrario)
        if (Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]) > 0.5 || Math.abs((q[0] - a[0]) * u[1] - (q[1] - a[1]) * u[0]) > 0.5) continue;
        alguno = true; libres = libres.flatMap(([x, y]) => [[x, Math.min(y, t1)], [Math.max(x, t0), y]].filter(z => z[1] - z[0] > 0.5));
      }
      for (const [x, y] of libres) trozos.push([[a[0] + u[0] * x, a[1] + u[1] * x], [a[0] + u[0] * y, a[1] + u[1] * y]]);
    });
    if (!alguno) { out.push({cerrado: true, v}); continue; }
    const cad = []; for (const [a, b] of trozos) { const z = cad[cad.length - 1]; if (z && dist(z[z.length - 1], a) < 0.6) z.push(b); else cad.push([a, b]); }
    if (cad.length > 1 && dist(cad[cad.length - 1][cad[cad.length - 1].length - 1], cad[0][0]) < 0.6) cad[0] = cad.pop().concat(cad[0].slice(1));
    out.push(...cad.map(v => ({cerrado: false, v})));
  }
  CACHE_TRAZOS.set(g.poli, {n: otros.length, o: otros.map(x => x.poli), r: out});
  return out;
}
function pintaMuros(L, lista, T, k, e, opDe, conEstudio) {
  const G = geoMuros(lista, conEstudio); if (!G.grupos.length) return;
  escalaPintado = e;
  const conCapas = typeof pintaCapasMuros === "function";       // materiales.js: capas de los muros en detalle (1:50)
  if (conCapas) pintaCapasMuros(L, lista.filter(o => o.t === "muro" && (conEstudio || !o.estudio)), T, k, e, opDe);
  const lista_ = gruposPintado(G, e, opDe);
  for (const g of lista_) {
    const {op, at} = g, col = op.color || at.pluma, r = at.relleno;
    // con capas (materiales.js) el relleno de la clase solo va en los muros sin composición del grupo
    let polR = g.poli;
    if (conCapas && g.muros.some(w => usaCapas(w, e))) {
      const sin = g.muros.filter(w => !usaCapas(w, e)), todos = lista.filter(o => o.t === "muro" && dist(o.a, o.b) > 1e-6);
      polR = [];
      const con = todos.filter(w => usaCapas(w, e)), cu = w => { const c = cuerpoMuro(w, todos); return [c.concat([c[0]])]; };
      if (sin.length) { try { polR = window.PC.intersection(g.poli, window.PC.union(...sin.map(cu))); if (con.length) polR = window.PC.difference(polR, ...con.map(cu)); } catch (x) { polR = []; } }
    }
    if (r && !op.sinRelleno && polR.length) {
      if (r.trama && L.trama) { const c = cajaPts(polR.flat(2)); for (const pol of polR) { caminoAnillos(L, pol, T); L.trama(r.trama, c, e); } }
      else if (r.trama) {
        const caja = cajaPts(polR.flat(2)), lin = lineasTrama(r.trama, caja, e);
        for (const pol of polR) {
          caminoAnillos(L, pol, T); L.save(); L.clip();
          if (lin === null) L.fillSolid(op.color ? [150, 170, 255] : [205, 205, 205]);
          else for (const [a, b, lw, c] of lin) { L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(Math.max(lw || 0.05, 0.05) * k * FAC.grosor, null, op.color || (c && c.length ? c : [0, 0, 0]), true); }
          L.restore();
        }
      } else if (r.color) for (const pol of polR) { caminoAnillos(L, pol, T); L.fillSolid(op.color ? mezcla(op.color, 0.25) : (r.patron ? mezcla(r.color, 0.5) : r.color)); }
    }
    const gu = guionesDe(at.linea);
    if (gu !== "sin") for (const c of trazosContorno(g, lista_)) { c.v.forEach((q, i) => i ? L.lineTo(T(q)) : L.moveTo(T(q))); if (c.cerrado) L.close(); L.stroke(g.lw * k * FAC.grosor, gu ? gu.map(x => x * k * FAC.tipo) : null, col); }
    // junta entre el muro y su recrecido (la cara de la hoja contra la cuña): línea fina, como estaba dibujada
    // (en «sencillo» no: ahí el muro es solo su perímetro)
    if (gu !== "sin") for (const w of g.muros) if (w.recrecido && w.recrecido.length && !(typeof detalleDe === "function" && detalleDe(w, e) === "sencillo")) {
      const c = cuerpoMuro(w, G.grupos.flatMap(x => x.muros));
      for (const r of w.recrecido) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], mm = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (c.some((q, j) => distSeg(mm, q, c[(j + 1) % c.length]) < 1)) { L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(0.05 * k * FAC.grosor, null, col); } }
    }
  }
  // el apoyo de un tabique en el muro al que llega, cuando alguno de los dos no tiene composición (con ella lo dibujan sus capas)
  if (conCapas) { const todos = G.grupos.flatMap(x => x.muros); for (const w of todos) if (detalleDe(w, e) !== "sencillo") for (const p of [w.a, w.b]) {
    const v = todos.find(x => x !== w && enT(w, p, x, todos)); if (!v) continue;
    const op = (opDe && opDe(w)) || {}, {u, n} = ejeMuro(w), E = ejeMuro(v), s = (u[0] * E.n[0] + u[1] * E.n[1]) * (p === w.a ? 1 : -1); if (op.oculto || Math.abs(s) < 0.2) continue;
    const [vL, vR] = carasMuro(v), [oL, oR] = carasMuro(w), N = usaCapas(v, e) && nucleoMuro(v);
    if (N && usaCapas(w, e) && Math.abs(s > 0 ? N.o1 - vL : N.o2 - vR) > 0.5 || usaCapas(w, e) && usaCapas(v, e) && familia(w) === familia(v)) continue;      // (o cuando ese muro no lleva acabado por ahí: uno de hormigón)
    const o = s > 0 ? (N ? N.o1 : vL) : (N ? N.o2 : vR), Q = x => cruceRectas(masN(w.a, n, x), u, masN(v.a, E.n, o), E.u), a = Q(oL), b = Q(oR);
    if (a && b) { L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(0.05 * k * FAC.grosor, null, op.color || atrib(w).pluma); }
  } }
  for (const s of G.simbolos) {
    const op = (opDe && opDe(s._de)) || {}; if (op.oculto) continue;
    const at = atrib(s), col = op.color || at.pluma;
    caminoObj(L, s, T);
    L.stroke(at.lw * k * FAC.grosor, s.linea === "_dintel" ? [1.2 * k * FAC.tipo, 0.8 * k * FAC.tipo] : null, col);
  }
}

function dentroPoli(p, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
/* uniones de muros sueltos: cada extremo que queda cerca del eje de otro muro se alarga (o recorta) hasta él (L y T); si el
   otro acaba también ahí, se alarga el otro (L). Si un muro mueve su extremo «a», sus aberturas se corren lo mismo. */
// ¿sigue el muro por ese extremo en otro alineado con él? (una medianera que cambia de acabado): ahí no hay esquina que resolver
function sigueEn(w, ext, lista) {
  const {u} = ejeMuro(w), P = w[ext];
  return lista.some(x => x !== w && x.t === w.t && (dist(x.a, P) < TOL_MURO || dist(x.b, P) < TOL_MURO) && (() => { const e = ejeMuro(x), q = dist(x.a, P) < TOL_MURO ? 1 : -1; return Math.abs(u[0] * e.u[1] - u[1] * e.u[0]) < 1e-3 && (u[0] * e.u[0] + u[1] * e.u[1]) * q * (ext === "b" ? 1 : -1) > 0; })());
}
function unirExtremos(segs) {
  const mueve = (w, ext, P) => {
    if (sigueEn(w, ext, segs)) return;
    if (ext === "a" && w.aberturas && w.aberturas.length) { const {u} = ejeMuro(w), dt = (w.a[0] - P[0]) * u[0] + (w.a[1] - P[1]) * u[1]; for (const ab of w.aberturas) ab.pos = r3(ab.pos + dt); }
    w[ext] = P;
  };
  for (const s of segs) for (const ext of ["a", "b"]) {
    let mejor = null;
    for (const x of segs) {
      if (x === s) continue; const {u} = ejeMuro(s), {u: v} = ejeMuro(x); if (Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.05) continue;
      const X = cruceRectas(s.a, u, x.a, v); if (!X) continue;
      const P = s[ext], d = dist(P, X), lim = Math.max(s.e, x.e) * 0.75 + 5; if (d > lim) continue;
      const tx = proyEje(x, X).t; if (tx < -x.e || tx > ejeMuro(x).L + x.e) continue;
      if (!mejor || d < mejor.d) mejor = {d, X, x, tx};
    }
    if (mejor) {
      const P = [r3(mejor.X[0]), r3(mejor.X[1])]; mueve(s, ext, P);
      const x = mejor.x, Lx = ejeMuro(x).L;
      if (mejor.tx < x.e * 0.75 + 5 && mejor.tx > -x.e - 5) mueve(x, "a", P.slice()); else if (mejor.tx > Lx - x.e * 0.75 - 5 && mejor.tx < Lx + x.e + 5) mueve(x, "b", P.slice());
    }
  }
}

/* ---- muros desde el dibujo 2D: parejas de aristas paralelas y enfrentadas de los polígonos cerrados (la «estructura»);
   los arcos de puerta y las líneas de vidrio que hay en los huecos se convierten en puertas y ventanas */
// puertas que no giran, tal como se dibujan (las mismas convenciones de simbolosAbertura): entre dos tramos de muro, de t0 a t1.
// Plegable: paneles oblicuos iguales en acordeón desde la jamba. Corredera por delante: la hoja, un rectángulo fino pegado a una
// cara al lado del hueco. Empotrada: esa hoja, dentro del muro. Solapadas: hojas finas en dos carriles que cubren el hueco
function puertaDibujada(s, t0, t1, objs, disc) {
  const {u, n} = ejeMuro(s), [oL, oR] = carasMuro(s), m = (oL + oR) / 2, g = t1 - t0, loc = q => { const d = [q[0] - s.a[0], q[1] - s.a[1]]; return [d[0] * u[0] + d[1] * u[1], d[0] * n[0] + d[1] * n[1]]; };
  const S = [], ALC = 1.4 * g + 100;
  for (const o of objs) {
    const P = o.t === "linea" ? [o.a, o.b] : o.t === "rect" ? [o.a, [o.b[0], o.a[1]], o.b, [o.a[0], o.b[1]], o.a] : o.t === "polilinea" && !o.v.some(v => v[2]) ? (o.cerrada ? o.v.concat([o.v[0]]) : o.v) : null;
    if (!P) continue;
    for (let i = 1; i < P.length; i++) { const p = loc(P[i - 1]), q = loc(P[i]); if (Math.max(p[0], q[0]) < t0 - ALC || Math.min(p[0], q[0]) > t1 + ALC || Math.min(Math.abs(p[1] - m), Math.abs(q[1] - m)) > s.e / 2 + 900) continue; S.push({o, p, q, d: disc(o)}); }
  }
  const de = l => [...new Set(l.map(x => x.o))], tramo = x => [Math.min(x.p[0], x.q[0]), Math.max(x.p[0], x.q[0])];
  const recorridos = (a, b) => S.filter(x => x.d && Math.abs(x.p[1] - x.q[1]) < 5 && x.p[1] > a && x.p[1] < b && tramo(x)[1] > t0 - 5 && tramo(x)[0] < t1 + 5);
  const base = {tipo: "puerta", alto: MURO.puerta.alto};
  // plegable
  const ob = S.filter(x => !x.d && Math.abs(x.p[0] - x.q[0]) > 60 && Math.abs(x.p[1] - x.q[1]) > 60 && Math.hypot(x.p[0] - x.q[0], x.p[1] - x.q[1]) < 800);
  const acordeon = tj => {
    const L = []; let q = null, lar = 0;
    for (;;) { const x = ob.find(z => !L.includes(z) && [z.p, z.q].some(k => q ? Math.hypot(k[0] - q[0], k[1] - q[1]) < 8 : Math.abs(k[0] - tj) < 40 && k[1] < oL + 40 && k[1] > oR - 40) && (!lar || Math.abs(Math.hypot(z.p[0] - z.q[0], z.p[1] - z.q[1]) - lar) < 0.12 * lar)); if (!x) break;
      const cab = k => q ? Math.hypot(k[0] - q[0], k[1] - q[1]) < 8 : Math.abs(k[0] - tj) < 40; lar = Math.hypot(x.p[0] - x.q[0], x.p[1] - x.q[1]); q = cab(x.p) ? x.q : x.p; L.push(x); }
    if (L.length < 2 || L.length % 2 || Math.abs(L.length * lar - g) > 0.12 * g && Math.abs(2 * L.length * lar - g) > 0.12 * g) return null;
    const pico = L.flatMap(x => [x.p[1], x.q[1]]).reduce((k, z) => Math.abs(z - m) > Math.abs(k - m) ? z : k, m); return {L, abre: pico > m ? 1 : -1};
  };
  const fa = acordeon(t0), fb = acordeon(t1), f = fa || fb;
  if (f) return {ab: Object.assign({ancho: Math.round(g), mov: "plegable", hojas: fa && fb ? 2 : 1, bisagra: fa ? "a" : "b", abre: f.abre}, base), usar: de(f.L.concat(fa && fb ? fb.L : [], recorridos(oR - 5, oL + 5)))};
  // hojas: rectángulos finos (15-70 mm) a lo largo del muro
  const lon = S.filter(x => !x.d && Math.abs(x.p[1] - x.q[1]) < 3 && Math.abs(x.p[0] - x.q[0]) > 1), junta_ = new Map();
  for (const x of lon) { const k = Math.round(x.p[1] / 3); let c = null; for (const j of [k - 1, k, k + 1]) if (junta_.has(j)) c = junta_.get(j); if (!c) junta_.set(k, c = []); c.push(x); }
  const largas = [];                                                         // las aristas pueden venir partidas: se juntan las seguidas
  for (const c of junta_.values()) { c.sort((x, y) => tramo(x)[0] - tramo(y)[0]); let r = null; for (const x of c) { const [a, b] = tramo(x); if (r && a < r.b + 2) { r.b = Math.max(r.b, b); r.l.push(x); } else largas.push(r = {a, b, o: (x.p[1] + x.q[1]) / 2, l: [x]}); } }
  const cortas = S.filter(x => !x.d && Math.abs(x.p[0] - x.q[0]) < 3 && Math.abs(x.p[1] - x.q[1]) > 5), hojas = [];
  for (const x of largas) for (const y of largas) {
    const d = y.o - x.o; if (d < 15 || d > 70) continue; const a = Math.max(x.a, y.a), b = Math.min(x.b, y.b); if (b - a < 0.2 * g || b - a < 300) continue;
    const tes = t => cortas.filter(z => Math.abs(z.p[0] - t) < 4 && Math.min(z.p[1], z.q[1]) < x.o + d / 2 && Math.max(z.p[1], z.q[1]) > x.o + d / 2);
    const ta = tes(a), tb = tes(b), enJamba = t => Math.abs(t - t0) < 4 || Math.abs(t - t1) < 4;      // el testero que se apoya en la jamba es la jamba
    if (!ta.length && !enJamba(a) || !tb.length && !enJamba(b)) continue;
    // dos hojas a tope en el mismo carril: se separan por su testero común
    const cor = [a, ...cortas.filter(z => z.p[0] > a + 300 && z.p[0] < b - 300 && Math.min(z.p[1], z.q[1]) < x.o + 3 && Math.max(z.p[1], z.q[1]) > y.o - 3).map(z => z.p[0]).sort((p, q) => p - q).filter((t, i, l) => !i || t - l[i - 1] > 4), b];
    for (let i = 1; i < cor.length; i++) hojas.push({a: cor[i - 1], b: cor[i], o0: x.o, o1: y.o, l: x.l.concat(y.l, cor.flatMap(tes).filter(z => Math.abs(z.p[1] - z.q[1]) < d + 6))});
  }
  const vale = (h, r) => h.b - h.a > 0.9 * r && h.b - h.a < 1.15 * r + 80;
  // por delante
  for (const c of [1, -1]) {
    const fuera = hojas.filter(h => c > 0 ? h.o0 > oL - 3 && h.o0 < oL + 90 : h.o1 < oR + 3 && h.o1 > oR - 90);
    const ia = fuera.find(h => Math.abs(h.b - t0) < 60 && (vale(h, g) || vale(h, g / 2))), ib = fuera.find(h => Math.abs(h.a - t1) < 60 && (vale(h, g) || vale(h, g / 2)));
    const dos = ia && ib && vale(ia, g / 2) && vale(ib, g / 2), una = !dos && [ia, ib].find(h => h && vale(h, g)); if (!dos && !una) continue;
    const l = dos ? [ia, ib] : [una];
    return {ab: Object.assign({ancho: Math.round(g), mov: "corredera", hojas: dos ? 2 : 1, bisagra: una === ib && !dos ? "b" : "a", abre: c}, base), usar: de(l.flatMap(h => h.l).concat(c > 0 ? recorridos(oL - 5, oL + 160) : recorridos(oR - 160, oR + 5)))};
  }
  const dentro = hojas.filter(h => h.o0 > oR + 3 && h.o1 < oL - 3 || h.o0 > oR - 3 && h.o1 < oL + 3).filter(h => h.a > t0 - 5 && h.b < t1 + 5);
  // empotrada: el tramo de muro acaba en el fondo del cajón, y a los lados de la hoja siguen las dos caras
  const forro = (a, b) => [oL, oR].map(k => largas.find(x => Math.abs(x.o - k) < 4 && x.a < a + 25 && x.b > b - 25)), sueltas = [];
  for (const h of dentro) { if (h.o0 < oR + 12 || h.o1 > oL - 12) continue; const c = forro(h.a, h.b); if (c.every(Boolean)) sueltas.push(Object.assign({c}, h)); }
  if (sueltas.length) {
    const ia = sueltas.find(h => h.a < t0 + 80), ib = sueltas.find(h => h.b > t1 - 80 && h !== ia), j0 = ia ? ia.c[0].b : t0, j1 = ib ? ib.c[0].a : t1, an = j1 - j0;
    if (an > 400 && (ia || ib) && [ia, ib].filter(Boolean).every(h => vale(h, ia && ib ? an / 2 : an))) {
      // lo que forma el cajón (las dos caras, el fondo y las bocas) lo dibuja ya la puerta
      const enCajon = S.filter(x => [x.p, x.q].every(k => k[1] > oR - 4 && k[1] < oL + 4 && (ia && k[0] > t0 - 4 && k[0] < j0 + 4 || ib && k[0] < t1 + 4 && k[0] > j1 - 4)));
      return {ab: Object.assign({ancho: Math.round(an), pos: r3((j0 + j1) / 2), mov: "empotrada", hojas: ia && ib ? 2 : 1, bisagra: ia ? "a" : "b", abre: 1}, base), usar: de(enCajon.concat(recorridos(oR, oL)))};
    }
  }
  {
    // o el muro llega entero hasta la jamba y la hoja queda dentro de él, al lado del hueco
    const enMuro = hojas.filter(h => h.o0 > oR + 3 && h.o1 < oL - 3), ia = enMuro.find(h => Math.abs(h.b - t0) < 60 && (vale(h, g) || vale(h, g / 2))), ib = enMuro.find(h => Math.abs(h.a - t1) < 60 && (vale(h, g) || vale(h, g / 2)));
    const dos = ia && ib && vale(ia, g / 2) && vale(ib, g / 2), una = !dos && [ia, ib].find(h => h && vale(h, g));
    if (dos || una) return {ab: Object.assign({ancho: Math.round(g), mov: "empotrada", hojas: dos ? 2 : 1, bisagra: !dos && una === ib ? "b" : "a", abre: 1}, base), usar: de((dos ? ia.l.concat(ib.l) : una.l).concat(recorridos(oR, oL)))};
  }
  // solapadas
  const h = dentro.filter(x => x.b - x.a < 0.75 * g).sort((x, y) => x.a - y.a);
  for (let i = h.length - 1; i > 0; i--) if (Math.abs(h[i].a - h[i - 1].a) < 5 && Math.abs(h[i].b - h[i - 1].b) < 5) h.splice(i, 1);
  if (h.length >= 2 && h.length <= 4 && h[0].a < t0 + 60 && h[h.length - 1].b > t1 - 60 && h.every((x, i) => !i || x.a < h[i - 1].b + 3 && x.b > h[i - 1].b + 100) && h.some(x => Math.abs(x.o0 - h[0].o0) > 10))
    return {ab: Object.assign({ancho: Math.round(g), mov: "solapada", hojas: h.length, bisagra: (h[0].o0 + h[0].o1) / 2 > (h[1].o0 + h[1].o1) / 2 ? "a" : "b", abre: 1}, base), usar: de(h.flatMap(x => x.l))};
  return null;
}
function murosDesdeDibujo(objs, otros, op) {
  op = Object.assign({emin: 50, emax: 800, solapeMin: 60}, op || {});
  const anillos = [];
  for (const o of objs) {
    let A = null;
    if (o.t === "rect") A = esquinasRect(o);
    else if (o.t === "polilinea" && o.cerrada) A = poliAprox(o);
    if (!A || A.length < 3) continue;
    if (dist(A[0], A[A.length - 1]) < 1e-6) A = A.slice(0, -1);
    let s = 0; for (let i = 0; i < A.length; i++) { const p = A[i], q = A[(i + 1) % A.length]; s += p[0] * q[1] - q[0] * p[1]; }
    if (s < 0 && !o._orientado) A = A.slice().reverse();                    // antihorario: el interior a la izquierda (salvo anillos ya orientados: huecos)
    anillos.push({o, A});
  }
  const aristas = [];
  for (const {o, A} of anillos) for (let i = 0; i < A.length; i++) { const p = A[i], q = A[(i + 1) % A.length], L = dist(p, q); if (L < 20) continue; aristas.push({o, p, q, L, u: [(q[0] - p[0]) / L, (q[1] - p[1]) / L]}); }
  for (const x of op.extra || []) { const L = dist(x.p, x.q); if (L < 20) continue; aristas.push({o: x.o, p: x.p, q: x.q, L, u: [(x.q[0] - x.p[0]) / L, (x.q[1] - x.p[1]) / L]}); }   // caras sueltas (líneas de corte dentro de un macizo), con el macizo a la izquierda
  const cand = [];
  for (let i = 0; i < aristas.length; i++) for (let j = i + 1; j < aristas.length; j++) {
    const A = aristas[i], B = aristas[j];
    if (A.u[0] * B.u[0] + A.u[1] * B.u[1] > -0.9998) continue;               // antiparalelas
    const nA = [-A.u[1], A.u[0]], d = (B.p[0] - A.p[0]) * nA[0] + (B.p[1] - A.p[1]) * nA[1];
    if (d < op.emin || d > op.emax) continue;                               // B a la izquierda de A (dentro del polígono)
    const tB0 = (B.q[0] - A.p[0]) * A.u[0] + (B.q[1] - A.p[1]) * A.u[1], tB1 = (B.p[0] - A.p[0]) * A.u[0] + (B.p[1] - A.p[1]) * A.u[1];
    const t0 = Math.max(0, Math.min(tB0, tB1)), t1 = Math.min(A.L, Math.max(tB0, tB1));
    if (t1 - t0 < Math.max(op.solapeMin, d * 0.9)) continue;               // un «muro» más corto que grueso es el testero de otro (o un pilar)
    // una línea fina solo hace de cara frente a una de verdad, y para una hoja de 10 cm o más (no un marco ni un vierteaguas)
    // (si el plano no usa línea de corte, todo es fino: entonces vale entre dos finas)
    if ((A.o._fina || B.o._fina) && ((A.o._fina && B.o._fina && !op.finasEntreSi) || d < (op.finasEntreSi ? op.emin : 100))) continue;
    // entre las dos caras tiene que haber macizo (en un contorno con entrantes, dos lados enfrentados pueden tener aire en medio)
    const M = A.o._macizo || B.o._macizo;
    if (M && (M.caras || M.poli)) {
      // con las caras del macizo si se tienen (la unión de polígonos puede fallar con astillas de décimas de mm)
      const dentroM = M.caras ? q => M.caras.some(f => dentroPoli(q, f.pts) && !(f.huecos || []).some(h => dentroPoli(q, h.pts)))
                              : q => M.poli.some(pol => dentroPoli(q, pol[0]) && !pol.slice(1).some(r => dentroPoli(q, r)));
      const ok = [0.25, 0.5, 0.75].every(f => { const t = t0 + (t1 - t0) * f; return dentroM([A.p[0] + A.u[0] * t + nA[0] * d / 2, A.p[1] + A.u[1] * t + nA[1] * d / 2]); });
      if (!ok) continue;
    }
    cand.push({A, B, d, t0, t1});
  }
  // primero las parejas de caras de verdad (contorno o línea de corte); una línea fina interior solo hace de cara si no hay otra
  const pena = c => (c.A.o._fina ? 1000 : 0) + (c.B.o._fina ? 1000 : 0);
  cand.sort((x, y) => x.d + pena(x) - y.d - pena(y));
  const cubierto = new Map(), libre = (ar, a, b) => !(cubierto.get(ar) || []).some(([x, y]) => Math.min(b, y) - Math.max(a, x) > 10);
  const segs = [];
  for (const c of cand) {
    const tb = q => (q[0] - c.B.p[0]) * c.B.u[0] + (q[1] - c.B.p[1]) * c.B.u[1];
    const pa = [c.A.p[0] + c.A.u[0] * c.t0, c.A.p[1] + c.A.u[1] * c.t0], pb = [c.A.p[0] + c.A.u[0] * c.t1, c.A.p[1] + c.A.u[1] * c.t1];
    const sb0 = Math.min(tb(pa), tb(pb)), sb1 = Math.max(tb(pa), tb(pb));
    if (!libre(c.A, c.t0, c.t1) || !libre(c.B, sb0, sb1)) continue;
    cubierto.set(c.A, (cubierto.get(c.A) || []).concat([[c.t0, c.t1]])); cubierto.set(c.B, (cubierto.get(c.B) || []).concat([[sb0, sb1]]));
    const nA = [-c.A.u[1], c.A.u[0]], h = c.d / 2;
    segs.push({a: masN(pa, nA, h), b: masN(pb, nA, h), e: Math.round(c.d), o: c.A.o});
  }
  // fundir tramos alineados del mismo espesor que se tocan
  const alineados = (s, x) => { const {u} = ejeMuro(s), {u: v} = ejeMuro(x); if (Math.abs(u[0] * v[1] - u[1] * v[0]) > 1e-3) return false; return proyEje(s, x.a).d < 3 && Math.abs(s.e - x.e) < 3; };
  let cambio = true;
  while (cambio) {
    cambio = false;
    for (let i = 0; i < segs.length && !cambio; i++) for (let j = i + 1; j < segs.length && !cambio; j++) {
      const s = segs[i], x = segs[j]; if (!alineados(s, x)) continue;
      const ts = [0, ejeMuro(s).L, proyEje(s, x.a).t, proyEje(s, x.b).t], ix = [Math.min(ts[2], ts[3]), Math.max(ts[2], ts[3])];
      const salto = op.saltoMax || 1;                                       // corte que se salta (donde llega otro muro en T)
      if (ix[0] > ts[1] + salto || ix[1] < -salto) continue;
      const t0 = Math.min(0, ix[0]), t1 = Math.max(ts[1], ix[1]), {u} = ejeMuro(s), a0 = s.a.slice();
      s.a = [a0[0] + u[0] * t0, a0[1] + u[1] * t0]; s.b = [a0[0] + u[0] * t1, a0[1] + u[1] * t1]; segs.splice(j, 1); cambio = true;
    }
  }
  unirExtremos(segs);
  // huecos entre tramos alineados: puerta (arco), ventana (líneas a lo largo), hueco (líneas discontinuas); si no, se quedan separados
  const usados = new Set(), muros = segs.map(s => ({t: "muro", a: s.a.map(r3), b: s.b.map(r3), e: s.e, alin: "centro", clase: s.o.clase, relleno: s.o.relleno, aberturas: []}));
  for (const s of muros) { if (s.relleno === undefined) delete s.relleno; }
  cambio = true;
  while (cambio) {
    cambio = false;
    for (let i = 0; i < muros.length && !cambio; i++) for (let j = 0; j < muros.length && !cambio; j++) {
      if (i === j) continue; const s = muros[i], x = muros[j]; if (!alineados(s, x)) continue;
      const Ls = ejeMuro(s).L, ta = proyEje(s, x.a).t, tb = proyEje(s, x.b).t, xi = Math.min(ta, tb), xf = Math.max(ta, tb);
      if (xi < Ls - 1) continue; const g = xi - Ls; if (g < 400 || g > 8000) continue;               // hasta 8 m: escaparates, correderas
      const {u, n} = ejeMuro(s), [oL, oR] = carasMuro(s), J0 = s.b, J1 = [s.a[0] + u[0] * xi, s.a[1] + u[1] * xi];
      const enBanda = q => { const pr = proyEje(s, q); const sd = (q[0] - s.a[0]) * n[0] + (q[1] - s.a[1]) * n[1]; return pr.t > Ls - 5 && pr.t < xi + 5 && sd < oL + 5 && sd > oR - 5; };
      const cerca = q => { const pr = proyEje(s, q); return pr.t > Ls - s.e && pr.t < xi + s.e && pr.d < g + s.e; };
      let ab = null; const usar = [];
      const arcos = otros.filter(o => o.t === "arco" && !usados.has(o) && cerca(o.c) && (Math.abs(o.r - g) < 80 || Math.abs(o.r - g / 2) < 60) && Math.abs(o.barrido - 90) < 15);
      if (arcos.length) {
        // vaivén: en la misma jamba, un arco a cada lado del muro (la hoja, dibujada en uno de los dos)
        const ladoDe = a_ => { const z = [a_.c[0] + a_.r * Math.cos(rad(a_.ini + a_.barrido / 2)), a_.c[1] + a_.r * Math.sin(rad(a_.ini + a_.barrido / 2))]; return (z[0] - s.a[0]) * n[0] + (z[1] - s.a[1]) * n[1] > 0 ? 1 : -1; }, jambaDe = a_ => dist(a_.c, J0) < dist(a_.c, J1) ? "a" : "b";
        const hojaDe = a_ => otros.some(o => { const v = o.t === "linea" ? [o.a, o.b] : o.t === "polilinea" && !o.cerrada && o.v.length === 2 ? o.v : null; if (!v || Math.abs(dist(v[0], v[1]) - a_.r) > 60 || (dist(v[0], a_.c) > 60 && dist(v[1], a_.c) > 60)) return false; const z = dist(v[0], a_.c) > dist(v[1], a_.c) ? v[0] : v[1]; return ((z[0] - a_.c[0]) * n[0] + (z[1] - a_.c[1]) * n[1]) * ladoDe(a_) > a_.r / 2; });
        const va = arcos.filter(a_ => arcos.some(b_ => b_ !== a_ && jambaDe(b_) === jambaDe(a_) && ladoDe(b_) !== ladoDe(a_) && Math.abs(a_.r - b_.r) < 10));
        if (va.length) arcos.sort((p, q) => va.includes(q) - va.includes(p) || hojaDe(q) - hojaDe(p));
        const dos = arcos.length >= 2 && arcos.every(a_ => Math.abs(a_.r - g / 2) < 60), a0 = arcos[0];
        const mid = [a0.c[0] + a0.r * Math.cos(rad(a0.ini + a0.barrido / 2)), a0.c[1] + a0.r * Math.sin(rad(a0.ini + a0.barrido / 2))];
        const lado = (mid[0] - s.a[0]) * n[0] + (mid[1] - s.a[1]) * n[1] > 0 ? 1 : -1;
        ab = {tipo: "puerta", ancho: Math.round(g), alto: MURO.puerta.alto, abre: lado, hojas: dos ? 2 : 1, bisagra: dist(a0.c, J0) < dist(a0.c, J1) ? "a" : "b"};
        if (va.length) ab.mov = "vaiven";
        usar.push(...(va.length ? va : dos ? arcos.slice(0, 2) : [a0]));
        for (const a_ of usar.slice()) for (const o of otros) if (o.t === "linea" && !usados.has(o) && (dist(o.a, a_.c) < 5 || dist(o.b, a_.c) < 5)) usar.push(o);
      } else {
        const lin = otros.filter(o => !usados.has(o) && !o._disc && (o.t === "linea" || (o.t === "polilinea" && !o.cerrada && o.v.length === 2)) && (() => { const a_ = o.a || o.v[0], b_ = o.b || o.v[1]; if (!enBanda(a_) || !enBanda(b_)) return false; const {u: v} = ejeMuro({a: a_, b: b_}); return Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.02 && dist(a_, b_) > g * 0.8; })());
        const discOb = o => !!o._disc || (o.linea && o.linea !== "sin" && /dash|disc|dotted|punt|guion|dintel/i.test(String(o.linea))) || /dash/i.test(o.clase || "");
        const pd = lin.every(discOb) ? puertaDibujada(s, Ls, xi, otros.filter(o => !usados.has(o)), discOb) : null;
        if (pd) { ab = pd.ab; usar.push(...pd.usar); }
        else if (lin.length) {
          const disc = lin.every(o => o.linea && o.linea !== "sin" && /dash|disc|dotted|punt|guion/i.test(String(o.linea) + " " + (o.clase || ""))) || lin.every(o => /dash/i.test(o.clase || ""));
          ab = disc ? {tipo: "hueco", ancho: Math.round(g), alto: MURO.hueco.alto} : {tipo: "ventana", ancho: Math.round(g), alto: MURO.ventana.alto, antepecho: MURO.ventana.antepecho};
          usar.push(...lin);
        }
      }
      if (!ab) continue;
      ab.id = nid(); if (ab.pos === undefined) ab.pos = r3(Ls + g / 2);
      const mismo = tb > ta;                                  // x va en el mismo sentido que s
      s.b = (mismo ? x.b : x.a).slice();
      s.aberturas.push(ab, ...(x.aberturas || []).map(z => mismo ? Object.assign(z, {pos: r3(z.pos + xi)}) : Object.assign(z, {pos: r3(xf - z.pos), abre: -(z.abre || 1), bisagra: z.bisagra === "b" ? "a" : "b"})));
      usar.forEach(o => usados.add(o)); muros.splice(j, 1); cambio = true;
    }
  }
  return {muros, usados: [...usados], origen: [...new Set(segs.map(s => s.o))]};
}

/* ======================================================================== escaleras
   Escalera: {t: "escalera", p (centro o extremo del arranque, según alin), ang (grados: hacia dónde sube el primer tramo), ancho, huella,
   tramos: [peldaños de cada tramo], giros: [entre tramo y tramo: 1 izquierda, -1 derecha, 0 recto, 2 vuelta a la izquierda, -2 vuelta a la
   derecha], ojo (entre los dos tramos de una vuelta), alin: "centro" | "izq" | "der", h (altura que sube, mm), losa (canto),
   caso: "arranque" | "superpuesta" | "llegada", corte (altura del plano de corte), sobre: "contorno" | "peldanos" | "nada", z0?}.
   Contrahuellas = peldaños + descansos + 1 (la última llega al forjado). El dibujo sigue las plantas de Enrique:
   - arranque (la planta más baja): se ve hasta la contrahuella donde corta el plano; lo de encima, a trazos o nada.
   - superpuesta (plantas intermedias): la que sube, hasta una línea de corte de esquina a esquina de un peldaño, y desde ahí la que llega de abajo.
   - llegada (la planta de arriba): entera. Es solo dibujo: el cuerpo (3D, IFC) es el de la planta donde arranca. */
const ESC = {ancho: 900, huella: 270, losa: 150, corte: 1500, ojo: 100, casos: ["arranque", "superpuesta", "llegada"], sobre: ["contorno", "peldanos", "nada"]};
const contrasEsc = o => o.tramos.reduce((s, n) => s + n, 0) + o.tramos.length;
const contraEsc = o => (+o.h || 0) / contrasEsc(o);
// número de contrahuellas para una altura: la que deja 2C + H más cerca de 640, sin pasar de 185 mm
function repartoEsc(h, huella) { let m = 2, d = Infinity; for (let n = Math.max(2, Math.ceil(h / 185 - 1e-9)); n <= Math.ceil(h / 120) + 1; n++) { const x = Math.abs(2 * h / n + huella - 640); if (x < d - 1e-9) { d = x; m = n; } } return m; }
// los peldaños y descansos en orden de subida: {tipo, v (contorno), k (contrahuella que lo sube)}, y el eje de la flecha
function plantaEsc(o) {
  const w = +o.ancho, g = +o.huella, a0 = rad(o.ang || 0), items = [], eje = [], tr = [];
  let u = [Math.cos(a0), Math.sin(a0)], n = [-u[1], u[0]], c = masN(o.p, n, o.alin === "izq" ? w / 2 : o.alin === "der" ? -w / 2 : 0), k = 0;
  const P = (x, y) => [c[0] + u[0] * x + n[0] * y, c[1] + u[1] * x + n[1] * y];
  o.tramos.forEach((m, i) => {
    tr.push({c: c.slice(), u: u.slice(), n: n.slice(), m, k0: k}); eje.push({p: c.slice(), k});
    for (let j = 0; j < m; j++) items.push({tipo: "peldano", k: ++k, v: [P(j * g, -w / 2), P((j + 1) * g, -w / 2), P((j + 1) * g, w / 2), P(j * g, w / 2)]});
    c = P(m * g, 0); if (i === o.tramos.length - 1) { eje.push({p: c.slice(), k: k + 1}); return; }
    const G = (o.giros || [])[i] || 0, s = Math.sign(G); k++;
    if (Math.abs(G) === 2) {
      const y = w / 2 + (+o.ojo || 0), q = [[0, -s * w / 2], [w, -s * w / 2], [w, s * (y + w)], [0, s * (y + w)], [0, s * y], [0, s * w / 2]].map(z => P(...z));
      items.push({tipo: "descanso", k, v: s > 0 ? q : q.reverse()}); const m2 = s * (w + (+o.ojo || 0)); eje.push({p: P(w / 2, 0), k}, {p: P(w / 2, m2), k});
      c = P(0, m2); u = [-u[0], -u[1]]; n = [-n[0], -n[1]];
    } else {
      items.push({tipo: "descanso", k, v: [P(0, -w / 2), P(w, -w / 2), P(w, w / 2), P(0, w / 2)]});
      if (!G) c = P(w, 0); else { eje.push({p: P(w / 2, 0), k}); c = P(w / 2, s * w / 2); u = [n[0] * s, n[1] * s]; n = [-u[1], u[0]]; }
    }
  });
  return {items, eje, tr};
}
// peldaño por el que pasa el plano de corte (su orden en items), o -1 si la escalera queda entera por debajo
function corteEsc(o, items) { const r = contraEsc(o), z = +o.corte || ESC.corte; for (let i = 1; i < items.length; i++) if (items[i].tipo === "peldano" && items[i].k * r >= z - 1e-6) return i; return -1; }
// aristas de unos peldaños: las de dentro (contrahuellas) y las de fuera, juntando las que siguen en la misma recta
function lineasPeldanos(items, sin) {
  const M_ = new Map(), clave = (a, b) => Math.round((a[0] + b[0]) * 5) + "," + Math.round((a[1] + b[1]) * 5) + "," + Math.round(dist(a, b));
  for (const it of items) it.v.forEach((a, i) => { const b = it.v[(i + 1) % it.v.length]; if (dist(a, b) < 0.5) return; const k = clave(a, b), x = M_.get(k); if (x) x.n++; else M_.set(k, {a, b, n: 1}); });
  const quita = new Set((sin || []).map(([a, b]) => clave(a, b))), dentro_ = [], fuera = [];
  for (const [k, x] of M_) if (!quita.has(k)) (x.n > 1 ? dentro_ : fuera).push([x.a, x.b]);
  for (let i = 0; i < fuera.length; i++) for (let j = i + 1; j < fuera.length; j++) {
    const [a, b] = fuera[i], [c, d] = fuera[j], L = dist(a, b), v = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const junta = dist(b, c) < 0.5 ? [a, d] : dist(a, d) < 0.5 ? [c, b] : dist(b, d) < 0.5 ? [a, c] : dist(a, c) < 0.5 ? [b, d] : null;
    if (!junta || Math.abs((d[0] - c[0]) * v[1] - (d[1] - c[1]) * v[0]) > 1e-3 * dist(c, d)) continue;
    fuera[i] = junta; fuera.splice(j, 1); i = -1; break;
  }
  return {dentro: dentro_, fuera};
}
// el dibujo en planta: líneas (y las discontinuas, en l-dashed). e: escala, para la punta de la flecha (0,7 mm de papel)
function expandeEscalera(o, e) {
  const {items, eje} = plantaEsc(o), caso = o.caso || "arranque", ic = caso === "llegada" ? -1 : corteEsc(o, items), out = [], cl = o.clase || "l-0.05", N = items.length;
  const at = {}; for (const k of ["lw", "linea", "pluma"]) if (o[k] !== undefined) at[k] = o[k];
  const lin = (a, b, c) => out.push(Object.assign({t: "linea", clase: c || cl, a: a.slice(), b: b.slice()}, c ? (at.pluma ? {pluma: at.pluma} : {}) : at));
  const entrada = i => [items[i].v[0], items[i].v[3]], salida = i => { const v = items[i].v; return [v[1], v[2]]; };
  // flecha: del arranque k0 al k1 (contrahuellas), por el eje
  const flecha = (d, h) => {
    const P = [d.p].concat(eje.filter(q => q.k > d.k && q.k < h.k).map(q => q.p)).concat([h.p]).filter((p, i, l) => !i || dist(p, l[i - 1]) > 1);
    for (let i = P.length - 2; i > 0; i--) if (Math.abs((P[i][0] - P[i - 1][0]) * (P[i + 1][1] - P[i][1]) - (P[i][1] - P[i - 1][1]) * (P[i + 1][0] - P[i][0])) < 1) P.splice(i, 1);
    for (let i = 1; i < P.length; i++) lin(P[i - 1], P[i]); if (P.length < 2) return;
    const b = P[P.length - 1], a = P[P.length - 2], L = dist(a, b), v = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], t = Math.min(0.63 * (e || 50), L / 2), s = t * 0.57;
    for (const y of [1, -1]) lin(b, [b[0] - v[0] * t - v[1] * s * y, b[1] - v[1] * t + v[0] * s * y]);
  };
  const medio = ([a, b]) => lerp2(a, b), ini = {p: eje[0].p, k: 0}, fin = {p: eje[eje.length - 1].p, k: Infinity};
  if (ic < 0) { const l = lineasPeldanos(items); [...l.fuera, ...l.dentro].forEach(s => lin(...s)); flecha(ini, fin); return out; }
  const e0 = entrada(ic);
  if (caso === "superpuesta") {
    const l = lineasPeldanos(items); [...l.fuera, ...l.dentro].forEach(s => lin(...s));
    lin(items[ic].v[0], items[ic].v[2]);                                        // el corte, de esquina a esquina del peldaño
    flecha(ini, {p: medio(e0), k: items[ic].k}); if (ic < N - 1) flecha({p: medio(salida(ic)), k: items[ic].k + 0.5}, fin);
    return out;
  }
  const l = lineasPeldanos(items.slice(0, ic)); [...l.fuera, ...l.dentro].forEach(s => lin(...s)); flecha(ini, {p: medio(e0), k: items[ic].k});
  if (o.sobre !== "nada") { const r = lineasPeldanos(items.slice(ic), [e0]); [...r.fuera, ...(o.sobre === "peldanos" ? r.dentro : [])].forEach(s => lin(...s, "l-dashed")); }
  return out;
}
const lerp2 = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const cuerpoEsc = o => o.t === "escalera" && !o.estudio && (o.caso || "arranque") !== "llegada";
// el cuerpo: prismas {p, e (dirección), u, w (ejes de la sección), L, pol}. Cada tramo, su perfil dentado con la losa inclinada; cada descanso, una losa
function prismasEsc(o) {
  const {items, tr} = plantaEsc(o), w = +o.ancho, g = +o.huella, r = contraEsc(o), z0 = +o.z0 || 0, t = +o.losa || ESC.losa, v = t * Math.hypot(g, r) / g, out = [], R = x => Math.round(x * 1e3) / 1e3;
  tr.forEach((q, i) => {
    if (!q.m) return; const pol = [], base = q.k0 * r, abajo = i ? -Math.min(t, v) : 0, ult = i === tr.length - 1;
    for (let j = 0; j < q.m; j++) pol.push([j * g, j * r], [j * g, (j + 1) * r]);
    pol.push([q.m * g, q.m * r]);
    // hasta la cara de abajo del descanso; en el último, hasta el borde del forjado
    if (ult || r <= t) pol.push([q.m * g, q.m * r - (ult ? v : 0)]);
    if (!ult) { const zb = (q.m + 1) * r - t; if (r > t) pol.push([q.m * g, zb]); else pol[pol.length - 1] = [q.m * g, zb]; pol.push([(zb + v) * g / r, zb]); }
    pol.push([(abajo + v) * g / r, abajo], ...(abajo ? [[0, abajo]] : []));
    const lim = pol.filter((p, j) => { const s = pol[(j + 1) % pol.length]; return Math.hypot(p[0] - s[0], p[1] - s[1]) > 1e-6; });
    out.push({p: [q.c[0] + q.n[0] * w / 2, q.c[1] + q.n[1] * w / 2, z0 + base].map(R), e: [-q.n[0], -q.n[1], 0], u: [q.u[0], q.u[1], 0], w: [0, 0, 1], L: w, pol: lim.map(p => p.map(R)), tipo: "tramo"});
  });
  for (const it of items) if (it.tipo === "descanso") out.push({p: [0, 0, R(z0 + it.k * r - t)], e: [0, 0, 1], u: [1, 0, 0], w: [0, 1, 0], L: t, pol: it.v.filter((p, j) => dist(p, it.v[(j + 1) % it.v.length]) > 0.5).map(p => p.map(R)), tipo: "descanso"});
  return out;
}
// la capa a la que llega: la de cota inmediatamente superior
function capaSobre(doc, c) { const z = +c.cota || 0; return (doc.capas || []).filter(x => x !== c && !x.fondo && (+x.cota || 0) > z + 500).sort((a, b) => (+a.cota || 0) - (+b.cota || 0))[0] || null; }
function alturaPlanta(doc, c) { const s = capaSobre(doc, c); return s ? (+s.cota || 0) - (+c.cota || 0) : (+c.altMuro || MURO.alt) + 300; }
/* la escalera que sale al ir marcando puntos: clics[0] el arranque, los demás, descansos; cur, el cursor. Devuelve {o, fin}: fin si cur ya cae al final */
function trazaEsc(base, clics, cur, N) {
  const Q = clics.slice(1).concat(cur ? [cur] : []); if (!Q.length || dist(Q[0], clics[0]) < 1) return null;
  const o = Object.assign({}, base, {p: clics[0].slice(), ang: grad(Math.atan2(Q[0][1] - clics[0][1], Q[0][0] - clics[0][0])), tramos: [], giros: []}); o.ang = Math.round(o.ang * 1000) / 1000;
  let resto = N - 1, fin = false;
  for (let i = 0; i < Q.length; i++) {
    const t = Object.assign({}, o, {tramos: o.tramos.concat([0]), giros: o.giros.slice()}), q = Q[i];
    if (o.tramos.length) {                                                     // hacia dónde se sigue desde el descanso: según el cursor
      const pl = plantaEsc(Object.assign({}, o, {giros: o.giros.slice(0, -1)})), f = pl.tr[pl.tr.length - 1], c = [f.c[0] + f.u[0] * (f.m * o.huella + o.ancho / 2), f.c[1] + f.u[1] * (f.m * o.huella + o.ancho / 2)];
      const a = (q[0] - c[0]) * f.u[0] + (q[1] - c[1]) * f.u[1], b = (q[0] - c[0]) * f.n[0] + (q[1] - c[1]) * f.n[1], s = b >= 0 ? 1 : -1;
      const G = a < -o.ancho / 2 ? 2 * s : Math.abs(b) >= Math.abs(a) ? s : 0; o.giros[o.giros.length - 1] = G; t.giros = o.giros.slice();
    }
    const f = plantaEsc(t).tr.pop(), d = (q[0] - f.c[0]) * f.u[0] + (q[1] - f.c[1]) * f.u[1], m = Math.max(1, Math.round(d / o.huella));
    if (i === Q.length - 1 && cur) { fin = m >= resto; o.tramos.push(resto); return {o, fin, m: Math.min(m, resto)}; }
    if (m >= resto - 1) { o.tramos.push(resto); return {o, fin: true, m: resto}; }
    o.tramos.push(m); o.giros.push(0); resto -= m + 1;
  }
  o.tramos.push(resto); return {o, fin};
}
function validaEsc(o) {
  if (!Array.isArray(o.tramos) || !o.tramos.length || o.tramos.some(n => !(n >= 1) || n % 1)) return "flights must be whole numbers of treads (1 or more)";
  if (!Array.isArray(o.giros) || o.giros.length !== o.tramos.length - 1 || o.giros.some(g => ![0, 1, -1, 2, -2].includes(g))) return "there must be one turn between each two flights";
  for (const [k, n] of [["ancho", "width"], ["huella", "tread"], ["h", "height"]]) if (!(+o[k] > 0)) return n + " must be greater than 0";
  return null;
}

/* ======================================================================== estructura: pilares, vigas y forjados
   Son extrusiones ({t: "extrusion", v, z0, h}) con `bim`: "pilar" | "viga" | "forjado": se dibujan, se cortan y se editan como cualquier sólido, y salen
   al IFC y a Vectorworks como lo que son. `sec`: "circ" o un perfil («HEB 160») en los pilares; las medidas se leen siempre del contorno */
const EST = {pilar: {w: 300, d: 300}, viga: {w: 300, d: 300}, forjado: {h: 300}, nombre: {pilar: "Column", viga: "Structural Member", forjado: "Slab"}};
const HEB = {100: [100, 100, 6, 10], 120: [120, 120, 6.5, 11], 140: [140, 140, 7, 12], 160: [160, 160, 8, 13], 180: [180, 180, 8.5, 14], 200: [200, 200, 9, 15], 220: [220, 220, 9.5, 16], 240: [240, 240, 10, 17], 260: [260, 260, 10, 17.5], 280: [280, 280, 10.5, 18], 300: [300, 300, 11, 19]};
const gira2 = (l, p, ang) => { const c = Math.cos(rad(ang || 0)), s = Math.sin(rad(ang || 0)); return l.map(q => [r3(p[0] + q[0] * c - q[1] * s), r3(p[1] + q[0] * s + q[1] * c)]); };
function contornoPilar(p, m) {
  const w = m.w || EST.pilar.w, d = m.d || w; if (m.sec === "circ") return gira2(Array.from({length: 48}, (_, i) => [w / 2 * Math.cos(2 * Math.PI * i / 48), w / 2 * Math.sin(2 * Math.PI * i / 48)]), p, 0);
  const k = /^HEB (\d+)$/.exec(m.sec || ""); if (k && HEB[k[1]]) { const [h, b, tw, tf] = HEB[k[1]], x = b / 2, y = h / 2, a = tw / 2, z = y - tf; return gira2([[-x, -y], [x, -y], [x, -z], [a, -z], [a, z], [x, z], [x, y], [-x, y], [-x, z], [-a, z], [-a, -z], [-x, -z]], p, m.ang); }
  return gira2([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]], p, m.ang);
}
const nuevoPilar = (p, m, h) => { const o = {t: "extrusion", bim: "pilar", clase: m.clase || "l-0.13", v: contornoPilar(p, m), z0: m.z0 || 0, h: m.h || h || MURO.alt}; if (m.sec) o.sec = m.sec; return o; };
const nuevaViga = (a, b, m, alt) => { const L = dist(a, b) || 1, n = [-(b[1] - a[1]) / L * m.w / 2, (b[0] - a[0]) / L * m.w / 2], sup = m.sup === undefined || m.sup === null ? alt || MURO.alt : m.sup; return {t: "extrusion", bim: "viga", clase: m.clase || "l-dashed", relleno: null, v: [[a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]].map(q => q.map(r3)), z0: r3(sup - m.d), h: m.d}; };
const nuevoForjado = (v, m) => ({t: "extrusion", bim: "forjado", clase: m.clase || "l-0.05", relleno: null, v: v.map(q => [r3(q[0]), r3(q[1])]), z0: r3((m.sup || 0) - m.h), h: m.h});
// medidas de un pilar o una viga leídas de su contorno: centro, ancho, canto en planta y giro (o los extremos del eje)
function medidasEst(o) {
  const v = o.v, n = v.length; if (o.bim === "viga" && n === 4) { const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; return {a: m(v[0], v[3]), b: m(v[1], v[2]), w: dist(v[0], v[3]), d: o.h}; }
  if (o.sec === "circ") { const c = cajaPts(v); return {c: [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2], w: c[2] - c[0], d: c[2] - c[0], ang: 0}; }
  const e = n === 4 ? [v[0], v[1], v[2], v[3]] : n === 12 ? [v[0], v[1], v[6], v[7]] : null; if (!e) return null;
  return {c: [(e[0][0] + e[2][0]) / 2, (e[0][1] + e[2][1]) / 2], w: dist(e[0], e[1]), d: dist(e[1], e[2]), ang: ((grad(Math.atan2(e[1][1] - e[0][1], e[1][0] - e[0][0])) % 360) + 360) % 360};
}
// contorno exterior de los muros que rodean p (sin contar puertas ni ventanas): el borde del forjado
function contornoMuros(lista, p) {
  const M = lista.filter(o => o.t === "muro" && !o.estudio && dist(o.a, o.b) > 1e-6); if (!M.length) return null; let P;
  try { P = window.PC.union(...M.map(w => { const c = typeof cuerpoCompleto === "function" ? cuerpoCompleto(w, M) : cuerpoMuro(w, M); return [c.map(q => [q[0], q[1]]).concat([[c[0][0], c[0][1]]])]; })); } catch (e) { return null; }
  const R = P.map(x => x[0].slice(0, -1)).filter(r => !p || dentro(p, r)).sort((a, b) => Math.abs(areaObj({t: "polilinea", cerrada: true, v: b})) - Math.abs(areaObj({t: "polilinea", cerrada: true, v: a})))[0]; if (!R) return null;
  return R.filter((q, i) => distSeg(q, R[(i + R.length - 1) % R.length], R[(i + 1) % R.length]) > 0.5);
}
