"use strict";
/* constru.js · herramientas de Building Shell y Dims/Notes que faltaban de los tool sets de Vectorworks: Grid Line (uno, duplicado o la retícula entera),
   Column, Structural Member, Slab, Elevation Benchmark, Slope, North Arrow, Scale Bar, Break Line y Detail Callout. Los objetos están en nucleo.js (notas y
   ejes) y muros.js (estructura); aquí, cómo se ponen y su Object Info. */
const Obra = (() => {
  const GLOBO = [["fin", "End"], ["ini", "Start"], ["ambos", "Both Ends"], ["no", "None"]], SEC = [["rect", "Rectangular"], ["circ", "Circular"]].concat(Object.keys(HEB).map(k => ["HEB " + k, "HEB " + k]));
  const sele = (k, l, def, t) => '<select data-hs="' + k + '"' + (t ? ' title="' + t + '"' : "") + ">" + opcSel(l, opt[k] || def) + "</select>";
  const texto = (k, ph, t) => '<input data-ht="' + k + '" value="' + esc(opt[k] === undefined ? "" : typeof opt[k] === "number" ? nfmt(opt[k]) : opt[k]) + '" placeholder="' + esc(ph) + '"' + (t ? ' title="' + t + '"' : "") + ">";
  const boton = (k, t) => '<button class="btn" data-hb="' + k + '">' + t + "</button>";
  const enCapa = () => vista.tipo === "capa" && !anot, soloCapa = q => { if (enCapa()) return true; toast(q + " go on a design layer"); return false; };
  const pon = l => { marca(); selec.clear(); for (const o of l) { añade(o); selec.add(o); } cambiado(); };
  const cl = (def, ...no) => { const c = $("selClase").value; return !c || c === "None" || no.includes(c) ? def : c; };

  /* ---- Grid Line */
  let ultEje = null;
  const ejesAqui = () => listaEdit().filter(o => o.t === "eje"), base = () => { const s = sel().find(o => o.t === "eje"); return s || (ultEje && ejesAqui().find(o => o.id === ultEje)) || ejesAqui().slice(-1)[0]; };
  const modoEje = () => opt.modoEje || "uno";
  const RET = () => Object.assign({x: "4000, 2x5000", y: "4000, 4000", vuelo: 1500, ang: 0, nx: "1", ny: "A", globoX: "fin", globoY: "ini"}, opt.reticula || {});
  function ejeDe(a, b) { const o = {t: "eje", clase: "l-eje", a: [r3(a[0]), r3(a[1])], b: [r3(b[0]), r3(b[1])], globo: opt.globo || "fin"}; o.n = opt.ejeN || rotuloEje(ejesAqui(), o); return o; }
  // duplicar: el eje paralelo al de partida que pasa por el cursor (o a la distancia escrita)
  function copiaEje(p) {
    const b = base(); if (!b) return null; const L = dist(b.a, b.b) || 1, n = [-(b.b[1] - b.a[1]) / L, (b.b[0] - b.a[0]) / L]; let d = (p[0] - b.a[0]) * n[0] + (p[1] - b.a[1]) * n[1]; if (datos.fijos.L !== undefined) d = (d < 0 ? -1 : 1) * datos.fijos.L; if (Math.abs(d) < 1) return null;
    const o = Object.assign(clon(b), {a: [r3(b.a[0] + n[0] * d), r3(b.a[1] + n[1] * d)], b: [r3(b.b[0] + n[0] * d), r3(b.b[1] + n[1] * d)]}); delete o.id; delete o.bloq; delete o.nombre; o.n = opt.ejeN || rotuloEje(ejesAqui(), o); return o;
  }
  const parteEje = () => { const b = base(); if (modoEje() === "dup" && b) pts = [[(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2]]; };
  function tras(o) { ultEje = o.id; if (opt.ejeN) { opt.ejeN = sigRotulo(opt.ejeN); guardaOpt(); } pts = []; tmp = null; parteEje(); pintaModo(); datos.fijos = {}; datos.clave = ""; }
  HX.eje = {
    clic(p) {
      if (!soloCapa("Grid lines")) return;
      if (modoEje() === "ret") { const E = reticula(RET(), p); if (E.length < 3) { dlgReticula(); return; } pon(E); ultEje = E[E.length - 1].id; toast(E.length + " grid lines"); ponHerr("sel"); return; }
      if (modoEje() === "dup" && base()) { const o = copiaEje(p); if (!o) return; pon([o]); selec.clear(); tras(o); ayuda(); return; }
      if (!pts.length) { pts = [[p[0], p[1]]]; ayuda(); return; } if (dist(pts[0], p) < 1) return; const o = ejeDe(pts[0], p); pon([o]); tras(o); ayuda();
    },
    tmp(p) { if (!enCapa()) return null; if (modoEje() === "ret") return reticula(RET(), p); if (modoEje() === "dup" && base()) { if (!pts.length) parteEje(); const o = copiaEje(p); return o ? [o] : null; } return pts.length ? [ejeDe(pts[0], p)] : null; },
    ayuda: () => modoEje() === "ret" ? "Click where the first two axes cross (" + luces(RET().x).length + " spans by " + luces(RET().y).length + ")" : modoEje() === "dup" ? base() ? "Click where the next parallel axis goes, or type the distance" : "There is no axis to duplicate: draw one · first point" : pts.length ? "End of the axis" : "Start of the axis",
    modo: () => modosM("modoEje", "uno", [["uno", "Single"], ["dup", "Duplicate"], ["ret", "Grid"]]) + (modoEje() === "ret" ? " " + boton("ret", "Grid Settings…") : " Next Label " + texto("ejeN", "automatic", "Empty: it follows the parallel axes") + " Bubble " + sele("globo", GLOBO, "fin")),
  };
  async function dlgReticula() {
    const r0 = RET(), c = (k, t, v) => "<label>" + t + '<input name="' + k + '" value="' + esc(typeof v === "number" ? nfmt(v) : v) + '"></label>', s = (k, t) => "<label>" + t + '<select name="' + k + '">' + opcSel(GLOBO, r0[k]) + "</select></label>";
    const r = await dialogo("Create Grid", '<div class="grupoDlg"><b>Vertical axes</b>' + c("x", "Spans (mm): 4000, 2x5000", r0.x) + c("nx", "First Label", r0.nx) + s("globoX", "Bubble") + '</div><div class="grupoDlg"><b>Horizontal axes</b>' + c("y", "Spans (mm)", r0.y) + c("ny", "First Label", r0.ny) + s("globoY", "Bubble") + "</div>" + c("vuelo", "Overhang beyond the last axis (mm)", r0.vuelo) + c("ang", "Rotation (degrees)", r0.ang), [["Cancel", null], ["OK", 1]]);
    if (!r) return; const f = r.f; if (!luces(f.x).length || !luces(f.y).length) { toast("Write at least one span in each direction"); return; }
    opt.reticula = {x: f.x, y: f.y, nx: f.nx.trim() || "1", ny: f.ny.trim() || "A", globoX: f.globoX, globoY: f.globoY, vuelo: isFinite(pnum(f.vuelo)) ? pnum(f.vuelo) : 1500, ang: pnum(f.ang) || 0}; opt.modoEje = "ret"; guardaOpt(); ponHerr("eje");
  }
  // la serie de los paralelos, en orden de izquierda a derecha (o de abajo arriba), desde este
  function renumera(o) {
    const L = dist(o.a, o.b) || 1; let n = [-(o.b[1] - o.a[1]) / L, (o.b[0] - o.a[0]) / L]; if (Math.abs(n[0]) > 0.707 ? n[0] < 0 : n[1] < 0) n = n.map(x => -x); const d = x => (x.a[0] - o.a[0]) * n[0] + (x.a[1] - o.a[1]) * n[1];
    const l = ejesAqui().filter(x => x !== o && !x.bloq && mismaDir(angEje(x), angEje(o)) && d(x) > 0.5).sort((x, y) => d(x) - d(y)); if (!l.length) { toast("There are no parallel axes after this one"); return; } marca(); let k = o.n; for (const x of l) x.n = k = sigRotulo(k); cambiado();
  }

  /* ---- Column, Structural Member, Slab */
  const altura = () => +capaAct().altMuro || MURO.alt;
  const mPilar = () => { const s = opt.pilSec && opt.pilSec !== "rect" ? opt.pilSec : undefined; return {sec: s, w: opt.pilW || EST.pilar.w, d: s === "circ" ? opt.pilW || EST.pilar.w : opt.pilD || EST.pilar.d, ang: opt.pilA || 0, h: opt.pilH || 0, clase: cl("l-0.13", "l-0.05", "l-dashed", "l-dotted")}; };
  HX.pilar = {
    clic(p) { if (!soloCapa("Columns")) return; pon([nuevoPilar(p, mPilar(), altura())]); selec.clear(); pintaPaletas(); },
    tmp: p => enCapa() ? [nuevoPilar(p, mPilar(), altura())] : null, ayuda: () => "Click the center of the column (it snaps to the grid crossings)",
    modo: () => { const s = opt.pilSec || "rect"; return sele("pilSec", SEC, "rect") + (s === "rect" ? " Width " + inpM("oPw", "pilW", 300) + " Depth " + inpM("oPd", "pilD", 300) : s === "circ" ? " Diameter " + inpM("oPw", "pilW", 300) : "") + (s === "circ" ? "" : " Rotation " + inpM("oPa", "pilA", 0)) + " Height " + texto("pilH", nfmt(enCapa() ? altura() : 0), "Empty: the wall height of the layer") + " " + boton("cruces", "At Grid Crossings"); },
  };
  function enCruces() {
    if (!soloCapa("Columns")) return; const s = sel().filter(o => o.t === "eje"), E = s.length > 1 ? s : ejesAqui(), P = crucesEjes(E); if (!P.length) { toast("There are no crossing grid lines on this layer"); return; }
    const m = mPilar(), ya = listaEdit().filter(o => o.bim === "pilar").map(o => medidasEst(o)).filter(Boolean), l = P.filter(q => !ya.some(k => dist(k.c || q.p, q.p) < 1)).map(q => nuevoPilar(q.p, Object.assign({}, m, {ang: m.ang + q.ang}), altura())); if (!l.length) { toast("Every crossing already has its column"); return; } pon(l); toast(l.length + " columns");
  }
  const mViga = () => ({w: opt.vigW || EST.viga.w, d: opt.vigD || EST.viga.d, sup: opt.vigS === undefined ? undefined : opt.vigS, clase: cl("l-dashed", "l-0.05", "l-0.13")});
  HX.viga = {
    clic(p) { if (!soloCapa("Structural members")) return; if (!pts.length) { pts = [[p[0], p[1]]]; ayuda(); return; } if (dist(pts[0], p) < 1) return; const o = nuevaViga(pts[0], p, mViga(), altura()); pts = []; tmp = null; pon([o]); ayuda(); },
    tmp: p => pts.length && dist(pts[0], p) > 1 ? [nuevaViga(pts[0], p, mViga(), altura())] : null, ayuda: () => pts.length ? "End of the member" : "Start of the member (its axis)",
    modo: () => "Width " + inpM("oVw", "vigW", 300) + " Depth " + inpM("oVd", "vigD", 300) + " Top " + texto("vigS", nfmt(enCapa() ? altura() : 0), "Upper face, from the elevation of the layer. Empty: the wall height"),
  };
  const mLosa = () => ({h: opt.forE || EST.forjado.h, sup: opt.forS || 0, clase: cl("l-0.05", "l-0.13")}), modoLosa = () => opt.modoLosa || "muros";
  function cierraLosa() {
    if (pts.length < 3 || !enCapa()) { pts = []; tmp = null; return; } const v = pts.map(q => [r3(q[0]), r3(q[1])]); pts = []; tmp = null;
    if (modoLosa() === "hueco") { const o = losaEn(centroide({t: "polilinea", cerrada: true, v}) || v[0]); if (!o) { toast("The hole is not inside a slab"); return; } if (o.bloq) { toast("It is locked"); return; } marca(); (o.huecos = o.huecos || []).push(v); selec.clear(); selec.add(o); cambiado(); return; }
    pon([nuevoForjado(v, mLosa())]);
  }
  const losaEn = p => listaEdit().filter(o => o.bim === "forjado" && dentro(p, o.v)).slice(-1)[0];
  HX.forjado = {
    fin: cierraLosa,
    clic(p) {
      if (!soloCapa("Slabs")) return;
      if (modoLosa() === "muros") { const v = contornoMuros(listaEdit(), p); if (!v) { toast("Click inside the outline of the walls"); return; } pon([nuevoForjado(v, mLosa())]); return; }
      if (pts.length > 2 && dist(p, pts[0]) <= 3 / escPx()) cierraLosa(); else pts.push([p[0], p[1]]); ayuda();
    },
    tmp(p) { if (!enCapa()) return null; if (modoLosa() === "muros") { const v = contornoMuros(listaEdit(), p); return v ? [Object.assign(nuevoForjado(v, mLosa()), {lw: 0.35})] : null; } return pts.length ? [{t: "polilinea", clase: "l-0.05", relleno: null, cerrada: pts.length > 1, v: pts.concat([[p[0], p[1]]])}] : null; },
    ayuda: () => modoLosa() === "muros" ? "Click inside the walls: the slab goes to their outer face" : pts.length ? "Next corner · click the first one, double tap or Enter to close" : modoLosa() === "hueco" ? "First corner of the hole (stairwell, shaft…)" : "First corner of the slab",
    modo: () => modosM("modoLosa", "muros", [["muros", "From Walls"], ["poli", "Polygon"], ["hueco", "Hole"]]) + (modoLosa() === "hueco" ? "" : " Thickness " + inpM("oFe", "forE", 300) + " Top " + texto("forS", "0", "Upper face, from the elevation of the layer")),
  };

  /* ---- Dims/Notes */
  const nota = (t, x) => Object.assign({t, clase: cl("l-text", "l-0.05", "l-0.13", "l-dashed", "l-dotted"), pt: 6}, x), esc_ = () => anot ? anot.vp : null;
  const modoNiv = () => opt.modoNiv === "planta" || opt.modoNiv === "alzado" ? opt.modoNiv : esc_() && esc_().corte ? "alzado" : "planta";
  const cotaCapa = () => { const c = anot ? capasDeVP(anot.vp)[0] : vista.tipo === "capa" ? capaAct() : null; return c ? +c.cota || 0 : 0; };
  function nivelEn(p) {
    const o = nota("nivel", {p: [r3(p[0]), r3(p[1])], modo: modoNiv(), lado: opt.nivLado === "izq" ? -1 : 1}); if (o.modo === "planta") { const t = opt.nivZ === undefined && !anot ? Cuerpos.cotaEn(p) : null; o.z = t !== null ? r3(t) : opt.nivZ === undefined ? cotaCapa() : opt.nivZ; return o; }
    if (esc_() && esc_().corte) o.ref = 0; else { const x = listaEdit().filter(q => q.t === "nivel" && q.modo === "alzado" && (q.z === undefined || q.z === null))[0]; o.ref = x ? x.ref || 0 : o.p[1]; } return o;
  }
  HX.nivel = {clic(p) { pon([nivelEn(p)]); }, tmp: p => [nivelEn(p)], ayuda: () => modoNiv() === "planta" ? "Click where the elevation is marked" : esc_() && esc_().corte ? "Click on the level: the height is read from the section" : "Click on the level: the first one is ±0,00 and the others measure from it",
    modo: () => modosM("modoNiv", modoNiv(), [["planta", "Plan"], ["alzado", "Section / Elevation"]]) + (modoNiv() === "planta" ? " Elevation " + texto("nivZ", nfmt(cotaCapa()), "mm. Empty: the elevation of the layer") : "") + " Text " + sele("nivLado", [["der", "Right"], ["izq", "Left"]], "der")};
  const dosPuntos = (t, x, ay) => ({clic(p) { if (!pts.length) { pts = [[p[0], p[1]]]; ayuda(); return; } if (dist(pts[0], p) < 1e-6) return; const o = x(pts[0], p); pts = []; tmp = null; pon([o]); ayuda(); }, tmp: p => pts.length ? [x(pts[0], p)] : null, ayuda: () => ay[pts.length]});
  const q2 = p => [r3(p[0]), r3(p[1])];
  HX.pendiente = Object.assign(dosPuntos("pendiente", (a, b) => nota("pendiente", {a: q2(a), b: q2(b), valor: opt.penV === undefined ? 2 : opt.penV, unidad: opt.penU || "%"}), ["Start (the high side)", "End (where the water goes)"]), {modo: () => "Slope " + inpM("oPv", "penV", 2) + " " + sele("penU", [["%", "%"], ["°", "degrees"], ["1:n", "1:n"]], "%")});
  HX.ruptura = dosPuntos("ruptura", (a, b) => ({t: "ruptura", clase: cl("l-0.05", "l-0.13", "l-text"), a: q2(a), b: q2(b)}), ["Start of the break line", "End of the break line"]);
  HX.norte = {clic(p) { pon([nota("norte", {p: q2(p), ang: opt.norA === undefined ? 90 : opt.norA, r: 4})]); }, tmp: p => [nota("norte", {p, ang: opt.norA === undefined ? 90 : opt.norA, r: 4})], ayuda: () => "Click where the north arrow goes", modo: () => "Angle " + inpM("oNa", "norA", 90) + " (90 = up)"};
  // en la hoja, la escala gráfica mide el dibujo más cercano
  function barraEn(p) { const o = nota("escalag", {p: q2(p), paso: (opt.barP || 1) * 1000, n: Math.max(1, Math.round(opt.barN || 5))}); if (vista.tipo === "hoja" && !anot) { let m = null, d0 = Infinity; for (const v of hojaAct().viewports || []) { const k = geoVP(v).marco, d = Math.hypot(Math.max(k[0][0] - p[0], 0, p[0] - k[1][0]), Math.max(k[0][1] - p[1], 0, p[1] - k[1][1])); if (d < d0) { d0 = d; m = v; } } o.esc = m ? m.escala : 100; } return o; }
  HX.escalag = {clic(p) { pon([barraEn(p)]); }, tmp: p => [barraEn(p)], ayuda: () => vista.tipo === "hoja" && !anot ? "Click where the scale bar goes: it takes the scale of the nearest viewport" : "Click where the scale bar starts", modo: () => "Division (m) " + inpM("oBp", "barP", 1) + " Divisions " + inpM("oBn", "barN", 5)};
  const sigDet = () => { const l = []; recorreTodo(o => { if (o.t === "detalle") l.push(o.n); }); let n = l.length ? sigRotulo(l[l.length - 1]) : "D1"; while (l.includes(n)) n = sigRotulo(n); return n; };
  HX.detalle = dosPuntos("detalle", (a, b) => nota("detalle", {a: q2([Math.min(a[0], b[0]), Math.min(a[1], b[1])]), b: q2([Math.max(a[0], b[0]), Math.max(a[1], b[1])]), n: opt.detN || sigDet(), hoja: opt.detH || ""}), ["First corner of the detail area", "Opposite corner"]);
  HX.detalle.modo = () => "Detail " + texto("detN", sigDet()) + " Sheet " + sele("detH", [["", "—"]].concat(((D || {}).hojas || []).map(h => [h.n, h.n + (h.titulo ? " · " + h.titulo : "")])), "");

  /* ---- barra de modos: selectores, textos que pueden quedar vacíos y botones */
  function ataModo(m) {
    m.querySelectorAll("[data-hs]").forEach(i => i.onchange = () => { opt[i.dataset.hs] = i.value; guardaOpt(); pintaModo(); actualizaTmp(); });
    m.querySelectorAll("[data-ht]").forEach(i => i.onchange = () => { const k = i.dataset.ht, v = i.value.trim(), num = !["ejeN", "detN"].includes(k); if (!v || num && !isFinite(pnum(v))) delete opt[k]; else opt[k] = num ? pnum(v) : v; guardaOpt(); pintaModo(); actualizaTmp(); });
    m.querySelectorAll("[data-hb]").forEach(b => b.onclick = () => { const f = ({ret: dlgReticula, cruces: enCruces})[b.dataset.hb]; if (f) f(); });
  }

  /* ---- Object Info */
  const C = (k, v, extra) => '<input data-ob="' + k + '" value="' + (typeof v === "number" ? nfmt(v) : esc(v === undefined || v === null ? "" : v)) + '"' + (extra || "") + ">", S = (k, l, v) => '<select data-ob="' + k + '">' + opcSel(l, v) + "</select>";
  function info(o) {
    const ext = () => fila("Start X · Y", [C("ax", o.a[0]), C("ay", o.a[1])]) + fila("End X · Y", [C("bx", o.b[0]), C("by", o.b[1])]) + fila("Length · Angle", [C("len", dist(o.a, o.b)), C("ang", (grad(Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0])) + 360) % 360)]), pos = () => fila("X · Y", [C("px", o.p[0]), C("py", o.p[1])]), pt = () => fila("Text Size", [C("pt", o.pt || 6)]);
    switch (o.t) {
      case "eje": return fila("Label", [C("n", o.n)]) + fila("Bubble", [S("globo", GLOBO, o.globo || "fin")]) + fila("Bubble Ø (mm)", [C("diam", o.diam || EJE.diam)]) + ext() + pt() + '<div class="botones"><button class="btn" data-obb="renum">Renumber from This One</button></div>';
      case "nivel": return fila("Type", [S("modo", [["planta", "Plan"], ["alzado", "Section / Elevation"]], o.modo || "planta")]) + fila("Elevation", [C("z", nivelDe(o)), ro(txtNivel(nivelDe(o)))]) + (o.modo === "alzado" ? (o.z === undefined || o.z === null ? fila("±0,00 at Y", [C("ref", o.ref || 0)]) : '<div class="botones"><button class="btn" data-obb="auto">Read from Height</button></div>') + fila("Line (mm)", [C("largo", o.largo || 14)]) : "") + fila("Text", [C("txt", o.txt || "", ' placeholder="after the value"')]) + fila("Text Side", [S("lado", [["1", "Right"], ["-1", "Left"]], String(o.lado || 1))]) + pos() + pt();
      case "pendiente": return fila("Slope", [C("valor", o.valor), S("unidad", [["%", "%"], ["°", "degrees"], ["1:n", "1:n"]], o.unidad || "%")]) + fila("Text", [C("txt", o.txt || "", ' placeholder="' + esc(txtPendiente(Object.assign({}, o, {txt: ""}))) + '"')]) + ext() + '<div class="botones"><button class="btn" data-obb="gira">Reverse Direction</button></div>' + pt();
      case "norte": return fila("Angle", [C("ang1", o.ang === undefined ? 90 : o.ang)]) + fila("Radius (mm)", [C("r", o.r || 4)]) + pos() + pt();
      case "escalag": return fila("Division (m)", [C("paso", (o.paso || 1000) / 1000)]) + fila("Divisions", [C("ndiv", o.n || 5)]) + (vista.tipo === "hoja" && !anot ? fila("Drawing 1:", [C("esc", o.esc || 100)]) : "") + pos() + pt();
      case "ruptura": return ext();
      case "detalle": return fila("Detail", [C("n", o.n)]) + fila("Sheet", [C("hoja", o.hoja || "")]) + fila("Corner X · Y", [C("ax", o.a[0]), C("ay", o.a[1])]) + fila("Opposite X · Y", [C("bx", o.b[0]), C("by", o.b[1])]) + pt();
    } return "";
  }
  function infoBim(o) {
    const m = o.bim ? medidasEst(o) : null; let h = fila("BIM", [S("bim", [["", "None"], ["pilar", "Column"], ["viga", "Structural Member"], ["forjado", "Slab"]], o.bim || "")]); if (!m && o.bim !== "forjado") return h;
    if (o.bim === "pilar" && m) h += fila("Section", [S("sec", SEC, o.sec || "rect")]) + (o.sec === "circ" ? fila("Diameter", [C("w", m.w)]) : (o.sec ? "" : fila("Width · Depth", [C("w", m.w), C("d", m.d)])) + fila("Rotation", [C("ang2", m.ang)])) + fila("Center X · Y", [C("cx", m.c[0]), C("cy", m.c[1])]);
    if (o.bim === "viga" && m.a) h += fila("Width · Depth", [C("w", m.w), C("vh", o.h)]) + fila("Top", [C("sup", (o.z0 || 0) + o.h)]) + fila("Length", [ro(fmtL(dist(m.a, m.b)))], true);
    if (o.bim === "forjado") h += fila("Thickness · Top", [C("fh", o.h), C("sup", (o.z0 || 0) + o.h)]) + ((o.huecos || []).length ? fila("Holes", [ro(o.huecos.length)], true) + '<div class="botones"><button class="btn" data-obb="sinhuecos">Remove Holes</button></div>' : "");
    return h;
  }
  function ata(p, o) {
    p.querySelectorAll("[data-ob]").forEach(i => i.onchange = () => {
      const k = i.dataset.ob, v = i.value, n = pnum(v), tx = ["n", "hoja", "txt", "globo", "modo", "unidad", "bim", "sec", "lado"].includes(k); if (!tx && !isFinite(n) || ["diam", "pt", "r", "paso", "ndiv", "esc", "len", "w", "d", "vh", "fh", "largo"].includes(k) && !(n > 0)) { pintaInfo(); return; }
      marca(); const m = o.bim ? medidasEst(o) : null, rehaz = x => { const y = Object.assign({w: m.w, d: m.d, ang: m.ang, sec: o.sec}, x); o.v = contornoPilar(y.c || m.c, y); if (y.sec) o.sec = y.sec; else delete o.sec; }, sup = (o.z0 || 0) + (o.h || 0);
      switch (k) {
        case "n": case "txt": case "hoja": if (v.trim() || k === "n") o[k] = v.trim(); else delete o[k]; break; case "globo": case "modo": case "unidad": o[k] = v; if (k === "modo" && v === "planta" && o.z === undefined) o.z = nivelDe(o); break; case "lado": o.lado = +v; break;
        case "ax": o.a[0] = n; break; case "ay": o.a[1] = n; break; case "bx": o.b[0] = n; break; case "by": o.b[1] = n; break; case "px": o.p[0] = n; break; case "py": o.p[1] = n; break;
        case "len": { const f = n / (dist(o.a, o.b) || 1); o.b = [o.a[0] + (o.b[0] - o.a[0]) * f, o.a[1] + (o.b[1] - o.a[1]) * f]; break; } case "ang": { const L = dist(o.a, o.b); o.b = [o.a[0] + L * Math.cos(rad(n)), o.a[1] + L * Math.sin(rad(n))]; break; }
        case "z": case "ref": case "diam": case "pt": case "valor": case "r": case "esc": case "largo": o[k] = n; break; case "ang1": o.ang = ((n % 360) + 360) % 360; break; case "paso": o.paso = n * 1000; break; case "ndiv": o.n = Math.max(1, Math.round(n)); break;
        case "bim": if (v) { o.bim = v; if (v !== "pilar") delete o.sec; } else { delete o.bim; delete o.sec; } break; case "sec": rehaz({sec: v === "rect" ? undefined : v}); break;
        case "w": if (o.bim === "viga") o.v = nuevaViga(m.a, m.b, {w: n, d: o.h}, 0).v; else rehaz({w: n, d: o.sec === "circ" ? n : m.d}); break; case "d": rehaz({d: n}); break; case "ang2": rehaz({ang: n}); break; case "cx": rehaz({c: [n, m.c[1]]}); break; case "cy": rehaz({c: [m.c[0], n]}); break;
        case "vh": case "fh": o.h = n; o.z0 = r3(sup - n); break; case "sup": o.z0 = r3(n - o.h); break;
      } cambiado();
    });
    p.querySelectorAll("[data-obb]").forEach(b => b.onclick = () => { const k = b.dataset.obb; if (k === "renum") { renumera(o); return; } marca(); if (k === "gira") [o.a, o.b] = [o.b, o.a]; if (k === "auto") delete o.z; if (k === "sinhuecos") delete o.huecos; cambiado(); });
  }
  function asas(o, A) {
    if (["eje", "pendiente", "ruptura"].includes(o.t)) A.push({p: o.a, set: q => o.a = q}, {p: o.b, set: q => o.b = q});
    else if (o.t === "detalle") for (const [x, y] of [["a", "a"], ["b", "a"], ["b", "b"], ["a", "b"]]) A.push({p: [o[x][0], o[y][1]], set: q => { o[x][0] = q[0]; o[y][1] = q[1]; }}); else if (o.p) A.push({p: o.p, set: q => o.p = q});
  }
  // doble clic en un eje, un nivel…: su rótulo
  async function edita(o) {
    const k = {eje: "n", detalle: "n", nivel: "txt", pendiente: "txt"}[o.t]; if (!k) return false; const r = await dialogo({eje: "Grid Line", detalle: "Detail Callout", nivel: "Elevation Benchmark", pendiente: "Slope"}[o.t], "<label>" + (k === "n" ? "Label" : "Text") + '<input name="v" value="' + esc(o[k] || "") + '"></label>', [["Cancel", null], ["OK", 1]]);
    if (!r) return true; marca(); if (r.f.v.trim() || k === "n") o[k] = r.f.v.trim(); else delete o[k]; cambiado(); return true;
  }
  return {info, infoBim, ata, asas, edita, ataModo, dlgReticula, enCruces};
})();
