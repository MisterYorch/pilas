---
name: Pilas
description: El copiloto de la noche del supervisor, suave a la vista, legible con guantes y sin red.
# Tokens normativos v4 «Pilas suave» (TMP-72, ADR 0010 en borrador). Solo los grupos colors, typography,
# rounded, spacing y components (esquema DESIGN.md de impeccable). Movimiento, sombras y objetivos táctiles van
# en docs/diseno/tokens.css y su razón en docs/diseno/SISTEMA-DE-DISENO.md.
# Cada token existe como variable --color-*, --texto-*, --radio-*, --espacio-* en docs/diseno/tokens.css.
# Valores del tema claro (Planificación); Túnel (oscuro suave): mismo nombre, valores en tokens.css.
colors:
  fondo: "#f8f8f5"
  superficie: "#ffffff"
  superficie-alta: "#f2f1ec"
  superficie-hundida: "#eeede7"
  linea: "#d4d3cc"
  linea-suave: "#e5e4de"
  linea-control: "#80847e"
  tinta: "#1f211f"
  tinta-suave: "#5f635e"
  tinta-tenue: "#676b65"
  principal: "#222222"
  principal-hover: "#363836"
  sobre-principal: "#ffffff"
  acento-texto: "#26603b"
  foco: "#2f5bb5"
  activo-fondo: "#dff3bc"
  activo-texto: "#16331f"
  activo-borde: "#b8df82"
  conflicto: "#8a530b"
  conflicto-fondo: "#fef6e4"
  conflicto-borde: "#f2d694"
  bloqueado: "#a53129"
  bloqueado-fondo: "#fdeeec"
  bloqueado-borde: "#f4c4be"
  aprobado: "#1e4627"
  aprobado-fondo: "#ecf7db"
  pendiente: "#244376"
  pendiente-fondo: "#e9eef7"
  linea-1: "#244376"
  marca: "#e6223d"
  tunel-fondo: "#151618"
  tunel-superficie: "#1f2023"
  tunel-superficie-alta: "#282a2e"
  tunel-tinta: "#f5f5f7"
  tunel-tinta-suave: "#a3a4ab"
  tunel-principal: "#b8e96c"
  tunel-sobre-principal: "#121b0d"
  tunel-linea-1: "#8daeea"
typography:
  titular:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 650
    lineHeight: 1.15
    letterSpacing: "-0.022em"
  cifra:
    fontFamily: "Geist Mono Variable, Geist Mono, ui-monospace, monospace"
    fontSize: "2.25rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "lnum, tnum, zero"
  encabezado:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.012em"
  titulo:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.25
  cuerpo:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  etiqueta:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4
  rotulo-seccion:
    fontFamily: "Geist Variable, Geist, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.04em"
  dato:
    fontFamily: "Geist Mono Variable, Geist Mono, ui-monospace, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    fontFeature: "tnum"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  pildora: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
components:
  boton-principal:
    backgroundColor: "{colors.principal}"
    textColor: "{colors.sobre-principal}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  boton-principal-hover:
    backgroundColor: "{colors.principal-hover}"
  boton-principal-movil:
    height: "48px"
    rounded: "{rounded.lg}"
  boton-principal-tunel:
    backgroundColor: "{colors.tunel-principal}"
    textColor: "{colors.tunel-sobre-principal}"
  boton-secundario:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.md}"
    height: "36px"
  boton-sm:
    height: "32px"
  boton-icono:
    rounded: "{rounded.md}"
    height: "36px"
    width: "36px"
  volver:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.pildora}"
    height: "36px"
  boton-no-disponible:
    backgroundColor: "{colors.superficie-alta}"
    textColor: "{colors.tinta-tenue}"
  pastilla-activa:
    backgroundColor: "{colors.activo-fondo}"
    textColor: "{colors.activo-texto}"
    rounded: "{rounded.md}"
  estado-conflicto:
    backgroundColor: "{colors.conflicto-fondo}"
    textColor: "{colors.conflicto}"
    rounded: "{rounded.sm}"
  estado-bloqueado:
    backgroundColor: "{colors.bloqueado-fondo}"
    textColor: "{colors.bloqueado}"
    rounded: "{rounded.sm}"
  estado-aprobado:
    backgroundColor: "{colors.aprobado-fondo}"
    textColor: "{colors.aprobado}"
    rounded: "{rounded.sm}"
  estado-pendiente:
    backgroundColor: "{colors.pendiente-fondo}"
    textColor: "{colors.pendiente}"
    rounded: "{rounded.sm}"
  respuesta-checklist:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.md}"
    height: "56px"
  tarjeta:
    backgroundColor: "{colors.superficie}"
    rounded: "{rounded.xl}"
    padding: "16px"
  barra-inferior:
    rounded: "{rounded.pildora}"
    height: "58px"
