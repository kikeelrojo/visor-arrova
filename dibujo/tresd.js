"use strict";
/* tresd.js · vista axonométrica de las extrusiones y «Crear vista 2D» (líneas vistas, sin las ocultas) */
const Tres = (() => {
  let ren = null, esc = null, cam = null, ctl = null, abiertoYa = false, grupo = null, caja = null;
  const div = $("v3d");
  function prepara() {
    if (ren) return;
    ren = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true});
    ren.setPixelRatio(window.devicePixelRatio || 1); ren.setClearColor(0xffffff, 1);
    div.appendChild(ren.domElement);
    esc = new THREE.Scene();
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e7, 1e7);
    cam.up.set(0, 0, 1);
    ctl = new THREE.OrbitControls(cam, ren.domElement); ctl.enableDamping = false; ctl.screenSpacePanning = true;
    ctl.addEventListener("change", pinta);
  }
  function tam() { if (!ren || !abiertoYa) return; const r = div.getBoundingClientRect(); ren.setSize(r.width, r.height); const k = r.width / r.height, h = cam.userData.h || 10000; cam.left = -h * k / 2; cam.right = h * k / 2; cam.top = h / 2; cam.bottom = -h / 2; cam.updateProjectionMatrix(); pinta(); }
  function pinta() { if (ren && abiertoYa) ren.render(esc, cam); }
  function extrusiones() { const out = []; for (const c of D.capas) if (c === capaAct() || visCapa(c) !== 2) for (const o of c.objetos) recoge(o, out, c); return out; }
  function recoge(o, out, c) { if (o.t === "extrusion") out.push({o, c}); if (o.t === "grupo") o.objetos.forEach(x => recoge(x, out, c)); }
  // malla de una extrusión: tapas (triangulación de THREE.Shape) y caras laterales; aristas: contorno de las tapas y verticales que no sean «lisas»
  function malla(o) {
    const v = o.v.map(q => new THREE.Vector2(q[0], q[1])); if (THREE.ShapeUtils.isClockWise(v)) v.reverse();
    const z0 = o.z0 || 0, z1 = z0 + o.h;
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(v), {depth: o.h, bevelEnabled: false});
    geo.translate(0, 0, z0);
    const n = v.length, aristas = [];
    for (let i = 0; i < n; i++) {
      const a = v[i], b = v[(i + 1) % n];
      aristas.push([[a.x, a.y, z0], [b.x, b.y, z0]], [[a.x, a.y, z1], [b.x, b.y, z1]]);
      const p = v[(i - 1 + n) % n], u1 = new THREE.Vector2().subVectors(a, p).normalize(), u2 = new THREE.Vector2().subVectors(b, a).normalize();
      const giro = Math.acos(Math.max(-1, Math.min(1, u1.dot(u2)))) * 180 / Math.PI;
      aristas.push({p: [[a.x, a.y, z0], [a.x, a.y, z1]], lisa: giro < 15, n1: [u1.y, -u1.x], n2: [u2.y, -u2.x]});
    }
    return {geo, aristas};
  }
  function construye() {
    if (grupo) { esc.remove(grupo); grupo.traverse(x => { if (x.geometry) x.geometry.dispose(); }); }
    grupo = new THREE.Group(); grupo.userData.aristas = [];
    const mat = new THREE.MeshBasicMaterial({color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide});
    const lin = new THREE.LineBasicMaterial({color: 0x000000});
    const pos = [];
    for (const {o} of extrusiones()) {
      if (!o.v || o.v.length < 3 || !(o.h > 0)) continue;
      const m = malla(o), me = new THREE.Mesh(m.geo, mat); me.userData.o = o; grupo.add(me);
      for (const a of m.aristas) { const s = Array.isArray(a) ? a : a.p; if (!(a.lisa)) pos.push(...s[0], ...s[1]); grupo.userData.aristas.push(a); }
    }
    // lo 2D de la capa activa, en el suelo y en gris (referencia)
    const g2 = []; for (const o of capaAct().objetos) if (o.t !== "extrusion" && o.t !== "texto" && o.t !== "cota" && o.t !== "cadena") { const p = o.t === "grupo" ? [] : poliAprox(o); for (let i = 0; i < p.length - 1; i++) g2.push(p[i][0], p[i][1], 0, p[i + 1][0], p[i + 1][1], 0); if (recorrido(o).cerrado && p.length > 2) g2.push(p[p.length - 1][0], p[p.length - 1][1], 0, p[0][0], p[0][1], 0); }
    const gl = new THREE.BufferGeometry(); gl.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); grupo.add(new THREE.LineSegments(gl, lin));
    if (g2.length) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(g2, 3)); grupo.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: 0xbbbbbb}))); }
    esc.add(grupo);
    caja = new THREE.Box3().setFromObject(grupo);
  }
  function abrir() {
    if (!extrusiones().length) { toast("No hay extrusiones: selecciona un contorno cerrado y Modelo › Extrusión"); return; }
    prepara(); abiertoYa = true; div.hidden = false; cv.style.visibility = "hidden"; $("axoEd").hidden = false;
    construye();
    const c = caja.getCenter(new THREE.Vector3()), s = caja.getSize(new THREE.Vector3()), R = Math.max(s.x, s.y, s.z) || 1000;
    ctl.target.copy(c); cam.position.set(c.x + R, c.y - R, c.z + R * 0.82);         // axonometría: frente izquierdo, desde arriba
    cam.userData.h = R * 1.8; ctl.update(); tam();
  }
  function cerrar() { if (!abiertoYa) return; abiertoYa = false; div.hidden = true; cv.style.visibility = ""; $("axoEd").hidden = true; pedir(); }
  // ---- líneas vistas: se muestrean las aristas y se mira si algo las tapa (rayo hacia la cámara)
  function vista2d() {
    if (!abiertoYa) return;
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);                  // hacia donde mira la cámara
    const haciaCam = dir.clone().negate(), der = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), arr = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const s = caja.getSize(new THREE.Vector3()), tam_ = Math.max(s.x, s.y, s.z) || 1000, eps = tam_ * 2e-5;
    const ray = new THREE.Raycaster(), mallas = grupo.children.filter(x => x.isMesh);
    const tapado = p => { ray.set(new THREE.Vector3(p[0], p[1], p[2]).addScaledVector(haciaCam, eps * 20), haciaCam); ray.far = tam_ * 10; return ray.intersectObjects(mallas, false).length > 0; };
    const proy = p => { const v = new THREE.Vector3(p[0], p[1], p[2]); return [v.dot(der), v.dot(arr)]; };
    const lineas = [];
    for (const a of grupo.userData.aristas) {
      let seg = Array.isArray(a) ? a : a.p;
      if (!Array.isArray(a) && a.lisa) {                                          // vertical lisa (cilindros): solo si es silueta
        const f1 = a.n1[0] * haciaCam.x + a.n1[1] * haciaCam.y, f2 = a.n2[0] * haciaCam.x + a.n2[1] * haciaCam.y;
        if ((f1 > 0) === (f2 > 0)) continue;
      }
      const [A, B] = seg, L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); if (L < 1e-6) continue;
      const P = t => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
      const n = Math.max(6, Math.min(160, Math.ceil(L / (tam_ / 300))));
      let ini = null, prevT = 0, prevV = !tapado(P(0)); if (prevV) ini = 0;
      for (let i = 1; i <= n; i++) {
        const t = i / n, vis = !tapado(P(t));
        if (vis !== prevV) {                                                       // afinar el cambio
          let lo = prevT, hi = t; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (!tapado(P(m)) === prevV) lo = m; else hi = m; }
          const tc = (lo + hi) / 2;
          if (prevV) { lineas.push([proy(P(ini)), proy(P(tc))]); ini = null; } else ini = tc;
        }
        prevV = vis; prevT = t;
      }
      if (prevV && ini !== null) lineas.push([proy(P(ini)), proy(P(1))]);
    }
    // a una capa nueva, al lado del modelo, como líneas 2D de la clase activa
    const L2 = lineas.filter(l => dist(l[0], l[1]) > tam_ * 1e-5);
    if (!L2.length) { toast("No sale ninguna línea"); return; }
    const cajaL = cajaPts(L2.flat()), cajaM = (() => { let b = null; for (const o of capaAct().objetos) { escalaPintado = capaAct().escala; const q = cajaObj(o); b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q; } return b || [0, 0, 0, 0]; })();
    const dx = cajaM[2] + (cajaM[2] - cajaM[0]) * 0.2 + 1000 - cajaL[0], dy = cajaM[1] - cajaL[1];
    marca();
    const nombre = "Axo " + new Date().toLocaleDateString("es-ES", {day: "2-digit", month: "2-digit"}) + " " + new Date().toLocaleTimeString("es-ES", {hour: "2-digit", minute: "2-digit"});
    const capa = {id: nid(), n: nombre, escala: capaAct().escala, vis: 0, objetos: L2.map(([a, b]) => ({id: nid(), t: "linea", clase: $("selClase").value || "l-0.05", a: [r3(a[0] + dx), r3(a[1] + dy)], b: [r3(b[0] + dx), r3(b[1] + dy)]}))};
    D.capas.push(capa); cerrar(); irVista(capa.id); cambiado();
    toast("Vista 2D: " + L2.length + " líneas en la capa «" + nombre + "»", 4000);
  }
  return {abrir, cerrar, tam, vista2d, abierto: () => abiertoYa};
})();
$("bSalirAxo").onclick = () => Tres.cerrar();
$("bVista2d").onclick = () => Tres.vista2d();
window.Tres = Tres;
