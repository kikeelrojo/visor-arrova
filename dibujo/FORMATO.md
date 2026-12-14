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
          "clases": { "l-0.05": true, "3D-…": false },  // visibilidad de clases EN el viewport (VW la exige explícita)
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

Las cotas, textos y referencias de un dibujo van como **anotaciones del viewport**, nunca en la capa de diseño
(regla de Enrique). Las cotas son siempre objetos cota de la clase `Dimension`.

## Ida y vuelta

- Web → .vwx: `a_vwx.py` abre la plantilla, crea capas/clases que falten (con los atributos de aquí), dibuja, crea hojas y
  viewports (duplicando el viewport modelo de la plantilla, que es lo que funciona), pone las anotaciones y guarda.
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