---

# Design System: Pilas

## Overview

**Creative North Star v4: "Pilas suave"** (TMP-72, ADR 0010; sustituye a «La linterna de túnel»)

El propietario rechazó la v3 por chillona, desproporcionada y con trazas de IA, y pidió el lenguaje de su app DePaso: fondo crema, tarjetas blancas sin bordes duros y muy redondeadas, pastillas, verde pastel y una barra inferior flotante. Pilas adopta ese lenguaje y pone la identidad ferroviaria en tres sitios concretos: la mascota-tren, la línea de estaciones como firma y los códigos en monoespaciada. No se copia ningún logo ni texto de DePaso.

Es una herramienta de operación: densa y calmada en Planificación (claro pastel) y grande en Modo Túnel, que ahora es un **oscuro suave** de carbón mate con estados translúcidos y la acción en verde pastel.

Rechazos confirmados (v4): ciruela, amarillo chaleco y cualquier saturado chillón; subrayado de color bajo el activo; rayas laterales de color en tarjetas o logo; degradados decorativos; sombras duras; botones gigantes. Siguen: nada de rojo/verde como único código, nada de blanco puro sobre negro puro, nada de recursos remotos.

**Key Characteristics:**
- Dos modos con el mismo vocabulario: Planificación (claro pastel) y Modo Túnel (oscuro suave, objetivos de campo grandes en el móvil).
- El activo es una **pastilla pastel**; la acción principal, un botón grafito (verde pastel en Túnel). Uno por vista.
- Geist para todo y Geist Mono para códigos, horas y cifras. Newsreader sale de la UI.
- Profundidad por capas tonales; sombra suave solo en lo flotante (cabecera de vidrio, barra inferior, barra «En curso», avisos, menús y hojas).
- Movimiento con la curva maestra y muelles de `motion` para pastillas y avisos (`docs/diseno/MOVIMIENTO.md`).
- Todo dato de demostración se marca como inventado en pantalla.

## Colors

Paleta pastel con contraste AA medido en claro y en Túnel: `node docs/diseno/contraste.mjs` (206 pares, 0 fallos) también vigila que ningún token sea ciruela, amarillo chaleco o de croma OKLCH > 0,17 (salvo el rojo de marca).

