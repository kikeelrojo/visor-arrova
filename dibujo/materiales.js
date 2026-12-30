"use strict";
/* materiales.js · materiales, composiciones y nivel de detalle (app de dibujo arrova)
   - Materiales y composiciones de muros y forjados: los de la plantilla (estilos BIM de Lodosa, con sus clases BIM-mat-*),
     más unos genéricos. Cada material lleva la trama con la que se dibuja (las arv-* de la plantilla) o ninguna (acabados finos).
   - Un muro con composición (muro.comp = nombre de un tipo, o muro.capas = [{m, e}] de la cara izquierda a la derecha) se
     dibuja con sus capas en detalle; una polilínea cerrada con material (o.material, y o.acabado = {m, e} por dentro de todo
     el perímetro) se dibuja con su trama y la franja del acabado.
   - Nivel de detalle: «simple» (solo el perímetro, para 1:100) o «completo» (capas, acabados y tramas, para 1:50). Por
     defecto es automático según la escala del dibujo (completo hasta 1:50, MAT.escalaDetalle); o.detalle lo fija a mano.
   Necesita nucleo.js y muros.js. */
const MAT = Object.assign({"materiales": {"antiimpacto": {"n": "Lámina antiimpacto 5 mm", "trama": null, "clase": "BIM-mat-antiimpacto"}, "baldosa": {"n": "Baldosa cerámica 7 mm", "trama": null, "clase": "BIM-mat-baldosa"}, "barrera_vapor": {"n": "Barrera de vapor: film de polietileno 0,2 mm con solapes sella", "trama": null, "clase": "BIM-mat-barrera_vapor"}, "camara": {"n": "Cámara de regularización", "trama": null, "clase": "BIM-mat-camara"}, "cola": {"n": "Mortero cola", "trama": null, "clase": "BIM-mat-cola"}, "forjado": {"n": "Forjado de viguetas y bovedillas de EPS", "trama": "arv-ha2", "clase": "BIM-mat-forjado"}, "gres": {"n": "Gres porcelánico", "trama": null, "clase": "BIM-mat-gres"}, "ha_zocalo": {"n": "Zócalo de hormigón armado visto", "trama": "arv-ha2", "clase": "BIM-mat-ha_zocalo"}, "hl_pendientes": {"n": "Hormigón ligero de pendientes", "trama": "arv-hl", "clase": "BIM-mat-hl_pendientes"}, "hormigon_garaje": {"n": "Solera de hormigón del garaje", "trama": "arv-ha2", "clase": "BIM-mat-hormigon_garaje"}, "junta": {"n": "Junta de polietileno expandido 10 mm", "trama": null, "clase": "BIM-mat-junta"}, "lamina_betun": {"n": "Lámina de betún modificado", "trama": null, "clase": "BIM-mat-lamina_betun"}, "losa_ha": {"n": "Losa de hormigón armado", "trama": "arv-ha2", "clase": "BIM-mat-losa_ha"}, "microcemento": {"n": "Microcemento continuo pulido", "trama": null, "clase": "BIM-mat-microcemento"}, "microcemento_ext": {"n": "Microcemento para exterior", "trama": null, "clase": "BIM-mat-microcemento_ext"}, "mortero_autonivelante": {"n": "Mortero autonivelante", "trama": "arv-mort2", "clase": "BIM-mat-mortero_autonivelante"}, "mortero_pendientes": {"n": "Mortero de formación de pendientes", "trama": "arv-mort2", "clase": "BIM-mat-mortero_pendientes"}, "mortero_proteccion": {"n": "Mortero de protección", "trama": "arv-mort2", "clase": "BIM-mat-mortero_proteccion"}, "mortero_radiante": {"n": "Mortero autonivelante con suelo radiante", "trama": "arv-mort2", "clase": "BIM-mat-mortero_radiante"}, "otro": {"n": "otro", "trama": null, "clase": null}, "revoco": {"n": "Revoco de cal / monocapa con pintura al silicato, blanco", "trama": null, "clase": "BIM-mat-revoco"}, "xps": {"n": "Poliestireno extruido XPS", "trama": "arv-ext2", "clase": "BIM-mat-xps"}, "yeso": {"n": "Guarnecido y enlucido de yeso pintado", "trama": null, "clase": "BIM-mat-yeso"}, "ytong": {"n": "Fábrica de hormigón celular Ytong", "trama": "arv-lig2", "clase": "BIM-mat-ytong"}, "ladrillo": {"n": "Fábrica de ladrillo", "trama": "arv-fab2", "clase": null}, "hormigon": {"n": "Hormigón armado", "trama": "arv-ha2", "clase": "BIM-mat-hormigon"}, "madera": {"n": "Madera", "trama": "arv-mad1", "clase": null}, "pyl": {"n": "Placa de yeso laminado", "trama": "arv-pe", "clase": null}, "lana_mineral": {"n": "Lana mineral", "trama": "arv-ext2", "clase": null}, "grava": {"n": "Grava", "trama": "arv-gr", "clase": null}, "tierra": {"n": "Tierra vegetal", "trama": "arv-tv", "clase": null}, "mortero": {"n": "Mortero", "trama": "arv-mort2", "clase": null}}, "muros": [{"n": "BIM FF Frente de forjado 100", "capas": [{"m": "revoco", "e": 15.0}, {"m": "xps", "e": 40.0}, {"m": "ytong", "e": 45.0}]}, {"n": "BIM M1 Fachada 318", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 288.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M1 Fachada 319", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 289.1}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M1 Fachada 320", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 300.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M1 Fachada con las dos caras al exterior 319", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 289.1}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M1 Fachada con las dos caras al exterior 320", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 300.0}, {"m": "revoco", "e": 10.0}]}, {"n": "BIM M2 Medianera 209", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 184.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M2 Medianera 219", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 194.4}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M2 Medianera 220", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M2 Medianera 227", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 202.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M2 Medianera 235", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 210.3}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M2 Medianera 247", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 222.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M2 Medianera a patio 219", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 193.8}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M2 Medianera a patio 220", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "revoco", "e": 10.0}]}, {"n": "BIM M2 Medianera a patio 225", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M2 Medianera a patio 670", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 645.0}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M3 Medianera en baño 220", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M3 Medianera en baño 225", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM M4 Medianera con trasdosado 493", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 197.8}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M4 Medianera con trasdosado 494", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 199.1}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M4 Medianera con trasdosado 739", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 443.7}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M4 Medianera con trasdosado 740", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 445.3}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M5 Medianera con trasdosado en baño 494", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 204.1}, {"m": "ytong", "e": 70.0}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M6 Sin casa pegada con trasdosado · zócalo 293", "capas": [{"m": "ha_zocalo", "e": 200.0}, {"m": "camara", "e": 8.2}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M6 Sin casa pegada con trasdosado 293", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 200.0}]}, {"n": "BIM M6 Sin casa pegada con trasdosado 456", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 156.4}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M6 Sin casa pegada con trasdosado 457", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 157.3}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M6 Sin casa pegada con trasdosado 1026", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 726.2}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M6 Sin casa pegada con trasdosado 1027", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 726.6}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada · zócalo 219", "capas": [{"m": "ha_zocalo", "e": 203.9}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada · zócalo 293", "capas": [{"m": "ha_zocalo", "e": 278.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 89", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 58.7}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 90", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 59.5}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 94", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 64.5}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 95", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 64.6}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 219", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 189.1}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 220", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 224", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 193.8}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 225", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Exterior a patio o sin casa pegada 293", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 263.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M7 Muro exterior con las dos caras al exterior 125", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 95.4}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M7 Muro exterior con las dos caras al exterior 127", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 96.8}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M7 Muro exterior con las dos caras al exterior 130", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 100.3}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M7 Muro exterior con las dos caras al exterior 200", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 170.0}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M7 Muro exterior con las dos caras al exterior 220", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "revoco", "e": 10.0}]}, {"n": "BIM M8 Exterior en baño o aseo 224", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 199.2}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M8 Exterior en baño o aseo 225", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM M9 Fachada planta baja · zócalo 319", "capas": [{"m": "ha_zocalo", "e": 304.1}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M9 Fachada planta baja · zócalo 320", "capas": [{"m": "ha_zocalo", "e": 310.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M9 Fachada planta baja 319", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 289.1}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M9 Fachada planta baja 320", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 300.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M10 Medianera a patio planta baja · zócalo 670", "capas": [{"m": "junta", "e": 10.0}, {"m": "ha_zocalo", "e": 660.0}]}, {"n": "BIM M10 Medianera a patio planta baja 670", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 645.0}, {"m": "revoco", "e": 15.0}]}, {"n": "BIM M10 Medianera planta baja · zócalo 220", "capas": [{"m": "junta", "e": 10.0}, {"m": "ha_zocalo", "e": 200.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M10 Medianera planta baja · zócalo 225", "capas": [{"m": "junta", "e": 10.0}, {"m": "ha_zocalo", "e": 200.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M10 Medianera planta baja · zócalo 227", "capas": [{"m": "junta", "e": 10.0}, {"m": "ha_zocalo", "e": 202.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M10 Medianera planta baja 220", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M10 Medianera planta baja 225", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M10 Medianera planta baja 227", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 202.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M11 Medianera con trasdosado planta baja · zócalo 435", "capas": [{"m": "junta", "e": 10.0}, {"m": "ha_zocalo", "e": 200.0}, {"m": "camara", "e": 139.9}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M11 Medianera con trasdosado planta baja · zócalo 500", "capas": [{"m": "junta", "e": 10.0}, {"m": "ha_zocalo", "e": 200.0}, {"m": "camara", "e": 205.0}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M11 Medianera con trasdosado planta baja 435", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 139.9}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M11 Medianera con trasdosado planta baja 500", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "camara", "e": 205.0}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M12 Medianera en aseo planta baja · zócalo 220", "capas": [{"m": "junta", "e": 10.0}, {"m": "ha_zocalo", "e": 200.0}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M12 Medianera en aseo planta baja 220", "capas": [{"m": "junta", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M13 Interior de carga · zócalo 220", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ha_zocalo", "e": 200.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M13 Interior de carga · zócalo 251", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ha_zocalo", "e": 221.4}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga · zócalo 293", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ha_zocalo", "e": 263.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 220", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM M13 Interior de carga 235", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 205.3}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 251", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 221.4}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 265", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 234.9}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 267", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 237.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 272", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 242.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 293", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 263.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 309", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 279.2}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga 450", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 420.1}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM M13 Interior de carga con baldosa · zócalo 225", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ha_zocalo", "e": 200.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM M13 Interior de carga con baldosa 225", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM M13 Interior de carga con baldosa 450", "capas": [{"m": "yeso", "e": 15.0}, {"m": "ytong", "e": 424.8}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M14 A patio en aseo planta baja · zócalo 224", "capas": [{"m": "ha_zocalo", "e": 214.0}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M14 A patio en aseo planta baja · zócalo 225", "capas": [{"m": "ha_zocalo", "e": 210.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM M14 A patio en aseo planta baja 224", "capas": [{"m": "revoco", "e": 15.0}, {"m": "ytong", "e": 199.0}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM M14 A patio en aseo planta baja 225", "capas": [{"m": "revoco", "e": 10.0}, {"m": "ytong", "e": 200.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM T1 Tabique 88", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 68.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM T1 Tabique 90", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 70.0}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM T1 Tabique 93", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 73.1}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM T1 Tabique 106", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 85.6}, {"m": "yeso", "e": 10.0}]}, {"n": "BIM T2 Tabique hall / baño 89", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 68.7}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM T2 Tabique hall / baño 90", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 69.6}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM T2 Tabique hall / baño 94", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 73.8}, {"m": "cola", "e": 3.0}, {"m": "baldosa", "e": 7.0}]}, {"n": "BIM T2 Tabique hall / baño 95", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 70.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM T3 Tabique entre cuartos húmedos 100", "capas": [{"m": "gres", "e": 10.0}, {"m": "cola", "e": 5.0}, {"m": "ytong", "e": 70.0}, {"m": "cola", "e": 5.0}, {"m": "gres", "e": 10.0}]}, {"n": "BIM T4 Hoja de tabique doble 80", "capas": [{"m": "yeso", "e": 10.0}, {"m": "ytong", "e": 70.0}]}, {"n": "BIM M15 Muro de hormigón 470", "capas": [{"m": "hormigon", "e": 470.0}]}], "forjados": [{"n": "BIM F1 Forjado interior con suelo radiante 360", "capas": [{"m": "microcemento", "e": 3.0}, {"m": "mortero_radiante", "e": 47.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F1 Forjado interior con suelo radiante 450", "capas": [{"m": "microcemento", "e": 3.0}, {"m": "mortero_radiante", "e": 122.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 265.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F1 Forjado interior con suelo radiante 780", "capas": [{"m": "microcemento", "e": 3.0}, {"m": "mortero_radiante", "e": 122.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 595.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F1b Forjado interior en baño 360", "capas": [{"m": "gres", "e": 10.0}, {"m": "cola", "e": 5.0}, {"m": "mortero_radiante", "e": 35.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F1b Forjado interior en baño 450", "capas": [{"m": "gres", "e": 10.0}, {"m": "cola", "e": 5.0}, {"m": "mortero_radiante", "e": 110.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 265.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F1b Forjado interior en baño 780", "capas": [{"m": "gres", "e": 10.0}, {"m": "cola", "e": 5.0}, {"m": "mortero_radiante", "e": 110.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 595.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F2 Forjado de patio y porche 300", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_autonivelante", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 250.0}]}, {"n": "BIM F2 Forjado de patio y porche 420", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_proteccion", "e": 40.0}, {"m": "lamina_betun", "e": 4.0}, {"m": "mortero_pendientes", "e": 75.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "barrera_vapor", "e": 1.0}, {"m": "forjado", "e": 250.0}]}, {"n": "BIM F2 Losa de porche y patio 300", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "losa_ha", "e": 295.0}]}, {"n": "BIM F3 Forjado de terraza (viguetas 15+5) 360", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_proteccion", "e": 40.0}, {"m": "lamina_betun", "e": 4.0}, {"m": "mortero_pendientes", "e": 66.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 200.0}]}, {"n": "BIM F3 Forjado de terraza 360", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_autonivelante", "e": 50.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F3 Forjado de terraza 780", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_autonivelante", "e": 470.0}, {"m": "xps", "e": 40.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F3 Terraza / cubierta plana invertida 505", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_proteccion", "e": 30.0}, {"m": "xps", "e": 140.0}, {"m": "lamina_betun", "e": 5.0}, {"m": "hl_pendientes", "e": 60.0}, {"m": "losa_ha", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F3 Terraza / cubierta plana invertida 780", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_proteccion", "e": 30.0}, {"m": "xps", "e": 140.0}, {"m": "lamina_betun", "e": 5.0}, {"m": "hl_pendientes", "e": 60.0}, {"m": "losa_ha", "e": 525.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F4 Cubierta plana 460", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_autonivelante", "e": 50.0}, {"m": "xps", "e": 140.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F4 Cubierta plana 505", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_autonivelante", "e": 95.0}, {"m": "xps", "e": 140.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F4 Cubierta plana 510", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_proteccion", "e": 40.0}, {"m": "lamina_betun", "e": 4.0}, {"m": "mortero_pendientes", "e": 51.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 140.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM F4 Cubierta plana 510 (2)", "capas": [{"m": "microcemento_ext", "e": 5.0}, {"m": "mortero_proteccion", "e": 40.0}, {"m": "lamina_betun", "e": 4.0}, {"m": "mortero_pendientes", "e": 50.0}, {"m": "antiimpacto", "e": 5.0}, {"m": "xps", "e": 140.0}, {"m": "barrera_vapor", "e": 1.0}, {"m": "forjado", "e": 250.0}, {"m": "yeso", "e": 15.0}]}, {"n": "BIM forjado 300", "capas": [{"m": "otro", "e": 300.0}]}, {"n": "BIM forjado 450", "capas": [{"m": "otro", "e": 450.0}]}, {"n": "BIM forjado 780", "capas": [{"m": "otro", "e": 780.0}]}, {"n": "BIM forjado 1300", "capas": [{"m": "otro", "e": 1300.0}]}, {"n": "BIM S0 Suelo planta baja sobre forjado sanitario 155", "capas": [{"m": "microcemento", "e": 3.0}, {"m": "mortero_radiante", "e": 52.0}, {"m": "xps", "e": 100.0}]}, {"n": "BIM S0b Suelo planta baja en aseo 155", "capas": [{"m": "gres", "e": 10.0}, {"m": "cola", "e": 5.0}, {"m": "mortero_radiante", "e": 40.0}, {"m": "xps", "e": 100.0}]}, {"n": "BIM S0g Solera de garaje 155", "capas": [{"m": "hormigon_garaje", "e": 155.0}]}]}, {escalaIntermedio: 75, escalaDetallado: 30});
function material(id) { return MAT.materiales[id] || {n: id || "—", trama: null}; }
// en «detallado»: piezas (largo de pieza + junta, juntas perpendiculares a la hoja) y trama de los acabados finos
const DESPIECE = {ytong: 625, losa_ytong: 625, ladrillo: 250, ha_zocalo: 0};
const TRAMA_FINA = "arv-mort3";
function tramaEn(m, nivel) { const t = material(m).trama; if (t) return t; if (nivel === "detallado" && ["yeso", "revoco", "mortero", "cola", "microcemento", "microcemento_ext"].includes(m)) return TRAMA_FINA; return null; }
function tipoMuro(n) { return MAT.muros.find(t => t.n === n) || null; }
function tipoForjado(n) { return MAT.forjados.find(t => t.n === n) || null; }
function nombreTipo(n) { return String(n || "").replace(/^BIM /, ""); }
// capas de un muro con sus distancias al eje (o1 > o2, de la cara izquierda a la derecha); null si no tiene composición
function capasMuro(w) {
  const lista = Array.isArray(w.capas) && w.capas.length ? w.capas : (w.comp && tipoMuro(w.comp) ? tipoMuro(w.comp).capas : null);
  if (!lista) return null;
  const [oL] = carasMuro(w); let o = oL; const out = [];
  for (const c of lista) { const e = +c.e || 0; if (e <= 0) continue; out.push({m: c.m, e, o1: o, o2: o - e}); o -= e; }
  return out.length ? out : null;
}
function espesorCapas(lista) { return (lista || []).reduce((s, c) => s + (+c.e || 0), 0); }
// nivel de detalle: «sencillo» (perímetro), «intermedio» (capas y acabados con su trama) o «detallado» (además, el material
// dibujado: piezas de Ytong o ladrillo con sus juntas, acabados tramados). Automático por escala: hasta 1:30 detallado, hasta
// 1:75 intermedio, y sencillo por encima. o.detalle lo fija a mano (vale también lo antiguo: simple / completo).
const NIVELES = ["sencillo", "intermedio", "detallado"];
function detalleDe(o, e) {
  const d = {simple: "sencillo", completo: "intermedio"}[o.detalle] || o.detalle;
  if (NIVELES.includes(d)) return d;
  const x = +e || 100; return x <= MAT.escalaDetallado + 1e-9 ? "detallado" : x <= MAT.escalaIntermedio + 1e-9 ? "intermedio" : "sencillo";
}
const usaCapas = (w, e) => !!capasMuro(w) && detalleDe(w, e) !== "sencillo";

const anillo_ = pts => pts.concat([pts[0]]);
// acabados: las capas finas de los extremos; lo demás es la hoja (el núcleo del muro)
const ACABADOS = ["yeso", "revoco", "cola", "baldosa", "gres", "junta", "microcemento", "microcemento_ext", "mortero", "pyl"];
function nucleoMuro(w) {
  const c = capasMuro(w); if (!c) return null;
  let i = 0, j = c.length - 1; const fin = x => ACABADOS.includes(x.m) && x.e <= 30.5; while (i < j && fin(c[i])) i++; while (j > i && fin(c[j])) j--;
  return {o1: c[i].o1, o2: c[j].o2, i, j};
}
// muros de la misma familia (tabiques; muros de carga; medianeras y fachadas) y con la misma hoja son una sola fábrica: donde se
// encuentran no hay línea de apoyo. Entre familias sí: el tabique en el muro, el muro de carga en la medianera
function familia(w) { const n = w.comp || "", N = nucleoMuro(w); return (N ? capasMuro(w)[N.i].m : "") + (/Tabique/i.test(n) ? "|t" : /Interior de carga|Exterior a patio|Exterior en baño|A patio en aseo/i.test(n) ? "|c" : "|m"); }
// muro al que llega en T el extremo p de w (o null)
function enT(w, p, v, muros) {
  if (v._de) { if (v._de === w._de) return false; const g = proyEje(v._de, p), h = proyEje(v, p), e = +v.e || MURO.e, [a, b] = carasMuro(v), s = g.d * g.lado; return s < a + 2 && s > b - 2 && g.t > e / 2 && g.t < g.L - e / 2 && h.t > -e && h.t < h.L + e; }      // un tramo de un muro curvo: se mira en el muro entero
  const q = proyEje(v, p), ev = +v.e || MURO.e, [vL, vR] = carasMuro(v), {n: nv} = ejeMuro(v), sv = (p[0] - v.a[0]) * nv[0] + (p[1] - v.a[1]) * nv[1], t = (p[0] - v.a[0]) * nv[1] - (p[1] - v.a[1]) * nv[0];
  if (!(sv < vL + 2 && sv > vR - 2)) return false;
  // hojas de distinto material (Ytong contra hormigón): no hay inglete, llega en T aunque sea junto al extremo, si cabe entero
  const Nw = nucleoMuro(w), Nv = nucleoMuro(v), m = (+w.e || MURO.e) / 2 - 2;
  if (Nw && Nv && capasMuro(w)[Nw.i].m !== capasMuro(v)[Nv.i].m && t >= m && t <= q.L - m) return true;
  return (t > ev / 2 || t > -ev / 2 && sigueEn(v, "a", muros)) && (t < q.L - ev / 2 || t < q.L + ev / 2 && sigueEn(v, "b", muros));
}
// región de un muro para sus capas: su cuerpo, menos sus huecos y menos los muros a los que llega en T (que siguen por delante).
// apoyos: donde llega en T, su hoja atraviesa el acabado del otro muro y apoya en la hoja de este (y el acabado dobla en la esquina)
function regionMuro(w, muros) {
  const cuerpo = cuerpoMuro(w, muros); let reg = [[anillo_(cuerpo)]];
  const quitar = [], apoyos = [], N = nucleoMuro(w), {u} = ejeMuro(w);
  for (const ab of w.aberturas || []) for (const r of huecosAbertura(w, ab)) quitar.push([anillo_(r)]);
  for (const c of w.camaras || []) if (c.length > 2) quitar.push([anillo_(c)]);      // lo hueco (la caja de un registro) no lleva trama
  for (const v of muros) if (v !== w) {
    for (const p of [w.a, w.b]) if (enT(w, p, v, muros)) {
      // si w sigue en otro tramo por ese extremo y es v el que acaba ahí, w es el que pasa (si no, cada uno se quitaría del otro)
      if (sigueEn(w, p === w.a ? "a" : "b", muros) && ["a", "b"].some(k => !sigueEn(v, k, muros) && enT(v, v[k], w, muros))) continue;
      quitar.push([anillo_(cuerpoMuro(v, muros))]);
      const V = nucleoMuro(v), {u: uv, n: nv} = ejeMuro(v), h = p === w.a ? 1 : -1, s = (u[0] * nv[0] + u[1] * nv[1]) * h, [vL, vR] = carasMuro(v);
      if (N && V && Math.abs(s) > 0.2) {
        const o1 = s > 0 ? vL : V.o2, o2 = s > 0 ? V.o1 : vR; if (o1 - o2 < 0.5) break;
        const Q = (ow, ov) => cruceRectas(masN(w.a, ejeMuro(w).n, ow), u, masN(v.a, nv, ov), uv);
        // (una sola fábrica: el rectángulo entra 1 mm en la otra hoja y se lleva la línea que las separa)
        const uno = familia(w) === familia(v), x1 = uno && s < 0 ? o1 + 1 : o1, x2 = uno && s > 0 ? o2 - 1 : o2;
        apoyos.push({v, uno, r: [Q(N.o1, o1), Q(N.o1, o2), Q(N.o2, o2), Q(N.o2, o1)], linea: uno ? [Q(N.o1, x1), Q(N.o1, x2), Q(N.o2, x2), Q(N.o2, x1)] : null});
      }
      break;
    }
    for (const ab of v.aberturas || []) for (const r of huecosAbertura(v, ab)) quitar.push([anillo_(r)]);
  }
  try { if (quitar.length) reg = window.PC.difference(reg, ...quitar); } catch (e) { }
  return {reg, apoyos};
}
function franjaEje(w, o1, o2, extra) {
  const {u, n, L} = ejeMuro(w), t0 = -extra, t1 = L + extra, P = (t, o) => [w.a[0] + u[0] * t + n[0] * o, w.a[1] + u[1] * t + n[1] * o];
  return [anillo_([P(t0, o2), P(t1, o2), P(t1, o1), P(t0, o1)])];
}
function rellenaTrama(L, poli, trama, T, k, e, col) {
  if (!trama || !poli || !poli.length) return;
  if (L.trama) { const c = cajaPts(poli.flat(2)); for (const pol of poli) { caminoAnillos(L, pol, T); L.trama(trama, c, e); } return; }      // DWG: una trama de verdad
  const caja = cajaPts(poli.flat(2)), lin = lineasTrama(trama, caja, e); if (!lin) return;
  for (const pol of poli) {
    caminoAnillos(L, pol, T); L.save(); L.clip();
    for (const [a, b, lw, c] of lin) { L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(Math.max(lw || 0.05, 0.05) * k * FAC.grosor, null, col || (c && c.length ? c : [0, 0, 0]), true); }
    L.restore();
  }
}
function lineaRecortada(L, a, b, poli, T, lw, col) {
  for (const pol of poli) { caminoAnillos(L, pol, T); L.save(); L.clip(); L.moveTo(T(a)); L.lineTo(T(b)); L.stroke(lw, null, col, true); L.restore(); }
}
// geometría de las capas de cada muro (tramas y líneas entre capas), en caché: no se rehace mientras los muros no cambien
const CACHE_CAPAS = new Map();
function geoCapas(muros) {
  const clave = JSON.stringify(muros.map(w => [w.id, w.a, w.b, w.e, w.alin, w.comp, w.capas, w.aberturas, w.camaras]));
  if (CACHE_CAPAS.has(clave)) return CACHE_CAPAS.get(clave);
  const out = new Map(), R = new Map();
  for (const w of muros) if (capasMuro(w)) R.set(w, regionMuro(w, muros));
  const pc = (f, ...x) => { try { return window.PC[f](...x); } catch (e) { return x[0]; } };
  for (const w of muros) {
    const capas = capasMuro(w); if (!capas) continue;
    const {reg, apoyos} = R.get(w), N = nucleoMuro(w), ext = 2 * (+w.e || MURO.e) + 50, franjas = [], lineas = [];
    const mios = apoyos.map(a => [anillo_(a.r)]), ajenos = [...R.values()].flatMap(r => r.apoyos.filter(a => a.v === w).map(a => [anillo_(a.r)]));
    const regN = mios.length ? pc("union", reg, ...mios) : reg, regA = ajenos.length ? pc("difference", reg, ...ajenos) : reg;
    const sinL = [...R.values()].flatMap(r => r.apoyos.filter(a => a.v === w && a.linea).map(a => [anillo_(a.linea)])), regL = sinL.length ? pc("difference", regN, ...sinL) : regN;      // la hoja, con sus apoyos; el acabado, sin los de los que llegan
    const {u, n, L: Lw} = ejeMuro(w), juntas = [];
    capas.forEach((c, i) => {
      const esN = i >= N.i && i <= N.j;
      let poli; try { poli = window.PC.intersection(esN ? regN : regA, franjaEje(w, c.o1, c.o2, ext)); } catch (x) { return; }
      franjas.push({m: c.m, poli});
      const P = DESPIECE[c.m];
      if (P) for (let t = P; t < Lw - 1; t += P) juntas.push({poli, a: [w.a[0] + u[0] * t + n[0] * (c.o1 + 5), w.a[1] + u[1] * t + n[1] * (c.o1 + 5)], b: [w.a[0] + u[0] * t + n[0] * (c.o2 - 5), w.a[1] + u[1] * t + n[1] * (c.o2 - 5)]});
    });
    for (let i = 1; i < capas.length; i++) { const o = capas[i].o1; lineas.push({a: [w.a[0] - u[0] * ext + n[0] * o, w.a[1] - u[1] * ext + n[1] * o], b: [w.a[0] + u[0] * (Lw + ext) + n[0] * o, w.a[1] + u[1] * (Lw + ext) + n[1] * o], reg: i >= N.i && i <= N.j + 1 ? regL : regA}); }
    out.set(w, {reg, franjas, lineas, juntas});
  }
  if (CACHE_CAPAS.size > 40) CACHE_CAPAS.clear();
  CACHE_CAPAS.set(clave, out);
  return out;
}
// capas de los muros en detalle: tramas de cada capa y líneas entre capas (el contorno lo pinta pintaMuros encima)
function pintaCapasMuros(L, lista, T, k, e, opDe) {
  const muros = lista.filter(o => o.t === "muro" && !o._oculto && dist(o.a, o.b) > 1e-6);
  if (!muros.some(w => usaCapas(w, e))) return;
  const G = geoCapas(muros);
  for (const w of muros) {
    if (!usaCapas(w, e)) continue;
    const op = (opDe && opDe(w)) || {}; if (op.oculto) continue;
    const g = G.get(w); if (!g) continue;
    const col = op.color || null, nivel = detalleDe(w, e);
    for (const f of g.franjas) {
      if (nivel === "detallado" && DESPIECE[f.m]) continue;                          // las piezas se dibujan con sus juntas
      rellenaTrama(L, f.poli, tramaEn(f.m, nivel), T, k, e, col);
    }
    // recrecido (parte de espesor variable del muro): con la trama de su hoja principal
    if (w.recrecido && w.recrecido.length) { const cp = capasMuro(w), prin = cp ? cp.reduce((a, b) => b.e > a.e ? b : a).m : null; if (prin) for (const r of w.recrecido) if (r.length > 2) rellenaTrama(L, [[anillo_(r)]], tramaEn(prin, nivel === "detallado" ? "intermedio" : nivel), T, k, e, col); }
    if (nivel === "detallado") for (const j of g.juntas) lineaRecortada(L, j.a, j.b, j.poli, T, 0.05 * k * FAC.grosor, col || [0, 0, 0]);
    for (const x of g.lineas) lineaRecortada(L, x.a, x.b, x.reg, T, 0.05 * k * FAC.grosor, col || [0, 0, 0]);
  }
}

/* ---- polígonos cerrados con material: núcleo y franja de acabado por dentro de todo el perímetro */
function anilloObj(o) {
  if (o.t === "rect") { const p = poliAprox(rectAPoli(o)); return p.map(q => [q[0], q[1]]); }
  if (o.t === "polilinea" && o.cerrada) { const p = poliAprox(o); return p && p.length > 2 ? p.map(q => [q[0], q[1]]) : null; }
  if (o.t === "poligono") return o.v.map(q => [q[0], q[1]]);
  return null;
}
function bandasPoli(o) {
  const v = anilloObj(o); if (!v) return null;
  const base = [[anillo_(v)]], a = o.acabado, d = a && +a.e > 0 ? +a.e : 0;
  if (!d) return {nucleo: base, acabado: null};
  const tiras = [];
  for (let i = 0; i < v.length; i++) {
    const p = v[i], q = v[(i + 1) % v.length], L0 = dist(p, q); if (L0 < 1e-6) continue;
    const u = [(q[0] - p[0]) / L0, (q[1] - p[1]) / L0], n = [-u[1], u[0]];
    tiras.push([anillo_([[p[0] - n[0] * d, p[1] - n[1] * d], [q[0] - n[0] * d, q[1] - n[1] * d], [q[0] + n[0] * d, q[1] + n[1] * d], [p[0] + n[0] * d, p[1] + n[1] * d]])]);
  }
  try {
    const banda = window.PC.intersection(base, window.PC.union(...tiras));
    return {nucleo: window.PC.difference(base, banda), acabado: banda};
  } catch (e) { return {nucleo: base, acabado: null}; }
}
// pinta material y acabado de un polígono cerrado (en detalle); devuelve true si lo ha pintado
function pintaMaterialPoli(L, o, T, k, e, op) {
  if (!o.material && !o.acabado) return false;
  const nivel = detalleDe(o, e); if (nivel === "sencillo") return false;
  const b = bandasPoli(o); if (!b) return false;
  const col = (op && op.color) || null;
  if (o.material) rellenaTrama(L, b.nucleo, tramaEn(o.material, nivel), T, k, e, col);
  if (b.acabado) {
    if (o.acabado.m) rellenaTrama(L, b.acabado, tramaEn(o.acabado.m, nivel), T, k, e, col);
    for (const pol of b.nucleo) { caminoAnillos(L, pol, T); L.stroke(0.05 * k * FAC.grosor, null, col || [0, 0, 0], true); }
  }
  return true;
}
// texto de la composición (para Object Info, el cuadro de superficies y las mediciones)
function textoCapas(capas) { return (capas || []).map(c => material(c.m).n + " " + String(Math.round(c.e * 10) / 10).replace(".", ",")).join(" · "); }
if (typeof window !== "undefined") Object.assign(window, {MAT, NIVELES, material, tipoMuro, tipoForjado, capasMuro, detalleDe, bandasPoli, pintaMaterialPoli, pintaCapasMuros});
