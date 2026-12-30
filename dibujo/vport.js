"use strict";
/* vport.js · viewports como en Vectorworks: capas y clases visibles / en gris / invisibles, Class Overrides, Advanced Properties,
   recorte con cualquier forma, giro, título del dibujo, copiar y pegar, aplicar ajustes a otros; y Export PDF y Publish. */

/* ======================================================================== paleta Object Info de un viewport */
const leeEsc = t => { const m = String(t).trim().match(/^(?:1\s*[:_/]\s*)?([\d.,]+)$/), n = m ? pnum(m[1]) : NaN; return n > 0 ? n : NaN; };
// proyección de un viewport, como en Object Info de Vectorworks: View, Background Render; y lo propio de una sección
const MODOS3D = [["oculta", "Hidden Line"], ["discontinua", "Dashed Hidden Line"], ["alambre", "Wireframe"]];
const opcSel = (l, v) => l.map(([k, t]) => '<option value="' + esc(k) + '"' + (k === v ? " selected" : "") + '>' + esc(t) + '</option>').join("");
const NOM_VISTA = v => v.corte ? "Section" : !v.vista3d ? "Top/Plan" : v.vista3d.dir ? "Custom View" : v.vista3d.vista;
function vista3dVP(o) {
  if (!window.Tres) return ""; const w = o.corte || o.vista3d, cl = clasesLista().map(c => [c, c]);
  return '<div class="vpT">' + (o.corte ? "Section" : "View") + '</div>' + (o.corte ? fila("Depth", ['<input data-k3="prof" inputmode="decimal" value="' + (o.corte.prof ? nfmt(o.corte.prof) : "") + '" placeholder="infinite">']) + fila("Cut Class", ['<select data-k3="clase">' + opcSel(cl, o.corte.clase || "l-0.18") + '</select>']) + fila("Cut Fill", ['<select data-k3="trama">' + opcSel([["", "White"]].concat(nombresTrama().map(t => [t, t])), o.corte.trama || "") + '</select>']) + fila("Beyond Class", ['<select data-k3="claseV">' + opcSel(cl, o.corte.claseV || "l-0.05") + '</select>'])
    : fila("View", ['<select data-k3="vista">' + opcSel([["Top/Plan", "Top/Plan"]].concat(Tres.DIRS().map(d => [d, d]), o.vista3d && o.vista3d.dir ? [["dir", "Custom View"]] : [], Tres.abierto() || Tres.hayVista() ? [["actual", "As in the 3D view now"]] : []), !o.vista3d ? "Top/Plan" : o.vista3d.dir ? "dir" : o.vista3d.vista) + '</select>'])) +
    (w ? fila("Render", ['<select data-k3="modo">' + opcSel(MODOS3D, w.modo || "oculta") + '</select>']) + (o.corte ? fila("Grid Lines", ['<label><input type="checkbox" data-k3="ejes"' + (o.ejes === false ? "" : " checked") + "> perpendicular to the cut</label>"]) : "") + (w.modo === "discontinua" ? fila("Hidden Class", ['<select data-k3="claseO">' + opcSel(cl, w.claseO || "l-dotted") + '</select>']) : "") + '<div class="botones">' + (o.corte ? '<button class="btn" id="bGiraC">Reverse Direction</button>' : "") + '<button class="btn" id="bEnc3">Fit Crop to Drawing</button><button class="btn" id="bLin3">Convert to Lines…</button></div>' : "");
}
function ataVista3d(p, o) {
  p.querySelectorAll("[data-k3]").forEach(i => i.onchange = () => {
    marca(); const k = i.dataset.k3, x = i.value; if (k === "ejes") { if (i.checked) delete o.ejes; else o.ejes = false; cambiado(); return; } const w = o.corte || o.vista3d;
    if (k === "vista") { if (x === "dir") return; if (x === "Top/Plan") { delete o.vista3d; const c = cajaCapas(capasDeVP(o)); if (c) recentraVP(o, c); } else { o.vista3d = Object.assign({modo: "oculta"}, o.vista3d, {vista: x}); delete o.vista3d.dir; if (x === "actual") { o.vista3d.vista = "Custom View"; o.vista3d.dir = Tres.dirActual(); } if (!Tres.encuadraVP(o)) toast("There are no solids or walls in its layers"); } }
    else if (k === "prof") { const n = pnum(x); if (n > 0) w.prof = n; else delete w.prof; } else if (x) w[k] = x; else delete w[k];
    cambiado();
  });
  if ($("bEnc3")) $("bEnc3").onclick = () => { marca(); Tres.encuadraVP(o); cambiado(); }; if ($("bLin3")) $("bLin3").onclick = () => Tres.vpALineas(o); if ($("bGiraC")) $("bGiraC").onclick = () => { marca(); [o.corte.a, o.corte.b] = [o.corte.b, o.corte.a]; Tres.encuadraVP(o); cambiado(); };
}
function cajaCapas(capas) { let c = null; for (const k of capas) for (const o of k.objetos) { escalaPintado = k.escala; const q = cajaObj(o); if (isFinite(q[0])) c = c ? [Math.min(c[0], q[0]), Math.min(c[1], q[1]), Math.max(c[2], q[2]), Math.max(c[3], q[3])] : q; } return c; }
function recentraVP(v, c) { const w = (c[2] - c[0]) * 0.03, h = (c[3] - c[1]) * 0.03; v.recorte = rectR([c[0] - w, c[1] - h, c[2] + w, c[3] + h]); }
/* Create Section Viewport: la línea del corte en planta, el lado hacia el que se mira y el viewport en una hoja */
async function creaSeccion(a, b) {
  const capas = D.capas.filter(c => visCapa(c) !== 2), usadas = D.hojas.flatMap(h => (h.viewports || []).filter(v => v.corte)).length, letra = String.fromCharCode(65 + usadas % 26), cl = clasesLista().map(c => [c, c]);
  const r = await dialogo("Create Section Viewport", '<label>Name<input name="n" value="Section ' + letra + '"></label><label>Create on Layer<select name="h">' + opcSel(D.hojas.map(h => [h.id, h.n + (h.titulo ? " · " + h.titulo : "")]).concat([["nueva", "New Sheet Layer…"]]), (D.hojas[0] || {}).id || "nueva") + '</select></label><label>Scale 1:<input name="e" inputmode="decimal" value="' + nfmt(capaAct().escala) + '"></label><label>Depth beyond the cut (mm, empty: infinite)<input name="p" inputmode="decimal"></label><label>Cut Class<select name="cl">' + opcSel(cl, "l-0.18") + '</select></label><label>Cut Fill<select name="tr">' + opcSel([["", "White"]].concat(nombresTrama().map(t => [t, t])), "") + '</select></label><label>Render<select name="m">' + opcSel(MODOS3D, "oculta") + '</select></label>' + chkP("marca", "Draw the section line in this layer", true) + '<b style="display:block;margin-top:8px">Layers</b>' + D.capas.map(c => chkP("c_" + c.id, esc(c.n), capas.includes(c))).join(""), [["Cancel", null], ["OK", 1]]);
  if (!r) return; const cs = D.capas.filter(c => r.f["c_" + c.id]).map(c => c.n); if (!cs.length) { toast("Choose at least one layer"); return; } marca(); const h = hojaPara(r.f.h, r.f.n), v = {id: nid(), n: r.f.n || "Section", escala: leeEsc(r.f.e) || capaAct().escala, centro: [papelDe(h)[0] / 2, papelDe(h)[1] / 2], recorte: rectR([-1000, -1000, 1000, 1000]), capas: cs, anotaciones: [], rotulo: {}, corte: {a: a.map(r3), b: b.map(r3), modo: r.f.m, clase: r.f.cl}}; if (pnum(r.f.p) > 0) v.corte.prof = pnum(r.f.p); if (r.f.tr) v.corte.trama = r.f.tr;
  if (!Tres.encuadraVP(v)) { hist.pop(); toast("That line does not cut any solid or wall of those layers"); return; }
  if (r.f.marca) capaAct().objetos.push(marcaCorte(a, b, letra, capaAct().escala)); h.viewports.push(v); irVista(h.id); selec.clear(); selec.add(v); ponHerr("sel"); cambiado(); encuadrar();
}
// marca del corte en planta: línea, flechas hacia donde se mira y la letra en cada extremo
function marcaCorte(a, b, letra, e) {
  const L = dist(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1], u[0]], P = (p, x, y) => [r3(p[0] + u[0] * x * e + n[0] * y * e), r3(p[1] + u[1] * x * e + n[1] * y * e)], o = [{t: "linea", clase: "l-dashed", a: a.map(r3), b: b.map(r3)}];
  for (const p of [a, b]) o.push({t: "linea", clase: "l-0.18", a: p.map(r3), b: P(p, 0, 5)}, {t: "polilinea", cerrada: true, clase: "l-0.05", relleno: {color: [0, 0, 0]}, v: [P(p, 0, 7), P(p, -0.7, 5), P(p, 0.7, 5)]}, {t: "texto", clase: "l-text", p: P(p, 0, 8.6), txt: letra, pt: 8, negrita: true, alin: "centro", en_modelo: true}); o.forEach(x => x.id = nid()); return {id: nid(), t: "grupo", clase: "None", nombre: "Section " + letra, objetos: o};
}
function hojaPara(id, titulo) { let h = D.hojas.find(x => x.id === id); if (h) { h.viewports = h.viewports || []; return h; } const n = "P-" + String(D.hojas.length + 1).padStart(2, "0"), otra = D.hojas.find(x => x.cajetin); h = {id: nid(), n, titulo: titulo || "", papel: D.papel || [841, 594], objetos: [], viewports: []}; h.cajetin = otra ? {proyecto: otra.cajetin.proyecto, emplazamiento: otra.cajetin.emplazamiento, promotor: otra.cajetin.promotor, fase: otra.cajetin.fase, codigo: n, norte: otra.cajetin.norte} : {proyecto: D.nombre, codigo: n}; D.hojas.push(h); generaCajetin(h); return h; }
let soloYo = false;                                      // Layers y Classes de un viewport: ¿cambia para todos o solo en mi pantalla?
const nMias = v => { const m = misVis[v.id] || {}; return Object.keys(m.clases || {}).length + Object.keys(m.capas || {}).length; };
const paraQuien = v => '<div class="paraQ"><button type="button" class="btn' + (soloYo ? "" : " on") + '" data-pq="0">For everyone</button><button type="button" class="btn' + (soloYo ? " on" : "") + '" data-pq="1">Only me' + (nMias(v) ? " (" + nMias(v) + ")" : "") + '</button>' + (nMias(v) ? '<button type="button" class="btn" data-pq="x">Reset mine</button>' : "") + '</div><p class="notaVP">' + (soloYo ? "Only on your screen: nobody else sees it and the PDF ignores it, unless you ask for it when exporting." : "It is part of the drawing: the same for everyone, in the PDF and in Vectorworks.") + '</p>';
// pone lo mío de un viewport: si coincide con lo de todos, no hace falta guardarlo
function ponMia(v, k, n, vis) { const m = misVis[v.id] = misVis[v.id] || {}; m[k] = m[k] || {}; const t = sinMias(() => k === "capas" ? visCapaVP(v, n) : visClaseVP(v, n)); if (t === vis) delete m[k][n]; else m[k][n] = vis; guardaMisVis(); }
function infoViewport(p, o) {
  const g = geoVP(o), recto = recorteRecto(o), nEst = Object.keys(o.estilos || {}).length, av = Object.keys(o.avanzado || {}).length, R = o.rotulo;
  const chk = (k, on, t) => '<label><input type="checkbox" data-k="' + k + '"' + (on ? " checked" : "") + '> ' + t + '</label>';
  const visL = n => soloYo ? visCapaVP(o, n) : sinMias(() => visCapaVP(o, n));
  p.innerHTML = '<div class="cab"><b>Viewport</b>' + (o.giro ? " · rotated" : "") + (recto ? "" : " · shaped crop") + '</div>' +
    fila("Name", ['<input data-k="n" value="' + esc(o.n || "") + '">']) +
    fila("Scale 1:", ['<input data-k="escala" list="escVP" inputmode="decimal" value="' + nfmt(o.escala) + '"><datalist id="escVP">' + [1, 2, 5, 10, 20, 25, 50, 75, 100, 200, 250, 300, 400, 500, 1000].map(e => '<option value="' + e + '">').join("") + '</datalist>']) +
    (recto ? fila("ΔX · ΔY", [inp("w", (g.FR[2] - g.FR[0]) / o.escala), inp("h", (g.FR[3] - g.FR[1]) / o.escala)]) : "") + fila("Center (sheet)", [inp("cx", o.centro[0]), inp("cy", o.centro[1])]) + fila("Rotation", [inp("giro", o.giro || 0)]) +
    vista3dVP(o) + '<div class="vpT">Layers and Classes</div>' + paraQuien(o) + '<div class="lista"><div class="cabcol"><span class="vis3"><b>V</b><b>G</b><b>I</b></span><span>visible · grayed · invisible</span></div>' + conGrupos(D.capas.map(c => c.n).reverse(), "k", visL, n => '<div class="f" data-cvp="' + esc(n) + '">' + VIS3(visL(n), "data-x") + '<span class="n">' + esc(n) + '</span></div>', true) + '</div>' +
    '<div class="vpT">What is shown and how</div><div class="botones"><button class="btn" id="bClasesVP">Classes…' + (nEst ? " (" + nEst + " overridden)" : "") + '</button><button class="btn" id="bAvanzVP">Advanced Properties…' + (av ? " •" : "") + '</button><button class="btn" id="bAplicaVP">Apply to other viewports…</button></div>' +
    '<div class="vpT">Crop</div><div class="botones"><button class="btn" id="bRecPol">Draw Crop</button><button class="btn" id="bRecSel">Crop with Shape</button>' + (recto ? "" : '<button class="btn" id="bRecRec">Rectangle</button>') + '<button class="btn" id="bMoverDib">Pan Drawing…</button></div>' +
    fila("Crop Visible", ['<select data-k="borde"><option value="">No</option>' + clasesLista().map(c => '<option' + (c === o.borde ? " selected" : "") + '>' + esc(c) + '</option>').join("") + '</select>']) +
    '<div class="vpT">Drawing Label</div>' + chk("rotulo", !!R, "Number, title and scale") + (R ? fila("Number", ['<input data-k="rnum" value="' + esc(R.num || "") + '" placeholder="automatic: ' + numeroVP(hojaAct(), o) + '">']) + fila("Drawing Title", ['<input data-k="titulo" value="' + esc(o.titulo || "") + '" placeholder="' + esc(o.n || "") + '">']) + fila("Text Size", [inp("rpt", R.pt || 8)]) + chk("resc", R.escala !== false, "Scale") : "") +
    '<div class="botones" style="margin-top:10px"><button class="btn" id="bAnot">Annotations</button><button class="btn" id="bAlinVP">Align with…</button></div>';
  p.querySelectorAll("[data-k]").forEach(i => i.onchange = () => {
    const k = i.dataset.k, n = k === "escala" ? leeEsc(i.value) : pnum(i.value);
    if (["escala", "w", "h", "cx", "cy", "giro", "rpt"].includes(k) && !isFinite(n) || ["escala", "w", "h", "rpt"].includes(k) && !(n > 0)) { pintaInfo(); return; }
    marca();
    if (k === "n") o.n = i.value; if (k === "titulo") { if (i.value.trim()) o.titulo = i.value; else delete o.titulo; }
    if (k === "escala") { const f = n / o.escala; o.escala = n; o.recorte = recorteVP(o).map(q => [g.Mc[0] + (q[0] - g.Mc[0]) * f, g.Mc[1] + (q[1] - g.Mc[1]) * f]); generaCajetin(hojaAct()); }
    if (k === "w" || k === "h") { const W2 = (k === "w" ? n * o.escala : g.FR[2] - g.FR[0]) / 2, H2 = (k === "h" ? n * o.escala : g.FR[3] - g.FR[1]) / 2; o.recorte = rectR([g.Mc[0] - W2, g.Mc[1] - H2, g.Mc[0] + W2, g.Mc[1] + H2]); }
    if (k === "cx") o.centro[0] = n; if (k === "cy") o.centro[1] = n; if (k === "giro") { if (n % 360) o.giro = n % 360; else delete o.giro; }
    if (k === "borde") { if (i.value) o.borde = i.value; else delete o.borde; }
    if (k === "rotulo") { if (i.checked) o.rotulo = {}; else delete o.rotulo; } if (k === "rnum") o.rotulo.num = i.value.trim(); if (k === "rpt") o.rotulo.pt = n; if (k === "resc") o.rotulo.escala = i.checked;
    cambiado();
  });
  ataVista3d(p, o); const ponL = (l, vis) => { if (soloYo) { for (const n of l) ponMia(o, "capas", n, vis); pintaInfo(); pedir(); return; } marca(); for (const n of l) ponCapaVP(o, n, vis); cambiado(); };
  p.querySelectorAll("[data-cvp] i").forEach(i => i.onclick = () => ponL([i.closest("[data-cvp]").dataset.cvp], +i.dataset.vis)); ataGrupos(p, () => D.capas.map(c => c.n), ponL, pintaInfo);
  p.querySelectorAll("[data-pq]").forEach(b => b.onclick = () => { if (b.dataset.pq === "x") { delete misVis[o.id]; guardaMisVis(); pedir(); } else soloYo = b.dataset.pq === "1"; pintaInfo(); });
  $("bAnot").onclick = () => entraAnot(o); $("bAlinVP").onclick = () => alineaViewport(o); $("bClasesVP").onclick = () => dlgClasesVP(o); $("bAvanzVP").onclick = () => dlgAvanzadoVP(o); $("bAplicaVP").onclick = () => dlgAplicaVP(o);
  $("bRecPol").onclick = () => { recVP = o; ponHerr("recvp"); toast("Click the corners of the crop on the sheet; double click or Enter to finish"); };
  $("bRecSel").onclick = () => recortaConForma(o);
  if ($("bRecRec")) $("bRecRec").onclick = () => { marca(); o.recorte = rectR(g.FR); cambiado(); };
  $("bMoverDib").onclick = async () => { const r = await pideNum("Pan the drawing inside the viewport", [["x", "X Offset (model mm)", 0], ["y", "Y Offset (model mm)", 0]]); if (r) { marca(); o.recorte = recorteVP(o).map(q => [q[0] - r.x, q[1] - r.y]); cambiado(); } };
}
const rectR = c => [[c[0], c[1]], [c[2], c[1]], [c[2], c[3]], [c[0], c[3]]];
function ponCapaVP(v, n, vis) {
  const st = new Set(v.capas && v.capas.length ? v.capas : D.capas.map(c => c.n)), gr = new Set(v.capasGris || []);
  if (vis === 2) { if (st.size === 1 && st.has(n)) { toast("At least one layer has to be shown"); return; } st.delete(n); gr.delete(n); } else { st.add(n); if (vis === 1) gr.add(n); else gr.delete(n); }
  v.capas = D.capas.map(c => c.n).filter(x => st.has(x)); v.capasGris = v.capas.filter(x => gr.has(x)); if (!v.capasGris.length) delete v.capasGris;
}

