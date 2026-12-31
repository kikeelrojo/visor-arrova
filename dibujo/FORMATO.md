# Formato «arrova-dibujo» (v1)

Archivo de la app de dibujo (versión ligera de Vectorworks). Es un JSON que copia la estructura de un archivo de Vectorworks,
para que el paso a .vwx sea uno a uno y el dibujo se vea igual en la web, en el PDF de la web y en Vectorworks.

Se guarda en Supabase (tabla `dibujos`, columna `doc`). El script del puente (`Vworks/dibujo/a_vwx.py`) lo convierte en .vwx.

## Principio: los recursos son los de Vectorworks, con su nombre

- Tipos de línea, tramas, clases y estilos de cota **no se reinventan**: se leen de la plantilla de Enrique en Vectorworks
  (orden `dib_biblioteca`) y se guardan en `recursos` con su nombre real.
- En la web se dibujan con esa definición exacta (guiones en mm de papel o de mundo, niveles de trama con su vector de repetición).
- Al pasar a .vwx el script **no crea** esos recursos: usa los de la plantilla por su nombre. Así una línea de puntos es
  la misma línea de puntos, a cualquier escala (que es justo lo que se rompe con DWG: LTSCALE / PSLTSCALE).

## Unidades

- Todo en **mm**. Capas de diseño en mm de modelo (mundo); capas de hoja y anotaciones de viewport en mm de papel.
- Grosores de línea en mm (0.05, 0.13, 0.18…), como la serie ISO de Vectorworks (internamente mils: 0.05 → 2).
- Ángulos en grados, antihorario, 0 = eje X.

## Estructura

```json
{
  "formato": "arrova-dibujo", "version": 1,
  "nombre": "Casa X", "plantilla": "arrova-2025",
  "recursos": {
    "lineas": { "<nombre>": { "guiones": [0.127, 0.762], "unidad": "pagina", "con_grosor": false } },
    "tramas": { "<nombre>": { "unidad": "pagina", "niveles": [
                  { "o": [0, 0], "rep": [1.2, 0], "paso": [0, 1.2], "guion": 1.0, "lw": 0.05 } ] } },
    "cotas":  { "<estilo>": { "texto_pt": 6, "trazo": "oblicuo", "unidades": "m" } }
  },
  "clases": {
    "l-0.05":   { "lw": 0.05, "linea": null,       "pluma": [0,0,0], "relleno": null },
    "l-dotted": { "lw": 0.07, "linea": "<tipo de línea de puntos>" },
    "Dimension": { "lw": 0.05 }
  },
  "capas": [
    { "id": "c1", "n": "1.50 planos generales", "escala": 50, "vis": true, "objetos": [ … ] }
  ],
  "hojas": [
    { "id": "h1", "n": "LO-F1", "titulo": "Plantas baja y primera", "papel": [841, 594],
      "viewports": [
        { "id": "v1", "n": "Planta baja", "escala": 50,
          "centro": [200, 300],                       // mm de papel: dónde cae el centro del recorte en la hoja
          "recorte": [[x,y], …],                      // mm de modelo (polígono); null = todo
          "capas": ["1.50 planos generales"],
          "clases": { "l-0.05": true, "3D-…": false, "f-muebles": "gris" },  // visibilidad de clases EN el viewport (VW la exige explícita)
          "anotaciones": [ … objetos en mm de papel, relativos al centro … ] }
      ],
      "objetos": [ … cajetín, leyendas, títulos (mm de papel) … ] }
  ]
}
```

## Objetos

Comunes: `id` (estable, para editar desde la web y desde Claude), `t` (tipo), `clase`.
Los atributos van **por clase** (como en VW); solo se escriben aquí si el objeto los cambia: `lw`, `linea`, `pluma`, `relleno`.

Clases del documento (Navigation › Classes: New / Edit / Duplicate / Delete): `D.clases[n] = {lw, linea, pluma, relleno, usa_graficos, editada}`; `editada: true` hace que `a_vwx.py` aplique esos atributos aunque la plantilla ya tenga la clase. `D.clasesBorradas`: clases de la biblioteca quitadas del documento (no se listan).

| t | campos |
|---|---|
| `linea` | `a: [x,y]`, `b: [x,y]` |
| `polilinea` | `v: [[x,y], [x,y,"arco",r], [x,y,"bezier"], [x,y,"cubica"], …]`, `cerrada` (vértices como en VW: esquina, arco con radio —0 = el mayor posible—, bézier —punto de control— y cúbico —la curva pasa por él—) |
| `rect` | `a`, `b` (esquinas opuestas), `giro` |
| `circulo` | `c`, `r` |
| `arco` | `c`, `r`, `ini`, `barrido` |
| `texto` | `p`, `txt`, `pt` (tamaño en puntos), `negrita`, `alin` ("izq"/"centro"/"der"), `giro` |
| `cota` | `a`, `b` (puntos medidos), `d` (separación de la línea de cota, con signo), `estilo` → objeto cota real de VW |
| `cadena` | `pts: [[x,y], …]`, `d`, `estilo` → cadena de cotas de VW |
| `grupo` | `objetos: […]` |
| `simbolo` | `def`, `p`, `giro`, `esc` |
| `muro` | `a`, `b` (línea de control), `e` (espesor), `alin` ("centro"/"izq"/"der": el cuerpo centrado, a la izquierda o a la derecha de a→b), `alt` (vacío = `altMuro` de la capa), `z0`, `aberturas` |

