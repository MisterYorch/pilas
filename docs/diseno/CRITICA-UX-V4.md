CRITICA-UX LISTO TMP-93 ref=d66dd7c P1=4 P2=14 P3=9

# Crítica de UI/UX · Pilas v4 con el inicio «Trabajos» (TMP-93)

Base: candidata `INTEG-V4-TABLERO@d66dd7c` fusionada en `deska/CRITICA-UX…@3eda4be`. App levantada desde el worktree: API 18810 (memoria, sin datos del Metro) y web 14810 (`vite preview` del build). Tablero servido con los **36 trabajos sintéticos** de `apps/web/test-e2e/tablero.spec.ts` (`page.route`) y reloj fijo en la noche del 10-dic 22:00 GYE. Recorrido a 1280 × 900, 390 × 844 y 320 × 640, claro y Túnel, texto al 200 %, zoom equivalente (640 px), solo teclado y `prefers-reduced-motion`. Comparado con Dex 15, 18 y 24 y DePaso 8–14.

Evidencia en `/var/tmp/COMPUFEST/CRITICA-UX/` (fuera del repo):
- `capturas/` (58 PNG): `<pantalla>-<ancho>-<modo>.png`, `*-full.png`, `texto200-*`, `zoom200-*`, `teclado-*`, `cabecera-detalle.png`, `hoja-*.png` (hojas de contacto), `vivo-api-limpia-*` (API real recién levantada, sin simular nada).
- `medidas/`: tamaños de letra, objetivos < 24 px y desbordes por pantalla (`*.json`), recorrido de Tab (`teclado-1280.txt`, `teclado-390.txt`), movimiento reducido (`movimiento-reducido.txt`).
- Guion de captura (no versionado): `apps/web/critica-tmp/critica.spec.ts` en el worktree, borrado al entregar; copia en `guion-capturas.spec.ts`.

## 1. Veredicto

1. Hoy **no gana por diseño**: la lista y la paleta clara están a la altura, pero la impresión se cae justo en los momentos del pase de 60 s.
2. Lo que más resta: el tablero de escritorio enseña **2,8 de 6 columnas** y la tarjeta aterriza en «Entregada», que está **cortada** a 1280 px. La barra para desplazarse queda unos 1 100 px más abajo.
3. En el móvil, búsqueda, título, filtros y selector de columnas ocupan **el 53 %** de la primera pantalla; a 320 × 640 quedan ~150 px de trabajo visible.
4. **Cumplimiento sigue con la piel v3**: losa gris sin radio, botones partidos con tesela y créditos duplicados. Es uno de los dos destinos principales.
5. La ficha parte «Planificad/a» en dos líneas en el rail de propiedades, y en Túnel el estado activo no se distingue (1,24:1). Fidelidad estructural a Dex: **~70 %** (objetivo 90 %; tabla en §5).

## 2. Hallazgos P1 · rompen la demo o la impresión

### P1-1 · Tablero a 1280: solo 2,8 de 6 columnas y «Entregada» cortada en el momento clave del pase
- **Pantalla y ancho:** `/trabajos` vista Tablero, 1280 × 900, claro y Túnel. Captura `capturas/tablero-1280-claro.png`, `tablero-1280-tunel.png`. Referencia: Dex 18.
- **Código:** `apps/web/src/pantallas/trabajos/tablero.css:485` (`.tb-tablero-desplazable { overflow-x: auto }` sin altura máxima), `:487` (rejilla de columnas de 325 px), `:20` (lateral de 15,25 rem siempre visible).
- **Qué está mal:**
  - Las columnas ocupan x = 300–625, 633–958 y 966–1291. «Entregada» queda cortada en 1248, con «Crít…» truncado, y «Recibida», «Verificada» y «Aprobada» no se ven.
  - La barra horizontal está al pie de un tablero de 6 tarjetas por columna (≈1 100 px de alto), fuera de la pantalla. Con ratón no hay forma visible de llegar a las columnas de la derecha.
  - Dex mantiene la altura del panel fija, cada columna con desplazamiento propio y la barra horizontal siempre a la vista.