/* ---- Classes…: visibilidad y Class Overrides (grosor, tipo de línea, color y relleno, solo en este viewport) */
async function dlgClasesVP(o) {
  const usadas = new Set(), rec = l => { for (const x of l || []) { usadas.add(x.clase || "l-0.05"); if (x.t === "grupo") rec(x.objetos); if (x.t === "simbolo") rec(((D.simbolos || {})[x.nombre] || {}).objetos); } };
  for (const c of capasDeVP(o)) rec(c.objetos); rec(o.anotaciones);
  const todas = clasesLista(), lista = todas.slice().sort((a, b) => usadas.has(b) - usadas.has(a)), vis = {}, est = clon(o.estilos || {}), mio = soloYo; for (const c of lista) vis[c] = mio ? visClaseVP(o, c) : sinMias(() => visClaseVP(o, c));
  const tramas = Object.keys(BIB.tramas).filter(t => /^arv/.test(t)).concat(Object.keys((D.recursos || {}).tramas || {}), Object.keys(BIB.tramas).filter(t => !/^arv/.test(t)));
  const op = (l, v) => l.map(([k, t]) => '<option value="' + esc(k) + '"' + (k === v ? " selected" : "") + '>' + esc(t) + '</option>').join("");
  const relK = r => r === undefined ? "=" : r === null ? "" : r.trama ? "t:" + r.trama : "c:" + hexC(r.color);
  const filaC = c => { const d = defClase(c), e = est[c] || {}, rk = relK(e.relleno); return '<tr data-c="' + esc(c) + '" class="' + (usadas.has(c) ? "" : "nousa") + '"><td>' + VIS3(vis[c], "data-x") + '</td><td class="nom">' + esc(c) + '</td>' +
    '<td><input data-e="lw" inputmode="decimal" list="lwVP" value="' + (e.lw !== undefined ? nfmt(e.lw) : "") + '" placeholder="' + nfmt(d.lw || 0.05) + '"></td>' +
    '<td><select data-e="linea">' + op([["=", "By class"], ["", "Solid"]].concat(Object.keys(BIB.lineas).map(k => [k, k])), e.linea === undefined ? "=" : e.linea || "") + '</select></td>' +
    '<td class="pl"><input type="checkbox" data-e="plOn"' + (e.pluma ? " checked" : "") + '><input type="color" data-e="pluma" value="' + hexC(e.pluma || d.pluma) + '"></td>' +
    '<td><select data-e="relleno">' + op([["=", "By class"], ["", "None"], ["c:#ffffff", "White"]].concat(rk.startsWith("c:") && rk !== "c:#ffffff" ? [[rk, "Color " + rk.slice(2)]] : [], [["c?", "Color…"]], tramas.map(t => ["t:" + t, t])), rk) + '</select></td></tr>'; };
  // las clases con el mismo prefijo, juntas bajo una fila que se pliega y cambia todas
  const gCl = c => { const g = grupoDe(c); return g && lista.filter(x => grupoDe(x) === g).length > 1 ? g : null; };
  const filasG = () => { const ya = new Set(); return lista.map(c => { const g = gCl(c); if (!g) return filaC(c); if (ya.has(g)) return ""; ya.add(g); return '<tr class="grT" data-g="' + esc(g) + '"><td>' + VIS3(-1, "data-x") + '</td><td class="nom" colspan="5"></td></tr>' + lista.filter(x => grupoDe(x) === g).map(filaC).join(""); }).join(""); };
  const html = '<div class="herrVP"><input id="fClVP" placeholder="Search class"><label><input type="checkbox" id="fUsVP" checked> Only classes in this viewport</label><span class="tresB">All shown: <button class="btn" data-todas="0">Visible</button><button class="btn" data-todas="1">Gray</button><button class="btn" data-todas="2">Invisible</button></span></div>' +
    '<datalist id="lwVP">' + GROSORES.map(x => '<option value="' + nfmt(x) + '">').join("") + '</datalist><div class="tablaVP"><table><thead><tr><th>V G I</th><th>Class</th><th>Line (mm)</th><th>Line Type</th><th>Pen</th><th>Fill</th></tr></thead><tbody>' + filasG() + '</tbody></table></div><p class="notaVP">' + (mio ? "Only on your screen. To change it for everyone, choose «For everyone» in Object Info." : "Empty or «By class» follows the class. It only changes this viewport, and objects drawn with attributes by class.") + '</p>';
  let quitar = false;
  const r = await dialogo("Classes · " + (o.n || "viewport") + (mio ? " · only me" : ""), html, (mio ? [] : [["Remove Overrides", "quita"]]).concat([["Cancel", null], ["OK", 1]]), m => {
    m.classList.add("ancho"); if (mio) m.classList.add("mio"); const filas = [...m.querySelectorAll("tr[data-c]")];
    const filtra = () => { const q = m.querySelector("#fClVP").value.toLowerCase(), u = m.querySelector("#fUsVP").checked; filas.forEach(f => f.hidden = (u && f.classList.contains("nousa") && !q) || !f.dataset.c.toLowerCase().includes(q)); grupos(q); }; const plT = Object.assign({}, navCol);
    const grupos = q => m.querySelectorAll("tr.grT").forEach(t => { const g = t.dataset.g, l = filas.filter(f => gCl(f.dataset.c) === g), v = l.filter(f => !f.hidden), pl = !q && plT["c:" + g]; t.hidden = !v.length; t.querySelector(".nom").textContent = (pl ? "▸ " : "▾ ") + g + " (" + v.length + ")"; const vs = v.map(f => vis[f.dataset.c]); t.querySelectorAll(".vis3 i").forEach(i => { i.classList.toggle("on", vs.length && vs.every(x => x === +i.dataset.vis)); i.onclick = () => { l.filter(f => !f._fuera).forEach(f => { vis[f.dataset.c] = +i.dataset.vis; pinta(f); }); filtra(); }; }); l.forEach(f => f._fuera = f.hidden); t.querySelector(".nom").onclick = () => { plT["c:" + g] = !plT["c:" + g]; filtra(); }; if (pl) l.forEach(f => f.hidden = true); });
    m.querySelector("#fClVP").oninput = filtra; m.querySelector("#fUsVP").onchange = filtra;
    setTimeout(filtra, 0); const pinta = f => f.querySelectorAll(".vis3 i").forEach(i => i.classList.toggle("on", +i.dataset.vis === vis[f.dataset.c]));
    filas.forEach(f => {
      const c = f.dataset.c, e = () => est[c] = est[c] || {};
      f.querySelectorAll(".vis3 i").forEach(i => i.onclick = () => { vis[c] = +i.dataset.vis; pinta(f); filtra(); });
      f.querySelector("[data-e=lw]").onchange = ev => { const n = pnum(ev.target.value); if (n > 0) e().lw = n; else { delete e().lw; ev.target.value = ""; } };
      f.querySelector("[data-e=linea]").onchange = ev => { if (ev.target.value === "=") delete e().linea; else e().linea = ev.target.value || null; };
      const co = f.querySelector("[data-e=pluma]"), on = f.querySelector("[data-e=plOn]"); co.oninput = () => { on.checked = true; e().pluma = rgbH(co.value); }; on.onchange = () => { if (on.checked) e().pluma = rgbH(co.value); else delete e().pluma; };
      f.querySelector("[data-e=relleno]").onchange = ev => {
        const v = ev.target.value; if (v === "=") delete e().relleno; else if (!v) e().relleno = null; else if (v.startsWith("t:")) e().relleno = {trama: v.slice(2)}; else if (v.startsWith("c:")) e().relleno = {color: rgbH(v.slice(2))};
        else { const i = document.createElement("input"); i.type = "color"; i.value = "#cccccc"; i.style.cssText = "width:34px;height:24px"; ev.target.after(i); i.oninput = () => e().relleno = {color: rgbH(i.value)}; e().relleno = {color: rgbH(i.value)}; i.click(); }
      };
    });
    m.querySelectorAll("[data-todas]").forEach(b => b.onclick = () => { filas.filter(f => !f.hidden || (f._fuera === false)).forEach(f => { vis[f.dataset.c] = +b.dataset.todas; pinta(f); }); filtra(); });
  });
  if (!r) return; if (mio) { for (const c of lista) ponMia(o, "clases", c, vis[c]); pintaInfo(); pedir(); return; } marca(); quitar = r.v === "quita";
  o.clases = Object.assign({}, o.clases || {}); for (const c of lista) { if (vis[c] === visClaseVP({clases: {}}, c)) delete o.clases[c]; else o.clases[c] = vis[c] === 1 ? "gris" : vis[c] === 0; }
  for (const c of Object.keys(est)) if (!Object.keys(est[c]).length) delete est[c];
  if (quitar || !Object.keys(est).length) delete o.estilos; else o.estilos = est;
  cambiado();
}
/* ---- Advanced Properties…: valores que multiplican grosores, tipos de línea, tramas y textos */
async function dlgAvanzadoVP(o) {
  const a = Object.assign({grosor: 1, tipo: 1, trama: 1, texto: 1}, o.avanzado || {});
  const r = await dialogo("Advanced Properties · " + (o.n || "viewport"), '<b>Attribute Scaling</b>' + [["grosor", "Line Weight Scale"], ["tipo", "Line Type Scale"], ["trama", "Hatch Line Scale"], ["texto", "Text Scale"]].map(([n, et]) => '<label class="linAv"><span>' + et + '</span><input name="' + n + '" value="' + nfmt(a[n]) + '" inputmode="decimal"></label>').join("") + '<p class="notaVP">1 = as drawn · 2 = double · 0,5 = half. Only in this viewport.</p>', [["Reset", "uno"], ["Cancel", null], ["OK", 1]]);
  if (!r) return; marca(); const n = {};
  if (r.v !== "uno") for (const k of ["grosor", "tipo", "trama", "texto"]) { const x = pnum(r.f[k]); if (x > 0 && Math.abs(x - 1) > 1e-9) n[k] = x; }
  if (Object.keys(n).length) o.avanzado = n; else delete o.avanzado; cambiado();
}
/* ---- los mismos ajustes en otros viewports (como un estilo de viewport) */
async function dlgAplicaVP(o) {
  const otros = D.hojas.flatMap(h => (h.viewports || []).filter(v => v !== o).map(v => [h, v])); if (!otros.length) { toast("There are no other viewports"); return; }
  const r = await dialogo("Apply settings of «" + (o.n || "viewport") + "»", '<b>Settings</b>' + [["capas", "Layers", false], ["clases", "Class visibility", true], ["estilos", "Class overrides", true], ["avanzado", "Advanced Properties", true], ["borde", "Crop Visible", false], ["escala", "Scale", false]].map(([k, t, on]) => '<label><input type="checkbox" name="q_' + k + '"' + (on ? " checked" : "") + '> ' + t + '</label>').join("") +
    '<b style="display:block;margin-top:10px">To</b>' + otros.map(([h, v], i) => '<label><input type="checkbox" name="v_' + i + '"> ' + esc(h.n) + ' · ' + esc(v.n || "viewport") + ' · 1:' + nfmt(v.escala) + '</label>').join(""), [["Cancel", null], ["Apply", 1]]);
  if (!r) return; const a = otros.filter((_, i) => r.f["v_" + i]); if (!a.length) return; marca();
  for (const [h, v] of a) {
    const c = k => { if (o[k] === undefined) delete v[k]; else v[k] = clon(o[k]); };
    if (r.f.q_capas) { c("capas"); c("capasGris"); } if (r.f.q_clases) c("clases"); if (r.f.q_estilos) c("estilos"); if (r.f.q_avanzado) c("avanzado"); if (r.f.q_borde) c("borde");
    if (r.f.q_escala && v.escala !== o.escala) { const g = geoVP(v), f = o.escala / v.escala; v.recorte = recorteVP(v).map(q => [g.Mc[0] + (q[0] - g.Mc[0]) * f, g.Mc[1] + (q[1] - g.Mc[1]) * f]); v.escala = o.escala; generaCajetin(h); }
  }
  cambiado(); toast("Applied to " + a.length + " viewport" + (a.length > 1 ? "s" : ""));
}