Las cotas, textos y referencias de un dibujo van como **anotaciones del viewport**, nunca en la capa de diseño
(regla de Enrique). Las cotas son siempre objetos cota de la clase `Dimension`.

## Ida y vuelta

- Web → .vwx: `a_vwx.py` abre la plantilla, crea capas/clases que falten (con los atributos de aquí), dibuja, crea hojas y
  viewports (duplicando el viewport modelo de la plantilla que toca por escala: `_vp_modelo_bajo` ≥ 1:75, `_vp_modelo` los demás;
  el nivel de detalle no se puede cambiar por script), pone las anotaciones y guarda.
- Los muros se ven en Vectorworks como en la app. A detalle bajo (1:100), una sola masa: los trasdosados y sus cámaras se tapan con un
  relleno blanco y solo queda el perímetro (objetos que solo se ven a detalle bajo). A detalle medio (1:50), con su trama y con la
  línea donde el tabique apoya en el muro. Esa línea la pone Vectorworks al unir los muros: funde las hojas de igual relleno y separa
  las de relleno distinto, así que en la plantilla la hoja de Ytong lleva tres tramas iguales a la vista: `arv-lig2` (medianeras y
  fachadas), `arv-lig2 carga` (muros de carga) y `arv-lig2 tabique`. Vale igual para los muros que se dibujen a mano en Vectorworks.
  Son las mismas familias que usa la app (`familia()` en materiales.js). Donde una medianera cambia de acabado, los tramos se tocan
  sin tapas. Las capas «BIM …» van debajo de las de dibujo, porque la app pinta primero los muros.
- Lo abierto (polilíneas, arcos) va sin relleno aunque su clase lo lleve, como en la app: si no, taparía lo de debajo.
- Comprobación: el puente exporta el PDF de cada hoja desde VW y se compara con el PDF de la web (grosores, guiones, tramas).

## Propiedades avanzadas del viewport (Advanced Properties)

`viewport.avanzado` (opcional; ausente = todo 1): `{grosor, tipo, trama, texto}` = Line Weight Scale, Line Type Scale, Hatch Line Scale y Text Scale de Vectorworks. Multiplican, solo dentro de ese viewport, los grosores, la longitud de guiones y huecos, la separación de las tramas en unidades de papel y el tamaño del texto. Las capas de diseño no cambian.

## Novedades (dic 2026)

- `polilinea.huecos`: lista de anillos (mismo formato que `v`) que son agujeros (Clip Surface). En .vwx: `AddHole`.
- `espacio` en objetos cerrados: nombre de estancia; alimenta el cuadro de superficies.
- `tabla` (cuadro de superficies vivo): `{p, titulo, pt, capas?}`; al guardar se congela en `objetos` y en .vwx va como grupo.
- `D.simbolos[nombre] = {objetos, pagina}` (objetos alrededor del punto de inserción 0,0; `pagina`: tamaño en mm de papel). Instancia `simbolo`: `{nombre, p, giro?, escala?, espejo?}`. En .vwx, los de página se crean a la escala de la capa donde se usan.
- `imagen` (plano de fondo): `{img, p (esquina inferior izquierda), w, h, opacidad}`; los datos en `D.imagenes[img]` (dataURL). No sale en el PDF vectorial.
- Importar .vwx: `vw/de_vwx.py` (lo lanza `dib_cola.py` sobre una copia del archivo).

## BIM: muros, puertas, ventanas y espacios (dic 2026)

- `muro`: ver la tabla. Las uniones no se guardan: se calculan al dibujar (L a inglete, T hasta la cara del otro, nudos de 3+);
  el contorno se dibuja una vez por clase y relleno, así que no hay líneas entre muros de la misma clase.
- `muro.aberturas[]`: `{id, tipo: "puerta" | "ventana" | "hueco", pos (mm desde a hasta el centro), ancho, alto, antepecho (ventana),
  bisagra: "a" | "b" (jamba con las bisagras), abre: 1 | -1 (hacia la izquierda o la derecha de a→b), hojas: 1 | 2, mov}`.
- `mov` (puertas; vacío = batiente, en la app «Configuration» con los nombres de Vectorworks): `vaiven` (Double Acting), `corredera`
  (Barn: por delante del muro), `empotrada` (Pocket: con su cajón de 70 mm descontado del muro), `solapada` (Sliding: hojas en dos carriles,
  `hojas` 2-4) y `plegable` (Folding). En las que corren o pliegan, `bisagra` es el lado donde se recogen y `abre` la cara por la que van.
  Se dibujan con `simbolosAbertura`: la hoja recogida a línea fina y su recorrido a trazos; `puertaDibujada` lee ese mismo dibujo al pasar a
  muros o redibujar (el cajón de las empotradas, en `cajones` de redibujo.js). En `operation` (ops.js): swing, double_acting, barn, pocket,
  sliding, folding. En .vwx, objeto Door con `Config` (Swing Simple/Bi-part, Barn, Pocket, Slider, Bi-fold); el vaivén va como batiente y el
  otro barrido, dibujado: el «Double Acting» de VW es otra cosa.
