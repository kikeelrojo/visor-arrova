// Servidor MCP de la app de dibujo arrova (función «dibujo-mcp» de Supabase).
// Claude lee, comprueba, ve y cambia los dibujos con la misma lista de operaciones que usa la app (ops.js, en motor.js).
// Dirección: https://<proyecto>.supabase.co/functions/v1/dibujo-mcp/<clave>   (la clave: config_privada «mcp_dibujo»)
// El motor es el mismo código que usa la app: se carga del repositorio (rama main) al arrancar y cada 15 min
const FUENTE = "https://raw.githubusercontent.com/kikeelrojo/visor-arrova/main/dibujo/";
let Ops: any = null, IFCm: any = null, cargado = 0;
async function motor() {
  if (Ops && Date.now() - cargado < 15 * 60e3) return Ops;
  try {
    const t = await Promise.all(["lib2d.js", "nucleo.js", "materiales.js", "muros.js", "redibujo.js", "ops.js", "ifc.js", "biblioteca.json"].map(async f => { const r = await fetch(FUENTE + f + "?t=" + Date.now()); if (!r.ok) throw new Error(f + " " + r.status); return r.text(); }));
    const src = "const window = globalThis; const document = {getElementById: () => null}; const localStorage = {getItem: () => null, setItem() {}, removeItem() {}};\n" + t.slice(0, 7).map(x => x.replace(/^"use strict";/m, "")).join("\n;\n") + "\n;BIB = " + t[7].trim() + ";\nreturn {Ops, IFC};";
    const m = new Function(src)(); Ops = m.Ops; IFCm = m.IFC; cargado = Date.now();
  } catch (e) { console.error("motor", e); if (!Ops) throw new Error("could not load the drawing engine: " + (e as Error).message); }
  return Ops;
}
async function ifcDe(doc: any, nombre: string, id?: string) {
  await motor();
  const r = IFCm.exportar(sinImagenes(doc), { nombre, id });
  if (!r) throw new Error("the drawing has no walls or spaces: there is nothing for an IFC");
  return r;
}
const nombreArchivo = (n: string) => (n || "dibujo").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "dibujo";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const SERVICIO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// la clave de la dirección está en la tabla privada config_privada («mcp_dibujo»): solo la lee el servidor
let CLAVE = Deno.env.get("MCP_CLAVE") || "";
async function clave() { if (CLAVE) return CLAVE; try { const l = await sb("/rest/v1/config_privada?select=valor&clave=eq.mcp_dibujo"); CLAVE = (l[0] || {}).valor || ""; } catch (e) { console.error(e); } return CLAVE; }
const AUTOR_CLAUDE = Deno.env.get("MCP_AUTOR") || "a27b8071-efc5-49ef-97af-71e937f90927";   // usuario «Claude» del visor
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Expose-Headers": "Mcp-Session-Id" };

async function sb(ruta: string, metodo = "GET", cuerpo?: unknown) {
  const r = await fetch(URL_SB + ruta, { method: metodo, headers: { apikey: SERVICIO, Authorization: "Bearer " + SERVICIO, "Content-Type": "application/json", Prefer: "return=representation" }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const t = await r.text();
  if (!r.ok) throw new Error("base de datos " + r.status + ": " + t.slice(0, 300));
  return t ? JSON.parse(t) : null;
}
async function leeDibujo(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id || "")) {
    const l = await sb("/rest/v1/dibujos?select=id,nombre&borrado=eq.false&nombre=ilike." + encodeURIComponent(id) + "&order=actualizado.desc&limit=1");
    if (!l.length) throw new Error("drawing «" + id + "» not found (use list_drawings)");
    id = l[0].id;
  }
  const l = await sb("/rest/v1/dibujos?select=id,nombre,version,doc,actualizado,vwx_ruta,vwx_hecho&borrado=eq.false&id=eq." + id);
  if (!l.length) throw new Error("drawing " + id + " not found");
  return l[0];
}
const sinImagenes = (doc: any) => JSON.parse(JSON.stringify(doc, (k, v) => k === "imagenes" ? undefined : v));
const reponeImagenes = (nuevo: any, viejo: any) => { if (viejo && viejo.imagenes) nuevo.imagenes = viejo.imagenes; return nuevo; };

