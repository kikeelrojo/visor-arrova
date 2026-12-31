"use strict";
/* app.js · interfaz de la app de dibujo arrova (menús, paletas, herramientas, guardado). Geometría y pintado en nucleo.js. */

/* ======================================================================== avisos y diálogos */
let toastT;
function toast(t, ms) { let el = document.querySelector(".toast"); if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); } el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, ms || 2600); }
function dialogo(titulo, html, botones, alAbrir) {
  return new Promise(ok => {
    const m = document.createElement("div"); m.className = "modal";
    m.innerHTML = '<div class="caja"><h2>' + esc(titulo) + '</h2><div class="c">' + html + '</div><div class="fila"></div></div>';
    const fila = m.querySelector(".fila");
    const cierra = val => { const f = {}; m.querySelectorAll("[name]").forEach(i => f[i.name] = i.type === "checkbox" || i.type === "radio" ? i.checked : i.value); m.remove(); ok(val === null ? null : {v: val, f}); };
    for (const [txt, val] of botones) { const b = document.createElement("button"); b.className = "btn"; b.textContent = txt; b.onclick = () => cierra(val); fila.appendChild(b); }
    m.addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target.tagName !== "TEXTAREA") { ev.preventDefault(); cierra(botones[botones.length - 1][1]); } if (ev.key === "Escape") cierra(null); });
    document.body.appendChild(m); if (alAbrir) alAbrir(m);
    const i = m.querySelector("input:not([type=checkbox]),select"); if (i) setTimeout(() => { i.focus(); if (i.select) i.select(); }, 30);
  });
}
const pideNum = async (titulo, campos) => { const r = await dialogo(titulo, campos.map(([n, et, v]) => '<label>' + esc(et) + '<input name="' + n + '" value="' + esc(v) + '" inputmode="decimal"></label>').join(""), [["Cancel", null], ["OK", 1]]); if (!r) return null; const out = {}; for (const [n] of campos) out[n] = parseFloat(String(r.f[n]).replace(",", ".")) || 0; return out; };

/* ======================================================================== cuenta (la misma del visor) */
const Cuenta = (() => {
  let cfg = null, ses = ls("visor.sesion");
  async function conf() { if (cfg) return cfg; const r = await fetch("../notas.json", {cache: "no-store"}); cfg = await r.json(); return cfg; }
  const correo = u => { u = String(u || "").trim().toLowerCase(); return u.includes("@") ? u : u.replace(/[^a-z0-9._-]/g, "") + "@usuarios.visor-arrova.app"; };
  async function pide(url, metodo, cuerpo, tk) {
    await conf();
    const h = {apikey: cfg.clave, "Content-Type": "application/json"}; if (tk) h.Authorization = "Bearer " + tk;
    const r = await fetch(cfg.url.replace(/\/$/, "") + url, {method: metodo, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined});
    const t = await r.text(); let j = null; try { j = t.trim() ? JSON.parse(t) : null; } catch (e) { /* */ }
    if (!r.ok) throw Object.assign(new Error((j && (j.msg || j.message || j.error_description)) || ("Error " + r.status)), {status: r.status});
    return j;
  }
  function guarda(j) { ses = j && j.access_token ? {a: j.access_token, r: j.refresh_token, e: Date.now() + (j.expires_in || 3600) * 1000} : null; ls("visor.sesion", ses); }
  let refP = null;
  async function token() {
    ses = ls("visor.sesion") || ses; if (!ses) return null;
    if (Date.now() < ses.e - 90000) return ses.a;
    if (!refP) refP = (async () => { try { guarda(await pide("/auth/v1/token?grant_type=refresh_token", "POST", {refresh_token: ses.r})); } catch (e) { if (e.status >= 400 && e.status < 500) guarda(null); } })().finally(() => refP = null);
    await refP; return ses ? ses.a : null;
  }
  const rpc = async (f, a) => pide("/rest/v1/rpc/" + f, "POST", a || {}, await token());
  async function entrar() {
    for (;;) {
      if (await token()) { try { const yo = await rpc("mi_usuario"); if (yo) { ls("dib.yo", yo); return yo; } } catch (e) { if (!e.status && ls("dib.yo")) return ls("dib.yo"); /* sin conexión: quien ya había entrado en este equipo */ } }
      const r = await dialogo("arrova · dibujo", '<input name="u" placeholder="User" autocapitalize="none"><input name="c" type="password" placeholder="Password"><p style="font-size:11px">Same account as the Visor.</p>', [["Log In", 1]]);
      try { guarda(await pide("/auth/v1/token?grant_type=password", "POST", {email: correo(r.f.u), password: r.f.c})); } catch (e) { toast("Wrong user or password"); }
    }
  }
  return {entrar, rpc};
})();

/* ======================================================================== estado */
let docId = null, docVer = 0, sucio = false;
let vista = {tipo: "capa", capa: null, id: null};     // capa (modelo) u hoja
let anot = null;                                       // {hoja, vp}: anotaciones de un viewport
let pilaGrupo = [];                                    // grupos en edición (Editar grupo)
let claseVis = ls("dib.clasesvis2") || {};             // 0 visible, 1 gris, 2 oculta
let navCol = ls("dib.navcol") || {};                   // grupos plegados en Navigation (por prefijo): "c:d" clases d-…, "k:d" capas d-…
/* lo que cada uno oculta o pone en gris en un viewport solo para sí, en su pantalla: {vp: {clases: {c: 0|1|2}, capas: {n: 0|1|2}}}. Es de cada persona:
   no se guarda en el dibujo, no le llega a nadie más, y el PDF no lo usa salvo que se pida */
let misVis = {}, misVisDe = undefined;
function cargaMisVis() { if (misVisDe === docId) return; const sin = misVisDe === null && docId ? misVis : null; misVisDe = docId; misVis = sin && Object.keys(sin).length ? sin : (docId && ls("dib.misvis." + docId)) || {}; MIVIS = misVis; if (sin) guardaMisVis(); }
function guardaMisVis() { for (const k of Object.keys(misVis)) { const v = misVis[k]; if (!Object.keys(v.clases || {}).length) delete v.clases; if (!Object.keys(v.capas || {}).length) delete v.capas; if (!Object.keys(v).length) delete misVis[k]; } if (docId) ls("dib.misvis." + docId, misVis); }
const sinMias = f => { const m = MIVIS; MIVIS = null; try { return f(); } finally { MIVIS = m; } };
/* nombres con prefijo («d-muros», «d-cotas»): se juntan bajo «d» y se pliegan de una vez, como las clases de Vectorworks */
const grupoDe = n => { const i = String(n).indexOf("-"); return i > 0 && i < String(n).length - 1 ? String(n).slice(0, i) : null; };
function conGrupos(lista, tipo, visDe, fila, seguidos) {
  const cu = {}; for (const n of lista) { const g = grupoDe(n); if (g) cu[g] = (cu[g] || 0) + 1; }
  const cab = (g, l) => { const v = l.map(visDe), ig = v.every(x => x === v[0]) ? v[0] : -1, p = !!navCol[tipo + ":" + g]; return '<div class="f grN" data-gr="' + esc(tipo + ":" + g) + '">' + VIS3(ig, "data-grv") + '<span class="n">' + (p ? "▸ " : "▾ ") + esc(g) + '</span><span class="esc">' + l.length + '</span></div>'; };
  const pon = (g, l) => cab(g, l) + (navCol[tipo + ":" + g] ? "" : '<div class="enGr">' + l.map(fila).join("") + '</div>'); let h = "";
  if (seguidos) { for (let i = 0; i < lista.length;) { const g = grupoDe(lista[i]); let j = i + 1; if (g) while (j < lista.length && grupoDe(lista[j]) === g) j++; const l = lista.slice(i, j); h += g && l.length > 1 ? pon(g, l) : l.map(fila).join(""); i = j; } return h; }
  const ya = new Set(); for (const n of lista) { const g = grupoDe(n); if (g && cu[g] > 1) { if (ya.has(g)) continue; ya.add(g); h += pon(g, lista.filter(x => grupoDe(x) === g)); } else h += fila(n); } return h;
}
// cabeceras de grupo: el nombre pliega; los círculos cambian todo el grupo. poner(nombres, vis), repinta()
function ataGrupos(p, nombres, poner, repinta) { p.querySelectorAll("[data-gr]").forEach(el => el.onclick = ev => { ev.stopPropagation(); const k = el.dataset.gr, v = ev.target.dataset.vis; if (v !== undefined) { poner(nombres().filter(n => k.slice(2) === grupoDe(n)), +v); return; } navCol[k] = !navCol[k]; ls("dib.navcol", navCol); repinta(); }); }
let defAtr = {};                                       // atributos para lo nuevo (paleta Atributos sin selección): vacío = por clase
const selec = new Set();
let portapapeles = null;
function docNuevo(nombre) { return {formato: "arrova-dibujo", version: 1, nombre: nombre || "Untitled", plantilla: "arrova-2025", papel: [841, 594], pagina: {papel: [420, 297], c: [0, 0]}, capas: [{id: nid(), n: "1.50 planos generales", escala: 50, vis: true, objetos: []}], hojas: [], clases: {}}; }
const capaAct = () => D.capas.find(c => c.id === vista.capa) || D.capas[0];
const hojaAct = () => vista.tipo === "hoja" ? D.hojas.find(h => h.id === vista.id) : null;
function escalaAct() { if (anot) return anot.vp.escala; if (vista.tipo === "hoja") return 1; return (capaAct() || {}).escala || 100; }
function listaBase() { if (anot) return (anot.vp.anotaciones = anot.vp.anotaciones || []); if (vista.tipo === "hoja") return (hojaAct().objetos = hojaAct().objetos || []); return capaAct().objetos; }
function listaEdit() { return pilaGrupo.length ? pilaGrupo[pilaGrupo.length - 1].objetos : listaBase(); }

/* ---- deshacer */
let hist = [], fut = [];
const sinImg = (k, v) => k === "imagenes" ? undefined : v;
// cada foto recuerda cuántas entradas de otros había: al deshacer se vuelven a poner encima, para no borrar lo de los demás
let entradas = [], marcado = false, imgPurga = null;      // imgPurga: las imágenes quitadas con Purge, por si se deshace
function entrante(antes, despues) { if (hist.length || fut.length) entradas.push([antes, despues]); }
const foto = () => JSON.stringify({D, ids: [...selec].map(o => o.id), n: entradas.length}, sinImg);
function marca() { hist.push(foto()); if (hist.length > 150) hist.shift(); fut = []; marcado = true; }
function restaura(s) { const j = JSON.parse(s); for (let k = j.n || 0; k < entradas.length; k++) j.D = Mezcla.doc(entradas[k][0], j.D, entradas[k][1]).doc; j.D.imagenes = D.imagenes; D = j.D; if (imgPurga) recorreTodo(o => { if (o.t === "imagen" && imgPurga[o.img] && !(D.imagenes || {})[o.img]) D.imagenes = Object.assign({}, D.imagenes, {[o.img]: imgPurga[o.img]}); }); pilaGrupo = []; repara(); selec.clear(); const todos = []; recorreTodo(o => todos.push(o)); for (const o of todos) if (j.ids.includes(o.id)) selec.add(o); for (const o of todos) if (o._sim || o._sol) pilaGrupo = [o]; for (const h of D.hojas) for (const v of h.viewports || []) if (j.ids.includes(v.id)) selec.add(v); }
function deshacer() { if (!hist.length) return; fut.push(foto()); restaura(hist.pop()); cambiado(); }
function rehacer() { if (!fut.length) return; hist.push(foto()); restaura(fut.pop()); cambiado(); }
function repara() { if (anot) { const h = D.hojas.find(x => x.id === anot.hoja.id); const v = h && (h.viewports || []).find(x => x.id === anot.vp.id); anot = v ? {hoja: h, vp: v} : null; } }
function recorreTodo(f) { const r = l => { for (const o of l || []) { f(o); if (o.t === "grupo") r(o.objetos); } }; for (const c of D.capas) r(c.objetos); for (const h of D.hojas) { r(h.objetos); for (const v of h.viewports || []) r(v.anotaciones); } }
// cambia el documento por otro (mezclado) sin perder la selección, el grupo en edición ni la vista
function ponDoc(doc) {
  const ids = new Set([...selec].map(o => o.id)), grupos = pilaGrupo.map(g => g.id); D = doc; repara(); selec.clear(); const m = new Map();
  recorreTodo(o => { if (ids.has(o.id)) selec.add(o); if (o.t === "grupo") m.set(o.id, o); }); for (const h of D.hojas) for (const v of h.viewports || []) if (ids.has(v.id)) selec.add(v);
  pilaGrupo = grupos.map(i => m.get(i)).filter(Boolean); if (pilaGrupo.length < grupos.length) pilaGrupo = [];
  if (vista.tipo === "hoja" && !D.hojas.some(h => h.id === vista.id)) vista = {tipo: "capa", capa: vista.capa};
  if (!D.capas.some(c => c.id === vista.capa)) vista.capa = (D.capas[0] || {}).id;
  if (document.activeElement !== $("nombre")) $("nombre").value = D.nombre || "";
  pintaTodo(); BIM.programaChecks();
}
let verDoc = 0;                                          // sube con cada cambio: lo usan las vistas 3D para saber si están al día
function cambiado() { const m = marcado; marcado = false; Proy.alCambiar(m); sucio = true; pintaEstado(); verDoc++; programaGuardar(); pintaPaletas(); pedir(); if (window.Tres) Tres.refresca(); BIM.programaChecks(); }