- `escalera` (muros.js): `{p (arranque), ang, ancho, huella, tramos: [peldaños de cada tramo], giros: [entre tramos: 1 izq, -1 der, 0 recto,
  ±2 vuelta], ojo, alin, h (lo que sube), losa, caso, corte (altura del plano de corte, 1500), sobre, z0?}`. Contrahuellas = peldaños +
  descansos + 1. `caso`: `arranque` (se ve hasta el corte; lo de encima según `sobre`: contorno | peldanos | nada, en l-dashed),
  `superpuesta` (corte de esquina a esquina de un peldaño y, desde ahí, la que llega de abajo) y `llegada` (entera; solo dibujo, sin cuerpo:
  el cuerpo es el de la planta donde arranca). El grafismo es el de las plantas 1_100 de Lodosa. Operaciones: add_stair, update_stair,
  stair_to_floor_above. En 3D e IFC (IfcStair), prismas de `prismasEsc`; en .vwx, símbolo híbrido con IfcStair en la capa BIM. Las cuentas
  están también en a_vwx.py: si se toca una, `node servidor/construir.js && node servidor/prueba_escalera.mjs` (tienen que dar lo mismo).
- `eje` (Grid Line; clase `l-eje`): `{a, b, n (rótulo), globo: "ini" | "fin" | "ambos" | "no", diam?}`. El globo va a tamaño de papel (7 mm, 6 pt) a
  continuación del extremo. `rotuloEje` sigue la serie de los paralelos; `reticula` hace la retícula entera (op `add_grid`). En las secciones
  salen solos los perpendiculares al corte, por encima del recorte (`ejesDeVP`; `viewport.ejes: false` los quita). IFC: IfcGrid (dos o más
  direcciones). En .vwx, Grid Line de Vectorworks (`GridAxis`, estilo «arrova eje»); en las secciones, dibujados (`viewport.ejesV`).
- Estructura: `extrusion` con `bim: "pilar" | "viga" | "forjado"` (y `sec`: `"circ"` o `"HEB 200"` en pilares). Medidas, siempre leídas del contorno
  (`medidasEst`). Pilar: clase l-0.13; viga: l-dashed, con la cara superior a la altura de muro de la capa; forjado: cara superior a la cota de la capa,
  huecos en `huecos`. Ops: add_columns, add_beam, add_slab. IFC: IfcColumn, IfcBeam, IfcSlab. En .vwx, a la capa BIM: Slab de Vectorworks (el espesor lo
  coge del estilo «Forjado N mm») y símbolos híbridos para pilares y vigas.
- Notas a tamaño de papel (nucleo.js, `expandeNota`): `nivel`, `pendiente`, `norte`, `escalag`, `ruptura`, `detalle`; campos, en el comentario de `ANOTX`.
  Al guardar se dejan dibujadas en `objetos` (`congelaDoc`) y así pasan a .vwx, como grupo. Herramientas y Object Info de todo esto: constru.js.
- `pagina` (del documento, opcional): `{papel: [ancho, alto] mm, c: [x, y] centro en mm del modelo, ver}`. La hoja que se ve sobre las capas de
  diseño, a la escala de la activa (vport.js): Page Setup…, Move Page y Export Page to PDF (⌘P). Si no está, la app enseña la que ajusta.
- Capa de diseño: `cota` (elevación, mm) y `altMuro` (altura de muro por defecto, 2700).
- Espacios: polilíneas cerradas de la clase `BIM-recintos` con `espacio` (nombre). En .vwx son objetos Space de Vectorworks.
  Las demás polilíneas con `espacio` (esquemas de superficies) siguen siendo polilíneas.
- En .vwx (`a_vwx.py`): muros reales (`vs.Wall`, espesor, alturas, uniones con `JoinWalls`: 2 en L, 1 en T), puertas y ventanas
  como objetos Door y Window metidos en el muro (`AddSymToWall`), huecos como Door con «Opening», espacios como Space.
  Cada uno lleva su entidad IFC (IfcWallStandardCase, IfcDoor, IfcWindow, IfcSpace).
- IFC: lo escribe `ifc.js` directamente del dibujo (IFC 2x3, Coordination View 2.0), sin pasar por Vectorworks: una planta
  (IfcBuildingStorey) por cada capa de diseño con muros o espacios, con su nombre y su cota, **sin límite de plantas**; muros
  (IfcWall con sus uniones), huecos (IfcOpeningElement), puertas y ventanas (IfcDoor, IfcWindow, metidas en su hueco), espacios
  (IfcSpace), material si el muro lo tiene (`muro.material`) y cantidades base para mediciones. GUID estables entre exportaciones.
  Sale desde la app (File o AEC › Export IFC), desde Claude (`export_ifc`) y junto al `.vwx` cuando se pasa a Vectorworks
  (`dib_cola.py` lo pide a la función «dibujo-mcp», ruta `/ifc`, con el mismo JSON que se ha convertido).