- **Por qué importa:** en el segundo 37–52 del [guion](../producto/GUION-DEMO.md) la tarjeta «pasa a Entregada en la laptop». A 1280, o en un proyector de 1280 × 720, esa columna está medio fuera. El jurado ve una tarjeta desaparecer por la derecha.
- **Arreglo exacto:**
  1. `.tb[data-vista="tablero"] .tb-tablero-desplazable { max-block-size: calc(100dvh - 13.5rem); overflow: auto; overscroll-behavior: contain; }`. Así la barra horizontal queda siempre visible y la página no crece con el tablero.
  2. `.tb-columna-cabeza { position: sticky; inset-block-start: 0; z-index: 1; }`.
  3. Con contenedor de consulta en `.tb-principal`: `@container (max-width: 68rem) { columnas de 18.5rem (296 px) }`. A 1280 caben 3 columnas completas y asoman 44 px de la cuarta, que sirven de pista para desplazarse.
  4. Botón de icono «Ocultar secciones» (Phosphor `SidebarSimple`, 36 px, `aria-expanded`) al inicio de `.tb-cabecera`. Pliega la barra lateral como en Dex (+268 px, cuatro columnas a 1280) y recuerda la elección en `localStorage`.

### P1-2 · Móvil: el cromo se come la primera pantalla
- **Pantalla y ancho:** `/trabajos` Lista y Tablero, 390 × 844 y 320 × 640, claro y Túnel. Capturas `lista-390-claro.png`, `tablero-390-claro.png`, `tablero-320-claro.png`, `hoja-320-y-tunel.png`. Referencia: DePaso 10, con el contenido desde ≈150 px.
- **Código:**
  - `apps/web/src/pantallas/trabajos/Tablero.tsx:313` (`<BarraBuscar />` a todo ancho, también en móvil) y `:85–99` (botón «Preguntar a Pilas» aparte).
  - `tablero.css:26–57` (fila de búsqueda) y `:94–122` (título y herramientas en dos filas).
  - `tablero.css:543` (`.tb-columnas-selector { flex-wrap: wrap }`, de 2 a 3 filas de pastillas).
- **Qué está mal:** en orden de arriba abajo:
  1. cabecera de 52 px;
  2. campo de búsqueda de 36 px, que duplica la lupa de la cabecera;
  3. «Preguntar a Pilas» como texto suelto de 32 px;
  4. selector de secciones y título de 36 px;
  5. Filtro, Vista y segmentado en 36 px;
  6. en Tablero, 2 filas de pastillas de columna a 390 px y 3 a 320 px.

  Con eso, el primer trabajo de Lista empieza en y ≈ 300 y la primera tarjeta en y ≈ 445 (53 % de 844). A 320 × 640 la tarjeta empieza en y ≈ 420 y la barra inferior tapa desde y ≈ 572.
- **Por qué importa:** el ADR 0010 adopta el lenguaje móvil de DePaso, y su primera impresión es el contenido. Aquí es un formulario de controles. Es lo primero que ve quien abra la demo en su teléfono.
- **Arreglo exacto:**
  1. `@media (max-width: 45em) { .tb-buscar { display: none; } }`: la lupa de la cabecera abre la misma paleta. Ahorra 84 px.
  2. Título y herramientas en una fila de 44 px: `h1` a 1.25rem/1.2 y Filtro y Vista como botones de icono de 40 px con `aria-label` (ya lo hacen a 320).
  3. `.tb-columnas-selector { flex-wrap: nowrap; overflow-x: auto; scroll-snap-type: x proximity; scrollbar-width: none; padding-inline: 16px; margin-inline: -16px; }`, con la pastilla activa en `scrollIntoView({ inline: 'center', block: 'nearest' })` al cambiar.

  Objetivo medible: primera tarjeta en y ≤ 230 a 390 px y en y ≤ 200 a 320 px.

### P1-3 · Cumplimiento no lleva la piel v4
- **Pantalla y ancho:** `/cumplimiento`, 1280 y 390, claro. Capturas `cumplimiento-1280-claro.png`, `hoja-390-claro-a.png` (2.ª).
- **Código:**
  - `apps/web/src/pantallas/cumplimiento/cumplimiento.css:180–188`: `.cumplimiento-resumen` es una losa `--color-superficie-alta` sin radio, con solo `border-block-end`.
  - `pantallas/cumplimiento/index.tsx:202–219`: botones partidos con `cumplimiento-tesela` (icono en celda gris aparte, patrón v3). «Exportar a Excel» lleva borde verde.
  - `index.tsx:228`: crédito de Streamline duplicado con el pie de la carcasa; se ve dos veces en la misma pantalla.
