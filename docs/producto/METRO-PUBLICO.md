# Metro de Quito · referencias públicas para Pilas

**TMP-65 · METRO-PUBLICO · Consulta de todas las fuentes: 10 de diciembre de 2026 (hora de Quito, UTC−05:00).** Cada cifra operativa se atribuye a su publicación. Las estimaciones, observaciones visuales y propuestas para Pilas se indican como tales.

**Para el pitch.** La Línea 1 conecta 15 estaciones en 34 minutos, con unos 22 km de trazado subterráneo. En su tercer aniversario, el Metro reportó más de 180 millones de viajes acumulados y alrededor de 230 000 viajes diarios en promedio. Pilas muestra cómo el supervisor puede verificar el trabajo de varias empresas, documentar un hallazgo en campo y mantener bloqueada una aprobación mientras siga abierto un hallazgo crítico. La primera frase describe el servicio publicado. La última describe el alcance de la demo. [Metro de Quito, horarios y estaciones](https://metrodequito.gob.ec/estaciones/) · [Metro de Quito, tercer aniversario, 01/12/2026](https://metrodequito.gob.ec/tercer-aniversario/)

## Línea 1

### Recorrido e integraciones

La web de pasajeros publica **22 km**. Una nota técnica de EPMMQ de 2020 describe **22,6 km**. La ficha del proyecto del banco de desarrollo CAF confirma que el trazado comercial es subterráneo. Para presentar la escala, «unos 22 km» es coherente con la comunicación actual. La extensión a La Ofelia tiene estudios definitivos publicados en 2026 y queda fuera del recorrido en servicio de este fixture. [Estaciones](https://metrodequito.gob.ec/estaciones/) · [Nota técnica de pruebas de trenes](https://metrodequito.gob.ec/movimiento-de-trenes-en-talleres-y-cocheras/) · [CAF, banco de desarrollo, ficha de Línea 1](https://www.caf.com/es/quienes-somos/proyectos/cfa008949-primera-linea-del-metro-de-quito/) · [Entrega de estudios para La Ofelia](https://metrodequito.gob.ec/entrega-estudios-ofelia/)

**Estimación para dibujar el unifilar.** Las posiciones de la tabla y del [fixture](../../fixtures/publicos/estaciones-linea-1.json) son la suma de las distancias entre paradas desde Quitumbe, dividida por los **21 822 m** que suman los 14 tramos de la tabla que publicó El Universo y atribuyó a EOMMT. Así se conserva la separación relativa entre paradas. Los puntos van de 0 a 1, redondeados a cuatro decimales, y sirven para dibujo esquemático. Su origen es distancia aproximada entre estaciones, con alcance distinto del kilometraje de infraestructura. El mapa oficial advierte que sus distancias están fuera de escala. [Orden y nombres oficiales](https://metrodequito.gob.ec/estaciones/) · [El Universo, distancias por tramo atribuidas a EOMMT](https://www.eluniverso.com/noticias/ecuador/tramos-mas-largos-y-cortos-metro-quito-pasajeros-nota/)

| Orden sur–norte | Estación | m acumulados | Posición | Integraciones identificadas |
| ---: | --- | ---: | ---: | --- |
| 1 | Quitumbe | 0 | 0,0000 | Acceso directo a Trolebús y Ecovía. Terminal Terrestre Quitumbe (buses interprovinciales y otros corredores). |
| 2 | Morán Valverde | 1 989 | 0,0911 | — |
| 3 | Solanda | 4 051 | 0,1856 | — |
| 4 | Cardenal de la Torre | 4 865 | 0,2229 | — |
| 5 | El Recreo | 7 022 | 0,3218 | Acceso directo a Trolebús, Ecovía y buses alimentadores. |
| 6 | La Magdalena | 8 865 | 0,4062 | Estación multimodal. Ruta 3 del Corredor Sur Occidental. |
| 7 | San Francisco | 11 606 | 0,5318 | — |
| 8 | La Alameda | 13 316 | 0,6102 | Trolebús en superficie, a pie. |
| 9 | El Ejido | 14 340 | 0,6571 | Trolebús en superficie, a pie. |
| 10 | Universidad Central | 15 710 | 0,7199 | Estación multimodal. Corredor Sur Occidental en el sector Seminario Mayor, a pie (fuente secundaria). |
| 11 | La Pradera | 16 800 | 0,7699 | — |
| 12 | La Carolina | 17 718 | 0,8119 | — |
| 13 | Iñaquito | 19 257 | 0,8825 | — |
| 14 | Jipijapa | 20 636 | 0,9457 | — |
| 15 | El Labrador | 21 822 | 1,0000 | Acceso directo a Trolebús y alimentadores. Bus de conexión a la Ecovía en Río Coca. |

La raya corresponde a integraciones sin referencia en este relevamiento. La guía oficial clasifica como multimodales **Quitumbe, El Recreo, La Magdalena, Universidad Central y El Labrador**. En septiembre de 2024 se abrieron accesos directos en Quitumbe, El Recreo y El Labrador. Para las paradas a pie se cruzaron las paradas de la empresa municipal con la guía de integración de un sitio independiente. El fixture incluye las fuentes por estación. [Guía oficial, p. 4](https://metrodequito.gob.ec/wp-content/uploads/2021/01/Guia-de-Uso-Metro.pdf#page=4) · [Metro de Quito, apertura de accesos](https://metrodequito.gob.ec/accesos-multimodales/) · [Quito Informa, paradas de Trolebús](https://www.quitoinforma.gob.ec/2025/07/14/cinco-paradas-del-trolebus-entran-en-rehabilitacion-y-se-suman-a-las-36-ya-mejoradas/) · [MetroQuito.com, conexiones de superficie](https://metroquito.com/integraciones/)

La integración física permite transbordar entre sistemas. **Quito Nos Mueve** sirve para gestionar la Cuenta Ciudad y planificar viajes por Metro, Trolebús y Ecovía. La nota de apertura de los accesos describe validaciones por subsistema. Para mencionar la conexión en el pitch basta con hablar de transbordos y limitar la cifra tarifaria a la tarifa del Metro publicada en el boletín. [Metro de Quito, accesos multimodales](https://metrodequito.gob.ec/accesos-multimodales/) · [Metro de Quito, Quito Nos Mueve](https://metrodequito.gob.ec/quito-nos-mueve/)

### Horario de pasajeros y frecuencia

| Día de servicio | Horario habitual, hora de Quito |
| --- | --- |
| Lunes a viernes | 05:30–23:00 |
| Sábado | 07:00–23:00 |
| Domingo y feriados | 07:00–22:00 |

**Frecuencias de referencia publicadas.** Cada 5 minutos en pico (06:30–10:00 y 17:00–20:00) y cada 8 minutos en valle (10:00–17:00 y 20:00–cierre). Son las franjas que aparecen en la página y en el boletín. Para el primer tramo de la mañana y los ajustes por fecha, esas fuentes solo permiten afirmar el horario general y las franjas publicadas. [Horarios y estaciones](https://metrodequito.gob.ec/horarios-estaciones/) · [Boletín estadístico de agosto de 2026, p. 37](https://metrodequito.gob.ec/wp-content/uploads/2026/09/26-09-21-Boletin-Estadistico-09-2026.pdf#page=37)

**Inferencia para Pilas.** De 23:00 a 05:30 hay 6 h 30 min entre horarios comerciales en una noche que une dos días laborables ordinarios. Ese intervalo aporta contexto para una **ventana simulada**. La hora efectiva de intervención requiere confirmación del operador para la fecha y el trabajo. Un anuncio de agosto de 2026 ilustra por qué conviene cargar excepciones por fecha: los últimos trenes de un sábado especial salieron de las cabeceras a las 02:00 del domingo. [Horarios y estaciones](https://metrodequito.gob.ec/horarios-estaciones/) · [Metro de Quito, horario especial del 29/08/2026](https://metrodequito.gob.ec/extension-horario-29agosto/)

### Accesibilidad e inclusión

- **Estaciones.** Quito Informa documenta ascensores, escaleras mecánicas, recorridos podotáctiles, señalización braille y megafonía. En los trenes hay plazas para sillas de ruedas, asientos prioritarios, botoneras con braille y avisos sonoros. [Municipio, accesibilidad en estaciones](https://www.quitoinforma.gob.ec/2023/01/04/5-de-enero-al-metro-como-programar-sus-viajes/) · [Metro de Quito, accesibilidad en trenes](https://metrodequito.gob.ec/movimiento-de-trenes-en-talleres-y-cocheras/)
- **Derechos y atención.** El boletín publica USD 0,45 de tarifa base, USD 0,22 de tarifa reducida para niñas, niños y adolescentes de 5 a 17 años y personas mayores según la categoría publicada, y USD 0,10 para personas con discapacidad. La guía de soporte contempla animales de asistencia identificados y acompañamiento del personal. [Boletín, p. 37](https://metrodequito.gob.ec/wp-content/uploads/2026/09/26-09-21-Boletin-Estadistico-09-2026.pdf#page=37) · [Soporte para tu viaje](https://metrodequito.gob.ec/soporteviajes/)
- **Viaje combinado y convivencia.** La guía de soporte informa que las bicicletas y los scooters se admiten entre las 10:00 y las 16:00 en el espacio reservado del primer vagón. La estrategia municipal Cero Acoso abarca el Metro y el transporte público de superficie. [Soporte para tu viaje](https://metrodequito.gob.ec/soporteviajes/) · [Metro de Quito, convenio Cero Acoso](https://metrodequito.gob.ec/convenio-estrategia-cero-acoso/)
- **Inferencia para la demo.** Un ascensor indisponible permite explicar el impacto propio de un hallazgo en el viaje de una persona con movilidad reducida. Si se usa como ejemplo, se puede mostrar en una estación ficticia y seguir la intervención hasta la verificación del supervisor. [Municipio, accesibilidad en estaciones](https://www.quitoinforma.gob.ec/2023/01/04/5-de-enero-al-metro-como-programar-sus-viajes/)

## Organización, supervisión y mantenimiento

**EPMMQ** es la Empresa Pública Metropolitana Metro de Quito, entidad municipal que contrata los servicios. Su estatuto de 2026 identifica la **Gerencia de Supervisión Técnica y Seguridad Ferroviaria**, con las direcciones de Supervisión Técnica y de Seguridad Técnica y Riesgos Ferroviarios, y una **Gerencia de Mantenimiento e Ingeniería** diferenciada. **EOMMT** es la empresa operadora constituida por Metro de Medellín (Colombia) y Transdev (Francia). El contrato de operación se suscribió en noviembre de 2022 y el PCC (Puesto de Control Central) monitorea la operación y coordina la respuesta. [Estatuto y organigrama, pp. 10–13](https://metrodequito.gob.ec/wp-content/uploads/2026/09/res._no._depmmq-dir-ext-2026-001.pdf#page=10) · [Quito Informa, firma de operación](https://www.quitoinforma.gob.ec/2022/11/30/el-metro-de-quito-iniciara-el-proceso-de-puesta-en-marcha-desde-el-21-diciembre-de-2022/) · [Metro de Quito, coordinación desde PCC](https://metrodequito.gob.ec/protocolos-seguridad/)

| Empresa o consorcio | Cobertura publicada por EPMMQ | Fin de cobertura anunciado |
| --- | --- | --- |
| EOMMT | Operación y estaciones. El cuadro de adjudicación identifica recaudo, escaleras, ascensores y luminarias. | Nov. 2028 |
| CAF | Material rodante, incluida la intervención sobre ruedas indicada en el cuadro de adjudicación. Fabricante de los 18 trenes. | Oct. 2029 |
| Siemens | Energización. | Oct. 2029 |
| Alstom | Señalización ferroviaria. | Feb. 2030 |
| Consorcio Ferroviario Metro de Quito (CFMQ) | Infraestructura, superestructura, electromecánicos y telecomunicaciones (ISET). | Jun. 2031 |

La nota de firma del contrato ISET (05/06/2026) informa cobertura de **13 subsistemas**. El contrato ISET reúne infraestructura y vía, instalaciones electromecánicas y telecomunicaciones. La adjudicación documenta que el equipo de EPMMQ cubría el servicio durante la transición. El perfilado de carril adjudicado a Gallo Meda figura como un servicio específico de 2025. [Firma ISET y plazos](https://metrodequito.gob.ec/firma-contrato-iset/) · [Adjudicación ISET y alcance por empresa](https://metrodequito.gob.ec/adjudicacion-iset/) · [Informe de rendición de cuentas 2025, p. 59](https://metrodequito.gob.ec/wp-content/uploads/2026/04/2.3-Informe-narrativo-RDC.pdf#page=59)

- **Trabajo de madrugada.** El boletín de 2025 describe limpieza, inspecciones y ajustes antes de la operación de la mañana. En julio de 2024 el Metro publicó el inicio del mantenimiento tipo B en unidades que alcanzaron 120 000 km. Es un antecedente público fechado que ilustra cómo se programan intervenciones por uso. [Boletín de septiembre de 2025, p. 23](https://metrodequito.gob.ec/wp-content/uploads/2025/09/25-09-17-Boletin-Estadistico-09-2025.pdf#page=23) · [Inicio de mantenimiento tipo B](https://metrodequito.gob.ec/mantenimiento-120-km/)
- **Seguridad.** EPMMQ publicó en agosto de 2026 que cuenta con 11 procedimientos de atención de emergencias, coordinación con ECU 911 y 41 simulacros acumulados hasta entonces. El PCC monitorea estaciones y trenes. [Metro de Quito, procedimientos de seguridad](https://metrodequito.gob.ec/protocolos-seguridad/)
- **20/04/2026, interrupción del servicio.** EPMMQ comunicó una incidencia técnica de comunicaciones y una suspensión preventiva. El servicio se reinició por tramos y se recuperó por completo el mismo día. En su comunicado califica el hecho como aislado y desvinculado de los mantenimientos programados. Para el pitch, sirve como ejemplo del impacto que tiene una decisión de seguridad sobre el servicio. [Suspensión preventiva](https://metrodequito.gob.ec/suspension-temporal-pcc/) · [Reanudación parcial y alcance de la incidencia](https://metrodequito.gob.ec/operacion-moran-labrador/) · [Reanudación completa](https://metrodequito.gob.ec/operacion-completa-pcc/)
- **UT 16, 2023–2025.** Un incidente en pruebas el 25/11/2023 dejó fuera de servicio esa unidad. El Metro informó de la reparación con CAF y más tarde comunicó su reincorporación. [Avance de reparación](https://metrodequito.gob.ec/avances-ut-16/) · [Reincorporación de la UT 16](https://metrodequito.gob.ec/ut-16/)

**Inferencia de producto.** La distribución de responsabilidades da contexto a tres acciones de la demo: el mantenedor registra el trabajo y la evidencia, el operador recibe la entrega y el supervisor verifica y aprueba según el flujo de Pilas. La secuencia de la demo representa el reto del equipo. Las notas de prensa sustentan el contexto institucional, mientras que los detalles del flujo pertenecen al producto. [Metro de Quito, firma ISET](https://metrodequito.gob.ec/firma-contrato-iset/)

## Identidad visual de referencia

**Identidad publicada.** EPMMQ informó en 2019 que adoptó una adaptación del símbolo del Trolebús para unificar la imagen del transporte integrado. El identificador consta de dos trazos angulares y la palabra Metro. En la web de 2026, la cabecera usa una versión blanca del signo Metro junto a la firma de la Alcaldía. [Metro de Quito, anuncio de identidad](https://metrodequito.gob.ec/metro-de-quito-se-suma-a-la-imagen-del-sistema-integrado-de-transporte/) · [Cabecera vigente](https://metrodequito.gob.ec/)

| Muestra | Hex | Procedencia y método |
| --- | --- | --- |
| Logo Metro, versión roja horizontal | `#E3152D` | RGB opaco con mayor frecuencia en el [PNG horizontal oficial](https://metrodequito.gob.ec/wp-content/uploads/2021/01/Logo-Metro-Rojo-Horizontal-300x66.png). |
| Logo Metro, publicación de adopción | `#E7263B` | Rojo más frecuente entre los píxeles opacos del [PNG de la nota de 2019](https://metrodequito.gob.ec/wp-content/uploads/2019/11/LOGO-actual.png). |
| Logo Metro en cabecera | `#FFFFFF` | Blanco opaco del signo a la izquierda en el [PNG de cabecera](https://metrodequito.gob.ec/wp-content/uploads/2026/09/Logo-Metro-Quito-blanco-portada.png). |
| Web de horarios | `#204784` · `#303B4D` · `#2D7EF7` | Azul de títulos y fondo del botón activo, gris de texto y acento. Estilos computados del DOM para los dos primeros y variable CSS del módulo Horarios para el tercero. [Horarios y estaciones](https://metrodequito.gob.ec/horarios-estaciones/) |
| Web de portada | `#28367F` · `#1275BB` · `#6EBCE9` · `#E52330` | Azul, azul secundario, celeste y rojo declarados en el CSS del módulo «Metro en cifras». [Portada oficial](https://metrodequito.gob.ec/) |

**Tipografía y tono observados.** Montserrat con respaldo `sans-serif` en la web. El navegador devolvió peso 800 para el título de Horarios, 600 para su botón activo y 400 para el contenedor del texto. Se verificó esa familia en los estilos de la web. La tipografía del logotipo y una guía normativa de marca quedan sin confirmar. El tono de servicio es directo, en segunda persona y con indicaciones concretas. En noticias de incidencias, el tono pasa a institucional y explica la decisión y el estado del servicio. [Horarios y estaciones](https://metrodequito.gob.ec/horarios-estaciones/) · [Soporte para tu viaje](https://metrodequito.gob.ec/soporteviajes/) · [Aviso de suspensión](https://metrodequito.gob.ec/suspension-temporal-pcc/)

**Aplicación a Pilas.** Los hex de la tabla caracterizan versiones y superficies públicas observadas. Para la marca propia, la referencia más distintiva del tren es la combinación de ventana negra, marco claro y banda roja facetada. [Foto frontal en estación](https://imagenes.teleamazonas.com/files/og_thumbnail/uploads/2025/05/16/6827b4118e15e.jpeg)

## Tren CAF MQ117

**Dato público.** El portal ecuatoriano de contratación identifica **marca CAF, modelo MQ117** en la respuesta a la pregunta 86. La fabricante española **Construcciones y Auxiliar de Ferrocarriles** suministró **18 trenes eléctricos de seis coches**, de aproximadamente **109 m por tren**. La nota contemporánea de CAF y el anuncio municipal de recepción de la última unidad lo corroboran. CAF, banco de desarrollo, aparece en las fuentes del proyecto por su papel como financiador. [SERCOP, pregunta 86](https://www.compraspublicas.gob.ec/ProcesoContratacion/compras/PC/pregunta.cpe?id=zmEA5nB-8BwS1by5ki5f9pp80kxmtYOPKBqlRoN6QPo%2C&pagina=18) · [Comunicado del fabricante, CNMV, 15/07/2016](https://www.cnmv.es/webservices/verdocumento/ver?e=UAerq4yEfLnkKt1eyLjeAKfqoTZheLsWaW8eg8EG1exQSRh0dt1K2vXNhAR3mLSV#page=1) · [Quito Informa, recepción de la última unidad](https://www.quitoinforma.gob.ec/2020/12/08/el-ultimo-de-los-18-trenes-del-metro-de-quito-llego-a-ecuador/) · [CAF, banco de desarrollo](https://www.caf.com/es/quienes-somos/proyectos/cfa008949-primera-linea-del-metro-de-quito/)

### Geometría de la cara para dibujar el logo

**Lectura de las fotos 01–04.** Construir alrededor de un eje vertical. La caja frontal es un rectángulo alto de hombros redondeados, coronación casi plana y esquinas inferiores que entran hacia la base. Vista de perfil, la parte alta del frente retrocede y el morro bajo sobresale discretamente. Dibujar una gran máscara oscura en forma de trapecio invertido con el borde inferior curvo, más ancha en la parte superior. Dentro de ella, arriba va la franja horizontal del destino. Debajo ocupa casi todo el ancho un parabrisas único, con un limpiaparabrisas bajo. El marco claro es fino arriba y se ensancha al bajar hacia los faros. [EPMMQ, UT 16](https://metrodequito.gob.ec/avances-ut-16/) · [Ineco, vehículo en tres cuartos](https://www.revistaitransporte.com/wp-content/uploads/2020/04/68-reportajes-quito-11.jpg) · [EPMMQ, perfil de cabina](https://metrodequito.gob.ec/soluciones-ventilacion-trenes/)

En cada esquina inferior del frente hay una placa gris inclinada con dos círculos apilados: lente roja arriba y luz blanca abajo, visible encendida en la foto 03. La banda roja de polígonos ocupa el tercio inferior, sube hacia los costados y deja una línea clara cerca de la base. El acople negro sobresale centrado por debajo. En los laterales continúan las facetas rojas de cabina y aparecen grupos de facetas azules en el resto de la unidad, bajo la línea oscura de ventanas y puertas. [Teleamazonas, faros encendidos](https://imagenes.teleamazonas.com/files/og_thumbnail/uploads/2025/05/16/6827b4118e15e.jpeg) · [EPMMQ, primer ensayo sobre rieles](https://metrodequito.gob.ec/se-cumplio-primera-etapa-de-pruebas-del-tren-del-metro-de-quito/)

**Propuesta de simplificación.** En una cuadrícula cuadrada, reservar la mitad superior de la caja para la máscara, conservar dos grupos de luces en los extremos del tercio bajo y reducir la banda roja a dos o tres facetas. A tamaños pequeños, un punto de luz por lado y una base oscura bastan para conservar la silueta. El rojo en la frente y el azul en el lateral dan continuidad entre la cara del icono y la versión con el nombre Pilas en el costado. Esta proporción es una guía de dibujo basada en perspectiva fotográfica. [Frente UT 16](https://metrodequito.gob.ec/wp-content/uploads/2025/06/25-06-10-Estado-UT-16-web.jpg) · [Costado de la primera unidad](https://metrodequito.gob.ec/wp-content/uploads/2018/11/46459337_1941661495920812_1719033417246441472_o.jpg)

### Librea muestreada

**Muestras fotográficas de la librea.** Hex obtenido con la mediana de cada canal RGB en parches de 9 × 9 píxeles. Coordenadas `(x,y)` sobre el archivo original, desde la esquina superior izquierda. La iluminación y el revelado explican la variación entre fotografías.

| Zona | Hex medido | Foto y centro del parche |
| --- | --- | --- |
| Marco claro y máscara oscura | `#E6E4D8` · `#414247` | 02, `(329,172)` y `(209,210)`. |
| Gris de placa de faros | `#8F8E8A` | 02, `(286,253)`. |
| Rojo frontal desde el andén, en sombra | `#6E2B2B` | 03, `(1055,492)`. |
| Facetas rojas iluminadas y oscuras de la cabina | `#F50B0F` · `#920210` | 04, `(556,501)` y `(439,485)`. |
| Facetas azules del costado en sombra | `#08497F` · `#183059` | 05, `(1007,373)` y `(1012,414)`. |
| Faceta azul clara del costado al sol | `#6CC7FD` | 07, `(487,214)`. |

### Ocho fotos de referencia

Originales JPEG descargados para consulta local de la diseñadora en `/var/tmp/COMPUFEST/REF-PUBLICAS/tren/`. Numeración de esta sección y de la tabla de color.

| Archivo local | Vista útil | Publicación e imagen original |
| --- | --- | --- |
| `01-frente-UT16-taller.jpg` | Casi frontal, perspectiva baja. Máscara, luces y acople. | [EPMMQ, avance UT 16](https://metrodequito.gob.ec/avances-ut-16/) · [JPEG](https://metrodequito.gob.ec/wp-content/uploads/2025/06/25-06-10-Estado-UT-16-web.jpg) |
| `02-frente-tres-cuartos-Ineco.jpg` | Frente y lateral, detalle del contorno en luz de día. | [Ineco, ITRANSPORTE](https://www.revistaitransporte.com/index.html%40p%3D3989.html) · [JPEG](https://www.revistaitransporte.com/wp-content/uploads/2020/04/68-reportajes-quito-11.jpg) |
| `03-frente-faros-anden.jpg` | Frente en andén, faros blancos encendidos y placas grises. | [Teleamazonas, nota sobre estaciones](https://www.teleamazonas.com/conozca-las-15-estaciones-que-operaran-el-metro-de-quito/) · [JPEG](https://imagenes.teleamazonas.com/files/og_thumbnail/uploads/2025/05/16/6827b4118e15e.jpeg) |
| `04-perfil-cabina-anden.jpg` | Perfil de la nariz inclinada, puerta de cabina y facetas rojas. | [EPMMQ, ventilación de trenes](https://metrodequito.gob.ec/soluciones-ventilacion-trenes/) · [JPEG](https://metrodequito.gob.ec/wp-content/uploads/2024/03/24-03-13-Ventilacion-trenes.jpg) |
| `05-costado-composicion.jpg` | Costado de la composición, bandas roja y azul y uniones entre coches. | [EPMMQ, primera etapa de pruebas](https://metrodequito.gob.ec/se-cumplio-primera-etapa-de-pruebas-del-tren-del-metro-de-quito/) · [JPEG](https://metrodequito.gob.ec/wp-content/uploads/2018/11/46459337_1941661495920812_1719033417246441472_o.jpg) |
| `06-costado-tres-cuartos-Ineco.jpg` | Vista larga del lateral y lectura de los polígonos en los coches. | [Ineco, ITRANSPORTE](https://www.revistaitransporte.com/index.html%40p%3D3989.html) · [JPEG](https://www.revistaitransporte.com/wp-content/uploads/2020/04/68-reportajes-quito-14.jpg) |
| `07-costado-azul-desembarque.jpg` | Costado de un coche intermedio al sol. Se ven facetas azules y su relación con puertas y ventanas. | [Quito Informa, entrega del último tren](https://www.quitoinforma.gob.ec/2020/12/08/el-ultimo-de-los-18-trenes-del-metro-de-quito-llego-a-ecuador/) · [JPEG](https://www.quitoinforma.gob.ec/wp-content/uploads/2020/12/6cabfb90-6646-4636-8c73-2b2e2f19f6ca.jpg) |
| `08-frentes-cocheras.jpg` | Comparación de varias cabinas y vista lateral en un mismo encuadre. | [EPMMQ, pruebas de movimiento](https://metrodequito.gob.ec/movimiento-de-trenes-en-talleres-y-cocheras/) · [JPEG](https://metrodequito.gob.ec/wp-content/uploads/2020/07/20-07-31-Movimiento-trenes-TyC-07-web.jpg) |