/* ---- guardar (Supabase, con control de versión) */
let tGuardar = null, guardando = false;
function programaGuardar() { clearTimeout(tGuardar); ls("dib.local", {id: docId, ver: docVer, doc: D}); tGuardar = setTimeout(guardar, 1500); }
let sync = null, usuarioYo = null, enCurso = null;       // sync: lo último que tienen igual el servidor y este dispositivo
const docLimpio = () => JSON.parse(JSON.stringify(D, (k, v) => k.charAt(0) === "_" ? undefined : v));
function guardar(comoNuevo) {
  if (editandoSimbolo()) { programaGuardar(); return Promise.resolve(); }          // a medio editar un símbolo no se guarda: al salir
  if (enCurso) return enCurso.then(() => sucio || comoNuevo ? guardar(comoNuevo) : undefined);
  return enCurso = guardar_(comoNuevo).finally(() => { enCurso = null; });
}
async function guardar_(comoNuevo) {
  guardando = true; pintaEstado("Saving…"); let mal = false;
  try {
    D.nombre = $("nombre").value.trim() || "Untitled";
    congelaTablas(); sucio = false;
    if (Proy.activo() && !comoNuevo) await Proy.guardar();
    else {
      let doc = docLimpio(), r = await Cuenta.rpc("dib_guardar", {p_id: comoNuevo ? null : docId, p_nombre: D.nombre, p_doc: doc, p_version: comoNuevo ? 0 : docVer});
      // otro dispositivo, otra persona o Claude ha guardado antes: se juntan los cambios, objeto a objeto, y se vuelve a guardar
      for (let n = 0; r.conflicto && n < 5; n++) { if (!await junta()) throw new Error("the drawing is no longer available"); if (Proy.activo()) { guardando = false; return; } doc = docLimpio(); r = await Cuenta.rpc("dib_guardar", {p_id: docId, p_nombre: D.nombre, p_doc: doc, p_version: docVer}); }
      if (r.conflicto) throw new Error("it keeps changing elsewhere");
      if (comoNuevo) { Proy.salir(); Archivo.suelta(); }
      docId = r.id; docVer = r.version; sync = doc; cargaMisVis();
    }
    ls("dib.ultimo", docId); history.replaceState(null, "", "?d=" + docId);
  } catch (e) { mal = true; sucio = true; toast("Could not save: " + e.message + ". Kept on this device."); clearTimeout(tGuardar); tGuardar = setTimeout(guardar, 10000); }
  guardando = false; pintaEstado(); Proy.pinta(); if (sucio && !mal) programaGuardar();
}
const guardarDibujo = () => { while (editandoSimbolo()) salirGrupo(); clearTimeout(tGuardar); return guardar(); };
const abrirDibujo = (id, vistaIgual) => abrir(id, vistaIgual);
// trae lo último del servidor y lo mezcla con lo mío
async function junta() {
  const r = await Cuenta.rpc("dib_abrir", {p_id: docId}); if (!r) return false;
  if (r.compartido) {                                       // alguien lo ha compartido: mis cambios sin guardar pasan a mi archivo de trabajo
    const mio = docLimpio(), b = sync || mio; await abrir(docId, true); toast("«" + r.nombre + "» is now a shared project", 5000);
    if (!Mezcla.igual(b, mio)) { const x = Mezcla.doc(b, mio, docLimpio()); marca(); ponDoc(x.doc); cambiado(); } return true;
  }
  const x = Mezcla.doc(sync || r.doc, docLimpio(), r.doc); entrante(sync || r.doc, r.doc); docVer = r.version; sync = r.doc; ponDoc(x.doc); estadoVwx = r;
  if (x.choques.length) toast(x.choques.length + " objects were changed in both places: yours stays", 5000);
  return true;
}
function pintaEstado(t) { document.title = (D && $("nombre").value ? $("nombre").value + " · " : "") + "Dibujo arrova"; $("estado").textContent = t || (Proy.activo() ? Proy.texto() : sucio ? "Not saved" : (docId ? "Saved · v" + docVer : "")); }
// cada 5 s: ¿ha cambiado el dibujo (Claude, otra persona u otro dispositivo)?
async function vigila() {
  if (!docId || guardando || document.hidden || arrastre || pts.length || cadena || textoEd || editandoSimbolo() || Ref.excluye(null) || document.querySelector(".modal")) return;
  try {
    if (Proy.activo()) { await Proy.vigila(); return; }
    const e = await Cuenta.rpc("dib_estado", {p_id: docId}); if (!e) return;
    estadoVwx = Object.assign(estadoVwx || {}, e);
    if (guardando || !(e.version > docVer || e.compartido)) return;
    await junta(); if (!sucio) { pintaEstado(); toast("Drawing updated (v" + docVer + ")"); }
  } catch (e) { /* */ }
}
setInterval(vigila, 5000); document.addEventListener("visibilitychange", () => { if (!document.hidden) vigila(); });
async function abrir(id, vistaIgual) {
  let r = await Cuenta.rpc("dib_abrir", {p_id: id}), doc = r && r.doc, falta = false;
  if (!r) { toast("Drawing not found"); return false; }
  if (r.compartido) { const w = await Proy.abrir(id); if (!w) { toast("Drawing not found"); return false; } doc = w.doc; falta = w.nuevo; } else { Proy.salir(); sync = r.doc; doc = JSON.parse(JSON.stringify(r.doc)); }
  D = doc; docId = r.id; docVer = r.version; sucio = false; hist = []; fut = []; entradas = []; marcado = false; selec.clear(); anot = null; pilaGrupo = []; estadoVwx = r;
  for (const c of D.capas) if (c.vis === true) c.vis = 0; else if (c.vis === false) c.vis = 2;
  $("nombre").value = D.nombre || r.nombre; if (!vistaIgual || !(vista.tipo === "hoja" ? D.hojas : D.capas).some(x => x.id === (vista.tipo === "hoja" ? vista.id : vista.capa))) vista = {tipo: "capa", capa: (D.capas[0] || {}).id};
  ls("dib.ultimo", docId); history.replaceState(null, "", "?d=" + docId);
  pintaTodo(); if (!vistaIgual) encuadrar(); pintaEstado(); BIM.programaChecks(); await Archivo.alAbrir(); if (falta) { sucio = true; programaGuardar(); } return true;
}
async function dlgAbrir() {
  let lista = []; try { lista = await Cuenta.rpc("dib_lista"); } catch (e) { toast(e.message); }
  const html = lista.map(d => '<div class="doc" data-id="' + d.id + '"><span>' + esc(d.nombre) + (d.compartido ? '<small class="madre">Project' + ((d.trabajos || []).length ? ' · ' + (d.trabajos || []).map(t => esc(t.mio ? "you" : t.quien)).join(", ") : "") + '</small>' : '') + '</span><small>v' + d.version + ' · ' + new Date(d.actualizado).toLocaleString("es-ES", {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}) + '</small></div>').join("") || "<p>No drawings yet.</p>";
  const p = dialogo("Open", html, [["Close", null]], m => m.querySelectorAll(".doc").forEach(el => el.onclick = async () => { m.remove(); await abrir(el.dataset.id); }));
  await p;
}
async function dlgNuevo() {
  if (sucio) await guardar();
  const r = await dialogo("New Drawing", '<input name="n" placeholder="Name">', [["Cancel", null], ["Create", 1]]); if (!r) return;
  Proy.salir(); sync = null; entradas = []; D = docNuevo(r.f.n || "Untitled"); docId = null; docVer = 0; hist = []; fut = []; anot = null; pilaGrupo = []; selec.clear(); Archivo.suelta();
  $("nombre").value = D.nombre; vista = {tipo: "capa", capa: D.capas[0].id}; pintaTodo(); encuadrar(); cambiado();
}
async function cerrarDibujo() {
  while (editandoSimbolo()) salirGrupo(); if (sucio) await Archivo.guardaTodo(true); if (sucio) { toast("Not closed: the drawing could not be saved"); return; }
  Proy.salir(); sync = null; entradas = []; D = docNuevo(); docId = null; docVer = 0; hist = []; fut = []; anot = null; pilaGrupo = []; selec.clear(); marcado = false; estadoVwx = null; Archivo.suelta(); clearTimeout(tGuardar);
  ls("dib.ultimo", ""); ls("dib.local", {}); history.replaceState(null, "", location.pathname);
  $("nombre").value = D.nombre; vista = {tipo: "capa", capa: D.capas[0].id}; pintaTodo(); encuadrar(); pintaEstado(); dlgAbrir();
}
async function dlgGuardarComo() { const r = await dialogo("Save As", '<input name="n" value="' + esc(D.nombre + " copia") + '">', [["Cancel", null], ["Save", 1]]); if (!r) return; $("nombre").value = r.f.n; D.nombre = r.f.n; await guardar(true); toast("Saved as «" + D.nombre + "»"); }
let estadoVwx = null;
async function aVectorworks() {
  // las vistas 3D y las secciones llevan sus líneas: las usa el .vwx (secciones) y las ve Claude
  const v3 = D.hojas.flatMap(h => (h.viewports || []).filter(es3DVP)); if (v3.length && window.Tres) { const l = {}; toast("Preparing the 3D views…", 8000); await new Promise(r => setTimeout(r, 30)); alMom(() => sinMias(() => { for (const v of v3) l[v.id] = (Tres.deVP(v) || []).map(o => { const x = {t: o.t, clase: o.clase}; for (const k of ["a", "b", "v", "cerrada", "huecos", "relleno"]) if (o[k] !== undefined) x[k] = o[k]; if (o._gris) x.enGris = true; return x; }); })); if (JSON.stringify(l) !== JSON.stringify(D.lin3d)) { D.lin3d = l; sucio = true; } } else if (D.lin3d) { delete D.lin3d; sucio = true; }
  if (sucio || !docId) await guardar(); if (!docId) return;
  if (Proy.activo() && !await Proy.antesDeVwx()) return;
  const ver = Proy.activo() ? Proy.version : docVer;
  await Cuenta.rpc("dib_pedir_vwx", {p_id: docId});
  toast("Sent to Vectorworks on the Mac: «" + D.nombre + " v" + ver + ".vwx»" + (D.capas.some(c => c.objetos.some(o => (o.t === "muro" || o.bim) && !o.estudio || cuerpoEsc(o))) ? " and its .ifc" : "") + " in Claude › Vworks › dibujo › salida (if the Mac is asleep, when it wakes)", 5000);
}
function congelaTablas() { congelaDoc(D); }
/* ---- plano de fondo: imagen o página de PDF, en la capa activa, para calcar; se calibra con dos puntos y la medida real */
let calib = null;
async function pdfLib() { if (window.pdfjsLib) return window.pdfjsLib; await new Promise((ok, ko) => { const sc = document.createElement("script"); sc.src = "../lib/pdfjs/pdf.min.js"; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); }); window.pdfjsLib.GlobalWorkerOptions.workerSrc = "../lib/pdfjs/pdf.worker.min.js"; return window.pdfjsLib; }
function aDataUrl(fuente, w, h) { const MAX = 4000, f = Math.min(1, MAX / Math.max(w, h)), c = document.createElement("canvas"); c.width = Math.round(w * f); c.height = Math.round(h * f); const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(fuente, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.85); }
window.importaFondo = function () {
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*,application/pdf";
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return; toast("Loading " + f.name + "…", 10000);
    let url, anchoMm = null, ratio;
    try {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const L = await pdfLib(), doc = await L.getDocument({data: await f.arrayBuffer()}).promise;
        let n = 1; if (doc.numPages > 1) { const r = await pideNum("PDF page (1–" + doc.numPages + ")", [["n", "Page", 1]]); if (!r) return; n = Math.min(doc.numPages, Math.max(1, Math.round(r.n))); }
        const pg = await doc.getPage(n), v1 = pg.getViewport({scale: 1}), k = Math.min(200 / 72, 4000 / Math.max(v1.width, v1.height)), v = pg.getViewport({scale: k});
        const c = document.createElement("canvas"); c.width = Math.round(v.width); c.height = Math.round(v.height); const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
        await pg.render({canvasContext: x, viewport: v}).promise;
        url = c.toDataURL("image/jpeg", 0.85); anchoMm = v1.width * 25.4 / 72; ratio = v1.height / v1.width;
      } else {
        const im = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = URL.createObjectURL(f); });
        url = aDataUrl(im, im.naturalWidth, im.naturalHeight); ratio = im.naturalHeight / im.naturalWidth;
      }
    } catch (e) { toast("Could not read the file: " + e.message); return; }
    const e = escalaAct(), a = aEdit(0, H), b = aEdit(W, 0);
    // PDF: a su tamaño de papel a la escala de la capa (se calibra después); imagen: al 70 % de la vista
    const w = anchoMm ? anchoMm * e : (b[0] - a[0]) * 0.7, h = w * ratio, c0 = [(a[0] + b[0]) / 2 - w / 2, (a[1] + b[1]) / 2 - h / 2];
    marca(); D.imagenes = D.imagenes || {}; const id = nid(); D.imagenes[id] = url;
    const o = añade({t: "imagen", clase: "None", img: id, p: [r3(c0[0]), r3(c0[1])], w: r3(w), h: r3(h), opacidad: 0.5, nombre: f.name});
    l2fondo(o); selec.clear(); selec.add(o); cambiado();
    toast("Underlay placed. Tools › Calibrate Underlay Scale to set its real size", 5000);
  };
  inp.click();
};
function l2fondo(o) { const l = listaEdit(); l.splice(l.indexOf(o), 1); l.unshift(o); }   // al fondo de la capa
window.calibraFondo = function () {
  const o = sel().find(x => x.t === "imagen"); if (!o) { toast("Select the underlay image first"); return; }
  calib = {o, pts: []}; $("ayuda").textContent = "Calibrate: click the first point of a known distance on the underlay (Esc to cancel)";
};
async function clicCalib(p) {
  calib.pts.push(p);
  if (calib.pts.length === 1) { $("ayuda").textContent = "Calibrate: click the second point"; return; }
  const [a, b] = calib.pts, o = calib.o, d = dist(a, b); calib = null; ayuda();
  if (d < 1e-6) return;
  const r = await pideNum("Calibrate Underlay Scale", [["d", "Real distance between the two points (mm)", Math.round(d)]]); if (!r || !(r.d > 0)) return;
  const f = r.d / d; marca(); o.p = [r3(a[0] + (o.p[0] - a[0]) * f), r3(a[1] + (o.p[1] - a[1]) * f)]; o.w = r3(o.w * f); o.h = r3(o.h * f); cambiado();
  toast("Underlay scaled ×" + f.toFixed(4).replace(".", ","));
}
/* ---- Create Symbol y Resource Manager */
async function crearSimbolo() {
  const s = sel().filter(o => !o.recorte); if (!s.length) { toast("Select the objects for the symbol"); return; }
  const r = await dialogo("Create Symbol", '<label>Name<input name="n" placeholder="e.g. enchufe doble"></label><label><input type="checkbox" name="pag"' + (vista.tipo === "capa" ? " checked" : "") + '> Page-based (keeps its size on paper at any layer scale)</label><p style="font-size:11px;margin:8px 0 0">Insertion point: centre of the selection.</p>', [["Cancel", null], ["Create", 1]]);
  if (!r || !r.f.n) return; const n = r.f.n.trim();
  D.simbolos = D.simbolos || {}; if (D.simbolos[n] && !confirm("A symbol «" + n + "» exists. Replace it?")) return;
  marca(); escalaPintado = escalaAct();
  const c = cajaPts(s.map(cajaObj).flatMap(b => [[b[0], b[1]], [b[2], b[3]]])), cen = [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2], e = r.f.pag ? escalaAct() : 1;
  const m = M.escalar([0, 0], 1 / e, 1 / e); m[4] = -cen[0] / e; m[5] = -cen[1] / e;
  D.simbolos[n] = {pagina: !!r.f.pag, objetos: s.map(o => { const x = transformar(clon(o), m); delete x.id; if (o.pt) x.pt = o.pt; return x; })};
  const l = listaEdit(), pos = Math.min(...s.map(o => l.indexOf(o)));
  for (const o of s) l.splice(l.indexOf(o), 1);
  const inst = {id: nid(), t: "simbolo", nombre: n, clase: s[0].clase || "l-0.05", p: [r3(cen[0]), r3(cen[1])]};
  l.splice(pos, 0, inst); selec.clear(); selec.add(inst); cambiado(); toast("Symbol «" + n + "» created");
}
function simboloAGrupo() { const s = sel().filter(o => o.t === "simbolo" || o.t === "escalera"); if (!s.length) return; marca(); escalaPintado = escalaAct(); const l = listaEdit(); selec.clear(); for (const o of s) { const g = {id: nid(), t: "grupo", clase: o.clase, objetos: (o.t === "escalera" ? expandeEscalera : expandeSimbolo)(o, escalaAct()).map(x => (x.id = nid(), x))}; l.splice(l.indexOf(o), 1, g); selec.add(g); } cambiado(); }
function miniSimbolo(n) {
  const def = D.simbolos[n], c = document.createElement("canvas"); c.width = 72; c.height = 56; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 72, 56);
  escalaPintado = 1; const b = cajaPts(def.objetos.map(cajaObj).flatMap(q => isFinite(q[0]) ? [[q[0], q[1]], [q[2], q[3]]] : [])); if (!isFinite(b[0])) return c.toDataURL();
  const k = Math.min(60 / Math.max(b[2] - b[0], 1e-6), 44 / Math.max(b[3] - b[1], 1e-6)), T = p => [36 + (p[0] - (b[0] + b[2]) / 2) * k, 28 - (p[1] - (b[1] + b[3]) / 2) * k];
  const L = lienzoCanvas(x); for (const o of def.objetos) pintaObj(L, o, T, k, 1, {});
  return c.toDataURL();
}
window.gestorRecursos = async function () {
  const nombres = Object.keys(D.simbolos || {}).sort((a, b) => a.localeCompare(b));
  const usos = {}; recorreTodo(o => { if (o.t === "simbolo") usos[o.nombre] = (usos[o.nombre] || 0) + 1; });
  const html = (nombres.length ? '<div class="recursos">' + nombres.map(n => '<label class="rec"><input type="radio" name="r_' + esc(n) + '"><img src="' + miniSimbolo(n) + '"><span>' + esc(n) + '</span><small>' + (D.simbolos[n].pagina ? "page" : "world") + ' · ' + (usos[n] || 0) + ' in use</small></label>').join("") + '</div>' : '<p>No symbols in this drawing yet. Select objects and use Modify › Create Symbol…</p>');
  const r = await dialogo("Resource Manager · Symbols", html, [["Close", null], ["Delete", "borrar"], ["Rename…", "renombrar"], ["Place", 1]], m => { const rs = [...m.querySelectorAll("input[type=radio]")]; rs.forEach(x => x.onchange = () => rs.forEach(y => y.checked = y === x)); if (rs[0]) rs[0].checked = true; });
  if (!r || !nombres.length) return;
  const n = nombres.find(x => r.f["r_" + x]); if (!n) return;
  if (r.v === "borrar") { if (usos[n]) { toast("«" + n + "» is in use " + usos[n] + " times"); return; } marca(); delete D.simbolos[n]; cambiado(); return; }
  if (r.v === "renombrar") { const q = await dialogo("Rename Symbol", '<input name="n" value="' + esc(n) + '">', [["Cancel", null], ["OK", 1]]); if (!q || !q.f.n || q.f.n === n) return; marca(); D.simbolos[q.f.n] = D.simbolos[n]; delete D.simbolos[n]; recorreTodo(o => { if (o.t === "simbolo" && o.nombre === n) o.nombre = q.f.n; }); cambiado(); return; }
  colocar = q => ({t: "simbolo", nombre: n, clase: claseAct(), p: [r3(q[0]), r3(q[1])]});
  ponHerr("sel"); $("ayuda").textContent = "Click to place «" + n + "» (Esc to cancel)";
};
/* ---- historial de versiones: el servidor archiva la versión anterior cada 10 min o cuando cambia el autor (tú / Claude) */
window.historial = async function () {
  if (!docId) { toast("Save the drawing first"); return; }
  if (sucio) await guardar();
  let l = []; try { l = await Cuenta.rpc("dib_versiones", {p_id: docId}); } catch (e) { toast(e.message); return; }
  if (!l.length) { toast("No earlier versions yet"); return; }
  const f = d => new Date(d).toLocaleString("es-ES", {day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit"});
  const html = '<div class="versiones"><div class="ver act"><b>v' + (Proy.activo() ? Proy.version : docVer) + ' · current</b></div>' + l.map((v, i) => '<label class="ver"><input type="radio" name="v_' + i + '"' + (i === 0 ? " checked" : "") + '> v' + v.version + ' · ' + f(v.guardado) + ' · ' + esc(v.autor || "") + (v.es_claude ? ' <span class="claude">Claude</span>' : "") + '</label>').join("") + '</div>';
  const r = await dialogo("Version History · " + esc(D.nombre), html, [["Close", null], ["Open as Copy", "copia"], ["Restore", 1]], m => { const rs = [...m.querySelectorAll("input[type=radio]")]; rs.forEach(x => x.onchange = () => rs.forEach(y => y.checked = y === x)); });
  if (!r) return; const i = l.findIndex((_, k) => r.f["v_" + k]); if (i < 0) return;
  const v = await Cuenta.rpc("dib_version", {p_vid: l[i].id}); if (!v) return;
  if (r.v === "copia") { D = v.doc; D.nombre = (v.nombre || D.nombre) + " (v" + v.version + ")"; $("nombre").value = D.nombre; Proy.salir(); sync = null; entradas = []; docId = null; docVer = 0; hist = []; fut = []; selec.clear(); pintaTodo(); encuadrar(); await guardar(true); toast("Opened v" + v.version + " as a copy"); return; }
  marca(); const imgs = D.imagenes; D = v.doc; if (!D.imagenes && imgs) D.imagenes = imgs; selec.clear(); pilaGrupo = []; anot = null; pintaTodo(); cambiado(); toast("Restored v" + v.version + " (the current one stays in the history)");
};
/* ---- importar un .vwx: lo abre el Vectorworks de Claude en el Mac (copia), lo pasa al formato de la app y aparece en Open… */
window.importaVwx = async function () {
  let fich = null; try { fich = await Cuenta.rpc("dib_ficheros"); } catch (e) {}
  const lista = (fich && fich.lista) || [];
  const html = (lista.length ? '<div class="versiones">' + lista.map((x, i) => '<label class="ver"><input type="radio" name="f_' + i + '"> ' + esc(x.nombre) + ' <small>' + esc(x.carpeta || "") + '</small></label>').join("") + '</div>' : '<p class="gris">The list of files from the Mac is not available yet.</p>') +
    '<label style="margin-top:8px">…or the full path of a .vwx on the Mac<input name="ruta" placeholder="/Users/rojo/…/plano.vwx"></label><p style="font-size:11px;margin:8px 0 0">Claude\'s Vectorworks opens a copy (never your file) and converts layers, classes, objects, sheets, viewports, annotations and symbols.</p>';
  const r = await dialogo("Import from Vectorworks", html, [["Cancel", null], ["Import", 1]], m => { const rs = [...m.querySelectorAll("input[type=radio]")]; rs.forEach(x => x.onchange = () => rs.forEach(y => y.checked = y === x)); });
  if (!r) return; const k = lista.findIndex((_, i) => r.f["f_" + i]), ruta = (r.f.ruta || "").trim() || (k >= 0 ? lista[k].ruta : "");
  if (!ruta) return;
  let id; try { id = await Cuenta.rpc("dib_pedir_import", {p_ruta: ruta}); } catch (e) { toast(e.message); return; }
  toast("Import requested: the Mac picks it up in under a minute", 6000);
  const t0 = Date.now();
  const mira = async () => {
    let e = null; try { e = await Cuenta.rpc("dib_import_estado", {p_id: id}); } catch (x) {}
    if (e && e.hecho) { if (e.error && !e.dibujo) { toast("Import failed: " + e.error, 8000); return; } if (sucio) await guardar(); await abrir(e.dibujo); toast("Imported" + (e.error ? " · " + e.error : ""), 8000); return; }
    if (Date.now() - t0 < 20 * 60000) setTimeout(mira, 6000); else toast("The import is taking long: it will appear in File › Open when ready");
  };
  setTimeout(mira, 6000);
};
/* ---- Divide…: marcar con loci o partir en partes iguales una línea, polilínea, arco o círculo */
async function dividir() {
  const s = sel().filter(o => ["linea", "polilinea", "arco", "circulo", "rect"].includes(o.t));
  if (!s.length) { toast("Select a line, polyline, arc, circle or rectangle"); return; }
  const r = await dialogo("Divide", '<label>Number of equal parts<input name="n" value="' + (opt.divN || 4) + '" inputmode="numeric"></label><label><input type="radio" name="m_loci" checked> Place loci at the divisions</label><label><input type="radio" name="m_partir"> Split into separate pieces</label><p style="font-size:11px;margin:8px 0 0">Polylines are divided along their whole length.</p>', [["Cancel", null], ["OK", 1]], m => { const rs = [...m.querySelectorAll("input[type=radio]")]; rs.forEach(x => x.onchange = () => rs.forEach(y => y.checked = y === x)); });
  if (!r) return; const n = Math.max(2, Math.round(pnum(r.f.n) || 0)); if (!(n >= 2)) return; opt.divN = n; guardaOpt();
  marca(); const l = listaEdit(); let cuenta = 0;
  for (const o of s) {
    const P = puntosLongitud(o, n);
    if (r.f.m_loci) { for (const q of P.pts) { l.push(nuevoObj({id: nid(), t: "locus", clase: o.clase, p: [r3(q[0]), r3(q[1])]})); cuenta++; } }
    else if (o.t === "linea") { const i = l.indexOf(o), v = [o.a].concat(P.pts, [o.b]); const piezas = v.slice(0, -1).map((a, k) => Object.assign(clon(o), {id: nid(), a: [r3(a[0]), r3(a[1])], b: [r3(v[k + 1][0]), r3(v[k + 1][1])]})); l.splice(i, 1, ...piezas); cuenta += piezas.length; }
    else if (o.t === "arco" || o.t === "circulo") { const i = l.indexOf(o), a0 = o.t === "arco" ? o.ini : 0, ba = o.t === "arco" ? o.barrido : 360; const piezas = Array.from({length: n}, (_, k) => Object.assign(clon(o), {id: nid(), t: "arco", c: o.c, r: o.r, ini: r3(a0 + ba * k / n), barrido: r3(ba / n)})); l.splice(i, 1, ...piezas); cuenta += piezas.length; }
    else { for (const q of P.pts) { l.push(nuevoObj({id: nid(), t: "locus", clase: o.clase, p: [r3(q[0]), r3(q[1])]})); cuenta++; } if (!r.f.m_loci) toast("Polylines and rectangles: loci placed (split works on lines, arcs and circles)"); }
  }
  cambiado(); toast("Divided into " + n + " parts" + (r.f.m_loci ? ": " + cuenta + " loci" : ": " + cuenta + " pieces"));
}
// puntos que dividen el recorrido completo de un objeto en n partes iguales
function puntosLongitud(o, n) {
  const T = recorrido(o).T, tramos = T.map(t => t.l ? dist(t.l[0], t.l[1]) : t.a ? t.a.r * Math.abs(rad(t.a.ba)) : t.b ? largoBez(t.b) : 0), L = tramos.reduce((a, b) => a + b, 0), pts = [];
  for (let k = recorrido(o).cerrado ? 0 : 1; k < n; k++) {
    let d = L * k / n;
    for (let i = 0; i < T.length; i++) { if (d <= tramos[i] + 1e-9) { const t = T[i], f = tramos[i] ? d / tramos[i] : 0; pts.push(t.b ? ptBez(t.b, f) : t.l ? [t.l[0][0] + (t.l[1][0] - t.l[0][0]) * f, t.l[0][1] + (t.l[1][1] - t.l[0][1]) * f] : (g => [t.a.c[0] + t.a.r * Math.cos(g), t.a.c[1] + t.a.r * Math.sin(g)])(rad(t.a.a0 + t.a.ba * f))); break; } d -= tramos[i]; }
  }
  return {pts, L};
}
/* ---- Export STL a escala (como el comando «STL a escala» del Vectorworks de Enrique): modelo a tamaño real, STL ya a tamaño de impresión */
const IMPRESORAS = [["CORE One", [250, 220, 270]], ["CORE One L", [300, 300, 330]]];
function leeEscala(t, mayor) {
  t = String(t || "").trim().toLowerCase().replace(/\s+/g, "");
  let m = t.match(/^([\d.,]+)mm$/); if (m) { const L = pnum(m[1]); return L > 0 && mayor > 0 ? L / mayor : null; }   // «150mm»: lado mayor impreso
  m = t.match(/^1[:/_\-]([\d.,]+)$/) || t.match(/^([\d.,]+)$/); if (m) { const e = pnum(m[1]); return e > 0 ? 1 / e : null; }   // «100», «1:200», «1/200», «1-200»
  return null;
}
async function exportaStl() {
  if (!window.Tres) return;
  const lista = (() => { const s = []; for (const o of sel()) Tres.solidosDe([o], s); return s.length ? s : Tres.solidosVisibles(); })().filter(o => o.t !== "curva3" && !(o.t === "superficie" && Tres.medidas(o).abierta));
  if (!lista.length) { toast("No solids: Extrude a closed shape, or give the surface a thickness with Shell"); return; }
  const T = Tres.triangulos(lista); if (!T.length) { toast("Nothing to export"); return; }
  const {tam} = Tres.cajaTri(T), mayor = Math.max(...tam), real = tam.map(x => nfmt(x)).join(" × ");
  const ult = opt.stlEscala || "100";
  const html = '<p style="margin:0 0 8px">' + (sel().length ? "Selected solids" : "All visible solids") + ': <b>' + lista.length + '</b> · real size <b>' + real + ' mm</b></p>' +
    '<label>Scale («100», «1:200») or printed longest side («150mm»)<input name="e" value="' + esc(ult) + '"></label><p id="stlInfo" style="margin:8px 0 0;font-size:12px"></p>';
  const r = await dialogo("Export STL at Scale", html, [["Cancel", null], ["Export", 1]], m => {
    const i = m.querySelector("input[name=e]"), info = m.querySelector("#stlInfo");
    const upd = () => { const f = leeEscala(i.value, mayor); if (!f) { info.textContent = "Type 100, 1:200 or 150mm"; return; } const imp = tam.map(x => x * f); const cabe = IMPRESORAS.filter(([, v]) => { const a = imp.slice(0, 2).sort((p, q) => p - q), b = v.slice(0, 2).sort((p, q) => p - q); return a[0] <= b[0] && a[1] <= b[1] && imp[2] <= v[2]; }).map(x => x[0]); info.innerHTML = "Print size: <b>" + imp.map(x => x.toFixed(1).replace(".", ",")).join(" × ") + " mm</b> (1:" + nfmt(1 / f) + ")<br>" + (cabe.length ? "Fits: " + cabe.join(", ") : "<b>Does not fit</b> the CORE One L (300 × 300 × 330 mm)"); };
    i.oninput = upd; upd(); setTimeout(() => i.select(), 0);
  });
  if (!r) return; const f = leeEscala(r.f.e, mayor); if (!f) { toast("Scale not understood: " + r.f.e); return; }
  opt.stlEscala = r.f.e; guardaOpt();
  const et = f < 1 ? "1-" + Math.round(1 / f) : "x" + nfmt(f), nombre = (($("nombre") && $("nombre").value) || D.nombre || "maqueta") + " " + et + ".stl";
  const b = new Blob([Tres.stl(T, f, nombre)], {type: "model/stl"}), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = nombre; a.click();
  toast("STL exported: " + nombre + " · " + T.length + " triangles");
}
async function dlgCuadroSup() {
  const esp = espaciosDoc();
  if (!esp.length) { toast("No spaces yet: select a closed object and give it a «Space Name» in Object Info"); return; }
  const r = await dialogo("Area Schedule", '<label>Title<input name="t" value="Superficies útiles"></label><div style="margin:8px 0 2px">Design Layers</div>' + D.capas.map(c => '<label><input type="checkbox" name="c_' + c.id + '" checked> ' + esc(c.n) + ' (' + espaciosDoc([c.n]).length + ')</label>').join("") + '<p style="font-size:11px;margin:8px 0 0">The schedule stays live: areas update when the spaces change. Click where it goes.</p>', [["Cancel", null], ["Place", 1]]);
  if (!r) return;
  const capas = D.capas.filter(c => r.f["c_" + c.id]).map(c => c.n);
  colocar = q => nuevoObj({t: "tabla", clase: "l-text", p: q, titulo: r.f.t, pt: 6, capas: capas.length === D.capas.length ? undefined : capas});
  ponHerr("sel"); $("ayuda").textContent = "Click the top-left corner of the area schedule (Esc to cancel)";
}
function csvSuperficies() {
  const esp = espaciosDoc(); if (!esp.length) { toast("No spaces in the drawing"); return; }
  const f = esp.map(x => [x.capa, x.nombre, (x.area / 1e6).toFixed(2).replace(".", ",")].map(v => '"' + String(v).replace(/"/g, '""') + '"').join(";"));
  const b = new Blob(["\ufeffDesign Layer;Space;Area m²\n" + f.join("\n")], {type: "text/csv"}); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = (D.nombre || "dibujo") + " superficies.csv"; a.click();
}
/* ---- Export IFC: lo escribe ifc.js directamente del dibujo (una planta por capa con muros o espacios, sin límite de plantas) */
function exportaIfc() {
  let r; try { r = IFC.exportar(D, {nombre: D.nombre, id: docId || D.nombre}); } catch (e) { console.error(e); toast("The IFC could not be made: " + (e.message || e)); return; }
  if (!r) { toast("There are no walls or spaces: nothing to export to IFC"); return; }
  const nombre = (D.nombre || "dibujo").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() + ".ifc";
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([r.texto], {type: "application/x-step"})); a.download = nombre; a.click();
  const c = r.cuenta; toast("IFC exported: " + c.plantas + " storeys · " + c.muros + " walls · " + c.puertas + " doors · " + c.ventanas + " windows · " + c.espacios + " spaces" + [["escaleras", "stairs"], ["pilares", "columns"], ["vigas", "beams"], ["forjados", "slabs"], ["rampas", "ramps"], ["barandillas", "railings"], ["cubiertas", "roofs"], ["terrenos", "site model"]].filter(([k]) => c[k]).map(([k, t]) => " · " + c[k] + " " + t).join(""));
}
/* ---- Export DWG: lo escribe dwg.js en el navegador (la biblioteca de AutoCAD se carga la primera vez) */
async function exportaDwg() {
  let r; toast("Writing the DWG…");
  try { const A = await import("../lib/acad/acad-ts.min.js"); const M0 = MIVIS; MIVIS = null; try { r = alMom(() => DWG.exportar(JSON.parse(JSON.stringify(D, (k, v) => k.charAt(0) === "_" ? undefined : v)), A, {oculta: c => claseVis[c || "l-0.05"] === 2})); } finally { MIVIS = M0; } }
  catch (e) { console.error(e); toast("The DWG could not be made: " + (e.message || e)); return; }
  const nombre = (D.nombre || "dibujo").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() + ".dwg";
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([r.datos], {type: "application/acad"})); a.download = nombre; a.click();
  const c = r.cuenta; toast("DWG exported: " + c.objetos + " objects · " + c.capas + " layers · " + c.hojas + " layouts");
}

/* ======================================================================== vista en pantalla */
const cv = $("cv"), ctx = cv.getContext("2d");
let W = 0, H = 0, dpr = 1, cx = 0, cy = 0, z = 0.1;            // centro (unidades de la vista) y px por unidad
function tam() { const r = $("vista").getBoundingClientRect(); dpr = window.devicePixelRatio || 1; W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); pedir(); if (window.Tres) Tres.tam(); }
addEventListener("resize", tam);
const aP = (x, y) => [W / 2 + (x - cx) * z, H / 2 - (y - cy) * z];
const aM = (px, py) => [cx + (px - W / 2) / z, cy - (py - H / 2) / z];
let pend = false; function pedir() { if (!pend) { pend = true; requestAnimationFrame(() => { pend = false; cargaMisVis(); dibujar(); if (enEspacio()) Espacio.trasDibujar(); if (document.documentElement.classList.contains("tactil")) pintaAcciones(); }); } }
const AZUL = [0, 64, 255], GRIS = [175, 175, 175];
/* ---- Layer Options / Class Options (como en Vectorworks): papel de calco — se dibuja encima viendo lo de debajo */
const OPCIONES = [["activa", "Active Only"], ["gris", "Gray Others"], ["grisIman", "Gray/Snap Others"], ["mostrar", "Show Others"], ["mostrarIman", "Show/Snap Others"], ["modificar", "Show/Snap/Modify Others"]];
const opCapas = () => opt.capasOp || "grisIman", opClases = () => opt.clasesOp || "modificar";
const claseAct = () => $("selClase").value || "l-0.05";
// estado de una capa de diseño respecto a la activa: ver 0 normal · 1 gris · 2 oculta; iman; mod
function estadoCapa(c) {
  if (c === capaAct()) return {ver: 0, iman: true, mod: true};
  const base = visCapa(c), op = opCapas();
  if (base === 2 || op === "activa") return {ver: 2, iman: false, mod: false};
  return {ver: op.startsWith("gris") ? 1 : base, iman: ["grisIman", "mostrarIman", "modificar"].includes(op), mod: op === "modificar"};
}
// lo mismo para la clase de un objeto (solo al dibujar en capas de diseño o anotaciones; no en hojas ni en el PDF)
function estadoClase(o, vp) {
  const base = visCl(o, vp);
  if (vp || vista.tipo === "hoja" && !anot) return {ver: base, iman: base !== 2, mod: base !== 2};
  if ((o.clase || "l-0.05") === claseAct() || o.t === "grupo") return {ver: base, iman: base !== 2, mod: base !== 2};
  const op = opClases();
  if (base === 2 || op === "activa") return {ver: 2, iman: false, mod: false};
  return {ver: op.startsWith("gris") ? 1 : base, iman: ["grisIman", "mostrarIman", "modificar"].includes(op), mod: op === "modificar"};
}
function visCl(o, vp) { const c = o.clase || "l-0.05"; if (vp) return visClaseVP(vp, c); const v = claseVis[c]; return v === undefined ? 0 : v; }   // los espacios BIM no salen en las láminas salvo que se activen en el viewport
function colorDe(o, otra, vp) { if (otra) return GRIS; return estadoClase(o, vp).ver === 1 ? GRIS : null; }
// en edición de grupo: todo lo que no es el grupo, en gris
function enGrupo(o) { if (!pilaGrupo.length) return true; const g = pilaGrupo[pilaGrupo.length - 1]; return g.objetos.includes(o); }
function pintaLista(L, lista, T, k, e, otra, vp) {
  // los muros primero y juntos (uniones limpias y un solo contorno por clase)
  pintaMuros(L, lista, T, k, e, o => estadoClase(o, vp).ver === 2 ? {oculto: true} : {color: colorDe(o, otra || (pilaGrupo.length && !enGrupo(o)), vp)});
  for (const o of lista) {
    if (o.t === "muro" && !o.estudio) continue;
    if (estadoClase(o, vp).ver === 2 && o.t !== "grupo") continue;
    if (o.t === "grupo" && pilaGrupo.includes(o)) { pintaLista(L, o.objetos, T, k, e, otra, vp); continue; }
    pintaObj(L, o, T, k, e, {color: colorDe(o, otra || (pilaGrupo.length && !enGrupo(o)), vp)});
  }
}
// como en Vectorworks: las capas de diseño en planta, en un amarillo muy claro (el suyo) que cansa menos la vista y dice que se dibuja en plano; el 3D
// y las hojas, en blanco.
// Solo en pantalla: ni el PDF ni los archivos lo llevan. En modo oscuro el dibujo va en negativo y se queda neutro
const FONDO_DIB = "#fafaf4", fondoDibujo = () => document.documentElement.classList.contains("oscuro") ? "#ffffff" : FONDO_DIB;
function dibujar() {
  if (!D) return;
  const L = lienzoCanvas(ctx), fondo = vista.tipo === "capa" ? fondoDibujo() : "#ffffff";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = fondo; ctx.fillRect(0, 0, W, H);
  // el papel de un PDF o una imagen puestos debajo coge el tono del fondo, sin hacer mancha blanca
  if (fondo !== "#ffffff") { const im = L.imagen; L.imagen = (o, T) => { im.call(L, o, T); if (!imagenDe(o)) return; const q = [[0, 0], [o.w, 0], [o.w, o.h], [0, o.h]].map(d => T([o.p[0] + d[0], o.p[1] + d[1]])); ctx.save(); ctx.globalCompositeOperation = "multiply"; ctx.globalAlpha = o.opacidad == null ? 0.5 : o.opacidad; ctx.fillStyle = fondo; ctx.beginPath(); q.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.fill(); ctx.restore(); }; }
  const T = p => aP(p[0], p[1]);
  if (vista.tipo === "capa") {
    const act = capaAct(); pintaPagina(T);
    for (const c of D.capas) { const v = estadoCapa(c).ver; if (v === 2) continue; pintaLista(L, c.objetos, T, z * c.escala, c.escala, v === 1); }
  } else {
    const h = hojaAct(); if (!h) return;
    const P = papelDe(h); ctx.save(); const a = T([0, 0]), b = T([P[0], P[1]]); ctx.strokeStyle = "#000"; ctx.lineWidth = 0.5; ctx.setLineDash([]); ctx.strokeRect(a[0], b[1], b[0] - a[0], a[1] - b[1]); ctx.restore();
    pintaHoja(L, h, T, z, {pantalla: true});
  }
  if (tmp) for (const o of tmp) pintaObj(L, o, ptVista, kVista(), escalaAct(), {color: AZUL, sinRelleno: false});
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (herr === "reformar") { for (const o of sel()) halo(o); Ref.pinta(); } else pintaAsas();
  if (snapPt) { const p = ptVista(snapPt.p); ctx.strokeStyle = "rgb(0,64,255)"; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.strokeRect(p[0] - 5, p[1] - 5, 10, 10); ctx.font = "10px Helvetica"; ctx.fillStyle = "rgb(0,64,255)"; ctx.fillText(snapPt.tipo === "angulo" ? snapPt.ang + "°" : snapPt.tipo === "division" ? "1/" + snapOpt().divisiones : ({rejilla: "Grid", gravedad: "Centroid", extremo: "End Point", inicio: "Start Point · close", centro: "Center", medio: "Midpoint", cruce: "Intersection", sobre: "On Object", perpendicular: "Perpendicular", tangente: "Tangent", prolongacion: "Extension", vertical: "Vertical", horizontal: "Horizontal"})[snapPt.tipo] || snapPt.tipo, p[0] + 8, p[1] - 8); }
  if (cajaSel) { ctx.strokeStyle = "rgb(0,64,255)"; ctx.setLineDash([4, 3]); ctx.lineWidth = 1; const [p, q] = cajaSel; ctx.strokeRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); ctx.setLineDash([]); }
  info();
}
function ptVista(p) { if (anot) { const g = geoVP(anot.vp); return aP(...g.S(p)); } return aP(p[0], p[1]); }
function kVista() { return vista.tipo === "capa" && !anot ? z * escalaAct() : z; }
function pintaHoja(L, h, T, k, op) {
  FAC = facVP(null);
  for (const v of h.viewports || []) {
    const editando = anot && anot.vp === v;
    pintaViewport(L, h, v, T, k, {gris: op.pantalla ? GRIS : op.gris, color: op.pantalla && editando ? GRIS : null, estudio: op.pantalla, colorAnot: op.pantalla ? o => colorDe(o, false, v) : null});
    if (op.pantalla) { ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.strokeStyle = selec.has(v) || editando ? "rgb(0,64,255)" : "rgba(0,0,0,.35)"; ctx.setLineDash(editando ? [] : [2, 3]); ctx.lineWidth = selec.has(v) || editando ? 1.2 : 0.6; ctx.beginPath(); geoVP(v).pol.map(T).forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.stroke(); ctx.restore(); }
  }
  for (const o of h.objetos || []) { const x = visCl(o); pintaObj(L, o, T, k, 1, {color: op.pantalla ? colorDe(o) : (op.gris && x === 1 ? op.gris : null), sinEstudio: !op.pantalla}); }
}
function encuadrar() {
  let caja = null; const suma = b => { if (!isFinite(b[0])) return; caja = caja ? [Math.min(caja[0], b[0]), Math.min(caja[1], b[1]), Math.max(caja[2], b[2]), Math.max(caja[3], b[3])] : b; };
  if (vista.tipo === "hoja") { const P = papelDe(hojaAct()); caja = [0, 0, P[0], P[1]]; }
  else { for (const c of D.capas) if (c === capaAct() || visCapa(c) !== 2) for (const o of c.objetos) { escalaPintado = c.escala; suma(cajaObj(o)); } if (!caja) caja = cajaPagina(); }
  const w = Math.max(caja[2] - caja[0], 1), hh = Math.max(caja[3] - caja[1], 1);
  cx = (caja[0] + caja[2]) / 2; cy = (caja[1] + caja[3]) / 2; z = Math.min((W || 800) / w, (H || 600) / hh) * 0.88; pedir();
}
function zoom(f) { z *= f; pedir(); }

/* ======================================================================== asas (reformar el objeto seleccionado) */
function asasDe(o) {
  if (!o || o.bloq || o.caj) return [];
  if (o.recorte) return asasVP(o);
  const A = [];
  switch (o.t) {
    case "linea": A.push({p: o.a, set: q => o.a = q}, {p: o.b, set: q => o.b = q}); break;
    case "polilinea": case "extrusion": asasCaja(o, A); if (vSelDe === o && o.v[vSel]) { const i = vSel; A.push({p: o.v[i], vert: true, set: q => { o.v[i][0] = q[0]; o.v[i][1] = q[1]; }}); } break;
    case "grupo": case "superficie": asasCaja(o, A); break;
    case "curva3": o.P.forEach((q, i) => A.push({p: [q[0], q[1]], set: x => { for (const w of NU.cerrada(o) && (i === 0 || i === o.P.length - 1) ? [o.P[0], o.P[o.P.length - 1]] : [q]) { w[0] = r3(x[0]); w[1] = r3(x[1]); } }})); break;
    case "rect": if (!o.giro) asasCaja(o, A); break;
    case "circulo": A.push({p: [o.c[0] + o.r, o.c[1]], set: q => o.r = dist(o.c, q)}); break;
    case "ovalo": A.push({p: rotP([o.c[0] + o.rx, o.c[1]], o.c, o.giro || 0), set: q => o.rx = dist(o.c, q)}, {p: rotP([o.c[0], o.c[1] + o.ry], o.c, o.giro || 0), set: q => o.ry = dist(o.c, q)}); break;
    case "arco": { const pt = puntosObj(o); A.push({p: pt[1], set: q => { const a = grad(Math.atan2(q[1] - o.c[1], q[0] - o.c[0])), fin = o.ini + o.barrido; o.ini = a; o.barrido = ((fin - a) % 360 + 360) % 360; }}, {p: pt[2], set: q => { const a = grad(Math.atan2(q[1] - o.c[1], q[0] - o.c[0])); o.barrido = ((a - o.ini) % 360 + 360) % 360 || 360; }}); break; }
    case "cota": A.push({p: o.a, set: q => o.a = q}, {p: o.b, set: q => o.b = q}); break;
    case "cadena": o.pts.forEach((p, i) => A.push({p, set: q => o.pts[i] = q})); break;
    case "cotar": { const u = [Math.cos(rad(o.ang)), Math.sin(rad(o.ang))], d = o.r + (o.ext || 0); A.push({p: [o.c[0] + u[0] * d, o.c[1] + u[1] * d], set: q => { o.ang = grad(Math.atan2(q[1] - o.c[1], q[0] - o.c[0])); o.ext = Math.max(0, dist(o.c, q) - o.r); }}); break; }
    case "cotang": { const a = rad(o.ini + o.barrido / 2); A.push({p: [o.c[0] + o.r * Math.cos(a), o.c[1] + o.r * Math.sin(a)], set: q => o.r = Math.max(1e-3, dist(o.c, q))}); break; }
    case "llamada": A.push({p: o.p, set: q => o.p = q}, {p: o.q, set: q => o.q = q}); break;
    case "muro": BIM.asas(o, A); break;
    case "escalera": BIM.asasEsc(o, A); break;
    case "rampa": case "barandilla": case "cubierta": case "terreno": Cuerpos.asas(o, A); break;
    default: if (NOTAS.includes(o.t)) Obra.asas(o, A);
  }
  return A;
}
/* como en Vectorworks: 8 tiradores en la caja del objeto (esquinas y medios de lado); arrastrarlos escala desde el opuesto */
function asasCaja(o, A) {
  escalaPintado = escalaAct(); const c = cajaObj(o); if (!isFinite(c[0])) return;
  const x0 = Math.min(c[0], c[2]), x1 = Math.max(c[0], c[2]), y0 = Math.min(c[1], c[3]), y1 = Math.max(c[1], c[3]), xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
  let o0 = null;                                   // copia del objeto al empezar a arrastrar
  for (const [hx, hy] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) {
    const p = [hx < 0 ? x0 : hx > 0 ? x1 : xm, hy < 0 ? y0 : hy > 0 ? y1 : ym], F = [hx < 0 ? x1 : hx > 0 ? x0 : xm, hy < 0 ? y1 : hy > 0 ? y0 : ym];
    A.push({p, set: q => {
      const sx = hx && Math.abs(p[0] - F[0]) > 1e-9 ? (q[0] - F[0]) / (p[0] - F[0]) : 1, sy = hy && Math.abs(p[1] - F[1]) > 1e-9 ? (q[1] - F[1]) / (p[1] - F[1]) : 1;
      if (Math.abs(sx) < 1e-6 || Math.abs(sy) < 1e-6) return;
      if (!o0) o0 = clon(o); Object.keys(o).forEach(k => delete o[k]); Object.assign(o, clon(o0));
      transformar(o, [sx, 0, 0, sy, F[0] * (1 - sx), F[1] * (1 - sy)]);
    }});
  }
}
/* ---- puntos clave de la selección: medios de cada tramo, centro, cuadrantes y centro de gravedad (también enganchan) */
function centroide(o) {
  if (o.t === "rect") return [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
  if (o.t === "circulo" || o.t === "ovalo") return o.c;
  if (!((o.t === "polilinea" && o.cerrada) || o.t === "extrusion")) return null;
  const anillos = [anillo(o.t === "extrusion" ? {t: "polilinea", v: o.v, cerrada: true} : o)].concat((o.huecos || []).map(h => anillo({t: "polilinea", v: h, cerrada: true})));
  let A = 0, cx = 0, cy = 0;
  anillos.forEach((P, i) => { let a = 0, x = 0, y = 0; for (let j = 0; j < P.length; j++) { const p1 = P[j], p2 = P[(j + 1) % P.length], c = p1[0] * p2[1] - p2[0] * p1[1]; a += c; x += (p1[0] + p2[0]) * c; y += (p1[1] + p2[1]) * c; } const sg = (i === 0 ? 1 : -1) * Math.sign(a || 1); A += sg * a / 2; cx += sg * x / 6; cy += sg * y / 6; });
  return Math.abs(A) > 1e-9 ? [cx / A, cy / A] : null;
}
function puntosClave(o) {
  const out = [];
  if (["texto", "tabla", "imagen", "locus", "simbolo", "cota", "cadena", "grupo", ...FORMAS, ...ANOTX].includes(o.t) || o.t === "muro" && o.arco) return out;
  for (const t of recorrido(o).T) {
    if (t.l) out.push({p: [(t.l[0][0] + t.l[1][0]) / 2, (t.l[0][1] + t.l[1][1]) / 2], tipo: "medio"});
    else if (t.a && Math.abs(t.a.ba) < 359.9) { const g = rad(t.a.a0 + t.a.ba / 2); out.push({p: [t.a.c[0] + t.a.r * Math.cos(g), t.a.c[1] + t.a.r * Math.sin(g)], tipo: "medio"}); }
    else if (t.b) out.push({p: ptBez(t.b, 0.5), tipo: "medio"});
  }
  if (o.t === "circulo" || o.t === "arco") out.push({p: o.c, tipo: "centro"});
  if (o.t === "circulo") for (const a of [0, 90, 180, 270]) out.push({p: [o.c[0] + o.r * Math.cos(rad(a)), o.c[1] + o.r * Math.sin(rad(a))], tipo: "cuadrante"});
  if (o.t === "ovalo") { out.push({p: o.c, tipo: "centro"}); for (const q of puntosObj(o).slice(1)) out.push({p: q, tipo: "cuadrante"}); }
  if (o.t !== "circulo" && o.t !== "ovalo") { const g = centroide(o); if (g) out.push({p: g, tipo: "gravedad"}); }
  return out;
}
function marcaPunto(q, tipo) {
  const p = ptVista(q); ctx.save(); ctx.strokeStyle = "rgb(0,64,255)"; ctx.fillStyle = "#fff"; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.beginPath();
  if (tipo === "medio") { ctx.arc(p[0], p[1], 3.5, 0, 7); ctx.fill(); ctx.stroke(); }
  else if (tipo === "cuadrante") { ctx.moveTo(p[0], p[1] - 4); ctx.lineTo(p[0] + 4, p[1]); ctx.lineTo(p[0], p[1] + 4); ctx.lineTo(p[0] - 4, p[1]); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  else { ctx.arc(p[0], p[1], 4.5, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(p[0] - 7, p[1]); ctx.lineTo(p[0] + 7, p[1]); ctx.moveTo(p[0], p[1] - 7); ctx.lineTo(p[0], p[1] + 7); ctx.stroke(); if (tipo === "gravedad") { ctx.beginPath(); ctx.arc(p[0], p[1], 1.6, 0, 7); ctx.fillStyle = "rgb(0,64,255)"; ctx.fill(); } }
  ctx.restore();
}
/* selección como en Vectorworks 2025: el objeto conserva su línea, con un halo naranja suave encima, y tiradores azul claro con borde oscuro */
const HALO = [245, 170, 80], HALO_A = 0.14, HALO_W = 3;
function halo(o) {
  if (o.recorte) return;
  if (o.t === "grupo") { o.objetos.forEach(halo); return; }
  if (o.t === "escalera") { expandeEscalera(o, escalaAct()).forEach(halo); return; }
  if (FORMAS.includes(o.t)) { expandeForma(o, escalaAct()).filter(x => x.t !== "texto").forEach(halo); return; }
  if (NOTAS.includes(o.t)) { expandeAnot(o, escalaAct()).filter(x => x.t !== "texto").forEach(halo); return; }
  const L = lienzoCanvas(ctx); ctx.save(); ctx.globalAlpha = HALO_A;
  if (["texto", "tabla", "simbolo", "imagen", "cota", "cadena", "locus", ...ANOTX].includes(o.t)) { const b = cajaObjVista(o); if (b) { ctx.strokeStyle = "rgb(" + HALO + ")"; ctx.lineWidth = HALO_W - 1; ctx.strokeRect(b[0] - 2, b[3] - 2, b[2] - b[0] + 4, b[1] - b[3] + 4); } }
  else { escalaPintado = escalaAct(); caminoObj(L, o, ptVista); L.stroke(HALO_W, null, HALO); }
  ctx.restore();
}
function tirador(q, vert) {
  const p = ptVista(q), x = Math.round(p[0]) - 4.5, y = Math.round(p[1]) - 4.5;
  ctx.fillStyle = vert ? "rgb(20,90,220)" : "rgb(128,188,250)"; ctx.strokeStyle = "rgb(15,15,25)"; ctx.lineWidth = 1; ctx.setLineDash([]);
  ctx.fillRect(x, y, 9, 9); ctx.strokeRect(x, y, 9, 9);
}
function pintaAsas() {
  if (selec.size <= 300) for (const o of selec) halo(o);
  if (selec.size <= 20) for (const o of selec) if (!o.recorte) for (const k of puntosClave(o)) marcaPunto(k.p, k.tipo);
  if (selec.size <= 50) for (const o of selec) for (const a of asasDe(o)) tirador(a.p, a.vert);
  if (selec.size !== 1) return;
  const o = [...selec][0];
  if (o.bloq) { const b = cajaObjVista(o); if (b) { ctx.fillStyle = "rgb(0,64,255)"; ctx.font = "10px Helvetica"; ctx.fillText("bloqueado", b[0], b[3] - 4); } }
}
function cajaObjVista(o) { escalaPintado = escalaAct(); const c = cajaObj(o); if (!isFinite(c[0])) return null; const a = ptVista([c[0], c[1]]), b = ptVista([c[2], c[3]]); return [a[0], a[1], b[0], b[1]]; }

/* ======================================================================== herramientas */
const HERR = [
  ["sel", "Selection (V)", '<path d="M6 3l12 9-5 1 3 6-2 1-3-6-4 4z"/>'],
  ["mano", "Pan (space)", '<path d="M8 12V6a1.5 1.5 0 013 0v5m0-6a1.5 1.5 0 013 0v6m0-5a1.5 1.5 0 013 0v7c0 4-3 6-6 6s-5-2-7-5l-2-3a1.5 1.5 0 012-2l2 2"/>'],
  ["pagina", "Move Page", '<rect x="3" y="3" width="13" height="17"/><path d="M12 14h9M18.500 11.500L21 14l-2.500 2.500"/>'],
  ["texto", "Text (T)", '<path d="M5 5h14M12 5v15M9 20h6"/>'],
  ["linea", "Line (L)", '<path d="M4 20L20 4"/>'],
  ["rect", "Rectangle (R)", '<rect x="4" y="6" width="16" height="12"/>'],
  ["rectr", "Rounded Rectangle", '<rect x="4" y="6" width="16" height="12" rx="4"/>'],
  ["circulo", "Circle (C)", '<circle cx="12" cy="12" r="8"/>'],
  ["ovalo", "Oval", '<ellipse cx="12" cy="12" rx="9" ry="6"/>'],
  ["arco", "Arc", '<path d="M4 18A10 10 0 0118 6"/><path d="M4 18L4 18"/>'],
  ["polilinea", "Polyline (P)", '<path d="M3 18l5-11 5 8 4-9 4 6"/>'],
  ["poligono", "Polygon", '<path d="M4 17l4-12 8 3 4 9-9 4z"/>'],
  ["polreg", "Regular Polygon", '<path d="M12 3l8 5v8l-8 5-8-5V8z"/>'],
  ["cota", "Constrained Linear Dimension (D)", '<path d="M4 8v10M20 8v10M4 14h16M3 15l2-2M19 15l2-2"/>'],
  ["cotaal", "Unconstrained Linear Dimension", '<path d="M4 15L15 4M9 20L20 9M6.5 17.5L17.5 6.5"/>'],
  ["cadena", "Constrained Chain Dimension", '<path d="M3 8v10M12 8v10M21 8v10M3 14h18"/>'],
  ["cotarad", "Radial Dimension", '<circle cx="9" cy="15" r="6"/><path d="M9 15L20 4M17.5 4H20v2.5"/>'],
  ["cotadiam", "Diametrical Dimension", '<circle cx="12" cy="12" r="6"/><path d="M4 20L20 4"/>'],
  ["cotaang", "Angular Dimension", '<path d="M4 20h16M4 20L15 5"/><path d="M14 20a10 10 0 00-4-8"/>'],
  ["llamada", "Callout", '<path d="M5 19V8h6"/><circle cx="5" cy="19" r="1.3"/><path d="M13 6h7M13 9h5"/>'],
  ["medir", "Tape Measure", '<path d="M3 15l12-12 6 6-12 12z"/><path d="M7 11l2 2M10 8l3 3M13 5l2 2"/>'],
  ["recortar", "Trim", '<path d="M6 6l12 12M18 6L6 18" stroke-dasharray="2 2"/><circle cx="6" cy="18" r="2"/><circle cx="6" cy="6" r="2"/>'],
  ["desfase", "Offset", '<path d="M4 16L16 4M8 20L20 8"/><path d="M9 9l3 3" stroke-dasharray="1.5 1.5"/>'],
  ["empalme", "Fillet", '<path d="M4 20V13a9 9 0 019-9h7"/><path d="M4 13V4h9" stroke-dasharray="1.5 1.5"/>'],
  ["chaflan", "Chamfer", '<path d="M4 20V12l8-8h8"/><path d="M4 12V4h8" stroke-dasharray="1.5 1.5"/>'],
  ["partir", "Split", '<path d="M3 12h7M14 12h7M12 5v14" /><path d="M12 5v14" stroke-dasharray="2 2"/>'],
  ["conectar", "Connect/Combine", '<path d="M3 18h9"/><path d="M12 18h6" stroke-dasharray="1.5 1.5"/><path d="M18 4v16"/>'],
  ["reformar", "Reshape", '<path d="M5 18L8 6l11 3-3 10z"/><rect x="6.2" y="4.2" width="3.6" height="3.6"/><rect x="17.2" y="7.2" width="3.6" height="3.6"/>'],
  ["moverpts", "Move by Points", '<circle cx="5" cy="19" r="1.8"/><circle cx="19" cy="5" r="1.8"/><path d="M7 17L17 7"/>'],
  ["espejo", "Mirror", '<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7L4 17h5zM15 7l5 10h-5z"/>'],
  ["rotar", "Rotate", '<path d="M18 12a6 6 0 11-2-4.5"/><path d="M17 4v4h-4"/>'],
  ["cuentagotas", "Eyedropper", '<path d="M14 4l6 6-2 2-6-6zM12 8l-7 7v4h4l7-7"/>'],
  ["similar", "Select Similar Tool: selects all objects which are similar with the clicked object", '<path d="M13 11l8 8"/><path d="M7 2l1.2 3.3L11.5 6l-3.3 1.2L7 10.5 5.8 7.2 2.5 6l3.3-.7z"/><path d="M15 3v2M14 4h2M3 14v2M2 15h2"/>'],
  ["viewport", "Create Viewport (on a sheet layer)", '<rect x="3" y="5" width="18" height="14"/><path d="M7 15l3-4 3 3 2-2 3 3"/>'],
  ["extrusion", "Extrude", '<path d="M5 9l7-4 7 4v8l-7 4-7-4z"/><path d="M5 9l7 4 7-4M12 13v8"/>'],
  ["muro", "Wall (W)", '<path d="M3 17h13V5" fill="none"/><path d="M3 21h17V5" fill="none"/><path d="M5 17v4M9 17v4M13 17v4M16 13h4M16 9h4" stroke-width=".7"/>'],
  ["abertura", "Door / Window / Opening (O)", '<path d="M3 20h4M17 20h4"/><path d="M7 20V8"/><path d="M7 8a12 12 0 0110 12" stroke-dasharray="2 2"/>'],
  ["escalera", "Stair", '<path d="M4 20h4v-4h4v-4h4V8h4"/><path d="M4 20h16V8" stroke-width=".7" stroke-dasharray="1.5 1.5"/>'],
  ["eje", "Grid Line", '<path d="M12 8.500V21" stroke-dasharray="5 1.500 1 1.500"/><circle cx="12" cy="5.500" r="3"/>'],
  ["pilar", "Column", '<path d="M8 4h8v16H8z"/><path d="M5 20h14M5 4h14"/>'],
  ["viga", "Structural Member", '<path d="M3 9h18v5H3z"/><path d="M6 14v6M18 14v6" stroke-dasharray="1.500 1.500"/>'],
  ["forjado", "Slab", '<path d="M3 13l9-5 9 5-9 5z"/><path d="M3 13v3l9 5 9-5v-3"/>'],
  ["rampa", "Ramp", '<path d="M3 18h18L21 9z"/><path d="M8 13.500l5-2.500M10.500 10.700l2.500.300-1.300 2.300" stroke-width=".8"/>'],
  ["barandilla", "Railing", '<path d="M3 7h18M3 18h18"/><path d="M4 7v11M8 7v11M12 7v11M16 7v11M20 7v11" stroke-width=".8"/>'],
  ["cubierta", "Roof", '<path d="M2 15L12 6l10 9"/><path d="M5 12.500V20h14v-7.500"/>'],
  ["terreno", "Create Site Model: 3D terrain from contour lines", '<path d="M3 17c3-6 5-9 9-9s6 4 9 9"/><path d="M6.500 17c2-4 3.500-5.500 5.500-5.500s3.500 2 5.500 5.500"/><path d="M2 20h20"/>'],
  ["cotacurvas", "Contour Elevations: gives their elevation to the contour lines you cross", '<path d="M3 7c5-3 7 3 18-1M3 13c5-3 7 3 18-1M3 19c5-3 7 3 18-1"/><path d="M12 3v18" stroke-dasharray="1.500 1.500"/>'],
  ["nivel", "Elevation Benchmark", '<path d="M3 15h18"/><path d="M7 15l-3-5h6z"/><path d="M13 11h6"/>'],
  ["pendiente", "Slope", '<path d="M4 17L20 12"/><path d="M16.500 11.300L20 12l-2.600 2.500"/><path d="M9 7l-3 4M6.200 7.500h.1M9 10.500h.1"/>'],
  ["norte", "North Arrow", '<circle cx="12" cy="15" r="6"/><path d="M12 15V9M10 6V2l4 4V2"/>'],
  ["escalag", "Scale Bar", '<path d="M3 15h18M3 15v-4M9 15v-4M15 15v-4M21 15v-4"/><path d="M3 15h6M15 15h6" stroke-width="2.500"/>'],
  ["ruptura", "Break Line", '<path d="M2 12h7l1.500-5 3 10 1.500-5h7"/>'],
  ["detalle", "Detail Callout", '<path d="M4 9h11v11H4z" stroke-dasharray="1.500 1.500"/><path d="M18 9V4l-1.500 1.500"/>'],
  ["espacio", "Space: click inside a room closed by walls", '<rect x="4" y="4" width="16" height="16" stroke-dasharray="2 2"/><path d="M9 12h6M12 9v6" stroke-width=".8"/>'],
];
let herr = "sel", orto = false, iman = true, tmp = null, pts = [], snapPt = null, cajaSel = null, arrastre = null, cadena = null, herrAntes = null;
const opt = Object.assign({lados: 6, radio: 100, desfase: 100, duplicar: false, altura: 3000}, ls("dib.opt") || {});
function guardaOpt() { ls("dib.opt", opt); }
const enEspacio = () => typeof Espacio !== "undefined" && Espacio.on;
function pintaBasic() {
  if (enEspacio()) return Espacio.basic();
  $("basic").innerHTML = HERR.map(([h, t, svg], i) => (["texto", "cota", "recortar", "espejo", "viewport", "extrusion", "nivel"].includes(h) ? '<span class="sep"></span>' : '') + '<button data-h="' + h + '" title="' + esc(t) + '"><svg viewBox="0 0 24 24">' + svg + '</svg></button>').join("");
  $("basic").querySelectorAll("button").forEach(b => {
    b.onclick = () => { if (b._largo) { b._largo = false; return; } ponHerr(b.dataset.h); };
    if (!CREAR[b.dataset.h]) return;
    b.ondblclick = ev => { ev.preventDefault(); dlgCrear(b.dataset.h); };
    let t = null; b.onpointerdown = () => { t = setTimeout(() => { b._largo = true; dlgCrear(b.dataset.h); }, 550); }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(t);
    b.title += " · double-click: Create Object…";
  });
}
function ponHerr(h) {
  if (h === "viewport" && vista.tipo !== "hoja") { toast("Viewports go on a sheet layer: pick one in «View» or create one in Navigation › Sheet Layers"); return; }
  if (h === "extrusion") { extruirSeleccion(); return; }
  if (h === "terreno") { Cuerpos.dlgTerreno(); return; }
  hx = {}; Ref.limpia(); if (h !== "recvp") recVP = null;
  herr = h; pts = []; tmp = null; cadena = null; arcoM = null; snapPt = null; trazo = null; datos.fijos = {}; datos.campos = []; datos.clave = ""; if ($("datos")) $("datos").hidden = true;
  document.querySelectorAll("[data-h]").forEach(b => { b.setAttribute("aria-pressed", b.dataset.h === h); if (b.dataset.h === h && b.scrollIntoView) b.scrollIntoView({block: "nearest", inline: "nearest"}); });
  ponCursor(); pintaModo(); ayuda(); pedir();
}
/* cursor como en Vectorworks: flecha para seleccionar, mano para desplazar y una cruz pequeña y fina para dibujar con precisión */
const CRUZ = "url(\"data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17"><path d="M8.5 0v17M0 8.5h17" stroke="#fff" stroke-width="3"/><path d="M8.5 0v17M0 8.5h17" stroke="#000" stroke-width="1"/></svg>') + "\") 8 8, crosshair";
function ponCursor() { const cv = $("cv"); if (cv) cv.style.cursor = herr === "sel" || herr === "similar" ? "default" : herr === "mano" ? "grab" : herr === "pagina" ? "move" : CRUZ; }
/* modos de la herramienta Polyline, como en Vectorworks (la U pasa al siguiente) */
const MODOS_POLI = [
  ["esquina", "Corner Vertex Mode", '<path d="M3 18L9 6l6 12 6-12"/><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="18" r="1.4"/>'],
  ["bezier", "Bezier Vertex Mode", '<path d="M3 19C7 4 17 4 21 19"/><path d="M3 19L12 5l9 14" stroke-dasharray="1.5 1.5"/><circle cx="12" cy="5" r="1.4"/>'],
  ["cubica", "Cubic Vertex Mode", '<path d="M3 17c3-9 6-9 9 0s6 9 9 0"/><circle cx="7.5" cy="10.3" r="1.4"/><circle cx="16.5" cy="17.7" r="1.4"/>'],
  ["tangente", "Tangent Arc Mode", '<path d="M3 18h8a7 7 0 007-7V5"/><circle cx="11" cy="18" r="1.4"/>'],
  ["puntoarco", "Point on Arc Mode", '<path d="M4 18A9 9 0 0120 18"/><circle cx="4" cy="18" r="1.4"/><circle cx="12" cy="9" r="1.4"/><circle cx="20" cy="18" r="1.4"/>'],
  ["arcov", "Arc Vertex Mode", '<path d="M3 19V12a7 7 0 017-7h11"/><path d="M3 5h0" /><path d="M3 12V5h7" stroke-dasharray="1.5 1.5"/>'],
];
const modoPoli = () => herr === "polilinea" ? (opt.modoPoli || "esquina") : "esquina";
let arcoM = null;                                   // Point on Arc: el punto intermedio ya marcado
// vértices de un arco de circunferencia (centro c, radio r, desde a0 barriendo ba grados) como vértices de arco + esquinas
function verticesArco(c, r, a0, ba) {
  const m = Math.max(1, Math.ceil(Math.abs(ba) / 90 - 1e-9)), st = ba / m, out = [];
  for (let k = 0; k < m; k++) {
    const am = rad(a0 + st * (k + 0.5)), d = r / Math.cos(rad(st / 2)), e = rad(a0 + st * (k + 1));
    out.push([c[0] + d * Math.cos(am), c[1] + d * Math.sin(am), "arco", r3(r)], [c[0] + r * Math.cos(e), c[1] + r * Math.sin(e)]);
  }
  return out;
}
// lo que añade a la polilínea en curso un clic en p, según el modo
function verticesPoli(p) {
  const md = modoPoli(), A = pts[pts.length - 1], q = [p[0], p[1]];
  if (!A || md === "esquina") return [q];
  if (md === "bezier" || md === "cubica") return [[p[0], p[1], md]];
  if (md === "arcov") return [[p[0], p[1], "arco", opt.radioPoli || 0]];
  if (md === "tangente") {
    if (pts.length < 2) return [q];
    const B0 = pts[pts.length - 2]; let tx = A[0] - B0[0], ty = A[1] - B0[1]; const lt = Math.hypot(tx, ty); if (lt < 1e-9) return [q]; tx /= lt; ty /= lt;
    const cx = p[0] - A[0], cy = p[1] - A[1], L = Math.hypot(cx, cy); if (L < 1e-9) return [q];
    const phi = Math.atan2(tx * cy - ty * cx, tx * cx + ty * cy); if (Math.abs(phi) < 1e-4) return [q];
    const r = L / (2 * Math.abs(Math.sin(phi))), s = Math.sign(phi), c = [A[0] - s * ty * r, A[1] + s * tx * r];
    return verticesArco(c, r, grad(Math.atan2(A[1] - c[1], A[0] - c[0])), grad(2 * phi)).map((v, i, l) => i === l.length - 1 ? q : v);
  }
  if (md === "puntoarco") {
    if (!arcoM) return [q];
    const M2 = arcoM, ax = A[0], ay = A[1], bx = M2[0], by = M2[1], cx = p[0], cy = p[1], d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-9) return [q];
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d, uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    const c = [ux, uy], r = dist(c, A), a0 = grad(Math.atan2(ay - uy, ax - ux)), ccw = q2 => ((grad(Math.atan2(q2[1] - uy, q2[0] - ux)) - a0) % 360 + 360) % 360;
    const aB = ccw(p), aM = ccw(M2), ba = aM < aB ? aB : aB - 360;
    return verticesArco(c, r, a0, ba).map((v, i, l) => i === l.length - 1 ? q : v);
  }
  return [q];
}
function pintaModo() {
  const m = $("modo"); let h = "";
  if (herr === "polreg") h = 'Sides <input id="oLados" value="' + opt.lados + '">';
  if (herr === "rectr") h = 'Radius <input id="oRadio" value="' + opt.radio + '">';
  if (herr === "desfase") h = 'Offset <input id="oDesfase" value="' + opt.desfase + '">';
  if (herr === "espejo" || herr === "rotar") h = '<label><input type="checkbox" id="oDup"' + (opt.duplicar ? " checked" : "") + '> Duplicate</label>';
  if (herr === "similar") {
    const sets = opt.simSets || {};
    h = '<span class="mbs">' + [["todo", "Select any Object", '<rect x="3" y="5" width="7" height="6"/><circle cx="17" cy="8" r="3"/><rect x="3" y="14" width="7" height="6"/><circle cx="17" cy="17" r="3"/>'], ["sel", "Current Selection", '<rect x="2" y="3" width="20" height="18" stroke-dasharray="2 2"/><rect x="5" y="7" width="5" height="4"/><rect x="5" y="14" width="5" height="4"/><circle cx="16" cy="12" r="2.5"/>']].map(([k, t, svg]) => '<button class="mb" data-ms="' + k + '" title="' + t + '" aria-pressed="' + (modoSim() === k) + '"><svg viewBox="0 0 24 24">' + svg + '</svg></button>').join("") + '</span>' +
      ' <button class="btn" id="bSimPref">Preferences…</button> <select id="selSimSet" title="Settings"><option value="">Active Settings</option>' + Object.keys(sets).map(n => '<option>' + esc(n) + '</option>').join("") + '</select>';
  }
  if (herr === "polilinea") h = '<span class="mbs">' + MODOS_POLI.map(([k, t, svg]) => '<button class="mb" data-mp="' + k + '" title="' + t + ' (U: next mode)" aria-pressed="' + (modoPoli() === k) + '"><svg viewBox="0 0 24 24">' + svg + '</svg></button>').join("") + '</span>' +
    (modoPoli() === "arcov" ? ' Radius <input id="oRadioPoli" value="' + nfmt(opt.radioPoli || 0) + '" title="0 = as large as possible">' : "");
  if (BIM.HERRS.includes(herr)) h = BIM.modo(herr) || "";
  if (HX[herr] && HX[herr].modo) h = HX[herr].modo();
  m.innerHTML = h; ataModoHX(m);
  if (BIM.HERRS.includes(herr)) BIM.ataModo(m);
  m.querySelectorAll("[data-ms]").forEach(b => b.onclick = () => { opt.modoSim = b.dataset.ms; guardaOpt(); pintaModo(); ayuda(); });
  if ($("bSimPref")) $("bSimPref").onclick = prefSimilar;
  if ($("selSimSet")) $("selSimSet").onchange = () => { const n = $("selSimSet").value; if (n && (opt.simSets || {})[n]) { opt.sim = Object.assign({}, opt.simSets[n]); guardaOpt(); toast("Settings «" + n + "» active"); } };
  m.querySelectorAll("[data-mp]").forEach(b => b.onclick = () => { opt.modoPoli = b.dataset.mp; guardaOpt(); arcoM = null; pintaModo(); actualizaTmp(); });
  if ($("oRadioPoli")) $("oRadioPoli").onchange = () => { const v = pnum($("oRadioPoli").value); if (isFinite(v) && v >= 0) { opt.radioPoli = v; guardaOpt(); } };
  const ata = (id, k) => { const i = $(id); if (i) i.onchange = () => { opt[k] = i.type === "checkbox" ? i.checked : parseFloat(i.value.replace(",", ".")) || opt[k]; guardaOpt(); }; };
  ata("oLados", "lados"); ata("oRadio", "radio"); ata("oDesfase", "desfase"); ata("oDup", "duplicar");
}
function ayuda() {
  const t = {sel: "Click to select · drag to move · drag a marquee for several · double tap: edit text, group or viewport", mano: "Drag to pan",
    linea: pts.length ? "Next point (or type length, angle)" : "Start point", polilinea: !pts.length ? "Start point" : modoPoli() === "puntoarco" ? (arcoM ? "End of the arc" : "A point on the arc") : modoPoli() === "tangente" && pts.length < 2 ? "Next point (the tangent arc starts on the next segment)" : "Next point · click the start point to close · double tap or Enter to finish", poligono: pts.length ? "Next point · double tap or Enter to close" : "Start point",
    rect: pts.length ? "Opposite corner (or type width;height)" : "First corner", rectr: pts.length ? "Opposite corner" : "First corner", ovalo: pts.length ? "Opposite corner" : "First corner", circulo: pts.length ? "Radius" : "Center", polreg: pts.length ? "A vertex" : "Center",
    arco: ["Center", "Start (radius)", "End"][pts.length] || "", texto: "Click where the text goes", cota: ["First point", "Second point", "Place the dimension line"][pts.length] || "", cotaal: ["First point", "Second point", "Place the dimension line"][pts.length] || "",
    cadena: !cadena ? (pts.length ? "Second point" : "First point") : cadena._situar ? "Place the dimension line" : "More points · double tap or Enter to finish",
    recortar: "Click the segment to trim", desfase: pts.length ? "Click the side for the offset" : "Click the line or shape to offset", espejo: pts.length ? "Second point of the mirror axis" : "First point of the mirror axis (with the objects selected)",
    rotar: ["Rotation center (with the objects selected)", "Reference point", "Rotation (or type the angle)"][pts.length] || "", cuentagotas: "Click the object to pick up class and attributes", similar: (modoSim() === "sel" ? "Current Selection: click an object to keep only the similar ones" : "Click an object to select all the similar ones") + " · Shift: add to the selection", viewport: pts.length ? "Opposite corner of the viewport" : "First corner of the viewport on the sheet"}[herr] || "";
  if (herr === "recvp") { $("ayuda").textContent = "Corners of the crop on the sheet · double click, Enter or the first corner to finish · Esc: cancel"; return; }
  if (herr === "pagina") { $("ayuda").textContent = (vista.tipo === "capa" ? "Drag to move the page over the drawing · size and orientation: File › Page Setup…" : "The page only moves on a design layer") + " · Esc: cancel"; return; }
  if (HX[herr]) { $("ayuda").textContent = HX[herr].ayuda() + " · Esc: cancel"; return; }
  $("ayuda").textContent = (BIM.ayudaDe(herr) || t) + (MODS[herr] || "");
}
// modificadores de cada herramienta (siempre a la vista, abajo)
const MODS_DIB = " · Shift: ortho · Tab or type: exact values · Space+drag: pan · Esc/X: cancel";
const MODS = {sel: " · Shift+click: add · Alt+drag: duplicate · ⌘K: lock · Space+drag or two fingers: pan · pinch or ⌘+wheel: zoom", mano: "",
  linea: MODS_DIB, rect: MODS_DIB, rectr: MODS_DIB, ovalo: MODS_DIB, circulo: MODS_DIB, polreg: MODS_DIB, arco: MODS_DIB, cota: MODS_DIB, cotaal: MODS_DIB, cadena: MODS_DIB, poligono: MODS_DIB, viewport: MODS_DIB,
  polilinea: " · U: next vertex mode" + MODS_DIB, muro: MODS_DIB, escalera: MODS_DIB, abertura: " · Esc/X: cancel", espacio: "", recortar: " · ⌘T", espejo: " · first select what to mirror", rotar: " · first select what to rotate",
  similar: " · Preferences… to choose what counts as similar", texto: " · ⌘+Enter or click outside: finish"};
function info() {
  const cur = cursorUlt ? aEdit(...cursorUlt) : null, papel = vista.tipo === "hoja" && !anot;
  $("info").textContent = (vista.tipo === "hoja" ? "Sheet " + (hojaAct() || {}).n + (anot ? " · " + (anot.vp.n || "viewport") + " 1:" + anot.vp.escala : "") : capaAct().n + " · 1:" + escalaAct()) + (cur ? " · X " + (papel ? cur[0].toFixed(1) : (cur[0] / 1000).toFixed(3)) + "  Y " + (papel ? cur[1].toFixed(1) + " mm" : (cur[1] / 1000).toFixed(3) + " m") : "");
}

/* ---- coordenadas, imán */
function aEdit(px, py) { const m = aM(px, py); return anot ? geoVP(anot.vp).Minv(m) : m; }
function escPx() { return anot ? z / anot.vp.escala : z; }
function objetosVisiblesEdit() {
  if (anot) { const out = []; for (const c of capasDeVP(anot.vp)) out.push(...c.objetos); out.push(...(anot.vp.anotaciones || [])); return out; }
  if (vista.tipo === "hoja") return (hojaAct().objetos || []).filter(o => !o.caj);
  const out = []; for (const c of D.capas) if (estadoCapa(c).iman) out.push(...c.objetos.filter(o => estadoClase(o).iman)); return out;
}
/* ---- Select Similar (como en Vectorworks): clic en un objeto → se seleccionan todos los que coinciden en lo marcado en Preferences.
   Modos: Select any Object / Current Selection (solo entre lo ya seleccionado). Mayúsculas: añade a la selección. Ajustes guardables. */
const SIM_GRUPOS = [
  ["Other Attributes", [["tipo", "Object Type"], ["clase", "Class"], ["simbolo", "Symbol Definition"], ["nombre", "Name"], ["espacio", "Space Name"]]],
  ["Fill Attributes", [["relleno", "Fill Style"], ["rellenoColor", "Fill Fore Color"]]],
  ["Pen Attributes", [["pluma", "Pen Fore Color"], ["linea", "Line Type"], ["grosor", "Line Thickness"]]],
  ["Text Attributes", [["tamano", "Size"], ["estilo", "Style (bold, italic)"], ["alin", "Alignment"]]],
];
const modoSim = () => opt.modoSim || "todo";
const simOpt = () => opt.sim || {tipo: true, clase: true};
function rasgoSim(o, k) {
  const a = atrib(o), r = a.relleno;
  switch (k) {
    case "tipo": return o.t === "polilinea" ? "polilinea" + (o.cerrada ? "c" : "") : o.t;
    case "clase": return o.clase || "l-0.05";
    case "simbolo": return o.t === "simbolo" ? o.nombre || "" : "";
    case "nombre": return o.t === "simbolo" ? "" : o.nombre || "";
    case "espacio": return o.espacio || "";
    case "relleno": return !r ? "none" : r.trama ? "hatch:" + r.trama : r.patron ? "pattern" : "solid";
    case "rellenoColor": return r && r.color ? r.color.join() : "";
    case "pluma": return (a.pluma || [0, 0, 0]).join();
    case "linea": return a.linea || "solid";
    case "grosor": return String(a.lw);
    case "tamano": return o.t === "texto" || o.t === "cota" ? String(o.pt || 6) : "";
    case "estilo": return o.t === "texto" ? (o.negrita ? "b" : "") + (o.cursiva ? "i" : "") : "";
    case "alin": return o.t === "texto" ? o.alin || "izq" : "";
  }
  return "";
}
function seleccionaSimilares(p, ev) {
  const o = tocaObj(p); if (!o) { toast("Click an object"); return; }
  const S = simOpt(), claves = Object.keys(S).filter(k => S[k] && SIM_GRUPOS.some(g => g[1].some(x => x[0] === k)));
  const ref = claves.map(k => rasgoSim(o, k));
  const base = modoSim() === "sel" && selec.size ? [...selec] : listaEdit().filter(x => !x.caj && estadoClase(x, anot && anot.vp).mod);
  const iguales = base.filter(x => claves.every((k, i) => rasgoSim(x, k) === ref[i]));
  if (!(ev && ev.shiftKey)) selec.clear();
  for (const x of iguales) selec.add(x); selec.add(o);
  pintaPaletas(); pedir(); toast(iguales.length + " similar object" + (iguales.length === 1 ? "" : "s") + " selected");
}
async function prefSimilar() {
  const S = simOpt();
  const html = SIM_GRUPOS.map(([g, l]) => '<div style="margin-top:6px"><b>' + g + '</b></div>' + l.map(([k, t]) => '<label><input type="checkbox" name="' + k + '"' + (S[k] ? " checked" : "") + '> ' + t + '</label>').join("")).join("") +
    '<label>Save these settings as<input name="_nom" placeholder="(optional name)"></label>' + (Object.keys(opt.simSets || {}).length ? '<label>Delete saved settings<select name="_borra"><option value=""></option>' + Object.keys(opt.simSets).map(n => '<option>' + esc(n) + '</option>').join("") + '</select></label>' : "");
  const r = await dialogo("Select Similar Preferences", html, [["Cancel", null], ["OK", 1]]); if (!r) return;
  const n = {}; for (const [, l] of SIM_GRUPOS) for (const [k] of l) n[k] = !!r.f[k];
  opt.sim = n; opt.simSets = opt.simSets || {};
  if (r.f._nom && r.f._nom.trim()) opt.simSets[r.f._nom.trim()] = Object.assign({}, n);
  if (r.f._borra) delete opt.simSets[r.f._borra];
  guardaOpt(); pintaModo();
}
/* ---- Snapping (como el «Snapping set» de Vectorworks): cada tipo se enciende o apaga; doble clic o pulsación larga: sus ajustes */
const SNAPS = [["rejilla", "Snap to Grid", "#"], ["objeto", "Snap to Object", "◻"], ["angulo", "Snap to Angle", "∠"], ["interseccion", "Snap to Intersection", "✕"], ["inteligente", "Smart Points", "⊥"], ["distancia", "Snap to Distance", "÷"], ["tangente", "Snap to Tangent", "◠"]];
function snapOpt() { return Object.assign({rejilla: false, paso: 100, objeto: true, angulo: true, anguloPaso: 45, interseccion: true, inteligente: true, distancia: true, divisiones: 2, tangente: true}, opt.snap || {}); }
function pintaSnaps() {
  const el = $("snaps"); if (!el) return; const o = snapOpt();
  el.innerHTML = '<button class="sn' + (iman ? "" : " off") + '" data-s="_" title="Suspend Snapping">' + (iman ? "Snap" : "Snap off") + '</button>' + SNAPS.map(([k, t, ic]) => '<button class="sn' + (o[k] && iman ? " on" : "") + '" data-s="' + k + '" title="' + t + (k === "distancia" ? " (1/" + o.divisiones + ")" : k === "rejilla" ? " (" + nfmt(o.paso) + " mm)" : k === "angulo" ? " (" + o.anguloPaso + "°)" : "") + ' · double-click: settings">' + ic + (k === "distancia" ? "<small>" + o.divisiones + "</small>" : "") + '</button>').join("");
  el.querySelectorAll(".sn").forEach(b => {
    const k = b.dataset.s;
    b.onclick = () => { if (b._largo) { b._largo = false; return; } if (k === "_") iman = !iman; else { const o = snapOpt(); o[k] = !o[k]; opt.snap = o; guardaOpt(); } pintaSnaps(); };
    if (["rejilla", "angulo", "distancia"].includes(k)) { b.ondblclick = () => ajusteSnap(k); let t; b.onpointerdown = () => { t = setTimeout(() => { b._largo = true; ajusteSnap(k); }, 550); }; b.onpointerup = b.onpointerleave = () => clearTimeout(t); b.oncontextmenu = ev => { ev.preventDefault(); ajusteSnap(k); }; }
  });
}
async function ajusteSnap(k) {
  const o = snapOpt();
  const def = {distancia: ["Snap to Distance", [["divisiones", "Divide each segment into (parts; 2 = midpoint)", o.divisiones]]], rejilla: ["Snap to Grid", [["paso", "Grid spacing (mm)", o.paso]]], angulo: ["Snap to Angle", [["anguloPaso", "Angle increment (°): 0/90 always", o.anguloPaso]]]}[k];
  const r = await pideNum(def[0], def[1]); if (!r) return;
  const v = r[def[1][0][0]]; if (!(v > 0)) return;
  o[def[1][0][0]] = k === "distancia" ? Math.max(2, Math.round(v)) : v; o[k] = true; opt.snap = o; guardaOpt(); pintaSnaps();
}
function imanar(p) {
  if (!iman) return null;
  const S = snapOpt();
  const tol = 12 / escPx(); let mejor = null, md = tol;
  const prueba = (q, tipo) => { const d = dist(p, q); if (d < md) { md = d; mejor = {p: [q[0], q[1]], tipo}; } };
  const segs = [];
  for (const o of objetosVisiblesEdit()) {
    if (arrastre && arrastre.mover && selec.has(o) || Ref.excluye(o)) continue;
    const c = cajaObj(o); if (p[0] < c[0] - tol * 4 || p[0] > c[2] + tol * 4 || p[1] < c[1] - tol * 4 || p[1] > c[3] + tol * 4) continue;
    if (S.objeto) { for (const q of puntosObj(o)) prueba(q, "extremo"); if (o.t === "circulo" || o.t === "arco" || o.t === "ovalo") prueba(o.c, "centro"); else { const g = (o.t === "polilinea" && o.cerrada) || o.t === "rect" ? centroide(o) : null; if (g) prueba(g, o.t === "rect" ? "centro" : "gravedad"); } }
    if (S.distancia) for (const q of divisionesObj(o, S.divisiones)) prueba(q.p, S.divisiones === 2 ? "medio" : "division");
    for (const [a, b] of segmentosObj(o)) if (distSeg(p, a, b) < tol * 3) segs.push([a, b]);
  }
  // lo que se está dibujando también engancha: su punto de inicio (para cerrar), sus vértices, medios y cruces (como en Vectorworks)
  if (pts.length && (herr === "polilinea" || herr === "poligono" || herr === "linea" || herr === "cadena" || herr === "muro" || herr === "escalera" || HX[herr] && HX[herr].fin)) {
    const prov = {t: "polilinea", v: pts, cerrada: false};
    if (S.objeto) pts.forEach((q, i) => { if (i < pts.length - 1 && (!q[2] || q[2] === "cubica" || i === 0)) prueba(q, i === 0 && herr !== "linea" && herr !== "cadena" ? "inicio" : "extremo"); });
    if (S.distancia && pts.length >= 2) for (const q of divisionesObj(prov, S.divisiones)) prueba(q.p, S.divisiones === 2 ? "medio" : "division");
    for (const [a, b] of segmentosObj(prov)) if (distSeg(p, a, b) < tol * 3) segs.push([a, b]);
  }
  if (S.interseccion) for (let i = 0; i < segs.length && i < 200; i++) for (let j = i + 1; j < segs.length && j < 200; j++) { const c = cruce(...segs[i], ...segs[j]); if (c) prueba(c, "cruce"); }
  // con un punto ya puesto: perpendicular y tangente desde él (como los «smart points» de Vectorworks)
  if (pts.length) {
    const u = pts[pts.length - 1];
    if (S.inteligente) for (const [a, b] of segs) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; if (!L) continue; const t = ((u[0] - a[0]) * dx + (u[1] - a[1]) * dy) / L; if (t < -1e-9 || t > 1 + 1e-9) continue; const F = [a[0] + t * dx, a[1] + t * dy]; if (dist(F, u) > 1e-6) prueba(F, "perpendicular"); }
    if (S.tangente) for (const o of objetosVisiblesEdit()) {
      if (o.t !== "circulo" && o.t !== "arco") continue; const d = dist(u, o.c); if (d <= o.r + 1e-9 || Math.abs(d - o.r) > d) continue;
      const base = Math.atan2(u[1] - o.c[1], u[0] - o.c[0]), al = Math.acos(o.r / d);
      for (const g of [base + al, base - al]) { const T2 = [o.c[0] + o.r * Math.cos(g), o.c[1] + o.r * Math.sin(g)]; if (o.t === "arco") { const ang = ((grad(g) - o.ini) % 360 + 360) % 360; if (ang > o.barrido + 1e-6) continue; } prueba(T2, "tangente"); }
    }
  }
  if (!mejor && segs.length && S.objeto) { let md2 = tol * 0.7; for (const [a, b] of segs) { const d = distSeg(p, a, b); if (d < md2) { md2 = d; const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); mejor = {p: [a[0] + t * dx, a[1] + t * dy], tipo: "sobre"}; } } }
  if (!mejor && S.inteligente) {
    const lejos = 160 / escPx(); let md3 = tol * 0.6;
    for (const o of objetosVisiblesEdit()) {
      const c = cajaObj(o); if (p[0] < c[0] - lejos || p[0] > c[2] + lejos || p[1] < c[1] - lejos || p[1] > c[3] + lejos) continue;
      for (const [a, b] of segmentosObj(o)) { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-9) continue; const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (L * L); if (t >= 0 && t <= 1) continue; const F = [a[0] + t * dx, a[1] + t * dy], d = dist(p, F), fuera = t < 0 ? -t * L : (t - 1) * L; if (d < md3 && fuera < lejos) { md3 = d; mejor = {p: F, tipo: "prolongacion"}; } }
    }
  }
  if ((!mejor || mejor.tipo === "sobre") && pts.length && S.angulo) {
    const u = pts[pts.length - 1];
    if (Math.abs(p[0] - u[0]) < tol * 0.6) mejor = {p: [u[0], p[1]], tipo: "vertical"};
    else if (Math.abs(p[1] - u[1]) < tol * 0.6) mejor = {p: [p[0], u[1]], tipo: "horizontal"};
    else if (S.anguloPaso && S.anguloPaso < 90) {
      // ángulos alternativos (p. ej. 45°): si el cursor va casi en esa dirección, se ajusta conservando la distancia
      const a = Math.atan2(p[1] - u[1], p[0] - u[0]), L = dist(p, u), g = rad(S.anguloPaso), aa = Math.round(a / g) * g, q = [u[0] + L * Math.cos(aa), u[1] + L * Math.sin(aa)];
      if (dist(p, q) < tol * 0.6) mejor = {p: q, tipo: "angulo", ang: Math.round(grad(aa))};
    }
  }
  if (!mejor && S.rejilla && S.paso > 0) mejor = {p: [Math.round(p[0] / S.paso) * S.paso, Math.round(p[1] / S.paso) * S.paso], tipo: "rejilla"};
  return mejor;
}
function divisionesObj(o, n) {
  const out = []; if (!(n >= 2)) return out;
  if (o.t === "simbolo" || o.t === "tabla" || o.t === "texto" || o.t === "imagen") return out;
  if (o.t === "grupo") { for (const x of o.objetos) out.push(...divisionesObj(x, n)); return out; }
  for (const t of recorrido(o).T) {
    if (t.l) for (let k = 1; k < n; k++) out.push({p: [t.l[0][0] + (t.l[1][0] - t.l[0][0]) * k / n, t.l[0][1] + (t.l[1][1] - t.l[0][1]) * k / n]});
    else if (t.a) for (let k = 1; k < n; k++) { const g = rad(t.a.a0 + t.a.ba * k / n); out.push({p: [t.a.c[0] + t.a.r * Math.cos(g), t.a.c[1] + t.a.r * Math.sin(g)]}); }
    else if (t.b) for (let k = 1; k < n; k++) out.push({p: ptBez(t.b, k / n)});
  }
  return out;
}
function conOrto(p) { if (!orto || !pts.length) return p; const u = pts[pts.length - 1], dx = p[0] - u[0], dy = p[1] - u[1]; return Math.abs(dx) > Math.abs(dy) ? [p[0], u[1]] : [u[0], p[1]]; }
function puntoCursor(px, py) { let p = aEdit(px, py); snapPt = imanar(p); if (snapPt && (snapPt.tipo !== "sobre" || !orto)) p = snapPt.p; else p = conOrto(p); return p; }

