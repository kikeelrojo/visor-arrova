// construir.js · junta el motor de la app (polygon-clipping, nucleo, muros, ops y la biblioteca) en motor.js, para probar las
// operaciones en Node (el servidor «dibujo-mcp» carga los mismos archivos de la rama main). Uso: node construir.js → motor.js
const fs = require("fs"), path = require("path"), D = path.join(__dirname, "..");
const bib = fs.readFileSync(path.join(D, "biblioteca.json"), "utf8");
const src = "// generado por construir.js: no editar a mano\nconst window = globalThis; const document = {getElementById: () => null}; const localStorage = {getItem: () => null, setItem() {}, removeItem() {}};\n" +
  ["lib2d.js", "nucleo.js", "materiales.js", "muros.js", "redibujo.js", "ops.js", "ifc.js", "dwg.js"].map(f => "// ---- " + f + "\n" + fs.readFileSync(path.join(D, f), "utf8").replace(/^"use strict";/m, "")).join("\n") +
  "\nBIB = " + bib.trim() + ";\nexport {Ops, MURO, IFC, RED, DWG, cajaObj, cuerpoMuro, atrib};\nexport function ponDoc(x) { D = x; }\n";
fs.writeFileSync(path.join(__dirname, "motor.js"), src);
console.log("motor.js", src.length, "bytes");
