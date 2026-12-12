# ADR 0010 · Diseño v4 «Pilas suave»: pastel, formas redondeadas y Túnel oscuro suave

Estado · Aceptada (valores finales los fija V4-SISTEMA, TMP-72, y la titular los firma al integrar)  
Fecha y responsable · 2026-12-10 00:30 GYE · titular T-3  
Ticket · TMP-72 (V4-SISTEMA), TMP-73 (MARCA-V3), TMP-74 (NOCHE-V4)  
Sustituye en parte a [0005](0005-direccion-visual-v2.md) (color, radios, Newsreader) y cierra el pendiente de color de Línea 1 de [0009](0009-marca-pilas.md).

## Contexto

El propietario vio la propuesta B del concurso v3 (no pudo abrir la A) y la rechazó:
- colores chillones (ciruela, amarillo chaleco) que de noche hacen ruido;
- un móvil «horrible»;
- botones desproporcionados (sincronización enorme, «Volver a la lista» enorme);
- subrayado rojo bajo el botón activo y una raya roja junto al logo, que lee como hecho por IA;
- un modo oscuro que descarta.

Pide una UI suave y pastel, al estilo de su app DePaso (`UI-Reference-V2/`, no versionada). El juez independiente (T-83) dio ganadora a A (80/73) por su gramática de línea y estación. El feedback del propietario manda sobre la paleta y las formas; de A se conserva la idea de línea como firma y de B, el tren-toggle con riel y boca de túnel. Razones completas en [audits/idea-feedback-ui-v4-2026-12-10.md](../orchestration/audits/idea-feedback-ui-v4-2026-12-10.md).

## Decisión

- **Lenguaje base DePaso adaptado a Pilas.** La identidad ferroviaria la ponen la mascota-tren, la línea de estaciones y los códigos en monoespaciada.
- **Claro pastel.**
  - Base: fondo crema `#F8F8F5`, superficie `#FFFFFF`, elevada `#F2F1EC`, líneas `#E5E4DE`/`#D4D3CC`, tinta `#1F211F`/`#5F635E`.
  - Estados suaves:
    - activo y positivo, verde señal pastel;
    - ámbar `#FEF6E4`/`#8A530B`;
    - peligro `#FDEEEC`/`#A53129`;
    - informativo, azul de la Línea 1 aclarado.
  - Acción principal en grafito `#222222`.
- **Rojo Metro `#E6223D` solo en la marca.** Nunca como subrayado, raya lateral ni relleno grande. Crítico = peligro suave + octágono + palabra.
- **Túnel = oscuro suave.**
  - Fondo `#151618`, superficie `#1F2023`, elevada `#282A2E`, bordes blancos al 4–8 % y texto `#F5F5F7`/`#9E9FA6`.
  - Estados translúcidos y acción principal en verde pastel.
  - En móvil, Túnel también agranda los objetivos de campo.
  - El oscuro v3 queda retirado.
- **Formas.**
  - Radios: 8 (chips), 12 (botones y campos), 16 (tarjetas pequeñas), 20–24 (tarjetas y hojas), 999 (pastillas y barra inferior).
  - Sombra solo en lo flotante.
- **Botones.**
  - Alturas: 32, 36, 40 y 48 px (principal en móvil). Las teclas de 56–64 px son solo para Inspección en Túnel.
  - Botón de icono de 36/40 px con área de toque ≥ 44.
  - «Volver» es una pastilla fantasma de 36 px.
- **Cabecera compacta** (56/52 px).
  - Logo a la izquierda. A la derecha: indicador de sincronización, campana de avisos (la de AVISOS, TMP-69, con contador por rol), tren-toggle y rol.
  - Navegación en pastillas en escritorio y barra inferior flotante en móvil.
- **Indicador de sincronización.**
  - Barras de señal 1→2→3 en bucle mientras sincroniza.
  - Visto dibujado al quedar al día.
  - Estados de sin señal y de pendientes con insignia.
  - Popover con el desglose de la cola.