/* ---- objetos nuevos */
function nuevoObj(o) { const r = Object.assign({}, o); if (!r.clase) r.clase = $("selClase").value || "l-0.05"; for (const k of ["lw", "linea", "pluma", "relleno"]) if (defAtr[k] !== undefined && r[k] === undefined && !(k === "relleno" && !["rect", "circulo", "ovalo", "polilinea"].includes(r.t))) r[k] = clon(defAtr[k]); return r; }
function objTemporal(p) {
  if (BIM.HERRS.includes(herr)) return BIM.temporal(p);
  if (HX[herr]) return HX[herr].tmp(p);
  if (!pts.length) return null;
  const u = pts[pts.length - 1];
  switch (herr) {
    case "linea": return [nuevoObj({t: "linea", a: u, b: p})];
    case "polilinea": { const prev = [nuevoObj({t: "polilinea", v: pts.concat(verticesPoli(p)), cerrada: false})]; if (modoPoli() === "puntoarco" && arcoM) prev.push({t: "linea", clase: "l-dotted", a: pts[pts.length - 1], b: arcoM}); return prev; }
    case "poligono": return [nuevoObj({t: "polilinea", v: pts.concat([p]), cerrada: true})];
    case "rect": case "rectr": { const o = nuevoObj({t: "rect", a: [Math.min(pts[0][0], p[0]), Math.min(pts[0][1], p[1])], b: [Math.max(pts[0][0], p[0]), Math.max(pts[0][1], p[1])]}); if (herr === "rectr") o.r = opt.radio; return [o]; }
    case "ovalo": return [nuevoObj({t: "ovalo", c: [(pts[0][0] + p[0]) / 2, (pts[0][1] + p[1]) / 2], rx: Math.abs(p[0] - pts[0][0]) / 2, ry: Math.abs(p[1] - pts[0][1]) / 2, giro: 0})];
    case "circulo": return [nuevoObj({t: "circulo", c: pts[0], r: dist(pts[0], p)})];
    case "polreg": { const n = Math.max(3, Math.round(opt.lados)), r = dist(pts[0], p), a0 = Math.atan2(p[1] - pts[0][1], p[0] - pts[0][0]); return [nuevoObj({t: "polilinea", cerrada: true, v: Array.from({length: n}, (_, i) => [pts[0][0] + r * Math.cos(a0 + 2 * Math.PI * i / n), pts[0][1] + r * Math.sin(a0 + 2 * Math.PI * i / n)])})]; }
    case "arco": if (pts.length === 1) return [nuevoObj({t: "linea", a: pts[0], b: p})]; { const r = dist(pts[0], pts[1]), a0 = grad(Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0])), a1 = grad(Math.atan2(p[1] - pts[0][1], p[0] - pts[0][0])); return [nuevoObj({t: "arco", c: pts[0], r, ini: a0, barrido: ((a1 - a0) % 360 + 360) % 360 || 360})]; }
    case "cota": case "cotaal": if (pts.length === 1) return [{t: "linea", clase: "Dimension", a: pts[0], b: p}]; return [cotaDe(pts[0], pts[1], p, herr === "cotaal")];
    case "recvp": return [{t: "polilinea", clase: "l-0.05", cerrada: true, v: pts.concat([p]), relleno: null}];
    case "viewport": return [{t: "rect", clase: "l-0.05", a: pts[0], b: p, relleno: null}];
    case "espejo": { if (!selec.size) return null; const m = M.simetria(pts[0], p); return [{t: "linea", clase: "l-dashed", a: pts[0], b: p}].concat([...selec].filter(o => !o.recorte).map(o => transformar(clon(o), m))); }
    case "rotar": { if (pts.length < 2 || !selec.size) return [{t: "linea", clase: "l-dashed", a: pts[0], b: p}]; const a = grad(Math.atan2(p[1] - pts[0][1], p[0] - pts[0][0]) - Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0])); const m = M.girar(pts[0], a); return [...selec].filter(o => !o.recorte).map(o => transformar(clon(o), m)); }
  }
  return null;
}
/* ---- barra de datos flotante (como la «Floating Data Bar» de Vectorworks): medidas en directo junto al cursor o al lápiz;
   se escribe una medida (teclado o tocando el campo), Tab pasa al siguiente, Enter/✓ pone el punto, Esc/×/X cancela */
