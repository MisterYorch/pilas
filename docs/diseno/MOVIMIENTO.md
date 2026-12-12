# Movimiento de «Ventana Segura» (titular T-3, 9-dic 21:00 GYE; v2 TMP-42, 9-dic 23:00)

Valores medidos en webs de referencia (material local `UI-Ayuda/`, no versionado; solo se copian cifras, nunca código ni imágenes) y adaptados a una herramienta operativa nocturna. Regla base: las interacciones del día a día duran 150–250 ms; solo cuatro «momentos» de la demo duran más. Con `prefers-reduced-motion: reduce`, todo pasa a un fundido de 120 ms o a cambio instantáneo.

| Token | Valor | De dónde sale | Dónde se usa |
| --- | --- | --- | --- |
| `--mov-curva` | `cubic-bezier(0.22, 1, 0.36, 1)` | curva maestra de DePaso (ADR 0005) | todo lo cotidiano: entra rápido y frena sin rebote |
| `--mov-rapido` | 160 ms, curva maestra (v1: `cubic-bezier(0.2, 0, 0, 1)`) | práctica operativa (no medido) | hover, foco, toggles, filas |
| `--mov-riel` | 1000 ms `cubic-bezier(0.77, 0, 0.175, 1)` | riel único de TimelineJS | **Trabajos** muestra el avance de la cadena de entrega |
| `--mov-trazo` | 1200 ms, retraso 250 ms, `cubic-bezier(0.77, 0, 0.175, 1)` (aprox. `power4.inOut`) | trazo SVG de Delta Cafés (2000 ms, acortado) | **Entrega** dibuja cada tramo mantenedor → operador → supervisor al avanzar |
| `--mov-reordenar` | 600 ms `cubic-bezier(0.87, 0, 0.13, 1)` (aprox. `expo.inOut`), retraso aleatorio 0–100 ms por fila | reunión de tarjetas de 197 Historias (1800 ms, acortado) | **Qué auditar**: las intervenciones se reordenan al recalcular la prioridad |
| `--mov-lamina` | 700 ms `cubic-bezier(0.7, 0.05, 0.13, 1)` | transición de lámina de Polpharma (1200 ms, acortada) | **Modo Túnel**: la lámina oscura que cubre la pantalla al «bajar al túnel» |
| `--mov-titulos` | 800 ms `cubic-bezier(0.16, 1, 0.3, 1)` (aprox. `expo.out`), 100 ms entre líneas | títulos por líneas de Polpharma | solo la portada de la noche y el cierre de la demo |
| `--mov-sello` | 420 ms `cubic-bezier(0.34, 1.56, 0.64, 1)` (rebote suave; el medido `back.out(3.5)` es demasiado juguetón) | globo «boom» de Two26, suavizado | sellos «Recibido por el supervisor» y «Vía liberada» |

Descartado por no encajar con el usuario (supervisor de noche, en túnel): figuras caminando, minijuego, hover de peso variable. (Newsreader como título, descartado aquí en v1, se adoptó en la v2 por ADR 0005.)

## Carcasa v2 (TMP-42, ADR 0005)

La física de DePaso, adaptada. Tres reglas: **una curva para todo**, **resortes solo para lo que se toma con el dedo** (píldoras y hojas) y **la dirección dice dónde estás** (cambiar de sección no desliza en horizontal; entrar a un detalle sí).

| Momento | Valor | Token o constante |
| --- | --- | --- |
| Cambio de pantalla (sección) | sale 120 ms con −4 px y después entra 160 ms: opacidad 0 → 1 y 6 px → 0 | `--mov-pantalla`, `--mov-pantalla-salida`, `--mov-pantalla-desplazamiento(-salida)` |
| Lista → detalle | entra 200 ms desde +24 px; la lista sale 160 ms hacia −18 px. Al volver, todo invertido | `--mov-detalle`, `--mov-detalle-salida`, `--mov-detalle-desplazamiento(-salida)` |
| Encuadrar el conflicto en Línea | la unifilar se desplaza durante 200 ms con la curva de detalle | `--mov-detalle` |
| Cambiar de noche en Línea | el gráfico entra desde la dirección de la fecha durante 160 ms | `--mov-rapido`, `--mov-pantalla-desplazamiento` |
| Píldora compartida | resorte `stiffness 420, damping 34, mass 0.75` (≈ 0,27 s, casi crítico) | `RESORTE_PILDORA` |
| Hoja inferior | resorte `380 / 36 / 0.85` = periodo 0,30 s, amortiguación 1,0 (sin rebote); velo `--velo` con desenfoque de 2 px. El Drawer de ui-sdk mueve la hoja y la opacidad del velo con ese mismo resorte (no con `motion`); con movimiento reducido el Drawer cambia a su propio fundido, cuya duración fija ui-sdk y no un token (la revisión midió unos 150 ms frente a los 120 del fundido; desviación aceptada en el acta de TMP-54). No hay `--mov-velo`: un token sin consumidor prometía un tiempo que nadie aplicaba | `RESORTE_HOJA` |
| Movimiento reducido | nada se desplaza ni se desliza; la pantalla nueva se funde en 120 ms lineal; la píldora salta; la hoja se funde (ui-sdk) | bloque `prefers-reduced-motion` de `movimiento.css` |

