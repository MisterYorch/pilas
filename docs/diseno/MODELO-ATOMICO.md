# Modelo atómico de la interfaz

Átomos → moléculas → organismos → plantillas → páginas. Cada nivel solo compone niveles inferiores. El modelo se aplica tal cual a React, Vue, Svelte o web components; si el ADR de stack elige otra cosa, se ajusta el mapeo de carpetas en ese ADR, no las reglas.

## 1. Niveles, carpetas y dueños

Rutas de ejemplo para `src/` (el ADR de stack fija la raíz real).

| Nivel | Qué es | Carpeta | Puede importar | Estado propio | Ejemplos |
| --- | --- | --- | --- | --- | --- |
| Tokens | Valores con nombre de DESIGN.md | `src/ui/tokens/` (CSS custom properties generadas o escritas a mano) | nada | no | `--color-accent`, `--space-md` |
| Átomo | Una sola pieza visual o control | `src/ui/atoms/` | tokens | solo estado de UI (foco, hover) | botón, campo, etiqueta, icono, insignia |
| Molécula | Varios átomos con una función | `src/ui/molecules/` | átomos, tokens | estado de UI local | campo con etiqueta y error, buscador, chip de estado |
| Organismo | Sección autónoma de pantalla | `src/ui/organisms/` | moléculas, átomos | puede recibir datos por props; no los pide | cabecera, tarjeta de resultado, formulario de alta, lista con filtros |
| Plantilla | Esqueleto de página sin datos reales | `src/ui/templates/` | organismos | no | layout de panel, layout de detalle |
| Página | Plantilla + datos + rutas | `src/app/` o `src/pages/` (lo decide el stack) | plantillas y la capa de datos | sí: datos, carga, errores | `/`, `/detalle/[id]` |

- La capa de datos (llamadas, caché, validación) vive fuera de `src/ui/` y solo la tocan las páginas. Un organismo nunca hace `fetch`.
- Un componente sube de nivel cuando empieza a componer piezas de su mismo nivel. Si una molécula importa otra molécula, es un organismo.
- Dueño por nivel durante el trabajo en paralelo: tokens y átomos tienen un solo dueño (la pieza «sistema»); moléculas y organismos se asignan por corte vertical ([PARALELO](../orchestration/PARALELO.md)).

## 2. Tokens

- La fuente es el frontmatter de [DESIGN.md](../../DESIGN.md): `colors`, `typography`, `rounded`, `spacing`, `components`. Movimiento, sombras y breakpoints van en `.impeccable/design.json`.
- En código, un archivo por grupo (`colors.css`, `typography.css`…) o uno generado. Nombres semánticos (`accent`, `surface-raised`, `danger`), nunca escalas sin rol (`blue-800`) en componentes.
- Modo claro y oscuro: mismo nombre de token, dos valores. Los componentes nunca preguntan por el tema.
- Comprobación mecánica en CI: ningún color hexadecimal ni `px` de espaciado fuera de `src/ui/tokens/` (un `rg` en el script de lint basta).

## 3. Reglas de composición

1. Solo hacia abajo: página → plantilla → organismo → molécula → átomo → token. Nunca al revés ni entre hermanos del mismo nivel salvo átomos.
2. Props explícitas y pequeñas. Variantes con nombre (`variant="primary"`), no booleanos acumulados.
3. Todo control interactivo (botón, menú, diálogo, pestañas, selector, combobox, tooltip, toast…) sale de **`ui-sdk`** o se construye con `@ui-sdk/core` siguiendo su skill. Su adopción exige un ADR (`docs/adr/000N-ui-sdk.md`) con versión fijada y bundle local. Si el stack usa `shadcn`, su base es `--base ui-sdk` (ver skill `shadcn`).
4. Accesibilidad dentro del átomo: nombre accesible, foco visible, objetivo táctil ≥ 44 px, estado no solo por color. Un organismo no puede romper lo que el átomo garantiza.
5. Texto de interfaz con `better-writing`, desde CONTEXT.md: los mismos términos en UI, código y tickets.
6. Movimiento corto (100–220 ms) y desactivado con `prefers-reduced-motion`. Sin librerías de animación generales salvo ADR.
7. Pulido con `better-ui` (radios, sombras, iconos), `better-layout` (reflujo y orden de lectura) y `better-typography` (escala, cortes). `better-interface` revisa la pantalla entera.

## 4. Pruebas por nivel

| Nivel | Prueba mínima | Herramienta típica |
| --- | --- | --- |
| Tokens | Contraste AA de cada par texto/fondo; lint de valores sueltos | `better-colors` (medición) + script `rg` |
| Átomo | Render de cada variante y estado (instantánea) + teclado y rol ARIA | test unitario del stack + Testing Library |
| Molécula | Interacción y mensajes de error | Testing Library |
| Organismo | Instantánea visual en 3 anchos (móvil, tableta, escritorio) | Playwright `toHaveScreenshot` o Storybook + capturas |
| Plantilla | Reflujo estructural en los puntos de corte; sin desbordes | Playwright visual |
| Página | Recorrido E2E de la demo con datos de prueba | Playwright E2E; `agent-browser` para exploración y capturas |

- Las instantáneas se actualizan solo en la pieza que cambia ese componente y el dictamen las revisa como parte del delta.
- Playwright queda para pruebas de regresión del repo; `agent-browser` para explorar, comprobar en vivo y capturar evidencia.

## 5. Origen del modelo

Toma la frontera de responsabilidades de otro proyecto del propietario: el servidor es la autoridad de datos y permisos, la UI mejora sobre HTML que ya funciona, y cada isla interactiva es pequeña, se carga al primer gesto y tiene presupuesto de peso medido en CI (JS inicial ≤ 80 KiB gzip, CSS ≤ 30 KiB). Si el stack lo permite, conserva esos presupuestos como puerta de rendimiento ([CALIDAD](../orchestration/CALIDAD.md)).