const DIBUJO = ["medir", "moverpts", "rampa", "barandilla", "cubierta", "eje", "pilar", "viga", "forjado", "pendiente", "ruptura", "detalle", "muro", "escalera", "linea", "polilinea", "poligono", "rect", "rectr", "ovalo", "circulo", "polreg", "arco", "cota", "cotaal", "cadena", "viewport", "espejo", "rotar"];
let datos = {campos: [], fijos: {}, pos: null, foco: false};
function camposDatos() {
  if (!DIBUJO.includes(herr)) return [];
  if (!pts.length && !(herr === "cadena" && cadena)) return [["X", "X"], ["Y", "Y"]];
  if (["rect", "rectr", "ovalo", "viewport", "detalle"].includes(herr)) return [["DX", "ΔX"], ["DY", "ΔY"]];
  if (herr === "circulo" || herr === "polreg") return [["R", "R"]];
  if (herr === "arco" && pts.length >= 2) return [["B", "Arc"]];
  if (herr === "rotar" && pts.length >= 2) return [["A", "A"]];
  return [["L", "L"], ["A", "A"]];
}
// valores en directo a partir del cursor
function valoresDatos(p) {
  const v = {}; if (!p) return v;
  if (!pts.length) { v.X = p[0]; v.Y = p[1]; return v; }
  const u = herr === "cadena" && cadena ? cadena.pts[cadena.pts.length - 1] : pts[pts.length - 1], dx = p[0] - u[0], dy = p[1] - u[1];
  v.L = Math.hypot(dx, dy); v.A = ((grad(Math.atan2(dy, dx)) % 360) + 360) % 360; v.DX = dx; v.DY = dy; v.R = dist(pts[0], p);
  if (herr === "arco" && pts.length >= 2) { const a0 = grad(Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0])), a1 = grad(Math.atan2(p[1] - pts[0][1], p[0] - pts[0][0])); v.B = ((a1 - a0) % 360 + 360) % 360; }
  if (herr === "rotar" && pts.length >= 2) v.A = grad(Math.atan2(p[1] - pts[0][1], p[0] - pts[0][0]) - Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]));
  return v;
}
// el punto que resulta de lo escrito (lo que no se ha escrito lo pone el cursor)
function puntoDatos(p) {
  const f = datos.fijos, v = valoresDatos(p || (pts.length ? pts[pts.length - 1] : [0, 0]));
  if (!pts.length) return [f.X !== undefined ? f.X : v.X, f.Y !== undefined ? f.Y : v.Y];
  const u = herr === "cadena" && cadena ? cadena.pts[cadena.pts.length - 1] : pts[pts.length - 1];
  if (f.DX !== undefined || f.DY !== undefined) { const dx = f.DX !== undefined ? (v.DX < 0 && f.DX > 0 ? -f.DX : f.DX) : v.DX, dy = f.DY !== undefined ? (v.DY < 0 && f.DY > 0 ? -f.DY : f.DY) : v.DY; return [u[0] + dx, u[1] + dy]; }
  if (f.R !== undefined) { const a = rad(v.A || 0); return [pts[0][0] + f.R * Math.cos(a), pts[0][1] + f.R * Math.sin(a)]; }
  if (f.B !== undefined) { const r = dist(pts[0], pts[1]), a0 = Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) + rad(f.B); return [pts[0][0] + r * Math.cos(a0), pts[0][1] + r * Math.sin(a0)]; }
  if (herr === "rotar" && f.A !== undefined) { const a = Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) + rad(f.A); return [pts[0][0] + 1000 * Math.cos(a), pts[0][1] + 1000 * Math.sin(a)]; }
  const L = f.L !== undefined ? f.L : v.L, A = f.A !== undefined ? f.A : v.A;
  return [u[0] + L * Math.cos(rad(A)), u[1] + L * Math.sin(rad(A))];
}
function cotaViva() {
  const o = tmp[0]; if (!o) return; let a, b, txt;
  if (o.t === "linea") { a = o.a; b = o.b; txt = nfmt(dist(a, b)); }
  else if (o.t === "polilinea" && !o.cerrada) { a = o.v[o.v.length - 2]; b = o.v[o.v.length - 1]; txt = nfmt(dist(a, b)); }
  else if (o.t === "rect") { a = o.a; b = o.b; txt = nfmt(o.b[0] - o.a[0]) + " × " + nfmt(o.b[1] - o.a[1]); }
  else if (o.t === "circulo") { a = o.c; b = [o.c[0] + o.r, o.c[1]]; txt = "R " + nfmt(o.r); }
  else return;
  const p = ptVista([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  ctx.save(); ctx.font = "600 12px Helvetica, Arial"; const w = ctx.measureText(txt).width + 8;
  ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.fillRect(p[0] + 6, p[1] - 22, w, 17); ctx.fillStyle = "rgb(0,64,255)"; ctx.fillText(txt, p[0] + 10, p[1] - 9); ctx.restore();
}
function pintaDatos(px, py) {
  const el = $("datos"), cs = camposDatos();
  if (!cs.length) { el.hidden = true; datos.campos = []; return; }
  const clave = cs.map(c => c[0]).join() + (tipoPuntero !== "mouse" ? "+t" : "");
  if (clave !== datos.clave) {
    datos.campos = cs; datos.clave = clave; datos.fijos = {};
    el.innerHTML = cs.map(([k, et]) => '<label><span>' + et + '</span><input data-d="' + k + '" inputmode="decimal" autocomplete="off" enterkeyhint="done"></label>').join("") + (tipoPuntero !== "mouse" ? '<button class="dOk" title="Enter: place / finish">✓</button><button class="dX" title="Esc / X: cancel">×</button>' : "");
    el.querySelectorAll("input").forEach(i => {
      i.onfocus = () => { datos.foco = true; i.select(); };
      i.onblur = () => { datos.foco = false; };
      i.oninput = () => { const n = pnum(i.value); if (i.value.trim() !== "" && isFinite(n)) { datos.fijos[i.dataset.d] = n; i.classList.add("fijo"); } else { delete datos.fijos[i.dataset.d]; i.classList.remove("fijo"); } actualizaTmp(); };
      i.onkeydown = ev => {
        ev.stopPropagation();
        if (ev.key === "Enter") { ev.preventDefault(); aplicaDatos(); }
        else if (ev.key === "Escape") { ev.preventDefault(); i.blur(); cancelaAccion(); }
        else if (ev.key === "Tab") { ev.preventDefault(); const l = [...el.querySelectorAll("input")], k = (l.indexOf(i) + (ev.shiftKey ? -1 : 1) + l.length) % l.length; l[k].focus(); }
      };
    });
    if (el.querySelector(".dOk")) { el.querySelector(".dOk").onclick = () => aplicaDatos(true); el.querySelector(".dX").onclick = () => cancelaAccion(); }
  }
  el.hidden = false;
  const v = valoresDatos(cursorUlt ? (snapPt ? snapPt.p : conOrto(aEdit(...cursorUlt))) : null);
  el.querySelectorAll("input").forEach(i => { if (datos.fijos[i.dataset.d] === undefined && document.activeElement !== i && v[i.dataset.d] !== undefined) i.value = nfmt(v[i.dataset.d]); });
  if (!datos.foco) {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (tipoPuntero === "mouse" && px !== undefined) {   // ratón: sigue al cursor, abajo a la derecha (como en Vectorworks)
      el.style.left = Math.min(Math.max(4, px + 18), W - w - 4) + "px"; el.style.top = Math.min(Math.max(4, py + 18), H - h - 4) + "px";
    } else {                                              // lápiz o dedo: fija arriba en el centro, para no tocarla sin querer
      el.style.left = Math.max(4, (W - w) / 2) + "px"; el.style.top = "8px";
    }
  }
}
function actualizaTmp() { if (!pts.length || herr === "cadena") return pedir(); tmp = objTemporal(puntoDatos(cursorUlt ? (snapPt ? snapPt.p : conOrto(aEdit(...cursorUlt))) : null)); pedir(); }
function aplicaDatos(boton) {
  const hay = Object.keys(datos.fijos).length;
  if (!hay) { if (boton || ["polilinea", "poligono", "cadena"].includes(herr)) termina(); return; }
  const p = puntoDatos(cursorUlt ? (snapPt ? snapPt.p : conOrto(aEdit(...cursorUlt))) : null);
  datos.fijos = {}; datos.campos = []; datos.clave = "";
  if (herr === "rotar" && pts.length >= 2) { const a = pnum($("datos").querySelector("[data-d=A]").value); if (isFinite(a)) { marca(); aplicaTransfSel(M.girar(pts[0], a), opt.duplicar); pts = []; tmp = null; cambiado(); } }
  else if (herr === "cadena") clicCadena(p); else clic(p);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  pintaDatos(); ayuda(); pedir();
}
// cancelar la acción en curso (Esc, × o X): primero los puntos puestos; si no hay, vuelve a la herramienta de selección
function cancelaAccion(aSeleccion) {
  if (calib) { calib = null; }
  else if (colocar) { colocar = null; ponHerr("sel"); }
  else if (herr === "polilinea" && arcoM) { arcoM = null; }
  else if (pts.length || cadena) { pts = []; tmp = null; cadena = null; trazo = null; arcoM = null; if (aSeleccion) ponHerr("sel"); }
  else if (herr !== "sel") ponHerr("sel");
  else if (pilaGrupo.length) salirGrupo(); else if (anot) salirAnot(); else selec.clear();
  datos.fijos = {}; datos.campos = []; datos.clave = ""; cierraMenus(); pintaPaletas(); pintaDatos(); ayuda(); pedir();
}
function cotaDe(a, b, p, alineada) {
  if (alineada) { const L0 = dist(a, b) || 1, n = [-(b[1] - a[1]) / L0, (b[0] - a[0]) / L0]; return nuevoObj({t: "cota", clase: "Dimension", a, b, d: (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1], orient: "a", pt: 6}); }
  const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
  const or = dx >= dy * 4 ? "h" : dy >= dx * 4 ? "v" : (Math.abs(p[1] - (a[1] + b[1]) / 2) > Math.abs(p[0] - (a[0] + b[0]) / 2) ? "h" : "v");
  return nuevoObj({t: "cota", clase: "Dimension", a, b, d: or === "h" ? p[1] - a[1] : p[0] - a[0], orient: or, pt: 6});
}
function añade(o) { o.id = o.id || nid(); listaEdit().push(o); return o; }
async function clic(p, ev) {
  if (!colocar && BIM.HERRS.includes(herr)) { BIM.clic(p, ev); return; }
  if (!colocar && HX[herr]) { HX[herr].clic(p, ev); return; }
  if (colocar) { const f = colocar; colocar = null; marca(); const o = añade(f(p)); selec.clear(); selec.add(o); ponHerr("sel"); cambiado(); return; }
  if (herr === "texto") { marca(); const o = añade(nuevoObj({t: "texto", clase: $("selClase").value || "l-text", p, txt: "", pt: 6, alin: "izq"})); selec.clear(); selec.add(o); editaTextoEnSitio(o, true); return; }
  if (herr === "similar") { seleccionaSimilares(p, ev); return; }
  if (herr === "cuentagotas") { const o = tocaObj(p, true); if (!o) return; const at = {clase: o.clase}; for (const k of ["lw", "linea", "pluma", "relleno"]) at[k] = o[k]; if (selec.size) { marca(); for (const s of selec) { if (s.recorte) continue; s.clase = at.clase; for (const k of ["lw", "linea", "pluma", "relleno"]) { if (at[k] === undefined) delete s[k]; else s[k] = clon(at[k]); } } cambiado(); toast("Attributes applied to the selection"); } else { defAtr = {}; for (const k of ["lw", "linea", "pluma", "relleno"]) if (at[k] !== undefined) defAtr[k] = clon(at[k]); $("selClase").value = at.clase; pintaPaletas(); toast("New objects will use that class and attributes"); } return; }
  if (herr === "recortar") { recortarEn(p); return; }
  if (herr === "desfase") { if (!pts.length) { const o = tocaObj(p, true); if (!o || !["linea", "polilinea", "rect"].includes(o.t)) { toast("Click a line, polyline or rectangle"); return; } desfObj = o; pts.push(p); ayuda(); return; } desfaseHacia(desfObj, p); pts = []; ayuda(); return; }
  if (herr === "polilinea" || herr === "poligono") {
    // como en Vectorworks: un clic en el punto de inicio cierra la polilínea
    const cierra = pts.length >= 2 && dist(p, pts[0]) <= 3 / escPx();
    if (herr === "polilinea" && modoPoli() === "puntoarco" && pts.length && !arcoM && !cierra) { arcoM = [p[0], p[1]]; ayuda(); return; }
    const nuevos = herr === "polilinea" ? verticesPoli(cierra ? pts[0] : p) : [[p[0], p[1]]]; arcoM = null;
    if (cierra) { nuevos.pop(); pts.push(...nuevos); if (pts.length >= 3 || pts.some(v => v[2])) { marca(); añade(nuevoObj({t: "polilinea", v: pts.slice(), cerrada: true})); cambiado(); } pts = []; tmp = null; datos.fijos = {}; datos.campos = []; datos.clave = ""; pintaDatos(); ayuda(); pedir(); return; }
    pts.push(...nuevos); ayuda(); return;
  }
  const listo = {linea: 2, rect: 2, rectr: 2, ovalo: 2, circulo: 2, polreg: 2, arco: 3, cota: 3, cotaal: 3, viewport: 2, espejo: 2, rotar: 3}[herr];
  const objs = listo && pts.length + 1 >= listo ? objTemporal(p) : null;
  pts.push(p);
  if (listo && pts.length >= listo) {
    if (herr === "viewport") await nuevoViewport(pts[0], pts[1]);
    else if (herr === "espejo" || herr === "rotar") { if (selec.size) { marca(); const nuevos = objs.filter(o => o.t !== "linea" || o.clase !== "l-dashed" || herr === "rotar"); aplicaTransfSel(herr === "espejo" ? M.simetria(pts[0], pts[1]) : M.girar(pts[0], grad(Math.atan2(p[1] - pts[0][1], p[0] - pts[0][0]) - Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]))), opt.duplicar); cambiado(); } else toast("First select the objects to " + (herr === "espejo" ? "mirror" : "rotate")); }
    else if (objs && objs[0]) { marca(); const o = añade(objs[0]); if (o.t === "linea" && dist(o.a, o.b) < 1e-9) listaEdit().pop(); cambiado(); }
    pts = []; tmp = null;          // como en Vectorworks: cada línea es independiente (para encadenar, Polyline)
  }
  ayuda();
}
let desfObj = null;
function termina() {
  if (herr === "escalera") BIM.terminaEsc();
  if (HX[herr] && HX[herr].fin) HX[herr].fin();
  if (herr === "recvp") { terminaRecorte(); return; }
  if ((herr === "polilinea" && pts.length >= 2) || (herr === "poligono" && pts.length >= 3)) { marca(); añade(nuevoObj({t: "polilinea", v: pts.slice(), cerrada: herr === "poligono"})); cambiado(); }
  if (herr === "cadena" && cadena && cadena.pts.length >= 2) { marca(); delete cadena._situar; añade(cadena); cambiado(); }
  pts = []; tmp = null; cadena = null; arcoM = null; datos.fijos = {}; datos.campos = []; datos.clave = ""; pintaDatos(); ayuda(); pedir();
}
function clicCadena(p) {
  if (!cadena) { pts.push(p); if (pts.length < 2) return; cadena = nuevoObj({t: "cadena", clase: "Dimension", pts: pts.slice(), d: 0, orient: Math.abs(pts[1][0] - pts[0][0]) >= Math.abs(pts[1][1] - pts[0][1]) ? "h" : "v", pt: 6, _situar: true}); tmp = [cadena]; return; }
  if (cadena._situar) { cadena.d = cadena.orient === "h" ? p[1] - cadena.pts[0][1] : p[0] - cadena.pts[0][0]; delete cadena._situar; ayuda(); return; }
  cadena.pts.push(cadena.orient === "h" ? [p[0], p[1]] : [p[0], p[1]]); tmp = [cadena]; pedir();
}
function aplicaTransfSel(m, duplicar) {
  const lista = listaEdit(), nuevos = [];
  for (const o of [...selec]) { if (o.recorte || o.caj) continue; if (o.bloq && !duplicar) continue; if (duplicar) { const c = transformar(clon(o), m); c.id = nid(); delete c.bloq; lista.push(c); nuevos.push(c); } else { const i = lista.indexOf(o), r = transformar(o, m); if (i >= 0 && r !== o) lista[i] = r; } }
  if (duplicar) { selec.clear(); nuevos.forEach(o => selec.add(o)); }
}

/* ---- recortar: quita el trozo entre los cruces más cercanos al toque (líneas, polilíneas con arcos, rectángulos, círculos y arcos) */
// primitivas de un recorrido: {l:[a,b]} o {a:{c,r,a0,ba}} (ba con signo, grados)
function primDe(o) {
  if (o.t === "ovalo") { const p = ptsOvalo(o, 96); return {P: p.map((q, i) => ({l: [q, p[(i + 1) % p.length]]})), cerrado: true}; }
  const {T, cerrado} = recorrido(o); return {P: T.flatMap(t => t.l ? [{l: [t.l[0].slice(), t.l[1].slice()]}] : t.a ? [{a: Object.assign({}, t.a)}] : t.b ? ptsBez(t.b, 24).slice(1).map((q, i, A) => ({l: [i ? A[i - 1] : t.b[0].slice(), q]})) : []), cerrado};
}
function enPrim(pr, t) { if (pr.l) return [pr.l[0][0] + (pr.l[1][0] - pr.l[0][0]) * t, pr.l[0][1] + (pr.l[1][1] - pr.l[0][1]) * t]; const a = rad(pr.a.a0 + pr.a.ba * t); return [pr.a.c[0] + pr.a.r * Math.cos(a), pr.a.c[1] + pr.a.r * Math.sin(a)]; }
function tEnArco(A, p) { const ang = grad(Math.atan2(p[1] - A.c[1], p[0] - A.c[0])); if (Math.abs(A.ba) >= 360 - 1e-9) return (((ang - A.a0) % 360 + 360) % 360) / 360 * Math.sign(A.ba || 1) * (A.ba < 0 ? -1 : 1) || (((ang - A.a0) % 360 + 360) % 360) / 360; return A.ba >= 0 ? (((ang - A.a0) % 360 + 360) % 360) / A.ba : (((A.a0 - ang) % 360 + 360) % 360) / -A.ba; }
function tEnArcoCompleto(A, p) { const ang = grad(Math.atan2(p[1] - A.c[1], p[0] - A.c[0])); const d = A.ba >= 0 ? ((ang - A.a0) % 360 + 360) % 360 : ((A.a0 - ang) % 360 + 360) % 360; return d / Math.abs(A.ba); }
function corteCirculo(c, r, a, b) {            // recta a-b con círculo: parámetros t de la recta
  const d = [b[0] - a[0], b[1] - a[1]], f = [a[0] - c[0], a[1] - c[1]], A = d[0] * d[0] + d[1] * d[1], B = 2 * (f[0] * d[0] + f[1] * d[1]), C = f[0] * f[0] + f[1] * f[1] - r * r, disc = B * B - 4 * A * C;
  if (A < 1e-12 || disc < 0) return []; const s = Math.sqrt(disc); return [(-B - s) / (2 * A), (-B + s) / (2 * A)];
}
function cortesEntre(pr, q) {                  // parámetros t (0–1) sobre pr donde la corta q
  const out = [], dentro01 = t => t >= -1e-9 && t < 1 - 1e-7;
  if (pr.l && q.l) { const x = cruce(pr.l[0], pr.l[1], q.l[0], q.l[1]); if (x && dentro01(x[2])) out.push(x[2]); }
  else if (pr.l && q.a) { for (const t of corteCirculo(q.a.c, q.a.r, pr.l[0], pr.l[1])) { if (!dentro01(t)) continue; const u = tEnArcoCompleto(q.a, enPrim(pr, t)); if (u >= -1e-7 && u <= 1 + 1e-7) out.push(t); } }
  else if (pr.a && q.l) { for (const t of corteCirculo(pr.a.c, pr.a.r, q.l[0], q.l[1])) { if (t < -1e-7 || t > 1 + 1e-7) continue; const p = [q.l[0][0] + (q.l[1][0] - q.l[0][0]) * t, q.l[0][1] + (q.l[1][1] - q.l[0][1]) * t], u = tEnArcoCompleto(pr.a, p); if (dentro01(u)) out.push(u); } }
  else if (pr.a && q.a) {
    const c1 = pr.a.c, c2 = q.a.c, r1 = pr.a.r, r2 = q.a.r, d = dist(c1, c2); if (d < 1e-9 || d > r1 + r2 || d < Math.abs(r1 - r2)) return out;
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, r1 * r1 - a * a)), m = [c1[0] + a * (c2[0] - c1[0]) / d, c1[1] + a * (c2[1] - c1[1]) / d];
    for (const sg of [1, -1]) { const p = [m[0] + sg * h * (c2[1] - c1[1]) / d, m[1] - sg * h * (c2[0] - c1[0]) / d], u = tEnArcoCompleto(pr.a, p), v = tEnArcoCompleto(q.a, p); if (dentro01(u) && v >= -1e-7 && v <= 1 + 1e-7) out.push(u); }
  }
  return out;
}
function subPrim(pr, t0, t1) { if (pr.l) return {l: [enPrim(pr, t0), enPrim(pr, t1)]}; return {a: {c: pr.a.c, r: pr.a.r, a0: pr.a.a0 + pr.a.ba * t0, ba: pr.a.ba * (t1 - t0)}}; }
// trozo de recorrido → vértices de polilínea (los arcos como vértice de control + radio, igual que ArcTo de Vectorworks)
function verticesDe(prims) {
  const v = [enPrim(prims[0], 0)];
  for (const pr of prims) {
    if (pr.l) { v.push(pr.l[1].slice()); continue; }
    const n = Math.max(1, Math.ceil(Math.abs(pr.a.ba) / 120));
    for (let i = 0; i < n; i++) {
      const A = {c: pr.a.c, r: pr.a.r, a0: pr.a.a0 + pr.a.ba * i / n, ba: pr.a.ba / n};
      const p0 = enPrim({a: A}, 0), p1 = enPrim({a: A}, 1), am = rad(A.a0 + A.ba / 2), k = A.r / Math.cos(rad(A.ba / 2));
      v.push([A.c[0] + k * Math.cos(am), A.c[1] + k * Math.sin(am), "arco", A.r]); v.push(p1);
    }
  }
  return v.filter((q, i) => i === 0 || dist(q, v[i - 1]) > 1e-7);
}
function recortarEn(p) {
  const o = tocaObj(p, true);
  if (!o || !["linea", "polilinea", "rect", "circulo", "arco", "ovalo"].includes(o.t) || o.bloq) { toast("Click a line, polyline, rectangle, circle or arc (not locked)"); return; }
  const {P, cerrado} = primDe(o), n = P.length; if (!n) return;
  // tramo tocado y su parámetro
  let mejor = null;
  P.forEach((pr, i) => { let d, t; if (pr.l) { const a = pr.l[0], b = pr.l[1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; d = dist(p, enPrim(pr, t)); } else { t = Math.max(0, Math.min(1, tEnArcoCompleto(pr.a, p))); d = Math.abs(dist(p, pr.a.c) - pr.a.r); if (tEnArcoCompleto(pr.a, p) > 1) d = Infinity; } if (!mejor || d < mejor.d) mejor = {d, i, t}; });
  // cortes con lo demás y con el propio recorrido (tramos no contiguos)
  const otros = []; for (const x of objetosVisiblesEdit()) if (x !== o && !["texto", "cota", "cadena", "tabla", "imagen", "locus", "simbolo", "muro", ...ANOTX].includes(x.t)) { if (x.t === "solido") (x.plano || []).forEach(l => otros.push({l})); else if (x.t === "grupo") x.objetos.forEach(y => primDe(y).P.forEach(q => otros.push(q))); else primDe(x).P.forEach(q => otros.push(q)); }
  const cortes = [];
  P.forEach((pr, i) => { for (const q of otros) for (const t of cortesEntre(pr, q)) cortes.push(i + t); P.forEach((q, j) => { if (Math.abs(i - j) <= 1 || (cerrado && Math.abs(i - j) === n - 1)) return; for (const t of cortesEntre(pr, q)) cortes.push(i + t); }); });
  for (let i = cortes.length - 1; i >= 0; i--) { cortes[i] = Math.max(0, cortes[i]); if (!cerrado && (cortes[i] < 1e-7 || cortes[i] > n - 1e-7)) cortes.splice(i, 1); }
  if (!cortes.length) { toast("Nothing intersects it: to remove it all, delete it"); return; }
  cortes.sort((a, b) => a - b); for (let i = cortes.length - 1; i > 0; i--) if (cortes[i] - cortes[i - 1] < 1e-7) cortes.splice(i, 1);
  const s = mejor.i + mejor.t; let lo = null, hi = null; for (const c of cortes) { if (c < s - 1e-9) lo = c; else if (hi === null && c > s + 1e-9) hi = c; }
  const trozo = (u0, u1) => { const out = []; for (let u = u0; u < u1 - 1e-9;) { const i = Math.floor(u + 1e-12), fin = Math.min(u1, i + 1), pr = P[((i % n) + n) % n]; out.push(subPrim(pr, u - i, fin - i)); u = fin; } return out; };
  let piezas = [];
  if (cerrado) { const a = lo !== null ? lo : cortes[cortes.length - 1] - n, b = hi !== null ? hi : cortes[0] + n; piezas.push(trozo(b, a + n)); }
  else { if (lo !== null) piezas.push(trozo(0, lo)); if (hi !== null) piezas.push(trozo(hi, n)); }
  marca();
  const l = listaEdit(), idx = l.indexOf(o); if (idx >= 0) l.splice(idx, 1);
  const base = {clase: o.clase}; for (const k of ["lw", "linea", "pluma"]) if (o[k] !== undefined) base[k] = o[k];
  for (const pz of piezas.filter(x => x.length)) {
    let nuevo;
    if (pz.length === 1 && pz[0].l) nuevo = Object.assign({}, base, {t: "linea", a: pz[0].l[0], b: pz[0].l[1]});
    else if (pz.every(x => x.a) && pz.every(x => dist(x.a.c, pz[0].a.c) < 1e-6 && Math.abs(x.a.r - pz[0].a.r) < 1e-6)) { const ba = pz.reduce((s_, x) => s_ + x.a.ba, 0), a0 = ba >= 0 ? pz[0].a.a0 : pz[0].a.a0 + ba; nuevo = Object.assign({}, base, {t: "arco", c: pz[0].a.c.slice(), r: pz[0].a.r, ini: ((a0 % 360) + 360) % 360, barrido: Math.abs(ba)}); }
    else nuevo = Object.assign({}, base, {t: "polilinea", cerrada: false, v: verticesDe(pz)});
    nuevo.id = nid(); l.splice(Math.max(0, idx), 0, nuevo);
  }
  selec.clear(); cambiado();
}
/* ---- desfase */
function desplazaPoli(v, d, cerr) {
  const n = v.length, segs = [];
  const tot = cerr ? n : n - 1;
  for (let i = 0; i < tot; i++) { const a = v[i], b = v[(i + 1) % n], L = dist(a, b) || 1, nn = [-(b[1] - a[1]) / L * d, (b[0] - a[0]) / L * d]; segs.push([[a[0] + nn[0], a[1] + nn[1]], [b[0] + nn[0], b[1] + nn[1]]]); }
  const out = [];
  for (let i = 0; i < (cerr ? tot : tot + 1); i++) {
    if (!cerr && i === 0) { out.push(segs[0][0]); continue; }
    if (!cerr && i === tot) { out.push(segs[tot - 1][1]); continue; }
    const s1 = segs[(i - 1 + tot) % tot], s2 = segs[i % tot], x = cruce(s1[0], s1[1], s2[0], s2[1], true);
    out.push(x ? [x[0], x[1]] : s2[0]);
  }
  return out;
}
function desfaseHacia(o, p) {
  const base = o.t === "rect" ? rectAPoli(o) : o.t === "linea" ? {v: [o.a, o.b], cerrada: false} : o;
  const v = base.v.map(q => [q[0], q[1]]), cerr = !!base.cerrada;
  const pr = desplazaPoli(v, 1, cerr), nr = desplazaPoli(v, -1, cerr);
  const dmin = l => { let m = Infinity; for (let i = 0; i < l.length - 1; i++) m = Math.min(m, distSeg(p, l[i], l[i + 1])); return m; };
  const s = dmin(pr) < dmin(nr) ? 1 : -1, nv = desplazaPoli(v, s * opt.desfase, cerr);
  marca(); const c = clon(o); c.id = nid(); delete c.bloq;
  if (o.t === "linea") { c.a = nv[0]; c.b = nv[1]; } else { c.t = "polilinea"; c.v = nv; c.cerrada = cerr; delete c.a; delete c.b; delete c.r; delete c.giro; }
  listaEdit().push(c); selec.clear(); selec.add(c); cambiado();
}

/* ======================================================================== punteros */
let trazo = null, tipoPuntero = "mouse";
const ptrs = new Map(); let gesto = null, cursorUlt = null, tapUlt = 0, tapPt = null, espacio = false;
function tocaObj(p, cualquiera) {
  const tol = 8 / escPx(); let mejor = null, md = tol;
  const l = listaEdit(); escalaPintado = escalaAct();
  for (let i = l.length - 1; i >= 0; i--) { const o = l[i]; if (o.caj || o.t === "imagen") continue; if (!estadoClase(o, anot && anot.vp).mod && o.t !== "grupo") continue; const d = distObj(p, o); if (d < md) { md = d; mejor = o; } }
  if (!mejor) for (let i = l.length - 1; i >= 0; i--) { const o = l[i]; if (o.t === "imagen" && !o.bloq && distObj(p, o) === 0) { mejor = o; break; } }   // el fondo, solo si no hay nada encima
  if (!mejor && !cualquiera && vista.tipo === "capa" && !anot && !pilaGrupo.length && opCapas() === "modificar")
    for (const c of D.capas.slice().reverse()) { if (c === capaAct() || !estadoCapa(c).mod) continue; escalaPintado = c.escala; for (const o of c.objetos) { if (!estadoClase(o).mod) continue; const d = distObj(p, o); if (d < md) { md = d; mejor = o; mejor._capa = c; } } }
  if (mejor && mejor._capa) { const c = mejor._capa; delete mejor._capa; if (c !== capaAct()) { vista.capa = c.id; selec.clear(); pintaBarra(); pintaPila(); } }
  if (!mejor && cualquiera && !pilaGrupo.length) for (const o of objetosVisiblesEdit()) { const d = distObj(p, o); if (d < md) { md = d; mejor = o; } }
  if (!mejor && vista.tipo === "hoja" && !anot && !pilaGrupo.length) for (const v of hojaAct().viewports || []) { const g = geoVP(v), a = g.marco[0], b = g.marco[1]; if (p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1])) mejor = v; }
  return mejor;
}
function asaEn(px, py) { if (selec.size !== 1) return null; const o = [...selec][0]; for (const a of asasDe(o)) { const q = ptVista(a.p); if (Math.abs(q[0] - px) < 9 && Math.abs(q[1] - py) < 9) return {o, a}; } return null; }
cv.addEventListener("pointerdown", ev => {
  tipoPuntero = ev.pointerType || "mouse";
  cierraMenus(); if (document.activeElement && document.activeElement.blur && document.activeElement !== document.body) document.activeElement.blur();
  cv.setPointerCapture(ev.pointerId); ptrs.set(ev.pointerId, [ev.offsetX, ev.offsetY]);
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gesto = {d: dist(a, b), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], z, cx, cy}; arrastre = null; cajaSel = null; return; }
  if (ev.button === 1 || ev.button === 2 || espacio || herr === "mano") { arrastre = {pan: true, p: [ev.offsetX, ev.offsetY], cx, cy}; return; }
  const doble = Date.now() - tapUlt < 380 && tapPt && dist(tapPt, [ev.offsetX, ev.offsetY]) < 20; tapUlt = Date.now(); tapPt = [ev.offsetX, ev.offsetY];
  if (colocar) { clic(puntoCursor(ev.offsetX, ev.offsetY), ev); pedir(); return; }
  if (calib) { clicCalib(puntoCursor(ev.offsetX, ev.offsetY)); pedir(); return; }
  if (herr === "sel") {
    const p = aEdit(ev.offsetX, ev.offsetY);
    if (doble) { dobleToque(p); return; }
    const as = asaEn(ev.offsetX, ev.offsetY);
    if (as) { marca(); arrastre = {asa: as}; return; }
    const o = tocaObj(p);
    if (o) { if (!ev.shiftKey && !selec.has(o)) selec.clear(); if (ev.shiftKey && selec.has(o)) selec.delete(o); else selec.add(o); arrastre = {mover: true, p0: p, ult: p, hecho: false, dup: ev.altKey}; }
    else { if (!ev.shiftKey) selec.clear(); cajaSel = [[ev.offsetX, ev.offsetY], [ev.offsetX, ev.offsetY]]; }
    pintaPaletas(); pedir(); return;
  }
  if (herr === "pagina") { if (vista.tipo === "capa") { const g = paginaDe(); marca(); arrastre = {pagina: [ev.offsetX, ev.offsetY], c: g.c.slice()}; } return; }
  if (herr === "reformar") { Ref.baja(ev.offsetX, ev.offsetY, ev); return; }
  const p = puntoCursor(ev.offsetX, ev.offsetY);
  if (herr === "recvp") { if (doble && pts.length > 2) terminaRecorte(); else if (pts.length > 2 && dist(p, pts[0]) <= 3 / escPx()) terminaRecorte(); else { pts.push(p); tmp = objTemporal(p); } pedir(); return; }
  if (doble && (HX[herr] && HX[herr].fin && pts.length || herr === "polilinea" || herr === "poligono" || herr === "cadena" || herr === "muro" || herr === "escalera")) { termina(); return; }
  if (herr === "cadena") { clicCadena(p); pedir(); ayuda(); return; }
  const antes = pts.length;
  if (Object.keys(datos.fijos).length && pts.length) { aplicaDatos(); return; }
  clic(p, ev); pedir();
  if (tipoPuntero !== "mouse" && pts.length && herr !== "viewport") tmp = objTemporal(p);     // con el dedo no hay cursor: se ve lo ya puesto
  // si se arrastra y se suelta (lápiz o dedo), el punto de soltar es el siguiente: líneas, rectángulos, círculos… de un trazo
  trazo = pts.length > antes ? {id: ev.pointerId, p0: [ev.offsetX, ev.offsetY], movido: false} : null;
  pintaDatos(ev.offsetX, ev.offsetY);
});
cv.addEventListener("pointermove", ev => {
  if (ev.pointerType) tipoPuntero = ev.pointerType;
  if (ptrs.has(ev.pointerId)) ptrs.set(ev.pointerId, [ev.offsetX, ev.offsetY]);
  cursorUlt = [ev.offsetX, ev.offsetY];
  if (gesto && ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = dist(a, b), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; z = gesto.z * d / gesto.d; const M0 = [gesto.cx + (gesto.m[0] - W / 2) / gesto.z, gesto.cy - (gesto.m[1] - H / 2) / gesto.z]; cx = M0[0] - (m[0] - W / 2) / z; cy = M0[1] + (m[1] - H / 2) / z; pedir(); return; }
  if (arrastre && arrastre.pan) { cx = arrastre.cx - (ev.offsetX - arrastre.p[0]) / z; cy = arrastre.cy + (ev.offsetY - arrastre.p[1]) / z; pedir(); return; }
  if (arrastre && arrastre.pagina) { D.pagina = Object.assign({}, paginaDe(), {c: [r3(arrastre.c[0] + (ev.offsetX - arrastre.pagina[0]) / z), r3(arrastre.c[1] - (ev.offsetY - arrastre.pagina[1]) / z)], ver: true}); arrastre.hecho = true; pedir(); return; }
  if (arrastre && arrastre.asa) { let p = aEdit(ev.offsetX, ev.offsetY); snapPt = imanar(p); if (snapPt) p = snapPt.p; arrastre.asa.a.set([p[0], p[1]]); arrastre.hecho = true; pedir(); return; }
  if (arrastre && arrastre.mover) {
    let p = aEdit(ev.offsetX, ev.offsetY); const s = imanar(p); snapPt = s; if (s) p = s.p;
    if (!arrastre.hecho) { if (dist(p, arrastre.p0) * escPx() < 4) return; if ([...selec].every(o => o.bloq || o.caj)) { toast("Locked: Modify › Unlock"); arrastre = null; return; } marca(); arrastre.hecho = true; if (arrastre.dup) duplicaSel(0, 0); }
    const dx = p[0] - arrastre.ult[0], dy = p[1] - arrastre.ult[1]; arrastre.ult = p;
    for (const o of selec) { if (o.bloq || o.caj) continue; if (o.recorte) { o.centro[0] += dx; o.centro[1] += dy; } else mueveObj(o, dx, dy); }
    pedir(); return;
  }
  if (herr === "reformar") { if (Ref.mueve(ev.offsetX, ev.offsetY)) return; snapPt = null; return; }
  if (cajaSel) { cajaSel[1] = [ev.offsetX, ev.offsetY]; pedir(); return; }
  if (trazo && trazo.id === ev.pointerId && dist(trazo.p0, [ev.offsetX, ev.offsetY]) > 10) trazo.movido = true;
  if (herr !== "sel" && herr !== "mano" && herr !== "pagina") {
    let p = puntoCursor(ev.offsetX, ev.offsetY);
    if (Object.keys(datos.fijos).length && pts.length) p = puntoDatos(p);
    if (herr === "cadena") { if (cadena && cadena._situar) { cadena.d = cadena.orient === "h" ? p[1] - cadena.pts[0][1] : p[0] - cadena.pts[0][0]; tmp = [cadena]; } else if (cadena) tmp = [Object.assign({}, cadena, {pts: cadena.pts.concat([p])})]; }
    else tmp = objTemporal(p);
    pintaDatos(ev.offsetX, ev.offsetY); if (herr === "medir" && pts.length) ayuda();
  } else snapPt = null;
  pedir();
});
function finPuntero(ev) {
  if (herr === "reformar") Ref.sube();
  ptrs.delete(ev.pointerId); if (ptrs.size < 2) gesto = null;
  if (trazo && trazo.id === ev.pointerId) { const t = trazo; trazo = null; if (t.movido && ev.type === "pointerup" && pts.length && DIBUJO.includes(herr)) { let p = puntoCursor(ev.offsetX, ev.offsetY); if (Object.keys(datos.fijos).length) p = puntoDatos(p); if (herr === "cadena") clicCadena(p); else clic(p, ev); pintaDatos(ev.offsetX, ev.offsetY); ayuda(); pedir(); return; } }
  if (arrastre && (arrastre.mover || arrastre.asa) && arrastre.hecho) { if (arrastre.asa) { const o = arrastre.asa.o; if (o.recorte) {} } cambiado(); }
  else if (arrastre && arrastre.pagina && arrastre.hecho) cambiado();
  else if (arrastre && (arrastre.asa || arrastre.pagina)) hist.pop();
  if (cajaSel) {
    const [p, q] = cajaSel; const a = aEdit(Math.min(p[0], q[0]), Math.max(p[1], q[1])), b = aEdit(Math.max(p[0], q[0]), Math.min(p[1], q[1]));
    if (Math.abs(p[0] - q[0]) > 4) { escalaPintado = escalaAct(); for (const o of seleccionables()) { const c = o.recorte ? cajaPts(geoVP(o).marco) : cajaObj(o); if (c[0] >= a[0] && c[2] <= b[0] && c[1] >= a[1] && c[3] <= b[1]) selec.add(o); } }
    cajaSel = null; pintaPaletas();
  }
  arrastre = null; snapPt = null; pedir();
}
cv.addEventListener("pointerup", finPuntero); cv.addEventListener("pointercancel", finPuntero);
cv.addEventListener("contextmenu", ev => ev.preventDefault());
// velocidad del zoom con rueda y pellizco del trackpad, la misma en planta y en 3D (tresd.js); con tope por evento para no perder el dibujo en un golpe de rueda
const factorRueda = ev => Math.exp(Math.max(-0.7, Math.min(0.7, -ev.deltaY * [1, 16, 100][ev.deltaMode || 0] * (ev.ctrlKey ? 0.018 : 0.0028))));
cv.addEventListener("wheel", ev => { ev.preventDefault(); if (!ev.ctrlKey && !ev.metaKey && Math.abs(ev.deltaX) + Math.abs(ev.deltaY) < 40 && ev.deltaMode === 0 && !Number.isInteger(ev.deltaY)) { cx += ev.deltaX / z; cy -= ev.deltaY / z; pedir(); return; } const f = factorRueda(ev); const Mm = aM(ev.offsetX, ev.offsetY); z *= f; cx = Mm[0] - (ev.offsetX - W / 2) / z; cy = Mm[1] + (ev.offsetY - H / 2) / z; pedir(); }, {passive: false});
function seleccionables() { const l = listaEdit().filter(o => !o.caj && (o.t === "grupo" || estadoClase(o, anot && anot.vp).mod)); if (vista.tipo === "hoja" && !anot && !pilaGrupo.length) l.push(...(hojaAct().viewports || [])); return l; }
function dobleToque(p) {
  const o = tocaObj(p);
  if (o && o.recorte) { entraAnot(o); return; }
  if (o && o.t === "texto") { editaTextoEnSitio(o); return; }
  if (o && o.t === "llamada") { editaLlamada(o); return; }
  if (o && NOTAS.includes(o.t)) { Obra.edita(o); return; }
  if (o && o.t === "simbolo") { editaSimbolo(o); return; }
  if (o && o.t === "solido") { editaSolido(o); return; }
  if (o && o.t === "grupo") { editarGrupo(o); return; }
  if (!o && pilaGrupo.length) { salirGrupo(); return; }
}
function entraAnot(v) { anot = {hoja: hojaAct(), vp: v}; selec.clear(); pilaGrupo = []; ponHerr("sel"); pintaTodo(); toast("Annotations of «" + (v.n || "viewport") + "»: dimensions and text over the drawing"); }
function salirAnot() { anot = null; selec.clear(); pilaGrupo = []; ponHerr("sel"); pintaTodo(); }