- **Por qué importa:** es uno de los dos destinos de la navegación principal y cierra el relato («cerrar el turno»). Al pasar de Trabajos a Cumplimiento parece otra aplicación: el jurado lo lee como trabajo a medias.
- **Arreglo exacto:**
  1. `.cumplimiento-resumen { background: transparent; padding: 0; border: 0; gap: 16px; }` y cada `section` como tarjeta: `background: var(--color-superficie); border-radius: 20px; padding: 24px;` sin borde ni sombra.
  2. Retirar `cumplimiento-tesela` y usar `Boton` de `apps/web/src/ui/`:
     - «Exportar a Excel» como principal grafito md (36 px, radio 12, icono de 16 en línea, hueco de 6);
     - «Consultar período» como secundario md.
  3. Borrar `index.tsx:228`.
  4. Cifra grande en Geist Mono 2rem/1 con el texto a su lado en 1rem, como las tarjetas de `/sistema`.

### P1-4 · La ficha parte «Planificad/a» en el rail de propiedades
- **Pantalla y ancho:** `/trabajo/:id`, 1280 claro. En la misma build: `/var/tmp/COMPUFEST/INTEG-V4-TABLERO/ficha-1280-claro.png` (chip de Estado en dos líneas) y `capturas/ficha-1280-claro.png`.
- **Código:** `apps/web/src/pantallas/trabajos/tablero.css:754`. Tiene `.tb-propiedades dd { overflow-wrap: anywhere }` y `dt` de 6,5 rem en un rail de 16 rem: al valor le quedan ≈ 108 px y el chip «Planificada» con su glifo mide 112.
- **Por qué importa:** la ficha es el segundo 8–19 del pase («A señala Conflictos en la ficha»). Una palabra partida en la tarjeta de propiedades parece un fallo de maquetación.
- **Arreglo exacto:**
  1. `.tb-propiedades dd { overflow-wrap: break-word; }`.
  2. `.tb-propiedades .tb-chip { white-space: nowrap; }`.
  3. `.tb-propiedades dt { flex-basis: 6rem; }`.

  Una línea en `tablero.css`. Si FICHA-MOVIL ya toca `tablero.css`, que lo absorba ella (ver §4).

## 3. Hallazgos P2 · se notan

### P2-1 · Túnel: el estado activo no se ve
- **Pantalla:** barra inferior, navegación de cabecera, barra lateral y segmentado, en Túnel a todos los anchos. Capturas `tablero-1280-tunel.png`, `hoja-320-y-tunel.png` (3.ª y 4.ª).
- **Código:** `docs/diseno/tokens.css:116–118` (`--color-activo-fondo: #2e3036`).
- **Medida:**
  - fondo activo sobre superficie: **1,24:1**;
  - fondo activo sobre fondo: **1,37:1**.

  El activo se distingue solo por el peso de la letra. El brief v4 §2 pide estados translúcidos pastel en Túnel.
- **Arreglo:**
  - `--color-activo-fondo: #2f3825` (verde `#b8e96c` al 16 % sobre `#151618`);
  - `--color-activo-texto: #dcf5b4` (10,4:1 sobre ese fondo);
  - `--color-activo-borde: rgb(184 233 108 / 0.32)`.

  El cambio sigue a la pastilla de claro (`#dff3bc` / `#16331f`), que ya funciona.

### P2-2 · Túnel no sube la letra del tablero
- **Pantalla:** Lista y ficha en Túnel a 390 px. Medidas en `medidas/lista-390-tunel.json`: 60 textos a 14 px, 17 a 15 px y 12 a 11 px.
- **Regla incumplida:** texto ≥ 16 px en campo (bloque común, regla 2).
- **Código:** `tablero.css` tiene 24 `font-size` fijos en `0.875rem` o `0.9375rem` (líneas 128, 277, 290, 305, 324, 340, 348, 356, 383, 461 y 538, entre otras). Los tokens sí suben en Túnel (`tokens.css:293–294`: cuerpo 18 y etiqueta 16), pero el tablero no los usa.
- **Arreglo:**
  1. `0.875rem` → `var(--texto-etiqueta)`.
  2. `0.9375rem` (títulos de fila y tarjeta) → `var(--texto-cuerpo)`.
  3. En `[data-modo="tunel"] .tb-fila { min-block-size: 56px; }`.

