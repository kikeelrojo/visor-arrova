"use strict";
/* archivo.js · el dibujo como archivo del ordenador (.arrova): Save to Disk, Open from Disk y doble clic en el Finder o el Explorador.
   Con la app instalada desde Chrome o Edge, el sistema la abre con los .arrova (manifest: file_handlers; aquí: launchQueue). La nube sigue mandando:
   el archivo lleva el id del dibujo y su contenido; al abrirlo se abre lo último y, si no coincide, se pregunta. Con ⌘S se guardan los dos.
   Archivo: {arrova: 1, id, nombre, ver, fecha, sello, pend?, base?, doc}. pend: con cambios que no llegaron a la nube (base: de dónde partían). */
/* En un proyecto compartido hay dos archivos en la carpeta, como en Vectorworks: «Casa.arrovap», el archivo madre, y «Casa_adri.arrova», el de trabajo de
   cada uno (madre: true / de: de quién es). Abra el que abra, cada persona entra en el suyo. La carpeta se elige una vez (Project Folder on Disk). */
const Archivo = (() => {
  const EXTM = ".arrovap", TIPOM = "application/vnd.arrova.proyecto+json", yo = () => { const u = usuarioYo || {}; return String(u.usuario || u.nombre || "me"); }, limpiaN = t => (String(t || "").trim().replace(/[\\/:*?"<>|]/g, "-") || "Untitled"), puedeC = "showDirectoryPicker" in window;
  let carpeta = null, tMadre = null;                                                          // carpeta: {dir, madre: nombre, trabajo: nombre}
  const EXT = ".arrova", TIPO = "application/vnd.arrova.dibujo+json", puede = "showSaveFilePicker" in window;
  let enlace = null, escrito = -1, espera = null, instalar = null, listo = false;          // enlace: {h, sello} del archivo de este dibujo
  /* los permisos sobre archivos solo se pueden recordar en IndexedDB */
  const bd = () => new Promise((ok, no) => { const r = indexedDB.open("arrova.archivos", 1); r.onupgradeneeded = () => r.result.createObjectStore("e"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const usa = async (modo, f) => { const b = await bd(); try { return await new Promise((ok, no) => { const t = b.transaction("e", modo), r = f(t.objectStore("e")); t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); }); } finally { b.close(); } };
  const lee = k => usa("readonly", s => s.get(k)).catch(() => null), pone = (k, v) => usa("readwrite", s => s.put(v, k)).catch(() => {}), quita = k => usa("readwrite", s => s.delete(k)).catch(() => {});
  const base = () => limpiaN($("nombre").value || D.nombre), nombreT = () => base() + (Proy.activo() ? "_" + limpiaN(yo()) : ""), nombreF = () => nombreT() + EXT, nombreM = () => base() + EXTM, sinExt = n => n.replace(/\.arrovap?(\.json)?$|\.json$/i, "");

  function contenido(sello) { congelaTablas(); const o = {arrova: 1, id: docId, nombre: D.nombre, ver: docVer, fecha: new Date().toISOString(), sello, de: yo(), doc: docLimpio()}; const b0 = Proy.activo() ? Proy.estado.sync : sync; if (Proy.activo()) o.trabajo = true; if (sucio || !docId) { o.pend = true; if (docId && b0) o.base = b0; } return JSON.stringify(o); }
  async function permiso(h, pedirlo) { if (!h.queryPermission) return true; const m = {mode: "readwrite"}; let p = await h.queryPermission(m); if (p !== "granted" && pedirlo) p = await h.requestPermission(m); return p === "granted"; }
  async function escribe(h) { const sello = nid() + nid(), v = verDoc, w = await h.createWritable(); try { await w.write(contenido(sello)); await w.close(); } catch (e) { try { await w.abort(); } catch (x) { /* */ } throw e; } enlace = {h, sello}; escrito = v; if (docId) await pone(docId, enlace); }

  /* ---- la carpeta del proyecto: el archivo madre y el mío */
  const contenidoM = () => { const P = Proy.estado; return JSON.stringify({arrova: 1, madre: true, id: P.id, nombre: P.base.nombre || D.nombre, ver: P.baseVer, fecha: new Date().toISOString(), doc: P.base}); };
  const verEn = async h => { try { const j = JSON.parse(await (await h.getFile()).text()); return j.madre && j.id === docId ? j.ver || 0 : j.id && j.id !== docId ? Infinity : 0; } catch (e) { return 0; } };
  // el madre del disco solo se escribe si es más antiguo: en una carpeta compartida no se pisan unos a otros
  async function escribeMadre() { if (!carpeta || !Proy.activo()) return; const c = carpeta; if (!await permiso(c.dir, false)) return; const h = await c.dir.getFileHandle(c.madre, {create: true}); if (await verEn(h) >= Proy.version || c !== carpeta) return; const w = await h.createWritable(); await w.write(contenidoM()); await w.close(); }
  async function eligeCarpeta(cerca) {
    if (!Proy.activo()) return; while (editandoSimbolo()) salirGrupo();
    if (!puedeC) { for (const [t, n] of [[contenidoM(), nombreM()], [contenido(nid()), nombreF()]]) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], {type: "application/octet-stream"})); a.download = n; a.click(); await new Promise(r => setTimeout(r, 400)); } toast("Project file and your working file saved in Downloads. In Chrome or Edge you can choose the folder and they stay up to date", 7000); return; }
    let dir; try { dir = await showDirectoryPicker(Object.assign({id: "arrova-proyectos", mode: "readwrite"}, cerca ? {startIn: cerca} : {})); } catch (e) { if (e.name !== "AbortError") toast(e.message); return; }
    try {
      if (!await permiso(dir, true)) return; if (sucio) await guardar(); const id = docId, c = {dir, madre: nombreM(), trabajo: nombreF()}, hm = await dir.getFileHandle(c.madre, {create: true}); if (await verEn(hm) === Infinity) { toast("There is another project called «" + c.madre + "» in that folder: choose a different one", 6000); return; }
      carpeta = c; await pone("carpeta:" + id, c); await escribeMadre(); await escribe(await dir.getFileHandle(c.trabajo, {create: true})); Proy.pinta(); toast("In «" + dir.name + "»: «" + c.madre + "» (project file) and «" + c.trabajo + "» (yours)", 7000);
    } catch (e) { toast("The folder could not be written: " + e.message, 6000); }
  }
  // al enviar, enseguida; si lo ha enviado otro, al rato: quizá su archivo ya ha llegado a la carpeta
  function madreNueva(mio) { clearTimeout(tMadre); if (carpeta) tMadre = setTimeout(() => escribeMadre().catch(() => {}), mio ? 0 : 45000); }
  async function ofrece(cerca, texto) { if (!Proy.activo() || carpeta || !puedeC) return; const r = await dialogo("Your Working File", "<p>" + texto + "</p><p>Choose the project folder: «<b>" + esc(nombreF()) + "</b>», your working file, goes next to «<b>" + esc(nombreM()) + "</b>».</p>", [["Not now", null], ["Choose Folder…", 1]]); if (r) await eligeCarpeta(cerca); }

  // Save to Disk…: elige dónde y queda unido al dibujo
  async function guardaEn() {
    if (Proy.activo()) { await eligeCarpeta(); return; }
    while (editandoSimbolo()) salirGrupo();
    if (!puede) { if (sucio || !docId) await guardar(); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([contenido(nid())], {type: "application/octet-stream"})); a.download = nombreF(); a.click(); toast("Saved in Downloads as «" + a.download + "». In Chrome or Edge you can choose the folder and Save keeps it up to date", 6000); return; }
    let h; try { h = await showSaveFilePicker({suggestedName: nombreF(), types: [{description: "Dibujo arrova", accept: {[TIPO]: [EXT]}}]}); } catch (e) { if (e.name !== "AbortError") toast(e.message); return; }
    if (sucio || !docId) await guardar(); try { await escribe(h); toast("Saved in «" + h.name + "»: ⌘S keeps the file and the cloud up to date", 5000); } catch (e) { toast("The file could not be written: " + e.message, 5000); }
  }
  // ⌘S: la nube y, si lo hay, el archivo. El permiso se pide antes de esperar a la red (hace falta que venga de una pulsación)
  async function guardaTodo(callado) {                 // callado: lo llama Commit, Refresh o Close, que ya avisan
    const l = enlace; let ok = false; if (l) try { ok = await permiso(l.h, true); if (carpeta) await permiso(carpeta.dir, true); } catch (e) { /* */ } await guardarDibujo(); if (carpeta) madreNueva(true); if (!l || l !== enlace) return;
    if (!ok) { toast("Saved in the cloud. «" + l.h.name + "» was not updated: the browser has no permission to write it", 5000); return; }
    try { await escribe(l.h); if (callado !== true) toast("Saved in «" + l.h.name + "»" + (sucio ? ". No connection: the cloud will follow" : "")); } catch (e) { toast(e.name === "NotFoundError" ? "«" + l.h.name + "» has been moved or deleted: File › Save to Disk…" : "The file could not be written: " + e.message, 6000); if (e.name === "NotFoundError") { enlace = null; if (docId) quita(docId); } }
  }
  // al dejar la ventana, el archivo se pone al día si ya había permiso
  document.addEventListener("visibilitychange", async () => { if (!document.hidden || !enlace || escrito === verDoc || !D || editandoSimbolo()) return; const l = enlace; try { if (await permiso(l.h, false) && l === enlace) await escribe(l.h); } catch (e) { /* al volver a guardar se avisa */ } });
  const alAbrir = async () => { const id = docId; enlace = carpeta = null; escrito = verDoc; const l = id && await lee(id), c = id && Proy.activo() && await lee("carpeta:" + id); if (docId !== id) return; if (l && !enlace) enlace = l; if (c) { carpeta = c; madreNueva(false); } };
  const suelta = () => { enlace = carpeta = null; };

  async function abreDisco() {
    if (puede) { let h; try { [h] = await showOpenFilePicker({types: [{description: "Dibujo arrova", accept: {[TIPO]: [EXT], [TIPOM]: [EXTM], "application/json": [".json"]}}]}); } catch (e) { return; } await abre(h); return; }
    const i = document.createElement("input"); i.type = "file"; i.onchange = () => { if (i.files[0]) abre(null, i.files[0]); }; i.click();
  }
  // ¿el mismo dibujo? Sin contar lo que es de cada uno (qué capas ve)
  const mismo = (a, b) => { const q = d => { d = JSON.parse(JSON.stringify(d)); for (const c of d.capas) delete c.vis; delete d.nombre; return d; }; return Mezcla.igual(q(a), q(b)); };
  // h: el archivo con permiso para volver a escribirlo; f: solo su contenido
  async function abre(h, f) {
    let j; try { f = f || await h.getFile(); j = JSON.parse(await f.text()); } catch (e) { toast("«" + ((h || f || {}).name || "") + "» could not be read", 5000); return false; }
    if (!j.arrova && j.capas) j = {doc: j}; if (!j.doc || !Array.isArray(j.doc.capas) || !j.doc.capas.length) { toast("«" + f.name + "» is not a drawing of this app", 5000); return false; } j.doc.hojas = j.doc.hojas || [];
    if (D && sucio) { await guardar(); if (sucio) { toast("The current drawing has changes that could not be saved yet: try again when it is saved", 6000); return false; } }
    const viejo = j.id ? await lee(j.id) : null, une = async () => { if (!h) return; enlace = {h, sello: j.sello}; escrito = verDoc; if (docId) await pone(docId, enlace); };
    let red = true, r = null; if (j.id) try { r = await Cuenta.rpc("dib_abrir", {p_id: j.id}); } catch (e) { red = false; }
    if (r && await abrir(j.id)) {
      // proyecto compartido: del madre o del archivo de otro, cada uno pasa al suyo
      if (Proy.activo() && (j.madre || j.de && j.de !== yo())) { if (carpeta || !puedeC) toast(j.madre ? "Project file: this is your working file" : "That working file is " + j.de + "'s: this is yours", 5000); else await ofrece(h, j.madre ? "«" + esc(f.name) + "» is the project file. You work in a file of your own and send your work with Save and Commit." : "«" + esc(f.name) + "» is " + esc(j.de) + "'s working file. You have your own."); return true; }
      const mio = docLimpio(); if (mismo(j.doc, mio)) { await une(); return true; }
      if (j.pend && j.base) { const x = Mezcla.doc(j.base, j.doc, mio); marca(); ponDoc(x.doc); cambiado(); await une(); toast("The file had changes that were not in the cloud: they are now", 5000); return true; }
      // el archivo de siempre, tal como se dejó: lo que ha cambiado es la nube (otro dispositivo u otra persona)
      if (!j.pend && viejo && h && viejo.sello === j.sello && viejo.h.name === h.name) { await une(); toast("Opened the latest version: it was changed after saving this file", 4000); return true; }
      const d = j.fecha ? new Date(j.fecha).toLocaleString("es-ES", {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"}) : "", q = await dialogo("Open «" + f.name + "»", "<p>This file is not the same as the drawing in the cloud" + (d ? ": it was saved on <b>" + esc(d) + "</b>" : "") + ".</p><p>Which one do you want?</p>", [["The file, as a separate drawing", "copia"], ["The drawing in the cloud", 1]]);
      if (!q || q.v !== "copia") { if (q) await une(); return true; }
    }
    // sin dibujo en la nube (o una copia aparte): el contenido del archivo es un dibujo nuevo
    Proy.salir(); sync = null; entradas = []; D = JSON.parse(JSON.stringify(j.doc)); D.nombre = sinExt(f.name); docId = null; docVer = 0; hist = []; fut = []; anot = null; pilaGrupo = []; selec.clear(); enlace = null;
    if (!red) { if (j.madre) toast("No connection: open your working file instead of the project file", 6000); docId = j.madre ? null : j.id; docVer = j.ver || 0; sync = j.base || j.doc; D.nombre = j.nombre || D.nombre; }
    for (const c of D.capas) if (c.vis === true) c.vis = 0; else if (c.vis === false) c.vis = 2; $("nombre").value = D.nombre; vista = {tipo: "capa", capa: D.capas[0].id}; pintaTodo(); encuadrar(); cambiado(); if (h && !j.madre && !(j.trabajo && red)) { enlace = {h, sello: j.sello}; escrito = -1; if (docId) pone(docId, enlace); } if (!red) toast("No connection: working on the file. The cloud will follow when it is back", 6000); return true;
  }

  /* ---- doble clic en el sistema. Si la app se recarga al arrancar (versión nueva), el archivo no se pierde */
  let llega, llegada = new Promise(ok => llega = ok); const CL = "dib.archivo";
  if ("launchQueue" in window) launchQueue.setConsumer(async p => { const h = p.files && p.files[0]; if (!h) return; if (listo) { await abre(h); return; } const k = "abre:" + nid(); await pone(k, h); sessionStorage.setItem(CL, k); espera = h; llega(); });
  async function inicio() {
    const k = sessionStorage.getItem(CL), q = new URLSearchParams(location.search); if (!espera && k) espera = await lee(k); if (!espera && q.has("archivo")) await Promise.race([llegada, new Promise(ok => setTimeout(ok, 2500))]); listo = true; const h = espera; espera = null; const k2 = sessionStorage.getItem(CL); if (k2) { sessionStorage.removeItem(CL); quita(k2); } if (!h) return false; return abre(h);
  }
  addEventListener("beforeinstallprompt", ev => { ev.preventDefault(); instalar = ev; }); addEventListener("appinstalled", () => { instalar = null; toast("Installed: double-clicking a .arrova file opens it here", 6000); });
  const instala = async () => { const i = instalar; instalar = null; await i.prompt(); };
  // arrastrar un .arrova a la ventana
  addEventListener("dragover", ev => { if ([...(ev.dataTransfer || {items: []}).items].some(i => i.kind === "file")) ev.preventDefault(); });
  addEventListener("drop", ev => { const f = [...ev.dataTransfer.files][0]; if (f && /\.(dwg|dxf)$/i.test(f.name)) { ev.preventDefault(); if (D) importaDwg(f); return; } if (!f || !/\.arrovap?(\.json)?$/i.test(f.name)) return; ev.preventDefault(); const it = [...ev.dataTransfer.items].find(i => i.kind === "file"), p = it.getAsFileSystemHandle ? it.getAsFileSystemHandle() : Promise.resolve(null); p.then(h => abre(h, h ? null : f)); });
  const menu = () => [["Open from Disk…", abreDisco], [(Proy.activo() ? "Project Folder on Disk…" : "Save to Disk…") + (enlace ? "  (" + enlace.h.name + ")" : ""), guardaEn]], menuInst = () => instalar ? [["Install App (opens .arrova files)…", instala]] : [];
  /* dónde está cada archivo, para el panel de Project Sharing y la pestaña del documento */
  const enDisco = () => carpeta ? {carpeta: carpeta.dir.name, madre: carpeta.madre, trabajo: carpeta.trabajo} : null, titulo = () => Proy.activo() ? nombreT() : base();
  return {madreNueva, ofrece, eligeCarpeta, enDisco, titulo, abre, inicio, guardaTodo, guardaEn, alAbrir, suelta, menu, menuInst, get enlace() { return enlace; }};
})();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