/* ---- texto en su sitio */
let textoEd = null;
function editaTextoEnSitio(o, nuevo) {
  const ta = $("edTexto"); textoEd = {o, nuevo, antes: o.txt};
  const e = escalaAct(), hpx = (o.pt || 6) * PT * kVista(), p = ptVista(o.p);
  ta.style.fontSize = Math.max(hpx, 11) + "px"; ta.style.fontWeight = o.negrita ? "700" : "400"; ta.style.fontStyle = o.cursiva ? "italic" : "normal";
  ta.style.left = p[0] + "px"; ta.style.top = (p[1] - Math.max(hpx, 11)) + "px"; ta.style.textAlign = o.alin === "centro" ? "center" : o.alin === "der" ? "right" : "left";
  ta.value = o.txt || ""; ajustaTa(); ta.hidden = false; setTimeout(() => { ta.focus(); ta.select(); }, 20);
  o._oculto = true; pedir();
}
function ajustaTa() { const ta = $("edTexto"), ls_ = ta.value.split("\n"), fs = parseFloat(ta.style.fontSize); ta.style.width = Math.max(60, Math.max(...ls_.map(l => l.length)) * fs * 0.6 + 20) + "px"; ta.style.height = (ls_.length * fs * 1.25 + 6) + "px"; }
$("edTexto").addEventListener("input", ajustaTa);
$("edTexto").addEventListener("keydown", ev => { ev.stopPropagation(); if (ev.key === "Escape") { $("edTexto").value = textoEd.antes || ""; $("edTexto").blur(); } if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) $("edTexto").blur(); });
$("edTexto").addEventListener("blur", () => {
  if (!textoEd) return; const {o, nuevo, antes} = textoEd; textoEd = null; delete o._oculto; $("edTexto").hidden = true;
  const v = $("edTexto").value.replace(/\s+$/, "");
  if (!v) { const l = listaEdit(); const i = l.indexOf(o); if (i >= 0) l.splice(i, 1); selec.delete(o); if (nuevo) hist.pop(); cambiado(); return; }
  if (v !== antes) { if (!nuevo) marca(); o.txt = v; cambiado(); } else if (nuevo) cambiado();
});

/* ======================================================================== órdenes (menús) */
const sel = () => [...selec].filter(o => !o.recorte && !o.caj);
const selMovible = () => sel().filter(o => !o.bloq);
function borrarSel() {
  if (!selec.size) return; marca();
  for (const o of selec) { if (o.recorte) { const h = hojaAct(); h.viewports = h.viewports.filter(v => v !== o); generaCajetin(h); } else if (!o.caj) { const l = listaEdit(); const i = l.indexOf(o); if (i >= 0) l.splice(i, 1); } }
  selec.clear(); cambiado();
}
function duplicaSel(dx, dy) { const nuevos = []; for (const o of sel()) { const c = clon(o); c.id = nid(); delete c.bloq; if (dx || dy) mueveObj(c, dx, dy); listaEdit().push(c); nuevos.push(c); } if (vista.tipo === "hoja" && !anot) for (const v of [...selec].filter(o => o.recorte)) { const c = copiaVP(v); c.centro = [c.centro[0] + dx, c.centro[1] + dy]; hojaAct().viewports.push(c); nuevos.push(c); } selec.clear(); nuevos.forEach(o => selec.add(o)); }
function copiar() { const vs = [...selec].filter(o => o.recorte), l = sel().concat(vs); if (!l.length) return; portapapeles = clon(l); toast(l.length + (l.length === 1 ? vs.length ? " viewport" : " object" : " objects") + " copied"); }
function cortar() { copiar(); borrarSel(); }
function pegar(enSitio) { if (!portapapeles) return; marca(); selec.clear(); const d = enSitio ? [0, 0] : [10 * escalaAct(), -10 * escalaAct()]; const vps = portapapeles.filter(o => o.recorte), enHoja = vista.tipo === "hoja" && !anot && !pilaGrupo.length; if (vps.length && !enHoja) toast("Viewports are pasted on a sheet layer"); if (enHoja) { const h = hojaAct(); for (const v of vps) { const c = copiaVP(v); c.capas = (c.capas || []).filter(n => D.capas.some(x => x.n === n)); if (!c.capas.length) c.capas = [capaAct().n]; if (!enSitio && (h.viewports || []).some(x => dist(x.centro, c.centro) < 1)) c.centro = [c.centro[0] + 10, c.centro[1] - 10]; (h.viewports = h.viewports || []).push(c); selec.add(c); } if (vps.length) generaCajetin(h); } for (const o of clon(portapapeles).filter(o => !o.recorte)) { o.id = nid(); mueveObj(o, d[0], d[1]); listaEdit().push(o); selec.add(o); } cambiado(); }
function selTodo() { selec.clear(); for (const o of listaEdit()) if (!o.caj && estadoClase(o, anot && anot.vp).mod) selec.add(o); pintaPaletas(); pedir(); }
function enviar(como) {
  const l = listaEdit(), s = l.filter(o => selec.has(o)); if (!s.length) return; marca();
  if (como === "frente") { for (const o of s) l.splice(l.indexOf(o), 1); l.push(...s); }
  else if (como === "fondo") { for (const o of s) l.splice(l.indexOf(o), 1); l.unshift(...s); }
  else if (como === "adelante") { for (const o of s.slice().reverse()) { const i = l.indexOf(o); if (i < l.length - 1 && !selec.has(l[i + 1])) { l[i] = l[i + 1]; l[i + 1] = o; } } }
  else { for (const o of s) { const i = l.indexOf(o); if (i > 0 && !selec.has(l[i - 1])) { l[i] = l[i - 1]; l[i - 1] = o; } } }
  cambiado();
}
const cajaSelObj = o => o.recorte ? cajaVP(o) : cajaObj(o), mueveSel = (o, dx, dy) => { if (o.recorte) o.centro = [o.centro[0] + dx, o.centro[1] + dy]; else mueveObj(o, dx, dy); };
const selAlinear = () => [...selec].filter(o => !o.caj && !o.bloq);
function alinear(como) {
  const s = selAlinear(); if (s.length < 2) { toast("Select at least two objects"); return; } escalaPintado = escalaAct();
  const cs = s.map(cajaSelObj), G = cajaPts(cs.flatMap(c => [[c[0], c[1]], [c[2], c[3]]])); marca();
  s.forEach((o, i) => { const c = cs[i]; let dx = 0, dy = 0;
    if (como === "izq") dx = G[0] - c[0]; if (como === "der") dx = G[2] - c[2]; if (como === "ch") dx = (G[0] + G[2]) / 2 - (c[0] + c[2]) / 2;
    if (como === "arr") dy = G[3] - c[3]; if (como === "abj") dy = G[1] - c[1]; if (como === "cv") dy = (G[1] + G[3]) / 2 - (c[1] + c[3]) / 2;
    mueveSel(o, dx, dy); });
  cambiado();
}
// Distribute: mismo hueco entre objetos, o centros a la misma distancia; los de los extremos no se mueven
function repartir(eje, centros) {
  const s = selAlinear(); if (s.length < 3) { toast("Select at least three objects"); return; } escalaPintado = escalaAct();
  const L = s.map(o => { const c = cajaSelObj(o); return {o, a: c[eje], b: c[eje + 2]}; }).sort((p, q) => p.a + p.b - q.a - q.b), n = L.length; marca();
  if (centros) { const c0 = (L[0].a + L[0].b) / 2, c1 = (L[n - 1].a + L[n - 1].b) / 2; L.forEach((x, i) => { const d = c0 + (c1 - c0) * i / (n - 1) - (x.a + x.b) / 2; mueveSel(x.o, eje ? 0 : d, eje ? d : 0); }); }
  else { const h = (L[n - 1].b - L[0].a - L.reduce((t, x) => t + x.b - x.a, 0)) / (n - 1); let p = L[0].a; for (const x of L) { const d = p - x.a; mueveSel(x.o, eje ? 0 : d, eje ? d : 0); p += x.b - x.a + h; } }
  cambiado();
}
function centroSel() { escalaPintado = escalaAct(); const cs = selMovible().map(cajaObj); const G = cajaPts(cs.flatMap(c => [[c[0], c[1]], [c[2], c[3]]])); return [(G[0] + G[2]) / 2, (G[1] + G[3]) / 2]; }
function transfMenu(m) { if (!selMovible().length) { toast("Nothing selected (or locked)"); return; } marca(); aplicaTransfSel(m, false); cambiado(); }
async function dlgMover() { const r = await pideNum("Move Selection", [["x", "X Offset (mm)", 0], ["y", "Y Offset (mm)", 0]]); if (r) transfMenu(M.mover(r.x, r.y)); }
async function dlgGirar() { const r = await pideNum("Rotate", [["a", "Angle (degrees, counter-clockwise)", 90]]); if (r) transfMenu(M.girar(centroSel(), r.a)); }
async function dlgEscalar() { const r = await pideNum("Scale Objects", [["fx", "X Factor", 1], ["fy", "Y Factor", 1]]); if (r && r.fx && r.fy) transfMenu(M.escalar(centroSel(), r.fx, r.fy)); }
function agrupar() { const s = sel(); if (s.length < 1) return; marca(); const l = listaEdit(); const i = Math.max(...s.map(o => l.indexOf(o))); const g = {id: nid(), t: "grupo", clase: "None", objetos: l.filter(o => selec.has(o) && !o.recorte)}; const resto = l.filter(o => !g.objetos.includes(o)); l.length = 0; l.push(...resto); l.splice(Math.min(i - g.objetos.length + 1, l.length), 0, g); selec.clear(); selec.add(g); cambiado(); }
function desagrupar() { const gs = sel().filter(o => o.t === "grupo"); if (!gs.length) return; marca(); const l = listaEdit(); selec.clear(); for (const g of gs) { const i = l.indexOf(g); l.splice(i, 1, ...g.objetos); g.objetos.forEach(o => selec.add(o)); } cambiado(); }
function editarGrupo(g) { g = g || sel().find(o => o.t === "grupo"); if (!g) return; pilaGrupo.push(g); selec.clear(); pintaTodo(); }
function salirGrupo() { if (!pilaGrupo.length) return; let g = pilaGrupo.pop(); const s = g._sim, so = g._sol; if (s) g = cierraSimbolo(g); if (so) g = cierraSolido(g); selec.clear(); if (g) selec.add(g); if (s) { cambiado(); toast("Symbol «" + g.nombre + "» updated"); } if (so) cambiado(); pintaTodo(); }
function bloquear(b) { if (!sel().length) return; marca(); for (const o of sel()) { if (b) o.bloq = true; else delete o.bloq; } cambiado(); }
function convertirPoli() { const s = sel().filter(o => ["linea", "rect", "circulo", "ovalo", "arco"].includes(o.t)); if (!s.length) { toast("Select lines, rectangles, circles, ovals or arcs"); return; } marca(); const l = listaEdit(); for (const o of s) { const p = aPolilinea(o); const n = Object.assign({}, p, {id: o.id, clase: o.clase}); for (const k of ["lw", "linea", "pluma", "relleno", "bloq"]) if (o[k] !== undefined) n[k] = o[k]; l[l.indexOf(o)] = n; selec.delete(o); selec.add(n); } cambiado(); }
function descomponer() {
  const s = sel().filter(o => ["polilinea", "rect"].includes(o.t)); if (!s.length) { toast("Select polylines or rectangles"); return; } marca(); const l = listaEdit();
  for (const o of s) { const segs = (o.t === "rect" ? recorrido(o).T : recorrido(o).T); const nuevos = []; for (const t of segs) { const b = {clase: o.clase, id: nid()}; for (const k of ["lw", "linea", "pluma"]) if (o[k] !== undefined) b[k] = o[k]; if (t.l) nuevos.push(Object.assign(b, {t: "linea", a: t.l[0].slice(), b: t.l[1].slice()})); else if (t.a) nuevos.push(Object.assign(b, {t: "arco", c: t.a.c.slice(), r: t.a.r, ini: t.a.ba < 0 ? t.a.a0 + t.a.ba : t.a.a0, barrido: Math.abs(t.a.ba)})); else if (t.b) nuevos.push(Object.assign(b, {t: "polilinea", cerrada: false, v: [t.b[0].slice(), [t.b[1][0], t.b[1][1], "bezier"], [t.b[2][0], t.b[2][1], "bezier"], t.b[3].slice()]})); } l.splice(l.indexOf(o), 1, ...nuevos); selec.delete(o); nuevos.forEach(n => selec.add(n)); }
  cambiado();
}
function componer() {
  const s = sel().filter(o => o.t === "linea" || (o.t === "polilinea" && !o.cerrada)); if (s.length < 2) { toast("Select touching lines or open polylines"); return; }
  const tol = 0.5 * escalaAct() / 50 + 0.01; let cadenas = s.map(o => o.t === "linea" ? [o.a.slice(), o.b.slice()] : o.v.map(v => v.slice()));
  let unido = true; while (unido && cadenas.length > 1) { unido = false; fuera: for (let i = 0; i < cadenas.length; i++) for (let j = i + 1; j < cadenas.length; j++) { const A = cadenas[i], B = cadenas[j]; let r = null; if (dist(A[A.length - 1], B[0]) < tol) r = A.concat(B.slice(1)); else if (dist(A[A.length - 1], B[B.length - 1]) < tol) r = A.concat(B.slice(0, -1).reverse()); else if (dist(A[0], B[B.length - 1]) < tol) r = B.concat(A.slice(1)); else if (dist(A[0], B[0]) < tol) r = B.slice().reverse().concat(A.slice(1)); if (r) { cadenas.splice(j, 1); cadenas[i] = r; unido = true; break fuera; } } }
  marca(); const l = listaEdit(), base = s[0], pos = Math.min(...s.map(o => l.indexOf(o))); for (const o of s) l.splice(l.indexOf(o), 1); selec.clear();
  const nuevos = cadenas.map(c => { const cerr = c.length > 3 && dist(c[0], c[c.length - 1]) < tol; if (cerr) c.pop(); const n = {id: nid(), t: c.length === 2 && !cerr ? "linea" : "polilinea", clase: base.clase}; for (const k of ["lw", "linea", "pluma"]) if (base[k] !== undefined) n[k] = base[k]; if (n.t === "linea") { n.a = c[0]; n.b = c[1]; } else { n.v = c; n.cerrada = cerr; } return n; });
  l.splice(pos, 0, ...nuevos); nuevos.forEach(n => selec.add(n)); cambiado(); if (cadenas.length > 1) toast(cadenas.length + " pieces: not everything was touching");
}
function unir() {
  const s = sel().filter(o => o.t === "linea"); if (s.length !== 2) { toast("Select two lines"); return; }
  const [A, B] = s, x = cruce(A.a, A.b, B.a, B.b, true); if (!x) { toast("They are parallel"); return; }
  marca(); for (const o of s) { if (dist(o.a, x) < dist(o.b, x)) o.a = [x[0], x[1]]; else o.b = [x[0], x[1]]; } cambiado();
}
const VISTAS3D = ["Top/Plan", "Top", "Bottom", "Front", "Back", "Left", "Right", "Right Isometric", "Left Isometric", "Right Rear Isometric", "Left Rear Isometric"];
function en3D(h) { if (!window.Tres) return; if (!Tres.abierto()) Tres.abrir(); if (Tres.abierto()) Tres.pon3(h); }
function vistaEstandar(v) { if (!window.Tres) return; if (v === "Top/Plan") { Tres.cerrar(); return; } Tres.abrir(v); }
// Modify › Convert › Convert Copy to Lines: desde la vista actual (si estamos en planta, pasa antes a isométrica derecha)
function convertirCopiaLineas() { if (!window.Tres) return; if (vista.tipo !== "capa") { const v = sel().find(o => o.recorte && es3DVP(o)); if (v) Tres.vpALineas(v); else toast("Select a 3D or section viewport"); return; } if (!Tres.abierto()) { Tres.abrir(); if (!Tres.abierto()) return; } Tres.vista2d(); }
async function dlgTrama() {
  const s0 = sel()[0], act = s0 ? (atrib(s0).relleno || {}).trama : "";
  const r = await dialogo("Hatch", '<select name="t"><option value="clase">Class Style</option><option value="">None</option>' + nombresTrama().map(t => '<option' + (t === act ? " selected" : "") + '>' + esc(t) + '</option>').join("") + '</select><canvas class="muestraT" width="380" height="110"></canvas>', [["Cancel", null], ["New or Edit…", "nueva"], ["OK", 1]], m => { const q = m.querySelector("select"), p = () => { const c = m.querySelector("canvas"); c.hidden = !defTrama(q.value); if (!c.hidden) pintaMuestra(c, defTrama(q.value)); }; q.onchange = p; p(); });
  if (!r) return; if (r.v === "nueva") { const n = await nuevaTrama(r.f.t); if (n && sel().length) ponAtr("relleno", {trama: n}); return; }
  ponAtr("relleno", r.f.t === "clase" ? undefined : r.f.t ? {trama: r.f.t} : null);
}
function ponAtr(k, v) {
  const s = sel();
  if (!s.length) { if (v === undefined) delete defAtr[k]; else defAtr[k] = clon(v); pintaPaletas(); toast("Default for new objects"); return; }
  marca(); const aplica = o => { if (o.t === "grupo") return o.objetos.forEach(aplica); if (k === "relleno" && !["rect", "circulo", "ovalo", "polilinea", "extrusion"].includes(o.t)) return; if (v === undefined) delete o[k]; else o[k] = clon(v); };
  s.forEach(aplica); cambiado();
}
function textoSel(f) { const t = []; const r = o => { if (o.t === "texto") t.push(o); if (o.t === "grupo") o.objetos.forEach(r); }; sel().forEach(r); if (!t.length) { toast("Select text objects"); return; } marca(); t.forEach(f); cambiado(); }
function extruirSeleccion() {
  const s = sel().filter(o => ["rect", "circulo", "polilinea", "ovalo"].includes(o.t) && (o.t !== "polilinea" || o.cerrada));
  if (!s.length) { toast("Select closed shapes (rectangle, polygon, circle) and then Extrude"); return; }
  pideNum("Create Extrude", [["h", "Extrusion (mm)", opt.altura], ["z", "Bottom Z (mm)", 0]]).then(r => {
    if (!r) return; opt.altura = r.h; guardaOpt(); marca(); const l = listaEdit();
    for (const o of s) { const v = (o.t === "polilinea" && !o.v.some(q => q[2])) ? o.v.map(q => [q[0], q[1]]) : poliAprox(o).slice(0, o.t === "rect" ? 4 : undefined); const n = {id: nid(), t: "extrusion", clase: o.clase, v: dedup(v), z0: r.z, h: r.h}; for (const k of ["lw", "linea", "pluma", "relleno", "nombre"]) if (o[k] !== undefined) n[k] = o[k]; l[l.indexOf(o)] = n; selec.delete(o); selec.add(n); }
    cambiado(); toast("Extrude created: View › Right Isometric to see it in 3D");
  });
}
// sumar / restar / intersecar: en «restar», al primero que seleccionaste se le quitan los demás (como el principal de Vectorworks)
function booleana(op) {
  const s = sel().filter(o => ["extrusion", "solido", "barrido"].includes(o.t) || o.t === "superficie" && !Tres.medidas(o).abierta);
  if (sel().some(o => o.t === "superficie" && !s.includes(o))) { toast("A surface without thickness is not a solid: use Shell first"); return; }
  if (s.length < 2) { toast("Select two or more solids. In Subtract, the first one you select is the one subtracted from"); return; }
  toast("Calculating…", 6000);
  setTimeout(() => {
    marca(); const l = listaEdit(), pos = Math.min(...s.map(o => l.indexOf(o)));
    const r = Tres.booleana(op, clon(s)); for (const k of ["lw", "linea", "pluma"]) if (s[0][k] !== undefined) r[k] = s[0][k];
    for (const o of s) l.splice(l.indexOf(o), 1); l.splice(pos, 0, r);
    selec.clear(); selec.add(r); cambiado(); toast({suma: "Added", resta: "Subtracted", interseccion: "Intersected"}[op] + (r.plano ? "" : " (no top view: check the solids)"));
  }, 20);
}
function descomponerSolido() {
  const s = sel().filter(o => o.t === "solido"); if (!s.length) { toast("Select an added, subtracted or intersected solid"); return; }
  marca(); const l = listaEdit(); selec.clear();
  for (const o of s) { const i = l.indexOf(o); const partes = [o.a, o.b].filter(Boolean).map(x => { x.id = x.id || nid(); if (x.t === "solido" && !x.plano) Tres.planta(x); return x; }); l.splice(i, 1, ...partes); partes.forEach(x => selec.add(x)); }
  cambiado();
}
function dedup(v) { const out = []; for (const q of v) if (!out.length || dist(q, out[out.length - 1]) > 1e-6) out.push(q); if (out.length > 2 && dist(out[0], out[out.length - 1]) < 1e-6) out.pop(); return out; }

/* ---- PDF */
/* ---- File › Export PDF… (opciones como el cuadro de Vectorworks) */
const PAPEL_PDF = {"ISO A0": [1189, 841], "ISO A1": [841, 594], "ISO A2": [594, 420], "ISO A3": [420, 297], "ISO A4": [297, 210]};
// Rasterize PDF: la hoja se pinta por teselas (los navegadores limitan el tamaño de un canvas) y cada tesela va al PDF como imagen
function rasterizaHoja(pdf, h, Q, e, ox, oy, ppp, op) {
  const pxmm = ppp / 25.4, W2 = Math.ceil(Q[0] * pxmm), H2 = Math.ceil(Q[1] * pxmm), T = 2048;
  const cv2 = document.createElement("canvas"), c2 = cv2.getContext("2d", {alpha: false});
  for (let y0 = 0; y0 < H2; y0 += T - 6) for (let x0 = 0; x0 < W2; x0 += T - 6) {      // solapadas: sin costuras entre teselas
    const w = Math.min(T, W2 - x0), hh = Math.min(T, H2 - y0); cv2.width = w; cv2.height = hh;
    c2.setTransform(1, 0, 0, 1, 0, 0); c2.fillStyle = "#fff"; c2.fillRect(0, 0, w, hh);
    const L2 = lienzoCanvas(c2); L2.loci = false; if (op.fondos === false) L2.imagen = null; pintaHoja(L2, h, p => [(ox + p[0] * e) * pxmm - x0, (Q[1] - (oy + p[1] * e)) * pxmm - y0], e * pxmm, op);
    pdf.addImage(cv2.toDataURL("image/png"), "PNG", x0 / pxmm, y0 / pxmm, w / pxmm, hh / pxmm, undefined, "FAST");
  }
}

/* ---- Add / Clip / Intersect Surface (2D): booleanas de polígonos; los arcos se aproximan como hace Vectorworks al recortar */
function anillo(o) {
  const P = [], pon = q => { const u = P[P.length - 1]; if (!u || Math.hypot(u[0] - q[0], u[1] - q[1]) > 1e-6) P.push([q[0], q[1]]); };
  for (const t of recorrido(o).T) { if (t.l) { pon(t.l[0]); pon(t.l[1]); } else if (t.a) ptsArco(t.a.c, t.a.r, t.a.a0, t.a.ba, Math.max(4, Math.ceil(Math.abs(t.a.ba) / 2))).forEach(pon); else if (t.b) ptsBez(t.b, 48).forEach(pon); else if (t.e) ptsOvalo(t.e, 180).forEach(pon); }
  if (P.length > 2 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-6) P.pop();
  return P;
}
function poligonoDe(o) {
  if (o.t === "extrusion") o = {t: "polilinea", v: o.v, cerrada: true};
  const r = [anillo(o)].concat((o.huecos || []).map(h => anillo({t: "polilinea", v: h, cerrada: true})));
  return [r.map(a => a.concat([a[0]]))];
}
function esCerrado(o) { return ["rect", "circulo", "ovalo"].includes(o.t) || (o.t === "polilinea" && o.cerrada); }
function limpiaAnillo(a) {   // quita el punto de cierre y los vértices alineados
  a = a.slice(0, -1); let cambio = true;
  while (cambio && a.length > 3) { cambio = false; for (let i = 0; i < a.length; i++) { const p = a[(i + a.length - 1) % a.length], q = a[i], r = a[(i + 1) % a.length]; const cr = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), L = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1; if (Math.abs(cr) / L < 0.01) { a.splice(i, 1); cambio = true; break; } } }
  return a.map(q => [r3(q[0]), r3(q[1])]);
}
function deMulti(mp, base) {
  return mp.map(pol => { const o = {t: "polilinea", cerrada: true, clase: base.clase, v: limpiaAnillo(pol[0])}; for (const k of ["lw", "linea", "pluma", "relleno", "nombre"]) if (base[k] !== undefined) o[k] = clon(base[k]); const h = pol.slice(1).map(limpiaAnillo).filter(x => x.length > 2); if (h.length) o.huecos = h; return o; }).filter(o => o.v.length > 2);
}
function superficie(op) {
  const l = listaEdit(), s = sel().filter(esCerrado).sort((a, b) => l.indexOf(a) - l.indexOf(b));
  if (s.length < 2) { toast("Select two or more closed objects (rectangles, circles, ovals, closed polylines)"); return; }
  const P = s.map(poligonoDe); let nuevos = [], quitar = [];
  if (op === "suma") { nuevos = deMulti(window.PC.union(...P), s[0]); quitar = s; }
  else if (op === "resta") { for (let i = 0; i < s.length - 1; i++) { nuevos.push(...deMulti(window.PC.difference(P[i], P[P.length - 1]), s[i])); quitar.push(s[i]); } }
  else { nuevos = deMulti(window.PC.intersection(...P), s[0]); }
  if (op !== "suma" && op !== "resta" && !nuevos.length) { toast("The objects do not overlap"); return; }
  marca();
  const pos = Math.min(...quitar.map(o => l.indexOf(o)).concat([l.length]));
  for (const o of quitar) l.splice(l.indexOf(o), 1);
  l.splice(Math.min(pos, l.length), 0, ...nuevos.map(o => (o.id = nid(), o)));
  selec.clear(); nuevos.forEach(o => selec.add(o)); cambiado();
  toast({suma: "Add Surface", resta: "Clip Surface", interseccion: "Intersect Surface"}[op] + ": " + nuevos.length + " object" + (nuevos.length === 1 ? "" : "s"));
}