### P2-3 · Tarjetas del tablero estiradas a la altura de su vecina
- **Pantalla:** Tablero a 1280, claro y Túnel (IOT-S-0031 e IOT-S-0007, con huecos de ≈60 px dentro de la tarjeta). Captura `tablero-1280-claro.png`.
- **Código:** `tablero.css:488` (`.tb-tablero-fila { display: contents }`) y `:505–506` (`.tb-celda > .tb-tarjeta { flex: 1 }` y responsable con `margin-block-start: auto`); markup por filas en `Columnas.tsx:59–` (`Rejilla`).
- **Qué está mal:** la rejilla alinea por filas entre columnas, así que cada tarjeta toma la altura de la más alta de su fila. En Dex 18 las columnas son independientes y las tarjetas tienen altura variable.
- **Arreglo:** sin subagrupación, cada columna es una pila propia: `display: flex; flex-direction: column; gap: 8px; align-items: stretch`. Se quitan `flex: 1` y `margin-block-start: auto`. La rejilla por filas queda solo cuando hay carriles (`sub` ≠ ninguno).

### P2-4 · Lista a 1280: títulos truncados y prioridad que grita
- **Pantalla:** Lista, 1280 claro. Captura `lista-1280-claro.png` y la de INTEG: «Ajuste de fijacione…», «Prueba de señal de bloqueo sint…».
- **Código:** `Lista.tsx:105`; `tablero.css:450` (`.tb-fila-prioridad { min-inline-size: min(6.75rem, 100%) }`), `:453–461` (título `flex: 1 1 12rem`) y `:465–470` (metadatos con prioridad sobre el título).
- **Qué está mal:**
  - La prioridad gasta 108 px en icono y palabra. Las tres primeras filas del primer pantallazo dicen «Crítica» en rojo, junto a chips rojos «C-1 bloquea»: demasiado rojo para una piel pastel.
  - En Dex 15 la prioridad es solo un glifo de 16 px y el título nunca se corta a este ancho.
- **Arreglo:**
  1. Prioridad solo con glifo: `.tb-fila-prioridad { min-inline-size: 1.25rem }` y la palabra en `aria-label` y `title`. En la tarjeta del tablero y la ficha se mantiene la palabra.
  2. Título `flex: 1 1 18rem`.
  3. `.tb-fila-meta > .tb-responsable { max-inline-size: 9rem }`.

### P2-5 · Búsqueda y guía duplicadas: 4 paradas de Tab para 2 funciones
- **Pantalla:** `/trabajos` a 1280. Ver `medidas/teclado-1280.txt`, pasos 5 («Buscar»), 6 («Abrir guía»), 11 (barra «Buscar trabajos o preguntar a Pilas») y 12 («Preguntar a Pilas»).
- **Código:** `Tablero.tsx:85–99`.
- **Arreglo:**
  1. Quitar el botón «Preguntar a Pilas»: la barra ya dice «o preguntar a Pilas», y Ctrl+J sigue abriendo la guía.
  2. En móvil, quitar la barra entera (P1-2).

  Dex tiene una sola entrada de búsqueda.

### P2-6 · Cabecera de escritorio sobrecargada y distinta según el modo
- **Pantalla:** cabecera a 1280. Captura `cabecera-detalle.png`.
  - En claro: 4 botones de icono, tren, rótulo «Rol» y segmentado de 3 roles, unos 300 px.
  - En Túnel: chip «Supervisor ▾».
- **Código:** `apps/web/src/carcasa/App.tsx:299` (`compacto={!esAncha || tunel}`).
- **Arreglo:** `compacto` siempre (`compacto`), que deja el chip de rol de 36 px con el nombre del rol que pide el brief v4 §2. Gana ≈200 px y da un solo patrón en los dos modos.

### P2-7 · Botones de icono de la cabecera móvil con tres formas y tres rellenos
- **Pantalla:** cabecera a 390 y 320, claro. Captura `cabecera-detalle.png` (3.ª franja). Hay:
  - lupa en círculo gris relleno;
  - sincronización en cuadrado redondeado blanco con borde;
  - campana en cuadrado gris sin borde;
  - rol en círculo con borde.