- En el `.vwx`, el BIM de cada capa va en su capa «BIM <capa>» (misma escala y cota), asociada a un piso de Vectorworks
  («Nivel <capa>», a la cota de la capa). `plantilla_arrova.vwx` se rehízo el 21-dic-2026 desde la plantilla en blanco de
  Vectorworks (Blank Metric) con los recursos, clases, preferencias de documento y viewport modelo de la anterior, pero **sin la
  configuración IFC guardada de Lodosa**: al exportar el IFC a mano desde Vectorworks, este hace una planta IFC por piso, con su
  capa BIM ya asignada, sin límite de plantas. (Sin configuración guardada, `IFC_ExportNoUI` no exporta: por script el IFC es
  siempre el de `ifc.js`.)
- Composición del muro (`materiales.js`): `muro.comp` = nombre de un tipo de muro de la biblioteca (los tipos de Lodosa; fachada 10 + 300 + 10, con
  sus capas) o `muro.capas: [{m, e}]` (material y espesor en mm, de la cara izquierda a la derecha de a→b) si es a medida. `e`
  del muro es la suma de sus capas. `muro.detalle` / `polilinea.detalle`: `"sencillo" | "intermedio" | "detallado"`; sin él va
  por la escala de la capa (≥ 1:75 sencillo, ≥ 1:30 intermedio, más grande detallado). Sencillo: solo el perímetro, y
  muros y tabiques son un continuo aunque sean de clases distintas (línea y relleno del muro más grueso, sin costuras, cámaras ni
  rendijas; solo se separan los de relleno puesto a mano, otro tipo de línea u otro color). Intermedio: las capas con su trama y la
  línea entre ellas, y el apoyo del tabique en el muro: su hoja atraviesa el acabado y llega a la hoja del muro, y el acabado dobla
  en la esquina (`nucleoMuro`, `regionMuro`). Detallado: además las juntas de las piezas (Ytong cada 625 mm, ladrillo 250).
- Polilínea cerrada o rectángulo: `material` (principal, que pone la trama) y `acabado` + `eAcabado` (banda hacia dentro, en mm).
- `doc.ifcDe` (opcional): el IFC del BIM del proyecto cuando el BIM se lleva fuera de la app (Lodosa). Entonces el .vwx sale sin otro IFC al lado.
- IFC: un muro con composición lleva su IfcMaterialLayerSet (una IfcMaterialLayer por capa, con el nombre del material).
- «Redraw as Polylines» (AEC; op `redraw`, `redibujo.js`): limpia (duplicados, solapes, tramos alineados, extremos que no llegan o
  se pasan, vértices a décimas de milímetro), lee el plano y lo rehace sin cambiar cómo se ve:
  · muros donde hay macizo: lo dibujado con línea de corte gruesa o los polígonos cerrados que el autor usa como masa de muro (y
    la banda fina entre esa masa y la línea gruesa del solar); puertas y ventanas en sus huecos; composición solo si las líneas
    interiores coinciden con un tipo de la biblioteca (si no, el muro queda con su espesor y esas líneas se conservan);
  · solo en plantas: un dibujo de la capa es planta si tiene puertas con barrido, mobiliario, aparatos, círculos de giro o muros;
    en secciones, alzados y detalles no se hace ningún muro (un forjado cortado no es un muro); tampoco de un rectángulo suelto;
  · lo que ya era un objeto cerrado se queda como estaba; los recintos de líneas sueltas pasan a polilínea cerrada (sin relleno)
    solo si todos sus lados son de la misma línea; lo demás, a polilíneas abiertas encadenadas; cada objeto nuevo entra en el
    orden de dibujo del original del que sale (para que tape y se vea lo mismo);
  · lo que no se puede leer con seguridad se deja como polígono y se apunta en `capa.dudas: [{p, t}]` (panel de comprobaciones).
  · Cómo lee los muros: primero las parejas de caras paralelas del macizo; donde no lo son (medianera con una cuña contra el muro
    viejo, armario metido en el muro), una segunda pasada usa también las líneas de dentro (la de corte y, si no hay otra, la cara
    fina de la hoja de Ytong). Entre dos caras tiene que haber macizo. No hace muros de una escalera (peldaños iguales en fila), de
    un rectángulo suelto ni de menos de 85 mm sin tipo (marcos, vierteaguas, bandas de junta). Si el plano va a línea de corte,
    una franja fina que no va a línea de corte no es muro.
  · Tipo de muro por su papel: fachada (un lado da al exterior), medianera (un lado da a un recinto grande dibujado que no
    contiene al muro: el vecino), muro interior de carga o tabique (por espesor); dentro de ese papel, el tipo de la biblioteca
    con el mismo espesor total (±4 mm), con la capa de fuera (revoco, junta de contacto) del lado que toca. La medianera de
    una hoja de Ytong es siempre de 220 (junta 10 + Ytong 200 + mortero 10), mida lo que mida en el dibujo: se queda la cara del
    vecino, la línea del muro pasa a esa cara (`alin: "der"`) y la cara de dentro va a 220; lo que sobra es recrecido y la
    estancia gana o pierde la diferencia. Un tramo en línea con una medianera que solo no se lee (al lado hay un armario) es
    la misma medianera. El grosor de las
    líneas de acabado del dibujo no cuenta; los tipos de varias hojas (cámara, trasdosado) sí se reconocen por sus líneas.
    Con tipo, el muro dibuja sus capas y las juntas de sus piezas, y se quitan las que el autor había dibujado a mano dentro
    (acabados a menos de 2,5 cm de una cara, juntas de pieza con su resalte, la junta corta de un encuentro); las líneas de corte
    de dentro y lo que no es del muro (el marco de una ventana) se quedan.
  · Si los muros van a línea de corte, esa línea es el límite: lo del otro lado (caja de ventana, rellano, encimera) no se une al
    muro, y un hueco cuya única línea de corte es la de los muros vecinos no es muro. Una franja con las juntas de las piezas de
    Ytong es muro aunque sus caras vayan a línea fina; un tabique fino (60-85) solo si sus dos caras van a línea de corte.
  · Las medianeras se leen desde la línea del vecino (línea de corte con vecino a un lado y macizo al otro): un solo muro de punta
    a punta, de 220, aunque lleve pegados armarios, cuñas u otros muros. Los demás tramos alineados del mismo espesor con macizo
    entre ellos se funden, y cada muro llega hasta el fondo de su encuentro.
  · Cuartos húmedos (baño, aseo…): la cara que da a uno lleva cerámico, 5 de cola + 10 de pieza en vez de 10 de mortero: 5 mm más.
    Medianera 220 → 225, tabique 90 → 95 (100 si lo son los dos lados), interior de carga 220 → 225. Es húmedo donde hay aparatos
    sanitarios junto a la cara, o donde el autor ya dibujó 15 de acabado. La medianera se parte en tramos donde llega el tabique.
    Cocina y lavandería no se deducen: se elige el tipo en Object Info o se dibuja el acabado de 15.
  · Patios: un muro de carga con 10 de revoco en una cara y 15 de acabado en la otra, sin nada delante de la de 10, da a un patio
    («Exterior a patio» de 220, o «Exterior en baño» de 225 si por dentro hay aparatos o una encimera con grifo). Los demás muros que se ven desde ese patio toman su tipo:
    medianera a patio (por tramos), fachada con las dos caras al exterior.
  · Lo pegado a una medianera es un trasdosado: hoja de Ytong de 70 con su acabado (`recrecido`) y cámara hueca (`camaras`). Contra
    otro muro de carga, solo si la hoja está dibujada (una cisterna empotrada).
    Un «muro» de más de 330 con la fábrica dibujada a 205-217 de una cara y la hoja a 75-92 de la otra es eso mismo, no un muro macizo.
  · Un muro de dentro macizo de 470 es de hormigón («Muro de hormigón 470»). La caja que lleve dentro (un registro de agua) no cambia
    lo que es: va en `camaras`, solo para que no la cruce la trama. La esquina con uno de Ytong no va a inglete: la ocupa el hormigón.
  · Lo que queda entre dos acabados a 200 o a 300 uno de otro es la hoja del muro, se dibujen como se dibujen sus juntas.
  · Al cerrar huecos, un extremo solo corre por su propia dirección: nunca se tuerce una línea.
