"use strict";
/* tresd.js · sólidos (extrusiones y sus sumas, restas e intersecciones), axonometría y líneas vistas («Crear vista 2D» y planta de los sólidos).
   Usa lib3d.js (three.js + three-bvh-csg + three-mesh-bvh, en el global T3). */
const Tres = (() => {
  const {THREE, OrbitControls, mergeVertices, Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION} = T3;
  const evaluador = new Evaluator(); evaluador.attributes = ["position", "normal"]; evaluador.useGroups = false;
  let ren = null, escena = null, cam = null, ctl = null, abiertoYa = false, grupo = null, caja = null;
  const div = $("v3d");

  /* ---- geometría de un sólido */
  function geoExtrusion(o) {
    const v = o.v.map(q => new THREE.Vector2(q[0], q[1])); if (THREE.ShapeUtils.isClockWise(v)) v.reverse();
    const forma = new THREE.Shape(v);
    for (const h of o.huecos || []) { const hv = h.map(q => new THREE.Vector2(q[0], q[1])); if (!THREE.ShapeUtils.isClockWise(hv)) hv.reverse(); forma.holes.push(new THREE.Path(hv)); }
    const g = new THREE.ExtrudeGeometry(forma, {depth: o.h, bevelEnabled: false, curveSegments: 1});
    g.translate(0, 0, o.z0 || 0); g.deleteAttribute("uv");
    return g;
  }
  const cache = new Map();                                       // clave → geometría (para no repetir booleanas)
  function geoSolido(o) {
    if (o.t === "extrusion") return geoExtrusion(o);
    const k = JSON.stringify([o.op, o.a, o.b], (key, v) => key === "plano" || key === "id" || key === "clase" || key === "nombre" ? undefined : v);
    if (cache.has(k)) return cache.get(k).clone();
    const A = new Brush(geoSolido(o.a)), B = new Brush(geoSolido(o.b)); A.updateMatrixWorld(); B.updateMatrixWorld();
    const r = evaluador.evaluate(A, B, {suma: ADDITION, resta: SUBTRACTION, interseccion: INTERSECTION}[o.op]);
    const g = r.geometry; if (g.clearGroups) g.clearGroups();
    if (cache.size > 200) cache.clear(); cache.set(k, g.clone());
    return g;
  }
  function solidosDe(lista, out) { for (const o of lista) { if (o.t === "extrusion" || o.t === "solido") out.push(o); if (o.t === "grupo") solidosDe(o.objetos, out); } return out; }

  /* ---- aristas para dibujar. Las booleanas dejan caras trianguladas con vértices en T, así que no se mira la vecindad de
     triángulos: se agrupan las caras planas por plano, y en cada recta se cuenta cuántas veces cubre cada plano cada tramo.
     Un tramo cubierto una vez por un plano es su borde. Si en ese tramo se encuentran planos que forman más de 20°, es arista;
     si son casi paralelos (facetas de un cilindro), solo se dibuja cuando es silueta para la vista. */
  function aristas(geo, haciaCam) {
    const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position.array, nt = P.length / 9;
    const bb = new THREE.Box3().setFromBufferAttribute(g.attributes.position), tam = Math.max(...bb.getSize(new THREE.Vector3()).toArray()) || 1000;
    const tolD = tam * 2e-6 + 1e-3, tolA = 2e-4;
    const regiones = new Map(), rectas = new Map(), normR = [];
    const rd = (x, t) => Math.round(x / t);
    for (let f = 0; f < nt; f++) {
      const A = [P[9 * f], P[9 * f + 1], P[9 * f + 2]], B = [P[9 * f + 3], P[9 * f + 4], P[9 * f + 5]], C = [P[9 * f + 6], P[9 * f + 7], P[9 * f + 8]];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const ln = Math.hypot(...n); if (ln < 1e-9) continue; n = n.map(x => x / ln);
      const d = n[0] * A[0] + n[1] * A[1] + n[2] * A[2], kr = rd(n[0], tolA) + "," + rd(n[1], tolA) + "," + rd(n[2], tolA) + "," + rd(d, tolD * 50);
      let r = regiones.get(kr); if (r === undefined) { r = normR.length; regiones.set(kr, r); normR.push(new THREE.Vector3(...n)); }
      for (const [p, q] of [[A, B], [B, C], [C, A]]) {
        let w = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; const lw = Math.hypot(...w); if (lw < 1e-6) continue; w = w.map(x => x / lw);
        const sg = w[0] < -1e-9 || (Math.abs(w[0]) <= 1e-9 && (w[1] < -1e-9 || (Math.abs(w[1]) <= 1e-9 && w[2] < 0))) ? -1 : 1; w = w.map(x => x * sg);
        const tp = p[0] * w[0] + p[1] * w[1] + p[2] * w[2], tq = q[0] * w[0] + q[1] * w[1] + q[2] * w[2];
        const o = [p[0] - w[0] * tp, p[1] - w[1] * tp, p[2] - w[2] * tp];             // punto de la recta más cercano al origen
        const kl = rd(w[0], tolA) + "," + rd(w[1], tolA) + "," + rd(w[2], tolA) + "|" + rd(o[0], tolD * 50) + "," + rd(o[1], tolD * 50) + "," + rd(o[2], tolD * 50);
        let L = rectas.get(kl); if (!L) { L = {w, o, tr: []}; rectas.set(kl, L); }
        L.tr.push([Math.min(tp, tq), Math.max(tp, tq), r]);
      }
    }
    const cosP = Math.cos(20 * Math.PI / 180), out = [];
    for (const {w, o, tr} of rectas.values()) {
      const cortes = [...new Set(tr.flatMap(t => [t[0], t[1]]))].sort((a, b) => a - b);
      let actual = null;
      const cierra = () => { if (actual) { const A = [o[0] + w[0] * actual.t0, o[1] + w[1] * actual.t0, o[2] + w[2] * actual.t0], B = [o[0] + w[0] * actual.t1, o[1] + w[1] * actual.t1, o[2] + w[2] * actual.t1]; out.push([A, B, normR[actual.r1], actual.r2 != null ? normR[actual.r2] : null]); actual = null; } };
      for (let i = 0; i < cortes.length - 1; i++) {
        const t0 = cortes[i], t1 = cortes[i + 1], tm = (t0 + t1) / 2; if (t1 - t0 < 1e-6) continue;
        const cuenta = new Map(); for (const t of tr) if (t[0] <= tm && t[1] >= tm) cuenta.set(t[2], (cuenta.get(t[2]) || 0) + 1);
        const borde = [...cuenta].filter(([, c]) => c % 2 === 1).map(([r]) => r);
        let dibuja = false, r1 = borde[0], r2 = borde.length > 1 ? borde[1] : null;
        if (borde.length === 1) dibuja = true;
        else if (borde.length >= 2) {
          let minCos = 1; for (let a = 0; a < borde.length; a++) for (let b = a + 1; b < borde.length; b++) { const c = normR[borde[a]].dot(normR[borde[b]]); if (c < minCos) { minCos = c; r1 = borde[a]; r2 = borde[b]; } }
          if (minCos < cosP) dibuja = true;
          else if (haciaCam && (normR[r1].dot(haciaCam) > 0) !== (normR[r2].dot(haciaCam) > 0)) dibuja = true;
        }
        if (dibuja) { if (actual && Math.abs(actual.t1 - t0) < 1e-6 && actual.r1 === r1) actual.t1 = t1; else { cierra(); actual = {t0, t1, r1, r2}; } }
        else cierra();
      }
      cierra();
    }
    return out;
  }
  function unir(geos) {
    let n = 0; const nn = geos.map(g => g.index ? g.toNonIndexed() : g); for (const g of nn) n += g.attributes.position.array.length;
    const pos = new Float32Array(n); let k = 0; for (const g of nn) { pos.set(g.attributes.position.array, k); k += g.attributes.position.array.length; }
    const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); return out;
  }
  /* ---- líneas vistas de unos sólidos mirando en una dirección: [[x,y],[x,y]] en el plano de la vista (der, arr) */
  function lineasVistas(sol, haciaCam, der, arr, conOcultas, alambre) {
    const geos = sol.map(geoSolido);
    const todo = unir(geos); todo.computeBoundsTree();
    const malla = new THREE.Mesh(todo, new THREE.MeshBasicMaterial({side: THREE.DoubleSide}));
    const bb = new THREE.Box3().setFromBufferAttribute(todo.attributes.position), s = bb.getSize(new THREE.Vector3()), tam = Math.max(s.x, s.y, s.z) || 1000, eps = tam * 1e-5;
    const ray = new THREE.Raycaster(); ray.firstHitOnly = true; ray.far = tam * 10;
    const tmp = new THREE.Vector3(), tmpN = new THREE.Vector3();
    const proy = p => [p[0] * der.x + p[1] * der.y + p[2] * der.z, p[0] * arr.x + p[1] * arr.y + p[2] * arr.z];
    const lineas = [], ocultas = [];
    for (const g of geos) for (const [A, B, n1, n2] of aristas(g, haciaCam)) {
      if (alambre) { const pa = proy(A), pb = proy(B); if (dist(pa, pb) > tam * 1e-6) lineas.push([pa, pb]); continue; }
      tmpN.copy(n1); if (n2) tmpN.add(n2); if (tmpN.lengthSq() > 1e-12) tmpN.normalize();
      const tapado = t => { tmp.set(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t).addScaledVector(haciaCam, eps * 30).addScaledVector(tmpN, eps * 10); ray.set(tmp, haciaCam); return ray.intersectObject(malla, false).length > 0; };
      const L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); if (L < 1e-6) continue;
      const pa = proy(A), pb = proy(B); if (dist(pa, pb) < tam * 1e-6) continue;          // arista de canto respecto a la vista
      const n = Math.max(4, Math.min(200, Math.ceil(L / (tam / 400))));
      const P = t => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
      let prevV = !tapado(0), prevT = 0, ini = 0;
      for (let i = 1; i <= n; i++) {
        const t = i / n, vis = !tapado(t);
        if (vis !== prevV) { let lo = prevT, hi = t; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (!tapado(m) === prevV) lo = m; else hi = m; } const tc = (lo + hi) / 2; (prevV ? lineas : ocultas).push([proy(P(ini)), proy(P(tc))]); ini = tc; }
        prevV = vis; prevT = t;
      }
      (prevV ? lineas : ocultas).push([proy(P(ini)), proy(P(1))]);
    }
    todo.disposeBoundsTree(); todo.dispose(); geos.forEach(g => g.dispose());
    const limpia = L => fusiona(L.filter(l => dist(l[0], l[1]) > tam * 2e-5), tam * 1e-5).map(l => [[r3(l[0][0]), r3(l[0][1])], [r3(l[1][0]), r3(l[1][1])]]);
    const vis = limpia(lineas);
    if (!conOcultas) return vis;
    // una arista oculta que coincide con una vista (p. ej. la de atrás, justo debajo) no se dibuja: ya está la continua
    return {vis, ocu: restaSolapes(limpia(ocultas), vis, tam * 1e-4)};
  }
  function restaSolapes(ocu, vis, tol) {
    const out = [];
    for (const o of ocu) {
      const u = [o[1][0] - o[0][0], o[1][1] - o[0][1]], L = Math.hypot(...u); if (L < 1e-9) continue; u[0] /= L; u[1] /= L;
      let tramos = [[0, L]];
      for (const v of vis) {
        const lin = p => Math.abs((p[0] - o[0][0]) * u[1] - (p[1] - o[0][1]) * u[0]) < tol; if (!(lin(v[0]) && lin(v[1]))) continue;
        const a = (v[0][0] - o[0][0]) * u[0] + (v[0][1] - o[0][1]) * u[1], b = (v[1][0] - o[0][0]) * u[0] + (v[1][1] - o[0][1]) * u[1], lo = Math.min(a, b) - tol, hi = Math.max(a, b) + tol;
        tramos = tramos.flatMap(([x, y]) => hi <= x || lo >= y ? [[x, y]] : [[x, lo], [hi, y]].filter(([p, q]) => q - p > tol));
      }
      for (const [x, y] of tramos) out.push([[r3(o[0][0] + u[0] * x), r3(o[0][1] + u[1] * x)], [r3(o[0][0] + u[0] * y), r3(o[0][1] + u[1] * y)]]);
    }
    return out;
  }
  // une tramos colineales que se tocan o solapan (las caras trianguladas parten las aristas)
  function fusiona(L, tol) {
    const grupos = new Map();
    for (const l of L) {
      let ang = Math.atan2(l[1][1] - l[0][1], l[1][0] - l[0][0]); ang = ((ang % Math.PI) + Math.PI) % Math.PI; if (Math.PI - ang < 1e-6) ang = 0;
      const n = [-Math.sin(ang), Math.cos(ang)], d = l[0][0] * n[0] + l[0][1] * n[1];
      const k = Math.round(ang * 2e4) + "_" + Math.round(d / (tol * 100));
      let g = grupos.get(k); if (!g) { g = {u: [Math.cos(ang), Math.sin(ang)], l: []}; grupos.set(k, g); } g.l.push(l);
    }
    const out = [];
    for (const {u, l} of grupos.values()) {
      const tr = l.map(x => { const t0 = x[0][0] * u[0] + x[0][1] * u[1], t1 = x[1][0] * u[0] + x[1][1] * u[1]; return t0 <= t1 ? [t0, t1, x[0], x[1]] : [t1, t0, x[1], x[0]]; }).sort((a, b) => a[0] - b[0]);
      let cur = null;
      for (const t of tr) { if (cur && t[0] <= cur[1] + tol * 20) { if (t[1] > cur[1]) { cur[1] = t[1]; cur[3] = t[3]; } } else { if (cur) out.push([cur[2], cur[3]]); cur = t.slice(); } }
      if (cur) out.push([cur[2], cur[3]]);
    }
    return out;
  }
  /* ---- planta de un sólido (lo que se ve desde arriba): se guarda en o.plano para dibujarlo en 2D */
  function planta(o) { try { o.plano = lineasVistas([o], new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)); } catch (e) { console.error(e); o.plano = null; } return o; }
  function booleana(op, lista) {
    // suma e intersección: todos con todos; resta: al primero se le restan los demás (como en Vectorworks)
    let r = lista[0];
    for (let i = 1; i < lista.length; i++) r = {id: nid(), t: "solido", op, clase: lista[0].clase, a: r, b: lista[i]};
    return planta(r);
  }

  /* ---- vista axonométrica */
  function prepara() {
    if (ren) return;
    ren = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true});
    ren.setPixelRatio(window.devicePixelRatio || 1); ren.setClearColor(0xffffff, 1); div.appendChild(ren.domElement);
    escena = new THREE.Scene(); cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e7, 1e7); cam.up.set(0, 0, 1);
    ctl = new OrbitControls(cam, ren.domElement); ctl.enableDamping = false; ctl.screenSpacePanning = true; ctl.addEventListener("change", pinta);
  }
  function tam() { if (!ren || !abiertoYa) return; const r = div.getBoundingClientRect(); ren.setSize(r.width, r.height); const k = r.width / r.height, h = cam.userData.h || 10000; cam.left = -h * k / 2; cam.right = h * k / 2; cam.top = h / 2; cam.bottom = -h / 2; cam.updateProjectionMatrix(); pinta(); }
  function pinta() { if (ren && abiertoYa) ren.render(escena, cam); }
  function solidosVisibles() { const out = []; for (const c of D.capas) if (c === capaAct() || visCapa(c) !== 2) { solidosDe(c.objetos, out); out.push(...extrusionesMuros(c.objetos, c)); } return out; }
  function construye() {
    if (grupo) { escena.remove(grupo); grupo.traverse(x => { if (x.geometry) x.geometry.dispose(); }); }
    grupo = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide});
    const pos = [];
    for (const o of solidosVisibles()) {
      let g; try { g = geoSolido(o); } catch (e) { console.error(e); continue; }
      grupo.add(new THREE.Mesh(g, mat));
      for (const [A, B, n1, n2] of aristas(g, null)) pos.push(...A, ...B);
    }
    const gl = new THREE.BufferGeometry(); gl.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); grupo.add(new THREE.LineSegments(gl, new THREE.LineBasicMaterial({color: 0x000000})));
    const g2 = []; for (const o of capaAct().objetos) if (!["extrusion", "solido", "texto", "cota", "cadena", "grupo"].includes(o.t)) { const p = poliAprox(o); for (let i = 0; i < p.length - 1; i++) g2.push(p[i][0], p[i][1], 0, p[i + 1][0], p[i + 1][1], 0); if (recorrido(o).cerrado && p.length > 2) g2.push(p[p.length - 1][0], p[p.length - 1][1], 0, p[0][0], p[0][1], 0); }
    if (g2.length) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(g2, 3)); grupo.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: 0xbbbbbb}))); }
    escena.add(grupo); caja = new THREE.Box3().setFromObject(grupo);
  }
  // vistas estándar de Vectorworks (Z arriba; Front mira hacia +Y). Arrastrar orbita, dos dedos/rueda acerca, como Flyover
  const DIRS = {"Top": [0, -1e-4, 1], "Bottom": [0, -1e-4, -1], "Front": [0, -1, 0], "Back": [0, 1, 0], "Left": [-1, 0, 0], "Right": [1, 0, 0],
    "Right Isometric": [1, -1, 1], "Left Isometric": [-1, -1, 1], "Right Rear Isometric": [1, 1, 1], "Left Rear Isometric": [-1, 1, 1]};
  let vistaAct = "Right Isometric";
  function abrir(v) {
    if (!solidosVisibles().length) { toast("No solids or walls: draw walls (AEC › Wall) or select a closed shape and Model › Extrude"); return; }
    const yaAbierto = abiertoYa;
    prepara(); abiertoYa = true; div.hidden = false; cv.style.visibility = "hidden"; $("axoEd").hidden = false;
    if (!yaAbierto) construye();
    vistaAct = DIRS[v] ? v : vistaAct;
    const c = caja.getCenter(new THREE.Vector3()), s = caja.getSize(new THREE.Vector3()), R = Math.max(s.x, s.y, s.z) || 1000, d = new THREE.Vector3(...DIRS[vistaAct]).normalize();
    ctl.target.copy(c); cam.position.set(c.x + d.x * R * 2, c.y + d.y * R * 2, c.z + d.z * R * 2); if (!yaAbierto) cam.userData.h = R * 1.8; ctl.update(); tam();
    if ($("selVista3d")) $("selVista3d").value = vistaAct;
  }
  function cerrar() { if (!abiertoYa) return; abiertoYa = false; div.hidden = true; cv.style.visibility = ""; $("axoEd").hidden = true; pedir(); }
  async function vista2d() {
    if (!abiertoYa) return;
    const clases = clasesLista(), oc = opt.ocultas || {modo: "oculta", clase: "l-dotted"};
    const r = await dialogo("Convert Copy to Lines", '<label><input type="radio" name="m_w" ' + (oc.modo === "alambre" ? "checked" : "") + '> Wireframe</label>' +
      '<label><input type="radio" name="m_h" ' + (oc.modo === "oculta" ? "checked" : "") + '> Hidden Line</label>' +
      '<label><input type="radio" name="m_d" ' + (oc.modo === "discontinua" ? "checked" : "") + '> Dashed Hidden Line</label>' +
      '<label style="margin-top:10px">Hidden lines class<select name="cl">' + clases.map(c => '<option' + (c === oc.clase ? " selected" : "") + '>' + esc(c) + '</option>').join("") + '</select></label>',
      [["Cancel", null], ["OK", 1]], m => { const rs = [...m.querySelectorAll("input[type=radio]")]; rs.forEach(x => x.onchange = () => rs.forEach(y => y.checked = y === x)); });
    if (!r) return;
    const modo = r.f.m_w ? "alambre" : r.f.m_d ? "discontinua" : "oculta";
    opt.ocultas = {modo, clase: r.f.cl}; guardaOpt();
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir); const haciaCam = dir.clone().negate();
    const der = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), arr = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    toast("Calculating…", 8000);
    setTimeout(() => {
      const res = lineasVistas(solidosVisibles(), haciaCam, der, arr, modo === "discontinua", modo === "alambre");
      const vis = Array.isArray(res) ? res : res.vis, ocu = Array.isArray(res) ? [] : res.ocu;
      if (!vis.length) { toast("No lines"); return; }
      const cajaL = cajaPts(vis.concat(ocu).flat()); let cajaM = null; for (const o of capaAct().objetos) { escalaPintado = capaAct().escala; const q = cajaObj(o); if (isFinite(q[0])) cajaM = cajaM ? [Math.min(cajaM[0], q[0]), Math.min(cajaM[1], q[1]), Math.max(cajaM[2], q[2]), Math.max(cajaM[3], q[3])] : q; } cajaM = cajaM || [0, 0, 0, 0];
      const dx = cajaM[2] + (cajaM[2] - cajaM[0]) * 0.2 + 1000 - cajaL[0], dy = cajaM[1] - cajaL[1];
      marca();
      const nombre = "Iso " + new Date().toLocaleDateString("es-ES", {day: "2-digit", month: "2-digit"}) + " " + new Date().toLocaleTimeString("es-ES", {hour: "2-digit", minute: "2-digit"});
      const linea = (a, b, cl) => ({id: nid(), t: "linea", clase: cl, a: [r3(a[0] + dx), r3(a[1] + dy)], b: [r3(b[0] + dx), r3(b[1] + dy)]});
      const objs = vis.map(([a, b]) => linea(a, b, $("selClase").value || "l-0.05")).concat(ocu.map(([a, b]) => linea(a, b, r.f.cl)));
      // como Vectorworks: el resultado queda agrupado
      const capa = {id: nid(), n: nombre, escala: capaAct().escala, vis: 0, objetos: [{id: nid(), t: "grupo", clase: "None", objetos: objs}]};
      D.capas.push(capa); cerrar(); irVista(capa.id); cambiado();
      toast("Converted: " + vis.length + " visible" + (ocu.length ? " + " + ocu.length + " hidden (" + r.f.cl + ")" : "") + " lines in layer «" + nombre + "»", 5000);
    }, 30);
  }
  /* ---- STL binario a escala: triángulos de los sólidos (mm), ×f, apoyado en z = 0 y en la esquina 0,0 */
  function triangulos(lista) {
    const T = [];
    for (const o of lista) { let g; try { g = geoSolido(o); } catch (e) { console.error(e); continue; } const gg = g.index ? g.toNonIndexed() : g, P = gg.getAttribute("position"); for (let i = 0; i < P.count; i += 3) T.push([[P.getX(i), P.getY(i), P.getZ(i)], [P.getX(i + 1), P.getY(i + 1), P.getZ(i + 1)], [P.getX(i + 2), P.getY(i + 2), P.getZ(i + 2)]]); }
    return T;
  }
  function cajaTri(T) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const t of T) for (const v of t) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } return {lo, hi, tam: hi.map((h, k) => h - lo[k])}; }
  function stl(T, f, nombre) {
    const {lo} = cajaTri(T), buf = new ArrayBuffer(84 + 50 * T.length), dv = new DataView(buf);
    const cab = ("arrova dibujo · " + nombre).slice(0, 79); for (let i = 0; i < cab.length; i++) dv.setUint8(i, cab.charCodeAt(i) & 127);
    dv.setUint32(80, T.length, true); let o = 84;
    for (const t of T) {
      const q = t.map(v => [(v[0] - lo[0]) * f, (v[1] - lo[1]) * f, (v[2] - lo[2]) * f]);
      const u = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], w = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const L = Math.hypot(...n) || 1; n = n.map(x => x / L);
      for (const x of n) { dv.setFloat32(o, x, true); o += 4; }
      for (const v of q) for (const x of v) { dv.setFloat32(o, x, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return buf;
  }
  return {triangulos, cajaTri, stl, solidosVisibles: () => solidosVisibles(), abrir, cerrar, tam, vista2d, abierto: () => abiertoYa, booleana, planta, solidosDe};
})();
window.Tres = Tres;
$("bSalirAxo").onclick = () => Tres.cerrar();
$("selVista3d").onchange = e => { if (e.target.value === "Top/Plan") Tres.cerrar(); else Tres.abrir(e.target.value); };
$("bVista2d").onclick = () => Tres.vista2d();