/* ======================================================================== recorte y tiradores */
let recVP = null;
// cambia el recorte sin mover el dibujo de su sitio en el papel
function ponRecorte(v, R, g) { const c = cajaPts(R), Mc = [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2]; v.centro = g.S(Mc); v.recorte = R; }
function terminaRecorte() {
  const v = recVP; recVP = null; if (!v || pts.length < 3) { pts = []; tmp = null; ponHerr("sel"); return; }
  marca(); const g = geoVP(v); ponRecorte(v, pts.map(p => g.Minv(p)), g); pts = []; tmp = null; ponHerr("sel"); selec.clear(); selec.add(v); cambiado();
}
function recortaConForma(v) {
  const h = hojaAct(), g = geoVP(v), dentroV = o => { const c = cajaObj(o); return c[0] < g.marco[1][0] && c[2] > g.marco[0][0] && c[1] < g.marco[1][1] && c[3] > g.marco[0][1]; };
  const f = sel().filter(esCerrado).concat((h.objetos || []).filter(o => !o.caj && esCerrado(o) && dentroV(o)).reverse())[0];
  if (!f) { toast("Draw a closed shape on the sheet, over the viewport (rectangle, polygon, circle…), and try again"); return; }
  marca(); ponRecorte(v, anillo(f).map(p => g.Minv(p)), g); h.objetos.splice(h.objetos.indexOf(f), 1); selec.clear(); selec.add(v); cambiado();
}
function asasVP(v) {
  if (anot) return []; const A = [], g0 = geoVP(v), arr = clon({R: recorteVP(v)}).R;
  if (recorteRecto(v)) {
    const F = g0.FR, m = [(F[0] + F[2]) / 2, (F[1] + F[3]) / 2];
    for (const [hx, hy] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) A.push({p: g0.S([hx < 0 ? F[0] : hx > 0 ? F[2] : m[0], hy < 0 ? F[1] : hy > 0 ? F[3] : m[1]]), set: q => {
      const w = g0.Minv(q), N = F.slice(), min = v.escala; if (hx < 0) N[0] = Math.min(w[0], F[2] - min); if (hx > 0) N[2] = Math.max(w[0], F[0] + min); if (hy < 0) N[1] = Math.min(w[1], F[3] - min); if (hy > 0) N[3] = Math.max(w[1], F[1] + min);
      ponRecorte(v, rectR(N), g0);
    }});
  } else if (arr.length <= 60) arr.forEach((_, i) => A.push({p: g0.pol[i], vert: true, set: q => { const R = arr.map(x => x.slice()); R[i] = g0.Minv(q); ponRecorte(v, R, g0); }}));
  if (v.rotulo) { const m = g0.marco[0], q = v.rotulo.pos || [0, -6]; A.push({p: [m[0] + q[0], m[1] + q[1]], set: s => v.rotulo.pos = [r3(s[0] - m[0]), r3(s[1] - m[1])]}); }
  return A;
}
function cajaVP(v) { const m = geoVP(v).marco; return [m[0][0], m[0][1], m[1][0], m[1][1]]; }
function copiaVP(v) { const c = clon(v); c.id = nid(); const ids = l => { for (const o of l || []) { o.id = nid(); if (o.objetos) ids(o.objetos); } }; ids(c.anotaciones); return c; }