- **Código:** `apps/web/src/avisos/avisos.css:276–286` (la campana usa `.avisos-campana-icono` con tamaños propios) y `apps/web/src/style.css:303–315`.
- **Arreglo:** todos con `inline-size` y `block-size: var(--boton-icono)` (36, o 40 con puntero grueso), `border-radius: var(--radio-pildora)`, `background: var(--color-superficie)` y `border: 1px solid var(--color-linea)`. La campana pasa a usar `.control.barra-herramienta`.

### P2-8 · «Más» en escritorio es una hoja inferior modal para dos destinos
- **Pantalla:** «Más», 1280 claro. Captura `mas-1280-claro.png`: velo y desenfoque sobre toda la página, hoja centrada de 560 px y pegada al borde inferior.
- **Código:** `App.tsx:212–276` (`<Hoja titulo="Más destinos">`).
- **Arreglo:**
  - Desde 1024 px, `Popover` anclado al botón «Más»: 320 px de ancho, filas de 44, radio 16, `--sombra` flotante y sin velo.
  - La hoja queda solo en móvil.
  - Como en Dex, los menús de escritorio son paneles anclados.

### P2-9 · La vista Línea apila dos cabeceras y la unifilar empieza a media pantalla
- **Pantalla:** Línea a 1280 y 390. Capturas `linea-1280-claro.png` (la unifilar empieza en y ≈ 530 de 900) y `hoja-390-claro-a.png` (1.ª: empieza en y ≈ 600 de 844).
- **Código:** `apps/web/src/pantallas/noche/index.tsx:196–212`.
  - Debajo de la cabecera del tablero se repiten un h1 propio, la ventana, los chips, «Auditar esta noche», el selector de noche y los filtros de empresa, zona y confianza.
  - El chip «Datos inventados» está en la línea 204.
- **Por qué importa:** la línea de estaciones es la firma propia, y aquí queda debajo de dos bloques de controles con estilos de otra pantalla (selects con borde de control).
- **Arreglo:**
  1. En modo incrustado (`.tb-linea`), una sola fila de 44 px: «Noche del mié 9 · 23:00–05:30 · 2 intervenciones», el selector de noche (36) y el botón «Filtros y ventana» que ya existe en móvil.
  2. «Auditar esta noche» pasa al menú Vista.
  3. «Datos inventados» → «Datos de ejemplo». Coordinar con CRITICA-TEXTOS.

  Objetivo: la unifilar empieza en y ≤ 260 a 1280.

### P2-10 · Lista y Línea cuentan noches distintas con el mismo servidor
- **Pantalla:** API real recién levantada, sin simular nada. Capturas `vivo-api-limpia-1280-claro.png` y `vivo-api-limpia-linea-1280-claro.png`.
  - Lista y Tablero: «Aún no hay trabajos. Importa el plan…» y Todos 0.
  - Línea: «2 intervenciones de 2 empresas».
- **Código:** `apps/web/src/pantallas/trabajos/fuente.ts:356`. Si `/v2/tablero` responde `ok` vacío, no se usa el adaptador de `/api/noche`, que sí trae trabajos.
- **Por qué importa:** viola la honestidad de los datos. Un jurado que cambia de vista ve dos verdades.
- **Arreglo:**
  - Las tres vistas leen la misma fuente.
  - Si `/v2/tablero` llega vacío y `/api/noche` trae trabajos, usar el adaptador y mostrar `tb-origen` («Armado en este dispositivo…»).
  - Ensayar con el fixture del guion antes de la demo.

### P2-11 · «Esta noche» vacía no ofrece salida
- **Pantalla:** primer arranque a 390 y 1280. Capturas `lista-390-claro.png` y `vivo-sin-datos-1280-claro.png`: «No hay trabajos planificados para esta noche.» sin acción. «Todos» sí ofrece «Importar el plan».
- **Código:** estado vacío en `Tablero.tsx` (`.tb-vacio`).
- **Arreglo:** mismo patrón que Todos:
  - mascota en `reposo` de 64 px;
  - el texto;
  - «Importar el plan» como principal sm;
  - enlace «Ver todos (n)» si hay trabajos en otras noches.

### P2-12 · Avisos vacío, seco y sin mascota
- **Pantalla:** `/avisos` y la campana, a 1280 y 390. Capturas `avisos-1280-claro.png`, `hoja-390-claro-a.png` (4.ª) y `campana-1280-claro.png`. Solo dice «No hay avisos.»
- **Código:** `apps/web/src/avisos/ContenidoAvisos.tsx:26`.
- **Arreglo:** `<Mascota estado="reposo" tamano={72} />` y «Sin avisos. Aquí llegan los cambios de los trabajos de tu rol.» en 1rem, centrado y con 32 px de aire. El brief pide la mascota en los avisos.