- `muro.camaras: [[x, y]…]`: cámaras de los trasdosados del muro (anillos en mm). No se miden como masa ni se traman; en
  «sencillo» no se dibujan. En el IFC quedan huecas y en Vectorworks solo sale la hoja.
- `muro.recrecido: [[x, y]…]`: anillos (mm, absolutos) de la parte de espesor variable del muro (la cuña de una medianera, un
  machón: lo macizo pegado al muro sin nada dibujado dentro). Se dibuja con el muro sin línea entre los dos (salvo la junta fina con la hoja), se trama con su hoja
  principal, va en el IFC dentro del mismo IfcWall y en Vectorworks como sólido extruido con la clase y la altura del muro.
  Object Info › Variable Part › Detach lo separa en polilíneas cerradas.
- `polilinea.junto: <id de muro>`: armario empotrado (resto pegado a un muro, de más de 25 cm de ancho medio y con cosas
  dibujadas dentro: el mueble, las baldas): polígono aparte (sin relleno ni línea propia; su contorno sale con las líneas que
  tenía) que se dibuja con su muro, sin línea entre ellos. Object Info › Wall › Join to Wall lo pasa al recrecido del muro
  (y Variable Part › Detach lo vuelve a sacar).
- Los espacios (clase BIM-recintos) no salen en las láminas salvo que el viewport active la clase.
- `estudio: true` en cualquier objeto: de estudio. Se ve a trazos y en gris; no sale en el PDF, las superficies, las
  comprobaciones ni el .vwx.
- `capa.fondo: true`: capa de plano de fondo importada (DXF o PDF vectorial), con un grupo bloqueado por cada capa del DXF.
- `doc.comprobar`: ajustes de las comprobaciones (`puertaMin`, `pasoMin`, `cotaPtMax`, `apagadas: [reglas]`).

### Rampas, barandillas, cubiertas, terreno y muros curvos (muros.js, cuerpos.js; dic 2026)
- `rampa`: `{v: [[x,y]…] (eje, subiendo), ancho, h, losa (0: maciza), descanso, z0, rotulo}`. En cada punto intermedio, un descanso; un tramo de menos de
  600 mm entre dos giros es la meseta de la vuelta. La pendiente sale de `h` y de la suma de los tramos.