/* ======================================================================== menús */
const MENUS = {
  archivo: () => [["New…", dlgNuevo], ["Open…", dlgAbrir, "⌘O"], Archivo.menu()[0], "-", ["Close", () => cerrarDibujo()], ["Save", () => Archivo.guardaTodo(), "⌘S"], ...Proy.ordenes(), ["Save As…", dlgGuardarComo], Archivo.menu()[1], "-", ["Project Sharing", null, "", false, Proy.menu()], "-", ["Page Setup…", dlgPagina], ["Export Page to PDF", exportaPagina, "⌘P"], ["Export PDF…", exportarPdf], ["Publish…", publicar], ["Export to Vectorworks (.vwx)", aVectorworks], ["Export DWG (AutoCAD)", exportaDwg], ["Export IFC", exportaIfc], "-", ["Export STL at Scale…", exportaStl], "-", ["Import DWG/DXF…", () => importaDwg()], ["Import PDF as Vectors…", BIM.importaPdfVector], ["Import Image/PDF as Underlay…", () => window.importaFondo && importaFondo()], ["Import from Vectorworks (.vwx)…", () => importaVwx()], "-", ["Version History…", () => historial()], ...Archivo.menuInst().flatMap(x => ["-", x])],
  edicion: () => [["Undo", deshacer, "⌘Z", !hist.length], ["Redo", rehacer, "⇧⌘Z", !fut.length], "-", ["Cut", cortar, "⌘X"], ["Copy", copiar, "⌘C"], ["Paste", () => pegar(false), "⌘V", !portapapeles], ["Paste in Place", () => pegar(true), "⌥⌘V", !portapapeles], "-", ["Duplicate", () => { marca(); duplicaSel(10 * escalaAct(), -10 * escalaAct()); cambiado(); }, "⌘D"], ["Clear", borrarSel, "⌫"], "-", ["Select All", selTodo, "⌘A"]],
  vista: () => [["Zoom", null, "", false, [["Fit to Page Area", encuadraPagina, "⌘4"], ["Fit to Drawing", encuadrar], ["Zoom In", () => zoom(1.5), "⌘+"], ["Zoom Out", () => zoom(1 / 1.5), "⌘−"]]], ["Class Options", null, "", false, OPCIONES.map(([k, t]) => [(opClases() === k ? "✓ " : "   ") + t, () => { opt.clasesOp = k; guardaOpt(); pintaPaletas(); pedir(); }])], ["Layer Options", null, "", false, OPCIONES.map(([k, t]) => [(opCapas() === k ? "✓ " : "   ") + t, () => { opt.capasOp = k; guardaOpt(); pintaPaletas(); pedir(); }])], "-", ["Standard Views", null, "", false, VISTAS3D.map(v => [v, () => vistaEstandar(v)])], "-", ["Create Viewport…", crearViewport], ["Create Section Viewport…", () => { if (vista.tipo !== "capa") irVista("capa"); if (window.Tres) Tres.cerrar(); ponHerr("corte"); }], "-", ["Go To Layer", null, "", false, [["Design Layers", () => irVista("capa")]].concat(D.hojas.map(h => ["Sheet Layer " + h.n, () => irVista(h.id)]))], ["Dark Mode", null, "", false, [["auto", "Automatic (as the Mac / iPad)"], ["claro", "Light"], ["oscuro", "Dark"]].map(([k, t]) => [((opt.tema || "auto") === k ? "✓ " : "   ") + t, () => { opt.tema = k; guardaOpt(); aplicaTema(); }])], ["Interface", null, "", false, [["auto", "Automatic (by device)"], ["escritorio", "Desktop"], ["tableta", "Tablet"], ["movil", "Phone"]].map(([k, t]) => [((opt.disp || "auto") === k ? "✓ " : "   ") + t, () => { opt.disp = k; guardaOpt(); aplicaDisp(); }])], ["Palettes", () => $("bPaletas").click()]],
  texto: () => [["Size", null, "", false, [4, 5, 6, 8, 10, 12, 14, 18, 24].map(n => [n + " pt", () => textoSel(o => o.pt = n)])], ["Font Style", null, "", false, [["Plain", () => textoSel(o => { o.negrita = false; o.cursiva = false; })], ["Bold", () => textoSel(o => o.negrita = !o.negrita), "⌘B"], ["Italic", () => textoSel(o => o.cursiva = !o.cursiva), "⌘I"]]], ["Alignment", null, "", false, [["Left", () => textoSel(o => o.alin = "izq")], ["Center", () => textoSel(o => o.alin = "centro")], ["Right", () => textoSel(o => o.alin = "der")]]], ["Spacing", null, "", false, [["Single", () => textoSel(o => o.interlineado = 1.2)], ["1 1/2", () => textoSel(o => o.interlineado = 1.8)], ["Double", () => textoSel(o => o.interlineado = 2.4)]]], ["Capitalization", null, "", false, [["UPPERCASE", () => textoSel(o => o.txt = o.txt.toUpperCase())], ["lowercase", () => textoSel(o => o.txt = o.txt.toLowerCase())], ["Sentence case", () => textoSel(o => o.txt = o.txt.charAt(0).toUpperCase() + o.txt.slice(1).toLowerCase())]]], "-", ["Edit Text", () => { const t = sel().find(o => o.t === "texto"); if (t) editaTextoEnSitio(t); }, "double tap"], ["Font: Helvetica", null, "", true]],
  modificar: () => [["Move", null, "", false, [["Move…", dlgMover, "⌘M"], ["Move by Points", () => ponHerr("moverpts")], ["Duplicate Array…", dlgMatriz]]], ["Send", null, "", false, [["Bring to Front", () => enviar("frente"), "⌘F"], ["Bring Forward", () => enviar("adelante")], ["Send Backward", () => enviar("atras")], ["Send to Back", () => enviar("fondo"), "⌘B"]]], ["Align", null, "", false, [["Left", () => alinear("izq")], ["Center (horizontal)", () => alinear("ch")], ["Right", () => alinear("der")], "-", ["Top", () => alinear("arr")], ["Center (vertical)", () => alinear("cv")], ["Bottom", () => alinear("abj")], "-", ["Distribute Horizontally (equal gaps)", () => repartir(0)], ["Distribute Vertically (equal gaps)", () => repartir(1)], ["Distribute Centers Horizontally", () => repartir(0, true)], ["Distribute Centers Vertically", () => repartir(1, true)]]], ["Rotate", null, "", false, [["Rotate Left 90°", () => transfMenu(M.girar(centroSel(), 90)), "⌘L"], ["Rotate Right 90°", () => transfMenu(M.girar(centroSel(), -90)), "⇧⌘L"], ["Rotate…", dlgGirar], "-", ["Flip Horizontal", () => { const c = centroSel(); transfMenu(M.simetria(c, [c[0], c[1] + 1])); }], ["Flip Vertical", () => { const c = centroSel(); transfMenu(M.simetria(c, [c[0] + 1, c[1]])); }]]], ["Scale Objects…", dlgEscalar], "-", ["Hatch…", dlgTrama], ["New or Edit Hatch…", () => nuevaTrama((sel()[0] && (atrib(sel()[0]).relleno || {}).trama) || "")], "-", ["Fillet", () => ponHerr("empalme")], ["Chamfer", () => ponHerr("chaflan")], ["Split", () => ponHerr("partir")], ["Connect/Combine", () => ponHerr("conectar")], ["Reshape", () => ponHerr("reformar")], ["Trim", () => ponHerr("recortar"), "⌘T"], ["Join", unir, "⌘J"], "-", ["Add Surface", () => superficie("suma")], ["Clip Surface", () => superficie("resta")], ["Intersect Surface", () => superficie("interseccion")], "-", ["Compose", componer], ["Decompose", descomponer], ["Convert", null, "", false, [["Convert to Polyline", convertirPoli], ["Convert to Lines", descomponer], ["Convert to Group", simboloAGrupo], "-", ["Convert Copy to Lines…", convertirCopiaLineas]]], ["Create Symbol…", crearSimbolo], ["Edit Symbol", () => { const o = sel().find(x => x.t === "simbolo"); if (o) editaSimbolo(o); else toast("Select a symbol"); }], "-", ["Divide…", dividir], "-", ["Group", agrupar, "⌘G"], ["Ungroup", desagrupar, "⌘U"], ["Edit Group", () => editarGrupo(), "⌘["], ["Exit Group", salirGrupo, "⌘]", !pilaGrupo.length], "-", ["Lock", () => bloquear(true), "⌘K"], ["Unlock", () => bloquear(false), "⇧⌘K"]],
  modelo: () => [["Extrude…", extruirSeleccion, "⌘E"], ["Sweep…", barrer], ["Extrude Along Path…", () => Nurbs.dlgCamino()], ["Loft Surface…", () => Nurbs.dlgLoft()], ["NURBS", null, "", false, [["Convert to NURBS Curve…", () => Nurbs.aCurvas()], ["NURBS Surface…", () => Nurbs.dlgRejilla()], ["Create Surface from Curves", () => Nurbs.dlgBordes()], ["Reshape", () => en3D("puntos")], ["Rotate 3D…", () => Nurbs.girar3D()]]], ["Shell…", () => Nurbs.dlgShell()], "-", ["Push/Pull", () => en3D("push")], "-", ["Fillet Edge", () => en3D("redondeo")], ["Chamfer Edge", () => en3D("chaflan")], "-", ["Add Solids", () => booleana("suma"), "⌥⌘A"], ["Subtract Solids…", () => booleana("resta"), "⌥⌘S"], ["Intersect Solids", () => booleana("interseccion"), "⌥⌘I"], ["Edit Solid", () => { const o = sel().find(x => x.t === "solido"); if (o) editaSolido(o); else toast("Select a solid"); }], ["Decompose Solid", descomponerSolido], "-", ["Move 3D…", mover3D, "⌥⌘M"], "-", ["Standard Views", null, "", false, VISTAS3D.map(v => [v, () => vistaEstandar(v)])], ["Convert Copy to Lines…", convertirCopiaLineas]],
};
MENUS.aec = () => [["Wall", () => ponHerr("muro"), "9"], ["Door / Window / Opening", () => ponHerr("abertura"), "⌥⇧D"], ["Stair", () => ponHerr("escalera")], ["Space", () => ponHerr("espacio")], "-", ["Grid Line", () => ponHerr("eje")], ["Create Grid…", () => Obra.dlgReticula()], ["Column", () => ponHerr("pilar")], ["Structural Member", () => ponHerr("viga")], ["Slab", () => ponHerr("forjado")], ["Ramp", () => ponHerr("rampa")], ["Railing", () => ponHerr("barandilla")], ["Roof", () => ponHerr("cubierta")], ["Terrain", null, "", false, [["Create Site Model…", () => Cuerpos.dlgTerreno()], ["Contour Elevations", () => ponHerr("cotacurvas")], ["Crop Site Model to Selected Shape", () => Cuerpos.recorta()]]], "-", ["Redraw as Polylines (walls, objects)", BIM.redibuja], ["Create Walls from Drawing", BIM.murosDesdeDibujo], ["Create Spaces from Walls", BIM.espacios], "-", ["Mark as Study", () => BIM.estudio(true)], ["Unmark Study", () => BIM.estudio(false)], "-", ["Check Drawing…", BIM.abrePanel], ["Check Settings…", BIM.ajustes], ["Purge…", dlgPurga], "-", ["Export IFC", exportaIfc]];
MENUS.herramientas = () => [["Dims/Notes", null, "", false, [["Elevation Benchmark", () => ponHerr("nivel")], ["Slope", () => ponHerr("pendiente")], ["North Arrow", () => ponHerr("norte")], ["Scale Bar", () => ponHerr("escalag")], ["Break Line", () => ponHerr("ruptura")], ["Detail Callout", () => ponHerr("detalle")]]], ["Reports", null, "", false, [["Area Schedule…", dlgCuadroSup], ["Export Area Schedule (CSV)", csvSuperficies]]], "-", ["Import Image/PDF as Underlay…", () => window.importaFondo && importaFondo()], ["Import DWG/DXF…", () => importaDwg()], ["Import PDF as Vectors…", BIM.importaPdfVector], ["Calibrate Underlay Scale", () => window.calibraFondo && calibraFondo(), "", !sel().some(o => o.t === "imagen")], "-", ["Resource Manager…", () => window.gestorRecursos && gestorRecursos()], ["Import from Vectorworks (.vwx)…", () => window.importaVwx && importaVwx()], "-", ["Purge…", dlgPurga], ["Version History…", () => window.historial && historial()]];
let menuAbierto = null;
function cierraMenus() { $("desplegable").hidden = true; document.querySelectorAll(".menu.abierto").forEach(m => m.classList.remove("abierto")); menuAbierto = null; const s = document.querySelector(".desplegable.sub"); if (s) s.remove(); }
function hojaMenu(items, atras) {
  const el = $("desplegable"); el.hidden = false; el.style.left = el.style.top = "";
  el.innerHTML = (atras.length ? '<div class="it volver"><span>‹ Back</span></div>' : "") + items.map((it, i) => it === "-" ? '<div class="sep"></div>' : '<div class="it' + (it[3] ? " off" : "") + '" data-i="' + i + '"><span>' + esc(it[0]) + '</span><small>' + (it[4] ? "›" : "") + '</small></div>').join("");
  el.scrollTop = 0; if (atras.length) el.querySelector(".volver").onclick = ev => { ev.stopPropagation(); hojaMenu(atras[atras.length - 1], atras.slice(0, -1)); };
  el.querySelectorAll("[data-i]").forEach(d => d.onclick = ev => { ev.stopPropagation(); const it = items[+d.dataset.i]; if (it[4]) { hojaMenu(typeof it[4] === "function" ? it[4]() : it[4], atras.concat([items])); return; } cierraMenus(); if (it[1]) it[1](); });
}
function abreLista(items, x, y, sub) {
  if (document.documentElement.classList.contains("movil")) { hojaMenu(items, []); return; }
  let el = sub ? document.createElement("div") : $("desplegable");
  if (sub) { el.className = "desplegable sub"; document.body.appendChild(el); } el.hidden = false;
  el.innerHTML = items.map((it, i) => it === "-" ? '<div class="sep"></div>' : '<div class="it' + (it[3] ? " off" : "") + '" data-i="' + i + '"><span>' + esc(it[0]) + '</span><small>' + (it[4] ? "›" : esc(it[2] || "")) + '</small></div>').join("");
  el.style.left = Math.min(x, innerWidth - 240) + "px"; el.style.top = y + "px";
  el.querySelectorAll(".it").forEach(d => {
    const it = items[+d.dataset.i];
    const abreSub = () => { const s = document.querySelector(".desplegable.sub"); if (s && !sub) s.remove(); if (it[4] && !sub) { const r = d.getBoundingClientRect(); abreLista(it[4], r.right - 4 > innerWidth - 240 ? r.left - 200 : r.right - 4, r.top, true); } };
    d.onmouseenter = abreSub;
    d.onclick = ev => { ev.stopPropagation(); if (it[4]) { abreSub(); return; } cierraMenus(); if (it[1]) { if (typeof Espacio !== "undefined") Espacio.ult = it[1]; it[1](); } };
  });
}
function ataMenu(m) {
  const abre = () => { cierraMenus(); m.classList.add("abierto"); menuAbierto = m.dataset.m; const r = m.getBoundingClientRect(); abreLista(MENUS[m.dataset.m](), r.left, r.bottom); };
  m.onclick = ev => { ev.stopPropagation(); if (menuAbierto === m.dataset.m) cierraMenus(); else abre(); };
  m.onmouseenter = () => { if (menuAbierto && menuAbierto !== m.dataset.m) abre(); };
}
document.querySelectorAll(".menu").forEach(ataMenu);
document.addEventListener("pointerdown", ev => { if (!ev.target.closest(".desplegable") && !ev.target.closest(".menu") && !ev.target.closest("#bMenu")) cierraMenus(); });