- **Tipografía.**
  - Geist en todo y Geist Mono en códigos, horas y cifras. Newsreader se retira de la UI.
  - Mínimos: 14 px en interfaz y 16 px en campo.
- **Patrones nuevos.**
  - Barra flotante «En curso».
  - Barra de progreso de estados con la mascota encima.
  - Avisos emergentes con mascota.
  - Minilínea de estaciones en el detalle.
  - Minimapa y zoom en la unifilar de Noche.
- **Línea 1 por tema.**
  - Claro: azul oficial `#244376` (5,45:1 medido en v3).
  - Túnel: azul aclarado con contraste ≥ 3:1 sobre `#1F2023`, porque `#244376` da 1,78:1.
  - V4-SISTEMA fija el valor medido.
- **Movimiento** sin cambios respecto a 0005: curva maestra, transiciones direccionales y muelles de `motion`. Se acepta el peso medido de `motion` (52 KB gzip, acta de TMP-54).

## Enmienda · base A (propietario, 10-dic 00:45)

El propietario abrió la propuesta A y la prefiere como base. Coincide con el juez (80/73).

- **De A se toma la estructura y la interacción:**
  - la línea con estaciones como firma (filtros de Mi turno, minilínea por fila, cadena de entrega, punto actual de la inspección);
  - el panel de plazo y siguiente acción;
  - la barra de 56 px con menú único de rol y apariencia;
  - la escala de botones 32/36/44 (56/64 en campo);
  - el atrás que nombra el destino;
  - Archivo para titulares, si se empaqueta en local; si no, Geist.
- **Se sustituye por v4:**
  - la barra roja bajo la pestaña activa, por una pastilla pastel;
  - el granate del crítico, por el peligro suave con octágono;
  - el chaleco del oscuro, por el verde pastel;
  - la paleta saturada, por la pastel.
- **Rojo Metro:** solo en el logo, en la línea «Ahora» y en el punto actual, siempre como trazo fino.

## Enmienda · navegación de tres destinos (titular, 10-dic 00:50; sustituida por ADR 0011: Trabajos · Cumplimiento · Más)

Lo pide la auditoría TMP-67 §4. El parche de Mi turno rompía la barra con 7 destinos (dictamen de TMP-58).

- **Destinos:** Mi turno, Noche y Cumplimiento, más «Más».
- **«Más»** reúne Importar, Qué auditar, Búsqueda, Asistente, apariencia y rol, y las galerías.
- **Inspección y Entrega** se abren por ID desde un trabajo. Sin trabajo elegido, muestran una lista para elegir.

## Enmienda · línea «Ahora» en rojo Metro (titular, 10-dic 03:00)

La línea «Ahora» de la unifilar pasa al rojo Metro como trazo fino de 1 px (`--color-ahora-trazo`, que apunta a `--color-marca`). Es la única excepción funcional a «el rojo Metro es solo marca»: marca el instante presente, no un estado ni un aviso. El rótulo «Ahora» sigue en `--color-ahora`, que da AA como texto en los dos temas. El trazo da al menos 3:1 sobre la superficie y el fondo de claro y Túnel (`contornos.spec.ts`). Aplicado en V4-SISTEMA-FIX (TMP-72).

## Consecuencias y evidencia

- Los tokens conservan sus nombres y cambian de valor: las pantallas heredan sin tocarse. Lo que no herede, lo rehacen las piezas de pantalla sobre las primitivas de `apps/web/src/ui/`.
- El propietario revisa en la app real, por el túnel de Cloudflare, en la ruta `/sistema`. Los artifacts quedan como apoyo, porque el de la A no le cargó.
- Alternativa descartada: integrar la A tal cual. Gana por criterio técnico, pero mantiene la paleta saturada que el propietario rechaza.
- Reconsiderar si el contraste AA no se cumple con la paleta pastel en algún par: se oscurece el texto, nunca el fondo.

## Valores finales medidos · V4-SISTEMA (TMP-72, borrador para la firma de la titular)

Valores en `docs/diseno/tokens.css`, medidos con `node docs/diseno/contraste.mjs` (206 pares, 0 fallos):

