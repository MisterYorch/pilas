# Diseño de sistema y producto

Orden fijo. Cada paso tiene un dueño, una skill, un archivo de salida y una puerta. No se salta un paso porque «ya se ve claro»: el siguiente se apoya en el archivo del anterior.

| # | Paso | Salida | Skill (leer su SKILL.md) | Puerta para seguir |
| --- | --- | --- | --- | --- |
| 1 | Producto | `PRODUCT.md` | `impeccable` (init, solo el formato) + `self-grill` | Todas las secciones relevantes con hechos confirmados; lo abierto, marcado como abierto. |
| 2 | Lenguaje | `CONTEXT.md` | `domain-modeling` | Cada sustantivo de PRODUCT.md que nombre un concepto tiene entrada. |
| 3 | Stack y arquitectura | `docs/adr/0003-stack.md`, [ARQUITECTURA](../arquitectura/ARQUITECTURA.md) | `codebase-design` + `self-grill` | ADR aceptada; módulos y contratos listados. |
| 4 | Dirección visual | `DESIGN.md` (tokens en el frontmatter) | `impeccable` (document/seed) + `better-colors` + `better-typography` | Contraste AA medido con `better-colors`; tokens con nombre semántico. |
| 5 | Sistema de diseño en código | tokens + átomos ([MODELO-ATOMICO](MODELO-ATOMICO.md) §2–3) | `ui-sdk` (ADR de adopción) + `shadcn` si encaja | Cada token del frontmatter existe como variable; átomos con su prueba. |
| 6 | Componentes | moléculas y organismos | `ui-sdk`, `impeccable`, `better-layout`, `better-accessibility` | Pruebas por nivel en verde; teclado y foco comprobados. |
| 7 | Pantallas | plantillas y páginas con datos reales o declarados de prueba | `impeccable`, `better-writing`, `agent-browser` | Recorrido de la demo grabado o capturado; artifact actualizado. |
| 8 | Pulido y revisión | delta revisado | `better-interface` (pantalla entera) o `interface-review` (delta de rama) | Dictamen único GO; sin P1. |

## Reglas que no cambian

- **Primero el archivo, luego el píxel.** Ninguna pantalla se encarga sin PRODUCT.md y DESIGN.md en el repo. Una hija de UI recibe las dos rutas en el encargo.
- **Los tokens son la única fuente de valores.** Ni colores ni espaciados sueltos en componentes. El frontmatter de DESIGN.md es normativo y el código lo refleja.
- **No inventar contenido.** Datos, métricas, testimonios y nombres reales solo si están en «Evidence on Hand». Los datos de demo se marcan como tales.
- **Diseño fuerte, ejecución barata.** Opus o Sol deciden la dirección visual y el sistema una vez. Las pantallas repetitivas las puede construir un modelo más barato siguiendo el sistema.
- **El original manda.** Si el propietario aporta marca o referencias, se respetan; una referencia de calidad no se copia (ni su marca ni su estructura).
- **Demo visible pronto.** Desde el paso 5, cada cambio visible actualiza el artifact de la demo ([ARTIFACTS](../orchestration/ARTIFACTS.md)).

## Plantillas

- Producto: [PRODUCT.md](../../PRODUCT.md). Diseño: [DESIGN.md](../../DESIGN.md). Ambas en la raíz porque `impeccable` las busca ahí.
- Decisión: [ADR](../adr/0000-plantilla.md). Contrato entre piezas: [CONTRATO](../plantillas/CONTRATO.md).
- Ejemplo real de referencia (solo lectura, otro proyecto del propietario): un PRODUCT.md de 55 líneas y un DESIGN.md de ~200 con frontmatter de tokens, North Star y reglas con nombre. Toma la forma, nunca el contenido.

## Sistema v4 «Pilas suave» (TMP-72, 10-dic-2026, ADR 0010 en borrador)

Sustituye la paleta, la tipografía, los radios y la escala de botones de la v1/v2 que siguen abajo como historia. Valores en [tokens.css](tokens.css) y [DESIGN.md](../../DESIGN.md); galería viva en la ruta `/sistema` de la app.