/* ======================================================================== la hoja sobre el dibujo (Page), como en Vectorworks
   D.pagina = {papel: [ancho, alto] mm, c: centro (mm del modelo), ver: false si no se enseña}. Va a la escala de la capa activa, solo en las capas de
   diseño, y sirve para sacar un PDF de lo que cae dentro sin montar una lámina. Se mueve con Move Page (pulsación larga en la mano) y se
   cambia en File › Page Setup…. Mientras un dibujo no la tenga, sale la hoja en la que cabe, centrada en él. */
const PAGINAS = {"ISO A4": [210, 297], "ISO A3": [297, 420], "ISO A2": [420, 594], "ISO A1": [594, 841], "ISO A0": [841, 1189]};
let PAGDEF = null;
function cajaDibujado(solo) { let c = null; for (const k of D.capas) if (k === capaAct() || !solo && visCapa(k) !== 2) for (const o of k.objetos) { if (visCl(o) === 2) continue; escalaPintado = k.escala; const b = cajaObj(o); if (isFinite(b[0]) && isFinite(b[2])) c = c ? [Math.min(c[0], b[0]), Math.min(c[1], b[1]), Math.max(c[2], b[2]), Math.max(c[3], b[3])] : b; } return c; }
function paginaJusta() {
  const b = cajaDibujado(), e = capaAct().escala; if (!b) return {papel: [420, 297], c: [0, 0]};
  const w = (b[2] - b[0]) / e, h = (b[3] - b[1]) / e, tum = w >= h, l = Object.values(PAGINAS).map(p => tum ? [p[1], p[0]] : p);
  return {papel: (l.find(p => p[0] >= w + 10 && p[1] >= h + 10) || l[l.length - 1]).slice(), c: [r3((b[0] + b[2]) / 2), r3((b[1] + b[3]) / 2)]};
}
function paginaDe() { if (D.pagina) return D.pagina; const k = docId || ""; if (!PAGDEF || PAGDEF.k !== k || !PAGDEF.llena && cajaDibujado()) PAGDEF = {k, llena: !!cajaDibujado(), p: paginaJusta()}; return PAGDEF.p; }
function cajaPagina() { const g = paginaDe(), e = capaAct().escala, w = g.papel[0] * e / 2, h = g.papel[1] * e / 2; return [g.c[0] - w, g.c[1] - h, g.c[0] + w, g.c[1] + h]; }
function pintaPagina(T) {
  const act = herr === "pagina"; if (anot || paginaDe().ver === false && !act) return; const c = cajaPagina(), a = T([c[0], c[3]]), b = T([c[2], c[1]]);
  ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = act ? "rgb(0,64,255)" : "#cacac6"; ctx.lineWidth = act ? 1 : 1.5; ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.restore();
}
function encuadraPagina() {
  if (vista.tipo !== "capa") { encuadrar(); return; } if (window.Tres && Tres.abierto()) { Tres.encuadraPagina3(); return; }
  const c = cajaPagina(); cx = (c[0] + c[2]) / 2; cy = (c[1] + c[3]) / 2; z = Math.min((W || 800) / (c[2] - c[0]), (H || 600) / (c[3] - c[1])) * 0.92; pedir();
}
async function dlgPagina() {
  if (vista.tipo === "hoja") { editaHoja(hojaAct()); return; }
  const g = paginaDe(), P = g.papel, tum = P[0] >= P[1], cor = [Math.min(...P), Math.max(...P)], nom = Object.keys(PAGINAS).find(k => PAGINAS[k][0] === cor[0] && PAGINAS[k][1] === cor[1]) || "Custom";
  const r = await dialogo("Page Setup", '<label>Paper<select name="p">' + Object.keys(PAGINAS).concat("Custom").map(k => "<option" + (k === nom ? " selected" : "") + ">" + k + "</option>").join("") + '</select></label><label>Orientation<select name="o"><option value="h"' + (tum ? " selected" : "") + '>Landscape</option><option value="v"' + (tum ? "" : " selected") + '>Portrait</option></select></label>' +
    '<label>Width (mm)<input name="w" value="' + nfmt(P[0]) + '" inputmode="decimal"></label><label>Height (mm)<input name="h" value="' + nfmt(P[1]) + '" inputmode="decimal"></label><label>Center X · Y on the drawing (mm)<span style="display:flex;gap:6px"><input name="x" value="' + nfmt(g.c[0]) + '" inputmode="decimal"><input name="y" value="' + nfmt(g.c[1]) + '" inputmode="decimal"></span></label>' +
    '<label><input type="checkbox" name="ver"' + (g.ver === false ? "" : " checked") + '> Show page boundary</label><p class="notaVP">At the scale of the active layer (1:' + nfmt(capaAct().escala) + '). To move it: Move Page, holding down the Pan tool.</p>',
    [["Cancel", null], ["Fit to Drawing", "ajusta"], ["OK", 1]], m => {
      const q = n => m.querySelector('[name="' + n + '"]'), pon = () => { const x = PAGINAS[q("p").value]; if (x) { const l = q("o").value === "h"; q("w").value = nfmt(l ? x[1] : x[0]); q("h").value = nfmt(l ? x[0] : x[1]); } };
      q("p").onchange = pon; q("o").onchange = () => { if (PAGINAS[q("p").value]) pon(); else { const a = q("w").value; q("w").value = q("h").value; q("h").value = a; } }; q("w").oninput = q("h").oninput = () => { q("p").value = "Custom"; };
    });
  if (!r) return; let n; if (r.v === "ajusta") n = paginaJusta(); else { const v = ["w", "h", "x", "y"].map(k => pnum(r.f[k])); if (!(v[0] >= 10 && v[1] >= 10) || !v.every(isFinite)) { toast("Check the size of the page"); return; } n = {papel: [r3(v[0]), r3(v[1])], c: [r3(v[2]), r3(v[3])]}; }
  marca(); D.pagina = Object.assign(n, {ver: r.v === "ajusta" ? true : r.f.ver}); cambiado(); if (window.Tres && Tres.abierto()) Tres.refresca(); if (r.v === "ajusta") encuadraPagina();
}
// lo que cae en la página, como una lámina con un solo viewport: las capas y clases, tal como se están viendo
function hojaRapida() {
  const g = paginaDe(), act = capaAct(), e = act.escala, tres = window.Tres && Tres.abierto() ? Tres.paginaVista() : null, c = tres ? tres.p : g.c, w = g.papel[0] * e / 2, h = g.papel[1] * e / 2, clases = {};
  for (const k of new Set(clasesLista().concat(Object.keys(cuentaClases()), "BIM-recintos", "None"))) { const v = k === "None" ? visCl({clase: k}) : estadoClase({clase: k}).ver; clases[k] = v === 2 ? false : v === 1 ? "gris" : true; }
  const vis = D.capas.filter(k => estadoCapa(k).ver !== 2), v = {id: "_pagina", n: act.n, escala: e, centro: [g.papel[0] / 2, g.papel[1] / 2], recorte: rectR([c[0] - w, c[1] - h, c[0] + w, c[1] + h]), capas: vis.map(k => k.n), capasGris: vis.filter(k => estadoCapa(k).ver === 1).map(k => k.n), clases};
  if (tres) v.vista3d = Object.assign({modo: "oculta"}, tres.vista3d); return {id: "_pagina", n: tres ? Tres.nombreVista() : act.n, papel: g.papel.slice(), viewports: [v], objetos: []};
}
// File › Export Page to PDF (⌘P): sin preguntar nada, con las últimas opciones de Export PDF
async function exportaPagina() {
  const h = vista.tipo === "hoja" ? hojaAct() : hojaRapida(), o = Object.assign({}, PDF_DEF, opt.pdf || {}, {papel: "hoja"}); let fuera = "";
  if (vista.tipo === "capa" && !(window.Tres && Tres.abierto())) { const b = cajaDibujado(true), c = cajaPagina(); if (!b || b[0] > c[2] || b[2] < c[0] || b[1] > c[3] || b[3] < c[1]) { toast("There is nothing on the page: move it with Move Page or use File › Page Setup… › Fit to Drawing", 5000); return; } if (b[0] < c[0] - 1 || b[1] < c[1] - 1 || b[2] > c[2] + 1 || b[3] > c[3] + 1) fuera = " · part of «" + capaAct().n + "» is outside the page"; }
  toast("Exporting…", 20000); await new Promise(res => setTimeout(res, 30));
  try { const pdf = await hazPdf([{doc: D, h}], o); descarga(pdf.output("blob"), limpiaN(D.nombre + " " + h.n) + ".pdf", o.abrir); toast("PDF exported · " + nfmt(h.papel ? h.papel[0] : papelDe(h)[0]) + " × " + nfmt(papelDe(h)[1]) + " mm" + (vista.tipo === "capa" ? " · 1:" + nfmt(capaAct().escala) : "") + " · " + comoSalio(o) + fuera, 5000); }
  catch (e) { console.error(e); toast("Could not export: " + (e.message || e), 6000); }
}