/* ---- teclado */
addEventListener("keydown", ev => {
  const enModal = ev.target.closest && (ev.target.closest(".modal") || ev.target.id === "edTexto");
  if (ev.key === "Escape" && !enModal) { ev.preventDefault(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); cancelaAccion(); return; }
  const enInput = ["INPUT", "TEXTAREA", "SELECT"].includes(ev.target.tagName) && ev.target.id !== "num";
  if (enInput) return;
  // como en Vectorworks: X cancela y vuelve a la flecha
  if (ev.key.toLowerCase() === "x" && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { ev.preventDefault(); cancelaAccion(true); if (herr !== "sel") ponHerr("sel"); return; }
  // empezar a escribir una medida: va al primer campo de la barra de datos
  if (!ev.metaKey && !ev.ctrlKey && /^[0-9.,\-]$/.test(ev.key) && DIBUJO.includes(herr) && (pts.length || cadena) && !$("datos").hidden) { const i = $("datos").querySelector("input"); if (i) { ev.preventDefault(); i.focus(); i.value = ev.key; i.oninput(); return; } }
  if (ev.key === "Tab" && DIBUJO.includes(herr) && !$("datos").hidden) { ev.preventDefault(); const i = $("datos").querySelector("input"); if (i) i.focus(); return; }
  if (ev.target.id !== "num" && !document.querySelector(".modal") && Espacio.tecla(ev)) return;
  const cmd = ev.metaKey || ev.ctrlKey, k = ev.key.toLowerCase();
  if (ev.key === " " && ev.target.id !== "num") { espacio = true; ev.preventDefault(); }
  if (ev.key === "Shift") { orto = true; $("bOrto").classList.add("on"); }
  if (false) { if (calib) { calib = null; ayuda(); } else if (colocar) { colocar = null; ponHerr("sel"); } else if (pts.length || cadena) { pts = []; tmp = null; cadena = null; } else if (herr !== "sel") ponHerr("sel"); else if (pilaGrupo.length) salirGrupo(); else if (anot) salirAnot(); else selec.clear(); cierraMenus(); pintaPaletas(); ayuda(); pedir(); }
  if (ev.key === "Enter" && ev.target.id !== "num") termina();
  if ((ev.key === "Backspace" || ev.key === "Delete") && ev.target.id !== "num") { ev.preventDefault(); borrarSel(); }
  if (cmd) {
    const kc = (ev.code || "").replace("Key", "").toLowerCase();
    if (ev.altKey && kc === "c" && Proy.activo()) { ev.preventDefault(); Proy.enviar(false); return; }
    if (ev.altKey && ["a", "s", "i"].includes(kc)) { ev.preventDefault(); booleana({a: "suma", s: "resta", i: "interseccion"}[kc]); return; }
    const acc = {z: () => ev.shiftKey ? rehacer() : deshacer(), s: () => Archivo.guardaTodo(), o: dlgAbrir, c: copiar, x: cortar, v: () => pegar(ev.altKey), d: () => { marca(); duplicaSel(10 * escalaAct(), -10 * escalaAct()); cambiado(); }, a: selTodo, g: agrupar, u: desagrupar, j: unir, k: () => bloquear(!ev.shiftKey), l: () => transfMenu(M.girar(centroSel(), ev.shiftKey ? -90 : 90)), e: extruirSeleccion, f: () => enviar("frente"), b: () => sel().some(o => o.t === "texto") ? textoSel(o => o.negrita = !o.negrita) : enviar("fondo"), i: () => textoSel(o => o.cursiva = !o.cursiva), "4": encuadraPagina, p: exportaPagina, t: () => ponHerr("recortar"), "[": () => editarGrupo(), "]": salirGrupo};
    if (acc[k]) { ev.preventDefault(); acc[k](); }
    return;
  }
  if (ev.target.id === "num") return;
});
addEventListener("keyup", ev => { if (ev.key === " ") espacio = false; if (ev.key === "Shift") { orto = $("bOrto").dataset.fijo === "1"; $("bOrto").classList.toggle("on", orto); } });
// entrada numérica: «3000» (en la dirección del cursor), «3000,90» (longitud, ángulo), «3000;1200» (Δx;Δy o ancho;alto); en Rotar, el ángulo
$("num").addEventListener("keydown", ev => {
  if (ev.key !== "Enter") return; ev.preventDefault();
  const t = $("num").value.trim().replace(/\s+/g, ""); $("num").value = "";
  if (!t) { termina(); return; }
  if (herr === "rotar" && pts.length >= 1 && selec.size) { const a = parseFloat(t.replace(",", ".")); if (isFinite(a)) { marca(); aplicaTransfSel(M.girar(pts[0], a), opt.duplicar); pts = []; tmp = null; cambiado(); } return; }
  if (herr === "desfase") { const d = parseFloat(t.replace(",", ".")); if (d > 0) { opt.desfase = d; guardaOpt(); pintaModo(); } return; }
  if (!pts.length) { toast("First click the start point"); return; }
  const u = pts[pts.length - 1]; let p = null, m;
  if ((m = t.match(/^(-?[\d.]+)[;x](-?[\d.]+)$/))) p = [u[0] + +m[1], u[1] + +m[2]];
  else if ((m = t.match(/^([\d.]+)(?:[,<@](-?[\d.]+))?$/))) {
    const L = +m[1]; let a; if (m[2] !== undefined) a = rad(+m[2]); else { const c = cursorUlt ? aEdit(...cursorUlt) : [u[0] + 1, u[1]], q = conOrto(c); a = Math.atan2(q[1] - u[1], q[0] - u[0]); }
    p = ["circulo", "polreg"].includes(herr) ? [u[0] + L, u[1]] : [u[0] + L * Math.cos(a), u[1] + L * Math.sin(a)];
  }
  if (!p) { toast("Type «length», «length,angle» or «Δx;Δy» (mm)"); return; }
  if (herr === "cadena") clicCadena(p); else clic(p); pedir();
});

/* ======================================================================== barra de vista */
function irVista(v) {
  anot = null; pilaGrupo = []; selec.clear();
  if (v === "capa") vista = {tipo: "capa", capa: vista.capa || D.capas[0].id};
  else if (D.capas.some(c => c.id === v)) vista = {tipo: "capa", capa: v};
  else vista = {tipo: "hoja", id: v, capa: vista.capa};
  if (herr === "viewport" && vista.tipo !== "hoja") ponHerr("sel");
  pintaTodo(); encuadrar();
}
$("selVista").onchange = () => irVista($("selVista").value);
$("selCapa").onchange = () => { const id = $("selCapa").value; if (sel().length && vista.tipo === "capa" && D.capas.some(c => c.id === id) && confirm("Move the selection to this layer?")) { marca(); const dest = D.capas.find(c => c.id === id); if (dest) for (const o of sel()) { const l = listaEdit(); l.splice(l.indexOf(o), 1); dest.objetos.push(o); } cambiado(); } irVista(id); };
$("selClase").onchange = () => { if (sel().length) { marca(); for (const o of sel()) o.clase = $("selClase").value; cambiado(); } else { pintaPila(); pintaNav(); pedir(); } };
$("bOrto").onclick = () => { orto = !orto; $("bOrto").dataset.fijo = orto ? "1" : ""; $("bOrto").classList.toggle("on", orto); };
setTimeout(pintaSnaps, 0);
$("bDeshacer").onclick = deshacer; $("bRehacer").onclick = rehacer;
$("bSalirGrupo").onclick = salirGrupo; $("bSalirAnot").onclick = salirAnot;
$("bPaletas").onclick = () => { const c = $("cuerpo"); if (palEncima()) c.classList.toggle("conpal"); else c.classList.toggle("sinpal"); setTimeout(tam, 30); };
/* ---- dispositivo: escritorio, tableta o móvil. Lo decide el puntero y el tamaño, y cambia al girar o al cambiar la ventana */
const mqDedo = matchMedia("(pointer:coarse)");
function dispositivo() { const w = innerWidth, h = innerHeight; if (opt.disp && opt.disp !== "auto") return opt.disp; if (w <= 600 || (mqDedo.matches && Math.min(w, h) <= 500)) return "movil"; return mqDedo.matches ? "tableta" : "escritorio"; }
const palEncima = () => dispositivo() === "movil" || innerWidth <= 900;
function aplicaDisp() {
  const d = dispositivo(), c = document.documentElement.classList;
  for (const x of ["movil", "tableta", "escritorio"]) c.toggle(x, x === d);
  c.toggle("tactil", d !== "escritorio"); c.toggle("palencima", palEncima()); c.toggle("tumbado", d === "movil" && innerWidth > innerHeight);
  if (!palEncima()) $("cuerpo").classList.remove("conpal");
  if (typeof Espacio !== "undefined") Espacio.aplica(d);
  requestAnimationFrame(tam); setTimeout(tam, 250);
}
addEventListener("resize", aplicaDisp); addEventListener("orientationchange", aplicaDisp); if (mqDedo.addEventListener) mqDedo.addEventListener("change", aplicaDisp);
// móvil: los menús van en una hoja desde abajo y las paletas, de una en una
$("bMenu").onclick = ev => { ev.stopPropagation(); if (!$("desplegable").hidden) { cierraMenus(); return; } abreLista([...document.querySelectorAll(".menu")].map(m => [m.textContent, null, "", false, () => MENUS[m.dataset.m]()]), 0, 0); };
document.querySelectorAll("#tabsPal [data-p]").forEach(b => b.onclick = () => verPaleta(b.dataset.p));
function verPaleta(p) { $("paletas").dataset.ver = p; document.querySelectorAll("#tabsPal [data-p]").forEach(b => b.classList.toggle("on", b.dataset.p === p)); }
$("bCierraPal").onclick = () => { $("cuerpo").classList.remove("conpal"); setTimeout(tam, 30); };
// acciones que en el escritorio van con el teclado (Supr, Intro, Esc, ⌘D)
function pintaAcciones() {
  const el = $("acciones"), dib = pts.length || cadena || colocar || calib, n = selec.size, clave = [dib ? 1 : 0, cadena || pts.length > 1 ? 1 : 0, n ? 1 : 0, pilaGrupo.length, anot ? 1 : 0, herr].join();
  if (el.dataset.k === clave) return; el.dataset.k = clave;
  const l = []; if (cadena || (pts.length > 1 && ["polilinea", "poligono", "muro", "escalera", "recvp", "forjado", "rampa", "barandilla", "cubierta"].includes(herr))) l.push(["Finish", termina]);
  if (dib || (herr !== "sel" && herr !== "mano")) l.push([dib ? "Cancel" : "Done", () => cancelaAccion(!dib)]);
  else if (n) l.push(["Info", () => { verPaleta("info"); $("cuerpo").classList.add("conpal"); setTimeout(tam, 30); }], ["Duplicate", () => { marca(); duplicaSel(10 * escalaAct(), -10 * escalaAct()); cambiado(); }], ["Delete", borrarSel], ["Deselect", () => { selec.clear(); pintaPaletas(); pedir(); }]);
  if (!dib && !n && (pilaGrupo.length || anot)) l.push(["Exit " + (pilaGrupo.length ? "Group" : "Viewport"), () => cancelaAccion()]);
  el.innerHTML = l.map((x, i) => '<button data-i="' + i + '">' + x[0] + '</button>').join(""); el.hidden = !l.length;
  el.querySelectorAll("button").forEach(b => b.onclick = () => { l[+b.dataset.i][1](); pedir(); });
}
$("nombre").addEventListener("change", () => { D.nombre = $("nombre").value; cambiado(); });
function clasesLista() {
  const usadas = new Set(); recorreTodo(o => usadas.add(o.clase));
  const borr = new Set(D.clasesBorradas || []);
  return [...new Set(ORDEN_CL.concat(Object.keys(BIB.clases).filter(c => mostrarTodas || usadas.has(c) || /^l-|^f-|^Dimension|^arv|^mobil/i.test(c)).sort(), Object.keys(D.clases || {}), [...usadas].filter(Boolean)))].filter(c => !borr.has(c) || usadas.has(c));
}
let mostrarTodas = false;
function pintaBarra() {
  $("selVista").innerHTML = '<option value="capa">Design Layers</option>' + D.hojas.map(h => '<option value="' + h.id + '"' + (vista.tipo === "hoja" && vista.id === h.id ? " selected" : "") + '>Sheet ' + esc(h.n) + '</option>').join("");
  if (vista.tipo === "capa") $("selVista").value = "capa";
  $("selCapa").innerHTML = D.capas.map(c => '<option value="' + c.id + '"' + (c === capaAct() ? " selected" : "") + '>' + esc(c.n) + ' · 1:' + c.escala + '</option>').join("");
  $("selCapa").disabled = vista.tipo === "hoja"; if (enEspacio()) Espacio.capas();
  const act = $("selClase").value || "l-0.05", cl = clasesLista();
  $("selClase").innerHTML = cl.map(c => '<option' + (c === act ? " selected" : "") + '>' + esc(c) + '</option>').join("");
  $("grupoEd").hidden = !pilaGrupo.length; $("anotEd").hidden = !anot; if (anot) $("anotNom").textContent = "«" + (anot.vp.n || "viewport") + "»";
}

/* ======================================================================== paletas */
const GROSORES = [0.03, 0.05, 0.07, 0.10, 0.13, 0.18, 0.25, 0.35, 0.50, 0.70];
const hex = c => "#" + (c || [0, 0, 0]).map(x => ("0" + x.toString(16)).slice(-2)).join("");
const deHex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function pintaPaletas() { pintaBarra(); Proy.pinta(); pintaAtr(); pintaInfo(); pintaNav(); }
function pintaTodo() { cargaMisVis(); verDoc++; if (window.Tres) Tres.refresca(); pintaPaletas(); ayuda(); pedir(); }
function valorComun(lista, f) { const v = lista.map(f); return v.every(x => JSON.stringify(x) === JSON.stringify(v[0])) ? v[0] : "—"; }
/* ---- Attributes: muestras visuales (como la paleta de Vectorworks): relleno/trama, pluma, grosor y tipo de línea tal como quedan */
const PXMM = 4;   // px de muestra por mm de papel
function lienzoMuestra(w, h) { const c = document.createElement("canvas"), r = window.devicePixelRatio || 1; c.width = w * r; c.height = h * r; c.style.width = w + "px"; c.style.height = h + "px"; const x = c.getContext("2d"); x.scale(r, r); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); return [c, x]; }
function muestraRelleno(rel, w, h) {
  const [c, x] = lienzoMuestra(w || 64, h || 20);
  if (rel && (rel.trama || rel.color)) {
    // la muestra se ajusta a la trama: unas cuantas repeticiones caben siempre (las de AutoCAD son mucho más grandes que las arv)
    let kk = PXMM; const t = rel.trama && (BIB.tramas[rel.trama] || ((D && D.recursos || {}).tramas || {})[rel.trama]);
    if (t) { const rep = Math.max(...t.niveles.map(nv => Math.max(nv.esp || 0, nv.periodo || 0))); if (rep > 0) kk = Math.min(6, Math.max(0.05, 5 / rep)); }
    const o = {t: "rect", clase: "l-0.05", a: [0, 0], b: [(w || 64) / kk, (h || 20) / kk], relleno: rel, lw: 0.05 * PXMM / kk}; escalaPintado = 1; FAC = facVP(null);
    pintaObj(lienzoCanvas(x), o, p => [p[0] * kk, (h || 20) - p[1] * kk], kk, 1, {});
  }
  else { x.strokeStyle = "#000"; x.lineWidth = 0.5; x.strokeRect(0.5, 0.5, (w || 64) - 1, (h || 20) - 1); x.beginPath(); x.moveTo(1, (h || 20) - 1); x.lineTo((w || 64) - 1, 1); x.stroke(); }
  return c;
}
function muestraLinea(lw, linea, pluma, w) {
  const [c, x] = lienzoMuestra(w || 90, 14), g = guionesDe(linea);
  if (g === "sin") { x.fillStyle = "#999"; x.font = "10px Helvetica"; x.fillText("None", 4, 11); return c; }
  x.strokeStyle = pluma ? "rgb(" + pluma.join(",") + ")" : "#000"; x.lineWidth = Math.max(0.6, (lw || 0.05) * PXMM * 2); if (g) x.setLineDash(g.map(v => Math.max(0.5, v * PXMM)));
  x.beginPath(); x.moveTo(3, 7); x.lineTo((w || 90) - 3, 7); x.stroke(); return c;
}
function muestraColor(col) { const [c, x] = lienzoMuestra(22, 16); x.fillStyle = "rgb(" + (col || [0, 0, 0]).join(",") + ")"; x.fillRect(2, 2, 18, 12); x.strokeStyle = "#000"; x.lineWidth = 0.5; x.strokeRect(2.5, 2.5, 17, 11); return c; }
// lista desplegable con muestras
function abrePop(ancla, items, elegir) {
  document.querySelectorAll(".popAtr").forEach(e => e.remove());
  const p = document.createElement("div"); p.className = "popAtr"; document.body.appendChild(p);
  items.forEach(it => { const f = document.createElement("div"); f.className = "it" + (it.on ? " on" : ""); if (it.muestra) f.appendChild(it.muestra); const t = document.createElement("span"); t.textContent = it.t; f.appendChild(t); f.onclick = () => { p.remove(); elegir(it.v); }; p.appendChild(f); });
  const r = ancla.getBoundingClientRect(); p.style.left = Math.min(r.left, innerWidth - p.offsetWidth - 6) + "px"; p.style.top = Math.min(r.bottom + 2, innerHeight - p.offsetHeight - 6) + "px";
  setTimeout(() => document.addEventListener("pointerdown", function f(ev) { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener("pointerdown", f, true); } }, true), 0);
}
function pintaAtr() {
  const s = sel(), fuente = s.length ? s : [defAtr], p = $("pAtr");
  const rel = valorComun(fuente, o => o.relleno), lw = valorComun(fuente, o => o.lw), ln = valorComun(fuente, o => o.linea), pl = valorComun(fuente, o => o.pluma);
  const cl = s.length ? valorComun(s, o => o.clase) : claseAct(), dc = defClase(cl === "—" ? "l-0.05" : cl);
  const tr = nombresTrama();
  const tipoRel = rel === "—" ? "—" : rel === undefined ? "clase" : rel === null ? "no" : rel.trama ? "trama" : rel.patron ? "pastel" : "solido";
  // lo que se ve: el valor propio o el de la clase
  const relV = rel === undefined ? (dc.relleno || null) : rel === "—" ? null : rel, lwV = lw === undefined || lw === "—" ? (dc.lw || 0.05) : lw, lnV = ln === undefined || ln === "—" ? dc.linea : ln, plV = pl === undefined || pl === "—" ? (dc.pluma || [0, 0, 0]) : pl;
  const deClase = v => v === undefined ? '<i class="porClase" title="Class Style">⌗</i>' : v === "—" ? '<i class="porClase">—</i>' : "";
  p.innerHTML = (s.length ? "" : '<div class="gris" style="margin-bottom:4px">No selection: defaults for new objects</div>') +
    '<div class="filaAt"><span>Fill</span><select id="aRel">' + [["clase", "Class Style"], ["no", "None"], ["solido", "Solid"], ["pastel", "Pattern"], ["trama", "Hatch"]].map(([v, t]) => '<option value="' + v + '"' + (v === tipoRel ? " selected" : "") + '>' + t + '</option>').join("") + (tipoRel === "—" ? "<option selected>—</option>" : "") + '</select><button class="mu" id="mRel" title="' + esc(relV && relV.trama ? relV.trama : "") + '"></button></div>' +
    '<div class="filaAt"><span>Pen</span><select id="aPl"><option value="clase"' + (pl === undefined ? " selected" : "") + '>Class Style</option><option value="color"' + (pl && pl !== "—" ? " selected" : "") + '>Solid</option>' + (pl === "—" ? "<option selected>—</option>" : "") + '</select><button class="mu" id="mPl"></button></div>' +
    '<div class="filaAt"><span>Thickness</span><button class="mu ancho" id="mLw"></button><b class="val">' + lwV.toFixed(2).replace(".", ",") + '</b>' + deClase(lw) + '</div>' +
    '<div class="filaAt"><span>Line Type</span><button class="mu ancho" id="mLn"></button>' + deClase(ln) + '</div>' +
    (relV && relV.trama ? '<div class="gris" style="font-size:10px;margin-top:2px">Hatch: ' + esc(relV.trama) + (rel === undefined ? " (class)" : "") + '</div>' : "") +
    '<input type="color" id="aCol" hidden>';
  $("mRel").appendChild(muestraRelleno(relV, 62, 18)); $("mPl").appendChild(muestraColor(plV));
  $("mLw").appendChild(muestraLinea(lwV, null, null, 90)); $("mLn").appendChild(muestraLinea(Math.max(lwV, 0.1), lnV, null, 90));
  const color = (ini, f) => { const c = $("aCol"); c.value = hex(ini); c.oninput = c.onchange = () => f(deHex(c.value)); c.click(); };
  $("aRel").onchange = e => { const v = e.target.value; if (v === "trama") { abrePopTramas($("mRel"), tr, relV && relV.trama); return; } ponAtr("relleno", v === "clase" ? undefined : v === "no" ? null : v === "pastel" ? {color: (relV && relV.color) || [190, 210, 240], patron: true} : {color: (relV && relV.color) || [0, 0, 0]}); };
  $("mRel").onclick = () => { if (tipoRel === "solido" || tipoRel === "pastel") color(rel.color, c => ponAtr("relleno", tipoRel === "pastel" ? {color: c, patron: true} : {color: c})); else abrePopTramas($("mRel"), tr, relV && relV.trama); };
  $("aPl").onchange = e => ponAtr("pluma", e.target.value === "clase" ? undefined : plV);
  $("mPl").onclick = () => color(plV, c => ponAtr("pluma", c));
  $("mLw").onclick = () => abrePop($("mLw"), [{t: "Class Style (" + (dc.lw || 0.05).toFixed(2).replace(".", ",") + ")", v: "clase", on: lw === undefined, muestra: muestraLinea(dc.lw || 0.05, null, null, 70)}].concat(GROSORES.map(g => ({t: g.toFixed(2).replace(".", ",") + " mm", v: g, on: lw === g, muestra: muestraLinea(g, null, null, 70)}))), v => ponAtr("lw", v === "clase" ? undefined : v));
  $("mLn").onclick = () => abrePop($("mLn"), [{t: "Class Style", v: "clase", on: ln === undefined, muestra: muestraLinea(0.1, dc.linea, null, 90)}, {t: "Solid", v: "", on: ln === null, muestra: muestraLinea(0.1, null, null, 90)}, {t: "None", v: "sin", on: ln === "sin", muestra: muestraLinea(0.1, "sin", null, 90)}].concat(Object.keys(BIB.lineas).filter(n => BIB.lineas[n].simple).map(n => ({t: n.replace(/^(ISO|VW)-\d+ /, ""), v: n, on: ln === n, muestra: muestraLinea(0.1, n, null, 90)}))), v => ponAtr("linea", v === "clase" ? undefined : v === "" ? null : v));
}
function abrePopTramas(ancla, tr, actual) {
  abrePop(ancla, tr.map(t => ({t, v: t, on: t === actual, muestra: muestraRelleno({trama: t}, 48, 26)})), v => ponAtr("relleno", {trama: v}));
  const p = document.querySelector(".popAtr"); if (p) p.classList.add("rejilla");
}
const nfmt = x => (Math.round(x * 100) / 100).toString().replace(".", ",");
const pnum = v => parseFloat(String(v).replace(",", "."));
/* ---- Object Info: lo que se ve y se cambia del objeto sin redibujar (a la manera de la paleta de Vectorworks) */
const TIPOS = {curva3: ["NURBS Curve", "NURBS Curves"], superficie: ["NURBS Surface", "NURBS Surfaces"], barrido: ["Sweep", "Sweeps"], muro: ["Wall", "Walls"], escalera: ["Stair", "Stairs"], rampa: ["Ramp", "Ramps"], barandilla: ["Railing", "Railings"], cubierta: ["Roof", "Roofs"], terreno: ["Site Model", "Site Models"], locus: ["Locus", "Loci"], tabla: ["Area Schedule", "Area Schedules"], imagen: ["Image", "Images"], simbolo: ["Symbol", "Symbols"], linea: ["Line", "Lines"], polilinea: ["Polyline", "Polylines"], rect: ["Rectangle", "Rectangles"], circulo: ["Circle", "Circles"], ovalo: ["Oval", "Ovals"], arco: ["Arc", "Arcs"], texto: ["Text", "Texts"], cota: ["Dimension", "Dimensions"], cadena: ["Chain Dimension", "Chain Dimensions"], cotar: ["Radial Dimension", "Radial Dimensions"], cotang: ["Angular Dimension", "Angular Dimensions"], llamada: ["Callout", "Callouts"], grupo: ["Group", "Groups"], eje: ["Grid Line", "Grid Lines"], nivel: ["Elevation Benchmark", "Elevation Benchmarks"], pendiente: ["Slope", "Slopes"], norte: ["North Arrow", "North Arrows"], escalag: ["Scale Bar", "Scale Bars"], ruptura: ["Break Line", "Break Lines"], detalle: ["Detail Callout", "Detail Callouts"], extrusion: ["Extrude", "Extrudes"], solido: ["Solid", "Solids"]};
function resumenTipos(lista) { const n = {}; for (const o of lista) n[o.t] = (n[o.t] || 0) + 1; return Object.entries(n).map(([t, k]) => k + " " + (TIPOS[t] ? TIPOS[t][k > 1 ? 1 : 0] : t)).join(", "); }
// longitud y área (mm, mm²) de lo que dibuja el objeto
const fmtL = mm => nfmt(mm), fmtA = mm2 => (mm2 / 1e6).toFixed(2).replace(".", ",") + " m²";
// punto de referencia (las 9 casillas): 0 arriba-izquierda … 8 abajo-derecha
function refDe(c) { const r = opt.ref === undefined ? 4 : opt.ref, col = r % 3, fil = Math.floor(r / 3); return [[c[0], (c[0] + c[2]) / 2, c[2]][col], [c[3], (c[1] + c[3]) / 2, c[1]][fil]]; }
function cajaRef() { return '<div class="ref9" title="Reference point for X, Y and for changing size">' + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => '<i data-ref="' + i + '"' + (i === (opt.ref === undefined ? 4 : opt.ref) ? ' class="on"' : '') + '></i>').join("") + '</div>'; }
let vSel = 0, vSelDe = null;
/* ---- material, acabado y nivel de detalle de un polígono cerrado (materiales.js) */
const opcionesMat = (m, vacio) => (vacio ? '<option value="">' + vacio + '</option>' : "") + Object.entries(MAT.materiales).filter(([k]) => k !== "otro").sort((x, y) => x[1].n.localeCompare(y[1].n)).map(([k, v]) => '<option value="' + k + '"' + (k === m ? " selected" : "") + '>' + esc(v.n) + '</option>').join("") + (m && !MAT.materiales[m] ? '<option selected>' + esc(m) + '</option>' : "");
const opcionesDetalle = d => { d = {simple: "sencillo", completo: "intermedio"}[d] || d || ""; return [["", "Auto (by scale)"], ["sencillo", "Simple · outline"], ["intermedio", "Intermediate · layers"], ["detallado", "Detailed · materials"]].map(([k, t]) => '<option value="' + k + '"' + (d === k ? " selected" : "") + '>' + t + '</option>').join(""); };
// muro al que se puede unir un polígono cerrado (un machón, un armario, una cuña): el que dice «junto», o el que comparte con él
// al menos 30 cm de contorno
function muroParaUnir(o) {
  const c = D.capas.find(x => x.objetos.includes(o)); if (!c) return null;
  const muros = c.objetos.filter(x => x.t === "muro" && !x.estudio);
  if (o.junto) { const w = muros.find(x => x.id === o.junto); if (w) return w; }
  const P = poliAprox(o); if (!P || P.length < 3) return null;
  let mejor = null, Lm = 300;
  for (const w of muros) {
    const cp = contornoMuro(w, muros); let L = 0;
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (cp.some((q, j) => distSeg(m, q, cp[(j + 1) % cp.length]) < 2)) L += dist(a, b); }
    if (L >= Lm) { Lm = L; mejor = w; }
  }
  return mejor;
}
function filasMaterial(o) {
  const ac = o.acabado || {};
  const unir = o.t === "polilinea" && o.cerrada && muroParaUnir(o) ? fila("Wall", ['<button class="btn" data-unir="1">Join to Wall</button>']) : "";
  return unir + fila("Material", ['<select data-k="pmat">' + opcionesMat(o.material || "", "None") + '</select>']) +
    fila("Finish · Thickness", ['<select data-k="pacm">' + opcionesMat(ac.m || "", "None") + '</select>', inp("pace", +ac.e || 0)]) +
    fila("Detail", ['<select data-k="pdet">' + opcionesDetalle(o.detalle) + '</select>']);
}
function fila(et, campos, ro) { return '<div class="fila' + (campos.length > 1 ? " dos" : "") + (ro ? " ro" : "") + '"><span>' + et + '</span>' + campos.join("") + '</div>'; }
const inp = (k, v, extra) => '<input data-k="' + k + '" value="' + (typeof v === "number" ? nfmt(v) : esc(v)) + '" inputmode="decimal"' + (extra || "") + '>';
const ro = v => '<span class="val">' + v + '</span>';
function pintaInfo() {
  const p = $("pInfo"), s = [...selec];
  if (!s.length) { p.innerHTML = '<span class="gris">No selection</span>'; return; }
  const o = s[0];
  if (o.recorte) { infoViewport(p, o); return; }
  escalaPintado = escalaAct();
  const una = s.length === 1, c = cajaPts(s.map(cajaObj).flatMap(b => [[b[0], b[1]], [b[2], b[3]]])), W_ = c[2] - c[0], H_ = c[3] - c[1], R = refDe(c);
  if (vSelDe !== o) { vSel = 0; vSelDe = o; }
  let h = '<div class="cab"><b>' + (una && o.bim ? EST.nombre[o.bim] : una ? (TIPOS[o.t] || [o.t])[0] : s.length + " objects") + '</b>' + (una && o.bloq ? " · locked" : "") + (!una ? '<div class="gris">' + resumenTipos(s) + '</div>' : "") + '</div>';
  h += fila("Class", ['<select data-k="clase">' + (valorComun(s, x => x.clase) === "—" ? "<option>—</option>" : "") + clasesLista().map(cl => '<option' + (cl === valorComun(s, x => x.clase) ? " selected" : "") + '>' + esc(cl) + '</option>').join("") + '</select>']);
  if (vista.tipo === "capa" && !pilaGrupo.length) h += fila("Layer", ['<select data-k="capa">' + D.capas.map(cc => '<option value="' + cc.id + '"' + (cc === capaAct() ? " selected" : "") + '>' + esc(cc.n) + '</option>').join("") + '</select>']);
  const caja = !(una && (o.t === "texto" || o.t === "cota" || o.t === "cadena" || ANOTX.includes(o.t)));
  if (caja) h += '<div class="posic">' + cajaRef() + '<div>' + fila("X · Y", [inp("x", R[0]), inp("y", R[1])]) + fila("ΔX · ΔY", [inp("w", W_), inp("h", H_)]) + '</div></div>';
  if (una) switch (o.t) {
    case "linea": {
      const dx = o.b[0] - o.a[0], dy = o.b[1] - o.a[1];
      h += fila("Start X · Y", [inp("ax", o.a[0]), inp("ay", o.a[1])]) + fila("End X · Y", [inp("bx", o.b[0]), inp("by", o.b[1])]) + fila("Length · Angle", [inp("len", Math.hypot(dx, dy)), inp("ang", (grad(Math.atan2(dy, dx)) + 360) % 360)]);
      break;
    }
    case "rect": {
      const w = Math.abs(o.b[0] - o.a[0]), hh = Math.abs(o.b[1] - o.a[1]);
      if (o.giro) h += fila("Width · Height", [inp("rw", w), inp("rh", hh)]);
      h += fila("Rotation", [inp("giro", o.giro || 0)]) + fila("Corner Radius", [inp("rr", o.r || 0)]) + fila("Area · Perimeter", [ro(fmtA(areaObj(o))), ro(fmtL(longitudObj(o)))], true);
      h += filasMaterial(o);
      break;
    }
    case "circulo": h += fila("Radius · Diameter", [inp("r", o.r), inp("diam", 2 * o.r)]) + fila("Center X · Y", [inp("cx", o.c[0]), inp("cy", o.c[1])]) + fila("Area · Perimeter", [ro(fmtA(areaObj(o))), ro(fmtL(longitudObj(o)))], true); break;
    case "ovalo": h += fila("Width · Height", [inp("ow", 2 * o.rx), inp("oh", 2 * o.ry)]) + fila("Rotation", [inp("ogiro", o.giro || 0)]) + fila("Area · Perimeter", [ro(fmtA(areaObj(o))), ro(fmtL(longitudObj(o)))], true); break;
    case "arco": h += fila("Radius", [inp("r", o.r)]) + fila("Center X · Y", [inp("cx", o.c[0]), inp("cy", o.c[1])]) + fila("Start · Arc Angle", [inp("ini", o.ini), inp("bar", o.barrido)]) + fila("Arc Length", [ro(fmtL(longitudObj(o)))], true); break;
    case "polilinea": case "extrusion": {
      if (o.t === "extrusion") h += Obra.infoBim(o); if ((o.bim === "pilar" || o.bim === "viga") && medidasEst(o)) { h += fila("Bottom · Height", [inp("z0", o.z0 || 0), inp("eh", o.h)]); break; }
      const n = o.v.length; vSel = Math.min(vSel, n - 1); const v = o.v[vSel], arco = v[2] === "arco";
      if (o.t === "polilinea") h += fila("Closed", ['<label><input type="checkbox" data-k="cerrada"' + (o.cerrada ? " checked" : "") + '></label>']);
      h += '<div class="vert"><button class="btn" data-v="-1">◀</button><span>Vertex ' + (vSel + 1) + ' / ' + n + '</span><button class="btn" data-v="1">▶</button></div>' +
        fila("X · Y", [inp("vx", v[0]), inp("vy", v[1])]) +
        (o.t === "polilinea" ? fila("Vertex Type", ['<select data-k="vtipo">' + [["esq", "Corner"], ["bezier", "Bezier"], ["cubica", "Cubic"], ["arco", "Arc"]].map(([k, t]) => '<option value="' + k + '"' + ((v[2] || "esq") === k ? " selected" : "") + '>' + t + '</option>').join("") + '</select>']) + (arco ? fila("Radius", [inp("vr", +v[3] || 0)]) : "") : "") +
        '<div class="botones"><button class="btn" id="bVIns">Insert Vertex</button><button class="btn" id="bVDel"' + (n <= 2 ? " disabled" : "") + '>Delete Vertex</button></div>';
      if (o.t === "extrusion") h += fila("Bottom · Height", [inp("z0", o.z0 || 0), inp("eh", o.h)]);
      const A = o.t === "extrusion" || o.cerrada ? areaObj(Object.assign({}, o, {t: "polilinea", cerrada: true})) : null;
      h += fila(A !== null ? "Area · Perimeter" : "Length", A !== null ? [ro(fmtA(A)), ro(fmtL(longitudObj(Object.assign({}, o, {t: "polilinea", cerrada: true}))))] : [ro(fmtL(longitudObj(o)))], true);
      if (o.t === "polilinea" && o.cerrada) h += filasMaterial(o);
      break;
    }
    case "texto": {
      const P = [4, 5, 6, 7, 8, 10, 12, 14, 18, 24];
      h += fila("X · Y", [inp("tx", o.p[0]), inp("ty", o.p[1])]) + '<textarea data-k="txt">' + esc(o.txt) + '</textarea>' +
        fila("Size · Rotation", ['<select data-k="pt">' + P.map(n => '<option' + (n === o.pt ? " selected" : "") + '>' + n + '</option>').join("") + (!P.includes(o.pt) ? '<option selected>' + o.pt + '</option>' : "") + '</select>', inp("tgiro", o.giro || 0)]) +
        fila("Style", ['<span><label><input type="checkbox" data-k="negrita"' + (o.negrita ? " checked" : "") + '> Bold</label> <label><input type="checkbox" data-k="cursiva"' + (o.cursiva ? " checked" : "") + '> Italic</label></span>']) +
        fila("Alignment", ['<select data-k="alin">' + [["izq", "Left"], ["centro", "Center"], ["der", "Right"]].map(([v, t]) => '<option value="' + v + '"' + ((o.alin || "izq") === v ? " selected" : "") + '>' + t + '</option>').join("") + '</select>']);
      break;
    }
    case "cota": {
      const g = geoCota(o, o.a, o.b), m = textoMedida(g && g.med !== undefined ? g.med : dist(o.a, o.b));
      h += fila("Value", [ro(m.base + (m.sup ? "<sup>" + m.sup + "</sup>" : ""))], true) + fila("Start X · Y", [inp("ax", o.a[0]), inp("ay", o.a[1])]) + fila("End X · Y", [inp("bx", o.b[0]), inp("by", o.b[1])]) +
        fila("Offset", [inp("d", o.d)]) + fila("Dim Text", ['<input data-k="ctexto" value="' + esc(o.texto || "") + '" placeholder="dimension value">']) + fila("Text Size", [inp("cpt", o.pt || 6)]);
      break;
    }
    case "cadena": h += fila("Segments", [ro(o.pts.length - 1)], true) + fila("Offset", [inp("d", o.d)]) + fila("Text Size", [inp("cpt", o.pt || 6)]); break;
    case "cotar": h += fila("Value", [ro((o.diam ? "Ø " : "R ") + fmtL(o.diam ? 2 * o.r : o.r))], true) + fila("Type", ['<select data-k="cdiam"><option value="">Radial</option><option value="1"' + (o.diam ? " selected" : "") + '>Diametrical</option></select>']) + fila("Angle", [inp("cang", ((o.ang % 360) + 360) % 360)]) + fila("Dim Text", ['<input data-k="ctexto" value="' + esc(o.texto || "") + '" placeholder="dimension value">']) + fila("Text Size", [inp("cpt", o.pt || 6)]); break;
    case "cotang": h += fila("Value", [ro(nfmt(o.barrido) + "°")], true) + fila("Radius", [inp("r", o.r)]) + fila("Dim Text", ['<input data-k="ctexto" value="' + esc(o.texto || "") + '" placeholder="dimension value">']) + fila("Text Size", [inp("cpt", o.pt || 6)]); break;
    case "llamada": h += fila("Text Size", [inp("cpt", o.pt || 6)]) + '<div class="botones"><button class="btn" id="bEdLl">Edit Callout…</button></div>'; break;
    case "grupo": h += fila("Contains", [ro(resumenTipos(o.objetos))], true) + '<div class="botones"><button class="btn" id="bEdGr">Edit Group</button><button class="btn" id="bDesag">Ungroup</button></div>'; break;
    case "muro": h += BIM.info(o); break;
    case "escalera": h += BIM.infoEsc(o); break;
    case "rampa": case "barandilla": case "cubierta": case "terreno": h += Cuerpos.info(o); break;
    case "eje": case "nivel": case "pendiente": case "norte": case "escalag": case "ruptura": case "detalle": h += Obra.info(o); break;
    case "curva3": case "superficie": h += Nurbs.info(o); break;
    case "solido": h += fila("Operation", [ro(({suma: "Add", resta: "Subtract", interseccion: "Intersect", redondeo: "Fillet", chaflan: "Chamfer"})[o.op] + ' · ' + (o.aristas ? o.aristas.length + ' edges' : componentes(o).length + ' pieces'))], true) + '<div class="botones"><button class="btn" id="bEdSol">Edit Solid</button><button class="btn" id="bDescSol">Decompose</button></div>' + (o.aristas ? fila(o.op === "redondeo" ? "Radius" : "Setback", [inp("cantor", o.r)]) : ""); break;
    case "barrido": h += fila("Bottom", [inp("z0", o.z0 || 0)]) + fila("Start · Arc", [inp("bini", o.ini || 0), inp("bang", o.ang || 360)]) + fila("Center", [inp("cx", o.c[0]), inp("cy", o.c[1])]); break;
  }
  if (una && (o.cz !== undefined || o.zs)) h += Cuerpos.filaCota(o);
  if (una && (esCerrado(o) || o.t === "extrusion")) h += fila("Space Name", ['<input data-k="espacio" value="' + esc(o.espacio || "") + '" placeholder="room name → area schedule">']) + (o.huecos ? fila("Net Area", [ro(fmtA(areaNeta(o)))], true) : "");
  if (una && o.t === "simbolo") h += fila("Symbol", ['<select data-k="snombre">' + Object.keys(D.simbolos || {}).sort().map(n => '<option' + (n === o.nombre ? " selected" : "") + '>' + esc(n) + '</option>').join("") + '</select>']) + fila("Rotation · Scale", [inp("sgiro", o.giro || 0), inp("sesc", o.escala || 1)]) + '<div class="botones"><button class="btn" id="bSimGr">Convert to Group</button></div>';
  if (una && o.t === "imagen") h += fila("Opacity %", [inp("iop", Math.round((o.opacidad == null ? 0.5 : o.opacidad) * 100))]) + '<div class="botones"><button class="btn" id="bCalib">Calibrate Scale</button></div>';
  if (una && o.t === "tabla") h += fila("Title", ['<input data-k="ttitulo" value="' + esc(o.titulo || "") + '">']) + fila("Text Size", [inp("tpt", o.pt || 6)]) + '<div style="margin:6px 0 2px">Design Layers</div>' + D.capas.map(c => '<div class="fila"><span></span><label><input type="checkbox" data-tcapa="' + esc(c.n) + '"' + (!o.capas || !o.capas.length || o.capas.includes(c.n) ? " checked" : "") + '> ' + esc(c.n) + '</label></div>').join("");
  if (una) h += fila("Name", ['<input data-k="nombre" value="' + esc(o.nombre || "") + '">']);
  h += fila("Study", ['<label title="Drawn dashed and faint; not in the PDF, areas, checks or .vwx"><input type="checkbox" data-k="estudio"' + (s.every(x => x.estudio) ? " checked" : "") + '> only for study</label>']);
  p.innerHTML = h;
  if (una && o.t === "muro") BIM.ataInfo(p, o);
  if (una && o.t === "escalera") BIM.ataEsc(p, o);
  if (una) { Obra.ata(p, o); Cuerpos.ata(p, o); }
  p.querySelectorAll("[data-k]").forEach(i => i.onchange = () => cambiaInfo(i.dataset.k, i.type === "checkbox" ? i.checked : i.value, s, {W_, H_, c, R}));
  p.querySelectorAll("[data-ref]").forEach(i => i.onclick = () => { opt.ref = +i.dataset.ref; guardaOpt(); pintaInfo(); });
  p.querySelectorAll("[data-tcapa]").forEach(i => i.onchange = () => { marca(); const todas = D.capas.map(c => c.n), st = new Set(o.capas && o.capas.length ? o.capas : todas); i.checked ? st.add(i.dataset.tcapa) : st.delete(i.dataset.tcapa); o.capas = todas.filter(n => st.has(n)); if (o.capas.length === todas.length) delete o.capas; cambiado(); });
  // unir al muro: el polígono pasa a ser parte del muro (su recrecido): se dibuja, se mide y se exporta con él
  p.querySelectorAll("[data-unir]").forEach(b => b.onclick = () => {
    const w = muroParaUnir(o); if (!w) return; marca();
    const c = D.capas.find(x => x.objetos.includes(o)), P = poliAprox(o).map(q => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]);
    (w.recrecido = w.recrecido || []).push(P); c.objetos.splice(c.objetos.indexOf(o), 1);
    selec.clear(); selec.add(w); cambiado();
  });
  p.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { vSel = (vSel + (+b.dataset.v) + o.v.length) % o.v.length; pintaInfo(); pedir(); });
  if ($("bVIns")) $("bVIns").onclick = () => { marca(); const n = o.v.length, a = o.v[vSel], b2 = o.v[(vSel + 1) % n], nx = vSel === n - 1 && !(o.cerrada || o.t === "extrusion") ? [a[0] + (a[0] - o.v[vSel - 1][0]) / 2, a[1] + (a[1] - o.v[vSel - 1][1]) / 2] : [(a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2]; o.v.splice(vSel + 1, 0, nx); vSel++; cambiado(); };
  if ($("bVDel")) $("bVDel").onclick = () => { if (o.v.length <= 2) return; marca(); o.v.splice(vSel, 1); vSel = Math.max(0, vSel - 1); cambiado(); };
  if ($("bEdLl")) $("bEdLl").onclick = () => editaLlamada(o);
  if (una && (o.t === "curva3" || o.t === "superficie")) Nurbs.ata(o);
  if ($("bEdSol")) $("bEdSol").onclick = () => editaSolido(o);
  if ($("bEdGr")) $("bEdGr").onclick = () => editarGrupo(o);
  if ($("bCalib")) $("bCalib").onclick = () => calibraFondo();
  if ($("bSimGr")) $("bSimGr").onclick = simboloAGrupo;
  if ($("bDesag")) $("bDesag").onclick = desagrupar;
  if ($("bDescSol")) $("bDescSol").onclick = descomponerSolido;
}
function cambiaInfo(k, v, s, g) {
  const o = s[0], n = pnum(v);
  if (k === "capa") { if (!confirm("Move to layer «" + D.capas.find(c => c.id === v).n + "»?")) { pintaInfo(); return; } marca(); const dest = D.capas.find(c => c.id === v); for (const x of sel()) { const l = listaEdit(); l.splice(l.indexOf(x), 1); dest.objetos.push(x); } vista.capa = dest.id; selec.clear(); cambiado(); return; }
  if (k === "estudio") { BIM.estudio(v); return; }
  if (o.t === "muro" && /^m(e|alt|alin|radio|comp|det|cm\d+|ce\d+)$/.test(k)) { const r = BIM.cambiaInfo(o, k, v); if (r) { cambiado(); pintaInfo(); } else pintaInfo(); return; }
  if (["pmat", "pacm", "pace", "pdet"].includes(k)) {
    if (k === "pace" && !(pnum(v) >= 0)) { pintaInfo(); return; }
    marca();
    for (const x of s) {
      if (k === "pmat") { if (v) x.material = v; else delete x.material; }
      if (k === "pdet") { if (v) x.detalle = v; else delete x.detalle; }
      if (k === "pacm" || k === "pace") {
        const ac = Object.assign({m: "", e: 0}, x.acabado || {});
        if (k === "pacm") { ac.m = v; if (v && !(ac.e > 0)) ac.e = 15; } else ac.e = pnum(v);
        if (ac.m || ac.e > 0) x.acabado = ac; else delete x.acabado;
      }
    }
    cambiado(); pintaInfo(); return;
  }
  if (!["clase", "nombre", "snombre", "espacio", "ttitulo", "ctexto", "txt", "negrita", "cursiva", "alin", "cerrada", "vtipo", "cdiam", "tapas"].includes(k) && !isFinite(n)) { pintaInfo(); return; }
  marca();
  const mov = s.filter(x => !x.bloq && !x.caj), cen = o.c ? o.c : null;
  switch (k) {
    case "clase": if (v !== "—") for (const x of s) x.clase = v; break;
    case "x": for (const x of mov) mueveObj(x, n - g.R[0], 0); break;
    case "y": for (const x of mov) mueveObj(x, 0, n - g.R[1]); break;
    case "w": if (g.W_ > 1e-9 && n > 0) aplicaTransfSel(M.escalar(g.R, n / g.W_, 1)); break;
    case "h": if (g.H_ > 1e-9 && n > 0) aplicaTransfSel(M.escalar(g.R, 1, n / g.H_)); break;
    case "ax": o.a[0] = n; break; case "ay": o.a[1] = n; break; case "bx": o.b[0] = n; break; case "by": o.b[1] = n; break;
    case "len": { const L0 = dist(o.a, o.b) || 1, f = n / L0; o.b = [o.a[0] + (o.b[0] - o.a[0]) * f, o.a[1] + (o.b[1] - o.a[1]) * f]; break; }
    case "ang": { const L0 = dist(o.a, o.b); o.b = [o.a[0] + L0 * Math.cos(rad(n)), o.a[1] + L0 * Math.sin(rad(n))]; break; }
    case "rw": case "rh": { const m = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], w = (k === "rw" ? n : Math.abs(o.b[0] - o.a[0])) / 2, hh = (k === "rh" ? n : Math.abs(o.b[1] - o.a[1])) / 2; if (w > 0 && hh > 0) { o.a = [m[0] - w, m[1] - hh]; o.b = [m[0] + w, m[1] + hh]; } break; }
    case "giro": o.giro = n % 360; break; case "rr": o.r = Math.max(0, n); break;
    case "r": o.r = Math.max(0.001, n); break; case "diam": o.r = Math.max(0.001, n / 2); break;
    case "cx": o.c[0] = n; break; case "cy": o.c[1] = n; break;
    case "ow": if (n > 0) o.rx = n / 2; break; case "oh": if (n > 0) o.ry = n / 2; break; case "ogiro": o.giro = n % 360; break;
    case "cdiam": if (v) o.diam = true; else delete o.diam; break; case "cang": o.ang = n; break;
    case "nz": case "grosor": case "iso": case "tapas": Nurbs.cambia(o, k, n, v); break;
    case "ini": o.ini = n; break; case "bar": o.barrido = n; break; case "cerrada": o.cerrada = v; break;
    case "vx": o.v[vSel][0] = n; break; case "vy": o.v[vSel][1] = n; break;
    case "vtipo": { const q = o.v[vSel]; o.v[vSel] = v === "arco" ? [q[0], q[1], "arco", q[2] === "arco" ? +q[3] || 0 : 0] : v === "bezier" || v === "cubica" ? [q[0], q[1], v] : [q[0], q[1]]; break; }
    case "vr": if (o.v[vSel][2] === "arco") o.v[vSel][3] = Math.max(0, n); break;
    case "z0": o.z0 = n; break; case "eh": o.h = n; break; case "bini": o.ini = n; Tres.planta(o); break; case "bang": o.ang = Math.min(360, n); Tres.planta(o); break; case "cantor": if (n > 0) { o.r = n; delete o.cuch; Tres.planta(o); } break;
    case "tx": o.p[0] = n; break; case "ty": o.p[1] = n; break; case "txt": o.txt = v; break; case "pt": o.pt = n; break; case "tgiro": o.giro = n; break;
    case "negrita": o.negrita = v; break; case "cursiva": o.cursiva = v; break; case "alin": o.alin = v; break;
    case "d": o.d = n; break; case "ctexto": if (v) o.texto = v; else delete o.texto; break; case "cpt": if (n > 0) o.pt = n; break;
    case "nombre": if (v) o.nombre = v; else delete o.nombre; break;
    case "espacio": if (v) o.espacio = v; else delete o.espacio; break;
    case "snombre": o.nombre = v; break; case "sgiro": o.giro = n % 360; break; case "sesc": if (n > 0) o.escala = n; break;
    case "ttitulo": o.titulo = v; break; case "iop": o.opacidad = Math.min(1, Math.max(0.05, n / 100)); break; case "tpt": if (n > 0) o.pt = n; break;
  }
  cambiado();
}
/* ---- Create Object: doble clic (o pulsación larga) en una herramienta → el objeto con medidas exactas, sin dibujarlo */
const CREAR = {
  eje: ["Create Grid", []],
  linea: ["Create Line", [["len", "Length", 1000], ["ang", "Angle", 0]]],
  rect: ["Create Rectangle", [["w", "Width", 1000], ["h", "Height", 1000], ["giro", "Rotation", 0]]],
  rectr: ["Create Rounded Rectangle", [["w", "Width", 1000], ["h", "Height", 1000], ["r", "Corner Radius", 100]]],
  circulo: ["Create Circle", [["r", "Radius", 500]]],
  ovalo: ["Create Oval", [["w", "Width", 1000], ["h", "Height", 600]]],
  arco: ["Create Arc", [["r", "Radius", 500], ["ini", "Start Angle", 0], ["bar", "Arc Angle", 90]]],
  polreg: ["Create Regular Polygon", [["n", "Sides", 6], ["r", "Radius (to vertices)", 500]]],
};
let colocar = null;
function objetoCreado(h, f) {
  const cl = $("selClase").value || "l-0.05";
  switch (h) {
    case "linea": return nuevoObj({t: "linea", clase: cl, a: [0, 0], b: [f.len * Math.cos(rad(f.ang)), f.len * Math.sin(rad(f.ang))]});
    case "rect": return nuevoObj({t: "rect", clase: cl, a: [-f.w / 2, -f.h / 2], b: [f.w / 2, f.h / 2], giro: f.giro || 0});
    case "rectr": return nuevoObj({t: "rect", clase: cl, a: [-f.w / 2, -f.h / 2], b: [f.w / 2, f.h / 2], r: Math.max(0, f.r)});
    case "circulo": return nuevoObj({t: "circulo", clase: cl, c: [0, 0], r: f.r});
    case "ovalo": return nuevoObj({t: "ovalo", clase: cl, c: [0, 0], rx: f.w / 2, ry: f.h / 2});
    case "arco": return nuevoObj({t: "arco", clase: cl, c: [0, 0], r: f.r, ini: f.ini, barrido: f.bar});
    case "polreg": { const n = Math.max(3, Math.round(f.n)); return nuevoObj({t: "polilinea", clase: cl, cerrada: true, v: Array.from({length: n}, (_, i) => [f.r * Math.cos(rad(90 + 360 * i / n)), f.r * Math.sin(rad(90 + 360 * i / n))])}); }
  }
}
// coloca el objeto con su punto de referencia (las 9 casillas) en q
function situaEn(o, q) { escalaPintado = escalaAct(); const b = cajaObj(o), r = refDe(b); mueveObj(o, q[0] - r[0], q[1] - r[1]); return o; }
async function dlgCrear(h) {
  if (h === "eje") { Obra.dlgReticula(); return; }
  const d = CREAR[h]; if (!d) return;
  if (vista.tipo === "hoja" && !anot && h !== "linea" && h !== "rect") { /* en la hoja también se puede: en mm de papel */ }
  const ult = opt.crear && opt.crear[h] || {}, en = opt.crearClic !== false;
  const cen = aEdit(W / 2, H / 2);
  const html = d[1].map(([n, et, v]) => '<label>' + et + '<input name="' + n + '" value="' + nfmt(ult[n] !== undefined ? ult[n] : v) + '" inputmode="decimal"></label>').join("") +
    '<div class="grupoDlg"><b>Position</b><div class="posic">' + cajaRef() + '<div><label><input type="checkbox" name="clic"' + (en ? " checked" : "") + '> Position at next click</label><label>X<input name="x" value="' + nfmt(cen[0]) + '" inputmode="decimal"></label><label>Y<input name="y" value="' + nfmt(cen[1]) + '" inputmode="decimal"></label></div></div></div>';
  const r = await dialogo(d[0], html, [["Cancel", null], ["OK", 1]], m => m.querySelectorAll("[data-ref]").forEach(i => i.onclick = () => { opt.ref = +i.dataset.ref; guardaOpt(); m.querySelectorAll("[data-ref]").forEach(j => j.classList.toggle("on", j === i)); }));
  if (!r) return;
  const f = {}; for (const [n] of d[1]) f[n] = pnum(r.f[n]) || 0;
  if (["len", "w", "h", "r"].some(k => k in f && !(f[k] > 0))) { toast("Sizes must be greater than 0"); return; }
  opt.crear = Object.assign(opt.crear || {}, {[h]: f}); opt.crearClic = !!r.f.clic; guardaOpt();
  if (r.f.clic) { colocar = q => situaEn(objetoCreado(h, f), q); ponHerr(h); $("ayuda").textContent = "Click to place the " + (TIPOS[objetoCreado(h, f).t] || [""])[0].toLowerCase() + " (Esc to cancel)"; return; }
  marca(); const o = añade(situaEn(objetoCreado(h, f), [pnum(r.f.x) || 0, pnum(r.f.y) || 0])); selec.clear(); selec.add(o); cambiado();
}