| Grupo | Tokens v4 | Razón |
| --- | --- | --- |
| Superficies | `fondo` #f8f8f5, `superficie` #fff, `superficie-alta` #f2f1ec, `superficie-hundida` #eeede7; Túnel #151618 / #1f2023 / #282a2e / #18191c | Crema y blanco de la referencia DePaso del propietario: calma sin deslumbrar. En Túnel, carbón mate con un paso tonal claro por capa. |
| Líneas | `linea` #d4d3cc y `linea-suave` #e5e4de (decorativas), `linea-control` #80847e (≥ 3:1) | Bordes suaves por petición del propietario; los campos de texto y casillas conservan su frontera de 3:1 con `linea-control`. |
| Acción y activo | `principal` #222222 (Túnel #b8e96c), `activo-fondo/texto/borde` #dff3bc / #16331f / #b8df82, `acento-*` como alias | Grafito para actuar y verde pastel «señal libre» para lo elegido. Se eligió #dff3bc frente a #dcf0dc porque comparte familia con el verde de Túnel. |
| Estados | `conflicto`, `bloqueado`, `aprobado`, `pendiente` con `*-fondo` y `*-borde` | Chips suaves; en Túnel, color al 13–14 % compuesto sobre la superficie. |
| Línea 1 y marca | `linea-1` #244376 / #8daeea, `marca` #e6223d | Azul oficial en claro y aclarado en Túnel (8,08:1 sobre #151618). El rojo Metro identifica la marca y señala el instante presente con el trazo «Ahora» de 1 px (`--color-ahora-trazo`). |
| Tipografía | Geist (titular 650, −0,022em) y Geist Mono | Una familia para todo; mono para lo que se compara. Mínimo 14 px (16 en Túnel). |
| Radios | 8 / 12 / 16 / 24 / 999 | Tarjetas muy redondeadas y pastillas, como la referencia. |
| Botones | `--boton-alto-sm/md/tactil/lg` 32 / 36 / 40 / 48; `--boton-icono` 36 (40 táctil y Túnel móvil); `--objetivo-toque` 44 | La v3 tenía botones desproporcionados: escala única y área de toque por pseudo-elemento. |
| Objetivos | `objetivo-min` 36 (44 táctil); en Túnel, **44 en escritorio y tableta (desde 721 px) y 56 solo en el teléfono**; `dock-item-alto` 48 (56 Túnel en el teléfono) | El campo sigue en 56/64 dentro de Inspección en el teléfono. Regla del 11-dic (PULIDO-PANTALLAS, feedback v7): el modo oscuro no infla los controles de escritorio. |

Comprobación v4: `node docs/diseno/contraste.mjs` mide 206 pares (claro y Túnel), incluido el vidrio compuesto, y vigila la paleta (sin ciruela, sin amarillo chaleco, croma OKLCH ≤ 0,17 salvo la marca): 0 fallos.

## Sistema de «Ventana Segura» (TMP-14, 9-dic-2026) · historia, sustituido por v4

Dirección visual: **«La linterna de túnel»** ([DESIGN.md](../../DESIGN.md)). Archivos:

| Archivo | Qué es |
| --- | --- |
| [tokens.css](tokens.css) | Variables CSS listas para importar en `apps/web` (`src/ui/tokens/`). Única fuente de valores en código. |
| [contraste.mjs](contraste.mjs) | `node docs/diseno/contraste.mjs`: mide WCAG 2 de 87 pares en claro y oscuro/Túnel; sale con 1 si alguno falla. Va al `npm run check` cuando exista. |
| [maqueta/](maqueta/) | Maqueta estática con datos inventados: `noche.html`, `inspeccion.html`, `entrega.html` e `index.html` (muestrario). Artifact de Deska «CompuFest · Sistema de diseño». |

### Ejes de tema

- `data-tema="claro" | "oscuro"`: Planificación (escritorio). Por defecto claro.
- `data-modo="tunel"`: Modo Túnel. Fuerza los colores del oscuro y sube tipografía y objetivos táctiles. Se activa a mano en el móvil (botón en la barra) y por defecto en la pantalla de inspección; no se deduce del sensor de luz (no fiable con casco y linterna).
- Mismo nombre de token, distintos valores; los componentes nunca preguntan por el tema ([MODELO-ATOMICO](MODELO-ATOMICO.md) §2).

### Tokens y su razón