/* ======================================================================== Export PDF y Publish */
const PPP = [72, 150, 200, 300, 400, 600, 1200];
const PDF_DEF = {papel: "hoja", ajustar: true, mantenerGrosor: false, rasterizar: false, fondos: false, ppp: 300, gris: 50};
// imagen (plano de fondo, foto) en el PDF, con la resolución pedida
function imagenPdf(pdf, ppp) {
  return (o, T) => {
    const im = imagenDe(o); if (!im) return; const a = T([o.p[0], o.p[1] + o.h]), b = T([o.p[0] + o.w, o.p[1] + o.h]), c = T(o.p), d = [b[0] + c[0] - a[0], b[1] + c[1] - a[1]], B = cajaPts([a, b, c, d]), recta = Math.abs(b[1] - a[1]) < 1e-6 && b[0] > a[0];
    const px = ppp / 25.4, tope = recta ? Math.min(1, Math.max(im.naturalWidth / ((B[2] - B[0]) * px), im.naturalHeight / ((B[3] - B[1]) * px))) : 1, k = Math.min(px * tope, 12000 / Math.max(B[2] - B[0], B[3] - B[1])), cv2 = document.createElement("canvas"); cv2.width = Math.max(1, Math.round((B[2] - B[0]) * k)); cv2.height = Math.max(1, Math.round((B[3] - B[1]) * k));
    const x = cv2.getContext("2d"), q = p => [(p[0] - B[0]) * k, (p[1] - B[1]) * k], A = q(a), Bb = q(b), C = q(c); if (recta) { x.fillStyle = "#fff"; x.fillRect(0, 0, cv2.width, cv2.height); } x.globalAlpha = o.opacidad == null ? 0.5 : o.opacidad; x.imageSmoothingQuality = "high"; x.setTransform(Bb[0] - A[0], Bb[1] - A[1], C[0] - A[0], C[1] - A[1], A[0], A[1]); x.drawImage(im, 0, 0, 1, 1);
    pdf.addImage(cv2.toDataURL(recta ? "image/jpeg" : "image/png", 0.92), recta ? "JPEG" : "PNG", B[0], B[1], B[2] - B[0], B[3] - B[1], undefined, "FAST");
  };
}
// D solo se cambia dentro de un tramo sin esperas: así el guardado automático nunca ve otro dibujo
function conDoc(doc, f) { const antes = D; D = doc; try { return f(); } finally { D = antes; } }
async function cargaImagenes(doc) {
  const ims = [], r = l => { for (const o of l || []) { if (o.t === "imagen") ims.push(o); if (o.t === "grupo") r(o.objetos); } }; for (const c of doc.capas) r(c.objetos); for (const h of doc.hojas) { r(h.objetos); for (const v of h.viewports || []) r(v.anotaciones); }
  const faltan = () => conDoc(doc, () => ims.some(o => doc.imagenes && doc.imagenes[o.img] && !imagenDe(o))); for (let n = 0; n < 60 && faltan(); n++) await new Promise(ok => setTimeout(ok, 50));
}
// lista: [{doc, h}]. Devuelve un PDF de jsPDF con una página por hoja y su marcador
const alMom = f => window.Tres ? Tres.alMomento(f) : f();
async function hazPdf(lista, o, aviso) {
  const {jsPDF} = window.jspdf; let pdf = null, n = 0; const g = Math.round(255 * o.gris / 100), gris = [g, g, g];
  for (const {doc, h} of lista) {
    n++; if (aviso) { aviso(n, h); await new Promise(res => setTimeout(res, 10)); } if (o.fondos || o.rasterizar) await cargaImagenes(doc);
    const M0 = MIVIS; MIVIS = o.mias && doc === D ? misVis : null; try { conDoc(doc, () => {
      const P = papelDe(h), Q0 = o.papel === "hoja" ? P : PAPEL_PDF[o.papel], Q = (Q0[0] >= Q0[1]) === (P[0] >= P[1]) ? Q0 : [Q0[1], Q0[0]];
      const e = o.papel === "hoja" ? 1 : o.ajustar ? Math.min(Q[0] / P[0], Q[1] / P[1]) : 1, ox = (Q[0] - P[0] * e) / 2, oy = (Q[1] - P[1] * e) / 2, an = anot; anot = null;
      if (!pdf) pdf = new jsPDF({unit: "mm", format: [Q[0], Q[1]], orientation: Q[0] > Q[1] ? "landscape" : "portrait", compress: true}); else pdf.addPage([Q[0], Q[1]], Q[0] > Q[1] ? "landscape" : "portrait");
      if (pdf.outline) pdf.outline.add(null, h.n + (h.titulo ? " · " + h.titulo : ""), {pageNumber: n});
      try {
        FACB.grosor = o.mantenerGrosor && e !== 1 ? 1 / e : 1;
        if (o.rasterizar) alMom(() => rasterizaHoja(pdf, h, Q, e, ox, oy, o.ppp, {gris, fondos: o.fondos}));
        else { const L = lienzoPdf(pdf); if (o.fondos) L.imagen = imagenPdf(pdf, o.ppp); alMom(() => pintaHoja(L, h, p => [ox + p[0] * e, Q[1] - (oy + p[1] * e)], e, {gris})); }
      } finally { FACB.grosor = 1; FAC = facVP(null); anot = an; }
    }); } finally { MIVIS = M0; }
  }
  return pdf;
}
const chkP = (n, t, on) => '<label><input type="checkbox" name="' + n + '"' + (on ? " checked" : "") + '> ' + t + '</label>';
function opcionesPdf(o) {
  return '<div class="grupoDlg resol"><b>Resolution</b><div class="ppp">' + PPP.map(n => '<button type="button" class="btn' + (n === o.ppp ? " on" : "") + '" data-ppp="' + n + '">' + n + '</button>').join("") + '<input name="ppp" value="' + o.ppp + '" inputmode="numeric"><span>dpi (pixels per inch)</span></div>' +
    chkP("fondos", "Include images and underlays, at this resolution", o.fondos) + chkP("rasterizar", "Rasterize everything at this resolution (text is no longer live)", o.rasterizar) + '<p class="notaVP">Lines and text always go as vectors unless you rasterize.</p></div>' +
    '<div class="grupoDlg"><b>Page</b><label>Paper<select name="papel"><option value="hoja"' + (o.papel === "hoja" ? " selected" : "") + '>As sheet layer (Page Setup)</option>' + Object.keys(PAPEL_PDF).map(k => '<option' + (o.papel === k ? " selected" : "") + '>' + k + '</option>').join("") + '</select></label>' + chkP("ajustar", "Scale to fit (otherwise 1:1, centred)", o.ajustar) + chkP("mantenerGrosor", "Keep real line weights when scaled", o.mantenerGrosor) + '<label>Gray level for grayed layers and classes (%)<input name="gris" value="' + o.gris + '" inputmode="numeric"></label>' + (D.hojas.some(h => (h.viewports || []).some(nMias)) ? chkP("mias", "As I see it: also hide what I have hidden only for me", !!o.mias) : "") + '</div>';
}
function ataPpp(m) { const i = m.querySelector("[name=ppp]"), b = [...m.querySelectorAll("[data-ppp]")], p = () => b.forEach(x => x.classList.toggle("on", +x.dataset.ppp === +i.value)); b.forEach(x => x.onclick = () => { i.value = x.dataset.ppp; p(); }); i.oninput = p; }
function leePdf(f, o) { Object.assign(o, {papel: f.papel, ajustar: f.ajustar, mantenerGrosor: f.mantenerGrosor, rasterizar: f.rasterizar, fondos: f.fondos, mias: !!f.mias, ppp: Math.min(2500, Math.max(72, Math.round(pnum(f.ppp)) || 300))}); const g = pnum(f.gris); o.gris = Math.min(100, Math.max(0, isFinite(g) ? Math.round(g) : 50)); return o; }
const limpiaN = n => String(n || "").replace(/[^\p{L}\p{N} ._()-]+/gu, " ").replace(/\s+/g, " ").trim() || "drawing";
function descarga(blob, nombre, abrir) { const u = URL.createObjectURL(blob); if (abrir && window.open(u, "_blank")) return; const a = document.createElement("a"); a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
const comoSalio = o => o.rasterizar ? "rasterized at " + o.ppp + " dpi" : "vector, live text" + (o.fondos ? " · images at " + o.ppp + " dpi" : "");

async function exportarPdf() {
  const o = Object.assign({}, PDF_DEF, opt.pdf || {}), pag = vista.tipo === "capa" ? hojaRapida() : null, act = vista.tipo === "hoja" ? hojaAct() : pag;
  const r = await dialogo("Export PDF", '<label>Export<select name="h">' + (pag ? '<option value="_pagina" selected>Page on the drawing · ' + esc(pag.n) + " 1:" + nfmt(capaAct().escala) + "</option>" : "") + D.hojas.map(h => '<option value="' + h.id + '"' + (h === act ? " selected" : "") + '>' + esc(h.n + (h.titulo ? " · " + h.titulo : "")) + '</option>').join("") + '</select></label><p class="notaVP">Several sheets at once: File › Publish…</p>' + opcionesPdf(o) + chkP("abrir", "Open PDF in a new tab instead of downloading", o.abrir), [["Cancel", null], ["Publish…", "pub"], ["Export", 1]], ataPpp);
  if (!r) return; leePdf(r.f, o); o.abrir = r.f.abrir; opt.pdf = o; guardaOpt(); if (r.v === "pub") { publicar(); return; }
  const h = r.f.h === "_pagina" ? pag : D.hojas.find(x => x.id === r.f.h); toast("Exporting…", 20000); await new Promise(res => setTimeout(res, 30));
  const pdf = await hazPdf([{doc: D, h}], o); descarga(pdf.output("blob"), limpiaN(D.nombre + " " + h.n) + ".pdf", o.abrir); toast("PDF exported · " + comoSalio(o), 4000);
}

/* ---- ZIP sin comprimir (los PDF ya van comprimidos), para bajar varios archivos de una vez */
function hazZip(archivos) {
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ c >>> 8; return (c ^ 0xFFFFFFFF) >>> 0; };
  const f = new Date(), hora = f.getHours() << 11 | f.getMinutes() << 5 | f.getSeconds() >> 1, dia = f.getFullYear() - 1980 << 9 | f.getMonth() + 1 << 5 | f.getDate(), partes = [], indice = []; let pos = 0;
  for (const [nombre, datos] of archivos) {
    const n = new TextEncoder().encode(nombre), c = crc(datos), h = new DataView(new ArrayBuffer(30)); [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, hora, 2], [12, dia, 2], [14, c, 4], [18, datos.length, 4], [22, datos.length, 4], [26, n.length, 2], [28, 0, 2]].forEach(([p, v, t]) => t === 4 ? h.setUint32(p, v, true) : h.setUint16(p, v, true));
    const d = new DataView(new ArrayBuffer(46)); [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, hora, 2], [14, dia, 2], [16, c, 4], [20, datos.length, 4], [24, datos.length, 4], [28, n.length, 2], [42, pos, 4]].forEach(([p, v, t]) => t === 4 ? d.setUint32(p, v, true) : d.setUint16(p, v, true));
    partes.push(h.buffer, n, datos); indice.push(d.buffer, n); pos += 30 + n.length + datos.length;
  }
  const li = indice.reduce((a, b) => a + b.byteLength, 0), z = new DataView(new ArrayBuffer(22)); z.setUint32(0, 0x06054b50, true); z.setUint16(8, archivos.length, true); z.setUint16(10, archivos.length, true); z.setUint32(12, li, true); z.setUint32(16, pos, true);
  return new Blob([...partes, ...indice, z.buffer], {type: "application/zip"});
}

