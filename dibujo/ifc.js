"use strict";
/* ifc.js · IFC (2x3, Coordination View 2.0) directamente del dibujo de la app arrova, sin pasar por Vectorworks.
   Una planta (IfcBuildingStorey) por cada capa de diseño con muros o espacios, con su nombre y su cota, sin límite de plantas.
   Muros (IfcWall, con sus uniones como en pantalla), huecos (IfcOpeningElement), puertas (IfcDoor), ventanas (IfcWindow),
   espacios (IfcSpace, de las polilíneas de la clase BIM-recintos con nombre), material (si el muro lo tiene) y cantidades base
   (longitud, espesor, altura, superficies y volumen) para mediciones. Los objetos de estudio no salen.
   Lo usan la app (AEC › Exportar IFC), el servidor de Claude y el paso a Vectorworks (el .ifc junto al .vwx).
   Necesita nucleo.js y muros.js cargados antes (dist, poliAprox, cuerpoMuro, ejeMuro, carasMuro, MURO). */
const IFC = (() => {
  // ---- GUID de IFC (22 caracteres), estable: el mismo objeto da siempre el mismo GUID entre exportaciones
  const B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
  function h128(s) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0; i < s.length; i++) {
      const k = s.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067); h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213); h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
  }
  function guid(s) {
    const w = h128(s), bits = w.map(x => x.toString(2).padStart(32, "0")).join("");   // 128 bits
    let out = B64[parseInt(bits.slice(0, 2), 2)];
    for (let i = 2; i < 128; i += 6) out += B64[parseInt(bits.slice(i, i + 6), 2)];
    return out;
  }
  // ---- texto STEP (los acentos y la ñ, como \X2\…\X0\)
  function cad(s) {
    if (s === null || s === undefined || s === "") return "$";
    let out = "'";
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      if (ch === "'") out += "''"; else if (ch === "\\") out += "\\\\";
      else if (c >= 32 && c < 127) out += ch;
      else out += "\\X2\\" + c.toString(16).toUpperCase().padStart(c > 0xffff ? 8 : 4, "0") + "\\X0\\";
    }
    return out + "'";
  }
  const num = x => { const v = Math.round(+x * 1e4) / 1e4; const s = String(v); return /[.eE]/.test(s) ? s : s + "."; };

  function exportar(doc, op) {
    op = op || {};
    const L = [], ref = linea => { L.push(linea); return "#" + L.length; };
    const pt2 = p => ref("IFCCARTESIANPOINT((" + num(p[0]) + "," + num(p[1]) + "))");
    const pt3 = p => ref("IFCCARTESIANPOINT((" + num(p[0]) + "," + num(p[1]) + "," + num(p[2] || 0) + "))");
    const raiz = op.id || doc.id || doc.nombre || "dibujo";
    const ahora = Math.floor((op.fecha ? +new Date(op.fecha) : Date.now()) / 1000);
    const nombre = op.nombre || doc.nombre || "Dibujo arrova";

    // ---- cabecera del proyecto
    const per = ref("IFCPERSON($,$," + cad(op.autor || "Enrique Rojo") + ",$,$,$,$,$)");
    const org = ref("IFCORGANIZATION($,'arrova',$,$,$)");
    const po = ref("IFCPERSONANDORGANIZATION(" + per + "," + org + ",$)");
    const app = ref("IFCAPPLICATION(" + org + ",'1.0','App de dibujo arrova','arrova-dibujo')");
    const OH = ref("IFCOWNERHISTORY(" + po + "," + app + ",$,.ADDED.,$,$,$," + ahora + ")");
    const uL = ref("IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)"), uA = ref("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)");
    const uV = ref("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)"), uG = ref("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)");
    const unidades = ref("IFCUNITASSIGNMENT((" + [uL, uA, uV, uG].join(",") + "))");
    const O = pt3([0, 0, 0]), Z = ref("IFCDIRECTION((0.,0.,1.))"), X = ref("IFCDIRECTION((1.,0.,0.))");
    const ejes = (o, z, x) => ref("IFCAXIS2PLACEMENT3D(" + o + "," + (z || "$") + "," + (x || "$") + ")");
    const WCS = ejes(O, Z, X);
    const ctx = ref("IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05," + WCS + ",$)");
    const cBody = ref("IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*," + ctx + ",$,.MODEL_VIEW.,$)");
    const cAxis = ref("IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Axis','Model',*,*,*,*," + ctx + ",$,.GRAPH_VIEW.,$)");
    const proyecto = ref("IFCPROJECT('" + guid(raiz + "|proyecto") + "'," + OH + "," + cad(nombre) + ",$,$,$,$,(" + ctx + ")," + unidades + ")");
    const lpSite = ref("IFCLOCALPLACEMENT($," + WCS + ")");
    const site = ref("IFCSITE('" + guid(raiz + "|site") + "'," + OH + ",'Emplazamiento',$,$," + lpSite + ",$,$,.ELEMENT.,$,$,$,$,$)");
    const iSite = L.length - 1, lpEdif = ref("IFCLOCALPLACEMENT(" + lpSite + "," + ejes(O) + ")");
    const edificio = ref("IFCBUILDING('" + guid(raiz + "|edificio") + "'," + OH + "," + cad(op.edificio || nombre) + ",$,$," + lpEdif + ",$,$,.ELEMENT.,$,$,$)");
    const rel = (tipo, cuerpo, k) => ref(tipo + "('" + guid(raiz + "|" + k) + "'," + OH + ",$,$," + cuerpo + ")");
    rel("IFCRELAGGREGATES", proyecto + ",(" + site + ")", "agr-proyecto");
    rel("IFCRELAGGREGATES", site + ",(" + edificio + ")", "agr-site");

    // ---- geometría
    const poli2 = pts => ref("IFCPOLYLINE((" + pts.concat([pts[0]]).map(pt2).join(",") + "))");
    const perfil = (pts, huecos) => huecos && huecos.length ? ref("IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$," + poli2(pts) + ",(" + huecos.map(poli2).join(",") + "))") : ref("IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$," + poli2(pts) + ")");
    const extr = (pts, h, huecos) => ref("IFCEXTRUDEDAREASOLID(" + perfil(pts, huecos) + "," + ejes(O) + "," + Z + "," + num(h) + ")");
    // un poliedro {V, C}, y la malla del terreno (sin su fondo: solo la superficie y los cantos)
    const caras = (q, C) => { const P = q.V.map(p => null), pt = i => P[i] || (P[i] = pt3(q.V[i])); return C.map(c => ref("IFCFACE((" + ref("IFCFACEOUTERBOUND(" + ref("IFCPOLYLOOP((" + c.map(pt).join(",") + "))") + ",.T.)") + "))")).join(","); };
    const brep = q => ref("IFCFACETEDBREP(" + ref("IFCCLOSEDSHELL((" + caras(q, q.C) + "))") + ")");
    const volumenQ = q => { let v = 0; for (const c of q.C) for (let i = 1; i < c.length - 1; i++) { const [a, b, d] = [c[0], c[i], c[i + 1]].map(k => q.V[k]); v += (a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6; } return v / 1e9; };
    const formaB = (items, tipo) => ref("IFCPRODUCTDEFINITIONSHAPE($,$,(" + ref("IFCSHAPEREPRESENTATION(" + cBody + ",'Body','" + (tipo || "Brep") + "',(" + items.join(",") + "))") + "))");
    const forma = (solido, eje) => {
      const reps = [];
      if (eje) reps.push(ref("IFCSHAPEREPRESENTATION(" + cAxis + ",'Axis','Curve2D',(" + ref("IFCPOLYLINE((" + eje.map(pt2).join(",") + "))") + "))"));
      reps.push(ref("IFCSHAPEREPRESENTATION(" + cBody + ",'Body','SweptSolid',(" + solido + "))"));
      return ref("IFCPRODUCTDEFINITIONSHAPE($,$,(" + reps.join(",") + "))");
    };
    const situa = (padre, z) => ref("IFCLOCALPLACEMENT(" + padre + "," + ejes(z ? pt3([0, 0, z]) : O) + ")");
    const ccw = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a < 0 ? pts.slice().reverse() : pts; };
    const limpia = pts => { const o = []; for (const p of pts) if (!o.length || dist(o[o.length - 1], p) > 0.5) o.push([p[0], p[1]]); if (o.length > 2 && dist(o[0], o[o.length - 1]) < 0.5) o.pop(); return o; };
    const areaP = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
    const cantidades = (k, el, lista) => {
      const qs = lista.filter(q => isFinite(q[2]) && q[2] > 0).map(q => ref((q[0] === "L" ? "IFCQUANTITYLENGTH(" : q[0] === "A" ? "IFCQUANTITYAREA(" : "IFCQUANTITYVOLUME(") + cad(q[1]) + ",$,$," + num(q[2]) + ")"));
      if (!qs.length) return;
      const eq = ref("IFCELEMENTQUANTITY('" + guid(raiz + "|q|" + k) + "'," + OH + ",'BaseQuantities',$,$,(" + qs.join(",") + "))");
      rel("IFCRELDEFINESBYPROPERTIES", "(" + el + ")," + eq, "qr|" + k);
    };
    const propiedades = (k, el, nombreP, pares) => {
      const ps = pares.filter(p => p[1] !== undefined && p[1] !== null && p[1] !== "").map(p => ref("IFCPROPERTYSINGLEVALUE(" + cad(p[0]) + ",$," + (typeof p[1] === "boolean" ? "IFCBOOLEAN(." + (p[1] ? "T" : "F") + ".)" : typeof p[1] === "number" ? "IFCREAL(" + num(p[1]) + ")" : "IFCLABEL(" + cad(p[1]) + ")") + ",$)"));
      if (!ps.length) return;
      const pset = ref("IFCPROPERTYSET('" + guid(raiz + "|ps|" + nombreP + "|" + k) + "'," + OH + "," + cad(nombreP) + ",$,(" + ps.join(",") + "))");
      rel("IFCRELDEFINESBYPROPERTIES", "(" + el + ")," + pset, "psr|" + nombreP + "|" + k);
    };
    const materiales = new Map();          // nombre → [elementos]
    const juegos = new Map();              // composición → {nombre, capas, els}
    const conCapas = (cps, nombre, el) => { const k = JSON.stringify(cps.map(c => [c.m, c.e])); if (!juegos.has(k)) juegos.set(k, {nombre, cps, els: []}); juegos.get(k).els.push(el); };
    const conMaterial = (m, el) => { if (!m) return; if (!materiales.has(m)) materiales.set(m, []); materiales.get(m).push(el); };

    // ---- plantas: capas de diseño con muros o espacios (de la más baja a la más alta)
    const lista = l => { const out = []; const r = x => { for (const o of x || []) { if (o.estudio) continue; if (o.t === "grupo") r(o.objetos); else out.push(o); } }; r(l); return out; };
    const capas = (doc.capas || []).filter(c => !c.fondo).map(c => {
      const objs = lista(c.objetos);
      return {c, escaleras: typeof cuerpoEsc === "function" ? objs.filter(cuerpoEsc) : [], formas: typeof FORMAS !== "undefined" ? objs.filter(o => FORMAS.includes(o.t) && o.t !== "terreno") : [], estr: objs.filter(o => o.t === "extrusion" && o.bim && o.v.length > 2 && o.h > 0), ejes: objs.filter(o => o.t === "eje" && dist(o.a, o.b) > 1), muros: objs.filter(o => o.t === "muro" && dist(o.a, o.b) > 1e-6),
              espacios: objs.filter(o => o.clase === "BIM-recintos" && o.espacio && (o.t === "polilinea" || o.t === "rect") && (o.cerrada || o.t === "rect"))};
    }).filter(x => x.muros.length || x.espacios.length || x.escaleras.length || x.estr.length || x.formas.length).sort((a, b) => (+a.c.cota || 0) - (+b.c.cota || 0));
    const cuenta = {plantas: 0, muros: 0, puertas: 0, ventanas: 0, huecos: 0, espacios: 0, escaleras: 0, pilares: 0, vigas: 0, forjados: 0, ejes: 0, rampas: 0, barandillas: 0, cubiertas: 0, terrenos: 0};
    const plantas = [], terrenos = [];
    // el terreno es la forma del emplazamiento (IfcSite), no de una planta
    if (typeof FORMAS !== "undefined") for (const c of (doc.capas || []).filter(c => !c.fondo)) for (const o of lista(c.objetos)) if (o.t === "terreno") {
      const q = cuerposForma(o)[0]; if (!q) continue; const n = q.V.length / 2, V = q.V.map(p => [p[0], p[1], p[2] + (+c.cota || 0)]), C = q.C.filter(t => t.some(k => k < n)); terrenos.push(ref("IFCFACEBASEDSURFACEMODEL((" + ref("IFCCONNECTEDFACESET((" + caras({V}, C) + "))") + "))")); cuenta.terrenos++;
    }

    for (const {c, muros, espacios, escaleras, estr, formas, ejes: lineasEje} of capas) {
      const cota = +c.cota || 0, altC = +c.altMuro || MURO.alt, kc = "capa|" + (c.id || c.n);
      const lpP = ref("IFCLOCALPLACEMENT(" + lpEdif + "," + ejes(pt3([0, 0, cota])) + ")");
      const planta = ref("IFCBUILDINGSTOREY('" + guid(raiz + "|" + kc) + "'," + OH + "," + cad(c.n) + ",$,$," + lpP + ",$,$,.ELEMENT.," + num(cota) + ")");
      plantas.push(planta); cuenta.plantas++;
      const contenido = [], recintos = [];

      for (const w of muros) {
        const kw = "muro|" + (w.id || JSON.stringify([w.a, w.b])), alt = +w.alt || altC, z0 = +w.z0 || 0;
        const entero = contornoMuro(w, muros);   // con su recrecido
        const cuerpo = ccw(limpia(entero)), vacios = (entero.huecos || []).map(r => ccw(limpia(r)).reverse()).filter(r => r.length > 2), areaC = areaP(cuerpo) - vacios.reduce((t, r) => t + areaP(r), 0);   // la cámara de un trasdosado va hueca
        if (cuerpo.length < 3) continue;
        const lpW = situa(lpP, z0);
        const largo = largoMuro(w), [oL, oR] = carasMuro(w), e = Math.abs(oL - oR), m = (oL + oR) / 2;
        const muro = ref("IFCWALL('" + guid(raiz + "|" + kw) + "'," + OH + "," + cad("Muro " + Math.round(e) + " mm") + ",$," + cad(w.material || null) + "," + lpW + "," + forma(extr(cuerpo, alt, vacios), w.arco ? [w.a].concat(tramosMuro(w).map(x => x.b)) : [w.a, w.b]) + "," + cad(w.id || null) + ")");
        contenido.push(muro); cuenta.muros++;
        const cps = typeof capasMuro === "function" ? capasMuro(w) : null;
        if (cps) conCapas(cps, w.comp, muro);                              // composición: IfcMaterialLayerSet (de la cara izquierda a la derecha)
        else conMaterial(w.material, muro);                               // material del muro, si lo tiene (las clases de la app son de línea)
        let huecoA = 0, huecoC = 0;
        for (const ab0 of w.aberturas || []) {
          const wt = tramoDe(w, ab0), ab = abDe(w, ab0), {u, n} = ejeMuro(wt);          // en un muro curvo, su tramo recto
          const ka = kw + "|ab|" + (ab.id || ab.pos), an = +ab.ancho || 0, alto = +ab.alto || 0;
          if (an <= 0 || alto <= 0) continue;
          const bajo = ab.tipo === "ventana" ? (+ab.antepecho || 0) : 0, t0 = (+ab.pos || 0) - an / 2, t1 = t0 + an;
          const P = (t, o) => [wt.a[0] + u[0] * t + n[0] * o, wt.a[1] + u[1] * t + n[1] * o];
          const g = 20;                                                     // el hueco sobresale del muro para cortar limpio
          const caja = ccw([P(t0, oR - g), P(t1, oR - g), P(t1, oL + g), P(t0, oL + g)]);
          const lpO = situa(lpW, bajo);
          const hueco = ref("IFCOPENINGELEMENT('" + guid(raiz + "|" + ka + "|o") + "'," + OH + ",'Hueco',$,$," + lpO + "," + forma(extr(caja, Math.min(alto, alt - bajo))) + ",$)");
          rel("IFCRELVOIDSELEMENT", muro + "," + hueco, ka + "|v");
          huecoA += an * Math.min(alto, alt - bajo);
          const mv = typeof movDe === "function" ? movDe(ab) : null;
          if (mv === "empotrada") huecosAbertura(wt, ab).slice(1).forEach((r, i) => {      // el cajón de la corredera, otro hueco del muro
            const cj = ref("IFCOPENINGELEMENT('" + guid(raiz + "|" + ka + "|c" + i) + "'," + OH + ",'Cajón de corredera',$,$," + situa(lpW, 0) + "," + forma(extr(ccw(r), Math.min(alto, alt))) + ",$)");
            rel("IFCRELVOIDSELEMENT", muro + "," + cj, ka + "|vc" + i); huecoC += areaP(ccw(r)) * Math.min(alto, alt);
          });
          if (ab.tipo === "hueco") { cuenta.huecos++; continue; }
          const g2 = mv === "empotrada" ? Math.min(20, cajonDe(w) / 2 - 5) : Math.min(25, e / 4), mh = mv === "corredera" ? (ab.abre === -1 ? oR - PUERTA.aire - PUERTA.hoja / 2 : oL + PUERTA.aire + PUERTA.hoja / 2) : m;      // la que corre por delante, en su cara
          const hoja = ccw([P(t0, mh - g2), P(t1, mh - g2), P(t1, mh + g2), P(t0, mh + g2)]);
          const lpE = situa(lpW, bajo), esP = ab.tipo !== "ventana";
          const nom = ab.nombre || (esP ? "Puerta " : "Ventana ") + Math.round(an) + "x" + Math.round(alto);
          const el = ref((esP ? "IFCDOOR" : "IFCWINDOW") + "('" + guid(raiz + "|" + ka) + "'," + OH + "," + cad(nom) + ",$,$," + lpE + "," + forma(extr(hoja, alto)) + "," + cad(ab.id || null) + "," + num(alto) + "," + num(an) + ")");
          rel("IFCRELFILLSELEMENT", hueco + "," + el, ka + "|f");
          contenido.push(el); cuenta[esP ? "puertas" : "ventanas"]++;
          propiedades(ka, el, esP ? "Pset_DoorCommon" : "Pset_WindowCommon", [["Reference", nom]]);
          if (esP) propiedades(ka, el, "arrova_Puerta", [["Apertura", {vaiven: "vaivén", corredera: "corredera por delante del muro", empotrada: "corredera empotrada", solapada: "corredera de hojas solapadas", plegable: "plegable"}[mv] || "abatible"], ["Hojas", typeof hojasDe === "function" ? hojasDe(ab) : ab.hojas === 2 ? 2 : 1], ["Bisagra", ab.bisagra === "b" ? "fin" : "inicio"], ["Abre hacia", ab.abre === -1 ? "derecha" : "izquierda"]]);
          else propiedades(ka, el, "arrova_Ventana", [["Antepecho", +ab.antepecho || 0]]);
          cantidades(ka, el, [["L", "Width", an], ["L", "Height", alto], ["A", "Area", an * alto / 1e6]]);
        }
        const bruto = largo * alt;
        cantidades(kw, muro, [["L", "Length", largo], ["L", "Width", e], ["L", "Height", alt],
          ["A", "GrossFootprintArea", areaC / 1e6], ["A", "GrossSideArea", bruto / 1e6], ["A", "NetSideArea", (bruto - huecoA) / 1e6],
          ["V", "GrossVolume", areaC * alt / 1e9], ["V", "NetVolume", (areaC * alt - huecoA * e - huecoC) / 1e9]]);
        propiedades(kw, muro, "Pset_WallCommon", [["Reference", "Muro " + Math.round(e) + " mm"]]);
      }

      // escaleras (IfcStair): cada tramo, su perfil dentado extruido a lo ancho; cada descanso, su losa
      escaleras.forEach((o, i) => {
        const ke = "esc|" + (o.id || i), Q = prismasEsc(o), N = contrasEsc(o), r = contraEsc(o), G = o.giros || [], dir = v => ref("IFCDIRECTION((" + v.map(num).join(",") + "))");
        const solidos = Q.map(q => ref("IFCEXTRUDEDAREASOLID(" + perfil(ccw(q.pol)) + "," + ejes(pt3(q.p), dir(q.e), dir(q.u)) + "," + Z + "," + num(q.L) + ")"));
        const tipo = !G.length ? "STRAIGHT_RUN_STAIR" : G.length === 1 ? (G[0] === 0 ? "TWO_STRAIGHT_RUN_STAIR" : Math.abs(G[0]) === 1 ? "QUARTER_TURN_STAIR" : "HALF_TURN_STAIR") : G.length === 2 && G.every(g => Math.abs(g) === 1) ? "TWO_QUARTER_TURN_STAIR" : "NOTDEFINED";
        const el = ref("IFCSTAIR('" + guid(raiz + "|" + ke) + "'," + OH + "," + cad(o.nombre || "Escalera " + N + " x " + (Math.round(r * 10) / 10) + " x " + (+o.huella)) + ",$,$," + situa(lpP, 0) + "," + forma(solidos.join(",")) + "," + cad(o.id || null) + ",." + tipo + ".)");
        contenido.push(el); cuenta.escaleras++;
        propiedades(ke, el, "Pset_StairCommon", [["Reference", N + " x " + (Math.round(r * 10) / 10) + " x " + (+o.huella)]]);
        propiedades(ke, el, "arrova_Escalera", [["Contrahuellas", N], ["Peldaños", N - 1 - G.length], ["Descansos", G.length], ["Contrahuella", Math.round(r * 10) / 10], ["Huella", +o.huella], ["Ancho", +o.ancho], ["Altura", +o.h], ["Losa", +o.losa || ESC.losa]]);
        cantidades(ke, el, [["V", "NetVolume", Q.reduce((s, q) => s + areaP(q.pol) * q.L, 0) / 1e9]]);
      });

      // pilares, vigas y forjados: su contorno extruido
      estr.forEach((o, i) => {
        const ke = o.bim + "|" + (o.id || i), pts = ccw(limpia(o.v)), H = (o.huecos || []).map(r => ccw(limpia(r)).reverse()).filter(r => r.length > 2), A = areaP(pts) - H.reduce((t, r) => t + areaP(r), 0), m = medidasEst(o), R = Math.round, z0 = +o.z0 || 0;
        const nom = o.nombre || (o.bim === "pilar" ? "Pilar " + (o.sec === "circ" ? "Ø" + R(m.w) : o.sec || (m ? R(m.w) + "x" + R(m.d) : "")) : o.bim === "viga" ? "Viga " + (m ? R(m.w) + "x" + R(m.d) : "") : "Forjado " + R(o.h) + " mm").trim();
        const cab = "('" + guid(raiz + "|" + ke) + "'," + OH + "," + cad(nom) + ",$,$," + situa(lpP, z0) + "," + forma(extr(pts, +o.h, H)) + "," + cad(o.id || null), el = ref(o.bim === "pilar" ? "IFCCOLUMN" + cab + ")" : o.bim === "viga" ? "IFCBEAM" + cab + ")" : "IFCSLAB" + cab + ",.FLOOR.)");
        contenido.push(el); cuenta[{pilar: "pilares", viga: "vigas", forjado: "forjados"}[o.bim]]++; conMaterial(o.material, el);
        propiedades(ke, el, {pilar: "Pset_ColumnCommon", viga: "Pset_BeamCommon", forjado: "Pset_SlabCommon"}[o.bim], [["Reference", nom]]);
        cantidades(ke, el, (o.bim === "forjado" ? [["L", "Width", +o.h], ["A", "GrossArea", areaP(pts) / 1e6], ["A", "NetArea", A / 1e6]] : [["L", "Length", o.bim === "viga" && m ? dist(m.a, m.b) : +o.h], ["A", "CrossSectionArea", (o.bim === "viga" && m ? m.w * m.d : A) / 1e6]]).concat([["V", "NetVolume", A * o.h / 1e9]]));
      });
      // rampas, barandillas, cubiertas (sus poliedros) y el terreno (la forma del emplazamiento)
      formas.forEach((o, i) => {
        const B = cuerposForma(o), ke = o.t + "|" + (o.id || i); if (!B.length) return; const cab = (k, nom) => "('" + guid(raiz + "|" + ke + k) + "'," + OH + "," + cad(nom) + ",$,$," + situa(lpP, 0) + ",", R1 = x => Math.round(x * 10) / 10;
        if (o.t === "rampa") {
          const T = trazaRampa(o), G = T.piezas.filter(q => q.tipo === "tramo").length, el = ref("IFCRAMP" + cab("", o.nombre || "Rampa " + R1(T.pend * 100) + " %") + formaB(B.map(brep)) + "," + cad(o.id || null) + ",." + (o.v.length === 2 ? "STRAIGHT_RUN_RAMP" : "NOTDEFINED") + ".)"); contenido.push(el); cuenta.rampas++; conMaterial(o.material, el);
          propiedades(ke, el, "arrova_Rampa", [["Pendiente (%)", R1(T.pend * 100)], ["Ancho", +o.ancho || FORMA.rampa.ancho], ["Altura", +o.h || 0], ["Tramos", G], ["Longitud", R1(T.total)]]); cantidades(ke, el, [["V", "NetVolume", B.reduce((s, q) => s + volumenQ(q), 0)]]);
        } else if (o.t === "barandilla") {
          const S = o.v.slice(1).map((q, k) => [o.v[k], q]).concat(o.cerrada && o.v.length > 2 ? [[o.v[o.v.length - 1], o.v[0]]] : []), el = ref("IFCRAILING" + cab("", o.nombre || "Barandilla " + (+o.alto || FORMA.barandilla.alto)) + formaB(B.map(brep)) + "," + cad(o.id || null) + ",." + (o.tipo === "pasamanos" ? "HANDRAIL" : "GUARDRAIL") + ".)"); contenido.push(el); cuenta.barandillas++; conMaterial(o.material, el);
          propiedades(ke, el, "Pset_RailingCommon", [["Reference", (+o.alto || FORMA.barandilla.alto) + " mm"]]); cantidades(ke, el, [["L", "Length", S.reduce((s, [a, b]) => s + Math.hypot(dist(a, b), (b[2] || 0) - (a[2] || 0)), 0)]]);
        } else {
          const N = o.pend.filter(p => p !== null).length, F = faldones(o).caras, T = B.filter(q => !q.cierre), K = B.filter(q => q.cierre), el = ref("IFCROOF" + cab("", o.nombre || "Cubierta") + formaB(T.map(brep)) + "," + cad(o.id || null) + ",." + (N === 1 ? "SHED_ROOF" : N === 2 && o.v.length === 4 ? "GABLE_ROOF" : N === o.v.length && N === 4 ? "HIP_ROOF" : "FREEFORM") + ".)"); contenido.push(el); cuenta.cubiertas++; conMaterial(o.material, el);
          cantidades(ke, el, [["A", "GrossArea", F.reduce((s, c) => s + areaP(c.pol) * Math.hypot(1, c.pend || 0), 0) / 1e6], ["V", "NetVolume", T.reduce((s, q) => s + volumenQ(q), 0)]]);
          if (K.length) { const m = ref("IFCWALL" + cab("|cierre", "Muro hasta la cubierta") + formaB(K.map(brep)) + "," + cad(o.id ? o.id + "-c" : null) + ")"); contenido.push(m); cantidades(ke + "|cierre", m, [["L", "Width", +o.cierre], ["V", "NetVolume", K.reduce((s, q) => s + volumenQ(q), 0)]]); }
        }
      });
      // retícula de ejes (IfcGrid): cada dirección, una familia (U, V, W); hacen falta dos
      const fam = []; for (const o of lineasEje) { const g = angEje(o), f = fam.find(x => mismaDir(x.g, g)); if (f) f.l.push(o); else fam.push({g, l: [o]}); }
      if (fam.length > 1) {
        const F = fam.slice(0, 3).map(f => f.l.map(o => { const pl = ref("IFCPOLYLINE((" + pt2(o.a) + "," + pt2(o.b) + "))"); cuenta.ejes++; return {pl, ax: ref("IFCGRIDAXIS(" + cad(String(o.n || "")) + "," + pl + ",.T.)")}; }));
        const gs = ref("IFCGEOMETRICCURVESET((" + F.flat().map(x => x.pl).join(",") + "))"), sh = ref("IFCPRODUCTDEFINITIONSHAPE($,$,(" + ref("IFCSHAPEREPRESENTATION(" + ref("IFCGEOMETRICREPRESENTATIONSUBCONTEXT('FootPrint','Model',*,*,*,*," + ctx + ",$,.MODEL_VIEW.,$)") + ",'FootPrint','GeometricCurveSet',(" + gs + "))") + "))");
        contenido.push(ref("IFCGRID('" + guid(raiz + "|" + kc + "|ejes") + "'," + OH + ",'Ejes de estructura',$,$," + situa(lpP, 0) + "," + sh + "," + [0, 1, 2].map(i => F[i] ? "(" + F[i].map(x => x.ax).join(",") + ")" : "$").join(",") + ")"));
      }

      espacios.forEach((o, i) => {
        const ks = "esp|" + (o.id || i), pts = ccw(limpia(poliAprox(o.t === "rect" ? rectAPoli(o) : o)));
        if (pts.length < 3) return;
        const alt = +o.alt || altC, num_ = String(o.numero || i + 1);
        const esp = ref("IFCSPACE('" + guid(raiz + "|" + ks) + "'," + OH + "," + cad(num_) + ",$,$," + situa(lpP, 0) + "," + forma(extr(pts, alt)) + "," + cad(o.espacio) + ",.ELEMENT.,.INTERNAL.,$)");
        recintos.push(esp); cuenta.espacios++;
        const A = (typeof areaNeta === "function" ? areaNeta(o) : areaP(pts)) / 1e6;
        cantidades(ks, esp, [["L", "Height", alt], ["A", "GrossFloorArea", areaP(pts) / 1e6], ["A", "NetFloorArea", A], ["V", "GrossVolume", areaP(pts) * alt / 1e9]]);
      });

      if (contenido.length) rel("IFCRELCONTAINEDINSPATIALSTRUCTURE", "(" + contenido.join(",") + ")," + planta, kc + "|cont");
      if (recintos.length) rel("IFCRELAGGREGATES", planta + ",(" + recintos.join(",") + ")", kc + "|esp");
    }
    if (!plantas.length && !terrenos.length) return null;
    if (terrenos.length) L[iSite] = L[iSite].replace("," + lpSite + ",$,$,", "," + lpSite + "," + formaB(terrenos, "SurfaceModel") + ",$,");
    if (plantas.length) rel("IFCRELAGGREGATES", edificio + ",(" + plantas.join(",") + ")", "agr-edificio");
    const matRef = new Map(), matDe = n => { if (!matRef.has(n)) matRef.set(n, ref("IFCMATERIAL(" + cad(n) + ")")); return matRef.get(n); };
    for (const [m, els] of materiales) rel("IFCRELASSOCIATESMATERIAL", "(" + els.join(",") + ")," + matDe(m), "mat|" + m);
    for (const [k, j] of juegos) {
      const capas = j.cps.map(c => ref("IFCMATERIALLAYER(" + matDe(typeof material === "function" ? material(c.m).n : c.m) + "," + num(c.e) + ",$)"));
      const set = ref("IFCMATERIALLAYERSET((" + capas.join(",") + ")," + cad(j.nombre ? String(j.nombre).replace(/^BIM /, "") : "Muro " + Math.round(j.cps.reduce((x, c) => x + c.e, 0)) + " mm") + ")");
      rel("IFCRELASSOCIATESMATERIAL", "(" + j.els.join(",") + ")," + set, "juego|" + k);
    }

    const fecha = new Date(ahora * 1000).toISOString().slice(0, 19);
    const cab = ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]'),'2;1');",
      "FILE_NAME(" + cad(nombre + ".ifc") + ",'" + fecha + "',(" + cad(op.autor || "Enrique Rojo") + "),('arrova'),'arrova-dibujo','App de dibujo arrova','');",
      "FILE_SCHEMA(('IFC2X3'));", "ENDSEC;", "DATA;"];
    const texto = cab.concat(L.map((l, i) => "#" + (i + 1) + "=" + l + ";"), ["ENDSEC;", "END-ISO-10303-21;"]).join("\n") + "\n";
    return {texto, cuenta};
  }
  return {exportar, guid};
})();
if (typeof window !== "undefined") window.IFC = IFC;