| Rol | Claro (Planificación) | Túnel (oscuro suave) |
| --- | --- | --- |
| Fondo / superficie / elevada / hundida | #f8f8f5 / #ffffff / #f2f1ec / #eeede7 | #151618 / #1f2023 / #282a2e / #18191c |
| Línea / línea suave / línea de control | #d4d3cc / #e5e4de / #80847e | #313235 / #28292c / #7c7e86 (blanco al 8 % y 4 % compuestos) |
| Tinta / suave / tenue | #1f211f / #5f635e / #676b65 | #f5f5f7 / #a3a4ab / #8e9098 |
| Acción principal y texto encima | #222222 y #ffffff (15,91:1) | #b8e96c y #121b0d (12,55:1) |
| Activo (fondo / texto / borde) | #dff3bc / #16331f / #b8df82 | #2e3036 / #f5f5f7 / #3a3c42, icono #b8e96c |
| Enlace y acento en texto | #26603b (7,00:1 sobre crema) | #b8e96c |
| Conflicto (ámbar suave) | #fef6e4 / #8a530b / #f2d694 | #3d362a / #f7d78c / #4f4430 |
| Bloqueado (peligro suave) | #fdeeec / #a53129 / #f4c4be | #3d2c2e / #f9b4b4 / #553536 |
| Aprobado (positivo) | #ecf7db / #1e4627 / #b8df82 | #333a2d / #d5f3a3 / #424d33 |
| Pendiente (informativo) | #e9eef7 / #244376 / #c5d3ea | #2c323d / #bccff3 / #3a4458 |
| Foco | #2f5bb5 | #8fb4ff |
| **Línea 1** (`--color-linea-1`) | **#244376**, el azul oficial (9,23:1 sobre crema) | **#8daeea**, aclarado (8,08:1 sobre #151618; el oficial daba 1,78:1) |
| Marca (solo logo y librea) | #e6223d | #e6223d |

- **Tipografía:** Geist para todo, con titular en 650 y −0,022em a 28 px (30 en Túnel). Geist Mono para códigos, horas, versiones y cifras. Mínimo de 14 px en interfaz y 16 en Túnel. Newsreader sale de la UI.
- **Formas:** radios de 8 (chips), 12 (botones y campos), 16 (tarjetas pequeñas), 24 (tarjetas y hojas; 20 los popovers) y 999 (pastillas y barra inferior). Filo de 1 px o ninguno. La sombra suave queda solo para lo flotante.
- **Botones:** 32, 36 (escritorio), 40 (táctil) y 48 (principal en el móvil). El botón de icono mide 36 y su área de toque llega a 44. «Volver» es una pastilla de 36 px. Las teclas de 56–64 quedan solo dentro de Inspección en Túnel.
- **Carcasa:** cabecera de 56 px (52 en el móvil). Lleva el logo, las pastillas de navegación y, a la derecha, el indicador, la campana, el tren y el rol. En el móvil, la navegación pasa a una barra inferior flotante en pastilla con el activo en pastilla pastel.
- **Indicador de sincronización:** botón de icono de 36 px con seis estados (al día, sincronizando, sin señal, pendientes, error y consultando). Las barras van de 1 a 3 en bucle y el visto se dibuja al quedar al día. Al pulsarlo, un popover muestra el desglose de la cola.
- **Prohibido:** ciruela, amarillo chaleco y saturados chillones. Tampoco se usan subrayados de color en el activo, rayas laterales de color, degradados decorativos ni sombras duras. `contraste.mjs` lo vigila con croma OKLCH ≤ 0,17, salvo la marca.

### Evidencia y desvíos de V4-SISTEMA