### Acción y activo
- **Grafito** (#222222, texto blanco 15,9:1): botón principal. En Túnel, **verde pastel** #b8e96c con texto #121b0d.
- **Verde señal libre** (fondo #dff3bc, texto #16331f, borde #b8df82): pestaña, pastilla y filtro elegidos; en Túnel, pastilla #2e3036 con texto claro e icono verde.
- **Verde bosque** (#26603b): enlaces y acento en texto (7,0:1 sobre crema).

### Neutral
- **Crema** (#f8f8f5) de fondo, **superficie** blanca (#ffffff) para tarjetas, **elevada** (#f2f1ec) para hover y chips neutros, **hundida** (#eeede7) solo como carril de segmentados.
- **Línea** (#d4d3cc) y **línea suave** (#e5e4de): filos decorativos de 1 px. Los controles se reconocen por su texto o su relleno; los campos de texto y casillas llevan **línea de control** (#80847e, ≥ 3:1).
- **Tinta** (#1f211f), **tinta suave** (#5f635e) y **tinta tenue** (#676b65, marcadores de posición): ≥ 4,5:1 en todas las superficies.
- **Foco** (#2f5bb5 / #8fb4ff): anillo de 2 px con 2 px de separación, ≥ 3:1.
- **Túnel:** fondo #151618, superficie #1f2023, elevada #282a2e, líneas blancas al 8 % y 4 % compuestas (#313235, #28292c), tinta #f5f5f7 y tinta suave #a3a4ab (el #9e9fa6 de la referencia daba 4,46:1 sobre el chip positivo).

### Estados (chips suaves)
- **Conflicto** ámbar suave (#fef6e4 / #8a530b / #f2d694), triángulo con exclamación.
- **Bloqueado** peligro suave derivado del rojo Metro (#fdeeec / #a53129 / #f4c4be), octágono.
- **Aprobado** positivo (#ecf7db / #1e4627 / #b8df82), círculo con visto.
- **Pendiente** informativo en el azul de la Línea 1 (#e9eef7 / #244376 / #c5d3ea), reloj.
- En Túnel, cada estado es su color al 13–14 % compuesto sobre la superficie con texto claro pastel (#f7d78c, #f9b4b4, #d5f3a3, #bccff3).

### Marca y Línea 1
- **Rojo Metro** #e6223d: solo en el logo y la librea del tren. Nunca subrayado, borde lateral ni relleno grande.
- **Línea 1:** #244376 en claro (azul oficial del diagrama) y **#8daeea** en Túnel (el oficial da 1,78:1 sobre #151618; el aclarado da ≥ 7:1). Token `--color-linea-1`.

### Named Rules
**La regla de la forma primero.** Ningún estado se comunica solo con color: forma del icono + palabra + color.

**La regla del único principal.** Una vista tiene como mucho un botón principal visible.

**La regla del pastel medido.** Ningún token nuevo entra sin pasar `contraste.mjs`, incluida su guarda de paleta.

**La regla de la verdad declarada.** Las reglas de seguridad se muestran como «regla a validar con el Metro» y los datos de la maqueta como «inventados».

## Typography

**Todo en Geist** variable (SIL OFL): títulos en 650 con interletrado ligeramente negativo, interfaz en 400–600. **Geist Mono** variable con cifras tabulares para códigos IOT, horas, versiones, contadores y cifras grandes. Ambas empaquetadas en local (subconjunto latino). Newsreader se retira de la UI (el paquete puede salir del `package.json` cuando ningún corte lo use).

### Hierarchy
- **Titular** (Geist 650, 1.75rem; 1.875rem en Túnel, 1.15, −0.022em): título de pantalla, uno por pantalla (`h1`).
- **Cifra** (Geist Mono 600, 2.25rem; 2.5rem en Túnel): la cifra que decide. Clase `.cifra`.
- **Encabezado** (Geist 650, 1.25rem; 1.375rem en Túnel): bloque (`h2`).
- **Título** (Geist 600, 1.0625rem; 1.1875rem en Túnel): tarjeta o fila (`h3`).
- **Cuerpo** (Geist 400, 1rem; 1.125rem en Túnel).
- **Etiqueta** (Geist 400, 0.875rem; 1rem en Túnel). Mínimo de interfaz: 14 px.
- **Rótulo de sección** (Geist 600, 0.875rem en mayúsculas con 0.04em).
- **Dato** (Geist Mono, 0.875rem; 1rem en Túnel).

### Named Rules
**La regla de 14 y 16.** Nada de interfaz baja de 14 px en Planificación ni de 16 px en Túnel, tampoco las etiquetas de la barra inferior a 360 px o menos: allí el dock se acerca al borde y aprieta el relleno de cada destino, pero no la letra.

**La regla de la cifra quieta.** Toda hora, contador o columna numérica usa cifras tabulares.

## Layout

- Rejilla de 4 px (`--espacio-1` a `--espacio-7`).
- **Cabecera:** 56 px en escritorio y 52 en el móvil (también en Túnel), una fila. La marca es la de MARCA-V3 (`<LogoPilas>` y el tren de riel y boca de túnel, con toque de 44). A 480 px o menos el logo queda en su símbolo y el rol en un chip con su persona, sin inicial suelta; el nombre va en su etiqueta accesible y en el popover. En el móvil hay un solo botón de búsqueda: la guía se abre desde «Más» o con Ctrl+J. Buscar, el chip de rol y los demás botones de icono dan un área de toque de 44 × 44 sin solaparse. Entre 721 y 1023 px las pastillas bajan a una segunda fila dentro de la misma cabecera.
- **Móvil (≤ 720 px):** cabecera que se va con el desplazamiento y barra inferior flotante fija; `main` usa todo el ancho y reserva abajo el alto real de la barra. Con texto ampliado los destinos pasan a otra fila en vez de salirse; a 320 × 480 en Túnel al 200 % caben en dos filas.
- **Rojo Metro:** solo en la marca y en la línea «Ahora» de la unifilar, como trazo fino de 1 px (`--color-ahora-trazo`, ≥ 3:1 en claro y Túnel). Nunca subrayado, borde lateral ni raya de estado: la compuerta de Entrega comunica su estado con el octágono, el título y una superficie suave.
- **Planificación (≥ 1024 px):** contenido flexible + columna lateral cuando la vista la tiene.
- **Reflujo:** sin desbordes a 320, 390, 768 y 1280 px, claro y Túnel (medido en las E2E y en `V4-SISTEMA/medidas-capturas.json`).

## Elevation & Depth

Plano por defecto: capas tonales (hundida → crema → blanca → elevada). Las tarjetas llevan un filo de 1 px casi invisible y ninguna sombra. La sombra suave (`--sombra-flotante`) y el vidrio solo para lo que flota.

### Shadow Vocabulary
- **Flotante** (`0 10px 30px rgb(31 33 31 / 0.08), 0 2px 8px rgb(31 33 31 / 0.05)`; en Túnel `0 12px 32px rgb(0 0 0 / 0.42), 0 2px 8px rgb(0 0 0 / 0.3)`).
- **Pastilla** (`--sombra-pildora`): la pastilla blanca de un segmentado sobre su carril.

## Shapes

- `sm` 8 px: chips.
- `md` 12 px: botones, campos y pastillas de navegación.
- `lg` 16 px: tarjetas pequeñas, carril de segmentados, botón principal móvil.
- `xl` 24 px: tarjetas, hojas y popovers (20 px).
- `pildora` 999 px: Volver, barra inferior y su destino activo, barra de progreso.

## Components

Corresponden a los niveles de [docs/diseno/MODELO-ATOMICO.md](docs/diseno/MODELO-ATOMICO.md). Los controles interactivos se construyen con `ui-sdk` (ADR 0004) y estos tokens.

Primitivas v4 en `apps/web/src/ui/` (galería viva en `/sistema`): `Boton`, `BotonIcono`, `Volver`, `Pastilla`, `Segmentado`, `Tarjeta`, `TarjetaEnlace`, `BarraInferior`, `BarraEnCurso`, `BarraProgreso` (prop `marcador`), `Aviso` (prop `ilustracion`) y `Popover`.

### Botón (átomo)
- **Escala única:** 32 (sm), 36 (md, escritorio), 40 (md táctil), 48 (principal en móvil). Teclas de 56–64 solo dentro de Inspección en Túnel.
- **Variantes:** principal (grafito; verde pastel en Túnel), secundario (blanco con filo), fantasma, suave (verde pastel) y peligro (chip suave rojo).
- **Estados:** hover tonal, foco de 2 px, pulsado a escala 0,97 (quieto con movimiento reducido), deshabilitado en elevada con tinta tenue, y carga con giro + `aria-busy` sin cambiar el ancho.
- **Botón de icono:** 36 px (40 táctil y en Túnel móvil) con área de toque ≥ 44 e insignia opcional de 14 px. Todo `Boton` amplía su área de toque a 44 con un pseudo-elemento.
- **Volver:** pastilla fantasma de 36 px con filo fino y flecha que nombra el destino («Volver a la noche»).

### Estado (átomo, `Pastilla`)
Chip suave: fondo pastel, texto oscuro del mismo tono, borde de 1 px y radio de 8; icono de forma + palabra. Variantes: neutro, activo, conflicto, bloqueado, aprobado, pendiente.

### Respuesta del checklist (molécula)
Grupo de radio nativo (`fieldset` + `legend`) con tres opciones grandes: Cumple, No cumple, No aplica. Cada una lleva icono; la elegida se marca con borde de 3 px, fondo de estado y color. «No cumple» abre el hallazgo.

### Hallazgo (organismo)
Borde de 2 px de Bloqueado si es crítico, estado con severidad, descripción, foto con hora y punto, y la consecuencia escrita («Bloquea la entrega de vía hasta que se cierre»).

### Indicador de sincronización v4 (molécula)
Botón de icono de 36 px en la cabecera. Estados (`sincronizacion/estado-visual.ts`, con prueba unitaria): **al día** (visto verde; se dibuja en ~420 ms solo al quedar al día tras algo pendiente), **sincronizando** (barras de señal 1 → 2 → 3 en bucle de 1,2 s, al menos 1,2 s), **sin señal** (barras atenuadas y tachadas en ámbar suave, «Sin señal · N en cola»), **pendientes** (insignia con N), **error** (triángulo en peligro suave) y **consultando**. Al pulsarlo abre un popover con el desglose de la cola: hora y estado de cada pendiente y «Reintentar ahora». Región viva `aria-live` sin `role=status`.

### Línea unifilar (organismo)
Tramos, horas, trabajos, zonas de conflicto rayadas con marcador, línea «Ahora» y franjas fuera de ventana. Siempre acompañada de la lista de conflictos.

### Conflicto explicado (molécula)
Estado con severidad, franja horaria, título en lenguaje llano, por qué (trabajos, tramo, hora) y la regla con su fuente y «regla a validar con el Metro». Acciones: pedir coordinación, ver en la línea.

### Cadena de entrega (organismo)
Tres eslabones (Mantenedor → Operador → Supervisor) con nodo, rol, empresa, estado y hora. Un eslabón bloqueado cambia icono, forma del nodo, color y texto.

### Carcasa v4 (organismo, TMP-72)
- **Cabecera** de vidrio blanco: logo a la izquierda; pastillas de navegación (Mi turno, Noche, Cumplimiento y «Más»; 36 px, activo en verde pastel que se desliza con muelle, sin subrayado); a la derecha, en este orden, Buscar (Ctrl+K) y guía (Ctrl+J) de MONTAJE, indicador de sincronización, campana de avisos (hueco de AVISOS), tren-toggle de Modo Túnel y rol simulado. El rol es un segmentado de 32 px con sitio (≥ 1280 px, cabecera de hasta 1440 px) y un chip con popover sin él.
- **Barra inferior (≤ 720 px):** pastilla flotante de vidrio a 12 px del borde con icono y etiqueta; el destino activo es una pastilla pastel. Lleva los tres destinos (Mi turno, Noche y Cumplimiento) y «Más», que abre la hoja con Importar y Qué auditar; en Túnel, 56 × 56 y 16 px sin iconos. Inspección y Entrega se abren en contexto, desde un trabajo, con «Volver a Mi turno».
- **Barra «En curso»** (`BarraEnCurso`): se apoya sobre la barra inferior con estado, hora y «Ver».
- **Marca:** la carcasa la toma de `carcasa/marca.tsx` (marcador neutro hasta MARCA-V3).
- **Pantallas:** la anterior sale en 120 ms y la nueva entra en 160 ms con 6 px; lista → detalle sale en 160 y entra en 200 desde la derecha, y vuelve invertido (`docs/diseno/MOVIMIENTO.md`).

## Do's and Don'ts

- **Do** acompañar cada color de estado con su icono de forma y una palabra. **Don't** usar rojo/verde solos, ni puntos de color sin texto.
- **Do** usar la escala de botones 32/36/40/48 y dar a todo objetivo táctil ≥ 44 px de área (56 en los objetivos de campo y la barra inferior en Túnel móvil), con ≥ 8 px entre objetivos. En Túnel, los controles de escritorio y tableta (desde 721 px) no pasan de 44 px: el modo oscuro no infla la interfaz (11-dic). Excepción medida: en la cabecera móvil los botones de 40 van a paso de 44, con áreas que se tocan sin solaparse. **Don't** hacer botones de 64 px fuera del campo. **Don't** poner dos acciones distintas a menos de 8 px en el móvil.
- **Do** explicar cada conflicto y bloqueo con causa, regla y siguiente paso. **Don't** mostrar «Error» o un icono sin motivo.
- **Do** dejar el botón bloqueado visible y enfocable con el motivo al lado. **Don't** esconder la acción imposible.
- **Do** marcar «Sin señal · N en cola» en el indicador mientras no haya conexión. **Don't** bloquear el trabajo por falta de red.
- **Do** leer valores solo de `tokens.css`. **Don't** escribir hexadecimales ni px de espacio en componentes.
- **Do** escribir las reglas como «regla a validar con el Metro» y los datos de ejemplo como inventados. **Don't** presentar una regla como norma certificada.
- **Do** respetar `prefers-reduced-motion` (fundido de 120 ms o cambio instantáneo). Las interacciones cotidianas duran ≤ 220 ms con la curva maestra `cubic-bezier(0.22, 1, 0.36, 1)`; solo los momentos de la demo listados en `docs/diseno/MOVIMIENTO.md` (riel, trazo, reordenar, lámina, títulos, sello) pueden durar más, con los valores de ese documento. **Don't** animar la entrada de cada bloque ni inventar duraciones fuera de esos tokens. **Don't** usar emojis en ningún texto ni icono.

## Mejoras adoptadas de UI-REF (TMP-21, 9-dic) · sustituido en v4

Los radios de instrumento (3/6/8) pasan a 8/12/16/24 en v4; la placa de empresa y la malla de cuartos se conservan.


Radios de instrumento (3/6/8 px), placa de empresa de 2 letras en lugar de color por empresa, y malla de cuartos de hora en la unifilar. Detalle y razones: `docs/diseno/referencias/MEJORAS.md`. Tokens en `docs/diseno/tokens.css`.

## Botones (decisión de la titular, 9-dic 21:35) · sustituido en v4

V4 sustituye la tesela y la tecla por la escala única de §Botón; la tecla de campo de 56–64 queda solo dentro de Inspección en Túnel.


Un solo sistema: **tesela** en Planificación (48 px, icono en cuadrado, separador de 1 px) y **tecla de campo** en Modo Túnel (64 px, canto inferior de 3 px que se hunde 2 px al pulsar). Variantes de color: primario (amarillo chaleco), secundario y peligro, según `docs/diseno/ICONOS.md` §5. Valores en `docs/diseno/tokens.css` (`--boton-*`, `--tecla-*`); detalle en `docs/diseno/referencias/MEJORAS.md`. Nada de píldoras ni degradados en botones.