### P2-13 · «Qué auditar»: todos empatan en «100 de 100» y los botones son v3
- **Pantalla:** `/auditar`, 1280 claro. Captura `hoja-1280-secundarias.png` (2.ª): las 12 filas dicen «100 de 100 · Cobertura 35 %».
- **Código:** `apps/web/src/pantallas/auditar/index.tsx`, que comparte la tesela de botón partido de Cumplimiento.
- **Arreglo:**
  - Con empate, ocultar la cifra y escribir una línea: «Empate en 100: se ordena por hora de inicio».
  - Botón «Auditar» como `Boton` secundario sm (32 px), sin tesela.
  - «Ver fuentes, período y fallas parecidas» una sola vez, como desplegable por fila.

### P2-14 · Eje de horas de la unifilar solapado en Túnel a 390
- **Pantalla:** Línea, 390 Túnel. Captura `hoja-320-y-tunel.png` (4.ª): «22:0023:00» pegados.
- **Código:** `apps/web/src/pantallas/noche/Unifilar.tsx` y `noche.css` (rótulos del eje a 16 px en Túnel con el mismo paso horario).
- **Arreglo:** paso mínimo de rótulo de `4ch + 12px`. Cuando no cabe, rotular solo las horas pares, y siempre el cierre y la apertura.

## 4. Hallazgos P3 · pulido

1. **Iniciales de empresa a 11 px y ambiguas.** «E» vale para Energía y para Estaciones. Hay 24 rótulos a 11 px en `lista-1280-claro.json`. Código: `tablero.css:386–399` (`.tb-placa`). Arreglo: quitar la placa en fila y tarjeta, porque la empresa ya va escrita. La regla pide un mínimo de 14 px.
2. **Contadores del lateral con dos familias.** «Avisos 0» va en Geist Mono con el cero barrado y los demás en Geist. Código: `tablero.css:303` y la cuenta de `ListaAvisos`. Arreglo: todas las cuentas con `font: 500 0.875rem/1 var(--fuente-dato); font-variant-numeric: tabular-nums`.
3. **El tren-toggle se sale de su pastilla.** El riel sobresale por la izquierda y en Túnel el tren queda cortado a medias. Captura `cabecera-detalle.png`. Código: `apps/web/src/marca/marca.css:138`. Arreglo: `overflow: clip` en `.pilas-tren-toggle` y riel con `inset-inline: 6px`.
4. **Sincronización sin etiqueta en escritorio.** A partir de 1024 px solo se ve el visto, y el brief v4 §2 pide «Sincronizado» corto. Código: `apps/web/src/sincronizacion/indicador.css`. Arreglo: etiqueta de 14 px junto al icono a partir de 1024 px.
5. **Márgenes de página distintos.** El tablero va a 32 px del borde; Cumplimiento, Importar, Auditar y la ficha van centrados a 72 px; Avisos va a la izquierda. Código: `style.css` (`.pantalla`). Arreglo: un solo contenedor `max-inline-size: 76rem; padding-inline: 32px` (16 en móvil).
6. **Lateral demasiado ancho con el texto al 200 %.** Ocupa 488 px, el 40 % del ancho. Captura `texto200-lista-1280.png`. Código: `tablero.css:20`. Arreglo: pasar a la hoja de secciones cuando `15.25rem > 30vw` (consulta de contenedor en `.tb`).
7. **Popover de la campana poco cuidado.** «Ver todos los avisos» sale en monoespaciada y subrayado verde, y el vacío no tiene mascota. Captura `campana-1280-claro.png`. Código: `avisos.css`. Arreglo: enlace en Geist 14/500 sin subrayado, con flecha, y el vacío de P2-12 a 48 px.
8. **Guía de la noche: chips y cabecera.** Los chips de preguntas llevan borde de control 3:1, más oscuro que el secundario v4 (`--color-linea`), y el icono ☰ de la cabecera del panel no dice nada. Captura `hoja-campana-guia.png`. Código: `apps/web/src/asistente/asistente.css`. Arreglo: chips como `Pastilla` neutra (radio 999, 32 px) y quitar el ☰, o darle nombre.
9. **Importar desaprovecha la pantalla.** A 1280 usa 560 px y deja 2/3 vacíos; la zona para soltar mide 52 px de alto. Captura `hoja-1280-secundarias.png` (1.ª). Código: `pantallas/importar/importar.css`. Arreglo: zona de `min-block-size: 10rem`, radio 20, icono de 32 centrado y «Seleccionar Excel» debajo.

