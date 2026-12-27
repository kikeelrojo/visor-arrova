"use strict";
/* proyecto.js · archivo madre y archivos de trabajo, como Project Sharing de Vectorworks.
   Archivo madre (Project File): la fila del dibujo en el servidor. Archivo de trabajo (Working File): uno por persona, también en el
   servidor, para seguir en otro dispositivo. Se reserva por capas (Check Out). Save guarda el mío, Save and Commit lo manda al madre, Refresh trae lo nuevo
   del madre y Close and Release suelta las capas y cierra. */
const Proy = (() => {
  let P = null, abierto = false, ocupado = false, avisoAjena = 0;
  const activo = () => !!P;
  const limpio = () => JSON.parse(JSON.stringify(D, (k, v) => k.charAt(0) === "_" ? undefined : v));
  const cop = x => JSON.parse(JSON.stringify(x));
  const hora = t => new Date(t).toLocaleString("es-ES", {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});
  const reserva = k => P && P.reservas.find(r => r.clave === k);
  const capas = () => Mezcla.capas(P.base, D);
  const pendientes = () => P ? capas().map(c => c.nombre).concat(Mezcla.resto(P.base, D)) : [];

  function toma(r) { P.reservas = r.reservas || P.reservas; P.trabajos = r.trabajos || P.trabajos; if (r.version) { P.version = r.version; P.autor = r.autor; P.actualizado = r.actualizado; } }
  function avisaChoques(l, quien) { if (l.length) toast(l.length + (l.length === 1 ? " object was" : " objects were") + " changed by both: yours stays. " + (quien || "The other version") + " is in Version History", 7000); }

  /* ---- abrir: mi archivo de trabajo, ya puesto al día con el archivo madre */
  async function abrir(id) {
    const r = await Cuenta.rpc("dib_trabajo_abrir", {p_id: id}); if (!r) return null;
    P = {id, base: r.base, baseVer: r.base_version, rev: r.rev, sync: r.doc, reservas: [], trabajos: []}; toma(r);
    let doc = cop(r.doc), nuevo = false;
    if (r.madre) { const x = Mezcla.doc(P.base, doc, r.madre); doc = x.doc; P.base = r.madre; P.baseVer = r.version; nuevo = true; avisaChoques(x.choques); }
    return {r, doc, nuevo};
  }
  function salir() { P = null; cerrar(); pinta(); }

  /* ---- guardar mi archivo de trabajo (nadie más lo ve) */
  async function guardar() {
    for (let n = 0; n < 5; n++) {
      const doc = limpio(), r = await Cuenta.rpc("dib_trabajo_guardar", {p_id: P.id, p_doc: doc, p_rev: P.rev, p_base_version: P.baseVer, p_pendientes: pendientes()});
      if (r.no_compartido) { const id = P.id; P = null; await abrirDibujo(id); return; }
      if (r.conflicto) { await deOtroDispositivo(); continue; }
      if (r.base_vieja) { await alDia(); continue; }
      P.rev = r.rev; P.sync = doc; return doc;
    }
    throw new Error("the project keeps changing, trying again");
  }
  // he seguido en otro dispositivo: se juntan los dos
  async function deOtroDispositivo() {
    const w = await Cuenta.rpc("dib_trabajo_abrir", {p_id: P.id}); if (!w) return;
    const x = Mezcla.doc(P.sync, limpio(), w.doc); entrante(P.sync, w.doc);
    P.base = w.base; P.baseVer = w.base_version; P.rev = w.rev; P.sync = w.doc; toma(w); ponDoc(x.doc);
  }
  function incorpora(madre, ver) {
    const x = Mezcla.doc(P.base, limpio(), madre); entrante(P.base, madre); P.base = madre; P.baseVer = ver; ponDoc(x.doc); Archivo.madreNueva(false); avisaChoques(x.choques);
  }
  async function alDia() { const r = await Cuenta.rpc("dib_abrir", {p_id: P.id}); if (r && r.version > P.baseVer) { incorpora(r.doc, r.version); P.version = r.version; return true; } return false; }

  /* ---- Refresh: lo que han enviado los demás entra en mi archivo de trabajo; lo mío sin enviar se queda */
  let avisada = "";
  const hayNuevo = () => !!P && P.version > P.baseVer;
  async function refresca() {
    if (!P || ocupado) return; while (editandoSimbolo()) salirGrupo();
    const quien = P.autor, si = await alDia(); if (!si) { await vigila(); toast("Your working file already has the latest project file (v" + P.baseVer + ")"); return; }
    sucio = true; await Archivo.guardaTodo(true); toast("Refreshed: project file v" + P.baseVer + (P.autor || quien ? " · " + (P.autor || quien) : "")); await vigila();
  }

  /* ---- cada 5 s: si hay algo nuevo se avisa (entra con Refresh); quién tiene cada capa */
  async function vigila() {
    const id = P.id, e = await Cuenta.rpc("dib_trabajo_estado", {p_id: id}); if (!e || !P || P.id !== id) return;
    if (!e.compartido) { P = null; toast("«" + D.nombre + "» is no longer shared", 5000); await abrirDibujo(id); return; }
    const quien = e.autor; toma(e);
    if (e.rev > P.rev && !sucio) { await deOtroDispositivo(); if (pendientes().length) sucio = true; }
    if (hayNuevo() && avisada !== id + e.version) { avisada = id + e.version; toast(quien + " has committed to the project file: Refresh to see it", 5000); }
    estadoVwx = Object.assign(estadoVwx || {}, e); pinta();
  }

  /* ---- reservar (Check Out) y soltar (Release) */
  // si otra persona ha enviado cambios en la capa que cojo, entran antes de seguir; si son en otras capas, esperan a Refresh
  async function capaVieja(l) { const r = await Cuenta.rpc("dib_abrir", {p_id: P.id}); if (!r || r.version <= P.baseVer) return false; const c = new Set(Mezcla.capas(P.base, r.doc).map(x => x.clave)); if (!l.some(x => c.has(x.clave))) return false; incorpora(r.doc, r.version); P.version = r.version; return true; }
  async function reservar(l) { toma({reservas: await Cuenta.rpc("dib_reservar", {p_id: P.id, p_claves: l.map(c => ({clave: c.clave, nombre: c.nombre}))})}); if (hayNuevo() && l.some(c => (reserva(c.clave) || {}).mia) && await capaVieja(l)) { sucio = true; programaGuardar(); toast("Refreshed: someone had changed that layer (project file v" + P.baseVer + ")", 5000); } pinta(); return l.filter(c => !(reserva(c.clave) || {}).mia); }
  function capaBase(clave) {                             // deja una capa como está en el archivo madre
    const k = clave.startsWith("c:") ? "capas" : "hojas", id = clave.slice(2), b = P.base[k].find(x => x.id === id), i = D[k].findIndex(x => x.id === id);
    if (b) { const n = cop(b); if (i >= 0) { if (D[k][i].vis !== undefined) n.vis = D[k][i].vis; D[k][i] = n; } else D[k].splice(Math.min(P.base[k].findIndex(x => x.id === id), D[k].length), 0, n); } else if (i >= 0) D[k].splice(i, 1);
  }
  async function soltar(clave) {
    const c = capas().find(x => x.clave === clave);
    if (c) {
      const r = await dialogo("Release «" + c.nombre + "»", '<p>It has changes that are not in the project file yet.</p>', [["Cancel", null], ["Discard changes", "tira"], ["Save and Commit", 1]]); if (!r) return;
      if (r.v === "tira") { marca(); capaBase(clave); ponDoc(D); cambiado(); await guardarDibujo(); } else if (!await enviar(false)) return;
    }
    toma({reservas: await Cuenta.rpc("dib_soltar", {p_id: P.id, p_claves: [clave]})}); pinta();
  }
  async function forzar(clave) {
    const x = reserva(clave), r = await dialogo("Release «" + x.nombre + "»", '<p>' + esc(x.quien) + ' has it checked out. Work not committed stays in that working file and will not enter the project file while someone else has the layer.</p>', [["Cancel", null], ["Release", 1]]); if (!r) return;
    toma({reservas: await Cuenta.rpc("dib_soltar", {p_id: P.id, p_claves: [clave], p_forzar: true})}); pinta();
  }
  /* al cambiar algo: una capa libre se reserva sola; una de otra persona no se puede cambiar y vuelve a como estaba */
  function alCambiar(marcado) {
    if (!P) return;
    const cs = capas().filter(c => !c.nueva && !(reserva(c.clave) || {}).mia); if (!cs.length) return;
    let ajenas = cs.filter(c => reserva(c.clave));
    if (ajenas.length && marcado && hist.length) { const antes = JSON.parse(hist[hist.length - 1]).D, ahora = new Set(Mezcla.capas(antes, D).map(c => c.clave)); ajenas = ajenas.filter(c => ahora.has(c.clave)); }
    if (ajenas.length) {
      if (marcado && hist.length) restaura(hist.pop()); else { for (const c of ajenas) capaBase(c.clave); ponDoc(D); }
      if (Date.now() - avisoAjena > 1500) { avisoAjena = Date.now(); toast("«" + ajenas[0].nombre + "» is checked out by " + reserva(ajenas[0].clave).quien, 4000); }
    }
    const libres = cs.filter(c => !reserva(c.clave)); if (!libres.length) return;
    const id = P.id;
    reservar(libres).then(no => {
      if (!P || P.id !== id) return;
      if (no.length) { for (const c of no) capaBase(c.clave); ponDoc(D); cambiado(); toast("«" + no[0].nombre + "» has just been checked out by " + (reserva(no[0].clave) || {}).quien + ": your change there was undone", 5000); }
      else toast("Checked out: " + libres.map(c => "«" + c.nombre + "»").join(", "));
    }).catch(() => { /* sin conexión: se reserva al enviar */ });
  }

  /* ---- Save and Commit */
  async function enviar(soltarTodo) {
    if (!P || ocupado) return false; ocupado = true; pinta();
    try {
      await guardarDibujo();
      for (let n = 0; n < 5 && P; n++) {
        const cs = capas(), faltan = cs.filter(c => !c.nueva && !(reserva(c.clave) || {}).mia);
        if (!pendientes().length) {
          if (soltarTodo) toma({reservas: await Cuenta.rpc("dib_soltar", {p_id: P.id, p_claves: P.reservas.filter(r => r.mia).map(r => r.clave)})});
          else toast("Nothing to commit: the project file already has your work"); return true;
        }
        if (faltan.length) { const no = await reservar(faltan); if (no.length) { toast("Not committed: «" + no[0].nombre + "» is checked out by " + reserva(no[0].clave).quien, 6000); return false; } }
        const doc = limpio(), r = await Cuenta.rpc("dib_enviar", {p_id: P.id, p_doc: doc, p_version: P.baseVer, p_rev: P.rev, p_soltar: !!soltarTodo, p_nota: null});
        if (r.conflicto) { await alDia(); await guardarDibujo(); continue; }
        if (r.sin_reserva) { toast("Not committed: " + r.sin_reserva, 6000); return false; }
        if (r.no_compartido) { await vigila(); return false; }
        P.base = doc; P.sync = doc; P.baseVer = P.version = r.version; P.rev = r.rev; P.reservas = r.reservas; Archivo.madreNueva(true);
        await Archivo.guardaTodo(true); toast("Committed: project file v" + r.version); vigila().catch(() => {}); return true;
      }
      toast("Not committed: the project file keeps changing. Try again"); return false;
    } catch (e) { toast("Not committed: " + e.message + ". Your working file is safe", 6000); return false; }
    finally { ocupado = false; pintaEstado(); pinta(); pintaNav(); }
  }
  /* ---- Close and Release: suelta mis capas y cierra el dibujo */
  async function cierraYSuelta() {
    if (!P || ocupado) return; const p = pendientes(); let todo = false;
    if (p.length) {
      const r = await dialogo("Close and Release", '<p>Not in the project file yet: ' + esc(p.join(", ")) + '.</p>', [["Cancel", null], ["Discard changes", "tira"], ["Save and Commit", 1]]); if (!r) return;
      if (r.v === "tira") { marca(); const im = D.imagenes, x = cop(P.base); if (!x.imagenes && im) x.imagenes = im; ponDoc(x); $("nombre").value = D.nombre; sucio = true; } else { if (!await enviar(true)) return; todo = true; }
    }
    await Archivo.guardaTodo(true); if (sucio) { toast("Not closed: your working file could not be saved"); return; }
    if (!todo) { const m = P.reservas.filter(r => r.mia).map(r => r.clave); if (m.length) toma({reservas: await Cuenta.rpc("dib_soltar", {p_id: P.id, p_claves: m})}); }
    await cerrarDibujo();
  }
  async function revertir() {
    if (!pendientes().length) { toast("Your working file is the same as the project file"); return; }
    const r = await dialogo("Revert Working File", '<p>Your working file goes back to project file v' + P.baseVer + '. Not committed: ' + esc(pendientes().join(", ")) + '.</p>', [["Cancel", null], ["Revert", 1]]); if (!r) return;
    marca(); const im = D.imagenes, x = cop(P.base); if (!x.imagenes && im) x.imagenes = im; ponDoc(x); $("nombre").value = D.nombre; cambiado();
  }

  /* ---- compartir y dejar de compartir */
  async function compartir() {
    const r = await dialogo("Project Sharing", '<p>«' + esc(D.nombre) + '» becomes the <b>project file</b>. Each person who opens it gets a <b>working file</b> of their own.</p><p>Changing a layer checks it out for you. Others see your work when you Save and Commit.</p>', [["Cancel", null], ["Share", 1]]); if (!r) return;
    await guardarDibujo(); if (!docId || sucio) { toast("Save the drawing first"); return; }
    const x = await Cuenta.rpc("dib_compartir", {p_id: docId, p_version: docVer}); if (x.conflicto) { toast("The drawing has just changed: try again"); return; }
    await abrirDibujo(docId, true); abre(); await Archivo.ofrece(null, "The project now has a project file, for everyone, and a working file for each person.");
  }
  async function dejar() {
    const r = await dialogo("Stop Sharing", '<p>«' + esc(D.nombre) + '» goes back to a single file and the working files are removed.</p>', [["Cancel", null], ["Stop Sharing", 1]]); if (!r) return;
    if (pendientes().length) { toast("Commit or revert your changes first"); return; }
    const mias = P.reservas.filter(x => x.mia).map(x => x.clave); if (mias.length) await Cuenta.rpc("dib_soltar", {p_id: P.id, p_claves: mias});
    await guardarDibujo();
    let x; try { x = await Cuenta.rpc("dib_descompartir", {p_id: P.id}); } catch (e) { toast(e.message, 5000); return; }
    if (x.ocupado) { await vigila(); toast("Still in use by " + x.ocupado, 5000); return; }
    const id = P.id; P = null; cerrar(); await abrirDibujo(id, true);
  }
  // lo que sale hacia Vectorworks es el archivo madre
  async function antesDeVwx() {
    const p = pendientes(); if (!p.length) return true;
    const r = await dialogo("Export to Vectorworks", '<p>Vectorworks gets the project file (v' + P.baseVer + '). Not committed yet: ' + esc(p.join(", ")) + '.</p>', [["Cancel", null], ["Export without them", "sin"], ["Save and Commit, then export", 1]]);
    return !!r && (r.v === "sin" || await enviar(false));
  }

  /* ---- interfaz: botón arriba, panel y marcas en Navigation */
  const etiqueta = k => { const r = reserva(k); return r ? '<span class="quien' + (r.mia ? " mia" : "") + '">' + esc(r.mia ? "you" : r.quien) + '</span>' : ""; };
  function fila(clave, nombre, tipo, pend) {
    const r = reserva(clave), yo = usuarioYo || {};
    return '<div class="pf"><span class="n">' + esc(nombre) + (pend ? ' <b title="Not committed">•</b>' : "") + '<small>' + tipo + '</small></span><span class="q">' + (r ? (r.mia ? "<b>You</b>" : esc(r.quien)) : "Free") + '</span>' +
      (!r ? '<button class="btn" data-res="' + clave + '">Check Out</button>' : r.mia ? '<button class="btn" data-sol="' + clave + '">Release</button>' : yo.admin ? '<button class="btn" data-for="' + clave + '">Release…</button>' : "<span></span>") + '</div>';
  }
  function pinta() {
    const b = $("bProy"); if (!b || !D) return;
    const n = P ? pendientes().length : 0;
    b.textContent = !P ? "Share" : ocupado ? "Committing…" : n ? "Project · " + n + " to commit" : "Project v" + P.baseVer; b.classList.toggle("on", !!n && !ocupado);
    const br = $("bRef"); br.hidden = !hayNuevo() || ocupado; if (P) br.textContent = "Refresh · v" + P.version;
    const s = $("soloLee"), k = vista.tipo === "hoja" ? "h:" + vista.id : "c:" + (capaAct() || {}).id, r = P && reserva(k);
    s.hidden = !(r && !r.mia); if (r && !r.mia) s.textContent = r.quien + " has this layer · view only";
    if (abierto) pintaPanel();
  }
  const disco = k => { const d = Archivo.enDisco(); return d ? "<span>On disk: " + esc(d.carpeta + " › " + d[k]) + "</span>" : ""; };
  function pintaPanel() {
    const p = $("panelProy"); let html;
    if (!P) { html = '<div class="cab"><b>Project Sharing</b><button class="btn mini" data-x>×</button></div><p>«' + esc(D.nombre) + '» is a single file. Share it to work on it with other people.</p><button class="btn fuerte" data-comp>Share this drawing…</button>'; }
    else {
      const pc = new Map(capas().map(c => [c.clave, c])), pen = pendientes(), otros = P.trabajos.filter(t => !t.mio);
      const f = (k, l, tipo) => l.map(x => fila(k + x.id, x.n, tipo, pc.has(k + x.id))).join("");
      html = '<div class="cab"><b>Project Sharing</b><button class="btn mini" data-x>×</button></div>' +
        '<h5>Project file</h5><div class="ps"><b>' + esc(P.base.nombre || D.nombre) + '</b><span>v' + P.version + ' · ' + esc(P.autor || "") + ' · ' + hora(P.actualizado) + '</span>' + disco("madre") + '</div>' +
        '<h5>Working files</h5><div class="ps"><b>You</b><span>' + (P.baseVer < P.version ? "on v" + P.baseVer : "up to date") + ' · ' + (pen.length ? "to commit: " + esc(pen.join(", ")) : "nothing to commit") + '</span>' + disco("trabajo") + '</div>' +
        otros.map(t => '<div class="ps"><b>' + esc(t.quien) + '</b><span>' + (t.base_version < P.version ? "on v" + t.base_version : "up to date") + ' · ' + (t.pendientes.length ? "to commit: " + esc(t.pendientes.join(", ")) : "nothing to commit") + ' · ' + hora(t.actualizado) + '</span></div>').join("") +
        '<div class="pb"><button class="btn fuerte" data-env' + (ocupado ? " disabled" : "") + '>Save and Commit</button><button class="btn' + (hayNuevo() ? " fuerte" : "") + '" data-ref' + (ocupado ? " disabled" : "") + '>Refresh' + (hayNuevo() ? " · v" + P.version : "") + '</button><button class="btn" data-gua>Save</button><button class="btn" data-cie' + (ocupado ? " disabled" : "") + '>Close and Release</button></div>' +
        '<h5>Layers</h5>' + f("c:", D.capas.slice().reverse(), "Design Layer") + f("h:", D.hojas, "Sheet Layer") +
        '<div class="pb"><button class="btn" data-car>' + (Archivo.enDisco() ? "Change Project Folder…" : "Project Folder on Disk…") + '</button><button class="btn" data-rev>Revert Working File…</button><button class="btn" data-dej>Stop Sharing…</button></div>';
    }
    if (p._html === html) return; p._html = html; const y = p.scrollTop; p.innerHTML = html; p.scrollTop = y;   // sin cambios no se repinta: no se pierde un clic
    const c = (s, g) => p.querySelectorAll("[data-" + s + "]").forEach(e => e.onclick = () => Promise.resolve(g(e.dataset[s])).catch(x => toast(x.message, 5000)));
    c("x", cerrar); c("comp", compartir); c("env", () => enviar(false)); c("ref", refresca); c("gua", guardaMio); c("cie", cierraYSuelta); c("rev", revertir); c("car", () => Archivo.eligeCarpeta()); c("dej", dejar); c("sol", soltar); c("for", forzar);
    c("res", async k => { const x = (k[0] === "c" ? D.capas : D.hojas).find(y => y.id === k.slice(2)), no = await reservar([{clave: k, nombre: x.n}]); if (no.length) toast("«" + x.n + "» is checked out by " + reserva(k).quien); pintaNav(); });
  }
  function abre() { abierto = true; $("panelProy").hidden = false; $("panelChecks").hidden = true; pintaPanel(); if (P) vigila().catch(() => {}); }
  const lanza = f => () => Promise.resolve(f()).catch(e => toast(e.message, 5000)), guardaMio = () => Archivo.guardaTodo();
  const ordenes = () => !P ? [] : [["Save and Commit", lanza(() => enviar(false)), "⌥⌘C"], ["Refresh" + (hayNuevo() ? " (v" + P.version + ")" : ""), lanza(refresca)], ["Close and Release", lanza(cierraYSuelta)]];
  function cerrar() { abierto = false; $("panelProy").hidden = true; }
  const menu = () => !P ? [["Share Drawing…", compartir]] : [["Project Sharing…", abre], "-", ["Commit and Release All", () => enviar(true)], ["Revert Working File…", revertir], "-", ["Stop Sharing…", dejar]];
  const texto = () => { const n = pendientes().length; return sucio ? "Working file · not saved" : "Working file saved" + (n ? "" : " · same as project"); };
  setTimeout(() => { $("bProy").onclick = () => abierto ? cerrar() : abre(); $("bRef").onclick = lanza(refresca); }, 0);
  return {ordenes, refresca, cierraYSuelta, activo, abrir, salir, guardar, vigila, alCambiar, enviar, antesDeVwx, etiqueta, pinta, abre, cerrar, menu, texto, pendientes, get version() { return P && P.baseVer; }, get estado() { return P; }};
})();
