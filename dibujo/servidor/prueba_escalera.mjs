// Comprueba que la escalera sale igual en la app (muros.js) y en el paso a Vectorworks (vw/a_vwx.py). node servidor/construir.js && node servidor/prueba_escalera.mjs
import fs from "fs"; import os from "os"; import path from "path"; import {execFileSync} from "child_process"; import {fileURLToPath} from "url";
const aqui = path.dirname(fileURLToPath(import.meta.url)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "esc"));
fs.writeFileSync(path.join(tmp, "m.mjs"), fs.readFileSync(path.join(aqui, "motor.js"), "utf8") + "\nexport {expandeEscalera, prismasEsc};");
const {expandeEscalera, prismasEsc} = await import(path.join(tmp, "m.mjs")), casos = [];
for (const [tramos, giros] of [[[16], []], [[3, 12], [1]], [[6, 12], [-1]], [[8, 8], [2]], [[7, 8], [-2]], [[5, 3, 6], [1, 1]], [[4, 4, 4], [0, -1]], [[1, 14], [1]]])
  for (const caso of ["arranque", "superpuesta", "llegada"]) for (const alin of ["centro", "izq", "der"]) for (const sobre of ["contorno", "peldanos", "nada"]) for (const losa of [150, 220]) for (const ang of [0, -95.1])
    casos.push({p: [1200.5, -340], ang, ancho: 965, huella: 270, tramos, giros, ojo: 100, alin, h: 3043, losa, caso, corte: 1500, sobre});
fs.writeFileSync(path.join(tmp, "c.json"), JSON.stringify(casos));
fs.writeFileSync(path.join(tmp, "vs.py"), ""); fs.writeFileSync(path.join(tmp, "x.py"), "import sys, json\nsys.path[:0] = [" + JSON.stringify(tmp) + ", " + JSON.stringify(path.join(aqui, "../vw")) + "]\nsys.dont_write_bytecode = True\nimport a_vwx as a\nprint(json.dumps([[a.escalera_lineas(o, 100), a.escalera_prismas(o)] for o in json.load(open(sys.argv[1]))]))\n");
const py = JSON.parse(execFileSync("python3", [path.join(tmp, "x.py"), path.join(tmp, "c.json")], {maxBuffer: 1e9})); let mal = 0;
const cerca = (a, b) => typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.01 : Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => cerca(x, b[i])) : a && typeof a === "object" ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => cerca(a[k], b[k])) : a === b;
casos.forEach((o, i) => { if (!cerca(expandeEscalera(o, 100), py[i][0]) || !cerca(prismasEsc(o), py[i][1])) { if (mal++ < 3) console.log("distinta:", JSON.stringify(o)); } });
console.log(casos.length + " escaleras, " + mal + " distintas"); fs.rmSync(tmp, {recursive: true}); process.exit(mal ? 1 : 0);