## 5. Fidelidad estructural a Dex (≈ 70 %)

| Pieza de Dex (capturas 15, 18 y 24) | Pilas v4 | Estado |
| --- | --- | --- |
| Búsqueda global arriba con atajo | Sí, pero duplicada con la lupa de la cabecera | parcial |
| Barra lateral con secciones y cuentas | Sí: Avisos, Míos, Necesitan mi acción, Esta noche y vistas guardadas | cumple |
| Panel central con contorno y radio 8, separado de la barra | No: el contenido flota sobre el crema, sin contenedor | falta |
| Cabecera de panel con migas y acciones (44) | Título y cuenta (h1); sin migas ni acción principal | parcial |
| Barra de vista: filtro, opciones y segmentado Lista/Tablero/Línea | Sí, en la fila del título | cumple |
| Grupos adhesivos con glifo, nombre y cuenta | Sí | cumple |
| Fila de 44 con glifo de prioridad, ID, estado y título completo | Prioridad con palabra de 108 px y título truncado (P2-4) | parcial |
| Columnas de 325 independientes, de altura variable y con barra a la vista | Filas alineadas (P2-3) y barra fuera de pantalla (P1-1) | falta |
| Ficha que conserva la barra lateral, con migas y 1/N | Ficha a pantalla completa sin barra; «← Todos» y «1 de 36» | parcial |
| Rail de propiedades de 240 | Rail de 256 en tarjeta y valor partido (P1-4) | parcial |

Con los lotes A y B se llega a ~85–90 %. El panel con contorno y la ficha dentro del tablero son las dos piezas que faltan para el 90 %.

## 6. Lotes de arreglo (archivos disjuntos; se lanzan en paralelo)

### Lote A · TABLERO (P1-1, P1-2, P1-4, P2-2, P2-3, P2-4, P2-5, P2-11, P3-1, P3-2, P3-6)
Archivos:
- `apps/web/src/pantallas/trabajos/Tablero.tsx`
- `Columnas.tsx`
- `Lista.tsx`
- `piezas.tsx`
- `iconos.tsx`
- `tablero.css`

Orden:
1. P1-1, columnas y desplazamiento.
2. P1-2, cromo móvil.
3. P1-4, la línea del rail de propiedades. Si FICHA-MOVIL edita `tablero.css`, que la absorba ella y el lote A no la toque.
4. P2-3.
5. P2-4.
6. P2-2.
7. P2-5.
8. P2-11.
9. P3-1, P3-2 y P3-6.

Pruebas que tocar: `tablero.spec.ts`, `tablero-url.spec.ts` y `carcasa.spec.ts` (selector de columnas y búsqueda).

### Lote B · CARCASA (P2-6, P2-7, P2-8, P2-12, P3-3, P3-4, P3-5, P3-7)
Archivos:
- `apps/web/src/carcasa/App.tsx`
- `carcasa/SelectorRol.tsx`
- `carcasa/movimiento.tsx`
- `apps/web/src/style.css`
- `apps/web/src/avisos/avisos.css`
- `avisos/ContenidoAvisos.tsx`
- `avisos/CampanaAvisos.tsx`
- `apps/web/src/marca/marca.css`
- `apps/web/src/sincronizacion/indicador.css`

Orden:
1. P2-7.
2. P2-6.
3. P2-8.
4. P2-12.
5. P3-3.
6. P3-4.
7. P3-5.
8. P3-7.

No tocar el bloque de la barra flotante «En curso» (EN-CURSO).

### Lote C · PIEL DE LAS SECUNDARIAS (P1-3, P2-1, P2-13, P3-8, P3-9)
Archivos:
- `docs/diseno/tokens.css`
- `apps/web/src/pantallas/cumplimiento/*`
- `apps/web/src/pantallas/auditar/*`
- `apps/web/src/pantallas/importar/*`
- `apps/web/src/asistente/asistente.css`