/* ---- imagen PNG del SVG (resvg); si no se puede, se devuelve el SVG como texto */
let resvg: any = null, fuentes: Uint8Array[] = [];
async function aPng(svg: string): Promise<Uint8Array | null> {
  try {
    if (!resvg) {
      const m = await import("npm:@resvg/resvg-wasm@2.6.2");
      await m.initWasm(fetch("https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm"));
      for (const u of ["https://unpkg.com/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf", "https://unpkg.com/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans-Bold.ttf"]) { try { const r = await fetch(u); if (r.ok) fuentes.push(new Uint8Array(await r.arrayBuffer())); } catch (_) { /* */ } }
      resvg = m;
    }
    const r = new resvg.Resvg(svg.replaceAll("Helvetica, Arial, sans-serif", "DejaVu Sans"), { font: { fontBuffers: fuentes, defaultFontFamily: "DejaVu Sans", loadSystemFonts: false }, background: "white" });
    return r.render().asPng();
  } catch (e) { console.error("png", e); return null; }
}
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

/* ---- herramientas */
const OBJETOS = `Objects (all in mm; design layers in model mm, sheets and annotations in paper mm): linea {a,b} · polilinea {v:[[x,y] | [x,y,"arco",r] | [x,y,"bezier"] | [x,y,"cubica"]], cerrada, huecos?} · rect {a,b,giro?} · circulo {c,r} · arco {c,r,ini,barrido} · texto {p,txt,pt,negrita?,alin:"izq"|"centro"|"der",giro?} · cota {a,b,d,orient?:"h"|"v"|"a",pt:6,clase:"Dimension"} · cadena {pts,d} · grupo {objetos} · simbolo {nombre,p,giro?,escala?} · muro {a,b,e,alin:"centro"|"izq"|"der",alt?,aberturas:[{tipo:"puerta"|"ventana"|"hueco",pos,ancho,alto,antepecho,bisagra:"a"|"b",abre:1|-1,hojas:1|2}]}.
Common fields: id, clase (class: l-0.05 default, l-0.13/l-0.18 to highlight, l-dotted, l-dashed, Dimension…), lw, linea, pluma [r,g,b], relleno {trama:"<hatch name>"} | {color:[r,g,b]} | null, espacio (space name on closed shapes), estudio (study only), bloq (locked: never touch).
Enrique's rules: texts and dimensions go as viewport annotations, never on design layers; dimensions are real cota objects of class Dimension at 6 pt; black and white; line weights from the ISO series (0.05 default, 0.13/0.18 to highlight); never move, change or delete what Enrique drew unless he asks.`;
const HERR = [
  { name: "list_drawings", description: "List the drawings of the arrova drawing app (name, id, version, last change).", inputSchema: { type: "object", properties: {} } },
  { name: "describe_drawing", description: "Readable summary of a drawing: layers (scale, elevation, wall height, contents, extent), walls with their doors and windows, spaces with net areas, sheets and viewports, classes, number of checks.", inputSchema: { type: "object", properties: { drawing: { type: "string", description: "Drawing id or name" } }, required: ["drawing"] } },
  { name: "get_drawing", description: "The drawing as JSON (format arrova-dibujo, mm), optionally only one design layer or some objects. Images are left out.", inputSchema: { type: "object", properties: { drawing: { type: "string" }, layer: { type: "string", description: "Only this design layer (name or id)" }, ids: { type: "array", items: { type: "string" }, description: "Only these objects" } }, required: ["drawing"] } },
  { name: "view_drawing", description: "Picture (PNG) of a design layer (others in grey behind) or of a sheet layer, as it prints. Use it to check your work.", inputSchema: { type: "object", properties: { drawing: { type: "string" }, layer: { type: "string" }, sheet: { type: "string" }, width: { type: "number", description: "Pixels (default 1600)" }, box: { type: "array", description: "[[x0,y0],[x1,y1]] mm: zoom to this area of the layer" }, only: { type: "boolean", description: "Only that layer" } }, required: ["drawing"] } },
  { name: "check_drawing", description: "Errors and warnings: door swings blocked, narrow doors or passages, walls that do not reach, openings outside walls, overlaps, texts or dimensions on design layers, dimension text size, line weights outside the ISO series, duplicated objects, objects or viewports off the paper, the same plan not in the same place on every sheet… (rough guides, not the building code).", inputSchema: { type: "object", properties: { drawing: { type: "string" } }, required: ["drawing"] } },
  { name: "apply_operations", description: "Change the drawing with a list of operations, applied all together or not at all (call operations_help for the list). Locked objects can never be changed. The app shows the changes at once, also if Enrique is drawing (they merge with his unsaved work). Returns the new version, the ids created and the checks.", inputSchema: { type: "object", properties: { drawing: { type: "string" }, operations: { type: "array", items: { type: "object" }, description: "[{op: \"add_wall\", layer: \"…\", a: [0,0], b: [5000,0], thickness: 300}, …]" }, note: { type: "string", description: "What this change is (kept in the log)" } }, required: ["drawing", "operations"] } },
  { name: "operations_help", description: "The operations for apply_operations and the object fields.", inputSchema: { type: "object", properties: {} } },
  { name: "underlay_segments", description: "Lines, arcs and texts of an underlay layer (DXF or PDF imported as vectors), to redraw on top: walls, axes… Filter by area.", inputSchema: { type: "object", properties: { drawing: { type: "string" }, layer: { type: "string", description: "Underlay layer (default: all underlay layers)" }, box: { type: "array", description: "[[x0,y0],[x1,y1]] mm" }, max: { type: "number" } }, required: ["drawing"] } },
  { name: "create_drawing", description: "Create a new empty drawing (one design layer «1.50 planos generales» at 1:50).", inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "export_to_vectorworks", description: "Ask Claude's Vectorworks on Enrique's Mac to build the .vwx (walls, doors, windows and spaces become real Vectorworks objects) and, if there are walls or spaces, the .ifc next to it (one storey per design layer with BIM, any number of storeys). They appear in Claude › Vworks › dibujo › salida.", inputSchema: { type: "object", properties: { drawing: { type: "string" } }, required: ["drawing"] } },
  { name: "export_ifc", description: "IFC 2x3 (Coordination View 2.0) of the drawing, written directly from the app data (no Vectorworks needed): one storey per design layer with walls or spaces (name and elevation of the layer, any number of storeys), walls with their joins, openings, doors, windows, spaces, material when the wall has one, and base quantities for measurements. Returns the counts and a download link.", inputSchema: { type: "object", properties: { drawing: { type: "string" } }, required: ["drawing"] } },
];
const texto = (t: string) => ({ content: [{ type: "text", text: t }] });
async function llama(nombre: string, a: any) {
  const Ops = await motor();
  switch (nombre) {
    case "list_drawings": {
      const l = await sb("/rest/v1/dibujos?select=id,nombre,version,actualizado,vwx_ruta&borrado=eq.false&order=actualizado.desc&limit=100");
      return texto(l.map((d: any) => d.nombre + " · id " + d.id + " · v" + d.version + " · " + d.actualizado + (d.vwx_ruta ? " · .vwx " + d.vwx_ruta : "")).join("\n") || "No drawings.");
    }
    case "describe_drawing": { const d = await leeDibujo(a.drawing); return texto("id " + d.id + " · version " + d.version + "\n" + Ops.describir(d.doc)); }
    case "get_drawing": {
      const d = await leeDibujo(a.drawing); let doc = sinImagenes(d.doc);
      if (a.ids && a.ids.length) { const out: any[] = []; for (const id of a.ids) { const x = Ops.busca(doc, id); if (x) out.push(x.o); } return texto(JSON.stringify({ version: d.version, objetos: out })); }
      if (a.layer) { const c = (doc.capas || []).find((c: any) => c.id === a.layer || c.n === a.layer); if (!c) throw new Error("layer not found"); return texto(JSON.stringify({ version: d.version, capa: c, clases: doc.clases })); }
      return texto(JSON.stringify({ version: d.version, doc }));
    }
    case "view_drawing": {
      const d = await leeDibujo(a.drawing), svg = Ops.svg(d.doc, { layer: a.layer, sheet: a.sheet, width: a.width, box: a.box, only: a.only });
      const png = await aPng(svg);
      if (png) return { content: [{ type: "image", data: b64(png), mimeType: "image/png" }, { type: "text", text: "Version " + d.version + (a.sheet ? " · sheet " + a.sheet : a.layer ? " · layer " + a.layer : "") }] };
      return texto("(PNG not available: SVG follows)\n" + svg);
    }
    case "check_drawing": {
      const d = await leeDibujo(a.drawing), p = Ops.comprobar(d.doc);
      return texto(p.length ? p.map((x: any) => (x.nivel === "error" ? "ERROR " : "warning ") + x.txt + " · " + (x.capa ? "layer " + x.capa : "sheet " + x.hoja) + " · ids " + (x.ids || []).join(", ") + (x.p ? " · at " + x.p.map(Math.round) : "")).join("\n") : "Nothing to review.");
    }
    case "apply_operations": {
      if (!Array.isArray(a.operations) || !a.operations.length) throw new Error("operations must be a non-empty list");
      for (let intento = 0; intento < 4; intento++) {
        const d = await leeDibujo(a.drawing);
        const r = Ops.aplicar(sinImagenes(d.doc), a.operations);       // lanza el error si alguna operación no vale: no se guarda nada
        const nuevo = reponeImagenes(r.doc, d.doc);
        const g = await sb("/rest/v1/rpc/dib_guardar_ops", "POST", { p_id: d.id, p_doc: nuevo, p_version: d.version, p_ops: a.operations, p_autor: AUTOR_CLAUDE, p_nombre: null, p_nota: a.note || null });
        if (g && g.conflicto) continue;                                       // alguien guardó entre medias: se vuelve a aplicar sobre lo último
        const p = Ops.comprobar(nuevo);
        return texto(JSON.stringify({ version: g.version, results: r.resultados, warnings: r.avisos, checks: p.slice(0, 30).map((x: any) => x.nivel + ": " + x.txt + " (" + (x.ids || []).join(", ") + ")"), checks_total: p.length }));
      }
      throw new Error("the drawing kept changing while saving; try again");
    }
    case "operations_help": return texto("Operations (apply_operations → operations: [{op: \"…\", …}]):\n" + Object.entries(Ops.LISTA_OPS).map(([k, v]) => "· " + k + ": " + v).join("\n") + "\n\n" + OBJETOS);
    case "underlay_segments": { const d = await leeDibujo(a.drawing); return texto(JSON.stringify(Ops.segmentosFondo(d.doc, { layer: a.layer, box: a.box, max: a.max }))); }
    case "create_drawing": {
      const doc = { formato: "arrova-dibujo", version: 1, nombre: a.name || "Untitled", plantilla: "arrova-2025", papel: [841, 594], capas: [{ id: crypto.randomUUID().slice(0, 12), n: "1.50 planos generales", escala: 50, vis: 0, objetos: [] }], hojas: [], clases: {} };
      const g = await sb("/rest/v1/rpc/dib_guardar_ops", "POST", { p_id: null, p_doc: doc, p_version: 0, p_ops: [], p_autor: AUTOR_CLAUDE, p_nombre: doc.nombre, p_nota: "nuevo" });
      return texto(JSON.stringify(g));
    }
    case "export_ifc": {
      const d = await leeDibujo(a.drawing), r = await ifcDe(d.doc, d.nombre, d.id);
      const c = r.cuenta;
      return texto("IFC of «" + d.nombre + "» v" + d.version + ": " + c.plantas + " storeys, " + c.muros + " walls, " + c.puertas + " doors, " + c.ventanas + " windows, " + c.huecos + " openings, " + c.espacios + " spaces (" + Math.round(r.texto.length / 1024) + " KB).\nDownload: " + URL_SB + "/functions/v1/dibujo-mcp/" + (await clave()) + "/ifc/" + d.id);
    }
    case "export_to_vectorworks": {
      const d = await leeDibujo(a.drawing);
      await sb("/rest/v1/dibujos?id=eq." + d.id, "PATCH", { vwx_pedido: new Date().toISOString(), vwx_hecho: null, vwx_error: null });
      return texto("Asked: Claude's Vectorworks on the Mac converts «" + d.nombre + "» v" + d.version + " to .vwx (and .ifc if it has walls or spaces) when the Mac is awake. The path will show in list_drawings.");
    }
  }
  throw new Error("unknown tool " + nombre);
}

