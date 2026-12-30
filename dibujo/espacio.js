"use strict";
/* espacio.js · el espacio de trabajo del ordenador: la misma distribución, los mismos nombres y los mismos atajos que Vectorworks, para que quien
   aprenda aquí sepa moverse allí y al revés. Izquierda: Basic, Tool Sets y Attributes; arriba: View bar y Tool bar; derecha: Object Info y Navigation;
   reglas y barra de estado. En tableta y móvil no se toca nada (solo los atajos, si hay teclado). Los iconos son propios. */
const Espacio = (() => {
  const raiz = document.documentElement, el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h) e.innerHTML = h; return e; };
  let on = false, conjunto = opt.toolset || "shell", ult = null, sitio = null;

  /* ---- herramientas propias: Zoom, 2D Locus */
  HX.lupa = {clic(p, ev) { if (ev && ev.altKey) { z /= 2; [cx, cy] = [cx + (p[0] - cx) / 2, cy + (p[1] - cy) / 2]; pedir(); return; } pts.push(p); if (pts.length < 2) { ayuda(); return; } const [a, b] = pts.map(q => anot ? geoVP(anot.vp).S(q) : q); pts = []; tmp = null; const w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]); if (w * z < 5 && h * z < 5) z *= 2; else z = Math.min(W / Math.max(w, 1e-6), H / Math.max(h, 1e-6)) * 0.95; cx = (a[0] + b[0]) / 2; cy = (a[1] + b[1]) / 2; pedir(); }, tmp: p => pts.length ? [{t: "rect", clase: "l-dotted", a: pts[0], b: p}] : null, ayuda: () => pts.length ? "Opposite corner of the area to zoom in on" : "First corner of the area to zoom in on · Alt+click: zoom out"};
  HX.locus = {clic(p) { marca(); const o = añade(nuevoObj({t: "locus", p: [r3(p[0]), r3(p[1])]})); selec.clear(); selec.add(o); cambiado(); }, tmp: () => null, ayuda: () => "Click to place a 2D locus"};
  const nuevoTool = (tras, l) => { const i = HERR.findIndex(h => h[0] === tras); HERR.splice(i + 1, 0, ...l); };
  nuevoTool("pagina", [["lupa", "Zoom", '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L21 21M7.5 10h5M10 7.5v5"/>']]); nuevoTool("texto", [["locus", "2D Locus", '<path d="M12 5v14M5 12h14"/>']]);

  /* ---- qué hay en cada paleta y con qué atajo (los de Vectorworks 2025 en Mac) */
  const abre3 = h => () => en3D(h), ab = t => () => { opt.tipoAb = t; guardaOpt(); ponHerr("abertura"); basic(); };
  const ACC = {
    vuelo: ["Flyover", '<ellipse cx="12" cy="12" rx="9" ry="4"/><path d="M12 3v18M9 18l3 3 3-3"/>', () => { if (Tres.abierto()) Tres.cerrar(); else Tres.abrir(); }], simbolo: ["Symbol Insertion", '<rect x="4" y="4" width="16" height="16"/><path d="M8 16l4-8 4 8zM12 2v3M12 19v3"/>', () => gestorRecursos()],
    puerta: ["Door", '<path d="M3 20h4M17 20h4M7 20V8"/><path d="M7 8a12 12 0 0110 12" stroke-dasharray="2 2"/>', ab("puerta")], ventana: ["Window", '<rect x="3" y="9" width="18" height="6"/><path d="M3 12h18"/>', ab("ventana")], hueco: ["Opening", '<path d="M3 9h5v6H3M21 9h-5v6h5"/><path d="M8 9h8M8 15h8" stroke-dasharray="1.5 1.5"/>', ab("hueco")],
    push: ["Push/Pull", '<path d="M4 13l7-3 7 3-7 3zM4 13v5l7 3 7-3v-5"/><path d="M11 10V2M8.5 4.5L11 2l2.5 2.5"/>', abre3("push")], puntos3: ["Reshape (3D)", '<path d="M3 16c4-10 14-10 18 0"/><path d="M3 16l5-11 8 0 5 11" stroke-dasharray="1.5 1.5"/><circle cx="8" cy="5" r="1.4"/><circle cx="16" cy="5" r="1.4"/>', abre3("puntos")],
    red3: ["Fillet Edge", '<path d="M4 20V11a7 7 0 017-7h9v16z"/><path d="M9 20v-8a3 3 0 013-3h8" stroke-width=".7"/>', abre3("redondeo")], cha3: ["Chamfer Edge", '<path d="M4 20V11l7-7h9v16z"/><path d="M9 20v-8l3-3h8" stroke-width=".7"/>', abre3("chaflan")], cascara: ["Shell Solid", '<path d="M4 7h16v13H4z"/><path d="M7 7v10h10V7"/>', () => Nurbs.dlgShell()],
    ncurva: ["NURBS Curve", '<path d="M3 18C7 2 13 22 21 6"/><circle cx="3" cy="18" r="1.3"/><circle cx="21" cy="6" r="1.3"/>', () => Nurbs.aCurvas()], loft: ["Loft Surface", '<ellipse cx="12" cy="5" rx="4" ry="1.6"/><ellipse cx="12" cy="19" rx="8" ry="2.4"/><path d="M8 5c0 6-4 8-4 14M16 5c0 6 4 8 4 14"/>', () => Nurbs.dlgLoft()], camino: ["Extrude Along Path", '<path d="M4 20c0-9 5-13 13-13"/><circle cx="19" cy="7" r="2.6"/><path d="M7.500 20c0-7 4-10 9.500-10" stroke-width=".7"/>', () => Nurbs.dlgCamino()], nsup: ["NURBS Surface", '<path d="M3 15c4-6 6 0 9-4s6-4 9-2M3 15l3 6c4-5 6 0 9-4s4-3 6-2V9M7.500 11.500l3 6M14 9l3 6.500"/>', () => Nurbs.dlgRejilla()],
  };
  const BASIC = ["sel", "mano", "vuelo", "lupa", "texto", "llamada", "locus", "simbolo", "linea", "rect", "rectr", "circulo", "ovalo", "arco", "polilinea", "poligono", "polreg", "cuentagotas", "similar", "reformar", "rotar", "espejo", "partir", "conectar", "recortar", "empalme", "chaflan", "desfase", "moverpts"];
  const SETS = {shell: ["Building Shell", ["muro", "puerta", "ventana", "hueco", "escalera", "espacio", "forjado", "pilar", "viga", "rampa", "barandilla", "cubierta", "eje"], '<path d="M4 20V9l8-5 8 5v11zM10 20v-6h4v6"/>'], site: ["Site Planning", ["terreno", "cotacurvas"], '<path d="M3 17c3-6 5-9 9-9s6 4 9 9"/><path d="M6.500 17c2-4 3.500-5.500 5.500-5.500s3.500 2 5.500 5.500"/><path d="M2 20h20"/>'], m3: ["3D Modeling", ["extrusion", "push", "puntos3", "red3", "cha3", "cascara", "ncurva", "nsup", "loft", "camino"], '<path d="M5 9l7-4 7 4v8l-7 4-7-4z"/><path d="M5 9l7 4 7-4M12 13v8"/>'], dims: ["Dims/Notes", ["cota", "cotaal", "cadena", "cotarad", "cotadiam", "cotaang", "llamada", "nivel", "pendiente", "ruptura", "detalle", "norte", "escalag", "eje", "medir"], '<path d="M4 8v10M20 8v10M4 14h16M3 15l2-2M19 15l2-2"/>']};
  const TECLAS = {sel: "X", mano: "H", vuelo: "⇧C", lupa: "C", texto: "1", llamada: "⌥1", locus: "0", simbolo: "⌥0", linea: "2", rect: "4", rectr: "⌥4", circulo: "6", ovalo: "⌥6", arco: "3", polilinea: "5", poligono: "8", polreg: "⌥⇧R", cuentagotas: "⇧E", reformar: "-", rotar: "⌥=", espejo: "=", partir: "L", conectar: "⌥L", recortar: "⌥⇧L", empalme: "7", chaflan: "⌥7", desfase: "⇧-", moverpts: "⇧M", muro: "9", puerta: "⌥⇧D", ventana: "⌥⇧W", push: "⇧R", cota: "N", cotaang: ".", cotarad: ","};
  const limpio = t => t.replace(/ \([^)]*\)$/, "").replace(/: .*/, "");
  const deH = k => ACC[k] ? {t: ACC[k][0], svg: ACC[k][1], f: ACC[k][2]} : (h => ({t: limpio(h[1]), svg: h[2], f: () => ponHerr(k)}))(HERR.find(h => h[0] === k));
  for (const h of HERR) h[1] = limpio(h[1]) + (TECLAS[h[0]] ? " (" + TECLAS[h[0]] + ")" : "") + (h[0] === "similar" ? ": selects everything like the object you click" : h[0] === "espacio" ? ": click inside a room closed by walls" : h[0] === "viewport" ? ": on a sheet layer" : "");
  const nombreHerr = () => herr === "abertura" ? {puerta: "Door", ventana: "Window", hueco: "Opening"}[opt.tipoAb || "puerta"] : herr === "recvp" ? "Crop" : herr === "corte" ? "Section Line" : (HERR.find(h => h[0] === herr) || [0, ""])[1].replace(/ \([^)]*\)|: .*/g, "");
  const activa = k => k === herr || herr === "abertura" && k === (opt.tipoAb || "puerta");
  const boton = k => { const d = deH(k); return '<button ' + (ACC[k] ? "" : 'data-h="' + k + '" ') + 'data-e="' + k + '" aria-pressed="' + activa(k) + '" title="' + esc(d.t + (TECLAS[k] ? " (" + TECLAS[k] + ")" : "") + (CREAR[k] ? " · double-click: Create Object…" : "")) + '"><svg viewBox="0 0 24 24">' + d.svg + '</svg></button>'; };
  function ataBotones(p) { p.querySelectorAll("[data-e]").forEach(b => { const k = b.dataset.e; b.onclick = () => { deH(k).f(); marcaH(); }; if (CREAR[k]) b.ondblclick = ev => { ev.preventDefault(); dlgCrear(k); }; if (k === "lupa") b.ondblclick = () => zoom(2); }); }
  /* la mano lleva dentro Move Page, como en Vectorworks: pulsación larga (o clic derecho) y se elige; queda a la vista la última usada */
  const enMano = () => opt.enMano === "pagina" ? "pagina" : "mano";
  function ataMano() {
    const b = $("basic").querySelector('[data-e="' + enMano() + '"]'); if (!b) return; b.classList.add("conMas"); b.title += " · hold down for Pan / Move Page"; let t = null, largo = false;
    const saca = () => {
      largo = true; const v = document.querySelector(".masH"); if (v) v.remove(); const m = el("div", "masH"), r = b.getBoundingClientRect(); m.style.left = r.left + "px"; m.style.top = r.bottom + 2 + "px";
      for (const k of ["mano", "pagina"]) { const d = deH(k), x = el("button", k === enMano() ? "on" : "", '<svg viewBox="0 0 24 24">' + d.svg + "</svg><span>" + esc(d.t) + "</span>"); x.onclick = () => { m.remove(); opt.enMano = k; guardaOpt(); ponHerr(k); basic(); }; m.appendChild(x); }
      document.body.appendChild(m); const fuera = ev => { if (m.contains(ev.target)) return; m.remove(); removeEventListener("pointerdown", fuera, true); }; setTimeout(() => addEventListener("pointerdown", fuera, true), 0);
    };
    const f = b.onclick; b.onclick = () => { if (largo) { largo = false; return; } f(); }; b.onpointerdown = ev => { largo = false; if (ev.button === 0) t = setTimeout(saca, 400); }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(t); b.oncontextmenu = ev => { ev.preventDefault(); saca(); largo = false; };
  }
  function marcaH() { if (on) document.querySelectorAll("#izq [data-e]").forEach(b => b.setAttribute("aria-pressed", activa(b.dataset.e))); }
  function basic() {
    $("basic").innerHTML = BASIC.map(k => boton(k === "mano" ? enMano() : k)).join(""); ataBotones($("basic")); ataMano(); const s = $("sets"); if (!s) return;
    s.innerHTML = '<div class="setsT">' + Object.entries(SETS).map(([k, [t, , svg]]) => '<button data-set="' + k + '" title="' + t + '" class="' + (k === conjunto ? "on" : "") + '"><svg viewBox="0 0 24 24">' + svg + '</svg></button>').join("") + '<span>' + SETS[conjunto][0] + '</span></div><div class="setsH">' + SETS[conjunto][1].map(boton).join("") + '</div>';
    s.querySelectorAll("[data-set]").forEach(b => b.onclick = () => { conjunto = opt.toolset = b.dataset.set; guardaOpt(); basic(); }); ataBotones(s);
  }

  /* ---- montar y desmontar: se mueven los mismos elementos de sitio */
  const PAL = [["basic", "Basic"], ["sets", "Tool Sets"], ["atr", "Attributes"], ["info", "Object Info"], ["nav", "Navigation"]], ocultas = () => opt.palFuera || (opt.palFuera = {});
  function monta() {
    on = true; sitio = []; const guarda = n => { sitio.push([n, n.parentNode, n.nextSibling]); return n; }, cuerpo = $("cuerpo");
    // izquierda
    const izq = el("div", "izq"); izq.id = "izq"; const caja = (k, n) => { const s = el("section", "palV " + k); s.appendChild(el("h4", "", n)); return s; };
    const pb = caja("basic_", "Basic"), ps = caja("sets_", "Tool Sets"), atr = guarda(document.querySelector("section.atr")); pb.dataset.pal = "basic"; ps.dataset.pal = "sets"; guarda($("basic")); pb.appendChild($("basic")); const sets = el("div"); sets.id = "sets"; ps.appendChild(sets); izq.append(pb, ps, atr); atr.dataset.pal = "atr"; cuerpo.prepend(izq);
    document.querySelector("section.info").dataset.pal = "info"; document.querySelector("section.nav").dataset.pal = "nav";
    // centro: pestaña del documento, reglas y dibujo
    const cen = el("div", "centro"); cen.id = "centro"; cen.innerHTML = '<div class="docTab"><b id="docN"></b></div><canvas class="regla rh" id="rH"></canvas><i class="regla esq"></i><canvas class="regla rv" id="rV"></canvas>'; guarda($("vista")); izq.after(cen); cen.appendChild($("vista"));
    // View bar
    const b = $("barra"), g = (t, ...n) => { const x = el("div", "gv"), c = el("div", "gvC"); c.append(...n); x.append(c, el("small", "", t)); return x; }, bt = (id, t, svg, f) => { const x = el("button", "btn ico", '<svg viewBox="0 0 24 24">' + svg + '</svg>'); x.id = id; x.title = t; x.onclick = f; return x; };
    const std = el("select"); std.id = "selStd"; std.title = "Current View"; std.innerHTML = VISTAS3D.map(v => "<option>" + v + "</option>").join(""); std.onchange = () => vistaEstandar(std.value);
    const lab = (t, s) => { const x = el("label"); x.append(el("span", "", t), s); return x; }, dos = el("div", "dosL"); guarda($("selClase")); guarda($("selCapa")); guarda($("snaps")); guarda($("bOrto")); dos.append(lab("Class", $("selClase")), lab("Layer", $("selCapa")));
    const zo = el("select"); zo.id = "selZoom"; zo.title = "Current Zoom"; zo.onchange = () => { z *= +zo.value / pct(); pedir(); }; const es = el("button", "btn"); es.id = "bEscala"; es.title = "Layer Scale"; es.onclick = () => vista.tipo === "capa" ? editaCapa(capaAct()) : anot ? 0 : editaHoja(hojaAct());
    const vb = el("div", "vbar"); vb.id = "vbar"; vb.append(g("View", bt("bVAnt", "Previous View", '<path d="M14 5l-8 7 8 7z"/>', () => pasa(-1)), bt("bVSig", "Next View", '<path d="M10 5l8 7-8 7z"/>', () => pasa(1)), std), g("Layers/Classes", dos), g("Snapping", $("snaps"), $("bOrto")),
      g("Zoom", zo, bt("bPag", "Fit to Page Area (⌘4)", '<path d="M6 3h12v18H6z"/><path d="M9 9V6h3M15 15v3h-3"/>', encuadraPagina), bt("bObj", "Fit to Objects (⌘6)", '<path d="M3 8V3h5M21 16v5h-5M16 3h5v5M8 21H3v-5"/><rect x="8" y="8" width="8" height="8"/>', aObjetos)), g("Scale", es), g("Page", bt("bPagS", "Page Setup…", '<path d="M5 3h9l5 5v13H5zM14 3v5h5"/><path d="M8 14h8M8 17h5" stroke-width=".7"/>', dlgPagina), bt("bPagE", "Export Page to PDF (⌘P)", '<path d="M5 3h9l5 5v3M14 3v5h5M5 3v18h6"/><path d="M16 12v8M13 17.5l3 3 3-3"/>', exportaPagina))); b.before(vb);
    // Tool bar: la barra que ya había, con los modos de la herramienta
    raiz.classList.add("vw"); const hn = el("b"); hn.id = "herrN"; $("ayuda").before(hn); const ht = el("b"); ht.id = "herrT"; b.prepend(ht); const pr = $("bProy"); guarda(pr);
    // menús en el mismo orden, con Window
    guarda(document.querySelector('.menu[data-m="texto"]')); document.querySelector('.menu[data-m="herramientas"]').after(document.querySelector('.menu[data-m="texto"]')); const mv = el("div", "menu", "Window"); mv.dataset.m = "ventana"; document.querySelector('.menu[data-m="texto"]').after(mv); ataMenu(mv);
    // pestaña Viewports en Navigation
    const tv = el("button", "", "Viewports"); tv.dataset.t = "vps"; document.querySelector(".nav .tabs").appendChild(tv); tv.onclick = () => ponNav("vps");
    document.querySelectorAll("section[data-pal]>h4").forEach(h => h.onclick = () => { const k = h.parentNode.dataset.pal; opt.palCerr = opt.palCerr || {}; opt.palCerr[k] = !opt.palCerr[k]; guardaOpt(); palas(); }); palas(); basic(); obs.observe($("v3d"), {attributes: true, attributeFilter: ["hidden"]});
  }
  function desmonta() {
    on = false; raiz.classList.remove("vw"); obs.disconnect(); if (navTab === "vps") navTab = "clases"; for (const [n, p, s] of sitio.reverse()) p.insertBefore(n, s && s.parentNode === p ? s : null); for (const id of ["izq", "centro", "vbar", "herrN", "herrT"]) if ($(id)) $(id).remove(); document.querySelectorAll('.menu[data-m="ventana"],.tabs [data-t="vps"]').forEach(x => x.remove()); document.querySelectorAll(".palF,.palC").forEach(x => x.classList.remove("palF", "palC")); document.querySelectorAll("section>h4").forEach(h => h.onclick = null); sitio = null;
  }
  function palas() { const f = ocultas(), c = opt.palCerr || {}; document.querySelectorAll("section[data-pal]").forEach(s => { s.classList.toggle("palF", !!f[s.dataset.pal]); s.classList.toggle("palC", !!c[s.dataset.pal]); }); const todas = l => l.every(k => f[k]); $("cuerpo").classList.toggle("sinI", todas(["basic", "sets", "atr"])); $("cuerpo").classList.toggle("sinD", todas(["info", "nav"])); $("centro").classList.toggle("sinR", !!opt.sinReglas); setTimeout(tam, 20); }
  function aplica(d) { if (d === "escritorio" && !palEncima()) { if (!on) { monta(); if (D) pintaPaletas(); setTimeout(tam, 20); } } else if (on) { desmonta(); pintaBasic(); if (D) pintaPaletas(); setTimeout(tam, 20); } }
  const obs = new MutationObserver(() => { const s = $("selStd"); if (s) s.value = $("v3d").hidden ? "Top/Plan" : $("selVista3d").value; marcaH(); });
  MENUS.ventana = () => { const f = ocultas(), hay = PAL.some(([k]) => !f[k]); return [["Palettes", null, "", false, PAL.map(([k, t]) => [(f[k] ? "   " : "✓ ") + t, () => { f[k] = !f[k]; guardaOpt(); palas(); }])], [hay ? "Hide All Palettes" : "Show All Palettes", () => { for (const [k] of PAL) f[k] = hay; guardaOpt(); palas(); }], "-", [(opt.sinReglas ? "   " : "✓ ") + "Rulers", () => { opt.sinReglas = !opt.sinReglas; guardaOpt(); palas(); }], "-", ["Quick Search…", busca, "F"]]; };

  /* ---- vista anterior y siguiente, zoom */
  let H1 = [], iH = -1, tH = 0, quieta = false; const foto = () => ({v: vista.tipo === "hoja" ? vista.id : vista.capa, cx, cy, z, d: D}), igualF = (a, b) => a && a.d === b.d && a.v === b.v && Math.abs(a.z / b.z - 1) < 1e-3 && Math.abs(a.cx - b.cx) * b.z < 2 && Math.abs(a.cy - b.cy) * b.z < 2;
  function apunta() { clearTimeout(tH); tH = setTimeout(() => { const f = foto(); if (quieta) { quieta = false; return; } if (igualF(H1[iH], f)) return; H1 = H1.filter(x => x.d === D).slice(0, iH + 1); H1.push(f); if (H1.length > 50) H1.shift(); iH = H1.length - 1; botonesV(); }, 350); }
  function botonesV() { if ($("bVAnt")) { $("bVAnt").disabled = iH < 1; $("bVSig").disabled = iH >= H1.length - 1; } }
  function pasa(d) { const f = H1[iH + d]; if (!f || f.d !== D) return; iH += d; if (Tres.abierto()) Tres.cerrar(); if (f.v !== (vista.tipo === "hoja" ? vista.id : vista.capa)) irVista(f.v); cx = f.cx; cy = f.cy; z = f.z; quieta = true; pedir(); botonesV(); }
  const pct = () => kVista() * 25.4 / 96 * 100;
  function aObjetos() { const l = [...selec].filter(o => !o.recorte); if (!l.length || anot) { encuadrar(); return; } escalaPintado = escalaAct(); const c = cajaPts(l.map(cajaObj).filter(b => isFinite(b[0])).flatMap(b => [[b[0], b[1]], [b[2], b[3]]])); if (!isFinite(c[0])) return; cx = (c[0] + c[2]) / 2; cy = (c[1] + c[3]) / 2; z = Math.min(W / Math.max(c[2] - c[0], 1e-3), H / Math.max(c[3] - c[1], 1e-3)) * 0.8; pedir(); }

  /* ---- reglas: metros en las capas de diseño, milímetros de papel en las hojas */
  function regla(c, hor) {
    const L = hor ? W : H, g = 18, x = c.getContext("2d"), an = hor ? L : g, al = hor ? g : L; if (c.width !== Math.round(an * dpr) || c.height !== Math.round(al * dpr)) { c.width = Math.round(an * dpr); c.height = Math.round(al * dpr); c.style.width = an + "px"; c.style.height = al + "px"; } x.setTransform(dpr, 0, 0, dpr, 0, 0); const os = raiz.classList.contains("oscuro"), tinta = os ? "#c8c8c8" : "#000"; x.clearRect(0, 0, an, al); x.strokeStyle = tinta; x.fillStyle = tinta; x.lineWidth = 0.5; x.font = "9px Helvetica,Arial";
    const hoja = vista.tipo === "hoja", paso = [1, 2, 5].flatMap(k => [1e-1, 1, 10, 100, 1e3, 1e4, 1e5, 1e6].map(e => k * e)).sort((a, b) => a - b).find(p => p * z >= 60) || 1e6, sub = paso / 10, v0 = hor ? cx - W / 2 / z : cy - H / 2 / z, v1 = hor ? cx + W / 2 / z : cy + H / 2 / z, u = hoja ? 1 : 1000, dec = Math.max(0, -Math.floor(Math.log10(paso / u) + 1e-9)); x.beginPath();
    for (let i = Math.ceil(v0 / sub); i * sub <= v1; i++) { const v = i * sub, p = hor ? W / 2 + (v - cx) * z : H / 2 - (v - cy) * z, m = i % 10 === 0, t = m ? g : i % 5 === 0 ? 7 : 4; if (hor) { x.moveTo(p, g); x.lineTo(p, g - t); } else { x.moveTo(g, p); x.lineTo(g - t, p); } if (m) { const s = (v / u).toFixed(dec).replace(".", ","); if (hor) x.fillText(s, p + 3, 8); else { x.save(); x.translate(8, p - 3); x.rotate(-Math.PI / 2); x.fillText(s, 0, 0); x.restore(); } } } x.stroke();
    if (cursorUlt) { const p = cursorUlt[hor ? 0 : 1]; x.strokeStyle = x.fillStyle = "rgb(0,64,255)"; x.lineWidth = 1; x.beginPath(); if (hor) { x.moveTo(p, 0); x.lineTo(p, g); } else { x.moveTo(0, p); x.lineTo(g, p); } x.stroke(); }
  }
  function reglas() { if (on && D && !opt.sinReglas && $("rH")) { regla($("rH"), true); regla($("rV"), false); } }
  function trasDibujar() {
    if (!on || !D) return; reglas(); apunta(); const p = Math.round(pct()), s = $("selZoom"); if (s && +s.dataset.p !== p) { s.dataset.p = p; s.innerHTML = [...new Set([p, 10, 25, 50, 100, 200, 400, 800, 1600])].sort((a, b) => a - b).map(x => '<option value="' + x + '"' + (x === p ? " selected" : "") + ">" + x + "%</option>").join(""); }
    const e = vista.tipo === "capa" ? "1:" + String(capaAct().escala).replace(".", ",") : anot ? "1:" + anot.vp.escala : "1:1"; if ($("bEscala").textContent !== e) $("bEscala").textContent = e; const n = nombreHerr() + " Tool"; if ($("herrN").textContent !== n) { $("herrN").textContent = n; $("herrT").textContent = nombreHerr(); marcaH(); } const dn = Archivo.titulo() + (vista.tipo === "hoja" ? " · " + (hojaAct() || {}).n : ""); if ($("docN").textContent !== dn) $("docN").textContent = dn; $("selStd").disabled = vista.tipo === "hoja";
  }
  let tR = 0; $("cv").addEventListener("pointermove", () => { if (on && !tR) tR = requestAnimationFrame(() => { tR = 0; reglas(); }); });

  /* ---- barra de vista: en Layer están las capas de diseño y las de hoja; Navigation › Viewports */
  function capas() { const o = (v, t, s) => '<option value="' + esc(v) + '"' + (s ? " selected" : "") + ">" + esc(t) + "</option>", h = vista.tipo === "hoja"; $("selCapa").disabled = false; $("selCapa").innerHTML = '<optgroup label="Design Layers">' + D.capas.map(c => o(c.id, c.n, !h && c === capaAct())).join("") + "</optgroup>" + (D.hojas.length ? '<optgroup label="Sheet Layers">' + D.hojas.map(x => o(x.id, x.n + (x.titulo ? " · " + x.titulo : ""), h && vista.id === x.id)).join("") + "</optgroup>" : ""); }
  function ponNav(t) { navTab = t; document.querySelectorAll(".nav .tabs button").forEach(x => x.classList.toggle("on", x.dataset.t === t)); pintaNav(); }
  function navVps(p) { const l = D.hojas.flatMap(h => (h.viewports || []).map(v => [h, v])); p.innerHTML = l.length ? l.map(([h, v], i) => '<div class="f' + (selec.has(v) ? " act" : "") + '" data-v="' + i + '"><span class="n">' + esc(v.n || "Viewport") + '</span><span class="esc">' + esc(h.n) + " · 1:" + v.escala + "</span></div>").join("") : '<div class="gris">No viewports yet: View › Create Viewport…</div>'; p.querySelectorAll("[data-v]").forEach(e => e.onclick = () => { const [h, v] = l[+e.dataset.v]; if (vista.id !== h.id || vista.tipo !== "hoja") irVista(h.id); selec.clear(); selec.add(v); pintaPaletas(); pedir(); }); }

  /* ---- Quick Search (F): todas las órdenes y herramientas por su nombre */
  function busca() {
    if ($("qs")) return; const T = []; for (const k of new Set(BASIC.concat(...Object.values(SETS).map(s => s[1])))) T.push([deH(k).t, "Tool", TECLAS[k] || "", deH(k).f]); const NM = {archivo: "File", edicion: "Edit", vista: "View", modificar: "Modify", modelo: "Model", aec: "AEC", herramientas: "Tools", texto: "Text", ventana: "Window"};
    const r = (l, c) => { for (const it of l) if (it !== "-") { const n = it[0].replace(/^[✓\s]+/, ""); if (it[4]) r(typeof it[4] === "function" ? it[4]() : it[4], c + " › " + n); else if (it[1] && !it[3]) T.push([n, c, it[2] || "", it[1]]); } }; for (const k in NM) if (MENUS[k]) r(MENUS[k](), NM[k]);
    const q = el("div", "qs", '<input placeholder="Search for tools and commands" autocomplete="off"><div></div>'); q.id = "qs"; document.body.appendChild(q); const i = q.querySelector("input"), L = q.querySelector("div"); let l = [], a = 0; const cierra = () => { document.removeEventListener("pointerdown", fuera, true); q.remove(); }, fuera = e => { if (!q.contains(e.target)) cierra(); }, ve = k => { const x = l[k]; cierra(); if (x) { ult = x[3]; x[3](); } };
    const pinta = () => { const s = i.value.trim().toLowerCase(), v = s.split(/\s+/); l = s ? T.filter(x => v.every(w => (x[0] + " " + x[1]).toLowerCase().includes(w))).sort((x, y) => y[0].toLowerCase().startsWith(s) - x[0].toLowerCase().startsWith(s)).slice(0, 12) : []; a = Math.min(a, Math.max(0, l.length - 1)); L.innerHTML = l.map((x, k) => '<div class="it' + (k === a ? " act" : "") + '" data-k="' + k + '"><span>' + esc(x[0]) + '</span><small>' + esc(x[1] + (x[2] ? " · " + x[2] : "")) + "</small></div>").join(""); L.querySelectorAll("[data-k]").forEach(d => d.onclick = () => ve(+d.dataset.k)); };
    i.oninput = () => { a = 0; pinta(); }; i.onkeydown = e => { e.stopPropagation(); if (e.key === "Escape") cierra(); else if (e.key === "Enter") ve(a); else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); a = Math.max(0, Math.min(l.length - 1, a + (e.key === "ArrowDown" ? 1 : -1))); pinta(); } }; setTimeout(() => { i.focus(); document.addEventListener("pointerdown", fuera, true); }, 0);
  }

  /* ---- teclado: los atajos de fábrica de Vectorworks. Con un dibujo empezado, los números van a la barra de datos */
  const NUMP = {0: "Top/Plan", 1: "Left Isometric", 2: "Front", 3: "Right Isometric", 4: "Left", 5: "Top", 6: "Right", 7: "Left Rear Isometric", 8: "Back", 9: "Right Rear Isometric"};
  const SOLA = {h: "mano", c: "lupa", 0: "locus", 1: "texto", 2: "linea", 3: "arco", 4: "rect", 5: "polilinea", 6: "circulo", 7: "empalme", 8: "poligono", 9: "muro", "-": "reformar", "=": "espejo", l: "partir", n: "cota", ".": "cotaang", ",": "cotarad", _: "desfase"}, CONALT = {Digit1: "llamada", Digit4: "rectr", Digit6: "ovalo", Digit7: "chaflan", Digit0: "simbolo", Equal: "rotar", KeyL: "conectar"}, ALTMAY = {KeyR: "polreg", KeyL: "recortar", KeyD: "puerta", KeyW: "ventana", Digit0: "rotar"}, CONMAY = {m: "moverpts", e: "cuentagotas", c: "vuelo", r: "push"}, MODOS = {u: 0, i: 1, o: 2, p: 3, "[": 4, "]": 5};
  const usa = (k, ev) => { ev.preventDefault(); deH(k).f(); marcaH(); return true; };
  function modo(i) { const g = $("modo").querySelectorAll(".mbs,.mbt"); if (!g[i]) return false; const b = [...g[i].querySelectorAll("button")], a = b.findIndex(x => x.getAttribute("aria-pressed") === "true"); if (b.length) b[(a + 1) % b.length].click(); return true; }
  function tecla(ev) {
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key, cmd = ev.metaKey || ev.ctrlKey, vista3 = v => { ev.preventDefault(); if (vista.tipo === "capa") vistaEstandar(v); return true; };
    if (cmd) {
      const c = ev.code, hecho = f => { ev.preventDefault(); f(); return true; };
      if (ev.altKey && ev.shiftKey && {KeyA: 1, KeyC: 1, KeyI: 1}[c]) return hecho(() => superficie({KeyA: "suma", KeyC: "resta", KeyI: "interseccion"}[c]));
      if (ev.altKey && c === "KeyM") return hecho(mover3D); if (ev.altKey && c === "KeyF") return hecho(() => enviar("adelante")); if (ev.altKey) return false; if (c === "KeyM") return hecho(dlgMover); if (k === "5") return vista3("Top/Plan"); if (k === "6") return hecho(aObjetos); if (k === "y") return hecho(rehacer);
      if (ev.shiftKey && c === "Comma") return hecho(() => pasa(-1)); if (ev.shiftKey && c === "Period") return hecho(() => pasa(1)); return false;
    }
    if (/^Numpad\d$/.test(ev.code)) return vista3(NUMP[ev.code.slice(6)]);
    if (ev.altKey && ev.shiftKey) return ALTMAY[ev.code] ? usa(ALTMAY[ev.code], ev) : false; if (ev.altKey) return CONALT[ev.code] ? usa(CONALT[ev.code], ev) : false; if (ev.shiftKey && CONMAY[k]) return usa(CONMAY[k], ev);
    if (ev.shiftKey && /^[a-z]$/.test(k)) return false; if (k in MODOS && modo(MODOS[k])) { ev.preventDefault(); return true; } if (k === "f") { ev.preventDefault(); busca(); return true; } if (k === "r") { if (ult) { ev.preventDefault(); ult(); } return true; } return SOLA[k] ? usa(SOLA[k], ev) : false;
  }
  return {aplica, basic, capas, navVps, trasDibujar, tecla, busca, get on() { return on; }, set ult(f) { ult = f; }, TECLAS};
})();
aplicaDisp();
