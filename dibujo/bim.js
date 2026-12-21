"use strict";
/* bim.js · interfaz de muros, puertas, ventanas y espacios; panel de comprobaciones; importar DXF y PDF vectorial como plano
   de fondo; y fusión de los cambios de Claude (registro de operaciones). Lo que cambia el dibujo pasa por Ops (ops.js),
   la misma lista de operaciones que usa Claude. */
const BIM = (() => {
  const HERRS = ["muro", "abertura", "espacio"];
  const tipoAb = () => opt.tipoAb || "puerta";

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
    for (const w of murosEdit()) { if (w.bloq) continue; const r = rectMuro(w), d = dentro(p, r) ? 0 : Math.min(...[0, 1, 2, 3].map(i => distSeg(p, r[i], r[(i + 1) % 4]))); if (d <= md) { md = d; mejor = w; } }
    return mejor;
  }
  function abDesde(w, p, alt) {
    const t = tipoAb(), d = MURO[t], pr = proyEje(w, p), {n} = ejeMuro(w), lado = (p[0] - w.a[0]) * n[0] + (p[1] - w.a[1]) * n[1] >= 0 ? 1 : -1;
    const an = opt["ancho_" + t] || d.ancho, L = ejeMuro(w).L, pos = Math.max(an / 2, Math.min(L - an / 2, pr.t));
    const ab = {type: {puerta: "door", ventana: "window", hueco: "opening"}[t], position: r3(pos), width: an, height: opt["alto_" + t] || d.alto};
    if (t === "ventana") ab.sill = opt.antepecho !== undefined ? opt.antepecho : d.antepecho;
    if (t === "puerta") { ab.opens = lado; ab.hinge = alt ? "b" : "a"; ab.leaves = opt.hojas === 2 ? 2 : 1; }
    return ab;
  }
  const opMuro = () => ({thickness: opt.espesorMuro || MURO.e, align: {centro: "center", izq: "left", der: "right"}[opt.alinMuro || "centro"], height: opt.altMuro || undefined, class: $("selClase").value || "l-0.13"});

  /* ---- herramientas */
  function temporal(p) {
    if (herr === "muro") { if (!pts.length) return null; const u = pts[pts.length - 1]; if (dist(u, p) < 1) return null; const o = Object.assign({t: "muro", id: "_tmp", a: u, b: p, e: opMuro().thickness, alin: opt.alinMuro || "centro", clase: opMuro().class, aberturas: []}); const b = defClase(o.clase); if (!b.relleno && BIB.tramas && BIB.tramas["arv-fab2"]) o.relleno = {trama: "arv-fab2"}; return [o]; }
    if (herr === "abertura") {
      const w = muroEn(p); if (!w) return null;
      const c = clon(w), ab = abDesde(w, p, altPulsado); c.id = "_tmp";
      const t = {door: "puerta", window: "ventana", opening: "hueco"}[ab.type];
      c.aberturas = [{id: "_tmpab", tipo: t, pos: ab.position, ancho: ab.width, alto: ab.height, antepecho: ab.sill, abre: ab.opens, bisagra: ab.hinge, hojas: ab.leaves}];
      return simbolosAbertura(c, c.aberturas[0]).concat([{t: "polilinea", cerrada: true, clase: "l-0.05", v: rectAbertura(c, c.aberturas[0])}]);
    }
    return null;
  }
  let altPulsado = false;
  addEventListener("keydown", ev => { if (ev.key === "Alt") { altPulsado = true; if (herr === "abertura") actualizaTmp(); } });
  addEventListener("keyup", ev => { if (ev.key === "Alt") { altPulsado = false; if (herr === "abertura") actualizaTmp(); } });
  function clic(p, ev) {
    if (vista.tipo !== "capa" || anot) { toast("Walls, doors and spaces go on a design layer"); return; }
    if (herr === "muro") {
      const cierra = pts.length >= 2 && dist(p, pts[0]) <= 3 / escPx(); const q = cierra ? pts[0] : [p[0], p[1]];
      if (pts.length && dist(pts[pts.length - 1], q) > 1) {
        const r = aplica([Object.assign({op: "add_wall", layer: capaAct().id, a: pts[pts.length - 1], b: q}, opMuro())], []);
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
    if (herr === "espacio") {
      const r = aplica([{op: "spaces_from_walls", layer: capaAct().id, point: p}]);
      if (r && r.resultados[0].length) { selec.clear(); recorreTodo(o => { if (r.resultados[0].includes(o.id)) selec.add(o); }); pintaPaletas(); pedir(); }
      else if (r) toast("No room enclosed by walls here (or it already has a space)");
    }
  }
  function modo(h) {
    if (h === "muro") return 'Thickness <input id="bEsp" value="' + nfmt(opt.espesorMuro || MURO.e) + '"> <select id="bAlin" title="Control line">' + [["centro", "Center"], ["izq", "Left"], ["der", "Right"]].map(([k, t]) => '<option value="' + k + '"' + ((opt.alinMuro || "centro") === k ? " selected" : "") + '>' + t + '</option>').join("") + '</select> Height <input id="bAlt" value="' + (opt.altMuro ? nfmt(opt.altMuro) : "") + '" placeholder="layer">';
    if (h === "abertura") {
      const t = tipoAb(), d = MURO[t];
      return '<span class="mbs">' + [["puerta", "Door", '<path d="M5 20V4h3v16"/><path d="M8 4a12 12 0 0112 12" stroke-dasharray="2 2"/>'], ["ventana", "Window", '<rect x="3" y="9" width="18" height="6"/><path d="M3 12h18"/>'], ["hueco", "Opening", '<path d="M3 9h5v6H3M21 9h-5v6h5"/><path d="M8 9h8M8 15h8" stroke-dasharray="1.5 1.5"/>']].map(([k, tt, svg]) => '<button class="mb" data-ab="' + k + '" title="' + tt + '" aria-pressed="' + (t === k) + '"><svg viewBox="0 0 24 24">' + svg + '</svg></button>').join("") + '</span>' +
        ' Width <input id="bAn" value="' + nfmt(opt["ancho_" + t] || d.ancho) + '"> Height <input id="bAl" value="' + nfmt(opt["alto_" + t] || d.alto) + '">' + (t === "ventana" ? ' Sill <input id="bAnt" value="' + nfmt(opt.antepecho !== undefined ? opt.antepecho : d.antepecho) + '">' : "") + (t === "puerta" ? ' <select id="bHojas"><option value="1">1 leaf</option><option value="2"' + (opt.hojas === 2 ? " selected" : "") + '>2 leaves</option></select>' : "");
    }
    return null;
  }
  function ataModo(m) {
    const num_ = (id, k, vacio) => { const i = m.querySelector("#" + id); if (i) i.onchange = () => { const v = pnum(i.value); if (vacio && i.value.trim() === "") delete opt[k]; else if (isFinite(v) && v >= 0) opt[k] = v; guardaOpt(); actualizaTmp(); }; };
    num_("bEsp", "espesorMuro"); num_("bAlt", "altMuro", true); num_("bAnt", "antepecho");
    const t = tipoAb(); num_("bAn", "ancho_" + t); num_("bAl", "alto_" + t);
    if (m.querySelector("#bAlin")) m.querySelector("#bAlin").onchange = ev => { opt.alinMuro = ev.target.value; guardaOpt(); };
    if (m.querySelector("#bHojas")) m.querySelector("#bHojas").onchange = ev => { opt.hojas = +ev.target.value; guardaOpt(); };
    m.querySelectorAll("[data-ab]").forEach(b => b.onclick = () => { opt.tipoAb = b.dataset.ab; guardaOpt(); pintaModo(); ayuda(); });
  }
  function ayudaDe(h) {
    if (h === "muro") return pts.length ? "Next corner (or type length, angle) · click the start point to close · double tap or Enter to finish" : "Start of the wall (the control line: Center, Left or Right)";
    if (h === "abertura") return "Click on a wall: " + {puerta: "door", ventana: "window", hueco: "opening"}[tipoAb()] + " centred there · the side of the cursor is where it opens · Alt: hinge on the other jamb";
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
    for (const ab of o.aberturas || []) {
      h += '<div class="abert" data-abid="' + ab.id + '"><div class="cab"><b>' + TAB[ab.tipo] + '</b> <button class="btn mini" data-abdel="' + ab.id + '" title="Delete">×</button></div>' +
        fila("Position · Width", [inpAb(ab, "position", ab.pos), inpAb(ab, "width", ab.ancho)]) +
        fila(ab.tipo === "ventana" ? "Height · Sill" : "Height", [inpAb(ab, "height", ab.alto)].concat(ab.tipo === "ventana" ? [inpAb(ab, "sill", ab.antepecho || 0)] : [])) +
        (ab.tipo === "puerta" ? fila("Hinge · Opens", ['<select data-abk="hinge" data-abid="' + ab.id + '"><option value="a"' + (ab.bisagra !== "b" ? " selected" : "") + '>Start side</option><option value="b"' + (ab.bisagra === "b" ? " selected" : "") + '>End side</option></select>', '<select data-abk="opens" data-abid="' + ab.id + '"><option value="1"' + (ab.abre !== -1 ? " selected" : "") + '>Left</option><option value="-1"' + (ab.abre === -1 ? " selected" : "") + '>Right</option></select>']) + fila("Leaves", ['<select data-abk="leaves" data-abid="' + ab.id + '"><option value="1">1</option><option value="2"' + (ab.hojas === 2 ? " selected" : "") + '>2</option></select>']) : "") + '</div>';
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
    p.querySelectorAll("[data-abk]").forEach(i => i.onchange = () => { const k = i.dataset.abk, v = ["hinge"].includes(k) ? i.value : pnum(i.value); if (k !== "hinge" && !isFinite(v)) { pintaInfo(); return; } if (!aplica([{op: "update_opening", wall: o.id, id: i.dataset.abid, set: {[k]: v}}], [o.id])) pintaInfo(); });
    p.querySelectorAll("[data-abdel]").forEach(b => b.onclick = () => aplica([{op: "delete_opening", wall: o.id, id: b.dataset.abdel}], [o.id]));
    p.querySelectorAll("[data-abnew]").forEach(b => b.onclick = () => { const t = b.dataset.abnew, tt = {door: "puerta", window: "ventana", opening: "hueco"}[t], L = dist(o.a, o.b), an = Math.min(MURO[tt].ancho, L - 10); if (an < 200) { toast("The wall is too short"); return; } aplica([{op: "add_opening", wall: o.id, type: t, position: L / 2, width: an}], [o.id]); });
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
    if (k === "malin") { marca(); o.alin = v; return true; }
    return null;
  }
  // tiradores: extremos y el centro de cada abertura (se desliza por el muro)
  function asas(o, A) {
    A.push({p: o.a, set: q => { o.a = q; }}, {p: o.b, set: q => { o.b = q; }});
    for (const ab of o.aberturas || []) { const {u} = ejeMuro(o); A.push({p: [o.a[0] + u[0] * ab.pos, o.a[1] + u[1] * ab.pos], set: q => { const t = proyEje(o, q).t, L = dist(o.a, o.b); ab.pos = r3(Math.max(ab.ancho / 2, Math.min(L - ab.ancho / 2, t))); }}); }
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
    const REG = [["anotacion-en-capa", "Text and dimensions on design layers"], ["cota-pt", "Dimension text size"], ["grosor", "Line weights outside the ISO series"], ["duplicado", "Duplicated objects"], ["casi-cerrada", "Almost closed polylines"], ["muro-no-llega", "Walls that do not reach"], ["muro-solape", "Overlapping walls"], ["abertura-fuera", "Openings outside the wall"], ["abertura-solape", "Overlapping openings"], ["puerta-estrecha", "Narrow doors"], ["barrido-puerta", "Door swings blocked"], ["paso-estrecho", "Narrow passages"], ["espacio-sin-nombre", "Spaces without a name"], ["espacio-solape", "Overlapping spaces"], ["fuera-de-papel", "Off the paper"], ["vp-solape", "Overlapping viewports"], ["misma-posicion", "Same plan not in the same place on every sheet"]];
    const r = await dialogo("Check Settings", '<label>Minimum door width (mm)<input name="pm" value="' + aj.puertaMin + '" inputmode="numeric"></label><label>Minimum passage (mm)<input name="pp" value="' + aj.pasoMin + '" inputmode="numeric"></label><label>Maximum dimension text (pt)<input name="cp" value="' + aj.cotaPtMax + '" inputmode="decimal"></label><div class="grupoDlg"><b>Checks</b>' + REG.map(([k, t]) => '<label><input type="checkbox" name="r_' + k + '"' + (off.has(k) ? "" : " checked") + '> ' + t + '</label>').join("") + '</div>', [["Cancel", null], ["OK", 1]]);
    if (!r) return; marca();
    D.comprobar = {puertaMin: pnum(r.f.pm) || aj.puertaMin, pasoMin: pnum(r.f.pp) || aj.pasoMin, cotaPtMax: pnum(r.f.cp) || aj.cotaPtMax, apagadas: REG.map(x => x[0]).filter(k => !r.f["r_" + k])};
    cambiado(); corre();
  }

  /* ---- importar DXF (y DWG/JWW convertidos a DXF) y PDF vectorial: a una capa nueva de fondo, bloqueada y por capas */
  function leeDxf(txt) {
    const L = txt.split(/\r?\n/), pares = []; for (let i = 0; i + 1 < L.length; i += 2) pares.push([parseInt(L[i].trim(), 10), L[i + 1]]);
    let i = 0, uni = 4; const bloques = {}, ents = [];
    const ent = () => { const e = {tipo: pares[i][1].trim(), g: []}; i++; while (i < pares.length && pares[i][0] !== 0) { e.g.push(pares[i]); i++; } return e; };
    while (i < pares.length) {
      const [c, v] = pares[i];
      if (c === 9 && v.trim() === "$INSUNITS") { uni = parseInt(pares[i + 1][1], 10) || 4; i += 2; continue; }
      if (c === 0 && v.trim() === "SECTION") {
        const nom = pares[i + 1][1].trim(); i += 2;
        if (nom === "BLOCKS") { let b = null; while (i < pares.length && !(pares[i][0] === 0 && pares[i][1].trim() === "ENDSEC")) { if (pares[i][0] === 0 && pares[i][1].trim() === "BLOCK") { const e = ent(); b = {nombre: (e.g.find(x => x[0] === 2) || [0, ""])[1].trim(), base: [+((e.g.find(x => x[0] === 10) || [0, 0])[1]), +((e.g.find(x => x[0] === 20) || [0, 0])[1])], ents: []}; bloques[b.nombre] = b; continue; } if (pares[i][0] === 0 && pares[i][1].trim() === "ENDBLK") { b = null; ent(); continue; } if (pares[i][0] === 0) { const e = ent(); if (b) b.ents.push(e); continue; } i++; } continue; }
        if (nom === "ENTITIES") { while (i < pares.length && !(pares[i][0] === 0 && pares[i][1].trim() === "ENDSEC")) { if (pares[i][0] === 0) ents.push(ent()); else i++; } continue; }
        continue;
      }
      i++;
    }
    const f = {1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100}[uni] || 1;
    return {ents, bloques, f};
  }
  function dxfAObjetos(dxf) {
    const out = [], g1 = (e, c) => { const x = e.g.find(p => p[0] === c); return x ? x[1].trim() : null; }, gn = (e, c, d) => { const x = g1(e, c); return x === null ? d : +x; };
    const conv = (e, m, prof) => {
      const capa = g1(e, 8) || "0", P = (x, y) => { const q = mAp(m, [x, y]); return [r3(q[0] * dxf.f), r3(q[1] * dxf.f)]; }, push = o => { o.id = nid(); o.clase = "l-0.05"; o._capa = capa; out.push(o); };
      switch (e.tipo) {
        case "LINE": push({t: "linea", a: P(gn(e, 10, 0), gn(e, 20, 0)), b: P(gn(e, 11, 0), gn(e, 21, 0))}); break;
        case "CIRCLE": { const c = P(gn(e, 10, 0), gn(e, 20, 0)), r = gn(e, 40, 0) * dxf.f * Math.hypot(m[0], m[1]); push({t: "circulo", c, r: r3(r)}); break; }
        case "ARC": { const c = P(gn(e, 10, 0), gn(e, 20, 0)), r = gn(e, 40, 0) * dxf.f * Math.hypot(m[0], m[1]), rot = grad(Math.atan2(m[1], m[0])); let a0 = gn(e, 50, 0), a1 = gn(e, 51, 360); const esp = m[0] * m[3] - m[1] * m[2] < 0; if (esp) { const t = a0; a0 = 180 - a1; a1 = 180 - t; } push({t: "arco", c, r: r3(r), ini: ((a0 + rot) % 360 + 360) % 360, barrido: ((a1 - a0) % 360 + 360) % 360 || 360}); break; }
        case "LWPOLYLINE": {
          const v = [], cerr = (gn(e, 70, 0) & 1) === 1; let cur = null;
          for (const [c, val] of e.g) { if (c === 10) { cur = {x: +val, y: 0, b: 0}; v.push(cur); } else if (c === 20 && cur) cur.y = +val; else if (c === 42 && cur) cur.b = +val; }
          const vs_ = []; v.forEach((q, k) => { vs_.push(P(q.x, q.y)); const nx = v[(k + 1) % v.length]; if (q.b && (cerr || k < v.length - 1)) { const A = [q.x, q.y], B = [nx.x, nx.y], L = dist(A, B); if (L < 1e-9) return; const nn = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L], sc = (1 - q.b * q.b) / (2 * q.b), C = [(A[0] + B[0]) / 2 + nn[0] * L / 2 * sc, (A[1] + B[1]) / 2 + nn[1] * L / 2 * sc], r = dist(A, C), a0 = Math.atan2(A[1] - C[1], A[0] - C[0]), th = 4 * Math.atan(q.b), n = Math.max(4, Math.ceil(Math.abs(th) / 0.2)); for (let s_ = 1; s_ < n; s_++) { const g = a0 + th * s_ / n; vs_.push(P(C[0] + r * Math.cos(g), C[1] + r * Math.sin(g))); } } });
          if (vs_.length >= 2) push({t: "polilinea", cerrada: cerr, v: vs_}); break;
        }
        case "TEXT": case "MTEXT": { const t = (g1(e, 1) || "").replace(/\\P/g, "\n").replace(/\\[A-Za-z][^;]*;/g, "").replace(/[{}]/g, ""); if (t) push({t: "texto", p: P(gn(e, 10, 0), gn(e, 20, 0)), txt: t, pt: 6, en_modelo: true}); break; }
        case "INSERT": {
          if (prof > 6) break; const b = dxf.bloques[g1(e, 2)]; if (!b) break;
          const sx = gn(e, 41, 1), sy = gn(e, 42, 1), rot = gn(e, 50, 0), ix = gn(e, 10, 0), iy = gn(e, 20, 0);
          let mb = M.mover(-b.base[0], -b.base[1]); const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
          mb = mul(M.escalar([0, 0], sx, sy), mb); mb = mul(M.girar([0, 0], rot), mb); mb = mul(M.mover(ix, iy), mb);
          for (const x of b.ents) conv(x, mul(m, mb), prof + 1); break;
        }
        case "POLYLINE": break;
      }
    };
    // POLYLINE + VERTEX + SEQEND (DXF antiguo)
    const lista = []; for (let k = 0; k < dxf.ents.length; k++) { const e = dxf.ents[k]; if (e.tipo === "POLYLINE") { const vv = []; let j = k + 1; while (j < dxf.ents.length && dxf.ents[j].tipo === "VERTEX") { vv.push([10, dxf.ents[j].g.find(p => p[0] === 10)[1]], [20, dxf.ents[j].g.find(p => p[0] === 20)[1]], [42, (dxf.ents[j].g.find(p => p[0] === 42) || [0, "0"])[1]]); j++; } lista.push({tipo: "LWPOLYLINE", g: e.g.filter(p => p[0] === 8 || p[0] === 70).concat(vv)}); k = j; } else lista.push(e); }
    for (const e of lista) conv(e, [1, 0, 0, 1, 0, 0], 0);
    return out;
  }
  function aCapaFondo(objs, nombre) {
    const capas = {}; for (const o of objs) { (capas[o._capa] = capas[o._capa] || []).push(o); delete o._capa; }
    const grupos = Object.entries(capas).map(([n, l]) => ({id: nid(), t: "grupo", clase: "None", nombre: n, bloq: true, objetos: l}));
    marca(); const c = {id: nid(), n: nombre, escala: capaAct().escala, vis: 0, fondo: true, objetos: grupos};
    D.capas.push(c); cambiado();
    toast("«" + nombre + "»: " + objs.length + " objects in " + grupos.length + " groups (one per layer), locked. Draw on another layer on top of it (View › Layer Options › Gray/Snap Others)", 6000);
    return c;
  }
  function importaDxf() {
    const i = document.createElement("input"); i.type = "file"; i.accept = ".dxf,.dwg,.jww";
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      const ext = f.name.toLowerCase().split(".").pop();
      if (ext === "dwg") { toast("DWG cannot be read here: save it as DXF (AutoCAD «Save As» or ODA File Converter), or import it in Vectorworks", 6000); return; }
      if (ext === "jww") { toast("JWW cannot be read: in Jw_cad, File › Save as DXF", 6000); return; }
      try {
        const objs = dxfAObjetos(leeDxf(await f.text()));
        if (!objs.length) { toast("No lines found in the DXF"); return; }
        const c = aCapaFondo(objs, "Underlay · " + f.name.replace(/\.[^.]+$/, ""));
        vista = {tipo: "capa", capa: vista.capa}; pintaTodo(); encuadrar(); void c;
      } catch (e) { console.error(e); toast("Could not read the DXF: " + e.message); }
    };
    i.click();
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

  /* ---- cambios de Claude: el servidor guarda cada lote de operaciones con la versión a la que lleva el dibujo; si aquí hay
     cambios sin guardar, se aplican encima (en vez de guardar una copia) */
  async function fusiona(hasta) {
    let lotes; try { lotes = await Cuenta.rpc("dib_ops_desde", {p_id: docId, p_version: docVer}); } catch (e) { return false; }
    if (!lotes || !lotes.length) return false;
    lotes.sort((a, b) => a.version - b.version);
    let v = docVer; for (const l of lotes) { if (l.version !== v + 1) return false; v = l.version; }
    if (hasta && v < hasta) return false;
    let doc = D; const avisos = [];
    for (const l of lotes) { try { const r = Ops.aplicar(doc, l.ops); doc = r.doc; } catch (e) { avisos.push(e.message); return false; } }
    const ids = [...selec].map(o => o.id); D = doc; docVer = v; repara(); pilaGrupo = []; selec.clear(); recorreTodo(o => { if (ids.includes(o.id)) selec.add(o); });
    pintaTodo(); toast("Claude's changes merged with yours (v" + v + ")", 3500); programaChecks();
    return true;
  }

  setTimeout(() => { if ($("bChecks")) $("bChecks").onclick = abrePanel; }, 0);
  return {HERRS, temporal, clic, modo, ataModo, ayudaDe, info, ataInfo, cambiaInfo, asas, murosDesdeDibujo: murosDesdeDibujo_, redibuja: redibuja_, espacios: espacios_, estudio, programaChecks, corre, abrePanel, ajustes, importaDxf, importaPdfVector, fusiona, aplica, leeDxf, dxfAObjetos};
})();
