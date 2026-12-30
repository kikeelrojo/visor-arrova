"use strict";
/* mezcla.js · mezcla a tres bandas de un dibujo: base (lo último común), mío y suyo. Por capas y objetos (por su id); un objeto
   dibujado se mezcla entero, nunca a medias. Si los dos han cambiado el mismo, queda el mío y se avisa. Sin interfaz: se prueba en Node. */
const Mezcla = (() => {
  const esObj = x => x !== null && typeof x === "object" && !Array.isArray(x);
  const claves = o => Object.keys(o).filter(k => k.charAt(0) !== "_" && o[k] !== undefined && !((o.t === "tabla" || typeof NOTAS !== "undefined" && NOTAS.includes(o.t) || typeof FORMAS !== "undefined" && FORMAS.includes(o.t)) && (k === "objetos" || k === "malla" || k === "lin")) && k !== "ejesV");
  function igual(a, b) {
    if (a === b) return true;
    if (Array.isArray(a)) { if (!Array.isArray(b) || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!igual(a[i], b[i])) return false; return true; }
    if (!esObj(a) || !esObj(b)) return false;
    const ka = claves(a); if (ka.length !== claves(b).length) return false;
    for (const k of ka) if (b[k] === undefined || !igual(a[k], b[k])) return false;
    return true;
  }
  const mapa = l => { if (!Array.isArray(l)) return null; const m = new Map(); for (const x of l) { if (!esObj(x) || x.id === undefined || x.id === null || m.has(x.id)) return null; m.set(x.id, x); } return m; };
  function orden(l1, l2, quedan) {                      // el orden de l1; lo que solo está en l2, detrás de su vecino
    const out = l1.filter(i => quedan.has(i)), esta = new Set(out); let prev = null;
    for (const i of l2) { if (!quedan.has(i)) continue; if (!esta.has(i)) { out.splice(prev === null ? 0 : out.indexOf(prev) + 1, 0, i); esta.add(i); } prev = i; }
    return out;
  }
  function tres(b, m, s, choques) {
    if (igual(m, s)) return m;
    if (igual(b, s)) return m;
    if (igual(b, m)) return s;
    const B = mapa(b === undefined ? [] : b), M = mapa(m), S = mapa(s);
    if (B && M && S) {
      const val = new Map();
      for (const id of new Set([...M.keys(), ...S.keys()])) {
        const eb = B.get(id), em = M.get(id), es = S.get(id);
        if (em === undefined) { if (eb === undefined) val.set(id, es); else if (!igual(eb, es)) { val.set(id, es); choques.push(id); } }
        else if (es === undefined) { if (eb === undefined) val.set(id, em); else if (!igual(eb, em)) { val.set(id, em); choques.push(id); } }
        else val.set(id, tres(eb, em, es, choques));
      }
      const ib = [...B.keys()], im = [...M.keys()], is = [...S.keys()], com = im.filter(i => B.has(i)), quedan = new Set(val.keys());
      const mioOrden = !igual(ib.filter(i => M.has(i)), com);
      return (mioOrden ? orden(im, is, quedan) : orden(is, im, quedan)).map(i => val.get(i));
    }
    const dibujado = x => x && x.t && x.t !== "grupo";
    if (esObj(m) && esObj(s) && !dibujado(m) && !dibujado(s)) {
      const bb = esObj(b) ? b : {}, out = {};
      for (const k of new Set([...Object.keys(m), ...Object.keys(s)])) { const v = tres(bb[k], m[k], s[k], choques); if (v !== undefined) out[k] = v; }
      return out;
    }
    choques.push((m && m.id) || (s && s.id) || ""); return m === undefined ? s : m;
  }
  /* documentos enteros: devuelve {doc, choques}. La visibilidad de las capas es de cada uno: se queda la mía */
  function doc(b, m, s) {
    const choques = [], sinVis = d => Object.assign({}, d, {capas: (d.capas || []).map(c => { const x = Object.assign({}, c); delete x.vis; return x; })});
    const r = JSON.parse(JSON.stringify(tres(sinVis(b), sinVis(m), sinVis(s), choques)));
    const vis = new Map((s.capas || []).concat(m.capas || []).map(c => [c.id, c.vis]));
    for (const c of r.capas || []) if (vis.get(c.id) !== undefined) c.vis = vis.get(c.id);
    return {doc: r, choques: [...new Set(choques)]};
  }
  /* capas de diseño (c:id) y de hoja (h:id) distintas entre a y b */
  function capas(a, b) {
    const out = [];
    for (const [pre, k] of [["c:", "capas"], ["h:", "hojas"]]) {
      const A = new Map((a[k] || []).map(x => [x.id, x])), Bm = new Map((b[k] || []).map(x => [x.id, x])), q = x => { const y = Object.assign({}, x); if (k === "capas") delete y.vis; return y; };
      for (const [id, x] of Bm) { const y = A.get(id); if (!y) out.push({clave: pre + id, nombre: x.n, nueva: true}); else if (!igual(q(y), q(x))) out.push({clave: pre + id, nombre: x.n}); }
      for (const [id, x] of A) if (!Bm.has(id)) out.push({clave: pre + id, nombre: x.n, borrada: true});
    }
    return out;
  }
  const RESTO = {clases: "Classes", clasesBorradas: "Classes", simbolos: "Symbols", imagenes: "Underlays", nombre: "Project name", recursos: "Resources"};
  function resto(a, b) {
    const out = new Set();
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (k !== "capas" && k !== "hojas" && k.charAt(0) !== "_" && !igual(a[k], b[k])) out.add(RESTO[k] || "Settings");
    for (const k of ["capas", "hojas"]) { const A = (a[k] || []).map(x => x.id), B = (b[k] || []).map(x => x.id); if (!igual(A.filter(i => B.includes(i)), B.filter(i => A.includes(i)))) out.add("Layer order"); }
    return [...out];
  }
  return {doc, igual, capas, resto};
})();
if (typeof module !== "undefined") module.exports = Mezcla;