/* ---- protocolo MCP (HTTP: JSON-RPC por POST, respuestas JSON) */
async function rpc(m: any) {
  const id = m.id;
  if (m.method === "initialize") return { jsonrpc: "2.0", id, result: { protocolVersion: (m.params && m.params.protocolVersion) || "2025-03-26", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "arrova-dibujo", version: "1.0" }, instructions: "Enrique's drawing app (arrova): 2D drawings in mm that pass one to one to Vectorworks. Start with list_drawings and describe_drawing; check what you do with view_drawing and check_drawing. Change drawings only with apply_operations (operations_help lists them). Never touch locked objects or what Enrique drew unless he asks. Walls, doors, windows and spaces become real Vectorworks objects (BIM, IFC)." } };
  if (m.method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (m.method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: HERR } };
  if (m.method === "tools/call") {
    try { return { jsonrpc: "2.0", id, result: await llama(m.params.name, m.params.arguments || {}) }; }
    catch (e) { return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Error: " + ((e as Error).message || e) }], isError: true } }; }
  }
  if (m.method === "resources/list") return { jsonrpc: "2.0", id, result: { resources: [] } };
  if (m.method === "prompts/list") return { jsonrpc: "2.0", id, result: { prompts: [] } };
  if (id === undefined) return null;                                         // notificación
  return { jsonrpc: "2.0", id, error: { code: -32601, message: "method not found" } };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const u = new URL(req.url), partes = u.pathname.split("/").filter(Boolean), i = partes.indexOf("dibujo-mcp");
  const resto = i >= 0 ? partes.slice(i + 1) : partes.slice(-1);
  try {
    // POST …/dibujo-mcp/ifc  {doc, nombre}: el IFC de ese JSON, para la app y para el paso a Vectorworks (con la sesión del usuario)
    if (resto.length === 1 && resto[0] === "ifc") {
      if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: CORS });
      const auth = req.headers.get("Authorization") || "";
      const us = await fetch(URL_SB + "/auth/v1/user", { headers: { apikey: SERVICIO, Authorization: auth } });
      if (!auth || !us.ok) return new Response("sign in first", { status: 401, headers: CORS });
      const b = await req.json();
      const r = await ifcDe(b.doc, b.nombre || (b.doc && b.doc.nombre) || "dibujo", b.id);
      return new Response(r.texto, { headers: { ...CORS, "Content-Type": "application/x-step; charset=utf-8", "X-Ifc-Cuenta": JSON.stringify(r.cuenta), "Access-Control-Expose-Headers": "X-Ifc-Cuenta", "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(nombreArchivo(b.nombre || (b.doc && b.doc.nombre)) + ".ifc") } });
    }
    const ck = await clave();
    if (!ck || resto[0] !== ck && u.searchParams.get("k") !== ck) return new Response("not found", { status: 404, headers: CORS });
    // GET …/dibujo-mcp/<clave>/ifc/<id>: descarga del IFC (el enlace que da export_ifc)
    if (resto[1] === "ifc" && resto[2]) {
      const d = await leeDibujo(decodeURIComponent(resto[2])), r = await ifcDe(d.doc, d.nombre, d.id);
      return new Response(r.texto, { headers: { ...CORS, "Content-Type": "application/x-step; charset=utf-8", "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(nombreArchivo(d.nombre) + " v" + d.version + ".ifc") } });
    }
  } catch (e) { return new Response("error: " + ((e as Error).message || e), { status: 400, headers: CORS }); }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: CORS });
  let cuerpo: any; try { cuerpo = await req.json(); } catch (_) { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, { status: 400, headers: CORS }); }
  const lote = Array.isArray(cuerpo), res = (await Promise.all((lote ? cuerpo : [cuerpo]).map(rpc))).filter(Boolean);
  if (!res.length) return new Response(null, { status: 202, headers: CORS });
  return Response.json(lote ? res : res[0], { headers: CORS });
});