- `barandilla`: `{v: [[x,y,z?]…], cerrada, alto, tipo: barrotes|vidrio|pasamanos, z0, de (id de su escalera o rampa)}`. En 3D y secciones los barrotes van a
  una línea; en STL, IFC y Vectorworks, con su grueso.
- `cubierta`: `{v (cara exterior de los muros), pend: [% de cada lado; null, hastial], alero, esp, z0 (altura de su cara de abajo en el muro), cierre
  (espesor del muro que sube hasta ella), flechas}`. Faldones: el plano más bajo en cada punto, y en las esquinas entrantes la limahoya hasta la que la corta
  antes. Lados seguidos que casi no giran y con la misma pendiente (un muro curvo) son un solo faldón redondeado, sin limas.
- `terreno`: `{curvas: [[z, cerrada, [x,y,x,y…]]], puntos: [[x,y,z]], borde?, cero (cota absoluta del ±0,00), eq?, maestra, rotulos, base}` (z absolutas, mm).
  Malla Delaunay con las curvas como aristas (delaunator + constrainautor, en lib2d.js, global `TIN`). En planta, plano; z del 3D = z − cero + cota de la capa.
- `cz` (o `zs`, una por vértice) en cualquier línea, polilínea o locus: su cota absoluta en mm. La pone Import DWG/DXF, el paso desde .vwx (polígonos y puntos
  3D) y la herramienta Contour Elevations. No cambia el dibujo: de ahí sale el terreno (Create Site Model).
- `expandeForma(o, e)` da su dibujo y `cuerposForma(o)` su cuerpo: poliedros `{V, C}` con las caras hacia fuera, los mismos para 3D, secciones, STL, IFC
  (IfcRamp, IfcRailing, IfcRoof, IfcSite) y Vectorworks. `congelaDoc` los deja en `objetos`, `malla` y `lin` (no se tocan a mano; mezcla.js no los mira).
- Muro curvo: un muro con `arco` = tan(ángulo/4), positivo si va en sentido antihorario de a a b. Todo lo que calcula con muros recibe `rectos(lista)`:
  tramos rectos que no se apartan más de 1,5 mm, con cada puerta o ventana entera en uno; la posición de las aberturas se mide por el arco. En Vectorworks,
  Round Wall con sus uniones y sus puertas dentro.

## Operaciones (ops.js)

Lo que cambia el dibujo desde las herramientas de muros/aberturas/espacios y desde Claude pasa por `Ops.aplicar(doc, ops)`:
una lista de operaciones que se aplica entera o no se aplica y que nunca toca un objeto bloqueado (`Ops.LISTA_OPS` las describe).
Claude las manda por el servidor MCP (`servidor/index.ts`, función «dibujo-mcp» de Supabase, que carga estos mismos archivos de la
rama main). Cada lote queda en `dibujos_ops` con la versión a la que lleva el dibujo; si la app tiene cambios sin guardar, aplica
esos lotes encima en vez de guardar una copia.
- Tabique doble con corredera dentro (seis líneas a 10 | 70 | hueco | 70 | 10): dos muros «T4 Hoja de tabique doble 80»; la puerta se queda dibujada.
- `dibujo/nuevos/*.json` en el Mac: dibujo entero que `dib_cola.py` da de alta en la app (`_vwx: true` pide también el .vwx).
- Export DWG (`dwg.js`, AutoCAD 2013, con acad-ts en `../lib/acad`): capas de diseño en el modelo en mm reales (las que se pisan, una al lado de otra), una
  capa por clase con color, grosor y tipo de línea; tramas, textos y arcos de verdad; una presentación por hoja con sus viewports a escala. Los muros y
  las cotas van como líneas y textos. Lo que tapa un relleno blanco no se escribe. No salen los objetos de estudio ni las imágenes.

### Purge (AEC y Tools › Purge…; `purga(doc, q, x)` en ops.js, operación `purge`)
Quita capas de diseño y de hoja vacías, clases, símbolos, tramas e imágenes sin usar, objetos repetidos en el mismo sitio (se queda el de encima), los de longitud
cero o vacíos y los vértices que sobran en una recta. **Líneas encima de otras** (`quitaSolapes`): quita la línea, el arco o la polilínea abierta que
otra tapa entera (varias juntas también) y hace una de dos iguales que se montan a trozos. Compara lo que se pinta de verdad (grosor, línea, color, orden y rellenos)
en la capa y en cada viewport que la enseña, dentro de la misma capa y el mismo grupo; tolerancia 0,01 mm de papel, 0,5 mm como mucho. Las de grosor (l-0.05, l-dotted…) las puede
tapar cualquier clase menos el mobiliario; las de otra clase solo con «Lines Hidden by Another Class». No toca lo bloqueado, las capas de fondo, la capa y la clase activas ni lo que tiene reservado otro. Una
capa que es la única de un viewport se queda (sin lista, el viewport las enseñaría todas). Las clases de la biblioteca solo dejan de verse (`clasesBorradas`).

## Archivo madre y archivos de trabajo (Project Sharing)

Como en Vectorworks. `mezcla.js` (mezcla), `proyecto.js` (reservas, envío y panel) y `servidor/archivo_madre.sql` (base de datos).