- **Contraste:** `node docs/diseno/contraste.mjs` mide 200 pares en claro y Túnel, con el vidrio compuesto sobre el peor contenido, y no da fallos. `--color-linea` deja de ser un borde de control de 3:1. Los controles se reconocen por su texto o su relleno. Los campos y las casillas que necesitan frontera usan `--color-linea-control`. Las pantallas que hoy pintan campos con `--color-linea` deben pasar a `--color-linea-control` al rediseñarse.
- **Ajustes frente al BRIEF:** la tinta suave de Túnel sube de #9e9fa6 a #a3a4ab porque la de DePaso daba 4,46:1 sobre el chip positivo. El vidrio sube al 90 % en claro y al 92 % en Túnel porque al 84–86 % la tinta suave bajaba de 4,5:1 sobre contenido oscuro. El foco pasa a #2f5bb5 porque el primer azul superaba la croma permitida.
- **Pruebas:** la máquina de estados visual del indicador tiene prueba unitaria (`apps/web/test/indicador-estado.test.ts`). Las E2E de carcasa y sincronización se actualizaron al orden de tabulación v4, al rol en chip con popover medido a 320 y 390 px, a la cabecera en una fila con `main` a todo el ancho en Túnel móvil, a Geist sin Newsreader y al indicador con desglose.
- **Marca:** la carcasa y la galería `/sistema` toman logo, mascota y tren de `apps/web/src/carcasa/marca.tsx`, que desde V4-SISTEMA-FIX r3 reexporta MARCA-V3 (`apps/web/src/marca/`). En la cabecera el tren conserva su dibujo y su toque de 44 también en Túnel, para que la fila siga en 52 px.
- **Enmienda base A, no aplicada aquí:** el menú único de rol y apariencia de A no se adopta. Con sitio (≥ 1280 px y fuera de Túnel), el rol sigue como segmentado de radios con el rótulo visible «Rol», porque seis E2E de otros cortes eligen el rol pulsando su radio. Por debajo, ya es un chip con popover. La escala de A de 32/36/44 se resuelve como 32/36/40/48 con área de toque de 44. La titular decide si la cambia al integrar.
- **Navegación:** se adopta la de main tras C-TRABAJOS (Mi turno, Noche, Cumplimiento y «Más»; Inspección y Entrega en contexto) con la piel v4: pastillas en la cabecera desde 721 px (una fila desde 1024) y barra inferior con iconos en el móvil. El tablero de ADR 0011 (Trabajos tipo Dex) llegará sobre estas mismas pastillas y primitivas.
- **Orden de la cabecera:** en escritorio, Buscar y guía siguen en la cabecera, como los integró MONTAJE (TMP-71). En el móvil queda un solo botón de búsqueda y la guía pasa a «Más» (y Ctrl+J), como pide el BRIEF §5; así cabe el tren de MARCA-V3 a 320 px. Después viene el orden del §2.
- **Objetivos de 56–64 en Túnel:** `--objetivo-min` 56 y `--objetivo-principal` 64 se aplican a todo Túnel, no solo a Inspección, porque las E2E previas de Noche (56 por trabajo) y de la barra inferior lo exigen. Los botones de la escala bajan en Túnel de escritorio a 40.
- **Rojo Metro en «Ahora»:** el trazo de 1 px usa el rojo Metro (`--color-ahora-trazo`, ver la enmienda) y el rótulo sigue en `--color-ahora`, el peligro suave (#a53129 / #f9b4b4), que da AA como texto.
- **Reflujo del dock:** con texto ampliado los destinos bajan de fila en vez de salirse. A 360 px o menos el dock se acerca al borde y aprieta el relleno, sin bajar la letra, para que en Túnel al 200 % quepa en dos filas.
- **Pendiente para las piezas de pantalla:** rediseñar Noche, Auditar, Inspección y Entrega sobre `apps/web/src/ui/`. También queda el minimapa con zoom de la unifilar, que pidió el propietario.
- **Reconsiderar** si el jurado lee el pastel como poco serio para seguridad ferroviaria, o si en el túnel real el oscuro suave no basta con brillo bajo.

## Enmienda · 11-dic, 01:20 GYE

En Túnel, los controles de escritorio y tableta (desde 721 px) miden 44 px como máximo. Los 56–64 px quedan solo en el teléfono: Inspección de campo y barra inferior. Motivo: el propietario vio botones enormes en modo oscuro (feedback v6 y v7), y PULIDO-PANTALLAS (TMP-166) midió 363 controles de más de 44 px en escritorio.
