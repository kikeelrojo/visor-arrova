"use strict";
/* cuerpos.js · herramientas y Object Info de rampas, barandillas, cubiertas y terreno (los objetos y su geometría están en muros.js).
   El terreno sale de curvas de nivel con su cota: las que trae un DWG del ayuntamiento (campo cz) o las que se acotan aquí cruzándolas con
   una línea. En planta va todo plano, al nivel de su capa; el 3D, las secciones, el IFC, el STL y Vectorworks llevan el relieve. */
const Cuerpos = (() => {
  const sele = (k, l, def, t) => '<select data-hs="' + k + '"' + (t ? ' title="' + t + '"' : "") + ">" + opcSel(l, opt[k] || def) + "</select>";
  const texto = (k, ph, t) => '<input data-ht="' + k + '" value="' + (opt[k] === undefined ? "" : nfmt(opt[k])) + '" placeholder="' + esc(ph) + '"' + (t ? ' title="' + t + '"' : "") + ' inputmode="decimal">';
  const enCapa = () => vista.tipo === "capa" && !anot, soloCapa = q => { if (enCapa()) return true; toast(q + " go on a design layer"); return false; };
  const pon = l => { marca(); selec.clear(); for (const o of l) { añade(o); selec.add(o); } cambiado(); };
  const cl = () => { const c = $("selClase").value; return !c || c === "None" || c === "l-text" ? "l-0.05" : c; }, q2 = p => [r3(p[0]), r3(p[1])], altura = () => +capaAct().altMuro || MURO.alt;
  const cerca = p => pts.length > 2 && dist(p, pts[0]) <= 3 / escPx(), num0 = (k, d) => opt[k] === undefined ? d : opt[k];

  /* ---- Ramp */
  const mRampa = v => { const o = {t: "rampa", clase: cl(), v: v.map(q2), ancho: opt.ramA || FORMA.rampa.ancho, losa: num0("ramL", FORMA.rampa.losa), h: 0}, R = trazaRampa(o); o.h = opt.ramH !== undefined ? opt.ramH : R && !R.corta ? r3(R.total * num0("ramP", 8) / 100) : 0; return o; };
  const finRampa = () => { const v = pts; pts = []; tmp = null; if (v.length < 2 || !enCapa()) return; const o = mRampa(v), m = validaForma(o); if (m) { toast("Ramp: " + m); return; } pon([o]); };
  HX.rampa = {
    fin: finRampa, clic(p) { if (!soloCapa("Ramps")) return; if (pts.length && dist(p, pts[pts.length - 1]) < 1) return; pts.push(q2(p)); ayuda(); },
    tmp(p) { if (!enCapa() || !pts.length || dist(p, pts[pts.length - 1]) < 1) return null; const o = mRampa(pts.concat([p])), R = trazaRampa(o); if (R && !R.corta) $("ayuda").textContent = "Slope " + nfmt(Math.round(R.pend * 1000) / 10) + " % · goes up " + nfmt(Math.round(o.h)) + " mm · click a landing or a turn · double tap or Enter: finish"; return [o]; },
    ayuda: () => pts.length ? "Click where there is a landing or a turn · double tap or Enter to finish" : "Bottom of the ramp (its axis)",
    modo: () => "Width " + inpM("cRa", "ramA", FORMA.rampa.ancho) + " Height " + texto("ramH", "by slope", "mm it goes up. Empty: from the slope") + (opt.ramH === undefined ? " Slope % " + inpM("cRp", "ramP", 8) : "") + " Slab " + inpM("cRl", "ramL", FORMA.rampa.losa),
  };

  /* ---- Railing */
  const TIPOS_B = [["barrotes", "Balusters"], ["vidrio", "Glass"], ["pasamanos", "Handrail Only"]], modoBar = () => opt.modoBar || "camino";
  const mBar = x => { const o = Object.assign({t: "barandilla", clase: cl(), alto: opt.barAl || FORMA.barandilla.alto, tipo: opt.barT || "barrotes"}, x); if (opt.barZ && !x.de) o.z0 = opt.barZ; return o; };
  const finBar = () => { const v = pts; pts = []; tmp = null; if (v.length > 1 && enCapa()) pon([mBar({v})]); };
  // la escalera o la rampa que hay bajo el cursor, y su lado más cercano
  function ladoEn(p) { let m = null; for (const o of listaEdit()) if (["escalera", "rampa"].includes(o.t) && !(o.t === "escalera" && !cuerpoEsc(o))) { const c = cajaObj(o), g = 300; if (p[0] < c[0] - g || p[0] > c[2] + g || p[1] < c[1] - g || p[1] > c[3] + g) continue; for (const v of barandillasDe(o, "both")) for (let i = 1; i < v.length; i++) { const d = distSeg(p, v[i - 1], v[i]); if (!m || d < m.d) m = {d, v, o}; } } return m; }
  const deLado = m => { const o = mBar({v: m.v, de: m.o.id}); if (m.o.z0) o.z0 = m.o.z0; return o; };
  HX.barandilla = {
    fin: finBar,
    clic(p) {
      if (!soloCapa("Railings")) return; if (modoBar() === "sobre") { const m = ladoEn(p); if (!m) { toast("Click on a side of a stair or a ramp"); return; } pon([deLado(m)]); return; }
      if (cerca(p)) { const v = pts; pts = []; tmp = null; pon([mBar({v, cerrada: true})]); return; } if (pts.length && dist(p, pts[pts.length - 1]) < 1) return; pts.push(q2(p)); ayuda();
    },
    tmp(p) { if (!enCapa()) return null; if (modoBar() === "sobre") { const m = ladoEn(p); return m ? [Object.assign(deLado(m), {lw: 0.35})] : null; } return pts.length && dist(p, pts[pts.length - 1]) > 1 ? [mBar({v: pts.concat([q2(p)])})] : null; },
    ayuda: () => modoBar() === "sobre" ? "Click the side of the stair or ramp that gets a railing" : pts.length ? "Next point · click the first one to close · double tap or Enter to finish" : "Start of the railing (its axis)",
    modo: () => modosM("modoBar", "camino", [["camino", "Path"], ["sobre", "On Stair / Ramp"]]) + " " + sele("barT", TIPOS_B, "barrotes") + " Height " + inpM("cBh", "barAl", FORMA.barandilla.alto) + (modoBar() === "sobre" ? "" : " Base " + inpM("cBz", "barZ", 0)),
  };
  function barandillasA(o) { const l = barandillasDe(o, "both").filter(v => v.length > 1).map(v => mBar({v, de: o.id, z0: o.z0 || 0})); if (l.length) pon(l); }

  /* ---- Roof */
  const TIPOS_C = [["hip", "Hip"], ["gable", "Gable"], ["shed", "Shed"]], modoCub = () => opt.modoCub || "muros";
  const mCub = (v, e) => { const o = {t: "cubierta", clase: cl(), v: v.map(q2), pend: pendientesDe(v, opt.cubT || "hip", num0("cubP", FORMA.cubierta.pend)), alero: num0("cubA", FORMA.cubierta.alero), esp: opt.cubE || FORMA.cubierta.esp, z0: num0("cubZ", altura())}; if (e) o.cierre = e; return o; };
  const gruesoMuros = () => { const l = listaEdit().filter(o => o.t === "muro" && !o.estudio).sort((a, b) => largoMuro(b) - largoMuro(a)); return l.length ? +l[0].e || MURO.e : 0; };
  const deMuros = p => contornoCubierta(listaEdit(), p);
  const finCub = () => { const v = pts; pts = []; tmp = null; if (v.length > 2 && enCapa()) pon([mCub(v)]); };
  HX.cubierta = {
    fin: finCub,
    clic(p) { if (!soloCapa("Roofs")) return; if (modoCub() === "muros") { const v = deMuros(p); if (!v) { toast("Click inside the outline of the walls"); return; } pon([mCub(v, gruesoMuros())]); return; } if (cerca(p)) { finCub(); return; } if (pts.length && dist(p, pts[pts.length - 1]) < 1) return; pts.push(q2(p)); ayuda(); },
    tmp(p) { if (!enCapa()) return null; if (modoCub() === "muros") { const v = deMuros(p); return v ? [mCub(v)] : null; } if (!pts.length) return null; const v = pts.concat([q2(p)]); return v.length > 2 && Math.abs(areaV(v)) > 1e4 && dist(p, pts[pts.length - 1]) > 1 ? [mCub(v)] : [{t: "linea", clase: "l-0.05", a: pts[0], b: q2(p)}]; },
    ayuda: () => modoCub() === "muros" ? "Click inside the walls: the roof goes over their outer face" : pts.length ? "Next corner · click the first one, double tap or Enter to close" : "First corner of the outline of the walls (the overhang is added)",
    modo: () => modosM("modoCub", "muros", [["muros", "From Walls"], ["poli", "Polygon"]]) + " " + sele("cubT", TIPOS_C, "hip") + " Slope % " + inpM("cCp", "cubP", FORMA.cubierta.pend) + " Overhang " + inpM("cCa", "cubA", FORMA.cubierta.alero) + " Thickness " + inpM("cCe", "cubE", FORMA.cubierta.esp) + " Bearing " + texto("cubZ", nfmt(enCapa() ? altura() : 0), "Height of its underside at the outer face of the wall, from the elevation of the layer. Empty: the wall height"),
  };

  /* ---- Contour Elevations: una línea que cruza las curvas les va dando su cota, en el orden en que las cruza */
  const CURVAS = ["linea", "polilinea", "arco", "circulo", "ovalo", "curva3"], m2 = mm => nfmt(Math.round(mm / 10) / 100);
  function cruzadas(a, b) {
    const c = cajaPts([a, b]), out = []; escalaPintado = escalaAct();
    for (const o of listaEdit()) { if (!CURVAS.includes(o.t) || o.estudio) continue; const k = cajaObj(o); if (k[2] < c[0] || k[0] > c[2] || k[3] < c[1] || k[1] > c[3]) continue; const v = poliAprox(o); if (o.cerrada) v.push(v[0]); let m = null; for (let i = 1; i < v.length; i++) { const x = cruce(a, b, v[i - 1], v[i]); if (x && (!m || x[2] < m[2])) m = x; } if (m) out.push({o, t: m[2], p: [m[0], m[1]]}); }
    return out.sort((x, y) => x.t - y.t);
  }
  const cotaI = i => (num0("ccZ", 0) + i * num0("ccD", 1)) * 1000;
  // los trozos que siguen a una curva (cortada por su rótulo no, pero sí partida en dos líneas que se tocan) llevan su misma cota
  function contagia(l) { const ext = o => { const v = o.t === "linea" ? [o.a, o.b] : o.t === "polilinea" && !o.cerrada ? [o.v[0], o.v[o.v.length - 1]] : []; return v.map(p => Math.round(p[0]) + "," + Math.round(p[1])); }, M1 = new Map(); for (const o of listaEdit()) if (CURVAS.includes(o.t) && !o.bloq) for (const k of ext(o)) (M1.get(k) || M1.set(k, []).get(k)).push(o); const pila = l.slice(), ya = new Set(l); while (pila.length) { const o = pila.pop(); for (const k of ext(o)) { const s = M1.get(k) || []; if (s.length !== 2) continue; for (const x of s) if (!ya.has(x)) { ya.add(x); x.cz = o.cz; delete x.zs; pila.push(x); } } } return ya.size; }
  HX.cotacurvas = {
    clic(p) {
      if (!soloCapa("Contour lines")) return; if (!pts.length) { pts = [q2(p)]; ayuda(); return; } const X = cruzadas(pts[0], p).filter(x => !x.o.bloq); pts = []; tmp = null; if (!X.length) { toast("The line does not cross any unlocked contour"); ayuda(); return; }
      marca(); X.forEach((x, i) => { x.o.cz = Math.round(cotaI(i)); delete x.o.zs; }); const n = contagia(X.map(x => x.o)); cambiado(); toast(n + " contour lines: from " + m2(cotaI(0)) + " to " + m2(cotaI(X.length - 1)) + " m. When they all have it: AEC › Terrain › Create Site Model", 5000); ayuda();
    },
    tmp(p) {
      if (!enCapa()) return null; const e = escalaAct(), rot = (q, t) => ({t: "texto", clase: "l-text", p: [q[0] + 1.2 * e, q[1] + 0.6 * e], txt: t, pt: 7, pluma: [0, 64, 255]});
      if (!pts.length) { let m = null, d = 8 / escPx(); for (const o of listaEdit()) if (o.cz !== undefined && CURVAS.includes(o.t)) { const x = distObj(p, o); if (x < d) { d = x; m = o; } } return m ? [rot(p, m2(m.cz))] : null; }
      return [{t: "linea", clase: "l-0.05", pluma: [0, 64, 255], a: pts[0], b: q2(p)}].concat(cruzadas(pts[0], p).slice(0, 200).map((x, i) => rot(x.p, m2(cotaI(i)))));
    },
    ayuda: () => pts.length ? "End of the line, across the contours, going up (or down, with a negative interval)" : "Draw a line across the contours, starting at the one of the first elevation · hover a contour to see the one it has",
    modo: () => "First (m) " + '<input data-ht="ccZ" value="' + nfmt(num0("ccZ", 0)) + '" inputmode="decimal">' + " Interval (m) " + '<input data-ht="ccD" value="' + nfmt(num0("ccD", 1)) + '" inputmode="decimal">',
  };

  /* ---- Create Site Model */
  const CURVA_RE = /curva|nivel|cota|altim|topo|contour|mdt|mde|relieve|directora|maestra/i;
  function fuentes(capas) {
    const s = sel().filter(tieneCota), out = new Map(), mete = (k, o, c) => { if (!out.has(k)) out.set(k, {k, l: []}); out.get(k).l.push({o, c}); };
    if (s.length && !capas) { for (const o of s) mete("Selected objects", o, capaAct()); return [...out.values()]; }
    const L = capas || (enCapa() && capaAct().objetos.some(tieneCota) ? [capaAct()] : D.capas); for (const c of L) for (const o of c.objetos) if (tieneCota(o)) mete(!o.clase || /^(l-0\.05|None)$/.test(o.clase) ? c.n : o.clase, o, c); return [...out.values()];
  }
  async function dlgTerreno(capas) {
    const F = fuentes(capas); if (!F.length) { toast("No contour lines with their elevation. Import the DWG (it keeps them) or give it to them with Contour Elevations, in AEC › Terrain", 6000); return; }
    const forma = capas ? null : sel().find(o => !tieneCota(o) && (o.t === "rect" || o.t === "circulo" || o.t === "polilinea" && o.cerrada)), info = F.map(f => Object.assign(f, {T: terrenoDe(f.l.map(x => x.o), {})})).filter(f => f.T.z), hayC = info.some(f => CURVA_RE.test(f.k)); if (!info.length) return;
    const lib = n => { let k = n, i = 2; while (D.capas.some(c => c.n === k)) k = n + " " + i++; return k; }, c = (k, t, v, x) => "<label>" + t + '<input name="' + k + '" value="' + v + '"' + (x || "") + ' inputmode="decimal"></label>';
    const elegidos = m => info.filter((_, i) => m.querySelector("[name=f" + i + "]").checked), rango = l => { const Z = l.flatMap(f => f.T.z); return Z.length ? [Math.min(...Z), Math.max(...Z)] : null; }; let ul = null;
    const r = await dialogo("Create Site Model", '<div class="grupoDlg"><b>From</b>' + info.map((f, i) => '<label><input type="checkbox" name="f' + i + '"' + (!hayC || CURVA_RE.test(f.k) ? " checked" : "") + "> " + esc(f.k) + ' <span class="gris">' + (f.T.curvas.length ? f.T.curvas.length + " contours" : "") + (f.T.puntos.length ? (f.T.curvas.length ? ", " : "") + f.T.puntos.length + (f.T.puntos.length > 1 ? " points" : " point") : "") + " · " + m2(f.T.z[0]) + (f.T.z[1] > f.T.z[0] ? "–" + m2(f.T.z[1]) : "") + " m</span></label>").join("") + '</div><div class="grupoDlg"><b>Elevation</b>' + c("cero", "±0,00 of the project is at (m)", "") + c("eq", "Contour Interval (m)", "", ' placeholder="as they are"') + c("maestra", "Index Contour Every", FORMA.terreno.maestra) + c("base", "Base Below the Lowest Point (m)", 1) + '</div><div class="grupoDlg"><b>Result</b><label>Design Layer<input name="capa" value="' + esc(lib("Terreno")) + '"></label>' + (forma ? '<label><input type="checkbox" name="recorta" checked> Crop to the selected shape</label>' : "") + '<label><input type="checkbox" name="quita" checked> Remove the source lines (the site model keeps them inside)</label></div><p class="notaVP">In plan everything stays flat, at the level of its layer. 3D views, sections, STL, IFC and Vectorworks get the relief.</p>', [["Cancel", null], ["Create", 1]],
      m => { ul = m; const q = m.querySelector("[name=cero]"); let tocado = false; q.oninput = () => { tocado = true; }; const p = () => { const z = rango(elegidos(m)); if (!tocado) q.value = z ? m2(z[0]) : ""; }; info.forEach((_, i) => m.querySelector("[name=f" + i + "]").onchange = p); p(); });
    if (!r) return; const E = info.filter((_, i) => r.f["f" + i]), z = rango(E); if (!z) { toast("Choose where the contours are"); return; }
    toast("Working out the terrain…", 20000); await new Promise(x => setTimeout(x, 40)); const O = E.flatMap(f => f.l.map(x => x.o)); let tol = 20, T; do { T = terrenoDe(O, {tol}); tol *= 2; } while (T.curvas.reduce((s, k) => s + k[2].length / 2, 0) + T.puntos.length > 60000 && tol < 5000);
    const n = (k, d) => { const v = pnum(r.f[k]); return isFinite(v) && String(r.f[k]).trim() !== "" ? v : d; }, o = {id: nid(), t: "terreno", clase: "l-0.05", curvas: T.curvas, puntos: T.puntos, cero: Math.round(n("cero", z[0] / 1000) * 1000), maestra: Math.max(1, Math.round(n("maestra", 5))), base: Math.max(1, n("base", 1) * 1000)}; if (n("eq", 0) > 0) o.eq = Math.round(n("eq", 0) * 1000); if (forma && r.f.recorta) o.borde = dedup(poliAprox(forma)).map(q2).filter((p, i, l) => dist(p, l[(i + 1) % l.length]) > 1);
    let mal; try { mal = validaForma(o); } catch (e) { console.error(e); mal = e.message; } if (mal) { toast("Site model: " + mal, 5000); return; }
    marca(); const esc0 = E[0].l[0].c.escala; if (r.f.quita) { const s = new Set(O.filter(x => !x.bloq)); for (const k of D.capas) if (k.objetos.some(x => s.has(x))) k.objetos = k.objetos.filter(x => !s.has(x)); }
    const nom = (r.f.capa || "Terreno").trim(), ya = D.capas.find(k => k.n === nom), k = ya || {id: nid(), n: nom, escala: esc0, vis: 0, objetos: []}; if (!ya) D.capas.unshift(k); k.objetos.unshift(o); if (!capas) for (const h of D.hojas) for (const v of h.viewports || []) if ((!v.capas || !v.capas.length) && !ya) v.capas = D.capas.filter(x => x !== k).map(x => x.n);
    while (pilaGrupo.length) pilaGrupo.pop(); irVista(k.id); selec.clear(); selec.add(o); cambiado(); encuadrar(); const Z = mallaTerreno(o).z; toast(resumenT(o) + " · from " + m2(Z[0] - o.cero) + " to " + m2(Z[1] - o.cero) + " m from ±0,00 · see it in a 3D view", 6000);
  }
  const resumenT = o => o.curvas.length + " contours" + (o.puntos.length ? " and " + o.puntos.length + (o.puntos.length > 1 ? " points" : " point") : "") + ", " + nfmt(mallaTerreno(o).T.length) + " triangles";
  // recortar el terreno con una forma cerrada elegida a la vez
  function recorta() { const s = sel(), f = s.find(o => o.t === "rect" || o.t === "circulo" || o.t === "polilinea" && o.cerrada); let t = s.find(o => o.t === "terreno"); if (!t) for (const c of D.capas) t = t || c.objetos.find(o => o.t === "terreno" && !o.bloq); if (!f || !t) { toast("Select the closed shape to crop it with" + (t ? "" : " (there is no site model)")); return; } marca(); const b = t.borde; t.borde = dedup(poliAprox(f)).map(q2).filter((p, i, l) => dist(p, l[(i + 1) % l.length]) > 1); if (validaForma(t)) { t.borde = b; if (!b) delete t.borde; toast("The shape is outside the terrain"); return; } cambiado(); }
  // cota del terreno en un punto, desde el ±0,00 (la usa Elevation Benchmark)
  function cotaEn(p) { for (const c of D.capas) if (c === capaAct() || visCapa(c) !== 2) for (const o of c.objetos) if (o.t === "terreno") { const z = zTerreno(o, p); if (z !== null) return Math.round((z - cotaTerr(o)) / 10) * 10 + (+c.cota || 0); } return null; }
  function sacaCurvas(o) { marca(); const l = listaEdit(), g = {id: nid(), t: "grupo", clase: "None", nombre: "Contours", objetos: curvasTerreno(o).map(c => ({id: nid(), t: "polilinea", cerrada: c.cerrada, clase: o.clase, cz: c.z, v: c.v.map(q2)})).concat((o.puntos || []).map(p => ({id: nid(), t: "locus", clase: o.clase, cz: p[2], p: [p[0], p[1]]})))}; l.splice(l.indexOf(o) + 1, 0, g); selec.clear(); selec.add(g); cambiado(); toast(g.objetos.length + " objects, each with its elevation"); }

  /* ---- Object Info */
  const C = (k, v, extra) => '<input data-cu="' + k + '" value="' + (typeof v === "number" ? nfmt(v) : esc(v === undefined || v === null ? "" : v)) + '"' + (extra || "") + ' inputmode="decimal">', S = (k, l, v) => '<select data-cu="' + k + '">' + opcSel(l, v) + "</select>", B = (k, t) => '<button class="btn" data-cub="' + k + '">' + t + "</button>";
  function info(o) {
    if (o.t === "rampa") {
      const R = trazaRampa(o), ok = R && !R.corta, L = ok ? R.piezas.filter(q => q.tipo === "tramo").map(q => q.L) : [], p = ok ? Math.round(Math.abs(R.pend) * 1000) / 10 : 0;
      return fila("Width", [C("ancho", o.ancho)]) + fila("Height · Slope %", [C("h", o.h || 0), C("slope", p)]) + fila("Flights", [ro(L.map(x => nfmt(Math.round(x))).join(" + ") || "too short")], true) + (ok ? fila("Accessible (CTE)", [ro(p <= 4 ? "yes" : L.every(x => x <= 9000 && p <= maxRampa(x) + 0.05) ? "yes" : "no: " + (Math.max(...L) > 9000 ? "9 m per flight" : maxRampa(Math.max(...L)) + " % for this length"))], true) : "") + fila("Slab · Landing", [C("losa", o.losa === undefined ? FORMA.rampa.losa : o.losa, ' title="0: solid down to the base"'), C("descanso", o.descanso || FORMA.rampa.descanso)]) + fila("Base", [C("z0", o.z0 || 0)]) + fila("Slope Text", [S("rotulo", [["1", "Shown"], ["0", "Hidden"]], o.rotulo === false ? "0" : "1")]) + '<div class="botones">' + B("gira", "Reverse Direction") + B("bar", "Add Railings") + "</div>";
    }
    if (o.t === "barandilla") { const v = o.v, L = v.slice(1).reduce((s, q, i) => s + Math.hypot(dist(q, v[i]), (q[2] || 0) - (v[i][2] || 0)), 0) + (o.cerrada ? dist(v[0], v[v.length - 1]) : 0); return fila("Type", [S("tipo", TIPOS_B, o.tipo || "barrotes")]) + fila("Height · Base", [C("alto", o.alto || FORMA.barandilla.alto), C("z0", o.z0 || 0)]) + fila("Length", [ro(fmtL(L))], true) + (o.de ? '<div class="botones">' + B("rehaz", "Fit Again to Its Stair or Ramp") + "</div>" : ""); }
    if (o.t === "cubierta") {
      const F = faldones(o), A = F.caras.reduce((s, c) => s + Math.abs(areaV(c.pol)) * Math.hypot(1, c.pend || 0), 0) / 1e6, zm = Math.max(...F.caras.flatMap(c => c.pol.map(p => c.z(p) + (+o.esp || 0) * Math.hypot(1, c.pend || 0))));
      return fila("Type · Slope %", [S("ctipo", [["", "—"]].concat(TIPOS_C), ""), C("cpend", o.pend.find(p => p !== null))]) + fila("Overhang · Thickness", [C("alero", o.alero || 0), C("esp", o.esp)]) + fila("Bearing Height", [C("z0", o.z0 || 0)]) + fila("Wall up to It", [C("cierre", o.cierre || 0, ' title="Thickness of the wall that goes up to the roof (gable ends). 0: none"')]) + fila("Surface · Top", [ro(nfmt(Math.round(A * 100) / 100) + " m²"), ro("+" + nfmt(Math.round(zm)))], true) + fila("Slope Arrows", [S("flechas", [["1", "Shown"], ["0", "Hidden"]], o.flechas === false ? "0" : "1")]) +
        (o.v.length <= 40 ? o.v.map((p, i) => fila("Side " + (i + 1) + " · " + nfmt(Math.round(dist(p, o.v[(i + 1) % o.v.length]))), [C("lado" + i, o.pend[i], ' placeholder="gable" data-lado="' + i + '"')])).join("") : "");
    }
    if (o.t === "terreno") { const m = mallaTerreno(o); return fila("Contours · Points", [ro(o.curvas.length), ro((o.puntos || []).length)], true) + fila("From · To (m)", [ro(m2(m.z[0])), ro(m2(m.z[1]))], true) + fila("±0,00 is at (m)", [C("cero", cotaTerr(o) / 1000)]) + fila("Contour Interval (m)", [C("eq", o.eq ? o.eq / 1000 : "", ' placeholder="' + m2(pasoCurvas(Object.assign({}, o, {eq: 0}))) + '"')]) + fila("Index Every", [C("maestra", o.maestra || FORMA.terreno.maestra)]) + fila("Index Labels", [S("rotulos", [["1", "Shown"], ["0", "Hidden"]], o.rotulos === false ? "0" : "1")]) + fila("Base (m)", [C("base", (o.base === undefined ? FORMA.terreno.base : o.base) / 1000)]) + '<div class="botones">' + (o.borde ? B("sinborde", "Remove Crop") : "") + B("curvas", "Extract Contours") + "</div>"; }
    return "";
  }
  // la cota de una curva o un punto que la lleva
  const filaCota = o => o.zs ? fila("Elevation (m)", [ro(m2(Math.min(...o.zs)) + " – " + m2(Math.max(...o.zs)))], true) : o.cz !== undefined ? fila("Elevation (m)", [C("cz", o.cz / 1000)]) : "";
  function ata(p, o) {
    p.querySelectorAll("[data-cu]").forEach(i => i.onchange = () => {
      const k = i.dataset.cu, n = pnum(i.value), vacio = i.value.trim() === "", tx = ["tipo", "ctipo", "rotulo", "flechas", "rotulos"].includes(k), l = /^lado(\d+)$/.exec(k); if (!tx && !l && !(k === "eq" && vacio) && !isFinite(n) || ["ancho", "alto", "esp", "maestra", "descanso"].includes(k) && !(n > 0)) { pintaInfo(); return; }
      marca(); const antes = clon(Object.assign({}, o, {curvas: 0, puntos: 0, objetos: 0, malla: 0}));
      if (l) { const q = o.pend.slice(); q[+l[1]] = vacio ? null : n; if (q.some(x => x !== null)) o.pend = q; else toast("At least one side has to slope"); }
      else if (k === "slope") { const R = trazaRampa(o); if (R && !R.corta) o.h = r3(R.total * n / 100); } else if (k === "ctipo") { if (i.value) o.pend = pendientesDe(o.v, i.value, o.pend.find(x => x !== null) || FORMA.cubierta.pend); } else if (k === "cpend") o.pend = o.pend.map(x => x === null ? null : n);
      else if (["rotulo", "flechas", "rotulos"].includes(k)) { if (i.value === "1") delete o[k]; else o[k] = false; } else if (k === "tipo") o.tipo = i.value; else if (["cero", "cz"].includes(k)) o[k] = Math.round(n * 1000); else if (k === "eq") { if (vacio || !(n > 0)) delete o.eq; else { o.eq = Math.round(n * 1000); const m = mallaTerreno(o); if ((m.z[1] - m.z[0]) / o.eq > 2000) { delete o.eq; toast("Too many contours"); } } } else if (k === "base") o.base = Math.max(1, n * 1000);
      else if (k === "maestra") o.maestra = Math.max(1, Math.round(n)); else if (["z0", "cierre"].includes(k)) { if (n) o[k] = n; else delete o[k]; } else if (["losa", "alero"].includes(k)) o[k] = Math.max(0, n); else o[k] = n;
      const m = o.t === "terreno" || !FORMAS.includes(o.t) ? null : validaForma(o); if (m) { toast(m); for (const q of Object.keys(antes)) if (antes[q] !== 0) o[q] = antes[q]; } cambiado(); pintaInfo();
    });
    p.querySelectorAll("[data-cub]").forEach(b => b.onclick = () => {
      const k = b.dataset.cub; if (k === "bar") { barandillasA(o); return; } if (k === "curvas") { sacaCurvas(o); return; }
      if (k === "rehaz") { const r = Ops.busca(D, o.de), l = r && r.o ? barandillasDe(r.o, "both") : []; if (!l.length) { toast("Its stair or ramp is not there any more"); return; } marca(); const d = v => dist(v[0], o.v[0]) + dist(v[v.length - 1], o.v[o.v.length - 1]); o.v = l.sort((x, y) => d(x) - d(y))[0]; if (r.o.z0) o.z0 = r.o.z0; else delete o.z0; cambiado(); return; }
      marca(); if (k === "gira") o.v = o.v.slice().reverse(); if (k === "sinborde") delete o.borde; cambiado(); pintaInfo();
    });
    p.querySelectorAll("[data-lado]").forEach(i => i.onfocus = () => { const k = +i.dataset.lado; tmp = [{t: "linea", clase: "l-0.05", lw: 0.7, pluma: [0, 64, 255], a: o.v[k], b: o.v[(k + 1) % o.v.length]}]; pedir(); }); p.querySelectorAll("[data-lado]").forEach(i => i.onblur = () => { if (herr === "sel") { tmp = null; pedir(); } });
  }
  function asas(o, A) { const v = o.t === "terreno" ? o.borde || [] : o.v; v.forEach((p, i) => A.push({p: [p[0], p[1]], set: q => { const l = (o.t === "terreno" ? o.borde : o.v).slice(); l[i] = l[i].length > 2 ? [q[0], q[1], l[i][2]] : [q[0], q[1]]; if (o.t === "terreno") o.borde = l; else o.v = l; }})); }
  return {info, ata, asas, filaCota, dlgTerreno, recorta, cotaEn, barandillasA};
})();