- **Archivo madre:** la fila de `dibujos` con `compartido = true`. Solo cambia con *Save and Commit* (`dib_enviar`) o con operaciones de Claude (`dib_guardar_ops`). Es lo que sale a .vwx.
- **Archivo de trabajo:** uno por persona en `dibujos_trabajo` (`doc`, y `base`: la versión del madre de la que parte). Se guarda solo y sigue en cualquier dispositivo con la misma cuenta. PDF, DWG e IFC salen de él.
- **Órdenes** (File, panel Project Sharing), como en Vectorworks: *Save* guarda mi archivo de trabajo (⌘S; además se guarda solo en la nube); *Save and Commit* lo manda al madre; *Refresh* trae al mío lo que otros han enviado (no entra solo: sale el botón «Refresh · vN» arriba); *Close and Release* suelta mis capas y cierra, y si queda algo sin enviar pregunta. Al reservar una capa que otro ha cambiado, y al abrir el dibujo, entra lo nuevo antes.
- **Reservas:** `dibujos_reservas`, por capa de diseño (`c:<id>`) o de hoja (`h:<id>`). Al cambiar una capa libre se reserva sola. El servidor rechaza un envío que toque capas que no son de quien envía. El administrador puede soltar las de otro.
- **Mezcla:** a tres bandas (base, mío, suyo), por el `id` de cada objeto; un objeto se mezcla entero. Si dos han cambiado el mismo, queda el de quien envía y el otro está en Version History. Sin compartir, dos dispositivos o personas a la vez también se mezclan así.
- **Claude** escribe en el archivo madre; no puede tocar capas reservadas por otra persona, salvo las del administrador.
- No cuentan como cambio: la visibilidad de las capas (`vis`, es de cada uno) y los `objetos` calculados de una `tabla`.

## Dispositivos

`dispositivo()` en `app.js` pone en `<html>` la clase `escritorio`, `tableta` o `movil` (y `tumbado`) según el puntero y el tamaño; se fuerza en View › Interface. Los estilos están al final de `estilo.css`.

## Viewports: qué se ve y cómo (Classes, Layers, Class Overrides), recorte, giro y rótulo

- `capas`: capas que se ven (ausente = todas); `capasGris`: de esas, las que van en gris.
- `clases`: `{clase: true | false | "gris"}`. Lo que no está decidido se ve, salvo `BIM-recintos` y las clases `3D…`. Es igual para todos y en el .vwx:
  no depende de la visibilidad de clases que tenga puesta cada uno (`visClaseVP`).
- `estilos`: `{clase: {lw, linea, pluma, relleno}}` = Class Overrides: solo en ese viewport y solo para lo dibujado con atributos por clase.
- `avanzado`: ver «Propiedades avanzadas».
- `recorte`: polígono cualquiera en mm de modelo; `centro` es dónde cae en la hoja el centro de la caja del recorte. `giro` (grados) gira el
  viewport entero (dibujo, recorte y anotaciones) alrededor de `centro`. `borde`: clase con la que se dibuja el recorte (Crop Visible).
- `rotulo`: `{num, pos, pt, escala}` = título del dibujo (número, `titulo` o `n`, y escala). Sin `num`, el número es su orden entre los que llevan rótulo.
- Todo se pinta en `pintaViewport` (nucleo.js), que usan la pantalla, el PDF y la imagen que ve Claude. En el DWG no hay gris ni overrides por viewport.

## Cotas curvas y llamadas

- `cotar {c, r, ang, ext, diam, pt, texto}`: radio o diámetro → `CircularDim` (tipo 0 radio, 1 diámetro; comprobado en VW 2025).
- `cotang {c, r, ini, barrido, pt, texto}`: ángulo → `AngularDim` (con el 2 en textFlag mide el menor de 180°; sin él, el mayor).
- `llamada {p, q, txt, pt, punta}`: tramos rectos en horizontal y vertical, punta y texto vivo → grupo en Vectorworks.
- Se expanden a líneas, arcos y textos con `expandeAnot`.

## Tramas propias, Export PDF y Publish

- `recursos.tramas[nombre]`: trama hecha a partir de otra (`base`, `escala`, `angulo`, `lw`) con sus `niveles` ya calculados; pasa al .vwx con su nombre.
- `publicar`: juegos de Publish guardados en el dibujo: `[{id, n, items: [{d (otro dibujo) | null, h, on}], opciones}]`.
- PDF: líneas y textos en vectorial; la resolución (ppp) manda en las imágenes incluidas o en toda la hoja si se rasteriza.
- Editar un símbolo: la instancia se abre como grupo temporal (`_sim`); mientras está abierta no se guarda y al salir cambian todas.

## Import DWG/DXF (importa.js)

En File y en Tools; también arrastrando el .dwg o .dxf a la ventana.

- Lee de la R12 a la 2018 con acad-ts. Unidades: se deducen de las hojas de puerta (arcos de 90°), de lo que dice el archivo y del tamaño; se pueden cambiar.
- Las capas del DWG pasan a clases (o a capas de diseño) con un prefijo. Los nombres con el mismo prefijo antes del primer «-» se pliegan juntos en Navigation.
- `origenDwg`: desplazamiento (mm) del primer DWG llevado al origen; los siguientes usan el mismo para que casen.
- «Only me» en un viewport: lo que alguien oculta solo en su pantalla (`dib.misvis.<dibujo>` en su navegador, `MIVIS` en nucleo.js). No va en el dibujo.