| Grupo | Tokens | Razón |
| --- | --- | --- |
| Color · superficies | `fondo`, `superficie`, `superficie-alta`, `linea`, `linea-suave` | Tres capas tonales bastan para separar sin sombras. En oscuro el fondo es #0e1113 y no #000: el negro puro con texto claro produce halo en pupilas dilatadas. `linea` pasa 3:1 en las tres capas porque marca bordes de controles (WCAG 1.4.11). |
| Color · tinta | `tinta`, `tinta-suave` | Blanco cálido #ebe6da en oscuro (15,2:1): legible sin deslumbrar y sin romper la adaptación a la oscuridad. `tinta-suave` ≥ 6,2:1: los metadatos también se leen con brillo bajo. |
| Color · acento | `acento`, `acento-hover`, `sobre-acento`, `acento-texto`, `foco` | Amarillo chaleco: el color de la seguridad en vía, distinto de los cuatro estados. Solo rellena la acción principal y siempre con tinta encima (11,7:1). En claro, el texto de acento usa ocre (#5f5000) porque el amarillo sobre papel no llega a 2:1. El foco es azul (no amarillo) para no confundirse con la acción. |
| Color · estados | `conflicto`, `bloqueado`, `aprobado`, `pendiente` y sus `*-fondo` | Cuatro estados del dominio, todos ≥ 5,3:1 como texto en todas las superficies y sobre su fondo. Cada uno con icono de forma propia (triángulo, octágono, círculo, círculo discontinuo) y palabra: se distinguen en gris y con daltonismo. |
| Color · unifilar | `via`, `rejilla`, `ahora`, `ahora-trazo` | La vía usa el color de la tinta y la rejilla horaria es tenue. El trazo «Ahora» usa el rojo Metro y el rótulo conserva el color de peligro suave con contraste AA. |
| Tipografía | `fuente-rotulo`, `fuente-texto`, `fuente-dato`, `texto-*`, `interlinea-*`, `peso-*` | Atkinson Hyperlegible Next/Mono (OFL) por legibilidad con baja visión y caracteres sin ambigüedad; Barlow Condensed (OFL) para rótulos de señalética. Escala ~1,25 (14/16/20/28/40); en Túnel sube a 17/20/24/32/44 y nada baja de 16 px. En `apps/web` las fuentes van empaquetadas (sin red en el túnel, ADR 0003/0004). |
| Espacio | `espacio-1` … `espacio-7` (4–48 px) | Rejilla de 4. Grupos de 8–12 px, separación de 24–32 px. `espacio-entre-objetivos` (12 px) solo en Túnel: con guantes el error típico es tocar el vecino. |
| Objetivos | `objetivo-min`, `objetivo-principal` | 44/48 px en Planificación y en Túnel de escritorio y tableta; 56/64 px solo en Túnel en el teléfono (campo, con guantes y una mano). |
| Radios | `radio-sm` 6, `radio-md` 10, `radio-lg` 14, `radio-pildora` | Pequeños y sobrios: herramienta de trabajo. El nodo bloqueado cambia de círculo a cuadrado redondeado: la forma también dice el estado. |
| Elevación | `sombra-flotante`, `borde-foco` | Plano por defecto; sombra solo para lo que flota. Foco de 3 px con desplazamiento de 2 px, ≥ 5,4:1 en todas las superficies. |
| Movimiento | `duracion-corta` 120 ms, `duracion-media` 200 ms, `curva-salida` | Respuesta inmediata al toque, sin coreografía. `prefers-reduced-motion` las pone a 0. |
| Layout | `medida-lectura` 68ch, `corte-movil` 600 px, `corte-escritorio` 1024 px | Referencia para el reflujo: lateral bajo el contenido < 1024 px; una columna y unifilar desplazable < 600 px. |

### Comprobación

- Contraste: `node docs/diseno/contraste.mjs` → 0 pares fallidos (87 medidos).
- Maqueta revisada en 1440×900 (Noche, Entrega) y 390 px (Inspección) con `agent-browser`; estado bloqueado y desbloqueado de Entrega comprobados con el botón «Simular cierre de H-07».
- Pendiente para la pieza de UI: sidecar `.impeccable/design.json` (fuera de esta zona), átomos en `ui-sdk`, reflujo móvil de la unifilar y el interruptor de Modo Túnel.