Orden:
1. P1-3.
2. P2-1 (tres valores de token).
3. P2-13.
4. P3-9.
5. P3-8.

### Lote D · LÍNEA Y FUENTE (P2-9, P2-10, P2-14)
Archivos:
- `apps/web/src/pantallas/noche/*`
- `apps/web/src/pantallas/trabajos/fuente.ts`
- `apps/web/src/pantallas/trabajos/usarTablero.ts`

Orden:
1. P2-10 (datos coherentes).
2. P2-9.
3. P2-14.

El rótulo «Datos inventados» se cambia de acuerdo con CRITICA-TEXTOS.

### Notas para piezas en curso (no son lote)
- **FICHA-MOVIL** (`Ficha.tsx`, `inspeccion/`, `entrega/`):
  - **N-1 · Jerarquía invertida en la ficha.** El único botón principal es «Comentar», al final, mientras «Abrir la inspección» y «Abrir la entrega» son secundarios dentro de tarjetas. Captura `ficha-1280-claro-full.png`. Debe haber un principal único, arriba y junto al título: el siguiente paso habilitado para el rol, como el «Start a task» de Dex 24. «Comentar» pasa a secundario.
  - **N-2 · La ficha pierde la barra lateral.** En Dex 24 se conserva. Desde 1100 px, renderizar la ficha dentro del marco del tablero (lateral y panel), con migas «Todos › IOT-S-0001» en la cabecera de 44.
  - **N-3 · Enlace de 21 px.** El enlace «IOT-S-0002» del conflicto mide 21 px de alto: añadir `padding-block: 4px` para que el toque llegue a 24 en móvil.
  - **N-4 · Propiedades partidas.** Si toca `tablero.css`, aplicar P1-4.
- **EN-CURSO** (barra flotante «En curso»):
  - No apareció en el recorrido como Supervisor.
  - Al integrarla, reservar su alto en `scroll-padding-block-end` y en la reserva del dock: hoy la barra inferior ya tapa la última fila a 390 y 320 (`lista-390-claro-full.png`).
  - Comprobar con `medidas/teclado-390.txt` que ningún foco queda debajo.

## 7. Lo que ya está bien y no hay que tocar

- **Paleta clara:** crema `#f8f8f5`, activo verde pastel relleno y sin subrayados ni rayas rojas. Lo que pidió el propietario se cumple en claro.
- **Contraste de texto medido:**
  - tinta suave sobre crema 5,75:1;
  - ámbar «hora no consta» 5,94:1;
  - Túnel suave 6,56:1;
  - chips de Túnel de 7,6 a 8,6:1.
- **Reflujo:** sin desplazamiento horizontal a 320 y 390 en Lista, Tablero y ficha (`scrollWidth` = ancho en todas las medidas). Con el texto al 200 % la lista reflowea en una columna legible.
- **Teclado:**
  - «Saltar al contenido» es el primer Tab;
  - el foco es visible (2 px sólido) en todo el recorrido;
  - Lista y Tablero son una sola parada de Tab con flechas dentro, como Dex;
  - ningún foco tapado a 1280 ni a 390 (`teclado-*.txt`).
- **Movimiento reducido:** con `reduce`, ninguna animación de más de 20 ms ni transición de más de 200 ms (`movimiento-reducido.txt` vacío).
- **Honestidad:**
  - conflicto con «C-1 · Bloquea la autorización», la regla y «Regla configurable · validar con el Metro»;
  - «hora no consta» y «dato pendiente» como chips, nunca inventados.
- **Patrones DePaso que funcionan:**
  - barra inferior flotante con pastilla pastel en claro;
  - cadena de entrega con la mascota-tren sobre la barra;
  - el vacío de «Todos» con «Importar el plan».
- **Lista agrupada:** cabeceras grises adhesivas con glifo y cuenta, ritmo de 44 px e IDs en Geist Mono. Es la parte más cercana a Dex.

## 8. Primera impresión de 5 s (jurado, 1280)

Logo, «Trabajos» en pastilla verde y una lista ordenada: se lee como producto serio. A los 3 s, en cambio, el ojo se va a:
1. las palabras rojas «Crítica» repetidas en la columna izquierda;
2. las dos entradas de búsqueda;
3. una cabecera con 9 controles a la derecha.

Si cambia a Tablero, ve dos columnas y media. Arreglar P1-1, P2-4, P2-5 y P2-6 cambia esa impresión.