## Modelo 3D

- `extrusion {v, huecos, z0, h}`; `barrido {v: [[r, z]…], c, z0, ini, ang}` (Sweep alrededor de un eje vertical en `c`).
- `solido {op, a, b}`: suma, resta, interseccion. Con `op: "redondeo" | "chaflan"`: `{a, aristas: [[A, B]…], r, cuch}`; `cuch` son las cuñas que se restan
  (origen, dirección, ejes, largo y sección), calculadas en tresd.js (`calculaCuch`) y las mismas que resta a_vwx.py.
- La cota de la capa se suma a la Z de sus sólidos, como en Vectorworks.
- Sobre la vista 3D (tresd.js): elegir, mover (flechas, esquina con esquina), Push/Pull, Fillet y Chamfer de aristas. Edit Solid abre las piezas (`_sol`) y al salir
  recalcula el sólido.

## Viewports 3D y secciones

- `vista3d {vista, dir, modo, claseO}` y `corte {a, b, prof, clase, trama, claseV, modo, claseO}` (se mira hacia la izquierda de a→b). `modo`: oculta, discontinua, alambre.
- El recorte va en mm del plano de la vista (origen del modelo proyectado; en una sección, x desde `a`, y = Z). Coincide con Vectorworks (comprobado).
- Las líneas las calcula tresd.js y se rehacen solas al cambiar el modelo; no se guardan, salvo `lin3d {viewport: líneas}` al exportar a .vwx.
- En el .vwx, las vistas 3D son viewports de Vectorworks (proyección ortogonal, Hidden Line); las secciones, líneas en una capa «3D <nombre>», porque
  Vectorworks no deja crear Section Viewports por script.
- Convert to Lines (Object Info del viewport, o Modify › Convert › Convert Copy to Lines): grupo de líneas en la hoja, en mm de papel, recortadas por el recorte; junto al viewport o en su lugar. En la vista 3D convierte lo elegido o todo lo visible.

## Curvas y superficies NURBS (nurbs.js; cálculo en nucleo.js, `NU`)
- `curva3 {P: [[x, y, z]…], g}`: puntos de control y grado; cerrada si acaba donde empieza.
- `superficie {P: [u][v] = [x, y, z], gu, gv, grosor?, tapas?, iso?, de?}`: rejilla de puntos de control con nudos uniformes y extremos fijos, los que pone Vectorworks (comprobado: misma superficie). `grosor`: Shell, hacia la normal u×v (negativo, al otro lado). `tapas`: sólido, con los extremos en v cerrados. `iso`: isolíneas que se dibujan (4 si falta).
- `de {tipo: "loft" | "bordes" | "camino", c: [curva3…], reglado?, cierra?, base?}`: las curvas de las que sale; Edit Curves las abre y al salir se rehace. Al mover puntos sueltos (Reshape) se pierde.
- En el .vwx: NURBS Curve y NURBS Surface con los mismos puntos; Shell y Loft como sólidos genéricos (el Shell se convierte a genérico antes de borrar su superficie: si no, las restas salen mal).

## Espacio de trabajo del ordenador (espacio.js)
- Con `html.escritorio` (y más de 900 px) la app se coloca como Vectorworks: Basic, Tool Sets y Attributes a la izquierda; View bar y Tool bar arriba; Object Info y Navigation a la derecha; reglas, pestaña del documento y barra de estado. Se mueven los mismos elementos (`monta`/`desmonta`); en tableta y móvil no cambia nada.
- Atajos: los de fábrica de Vectorworks 2025 en Mac (`TECLAS`, `tecla`). Los números eligen herramienta salvo con un dibujo empezado: entonces van a la barra de datos.

## El dibujo como archivo: .arrova (archivo.js)
- `{arrova: 1, id, nombre, ver, fecha, sello, pend?, base?, doc}`. La nube manda: al abrirlo se abre el dibujo `id` con lo último; si el contenido no coincide se pregunta, salvo que sea el archivo de siempre (mismo `sello`). `pend` + `base`: cambios que no llegaron a la nube; se mezclan a tres bandas.
- Save to Disk une el archivo al dibujo (permiso en IndexedDB, por dispositivo) y ⌘S guarda los dos. Doble clic: con la app instalada desde Chrome o Edge (`file_handlers` del manifest). Safari y Firefox no lo tienen: descargan y abren con Open from Disk.
- Proyecto compartido: en la carpeta elegida (*Project Folder on Disk…*, se ofrece al compartir) hay `Casa.arrovap`, el archivo madre (`madre: true`, `doc` = versión enviada `ver`), y `Casa_<usuario>.arrova`, el de trabajo de cada uno (`de`, `trabajo: true`). Se abra el madre o el de otro, cada persona entra en el suyo. El madre del disco lo reescribe quien envía; los demás, a los 45 s y solo si el suyo es más nuevo, para no chocar en una carpeta sincronizada. El que coordina es el servidor: los archivos del disco son copia.
- Sin conexión (`sw.js`): la app se abre con lo guardado en el navegador si ya se había abierto antes en ese equipo; se trabaja sobre el archivo y al volver la red se mezcla.