Las cifras viven en `docs/diseno/movimiento.css` (CSS) y en `apps/web/src/carcasa/movimiento-reglas.ts` (JS, porque los resortes no caben en CSS). `apps/web/test/movimiento.test.ts` falla si se separan.

### Uso en los cortes

Todo se importa de `apps/web/src/carcasa/movimiento.tsx` (es `.tsx` porque exporta componentes):

```tsx
import { Hoja, Pantalla, PildoraActiva, usarDireccion, usarMovimientoReducido, profundidad } from '../../carcasa/movimiento';
```

Para saber si hay movimiento reducido usa `usarMovimientoReducido()`, no `useReducedMotion` de `motion`: este lee la preferencia una sola vez al montar y no se entera si la persona la cambia con la PWA abierta.

1. **Las pantallas ya se animan solas.** La carcasa envuelve las rutas en `<Pantalla>`; un corte no hace nada para tener el cambio de sección ni lista → detalle entre rutas (p. ej. `/auditar` → `/inspeccion/IOT-S-001` entra desde la derecha y el botón Atrás vuelve invertido). La dirección sale de la profundidad de la ruta; los enlaces de la navegación principal llevan `ESTADO_NAVEGACION` y siempre usan el fundido de sección.
2. **Una vista maestra-detalle dentro de una pantalla** (p. ej. la lista de conflictos y su explicación):
   ```tsx
   const direccion = seleccionado ? 1 : -1;
   <Pantalla clave={seleccionado?.id ?? 'lista'} direccion={direccion}>{seleccionado ? <Detalle /> : <Lista />}</Pantalla>
   ```
3. **Pestañas o selectores segmentados propios:** dentro del elemento activo, `{activo && <PildoraActiva grupo="pestanas-entrega" />}` y la clase `segmento`/`segmentado` de `style.css` (o la tuya con `position: relative` y el texto en `z-index: 1`). Un `grupo` distinto por control.
4. **Hojas:** `<Hoja titulo="…" disparador={<button type="button">…</button>} abierta={…} alCambiar={…}>…</Hoja>`. Trae foco atrapado, Escape, arrastre y fundido con movimiento reducido (Drawer de ui-sdk, cargado aparte). `lado="end"` para un panel lateral en escritorio.
5. **No animar** la entrada de cada bloque ni listas largas con `motion`; para los cuatro momentos de la demo (riel, trazo, reordenar, sello) usa los tokens CSS de la tabla de arriba.

Comprobado en `apps/web/test-e2e/carcasa.spec.ts`, midiendo cuadro a cuadro en el navegador: la anterior se va en ~120 ms, la nueva pasa por opacidades intermedias, sube ≤ 6 px y se asienta en ~160 ms, la píldora cruza posiciones intermedias, la vuelta entra desde la izquierda y el avance desde la derecha (≤ 24 px), y con movimiento reducido nada se desplaza, no hay salida y la entrada dura ~120 ms, también si la preferencia cambia con la pestaña abierta. Atrás y Adelante del navegador conservan la dirección del detalle.

## v4 «Pilas suave» (TMP-72, ADR 0010)

Misma curva maestra y mismos tiempos de pantalla. Lo que suma v4:

| Momento | Valor | Dónde |
| --- | --- | --- |
| Pastilla activa (navegación, barra inferior, segmentados, rol) | `RESORTE_PILDORA` 420 / 34 / 0,75; ya no lleva subrayado de color | `PildoraActiva` dentro de cada destino o segmento |
| Aviso emergente y barra «En curso» | entran con `RESORTE_PILDORA` desde 10–12 px y escala 0,98; salen a 6 px | `ui/Aviso.tsx`, `ui/Barras.tsx` |
| Barra de progreso y su marcador (mascota) | muelle 160 / 26 sobre `scaleX` y `left` | `ui/Barras.tsx` |
| Popover | 160 ms (`--mov-rapido`) en opacidad, −4 px y escala 0,98 sobre `data-starting-style` / `data-ending-style` | `ui/ui.css` |
| Botón pulsado | escala 0,97 en 160 ms | `ui/ui.css` |
| Indicador «sincronizando» | barras 1 → 2 → 3 que se llenan en bucle de 1,2 s; visible al menos 1,2 s | `sincronizacion/indicador.css` |
| Indicador «al día» | el visto se dibuja en 420 ms con la curva maestra (trazo `stroke-dashoffset`) solo al pasar a al día tras algo pendiente; después queda quieto | `sincronizacion/estado-visual.ts` (`siguienteVisual`) |
| Tren-toggle (marcador) | el tren rueda 6 px hasta la boca del túnel en 360 ms y enciende sus ventanas en rojo 120 ms después; hover: asoma 2 px | `ui/ui.css` (MARCA-V3 trae el definitivo) |

**Movimiento reducido (solo fundidos):** las pastillas saltan; avisos y barras solo cambian de opacidad (`MotionConfig reducedMotion="always"` de la carcasa); el botón no se encoge; el popover se funde sin moverse; las barras del indicador laten juntas en opacidad y el visto aparece fundido en 160 ms sin trazarse; el giro de carga pasa a un latido.