let navTab = "clases";
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => { navTab = b.dataset.t; document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x === b)); pintaNav(); });
const OJOS = ["◉", "◐", "○"];
function visCapa(c) { return c.vis === true || c.vis === undefined ? 0 : c.vis === false ? 2 : c.vis; }
const selOpc = (id, v) => '<select id="' + id + '" class="opc">' + OPCIONES.map(([k, t]) => '<option value="' + k + '"' + (k === v ? " selected" : "") + '>' + t + '</option>').join("") + '</select>';
// visibilidad por capa / clase en tres columnas, como en Vectorworks: visible · gris · invisible
const VIS3 = (v, attr) => '<span class="vis3">' + [0, 1, 2].map(i => '<i ' + attr + ' data-vis="' + i + '" class="v' + i + (v === i ? " on" : "") + '" title="' + ["Visible", "Grayed", "Invisible"][i] + '"></i>').join("") + '</span>';
function cuentaClases() { const n = {}; recorreTodo(o => { if (o.clase) n[o.clase] = (n[o.clase] || 0) + 1; }); return n; }
function moverCapa(c, d) { const i = D.capas.indexOf(c), j = i + d; if (j < 0 || j >= D.capas.length) return; marca(); D.capas.splice(i, 1); D.capas.splice(j, 0, c); cambiado(); }
function pintaNav() {
  const p = $("pNav");
  if (navTab === "vps" && enEspacio()) { Espacio.navVps(p); pintaPila(); return; }
  if (navTab === "capas") {
    // la de arriba es la última que se pinta: encima de todas (como una hoja de calco)
    p.innerHTML = '<div class="fila"><span>Layer Options</span>' + selOpc("nOpCapas", opCapas()) + '</div><div class="cabcol"><span class="vis3"><b>V</b><b>G</b><b>I</b></span><span>Design Layer (top = in front)</span></div>' +
      conGrupos(D.capas.map(c => c.n).reverse(), "k", n => visCapa(D.capas.find(c => c.n === n)), n => { const c = D.capas.find(x => x.n === n); const act = vista.tipo === "capa" && c === capaAct(), e = estadoCapa(c); return '<div class="f' + (act ? " act" : "") + (e.ver === 1 && !act ? " gr" : e.ver === 2 && !act ? " oc" : "") + '" data-id="' + c.id + '">' + VIS3(visCapa(c), "data-capav") + '<span class="n">' + (act ? "✓ " : "") + esc(c.n) + '</span><span class="esc">1:' + c.escala + ' · ' + c.objetos.length + '</span>' + Proy.etiqueta("c:" + c.id) + '<span class="ord"><i data-ord="1" title="Bring forward">▲</i><i data-ord="-1" title="Send backward">▼</i></span></div>'; }, true) +
      '<div class="nuevo"><button class="btn" id="bNuevaCapa">New Design Layer…</button> <button class="btn" id="bEdCapa">Edit Design Layer…</button></div>';
    ataGrupos(p, () => D.capas.map(c => c.n), (l, v) => { for (const c of D.capas) if (l.includes(c.n)) c.vis = v; cambiado(); }, pintaNav);
    p.querySelectorAll(".f[data-id]").forEach(el => el.onclick = ev => { const c = D.capas.find(x => x.id === el.dataset.id), t = ev.target.dataset;
      if (t.vis !== undefined) { c.vis = +t.vis; cambiado(); return; } if (t.ord) { moverCapa(c, +t.ord); return; } irVista(c.id); });
    $("nOpCapas").onchange = e => { opt.capasOp = e.target.value; guardaOpt(); pintaPaletas(); pedir(); };
    $("bNuevaCapa").onclick = nuevaCapa; $("bEdCapa").onclick = () => editaCapa(capaAct());
  } else if (navTab === "clases") {
    const n = cuentaClases(), cl = clasesLista().slice().sort((a, b) => (!!n[b] - !!n[a]));
    p.innerHTML = '<div class="fila"><span>Class Options</span>' + selOpc("nOpClases", opClases()) + '</div><div class="cabcol"><span class="vis3"><b>V</b><b>G</b><b>I</b></span><span>Class (bold = active · number = objects)</span></div>' +
      conGrupos(cl, "c", c => claseVis[c] || 0, c => { const d = defClase(c), v = claseVis[c] || 0, act = c === claseAct(); return '<div class="f' + (act ? " act" : "") + (!n[c] ? " vac" : "") + '" data-c="' + esc(c) + '">' + VIS3(v, "data-clv") + '<span class="n">' + (act ? "✓ " : "") + esc(c) + '</span><span class="esc">' + (n[c] ? n[c] + " · " : "") + (d.lw || 0.05).toFixed(2).replace(".", ",") + (d.linea ? " · " + esc(d.linea.replace(/^(ISO|VW)-\d+ /, "")) : "") + (d.relleno && d.relleno.trama ? " · " + esc(d.relleno.trama) : "") + '</span></div>'; }) +
      '<div class="nuevo"><button class="btn" id="bNuevaCl">New…</button> <button class="btn" id="bEdCl">Edit…</button> <button class="btn" id="bDupCl">Duplicate</button> <button class="btn" id="bBorCl">Delete…</button></div>' +
      '<div class="nuevo"><button class="btn" id="bTodasCl">' + (mostrarTodas ? "Show usual only" : "Show all (" + Object.keys(BIB.clases).length + ")") + '</button></div>';
    ataGrupos(p, () => cl, (l, v) => { for (const c of l) claseVis[c] = v; ls("dib.clasesvis2", claseVis); pintaNav(); pintaPila(); pedir(); }, pintaNav);
    p.querySelectorAll(".f[data-c]").forEach(el => el.onclick = ev => { const c = el.dataset.c, t = ev.target.dataset;
      if (t.vis !== undefined) { claseVis[c] = +t.vis; ls("dib.clasesvis2", claseVis); pintaNav(); pintaPila(); pedir(); return; }
      $("selClase").value = c; $("selClase").onchange(); pintaNav(); });
    $("nOpClases").onchange = e => { opt.clasesOp = e.target.value; guardaOpt(); pintaPaletas(); pedir(); };
    $("bTodasCl").onclick = () => { mostrarTodas = !mostrarTodas; pintaPaletas(); };
    p.querySelectorAll(".f[data-c]").forEach(el => el.ondblclick = () => dlgClase(el.dataset.c));
    $("bNuevaCl").onclick = () => dlgClase(null); $("bEdCl").onclick = () => dlgClase(claseAct()); $("bDupCl").onclick = () => duplicaClase(claseAct()); $("bBorCl").onclick = () => borraClase(claseAct());
  } else {
    p.innerHTML = D.hojas.map(h => '<div class="f' + (vista.tipo === "hoja" && vista.id === h.id ? " act" : "") + '" data-id="' + h.id + '"><span>' + esc(h.n) + '</span><span class="gris">' + esc(h.titulo || "") + '</span><span class="esc">' + (h.viewports || []).length + ' vp</span>' + Proy.etiqueta("h:" + h.id) + '</div>').join("") + '<div class="nuevo"><button class="btn" id="bNuevaHoja">New Sheet Layer…</button> ' + (vista.tipo === "hoja" ? '<button class="btn" id="bEdHoja">Edit Sheet Layer…</button> <button class="btn" id="bDupHoja">Duplicate Sheet Layer…</button> <button class="btn" id="bCaj">Title Block…</button>' : "") + '</div>';
    p.querySelectorAll(".f").forEach(el => el.onclick = () => irVista(el.dataset.id));
    $("bNuevaHoja").onclick = nuevaHoja; if ($("bEdHoja")) { $("bEdHoja").onclick = () => editaHoja(hojaAct()); $("bDupHoja").onclick = () => duplicaHoja(hojaAct()); $("bCaj").onclick = () => editaCajetin(hojaAct()); }
  }
  pintaPila();
}
/* ---- clases: New / Edit / Duplicate / Delete (como en la paleta Navigation de Vectorworks) */
const CLASES_FIJAS = ["None", "Dimension"];
const hexC = c => "#" + (c || [0, 0, 0]).map(x => Math.round(x).toString(16).padStart(2, "0")).join(""), rgbH = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
async function dlgClase(nombre, base, nomDef) {
  const d = Object.assign({lw: 0.05, linea: null, pluma: [0, 0, 0], relleno: null, usa_graficos: true}, clon(base || (nombre ? defClase(nombre) : {}))), r0 = d.relleno || null;
  const tipoR = !r0 ? "none" : r0.trama ? "hatch" : "solid";
  const html = '<label>Name<input name="n" value="' + esc(nombre || nomDef || "Class-" + (Object.keys(D.clases || {}).length + 1)) + '"' + (nombre && CLASES_FIJAS.includes(nombre) ? " disabled" : "") + '></label>' +
    '<label><input type="checkbox" name="ug"' + (d.usa_graficos !== false ? " checked" : "") + '> Use at Creation</label>' +
    '<div style="margin-top:6px"><b>Pen</b></div>' +
    '<label>Line Thickness (mm)<input name="lw" value="' + nfmt(d.lw) + '" inputmode="decimal" list="lwISO"><datalist id="lwISO">' + [0.03, 0.05, 0.07, 0.1, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7].map(x => '<option value="' + nfmt(x) + '">').join("") + '</datalist></label>' +
    '<label>Line Type<select name="li"><option value="">Solid</option>' + Object.keys(BIB.lineas).map(k => '<option' + (d.linea === k ? " selected" : "") + '>' + esc(k) + '</option>').join("") + '</select></label>' +
    '<label>Pen Color<input type="color" name="pc" value="' + hexC(d.pluma) + '"></label>' +
    '<div style="margin-top:6px"><b>Fill</b></div>' +
    '<label>Fill Style<select name="ft">' + [["none", "None"], ["solid", "Solid"], ["hatch", "Hatch"]].map(([k, t]) => '<option value="' + k + '"' + (k === tipoR ? " selected" : "") + '>' + t + '</option>').join("") + '</select></label>' +
    '<label>Fill Color<input type="color" name="fc" value="' + hexC(r0 && r0.color || [255, 255, 255]) + '"></label>' +
    '<label>Hatch<select name="fh">' + Object.keys(BIB.tramas).concat(Object.keys((D.recursos || {}).tramas || {})).map(k => '<option' + (r0 && r0.trama === k ? " selected" : "") + '>' + esc(k) + '</option>').join("") + '</select></label>';
  const r = await dialogo(nombre ? "Edit Class" : "New Class", html, [["Cancel", null], ["OK", 1]]); if (!r) return;
  const n = (nombre && CLASES_FIJAS.includes(nombre)) ? nombre : (r.f.n || "").trim(); if (!n) { toast("The class needs a name"); return; }
  if (n !== nombre && clasesLista().includes(n) && !(D.clasesBorradas || []).includes(n)) { toast("There is already a class «" + n + "»"); return; }
  const lw = pnum(r.f.lw);
  const def = {lw: isFinite(lw) && lw > 0 ? lw : 0.05, linea: r.f.li || null, pluma: rgbH(r.f.pc), relleno: r.f.ft === "none" ? null : r.f.ft === "hatch" ? {trama: r.f.fh} : {color: rgbH(r.f.fc)}, usa_graficos: !!r.f.ug, editada: true};
  marca(); D.clases = D.clases || {}; D.clases[n] = def;
  D.clasesBorradas = (D.clasesBorradas || []).filter(x => x !== n);
  if (nombre && n !== nombre) cambiaNombreClase(nombre, n);
  pintaBarra(); $("selClase").value = n; cambiado();
}
function cambiaNombreClase(de, a) {
  recorreTodo(o => { if (o.clase === de) o.clase = a; });
  for (const s of Object.values(D.simbolos || {})) (function r(l) { for (const o of l || []) { if (o.clase === de) o.clase = a; if (o.t === "grupo") r(o.objetos); } })(s.objetos);
  for (const h of D.hojas) for (const v of h.viewports || []) if (v.clases && de in v.clases) { v.clases[a] = v.clases[de]; delete v.clases[de]; }
  for (const h of D.hojas) for (const v of h.viewports || []) { if (v.estilos && v.estilos[de]) { v.estilos[a] = v.estilos[de]; delete v.estilos[de]; } if (v.borde === de) v.borde = a; }
  if (claseVis[de] !== undefined) { claseVis[a] = claseVis[de]; delete claseVis[de]; ls("dib.clasesvis2", claseVis); }
  if (D.clases && D.clases[de]) delete D.clases[de];
  if (!CLASES_FIJAS.includes(de) && BIB.clases[de]) D.clasesBorradas = [...new Set((D.clasesBorradas || []).concat([de]))];
}
function duplicaClase(c) { if (!c) return; let n = c + "-2", k = 2; while (clasesLista().includes(n)) n = c + "-" + (++k); dlgClase(null, clon(defClase(c)), n); }
async function borraClase(c) {
  if (!c) return; if (CLASES_FIJAS.includes(c)) { toast("«" + c + "» can't be deleted (as in Vectorworks)"); return; }
  const n = cuentaClases()[c] || 0, otras = clasesLista().filter(x => x !== c);
  const html = '<p>Delete class «' + esc(c) + '»' + (n ? ': ' + n + ' object' + (n === 1 ? " uses" : "s use") + ' it.' : '.') + '</p>' + (n ? '<label><input type="radio" name="rq" checked> Reassign objects to <select name="a">' + otras.map(x => '<option' + (x === "l-0.05" ? " selected" : "") + '>' + esc(x) + '</option>').join("") + '</select></label><label><input type="radio" name="bo"> Delete the objects</label>' : "");
  const r = await dialogo("Delete Class", html, [["Cancel", null], ["Delete", 1]], m => { const a = m.querySelector('[name=rq]'), b = m.querySelector('[name=bo]'); if (a && b) { a.onchange = () => { b.checked = !a.checked; }; b.onchange = () => { a.checked = !b.checked; }; } }); if (!r) return;
  marca();
  if (n && r.f.bo) { const quita = l => { for (let i = (l || []).length - 1; i >= 0; i--) { if (l[i].clase === c) { selec.delete(l[i]); l.splice(i, 1); } else if (l[i].t === "grupo") quita(l[i].objetos); } }; for (const cp of D.capas) quita(cp.objetos); for (const h of D.hojas) { quita(h.objetos); for (const v of h.viewports || []) quita(v.anotaciones); } }
  else if (n) recorreTodo(o => { if (o.clase === c) o.clase = r.f.a; });
  for (const h of D.hojas) for (const v of h.viewports || []) { if (v.clases) delete v.clases[c]; if (v.estilos) delete v.estilos[c]; if (v.borde === c) delete v.borde; }
  if (D.clases) delete D.clases[c]; delete claseVis[c]; ls("dib.clasesvis2", claseVis);
  if (BIB.clases[c]) D.clasesBorradas = [...new Set((D.clasesBorradas || []).concat([c]))];
  if (claseAct() === c) $("selClase").value = "l-0.05";
  pintaBarra(); cambiado(); toast("Class «" + c + "» deleted");
}
/* ---- Purge: qué se quita y cuánto hay de cada cosa, con sus nombres, antes de hacerlo (el cálculo, en ops.js) */
async function dlgPurga() {
  if (editandoSimbolo()) { toast("Finish the symbol you are editing first"); return; } if (anot || pilaGrupo.length) { while (pilaGrupo.length) salirGrupo(); }
  const E = Proy.activo() && Proy.estado || {}, X = {capa: capaAct().id, hoja: vista.tipo === "hoja" ? vista.id : null, clase: claseAct(), clases: clasesLista(), no: (E.reservas || []).filter(r => !r.mia).map(r => String(r.clave).slice(2))};
  // cada cosa se cuenta con las demás marcadas: una clase que solo usa un símbolo sin usar también sobra
  const copia = d => { const c = JSON.parse(JSON.stringify(d, sinImg)); c.imagenes = d.imagenes; return c; }, cuenta = q => purga(copia(D), q, X), dice = (k, r) => { const o = r[k]; if (!o) return "0"; const l = o.l.slice(0, 6).map(esc).join(", ") + (o.l.length > 6 ? " and " + (o.l.length - 6) + " more" : ""); return nfmt(o.n) + (l ? ' <span class="gris">(' + (["dobles", "solapes", "solapesCl", "nulos", "vertices"].includes(k) ? "in " : "") + l + ")</span>" : ""); };
  const fila1 = p => '<label><input type="checkbox" name="' + p[0] + '"' + (((opt.purga || {})[p[0]] === undefined ? p[2] : opt.purga[p[0]]) ? " checked" : "") + "> " + p[1] + ': <span data-pg="' + p[0] + '"></span></label>';
  const r = await dialogo("Purge", '<div class="grupoDlg"><b>Unused Objects</b>' + PURGA.slice(0, 7).map(fila1).join("") + '</div><div class="grupoDlg"><b>Drawing</b>' + PURGA.slice(7).map(fila1).join("") + '</div><p class="notaVP">Locked objects and the active layer and class stay. It can be undone.</p>', [["Cancel", null], ["Purge", 1]], m => {
    const pinta = () => { const q = PURGA.map(p => p[0]).filter(k => m.querySelector("[name=" + k + "]").checked), hecho = copia(D), r = purga(hecho, q, X); for (const p of PURGA) { const e = m.querySelector('[data-pg="' + p[0] + '"]'), si = q.includes(p[0]), x = si ? r : purga(copia(hecho), [p[0]], X); e.innerHTML = dice(p[0], x); const t = x[p[0]]; e.parentNode.title = t ? t.l.join(", ") : ""; } }; m.querySelectorAll("input").forEach(i => i.onchange = pinta); pinta();
  });
  if (!r) return; const q = PURGA.map(p => p[0]).filter(k => r.f[k]); opt.purga = Object.fromEntries(PURGA.map(p => [p[0], r.f[p[0]] ? 1 : 0])); guardaOpt(); if (!Object.keys(cuenta(q)).length) { toast("Nothing to purge"); return; }
  const im = D.imagenes || {}; marca(); const R = purga(D, q, X); if (R.imagenes) imgPurga = Object.assign(imgPurga || {}, im);
  const quedan = new Set(); recorreTodo(o => quedan.add(o)); for (const h of D.hojas) for (const v of h.viewports || []) quedan.add(v); for (const o of [...selec]) if (!quedan.has(o)) selec.delete(o); repara(); pintaBarra(); cambiado();
  toast("Purged: " + PURGA.filter(p => R[p[0]]).map(p => nfmt(R[p[0]].n) + " " + p[1].toLowerCase()).join(" · "), 6000);
}
/* ---- la pila de capas sobre el dibujo: siempre a la vista qué capas hay, cuál es la activa y la clase activa */
function pintaPila() {
  const el = $("pila"); if (!el || !D) return;
  const pleg = !!opt.pilaPleg;
  let h = '<div class="tit" data-pleg>' + (pleg ? "▸" : "▾") + ' Class · ' + (vista.tipo === "hoja" ? "Sheet Layer" : "Design Layers") + '</div>';
  if (!pleg) {
    h += '<div class="cl" data-clase><span>Class</span><b>' + esc(claseAct()) + '</b></div>' + (vista.tipo === "capa" ? '<div class="op">' + (OPCIONES.find(o => o[0] === opClases()) || [])[1] + '</div>' : "");
    if (vista.tipo === "capa") {
      h += D.capas.slice().reverse().map(c => { const act = c === capaAct(), e = estadoCapa(c); return '<div class="c' + (act ? " act" : e.ver === 1 ? " gr" : e.ver === 2 ? " oc" : "") + '" data-id="' + c.id + '"><span>' + esc(c.n) + '</span><small>1:' + c.escala + '</small></div>'; }).join("");
      h += '<div class="op">' + (OPCIONES.find(o => o[0] === opCapas()) || [])[1] + '</div>';
    } else {
      const hj = hojaAct(); h += '<div class="c act"><span>' + esc(hj ? hj.n : "") + '</span><small>' + (anot ? "annotations " + esc(anot.vp.n || "") : "") + '</small></div><div class="c" data-id="capa"><span>← Design Layers</span></div>';
    }
  }
  el.innerHTML = h;
  el.querySelector("[data-pleg]").onclick = () => { opt.pilaPleg = !pleg; guardaOpt(); pintaPila(); };
  el.querySelectorAll("[data-id]").forEach(d => d.onclick = () => irVista(d.dataset.id));
  const cl = el.querySelector("[data-clase]"); if (cl) cl.onclick = () => { navTab = "clases"; document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x.dataset.t === "clases")); document.querySelector(".cuerpo").classList.remove("sinpal"); verPaleta("nav"); if (palEncima()) document.querySelector(".cuerpo").classList.add("conpal"); pintaNav(); setTimeout(tam, 30); };
}
async function nuevaCapa() { const r = await dialogo("New Design Layer", '<input name="n" placeholder="Name"><select name="e">' + [1, 2, 5, 10, 20, 50, 100, 200, 500].map(e => '<option value="' + e + '"' + (e === 50 ? " selected" : "") + '>1:' + e + '</option>').join("") + '</select>', [["Cancel", null], ["Create", 1]]); if (!r || !r.f.n) return; marca(); const c = {id: nid(), n: r.f.n, escala: +r.f.e, vis: 0, objetos: []}; D.capas.push(c); irVista(c.id); cambiado(); }
async function editaCapa(c) {
  const r = await dialogo("Edit Design Layer", '<input name="n" value="' + esc(c.n) + '"><select name="e">' + [1, 2, 5, 10, 20, 50, 100, 200, 500].map(e => '<option value="' + e + '"' + (e === c.escala ? " selected" : "") + '>1:' + e + '</option>').join("") + '</select><label>Elevation (mm)<input name="cota" value="' + nfmt(c.cota || 0) + '" inputmode="decimal"></label><label>Wall Height (mm)<input name="alt" value="' + nfmt(c.altMuro || MURO.alt) + '" inputmode="decimal"></label>', [["Delete Layer", "borrar"], ["Cancel", null], ["OK", 1]]);
  if (!r) return; marca();
  if (r.v === "borrar") { if (D.capas.length === 1) { toast("At least one design layer is needed"); return; } if (c.objetos.length && !confirm("The layer has " + c.objetos.length + " objects. Delete it?")) return; D.capas = D.capas.filter(x => x !== c); vista.capa = D.capas[0].id; }
  else { const viejo = c.n; c.n = r.f.n || c.n; c.escala = +r.f.e; const cz = pnum(r.f.cota), ca = pnum(r.f.alt); if (isFinite(cz)) { if (cz) c.cota = cz; else delete c.cota; } if (ca > 0) c.altMuro = ca; for (const h of D.hojas) for (const v of h.viewports || []) { for (const k of ["capas", "capasGris"]) if (v[k]) v[k] = v[k].map(n => n === viejo ? c.n : n); } }
  cambiado();
}
const PAPELES = {"ISO A1 (landscape)": [841, 594], "ISO A2 (landscape)": [594, 420], "ISO A3 (landscape)": [420, 297], "ISO A4 (landscape)": [297, 210], "ISO A4 (portrait)": [210, 297], "ISO A0 (landscape)": [1189, 841]};
async function editaHoja(h) {
  const r = await dialogo("Edit Sheet Layer", '<input name="n" value="' + esc(h.n) + '"><input name="t" value="' + esc(h.titulo || "") + '" placeholder="Title"><select name="p">' + Object.keys(PAPELES).map(k => '<option' + (JSON.stringify(PAPELES[k]) === JSON.stringify(papelDe(h)) ? " selected" : "") + '>' + k + '</option>').join("") + '</select>', [["Delete Sheet", "borrar"], ["Title Block…", "caj"], ["Cancel", null], ["OK", 1]]);
  if (!r) return; if (r.v === "caj") { await editaCajetin(h); return; } marca();
  if (r.v === "borrar") { D.hojas = D.hojas.filter(x => x !== h); vista = {tipo: "capa", capa: capaAct().id}; anot = null; }
  else { h.n = r.f.n || h.n; h.titulo = r.f.t; h.papel = PAPELES[r.f.p]; generaCajetin(h); }
  cambiado(); encuadrar();
}
// Duplicate Sheet Layer: misma composición (viewports, anotaciones, cajetín) con ids nuevos
async function duplicaHoja(h) {
  const r = await dialogo("Duplicate Sheet Layer", '<label>Sheet Number<input name="n" value="P-' + String(D.hojas.length + 1).padStart(2, "0") + '"></label><label>Title<input name="t" value="' + esc(h.titulo || "") + '"></label>', [["Cancel", null], ["Duplicate", 1]]);
  if (!r) return; marca();
  const n = clon(h); n.id = nid(); n.n = r.f.n || n.n; n.titulo = r.f.t;
  const ids = l => { for (const o of l || []) { o.id = nid(); if (o.objetos) ids(o.objetos); } };
  ids(n.objetos); for (const v of n.viewports || []) { v.id = nid(); ids(v.anotaciones); }
  D.hojas.splice(D.hojas.indexOf(h) + 1, 0, n); generaCajetin(n); irVista(n.id); cambiado();
}
// Align Viewport: el mismo punto del modelo cae en el mismo sitio del papel que en el viewport elegido (misma escala)
async function alineaViewport(o) {
  const otros = []; for (const h of D.hojas) for (const v of h.viewports || []) if (v !== o) otros.push([h, v]);
  if (!otros.length) { toast("There are no other viewports"); return; }
  const r = await dialogo("Align Viewport", '<p style="margin:0 0 8px">Place «' + esc(o.n || "viewport") + '» so its drawing falls on the same point of the sheet as in:</p><select name="v">' + otros.map(([h, v], i) => '<option value="' + i + '"' + (v.escala !== o.escala ? " disabled" : "") + '>' + esc(h.n) + ' · ' + esc(v.n || "viewport") + ' · 1:' + v.escala + '</option>').join("") + '</select><p style="font-size:11px;margin:8px 0 0">Only viewports at the same scale (1:' + o.escala + ').</p>', [["Cancel", null], ["Align", 1]]);
  if (!r) return; const [, ref] = otros[+r.f.v]; if (!ref || ref.escala !== o.escala) return;
  const go = geoVP(o), gr = geoVP(ref); marca();
  o.centro = [r3(ref.centro[0] + (go.Mc[0] - gr.Mc[0]) / o.escala), r3(ref.centro[1] + (go.Mc[1] - gr.Mc[1]) / o.escala)];
  cambiado(); toast("Aligned with " + (ref.n || "viewport"));
}
async function nuevaHoja() {
  const n = "P-" + String(D.hojas.length + 1).padStart(2, "0");
  const r = await dialogo("New Sheet Layer", '<input name="n" value="' + n + '"><input name="t" placeholder="Title"><select name="p">' + Object.keys(PAPELES).map(k => '<option>' + k + '</option>').join("") + '</select>', [["Cancel", null], ["Create", 1]]); if (!r) return; marca();
  const h = {id: nid(), n: r.f.n || n, titulo: r.f.t, papel: PAPELES[r.f.p], objetos: [], viewports: []};
  const otra = D.hojas.find(x => x.cajetin); h.cajetin = otra ? {proyecto: otra.cajetin.proyecto, emplazamiento: otra.cajetin.emplazamiento, promotor: otra.cajetin.promotor, fase: otra.cajetin.fase, codigo: h.n, norte: otra.cajetin.norte} : {proyecto: D.nombre, codigo: h.n};
  generaCajetin(h); D.hojas.push(h); irVista(h.id); cambiado(); ponHerr("viewport");
}
async function nuevoViewport(a, b) {
  const caps = D.capas.map(c => '<label><input type="checkbox" name="c_' + c.id + '"' + (c === capaAct() ? " checked" : "") + '> ' + esc(c.n) + '</label>').join("");
  const r = await dialogo("Create Viewport", '<input name="n" placeholder="Name (Ground Floor…)"><select name="e">' + [10, 20, 25, 50, 100, 200, 250, 300, 400, 500].map(e => '<option value="' + e + '"' + (e === capaAct().escala ? " selected" : "") + '>1:' + e + '</option>').join("") + '</select>' + caps, [["Cancel", null], ["Create", 1]]);
  if (!r) return;
  const e = +r.f.e, capas = D.capas.filter(c => r.f["c_" + c.id]).map(c => c.n), w = Math.abs(b[0] - a[0]) * e, h = Math.abs(b[1] - a[1]) * e;
  let caja = null; for (const c of D.capas) if (capas.includes(c.n)) for (const o of c.objetos) { escalaPintado = c.escala; const q = cajaObj(o); caja = caja ? [Math.min(caja[0], q[0]), Math.min(caja[1], q[1]), Math.max(caja[2], q[2]), Math.max(caja[3], q[3])] : q; }
  const Mc = caja ? [(caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2] : [0, 0];
  const v = {id: nid(), n: r.f.n || "Viewport", escala: e, centro: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], capas, recorte: [[Mc[0] - w / 2, Mc[1] - h / 2], [Mc[0] + w / 2, Mc[1] - h / 2], [Mc[0] + w / 2, Mc[1] + h / 2], [Mc[0] - w / 2, Mc[1] + h / 2]], clases: Object.fromEntries(Object.entries(claseVis).filter(([, x]) => x).map(([k, x]) => [k, x === 1 ? "gris" : false])), anotaciones: []};
  marca(); const hj = hojaAct(); (hj.viewports = hj.viewports || []).push(v); generaCajetin(hj); selec.clear(); selec.add(v); ponHerr("sel"); cambiado();
}

/* View › Create Viewport… (como en Vectorworks): desde las capas de diseño, crea el viewport en una hoja (o en una nueva),
   a la escala elegida, encuadrando lo dibujado en las capas marcadas y centrado en la zona libre del papel */
async function crearViewport() {
  if (!D.capas.length) return;
  const hojaSel = vista.tipo === "hoja" ? vista.id : (D.hojas[0] || {}).id || "nueva";
  const visibles = D.capas.filter(c => visCapa(c) !== 2);
  const html = '<label>Viewport Name<input name="n" value="' + esc(capaAct().n) + '"></label>' +
    '<label>Create on Layer<select name="h">' + D.hojas.map(h => '<option value="' + h.id + '"' + (h.id === hojaSel ? " selected" : "") + '>' + esc(h.n + (h.titulo ? " · " + h.titulo : "")) + '</option>').join("") + '<option value="nueva"' + (hojaSel === "nueva" ? " selected" : "") + '>New Sheet Layer…</option></select></label>' +
    '<label>Drawing Title<input name="t" value=""></label>' +
    '<label>Scale<select name="e">' + [1, 2, 5, 10, 20, 25, 50, 75, 100, 200, 250, 300, 400, 500, 1000].map(e => '<option value="' + e + '"' + (e === capaAct().escala ? " selected" : "") + '>1:' + e + '</option>').join("") + '</select></label>' +
    '<div class="gris">Layers</div>' + D.capas.map(c => '<label><input type="checkbox" name="c_' + c.id + '"' + (visibles.includes(c) ? " checked" : "") + '> ' + esc(c.n) + '</label>').join("") +
    (window.Tres ? '<label>View<select name="v3">' + opcSel([["", "Top/Plan"]].concat(Tres.abierto() ? [["actual", "As in the 3D view now"]] : [], Tres.DIRS().map(d => [d, d])), Tres.abierto() ? "actual" : "") + '</select></label><label>Render (3D views)<select name="m3">' + opcSel(MODOS3D, "oculta") + '</select></label>' : "") + '<div class="gris">Classes: as they are now</div>';
  const r = await dialogo("Create Viewport", html, [["Cancel", null], ["OK", 1]]); if (!r) return;
  const e = +r.f.e, capas = D.capas.filter(c => r.f["c_" + c.id]), dir3 = r.f.v3 === "actual" ? Tres.dirActual() : null;
  if (!capas.length) { toast("Choose at least one layer"); return; }
  marca();
  let h = D.hojas.find(x => x.id === r.f.h);
  if (!h) {
    const n = "P-" + String(D.hojas.length + 1).padStart(2, "0"); h = {id: nid(), n, titulo: r.f.t || "", papel: D.papel || [841, 594], objetos: [], viewports: []};
    const otra = D.hojas.find(x => x.cajetin); h.cajetin = otra ? {proyecto: otra.cajetin.proyecto, emplazamiento: otra.cajetin.emplazamiento, promotor: otra.cajetin.promotor, fase: otra.cajetin.fase, codigo: n, norte: otra.cajetin.norte} : {proyecto: D.nombre, codigo: n};
    D.hojas.push(h);
  }
  // encuadre: lo dibujado en esas capas, con un 5 % de margen
  let caja = null; for (const c of capas) for (const o of c.objetos) { escalaPintado = c.escala; const q = cajaObj(o); if (!isFinite(q[0])) continue; caja = caja ? [Math.min(caja[0], q[0]), Math.min(caja[1], q[1]), Math.max(caja[2], q[2]), Math.max(caja[3], q[3])] : q; }
  const P = papelDe(h), libreX = h.cajetin ? P[0] - 841 + 706 : P[0];          // a la izquierda del cajetín
  let w, hh, Mc; if (caja) { w = (caja[2] - caja[0]) * 1.05 || 1000; hh = (caja[3] - caja[1]) * 1.05 || 1000; Mc = [(caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2]; } else { w = 200 * e; hh = 150 * e; Mc = [0, 0]; }
  const clases = {}; for (const [k, x] of Object.entries(claseVis)) if (x) clases[k] = x === 1 ? "gris" : false;
  const v = {id: nid(), n: r.f.n || "Viewport", escala: e, centro: [libreX / 2, P[1] / 2], capas: capas.map(c => c.n), recorte: [[Mc[0] - w / 2, Mc[1] - hh / 2], [Mc[0] + w / 2, Mc[1] - hh / 2], [Mc[0] + w / 2, Mc[1] + hh / 2], [Mc[0] - w / 2, Mc[1] + hh / 2]], clases, anotaciones: []};
  if (r.f.t) v.titulo = r.f.t;
  if (r.f.v3) { v.vista3d = {vista: r.f.v3, modo: r.f.m3}; if (r.f.v3 === "actual") { v.vista3d.vista = "Custom View"; v.vista3d.dir = dir3; } Tres.cerrar(); if (!Tres.encuadraVP(v)) { hist.pop(); toast("There are no solids or walls in those layers"); return; } const q3 = cajaPts(v.recorte); w = q3[2] - q3[0]; hh = q3[3] - q3[1]; }
  (h.viewports = h.viewports || []).push(v); generaCajetin(h);
  irVista(h.id); selec.clear(); selec.add(v); ponHerr("sel"); cambiado(); encuadrar();
  if (w / e > libreX || hh / e > P[1]) toast("At 1:" + e + " the viewport is larger than the sheet: change the scale in Object Info");
}

/* ======================================================================== cajetín (columna derecha, x 706–816 en A1; plantilla_cajetin.json + correcciones de LO-I1) */
const CAJ_DEF = {proyecto: "", emplazamiento: "", promotor: "", fase: "", plano: "", codigo: "", fecha: "", revision: "", anotaciones: "", norte: 90};
function generaCajetin(h) {
  if (!h) return;
  h.objetos = (h.objetos || []).filter(o => !o.caj); if (!h.cajetin) return;
  const c = Object.assign({}, CAJ_DEF, h.cajetin), P = papelDe(h), dx = P[0] - 841, X = x => x + dx, out = [];
  const R = (x0, y0, x1, y1, cl) => out.push({t: "rect", clase: cl || "l-text", a: [X(x0), y0], b: [X(x1), y1], relleno: null});
  const T = (x, y, txt, pt, b) => { if (txt !== "") out.push({t: "texto", clase: "l-text", p: [X(x), y], txt, pt: pt || 8, negrita: !!b, alin: "izq"}); };
  const campo = (x, top, et, val) => { T(x, top - 3.3, et, 8, true); String(val || "").split("\n").forEach((l, i) => T(x, top - 3.3 - 3.4 * (i + 1), l, 8, false)); };
  R(706, 138.86, 761, 148.86); R(761, 138.86, 816, 148.86); R(706, 112.86, 816, 138.86);
  R(706, 102.86, 761, 112.86); R(761, 102.86, 788.5, 112.86, "l-0.05"); R(788.5, 102.86, 816, 112.86); R(706, 92.86, 816, 102.86);
  R(706, 82.86, 761, 92.86); R(761, 82.86, 788.5, 92.86); R(788.5, 82.86, 816, 92.86, "l-0.05"); R(706, 48.86, 816, 82.86); R(706, 33.86, 816, 48.86); R(706, 7, 816, 33.86);
  campo(709, 148.86, "proyecto", c.proyecto); campo(764.5, 148.86, "emplazamiento", c.emplazamiento); campo(709, 138.86, "promotor", c.promotor); campo(709, 125.86, "fase", c.fase);
  const vps = (h.viewports || []).map(v => v.escala), e = vps.length && vps.every(x => x === vps[0]) ? vps[0] : null;
  campo(709, 112.86, "plano", c.plano || h.titulo || ""); campo(764.5, 112.86, "escala", e ? "1_" + e : ""); T(791.5, 109.56, "norte", 8, true);
  const nc = [X(793.5), 105.14]; out.push({t: "circulo", clase: "l-text", c: nc, r: 2, relleno: null});
  const an = rad(c.norte == null ? 90 : +c.norte); out.push({t: "linea", clase: "l-0.18", a: nc.slice(), b: [nc[0] + 2 * Math.cos(an), nc[1] + 2 * Math.sin(an)]});
  if (e) {
    const marcas = [2, 10, 20, 100], y0 = 95.54, y1 = 97.16;
    out.push({t: "polilinea", clase: "l-0.05", cerrada: false, v: [[709, y0], [709, y1], [711, y1], [711, y0], [719, y0], [719, y1], [729, y1], [729, y0], [809, y0], [809, y1]].map(q => [X(q[0]), q[1]])});
    const enM = e >= 200; marcas.forEach((m, i) => { let val = String(Math.round(m * e / (enM ? 1000 : 10) * 100) / 100).replace(".", ","); if (i === marcas.length - 1) val += enM ? "m" : "cm"; out.push({t: "texto", clase: "l-0.05", p: [X(709 + m), 98.2], txt: val, pt: 6, alin: "centro"}); });
  }
  campo(709, 92.86, "código", c.codigo); campo(764.5, 92.86, "fecha", c.fecha); campo(791.5, 92.86, "revisión", c.revision); campo(709, 82.86, "anotaciones", c.anotaciones); campo(709, 48.86, "arquitectos", "Enrique Rojo");
  T(709, 31.0, "© Este documento es copia del original. Queda prohibida la modificación unilateral del mismo. Su utilización total o parcial,", 4);
  T(709, 29.3, "su reproducción o la cesión a terceros, requerirá autorización previa y expresa de sus autores.", 4);
  T(709, 24.5, "Atelier Rojo Vergara", 8, true); T(709, 21.1, "Santa Marta 10, bajo", 8); T(709, 17.7, "31005 Pamplona", 8); T(709, 14.3, "info@arrova.eu | arrova.eu", 8);
  for (const o of out) { o.id = "caj_" + nid(); o.caj = true; }
  h.objetos = out.concat(h.objetos);
}
async function editaCajetin(h) {
  const c = Object.assign({}, CAJ_DEF, h.cajetin || {});
  const campos = [["proyecto", "Project (proyecto)"], ["emplazamiento", "Site (emplazamiento)"], ["promotor", "Client (promotor)"], ["fase", "Phase (fase)"], ["plano", "Drawing (plano; empty: sheet title)"], ["codigo", "Number (código, LO-F1…)"], ["fecha", "Date (fecha)"], ["revision", "Revision (revisión)"], ["anotaciones", "Notes (anotaciones)"], ["norte", "North (degrees, 90 = up)"]];
  const r = await dialogo("Title Block · " + h.n, campos.map(([k, t]) => '<label>' + esc(t) + '<input name="' + k + '" value="' + esc(c[k] == null ? "" : c[k]) + '"></label>').join(""), [["Remove Title Block", "quitar"], ["Cancel", null], ["OK", 1]]);
  if (!r) return; marca();
  if (r.v === "quitar") delete h.cajetin; else { h.cajetin = {}; for (const [k] of campos) h.cajetin[k] = k === "norte" ? (isFinite(pnum(r.f[k])) ? pnum(r.f[k]) : 90) : r.f[k]; }
  if (h.cajetin) for (const o of D.hojas) if (o !== h && o.cajetin) for (const k of ["proyecto", "emplazamiento", "promotor", "fase"]) if (!o.cajetin[k]) o.cajetin[k] = h.cajetin[k];
  for (const o of D.hojas) generaCajetin(o);
  cambiado();
}

/* ======================================================================== arranque */
(async () => {
  pintaBasic(); tam(); ponHerr("sel");
  try { BIB = await (await fetch("biblioteca.json", {cache: "no-cache"})).json(); } catch (e) { toast("Could not load the line type and hatch library"); }
  usuarioYo = await Cuenta.entrar();
  const q = new URLSearchParams(location.search).get("d") || ls("dib.ultimo");
  if (await Archivo.inicio()) return;
  if (!(q && await abrir(q).catch(e => { console.error(e); return false; }))) {
    const loc = ls("dib.local"); if (!navigator.onLine) toast("No connection: open your file with File › Open from Disk", 8000);
    D = loc && loc.doc && !loc.id ? loc.doc : docNuevo();
    $("nombre").value = D.nombre; vista = {tipo: "capa", capa: D.capas[0].id}; pintaTodo(); encuadrar(); pintaEstado();
  }
  // compatibilidad: visibilidad de capas antigua (true/false)
  for (const c of D.capas) if (c.vis === true) c.vis = 0; else if (c.vis === false) c.vis = 2;
})();

/* al abrir: si index.html publicado trae otra versión que la cargada (caché del navegador), recargar una vez */
(async () => {
  try {
    const mia = ((document.querySelector('script[src*="app.js"]') || {}).src || "").split("v=")[1];
    const r = await fetch(location.pathname + "?nc=" + Date.now(), {cache: "no-store"}); const t = await r.text();
    const pub = (t.match(/app\.js\?v=(\d+)/) || [])[1];
    if (mia && pub && pub !== mia && sessionStorage.getItem("dib.recarga") !== pub) { sessionStorage.setItem("dib.recarga", pub); const u = new URLSearchParams(location.search); u.set("v", pub); location.replace(location.pathname + "?" + u + location.hash); }
  } catch (e) {}
})();

/* modo oscuro: automático (sigue al sistema), claro u oscuro */
const mqOscuro = matchMedia("(prefers-color-scheme: dark)");
function aplicaTema() { const t = opt.tema || "auto"; document.documentElement.classList.toggle("oscuro", t === "oscuro" || (t === "auto" && mqOscuro.matches)); pedir(); }
mqOscuro.addEventListener ? mqOscuro.addEventListener("change", aplicaTema) : mqOscuro.addListener(aplicaTema);
aplicaTema();
