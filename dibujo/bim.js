"use strict";
/* bim.js · interfaz de muros, puertas, ventanas y espacios; panel de comprobaciones; importar DXF y PDF vectorial como plano
   de fondo; y operaciones sobre el dibujo abierto. Lo que cambia el dibujo pasa por Ops (ops.js),
   la misma lista de operaciones que usa Claude. */
const BIM = (() => {
  const HERRS = ["muro", "abertura", "escalera", "espacio"];
  const tipoAb = () => opt.tipoAb || "puerta";
  // configuraciones de puerta, con los nombres de Vectorworks: [operación, nombre, movimiento]
  const CONF = [["swing", "Swing", null], ["double_acting", "Double Acting", "vaiven"], ["barn", "Barn", "corredera"], ["pocket", "Pocket", "empotrada"], ["sliding", "Sliding", "solapada"], ["folding", "Folding", "plegable"]];
  const MOVAPP = Object.fromEntries(CONF.map(c => [c[0], c[2]])), confDe = ab => (CONF.find(c => c[2] === (ab.mov || null)) || CONF[0])[0];
  const opcConf = v => CONF.map(c => '<option value="' + c[0] + '"' + (c[0] === v ? " selected" : "") + ">" + c[1] + "</option>").join("");
  const opcHojas = (v, op) => (op === "sliding" ? [2, 3, 4] : [1, 2]).map(k => '<option value="' + k + '"' + (k === v ? " selected" : "") + ">" + k + (k === 1 ? " leaf" : " leaves") + "</option>").join("");

  /* ---- aplicar operaciones al documento abierto (con deshacer) */
  function aplica(ops, selIds) {
    let r; try { r = Ops.aplicar(D, ops); } catch (e) { toast(e.message, 4000); return null; }
    marca();
    const ids = selIds || [...selec].map(o => o.id), grupos = pilaGrupo.map(g => g.id);
    D = r.doc; repara(); selec.clear();
    pilaGrupo = grupos.map(id => (Ops.busca(D, id) || {}).o).filter(Boolean);
    recorreTodo(o => { if (ids.includes(o.id)) selec.add(o); });
    for (const a of r.avisos) toast(a, 3500);
    cambiado(); return r;
  }
  const murosEdit = () => listaEdit().filter(o => o.t === "muro");
  function muroEn(p) {
    let mejor = null, md = 10 / escPx();
    for (const w of murosEdit()) { if (w.bloq) continue; const r = rectMuro(w), d = w.arco ? distObj(p, w) : dentro(p, r) ? 0 : Math.min(...[0, 1, 2, 3].map(i => distSeg(p, r[i], r[(i + 1) % 4]))); if (d <= md) { md = d; mejor = w; } }
    return mejor;
  }
  function abDesde(w, p, alt) {
    const t = tipoAb(), d = MURO[t], pr = proyEje(w, p), {n} = ejeMuro(w), lado = pr.lado || ((p[0] - w.a[0]) * n[0] + (p[1] - w.a[1]) * n[1] >= 0 ? 1 : -1);
    const an = opt["ancho_" + t] || d.ancho, L = largoMuro(w), pos = Math.max(an / 2, Math.min(L - an / 2, pr.t));
    const ab = {type: {puerta: "door", ventana: "window", hueco: "opening"}[t], position: r3(pos), width: an, height: opt["alto_" + t] || d.alto};
    if (t === "ventana") ab.sill = opt.antepecho !== undefined ? opt.antepecho : d.antepecho;
    if (t === "puerta") { ab.opens = lado; ab.hinge = alt ? "b" : "a"; ab.operation = opt.movPuerta || "swing"; ab.leaves = ab.operation === "sliding" ? Math.max(2, opt.hojasSl || 2) : opt.hojas === 2 ? 2 : 1; }
    return ab;
  }
  const opMuro = () => ({thickness: opt.espesorMuro || MURO.e, align: {centro: "center", izq: "left", der: "right"}[opt.alinMuro || "centro"], height: opt.altMuro || undefined, class: $("selClase").value || "l-0.13"});

  /* ---- escaleras: se marca el arranque, los descansos y el final; lo que falta por subir se ve siempre entero */
  const CASOS_E = [["lowest", "Lowest Floor", "arranque"], ["middle", "Middle Floor", "superpuesta"], ["top", "Top Floor (2D only)", "llegada"]], SOBRE_E = [["outline", "Outline Dashed", "contorno"], ["treads", "Treads Dashed", "peldanos"], ["none", "Not Shown", "nada"]];
  const GIROS_E = [["left", "Left", 1], ["right", "Right", -1], ["straight", "Straight", 0], ["u-left", "U Left", 2], ["u-right", "U Right", -2]], ALIN_E = [["center", "Center", "centro"], ["left", "Left", "izq"], ["right", "Right", "der"]];
  const opc = (L, v) => L.map(([k, t, x]) => '<option value="' + k + '"' + (x === v ? " selected" : "") + ">" + t + "</option>").join("");
  const altoE = () => opt.escAlto || alturaPlanta(D, capaAct()), contrasE = () => opt.escN || repartoEsc(altoE(), opt.escHuella || ESC.huella);
  const baseE = () => ({t: "escalera", ancho: opt.escAncho || ESC.ancho, huella: opt.escHuella || ESC.huella, ojo: opt.escOjo === undefined ? ESC.ojo : opt.escOjo, alin: opt.escAlin || "centro", h: altoE(), losa: ESC.losa, caso: opt.escCaso || "arranque", corte: ESC.corte, sobre: opt.escSobre || "contorno", clase: $("selClase").value || "l-0.05"});
  function ponE(o) {
    const de = (L, v) => L.find(x => x[2] === v)[0];
    const r = aplica([{op: "add_stair", layer: capaAct().id, start: o.p, direction: o.ang, width: o.ancho, tread: o.huella, height: o.h, flights: o.tramos, turns: o.giros.map(g => de(GIROS_E, g)), gap: o.ojo, align: de(ALIN_E, o.alin), representation: de(CASOS_E, o.caso), above_cut: de(SOBRE_E, o.sobre), class: o.clase}], []);
    if (r) { selec.clear(); recorreTodo(x => { if (x.id === r.resultados[0]) selec.add(x); }); pintaPaletas(); } pts = []; tmp = null;
  }
  // Enter, doble clic o Finish: se acaba con lo que se ve
  function terminaEsc() { if (!pts.length || vista.tipo !== "capa" || anot) return; const x = ultE || trazaEsc(baseE(), pts, null, contrasE()); ultE = null; if (x) ponE(x.o); }
  let ultE = null;
  function infoEsc(o) {
    const N = contrasEsc(o), r = contraEsc(o), dato = t => '<span class="dato">' + t + "</span>", E = (k, v) => '<input data-esc="' + k + '" value="' + nfmt(v) + '" inputmode="decimal">', S = (k, h) => '<select data-esc="' + k + '">' + h + "</select>";
    let h = fila("Representation", [S("representation", opc(CASOS_E, o.caso || "arranque"))]) + fila("Width · Tread", [E("width", o.ancho), E("tread", o.huella)]) + fila("Height · Risers", [E("height", o.h), E("risers", N)]) +
      fila("Riser · 2R + T", [dato(nfmt(Math.round(r * 10) / 10)), dato(nfmt(Math.round((2 * r + o.huella) * 10) / 10))]) + fila("Treads per Flight", ['<input data-esc="flights" value="' + o.tramos.join(" + ") + '">']);
    (o.giros || []).forEach((g, i) => { h += fila(i ? "" : "Turns", ['<select data-escg="' + i + '">' + opc(GIROS_E, g) + "</select>"]); });
    if ((o.giros || []).some(g => Math.abs(g) === 2)) h += fila("Gap", [E("gap", o.ojo || 0)]);
    h += fila("Start X · Y", [E("px", o.p[0]), E("py", o.p[1])]) + fila("Direction", [E("direction", o.ang || 0)]) + fila("Control Line", [S("align", opc(ALIN_E, o.alin || "centro"))]);
    if ((o.caso || "arranque") !== "llegada") h += fila("Cut Height · Slab", [E("cut", o.corte || ESC.corte), E("slab", o.losa || ESC.losa)]);
    if ((o.caso || "arranque") === "arranque") h += fila("Above Cut", [S("above_cut", opc(SOBRE_E, o.sobre || "contorno"))]);
    return h + '<div class="botones">' + ((o.caso || "arranque") !== "llegada" ? '<button class="btn" data-escb="sube">Show on Floor Above</button><button class="btn" data-escb="baranda">Add Railings</button>' : "") + '<button class="btn" data-escb="grupo">Convert to Group</button></div>';
  }
  function ataEsc(p, o) {
    const pon = set => { if (!aplica([{op: "update_stair", id: o.id, set}], [o.id])) pintaInfo(); };
    p.querySelectorAll("[data-esc]").forEach(i => i.onchange = () => {
      const k = i.dataset.esc, v = pnum(i.value);
      if (["representation", "align", "above_cut"].includes(k)) { pon({[k]: i.value}); return; }
      if (k === "flights") { const l = (i.value.match(/\d+/g) || []).map(Number); if (l.length) pon({flights: l}); else pintaInfo(); return; }
      if (!isFinite(v)) { pintaInfo(); return; }
      if (k === "px" || k === "py") pon({start: k === "px" ? [v, o.p[1]] : [o.p[0], v]}); else pon({[k]: v});
    });
    p.querySelectorAll("[data-escg]").forEach(i => i.onchange = () => { const g = o.giros.map(x => GIROS_E.find(q => q[2] === x)[0]); g[+i.dataset.escg] = i.value; pon({turns: g}); });
    p.querySelectorAll("[data-escb]").forEach(b => b.onclick = () => {
      if (b.dataset.escb === "grupo") { simboloAGrupo(); return; }
      if (b.dataset.escb === "baranda") { Cuerpos.barandillasA(o); return; }
      const c = capaSobre(D, capaAct()); if (!c) { toast("There is no layer above: give the layers their elevation (Navigation › Design Layers)", 4500); return; }
      if (aplica([{op: "stair_to_floor_above", id: o.id}], [o.id])) toast("Shown on «" + c.n + "» as Top Floor. If another stair starts there, set that one to Middle Floor instead", 5000);
    });
  }
  // tiradores: el arranque, y el final de cada tramo menos el último (pasa peldaños de un tramo al último)
  function asasEsc(o, A) {
    A.push({p: o.p, set: q => { o.p = [q[0], q[1]]; }});
    plantaEsc(o).tr.slice(0, -1).forEach((t, i) => A.push({p: [t.c[0] + t.u[0] * t.m * o.huella, t.c[1] + t.u[1] * t.m * o.huella], set: q => {
      const f = plantaEsc(o).tr[i], l = o.tramos.length - 1, d = (q[0] - f.c[0]) * f.u[0] + (q[1] - f.c[1]) * f.u[1], m = Math.max(1, Math.min(o.tramos[i] + o.tramos[l] - 1, Math.round(d / o.huella)));
      o.tramos[l] += o.tramos[i] - m; o.tramos[i] = m;
    }}));
  }

  /* ---- herramientas */
  const curvo = () => opt.modoMuro === "curvo";
  function temporal(p) {
    if (herr === "escalera") { ultE = pts.length ? trazaEsc(baseE(), pts, p, contrasE()) : null; if (!ultE) return null; ultE.o.id = "_tmp"; return [ultE.o]; }
    if (herr === "muro") { if (!pts.length) return null; const u = pts[pts.length - 1]; if (dist(u, p) < 1) return null; const o = Object.assign({t: "muro", id: "_tmp", a: u, b: p, e: opMuro().thickness, alin: opt.alinMuro || "centro", clase: opMuro().class, aberturas: []}); const b = defClase(o.clase); if (!b.relleno && BIB.tramas && BIB.tramas["arv-fab2"]) o.relleno = {trama: "arv-fab2"}; if (curvo()) { if (!hx.m) return [{t: "linea", clase: "l-0.05", a: u, b: p}]; o.arco = arcoPor(u, p, hx.m) || undefined; if (o.arco && arcoMuro(o).r < o.e) delete o.arco; } return [o]; }
    if (herr === "abertura") {
      const w = muroEn(p); if (!w) return null;
      const c = clon(w), ab = abDesde(w, p, altPulsado); c.id = "_tmp";
      const t = {door: "puerta", window: "ventana", opening: "hueco"}[ab.type];
      c.aberturas = [{id: "_tmpab", tipo: t, pos: ab.position, ancho: ab.width, alto: ab.height, antepecho: ab.sill, abre: ab.opens, bisagra: ab.hinge, hojas: ab.leaves, mov: MOVAPP[ab.operation]}];
      const ct = tramoDe(c, c.aberturas[0]), ca = abDe(c, c.aberturas[0]); return simbolosAbertura(ct, ca).concat([{t: "polilinea", cerrada: true, clase: "l-0.05", v: rectAbertura(ct, ca)}]);
    }
    return null;
  }
  let altPulsado = false;
  addEventListener("keydown", ev => { if (ev.key === "Alt") { altPulsado = true; if (herr === "abertura") actualizaTmp(); } });
  addEventListener("keyup", ev => { if (ev.key === "Alt") { altPulsado = false; if (herr === "abertura") actualizaTmp(); } });
  function clic(p, ev) {
    if (vista.tipo !== "capa" || anot) { toast("Walls, doors and spaces go on a design layer"); return; }
    if (herr === "muro" && curvo() && pts.length && !hx.m) { if (dist(pts[pts.length - 1], p) > 1) hx.m = [p[0], p[1]]; ayuda(); pedir(); return; }
    if (herr === "muro") {
      const cierra = pts.length >= 2 && dist(p, pts[0]) <= 3 / escPx(); const q = cierra ? pts[0] : [p[0], p[1]];
      if (pts.length && dist(pts[pts.length - 1], q) > 1) {
        const r = aplica([Object.assign({op: "add_wall", layer: capaAct().id, a: pts[pts.length - 1], b: q}, hx.m ? {through: hx.m} : {}, opMuro())], []); hx.m = null;
        if (!r) return;
      }
      if (cierra) { pts = []; tmp = null; } else pts.push(q);
      ayuda(); pedir(); return;
    }
    if (herr === "abertura") {
      const w = muroEn(p); if (!w) { toast("Click on a wall"); return; }
      const r = aplica([Object.assign({op: "add_opening", wall: w.id}, abDesde(w, p, ev && ev.altKey || altPulsado))], [w.id]);
      if (r) { tmp = null; }
      return;
    }
    if (herr === "escalera") {
      if (!pts.length) { pts.push([p[0], p[1]]); ayuda(); pedir(); return; }
      const x = trazaEsc(baseE(), pts, p, contrasE()); if (!x) return;
      if (x.fin) { ultE = null; ponE(x.o); } else pts.push([p[0], p[1]]);
      ayuda(); pedir(); return;
    }
    if (herr === "espacio") {
      const r = aplica([{op: "spaces_from_walls", layer: capaAct().id, point: p}]);
      if (r && r.resultados[0].length) { selec.clear(); recorreTodo(o => { if (r.resultados[0].includes(o.id)) selec.add(o); }); pintaPaletas(); pedir(); }
      else if (r) toast("No room enclosed by walls here (or it already has a space)");
    }
  }
  function modo(h) {
    if (h === "escalera") return 'Width <input id="bEAn" value="' + nfmt(opt.escAncho || ESC.ancho) + '"> Tread <input id="bEHu" value="' + nfmt(opt.escHuella || ESC.huella) + '"> Height <input id="bEAl" value="' + (opt.escAlto ? nfmt(opt.escAlto) : "") + '" placeholder="' + nfmt(vista.tipo === "capa" ? altoE() : 0) + '"> Risers <input id="bEN" value="' + (opt.escN || "") + '" placeholder="' + (vista.tipo === "capa" ? contrasE() : "") + '"> <select id="bEAli" title="Control line">' + opc(ALIN_E, opt.escAlin || "centro") + '</select> <select id="bECa" title="Representation">' + opc(CASOS_E, opt.escCaso || "arranque") + "</select>";
    if (h === "muro") return modosM("modoMuro", "recto", [["recto", "Straight"], ["curvo", "Curved"]]) + ' Thickness <input id="bEsp" value="' + nfmt(opt.espesorMuro || MURO.e) + '"> <select id="bAlin" title="Control line">' + [["centro", "Center"], ["izq", "Left"], ["der", "Right"]].map(([k, t]) => '<option value="' + k + '"' + ((opt.alinMuro || "centro") === k ? " selected" : "") + '>' + t + '</option>').join("") + '</select> Height <input id="bAlt" value="' + (opt.altMuro ? nfmt(opt.altMuro) : "") + '" placeholder="layer">';
    if (h === "abertura") {
      const t = tipoAb(), d = MURO[t];
      return '<span class="mbs">' + [["puerta", "Door", '<path d="M5 20V4h3v16"/><path d="M8 4a12 12 0 0112 12" stroke-dasharray="2 2"/>'], ["ventana", "Window", '<rect x="3" y="9" width="18" height="6"/><path d="M3 12h18"/>'], ["hueco", "Opening", '<path d="M3 9h5v6H3M21 9h-5v6h5"/><path d="M8 9h8M8 15h8" stroke-dasharray="1.5 1.5"/>']].map(([k, tt, svg]) => '<button class="mb" data-ab="' + k + '" title="' + tt + '" aria-pressed="' + (t === k) + '"><svg viewBox="0 0 24 24">' + svg + '</svg></button>').join("") + '</span>' +
        ' Width <input id="bAn" value="' + nfmt(opt["ancho_" + t] || d.ancho) + '"> Height <input id="bAl" value="' + nfmt(opt["alto_" + t] || d.alto) + '">' + (t === "ventana" ? ' Sill <input id="bAnt" value="' + nfmt(opt.antepecho !== undefined ? opt.antepecho : d.antepecho) + '">' : "") + (t === "puerta" ? ' <select id="bConf" title="Configuration">' + opcConf(opt.movPuerta || "swing") + '</select> <select id="bHojas" title="Leaves">' + opcHojas(opt.movPuerta === "sliding" ? Math.max(2, opt.hojasSl || 2) : opt.hojas === 2 ? 2 : 1, opt.movPuerta) + '</select>' : "");
    }
    return null;
  }
  function ataModo(m) {
    const num_ = (id, k, vacio) => { const i = m.querySelector("#" + id); if (i) i.onchange = () => { const v = pnum(i.value); if (vacio && i.value.trim() === "") delete opt[k]; else if (isFinite(v) && v >= 0) opt[k] = v; guardaOpt(); actualizaTmp(); }; };
    if (herr === "escalera") {
      const rep = (id, k) => { const i = m.querySelector("#" + id); if (i) i.onchange = () => { const v = pnum(i.value); if (i.value.trim() === "" || !(v > 0)) delete opt[k]; else opt[k] = k === "escN" ? Math.max(2, Math.round(v)) : v; guardaOpt(); pintaModo(); actualizaTmp(); }; };
      rep("bEAn", "escAncho"); rep("bEHu", "escHuella"); rep("bEAl", "escAlto"); rep("bEN", "escN");
      for (const [id, k, L] of [["bEAli", "escAlin", ALIN_E], ["bECa", "escCaso", CASOS_E]]) m.querySelector("#" + id).onchange = ev => { opt[k] = L.find(x => x[0] === ev.target.value)[2]; guardaOpt(); actualizaTmp(); };
      return;
    }
    m.querySelectorAll("[data-hm]").forEach(b => b.onclick = () => { opt[b.dataset.hm] = b.dataset.v; hx = {}; guardaOpt(); pintaModo(); ayuda(); actualizaTmp(); });
    num_("bEsp", "espesorMuro"); num_("bAlt", "altMuro", true); num_("bAnt", "antepecho");
    const t = tipoAb(); num_("bAn", "ancho_" + t); num_("bAl", "alto_" + t);
    if (m.querySelector("#bAlin")) m.querySelector("#bAlin").onchange = ev => { opt.alinMuro = ev.target.value; guardaOpt(); };
    if (m.querySelector("#bHojas")) m.querySelector("#bHojas").onchange = ev => { opt[opt.movPuerta === "sliding" ? "hojasSl" : "hojas"] = +ev.target.value; guardaOpt(); actualizaTmp(); };
    if (m.querySelector("#bConf")) m.querySelector("#bConf").onchange = ev => { opt.movPuerta = ev.target.value; guardaOpt(); pintaModo(); ayuda(); actualizaTmp(); };
    m.querySelectorAll("[data-ab]").forEach(b => b.onclick = () => { opt.tipoAb = b.dataset.ab; guardaOpt(); pintaModo(); ayuda(); });
  }
  function ayudaDe(h) {
    if (h === "muro" && curvo() && pts.length) return hx.m ? "End of the curve · double tap or Enter to finish" : "A point the curve passes through";
    if (h === "muro") return pts.length ? "Next corner (or type length, angle) · click the start point to close · double tap or Enter to finish" : "Start of the wall (the control line: Center, Left or Right)";
    if (h === "escalera") return pts.length ? "Click where the flight ends for a landing, then move to the side it turns to (behind you: U turn) · past the end, the click finishes · Enter: finish as shown" : "Start of the stair (first riser)";
    if (h === "abertura") return "Click on a wall: " + {puerta: "door", ventana: "window", hueco: "opening"}[tipoAb()] + " centred there · " + (tipoAb() !== "puerta" ? "the side of the cursor is where it opens" : ["barn", "pocket", "sliding", "folding"].includes(opt.movPuerta) ? "the cursor marks the wall face · Alt: gathers on the other side" : "the side of the cursor is where it opens · Alt: hinge on the other jamb");
    if (h === "espacio") return "Click inside a room closed by walls: a space with its net area (it becomes a Vectorworks Space)";
    return null;
  }

  /* ---- Object Info del muro */
  const TAB = {puerta: "Door", ventana: "Window", hueco: "Opening"};
  function info(o) {
    const capas = capasMuro(o), propias = Array.isArray(o.capas) && o.capas.length;
    let h = fila("Wall Type", ['<select data-k="mcomp"><option value="">None</option>' + (propias ? '<option value="_propia" selected>Custom</option>' : "") +
      MAT.muros.map(t => '<option value="' + esc(t.n) + '"' + (!propias && t.n === o.comp ? " selected" : "") + '>' + esc(t.n.replace(/^BIM /, "")) + '</option>').join("") + '</select>']);
    if (capas) {
      capas.forEach((c, i) => { h += fila(i ? "" : "Layers (left → right)", ['<select data-k="mcm' + i + '">' + opcionesMat(c.m) + '</select>', '<input data-k="mce' + i + '" value="' + nfmt(c.e) + '" inputmode="decimal">']); });
      h += '<div class="botones"><button class="btn" data-mcapa="mas">+ Layer</button><button class="btn" data-mcapa="menos"' + (capas.length < 2 ? " disabled" : "") + '>− Layer</button></div>';
    }
    h += fila("Detail", ['<select data-k="mdet">' + opcionesDetalle(o.detalle) + '</select>']);
    // recrecido: la parte de espesor variable del muro (la cuña de una medianera), que va con él
    if (o.recrecido && o.recrecido.length) { const A = o.recrecido.reduce((t, r) => t + Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2), 0) / 1e6;
      h += fila("Variable Part", ['<span class="dato">' + nfmt(Math.round(A * 100) / 100) + ' m² (' + o.recrecido.length + ')</span>', '<button class="btn" data-mrec="1">Detach</button>']); }
    if (o.camaras && o.camaras.length) { const A = o.camaras.reduce((t, r) => t + Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2), 0) / 1e6;
      h += fila("Cavity", ['<span class="dato">' + nfmt(Math.round(A * 100) / 100) + ' m² (' + o.camaras.length + ')</span>']); }
    h += fila("Thickness · Height", [inp("me", o.e || MURO.e), '<input data-k="malt" value="' + (o.alt ? nfmt(o.alt) : "") + '" placeholder="layer ' + nfmt(capaAct().altMuro || MURO.alt) + '" inputmode="decimal">']) +
      fila("Control Line", ['<select data-k="malin">' + [["centro", "Center"], ["izq", "Left"], ["der", "Right"]].map(([k, t]) => '<option value="' + k + '"' + ((o.alin || "centro") === k ? " selected" : "") + '>' + t + '</option>').join("") + '</select>']) +
      fila("Start X · Y", [inp("ax", o.a[0]), inp("ay", o.a[1])]) + fila("End X · Y", [inp("bx", o.b[0]), inp("by", o.b[1])]) +
      fila("Length · Angle", [inp("len", dist(o.a, o.b)), inp("ang", (grad(Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0])) + 360) % 360)]);
    h += fila("Curve Radius", ['<input data-k="mradio" value="' + (o.arco ? nfmt(Math.round(arcoMuro(o).r * arcoMuro(o).s)) : "") + '" placeholder="straight" title="Empty: straight. Negative: to the other side" inputmode="decimal">'].concat(o.arco ? [ro(fmtL(largoMuro(o)))] : []));
    for (const ab of o.aberturas || []) {
      h += '<div class="abert" data-abid="' + ab.id + '"><div class="cab"><b>' + TAB[ab.tipo] + '</b> <button class="btn mini" data-abdel="' + ab.id + '" title="Delete">×</button></div>' +
        fila("Position · Width", [inpAb(ab, "position", ab.pos), inpAb(ab, "width", ab.ancho)]) +
        fila(ab.tipo === "ventana" ? "Height · Sill" : "Height", [inpAb(ab, "height", ab.alto)].concat(ab.tipo === "ventana" ? [inpAb(ab, "sill", ab.antepecho || 0)] : [])) +
        (ab.tipo === "puerta" ? fila("Configuration", ['<select data-abk="operation" data-abid="' + ab.id + '">' + opcConf(confDe(ab)) + '</select>']) + fila(["corredera", "empotrada", "solapada", "plegable"].includes(ab.mov) ? "Gathers · Side" : "Hinge · Opens", ['<select data-abk="hinge" data-abid="' + ab.id + '"><option value="a"' + (ab.bisagra !== "b" ? " selected" : "") + '>Start side</option><option value="b"' + (ab.bisagra === "b" ? " selected" : "") + '>End side</option></select>', '<select data-abk="opens" data-abid="' + ab.id + '"><option value="1"' + (ab.abre !== -1 ? " selected" : "") + '>Left</option><option value="-1"' + (ab.abre === -1 ? " selected" : "") + '>Right</option></select>']) + fila("Leaves", ['<select data-abk="leaves" data-abid="' + ab.id + '">' + opcHojas(hojasDe(ab), confDe(ab)) + '</select>']) : "") + '</div>';
    }
    h += '<div class="botones"><button class="btn" data-abnew="door">+ Door</button><button class="btn" data-abnew="window">+ Window</button><button class="btn" data-abnew="opening">+ Opening</button></div>';
    return h;
  }
  const inpAb = (ab, k, v) => '<input data-abk="' + k + '" data-abid="' + ab.id + '" value="' + nfmt(v) + '" inputmode="decimal">';
  function ataInfo(p, o) {
    p.querySelectorAll("[data-mrec]").forEach(bt => bt.onclick = () => {          // separar el recrecido: pasa a polilíneas cerradas sueltas
      const w = [...selec][0]; if (!w || !w.recrecido) return; marca();
      const c = capaAct(), i = c.objetos.indexOf(w);
      const nuevas = w.recrecido.map(r => ({id: nid(), t: "polilinea", cerrada: true, v: r.map(q => q.slice()), clase: w.clase, junto: w.id}));
      delete w.recrecido; delete w.camaras; c.objetos.splice(i + 1, 0, ...nuevas); cambiado();
    });
    p.querySelectorAll("[data-mcapa]").forEach(bt => bt.onclick = () => {
      marca(); const l = propiasDe(o);
      if (bt.dataset.mcapa === "mas") l.push({m: "yeso", e: 15}); else l.pop();
      o.capas = l; delete o.comp; o.e = espesorCapas(l); cambiado(); pintaInfo();
    });
    p.querySelectorAll("[data-abk]").forEach(i => i.onchange = () => { const k = i.dataset.abk, v = ["hinge", "operation"].includes(k) ? i.value : pnum(i.value); if (typeof v === "number" && !isFinite(v)) { pintaInfo(); return; } if (!aplica([{op: "update_opening", wall: o.id, id: i.dataset.abid, set: {[k]: v}}], [o.id])) pintaInfo(); });
    p.querySelectorAll("[data-abdel]").forEach(b => b.onclick = () => aplica([{op: "delete_opening", wall: o.id, id: b.dataset.abdel}], [o.id]));
    p.querySelectorAll("[data-abnew]").forEach(b => b.onclick = () => { const t = b.dataset.abnew, tt = {door: "puerta", window: "ventana", opening: "hueco"}[t], L = largoMuro(o), an = Math.min(MURO[tt].ancho, L - 10); if (an < 200) { toast("The wall is too short"); return; } aplica([{op: "add_opening", wall: o.id, type: t, position: L / 2, width: an}], [o.id]); });
  }
  // capas propias del muro (copia las del tipo si lo tenía): al tocar una capa, el muro pasa a «Custom»
  function propiasDe(o) { const c = capasMuro(o); return c ? c.map(x => ({m: x.m, e: x.e})) : [{m: "ytong", e: +o.e || MURO.e}]; }
  function cambiaInfo(o, k, v) {
    const n = pnum(v);
    if (k === "mcomp") {
      if (v === "_propia") return false;
      marca(); delete o.capas;
      if (v) { o.comp = v; o.e = espesorCapas(tipoMuro(v).capas); } else delete o.comp;
      return true;
    }
    if (k === "mdet") { marca(); if (v) o.detalle = v; else delete o.detalle; return true; }
    const mc = /^mc([me])(\d+)$/.exec(k);
    if (mc) {
      const l = propiasDe(o), i = +mc[2]; if (!l[i]) return false;
      if (mc[1] === "m") l[i].m = v; else { if (!(n > 0)) return false; l[i].e = n; }
      marca(); o.capas = l; delete o.comp; o.e = espesorCapas(l); return true;
    }
    // espesor total con capas: lo absorbe la capa principal (la más gruesa que no sea cámara), como al engordar el muro a mano
    if (k === "me" && capasMuro(o)) {
      if (!(n > 0)) return false;
      const l = propiasDe(o), d = n - espesorCapas(l); let im = 0;
      l.forEach((c, i) => { if (c.m !== "camara" && c.e > l[im].e) im = i; });
      if (l[im].e + d <= 0) return false;
      marca(); l[im].e = Math.round((l[im].e + d) * 10) / 10; o.capas = l; delete o.comp; o.e = espesorCapas(l); return true;
    }
    if (k === "me") { if (n > 0) { marca(); o.e = n; return true; } return false; }
    if (k === "malt") { marca(); if (String(v).trim() === "" || !(n > 0)) delete o.alt; else o.alt = n; return true; }
    if (k === "mradio") {
      if (String(v).trim() === "") { marca(); delete o.arco; } else { const L = dist(o.a, o.b), r = Math.abs(n); if (!(r >= L / 2 - 0.5) || r < o.e) { toast("The radius has to be at least " + nfmt(Math.ceil(Math.max(L / 2, o.e))) + " mm"); return false; } marca(); let g = 2 * Math.asin(Math.min(1, L / 2 / r)); if (o.arco && Math.abs(o.arco) > 1) g = 2 * Math.PI - g; o.arco = Math.round(Math.tan(g / 4) * (n < 0 ? -1 : 1) * 1e6) / 1e6; }
      const Lm = largoMuro(o); for (const ab of o.aberturas || []) ab.pos = r3(Math.max(ab.ancho / 2, Math.min(Lm - ab.ancho / 2, ab.pos))); return true;
    }
    if (k === "malin") { marca(); o.alin = v; return true; }
    return null;
  }
  // tiradores: extremos y el centro de cada abertura (se desliza por el muro)
  function asas(o, A) {
    A.push({p: o.a, set: q => { o.a = q; }}, {p: o.b, set: q => { o.b = q; }});
    if (o.arco) { const A0 = arcoMuro(o); A.push({p: enArco(A0, A0.L / 2), set: q => { const k = arcoPor(o.a, o.b, q); if (!k) { delete o.arco; return; } const v = o.arco; o.arco = Math.round(k * 1e6) / 1e6; if (arcoMuro(o).r < o.e) o.arco = v; }}); }      // el centro del arco: la flecha
    for (const ab of o.aberturas || []) { const {u} = ejeMuro(o); A.push({p: o.arco ? enArco(arcoMuro(o), ab.pos) : [o.a[0] + u[0] * ab.pos, o.a[1] + u[1] * ab.pos], set: q => { const t = proyEje(o, q).t, L = largoMuro(o); ab.pos = r3(Math.max(ab.ancho / 2, Math.min(L - ab.ancho / 2, t))); }}); }
  }

  /* ---- AEC */
  function murosDesdeDibujo_() {
    if (vista.tipo !== "capa") { toast("Go to a design layer"); return; }
    const s = sel().filter(o => (o.t === "rect" || (o.t === "polilinea" && o.cerrada)));
    const r = aplica([{op: "walls_from_drawing", layer: capaAct().id, ids: s.length ? s.map(o => o.id) : undefined}], []);
    if (r) { selec.clear(); recorreTodo(o => { if (r.resultados[0].includes(o.id)) selec.add(o); }); pintaPaletas(); pedir(); }
  }
  // «Rehacer en polilíneas» (redibujo.js): la selección o, si no hay, toda la capa; un solo paso de deshacer
  function redibuja_() {
    if (vista.tipo !== "capa") { toast("Go to a design layer"); return; }
    const s = sel();
    const r = aplica([{op: "redraw", layer: capaAct().id, ids: s.length ? s.map(o => o.id) : undefined}], []);
    if (!r) return;
    const x = r.resultados[0], z = x.resumen;
    selec.clear(); pintaPaletas(); pedir();
    toast("Redrawn: " + z.muros + " walls (" + z.conCapas + " with layers) · " + z.puertas + " doors · " + z.ventanas + " windows · " + z.objetos + " closed objects" + (z.sinPlanta ? " · sections/elevations left as drawn" : "") + (x.dudas.length ? " · " + x.dudas.length + " to check (Checks panel)" : ""), 6000);
    corre(); if (x.dudas.length) abrePanel();
  }
  function espacios_() { if (vista.tipo !== "capa") { toast("Go to a design layer"); return; } const r = aplica([{op: "spaces_from_walls", layer: capaAct().id}]); if (r) toast(r.resultados[0].length + " spaces created (class BIM-recintos): name them in Object Info › Space Name", 4500); }
  function estudio(on) { const s = sel(); if (!s.length) { toast("Select objects"); return; } aplica([{op: "set_study", ids: s.map(o => o.id), on}]); }

  /* ---- comprobaciones (panel con el número arriba a la derecha) */
  let tChk = null, ultimas = [];
  function programaChecks() { clearTimeout(tChk); tChk = setTimeout(corre, 700); }
  function corre() {
    if (!D) return;
    try { ultimas = Ops.comprobar(D); } catch (e) { console.error(e); ultimas = []; }
    const b = $("bChecks"); if (!b) return;
    const ne = ultimas.filter(x => x.nivel === "error").length, na = ultimas.length - ne;
    b.textContent = ultimas.length ? (ne ? ne + " ✕ " : "") + (na ? na + " ⚠" : "") : "✓"; b.classList.toggle("hay", !!ne); b.classList.toggle("avisos", !ne && !!na);
    b.title = ultimas.length ? ultimas.length + " checks to review" : "Checks: nothing to review";
    if (!$("panelChecks").hidden) pintaPanel();
  }
  function pintaPanel() {
    const el = $("panelChecks");
    const nombre = x => x.capa ? "Layer «" + ((D.capas.find(c => c.id === x.capa) || {}).n || "") + "»" : "Sheet «" + ((D.hojas.find(h => h.id === x.hoja) || {}).n || "") + "»";
    el.innerHTML = '<div class="cab"><b>Checks</b><button class="btn mini" id="bCierraChk">×</button></div>' +
      (ultimas.length ? ultimas.map((x, i) => '<div class="chk ' + x.nivel + '" data-i="' + i + '"><span>' + (x.nivel === "error" ? "✕" : "⚠") + '</span><div>' + esc(x.txt) + '<small>' + esc(nombre(x)) + '</small></div></div>').join("") : '<p class="gris">Nothing to review.</p>') +
      '<p class="nota">Widths and clearances are rough guides (doors ' + (Object.assign({}, Ops.AJ, D.comprobar || {})).puertaMin + ' mm, passages ' + (Object.assign({}, Ops.AJ, D.comprobar || {})).pasoMin + ' mm); they do not check the building code. Study objects are left out. <a href="#" id="aAjChk">Settings…</a></p>';
    $("bCierraChk").onclick = () => { el.hidden = true; };
    $("aAjChk").onclick = ev => { ev.preventDefault(); ajustes(); };
    el.querySelectorAll(".chk").forEach(d => d.onclick = () => ir(ultimas[+d.dataset.i]));
  }
  function abrePanel() { const el = $("panelChecks"); if (!el.hidden) { el.hidden = true; return; } corre(); el.hidden = false; pintaPanel(); }
  function ir(x) {
    if (x.capa) irVista(x.capa); else if (x.hoja) irVista(x.hoja);
    const ids = x.ids || [];
    selec.clear(); recorreTodo(o => { if (ids.includes(o.id)) selec.add(o); });
    if (x.hoja) { const h = hojaAct(); for (const v of h.viewports || []) if (ids.includes(v.id)) selec.add(v); }
    escalaPintado = escalaAct(); let c = null;
    for (const o of selec) { const b = o.recorte ? cajaPts(geoVP(o).marco) : cajaObj(o); if (isFinite(b[0])) c = c ? [Math.min(c[0], b[0]), Math.min(c[1], b[1]), Math.max(c[2], b[2]), Math.max(c[3], b[3])] : b; }
    if (x.p) c = c ? [Math.min(c[0], x.p[0]), Math.min(c[1], x.p[1]), Math.max(c[2], x.p[0]), Math.max(c[3], x.p[1])] : [x.p[0] - 500, x.p[1] - 500, x.p[0] + 500, x.p[1] + 500];
    if (c) { const w = Math.max(c[2] - c[0], 200), hh = Math.max(c[3] - c[1], 200); cx = (c[0] + c[2]) / 2; cy = (c[1] + c[3]) / 2; z = Math.min(W / w, H / hh) * 0.4; }
    pintaPaletas(); pedir();
  }
  async function ajustes() {
    const aj = Object.assign({}, Ops.AJ, D.comprobar || {}), off = new Set(aj.apagadas || []);
    const REG = [["anotacion-en-capa", "Text and dimensions on design layers"], ["cota-pt", "Dimension text size"], ["grosor", "Line weights outside the ISO series"], ["duplicado", "Duplicated objects"], ["corredera-sin-sitio", "Sliding doors with no room for the leaf"], ["casi-cerrada", "Almost closed polylines"], ["muro-no-llega", "Walls that do not reach"], ["muro-solape", "Overlapping walls"], ["abertura-fuera", "Openings outside the wall"], ["abertura-solape", "Overlapping openings"], ["puerta-estrecha", "Narrow doors"], ["barrido-puerta", "Door swings blocked"], ["paso-estrecho", "Narrow passages"], ["escalera-altura", "Stairs that do not reach the next floor"], ["escalera-paso", "Stair steps and width"], ["espacio-sin-nombre", "Spaces without a name"], ["espacio-solape", "Overlapping spaces"], ["fuera-de-papel", "Off the paper"], ["vp-solape", "Overlapping viewports"], ["misma-posicion", "Same plan not in the same place on every sheet"]];
    const r = await dialogo("Check Settings", '<label>Minimum door width (mm)<input name="pm" value="' + aj.puertaMin + '" inputmode="numeric"></label><label>Minimum passage (mm)<input name="pp" value="' + aj.pasoMin + '" inputmode="numeric"></label><label>Maximum dimension text (pt)<input name="cp" value="' + aj.cotaPtMax + '" inputmode="decimal"></label><div class="grupoDlg"><b>Checks</b>' + REG.map(([k, t]) => '<label><input type="checkbox" name="r_' + k + '"' + (off.has(k) ? "" : " checked") + '> ' + t + '</label>').join("") + '</div>', [["Cancel", null], ["OK", 1]]);
    if (!r) return; marca();
    D.comprobar = {puertaMin: pnum(r.f.pm) || aj.puertaMin, pasoMin: pnum(r.f.pp) || aj.pasoMin, cotaPtMax: pnum(r.f.cp) || aj.cotaPtMax, apagadas: REG.map(x => x[0]).filter(k => !r.f["r_" + k])};
    cambiado(); corre();
  }

  /* ---- importar PDF vectorial (el DWG y el DXF, en importa.js): a una capa nueva de fondo, bloqueada y por capas */
  function aCapaFondo(objs, nombre) {
    const capas = {}; for (const o of objs) { (capas[o._capa] = capas[o._capa] || []).push(o); delete o._capa; }
    const grupos = Object.entries(capas).map(([n, l]) => ({id: nid(), t: "grupo", clase: "None", nombre: n, bloq: true, objetos: l}));
    marca(); const c = {id: nid(), n: nombre, escala: capaAct().escala, vis: 0, fondo: true, objetos: grupos};
    D.capas.push(c); cambiado();
    toast("«" + nombre + "»: " + objs.length + " objects in " + grupos.length + " groups (one per layer), locked. Draw on another layer on top of it (View › Layer Options › Gray/Snap Others)", 6000);
    return c;
  }
  async function importaPdfVector() {
    const i = document.createElement("input"); i.type = "file"; i.accept = ".pdf";
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      const r = await dialogo("Import PDF as Vectors", '<label>Page<input name="pg" value="1" inputmode="numeric"></label><label>Scale of the drawing in the PDF 1:<input name="esc" value="' + escalaAct() + '" inputmode="numeric"></label><p style="font-size:11px">The lines and curves of the page become objects in mm (the scale is the one printed on the PDF). Text is kept as text.</p>', [["Cancel", null], ["Import", 1]]);
      if (!r) return;
      try {
        toast("Reading the PDF…", 15000);
        const lib = await pdfLib(), doc = await lib.getDocument({data: new Uint8Array(await f.arrayBuffer())}).promise, page = await doc.getPage(Math.max(1, Math.min(doc.numPages, +r.f.pg || 1)));
        const k = 25.4 / 72 * (pnum(r.f.esc) || 1), vp = page.getViewport({scale: 1}), ol = await page.getOperatorList(), O = lib.OPS, objs = [];
        let ctm = [1, 0, 0, 1, 0, 0]; const pila = [], mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
        const Pt = (x, y) => { const q = mAp(ctm, [x, y]); return [r3(q[0] * k), r3(q[1] * k)]; };
        for (let j = 0; j < ol.fnArray.length; j++) {
          const fn = ol.fnArray[j], a = ol.argsArray[j];
          if (fn === O.save) pila.push(ctm.slice()); else if (fn === O.restore) ctm = pila.pop() || ctm; else if (fn === O.transform) ctm = mul(ctm, a);
          else if (fn === O.constructPath) {
            const ops = a[0], co = a[1]; let c = 0, cur = null;
            const cierra = () => { if (cur && cur.v.length >= 2) objs.push(cur); cur = null; };
            for (const op of ops) {
              if (op === O.moveTo) { cierra(); cur = {id: nid(), t: "polilinea", clase: "l-0.05", cerrada: false, v: [Pt(co[c], co[c + 1])]}; c += 2; }
              else if (op === O.lineTo) { if (!cur) cur = {id: nid(), t: "polilinea", clase: "l-0.05", cerrada: false, v: []}; cur.v.push(Pt(co[c], co[c + 1])); c += 2; }
              else if (op === O.curveTo || op === O.curveTo2 || op === O.curveTo3) { const n = op === O.curveTo ? 6 : 4; if (cur) { const p0 = cur.v[cur.v.length - 1], pts_ = []; for (let q = 0; q < n; q += 2) pts_.push(Pt(co[c + q], co[c + q + 1])); const b = op === O.curveTo ? [p0, pts_[0], pts_[1], pts_[2]] : op === O.curveTo2 ? [p0, p0, pts_[0], pts_[1]] : [p0, pts_[0], pts_[1], pts_[1]]; ptsBez(b, 8).slice(1).forEach(q => cur.v.push([r3(q[0]), r3(q[1])])); } c += n; }
              else if (op === O.rectangle) { cierra(); const x = co[c], y = co[c + 1], w = co[c + 2], h = co[c + 3]; objs.push({id: nid(), t: "polilinea", clase: "l-0.05", cerrada: true, v: [Pt(x, y), Pt(x + w, y), Pt(x + w, y + h), Pt(x, y + h)]}); c += 4; }
              else if (op === O.closePath) { if (cur) { cur.cerrada = true; if (cur.v.length > 2 && dist(cur.v[0], cur.v[cur.v.length - 1]) < 1e-6) cur.v.pop(); } cierra(); }
            }
            cierra();
          }
        }
        const tc = await page.getTextContent();
        for (const it of tc.items) { if (!it.str || !it.str.trim()) continue; const t = it.transform, q = [r3(t[4] * k), r3(t[5] * k)], pt = Math.hypot(t[2], t[3]) * (pnum(r.f.esc) || 1) / escalaAct(); objs.push({id: nid(), t: "texto", clase: "l-text", p: q, txt: it.str, pt: r3(Math.max(2, pt)), en_modelo: true, giro: r3(grad(Math.atan2(t[1], t[0])))}); }
        // quita duplicados exactos (los PDF repiten trazos de relleno y contorno)
        const vistos = new Set(), lim = objs.filter(o => { const kk = JSON.stringify(o.v || [o.p, o.txt]); if (vistos.has(kk)) return false; vistos.add(kk); return true; });
        if (!lim.length) { toast("No vector lines on that page (is it a scan? then use Import Image/PDF as Underlay)", 5000); return; }
        for (const o of lim) o._capa = o.t === "texto" ? "texts" : "lines";
        aCapaFondo(lim, "Underlay · " + f.name.replace(/\.[^.]+$/, "") + " p" + (+r.f.pg || 1)); pintaTodo(); encuadrar(); void vp;
      } catch (e) { console.error(e); toast("Could not read the PDF: " + e.message, 5000); }
    };
    i.click();
  }

  setTimeout(() => { if ($("bChecks")) $("bChecks").onclick = abrePanel; }, 0);
  return {infoEsc, ataEsc, asasEsc, terminaEsc, HERRS, temporal, clic, modo, ataModo, ayudaDe, info, ataInfo, cambiaInfo, asas, murosDesdeDibujo: murosDesdeDibujo_, redibuja: redibuja_, espacios: espacios_, estudio, programaChecks, corre, abrePanel, ajustes, importaPdfVector, aplica};
})();