/* ---- Publish…: un grupo de hojas (también de otros dibujos), en su orden, con juegos guardados en el dibujo */
async function publicar() {
  if (!D.hojas.length) { toast("There are no sheet layers to publish"); return; }
  let lista = [], otros = [], juego = ""; try { otros = (await Cuenta.rpc("dib_lista")).filter(d => d.id !== docId); } catch (e) { /* sin conexión: solo este dibujo */ }
  const o = Object.assign({uno: true, dwg: false, pdf: true}, PDF_DEF, opt.pdf || {}, opt.publicar || {}), docs = new Map(), mia = h => ({d: null, h: h.id, on: true});
  const docDe = async d => { if (!d) return D; if (!docs.has(d)) { const r = await Cuenta.rpc("dib_abrir", {p_id: d}); docs.set(d, r ? r.doc : null); } return docs.get(d); };
  const pone = j => { if (!j) { lista = D.hojas.map(mia); return; } lista = j.items.filter(i => i.d || D.hojas.some(h => h.id === i.h)).map(i => Object.assign({on: true}, i)); for (const h of D.hojas) if (!lista.some(i => !i.d && i.h === h.id)) lista.push(Object.assign(mia(h), {on: false})); Object.assign(o, j.opciones || {}); };
  pone(null);
  const html = '<div class="juegos"><select id="pubJ"></select><button type="button" class="btn" id="pubG">Save Set…</button><button type="button" class="btn" id="pubB">Delete Set</button></div><div class="pubL" id="pubL"></div><div class="juegos"><button type="button" class="btn" id="pubT">All</button><button type="button" class="btn" id="pubN">None</button>' + (otros.length ? '<select id="pubO"><option value="">Add sheets from another drawing…</option>' + otros.map(d => '<option value="' + d.id + '">' + esc(d.nombre) + '</option>').join("") + '</select>' : "") + '</div>' +
    '<div class="grupoDlg"><b>Output</b>' + chkP("pdf", "PDF", o.pdf) + '<label style="margin-left:22px"><input type="radio" name="uno_s"' + (o.uno ? " checked" : "") + '> One PDF with all the sheets</label><label style="margin-left:22px"><input type="radio" name="uno_n"' + (o.uno ? "" : " checked") + '> One PDF per sheet</label>' + chkP("dwg", "DWG, one per drawing", o.dwg) + '</div><div id="pubP">' + opcionesPdf(o) + '</div>';
  const r = await dialogo("Publish", html, [["Cancel", null], ["Publish", 1]], m => {
    m.classList.add("ancho"); ataPpp(m); const rs = [...m.querySelectorAll("input[type=radio]")]; rs.forEach(x => x.onchange = () => rs.forEach(y => y.checked = y === x));
    const q = s => m.querySelector(s), juegos = () => D.publicar || [];
    const pJ = () => { q("#pubJ").innerHTML = '<option value="">All sheets of this drawing</option>' + juegos().map(j => '<option value="' + j.id + '"' + (j.id === juego ? " selected" : "") + '>' + esc(j.n) + '</option>').join(""); q("#pubB").disabled = !juego; };
    const pL = () => {
      q("#pubL").innerHTML = lista.map((i, k) => { const h = i.d ? null : D.hojas.find(x => x.id === i.h), P = h ? papelDe(h) : i.papel || []; return '<div class="pubF"><input type="checkbox" data-on="' + k + '"' + (i.on ? " checked" : "") + '><span class="n"><b>' + esc(h ? h.n : i.hn) + '</b> ' + esc((h ? h.titulo : i.ht) || "") + (i.d ? ' <small>' + esc(i.dn) + '</small>' : "") + '</span><small>' + (P.length ? P.map(Math.round).join(" × ") : "") + '</small><button type="button" class="btn" data-su="' + k + '" title="Move up">▲</button><button type="button" class="btn" data-ba="' + k + '" title="Move down">▼</button></div>'; }).join("");
      const mueve = (k, d) => { const j = k + d; if (j < 0 || j >= lista.length) return; [lista[k], lista[j]] = [lista[j], lista[k]]; pL(); };
      m.querySelectorAll("[data-on]").forEach(e => e.onchange = () => lista[+e.dataset.on].on = e.checked); m.querySelectorAll("[data-su]").forEach(e => e.onclick = () => mueve(+e.dataset.su, -1)); m.querySelectorAll("[data-ba]").forEach(e => e.onclick = () => mueve(+e.dataset.ba, 1));
    };
    const lee = () => { const f = {}; m.querySelectorAll("[name]").forEach(i => f[i.name] = i.type === "checkbox" || i.type === "radio" ? i.checked : i.value); leePdf(f, o); o.pdf = f.pdf; o.dwg = f.dwg; o.uno = f.uno_s; };
    pJ(); pL();
    q("#pubJ").onchange = () => { juego = q("#pubJ").value; pone(juegos().find(j => j.id === juego)); for (const k of ["ajustar", "mantenerGrosor", "rasterizar", "fondos", "pdf", "dwg"]) q("[name=" + k + "]").checked = !!o[k]; q("[name=uno_s]").checked = o.uno; q("[name=uno_n]").checked = !o.uno; for (const k of ["ppp", "gris", "papel"]) q("[name=" + k + "]").value = o[k]; q("[name=ppp]").oninput(); pJ(); pL(); };
    q("#pubT").onclick = () => { lista.forEach(i => i.on = true); pL(); }; q("#pubN").onclick = () => { lista.forEach(i => i.on = false); pL(); };
    if (q("#pubO")) q("#pubO").onchange = async ev => { const d = ev.target.value; ev.target.value = ""; if (!d) return; const doc = await docDe(d).catch(() => null); if (!doc || !(doc.hojas || []).length) { toast("That drawing has no sheet layers"); return; } const dn = (otros.find(x => x.id === d) || {}).nombre; for (const h of doc.hojas) if (!lista.some(i => i.d === d && i.h === h.id)) lista.push({d, dn, h: h.id, hn: h.n, ht: h.titulo || "", papel: h.papel || doc.papel || [841, 594], on: true}); pL(); };
    q("#pubG").onclick = async () => {
      lee(); const j0 = juegos().find(j => j.id === juego), x = await dialogo("Save Set", '<input name="n" placeholder="Execution drawings, Permit…" value="' + esc(j0 ? j0.n : "") + '">', [["Cancel", null], ["Save", 1]]); if (!x || !x.f.n.trim()) return; const n = x.f.n.trim(), ex = juegos().find(j => j.n === n), opciones = {}; for (const k of ["pdf", "dwg", "uno", ...Object.keys(PDF_DEF)]) opciones[k] = o[k];
      marca(); D.publicar = D.publicar || []; const j = {id: ex ? ex.id : nid(), n, items: lista.filter(i => i.on).map(i => i.d ? {d: i.d, dn: i.dn, h: i.h, hn: i.hn, ht: i.ht, papel: i.papel} : {d: null, h: i.h}), opciones}; if (ex) D.publicar[D.publicar.indexOf(ex)] = j; else D.publicar.push(j); juego = j.id; cambiado(); pJ(); toast("Set «" + n + "» saved in the drawing");
    };
    q("#pubB").onclick = () => { if (!juego) return; marca(); D.publicar = juegos().filter(j => j.id !== juego); if (!D.publicar.length) delete D.publicar; juego = ""; cambiado(); pone(null); pJ(); pL(); };
  });
  if (!r) return; leePdf(r.f, o); o.pdf = r.f.pdf; o.dwg = r.f.dwg; o.uno = r.f.uno_s; opt.publicar = o; guardaOpt();
  const van = lista.filter(i => i.on); if (!van.length || !(o.pdf || o.dwg)) { toast("Nothing to publish: choose sheets and PDF or DWG"); return; }
  toast("Publishing…", 60000); const hojas = [], faltan = [];
  for (const i of van) { const doc = await docDe(i.d).catch(() => null), h = doc && doc.hojas.find(x => x.id === i.h); if (h) hojas.push({doc, h, i}); else faltan.push(i.hn || i.h); }
  const base = limpiaN(D.nombre + (juego ? " " + ((D.publicar || []).find(j => j.id === juego) || {}).n : "")), arch = [], usados = new Set(), pon = (n, ext, d) => { let x = n + ext, k = 2; while (usados.has(x)) x = n + " (" + k++ + ")" + ext; usados.add(x); arch.push([x, d]); };
  try {
    const av = (n, h) => toast("Publishing " + h.n + " (" + n + "/" + hojas.length + ")…", 60000);
    if (o.pdf && o.uno && hojas.length) pon(base, ".pdf", new Uint8Array((await hazPdf(hojas, o, av)).output("arraybuffer")));
    if (o.pdf && !o.uno) for (let k = 0; k < hojas.length; k++) pon(limpiaN(hojas[k].h.n + (hojas[k].h.titulo ? " " + hojas[k].h.titulo : "")), ".pdf", new Uint8Array((await hazPdf([hojas[k]], o, (_, h) => av(k + 1, h))).output("arraybuffer")));
    if (o.dwg) { const A = await import("../lib/acad/acad-ts.min.js"); for (const doc of new Set(hojas.map(x => x.doc))) { const d = JSON.parse(JSON.stringify(doc, (k, v) => k.charAt(0) === "_" ? undefined : v)), si = hojas.filter(x => x.doc === doc).map(x => x.h.id); d.hojas = si.map(id => d.hojas.find(h => h.id === id)); const x = sinMias(() => alMom(() => DWG.exportar(d, A, {oculta: c => claseVis[c || "l-0.05"] === 2}))); pon(limpiaN(doc === D ? D.nombre : doc.nombre), ".dwg", new Uint8Array(x.datos)); } }
  } catch (e) { console.error(e); toast("Could not publish: " + (e.message || e), 7000); return; }
  if (!arch.length) { toast("Nothing was published"); return; }
  if (arch.length === 1) descarga(new Blob([arch[0][1]], {type: /pdf$/.test(arch[0][0]) ? "application/pdf" : "application/acad"}), arch[0][0]); else descarga(hazZip(arch), base + ".zip");
  toast("Published " + hojas.length + " sheet" + (hojas.length > 1 ? "s" : "") + (arch.length > 1 ? " · " + arch.length + " files in a ZIP" : "") + (o.pdf ? " · " + comoSalio(o) : "") + (faltan.length ? " · not found: " + faltan.join(", ") : ""), 7000);
}
