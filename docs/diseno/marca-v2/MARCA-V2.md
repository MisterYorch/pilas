# Marca v2 · Pilas, la mascota-tren y el logo fundido (TMP-57)

> **Superada por la marca v3 (TMP-73, 10-dic-2026):** `docs/diseno/marca/v3/MARCA-V3.md`. El código de la v2 (`apps/web/src/marca/tren/`) y su generador se retiraron; estos SVG y la muestra quedan como historia y ya no se regeneran.

Propuesta para la titular. Sustituye a «Velador» (ADR 0008), que el propietario descartó porque sonaba a una app que solo trabaja de noche. La app sirve todo el día: se planifica de día, se ejecuta sobre todo en la ventana nocturna y se mide al día siguiente, para todos los sistemas del Metro (vía, energía, señalización, bombas, ventilación, PCI, portones, trenes).

Muestra viva: `muestra.html` (artifact «CompuFest · Marca v2»). Todo se regenera con:

```sh
npx tsx --tsconfig apps/web/tsconfig.json docs/diseno/marca-v2/construir.tsx         # SVG, muestra y contraste (falla si un par no llega)
npx tsx --tsconfig apps/web/tsconfig.json docs/diseno/marca-v2/construir.tsx --png   # además los PNG de los iconos
```

## 1. Cinco nombres

Criterios: corto; se dice igual en todo Ecuador; no suena solo a noche; ligado al metro, al mantenimiento o a la supervisión; sin choque evidente de marca. La búsqueda de choques fue rápida, en la web y en las tiendas de apps (9-dic-2026, dos rondas); no es un estudio registral.

| Nombre | Corto | Ecuador | Todo el día | Ligado a | Choque encontrado | Veredicto |
| --- | --- | --- | --- | --- | --- | --- |
| **Pilas** | 5 letras, 2 sílabas | «¡Pilas!» = atento, en la calle y en campañas | Sí | Supervisión (estar atento) y energía: el metro es eléctrico | Ninguna app de software con ese nombre; «Ponte Pilas 30-S» fue un movimiento político (2012) y «Cargando Pilas» es una app española de otro rubro | **Recomendado** |
| Riel | 4 letras | En Ecuador se dice riel, no carril | Sí | Metro y vía; la mascota va sobre él | Ninguna app ni software con ese nombre | Segunda opción, la seria |
| Testigo | 7 letras | Luz testigo, testigo de un acto | Sí | Da fe del trabajo y deja evidencia | Ninguno en supervisión | Suena a juzgado |
| Cotejo | 6 letras | «Lista de cotejo» se usa en las escuelas | Sí | Coteja lo planificado con lo hecho | Ninguno | Exacto pero gris |
| Aguja | 5 letras | Común; en vía es la aguja del cambio | Sí | Mantenimiento de vía | Ninguno ferroviario | Fuera de la vía se lee costura |

Descartados por choque: Visto (app brasileña de inspección), Tramo (TRAMO ONCE), Andén (app de transporte), Chasqui (taxis y entregas en Quito), Cuadrilla (Cuadrilla360). Y los de TMP-45: Velador, Sereno, Relevo y Ventana Segura.

**Por qué Pilas.** Dice lo que hace el supervisor todo el día: estar pilas. Es de aquí: un jurado de Quito lo entiende y lo recuerda en un segundo, que es lo que dura la comparación del Gavel. Une nombre y mascota: un tren eléctrico con las pilas puestas que avisa cuando algo no cuadra. **Riesgo:** es coloquial. Si el jurado del Metro lo siente informal, Riel es la salida seria con el mismo tren y el mismo logo (el nombre vive en una sola línea: `apps/web/src/marca/tren/paleta.ts`, `MARCA_V2`).

## 2. Logo fundido: el tren lleva el nombre en el costado

Como los trenes de verdad llevan su número. La caja de la mascota se estira (`cuerpoTren(largo)`) hasta que el nombre cabe entre la cola y el parabrisas; nariz, cara, faro, pantógrafo y bogies son los de la mascota. Letras monolínea dibujadas a mano con el trazo redondo de la mascota; el punto de la i es el amarillo del faro.

- Archivos: `logo/{pilas,riel}-logotipo-{claro,oscuro,tunel}.svg`; `iconos/{pilas,riel}-icono.svg` y `-maskable.svg` (la mascota con la inicial en el costado), `iconos/favicon.svg` (la nariz entra en el cuadro y la cara llena el favicon; aguanta 16 px).
- Claro sin halo en el faro (sobre la franja roja ensuciaba); oscuro y Túnel con halo, donde se lee como luz.
- Túnel: caja de acero oscuro, letras en blanco cálido y vidrio negro; sin blanco grande sobre negro, que deslumbra.
- Tamaño mínimo 96 px de ancho; debajo, el icono. Área libre: el alto de una rueda.

## 3. La mascota-tren

`apps/web/src/marca/tren/Mascota.tsx`, misma interfaz que la mascota de TMP-45/TMP-53 (`estado`, `tamaño`, `etiqueta`, `decorativa`, `movimiento`). Rejilla de 64. Cabina en cuña: el techo sube hacia delante y la nariz barre hasta un mentón; ventana corrida con parante (metro, no bus); cara en el parabrisas; faro amarillo, luz de cola roja, pantógrafo y vapor.

La expresión la dan **la postura y los párpados**, no el color: la mascota nunca cambia de color al cambiar de estado.

| Estado | Quieto (se entiende sin movimiento) | Movimiento breve (termina en 5 s o menos) |
| --- | --- | --- |
| `reposo` | Ojos abiertos, sonrisa leve | Respira, parpadea, una bocanada de vapor |
| `trabajando` | Inclinado hacia delante, párpados en diagonal (concentrado), estela detrás, tres pasos | Se inclina, traquetea, ruedas que giran, estela y vapor en tandas, faro que late; `continuo` lo repite con control de pausa |
| `listo` | Ojos que sonríen, boca abierta, insignia con visto | Se agacha, salta y cae aplastándose (anticipación y rebote), pitazo de vapor, el visto se dibuja |
| `alerta` | Echado hacia atrás, ojos muy abiertos con pupila chica, boca en «o», triángulo | Respingo, los ojos se abren de golpe, dos sacudidas, faro a 1 Hz (lejos de 3 destellos/s) |
| `sin-red` | Párpados a media asta, faro apagado, pantógrafo abajo, onda tachada | Baja el pantógrafo, caen los párpados, la señal busca dos veces |

Accesibilidad: nombre «Pilas <estado>» o `etiqueta`; `decorativa` la oculta si el texto ya lo dice; `prefers-reduced-motion` y `movimiento="quieto"` apagan todo movimiento sin perder el estado (la postura es estilo fijo; la animación solo lleva hasta ella). Recortes con `useId`, así que varias mascotas conviven en una página.

El vapor es lenguaje de dibujo (esfuerzo, respiración), no combustión: el tren sigue siendo eléctrico, por eso lleva pantógrafo.

## 4. Toggle-tren del Modo Túnel

`apps/web/src/marca/tren/ToggleTunel.tsx`: la misma silueta a 0,4. Apagado, el tren espera a la luz con el faro apagado y los párpados a media asta. Encendido, la pista se oscurece, el tren se desliza hasta la boca (el borde del portal pasa por delante: la nariz ya está dentro), se enciende el faro y suelta una bocanada. `button` con `role="switch"` y `aria-checked`; la etiqueta visible es su nombre; 44 px de alto en Planificación y 56 px (`grande`) en el túnel. Con movimiento reducido cambia sin deslizarse.

## 5. El rojo, con criterio

En la app el rojo significa Bloqueado. El rojo de marca (`#d42f2a`, bermellón propio) vive **solo en el dibujo**: la franja del costado y la luz de cola, que en una vía indica que el tren pasó completo. Nunca rellena un botón, un texto ni un estado. No es el rojo del Metro (`#e6223d`, que no usamos) ni Bloqueado (`#a8231b`); la separación real la da la forma: Bloqueado siempre es octágono con su palabra.

## 6. Contraste

30 pares medidos con la fórmula de WCAG 2.2 (texto 4,5:1, gráficos 3:1), 0 fallos; el más justo es la franja roja Túnel sobre la caja Túnel (3,20:1, gráfico). Tabla completa en la muestra y en la salida de `construir.tsx`.

## 7. Tokens propuestos

Colores de ilustración (no de interfaz) para `docs/diseno/tokens.css`; mientras no estén, el componente usa estos valores como respaldo:

| Token | Valor | Uso |
| --- | --- | --- |
| `--marca-tren-cuerpo` | `#fbf9f4` | Caja (en Túnel conviene `#d9d4c8`) |
| `--marca-tren-trazo` | `#1b1e20` | Contorno, boca, ruedas |
| `--marca-tren-vidrio` | `#22313a` | Parabrisas, ventana y párpados |
| `--marca-tren-ojos` | `#f7f3e8` | Ojos |
| `--marca-tren-franja` | `#d42f2a` | Franja y luz de cola (rojo de marca) |
| `--marca-tren-luz` | `#e8cf3f` | Faro (el amarillo chaleco del sistema) |
| `--marca-tren-apagada` | `#8a9298` | Faro apagado |
| `--marca-tren-vapor` | `#fbf9f4` | Vapor |

Movimiento para `docs/diseno/movimiento.css` (con su `0ms linear` bajo `prefers-reduced-motion`): `--mov-mascota-reposo` 4800 ms, `-barrido` 2800, `-paso` 1200, `-trazo` 320, `-sacudida` 360, `-baliza` 1000 `steps(1,end)`, `-onda` 2200, `-vapor` 1800, `-rueda` 800 lineal, `-traqueteo` 400, `-pantografo` 600, `-postura` 360, `-salto` 640, `-estela` 700, `-asombro` 280. Curvas exactas en `apps/web/src/marca/tren/estilo.ts` (`TOKENS_MOVIMIENTO_TREN`).

## 8. Integración (para la titular)

1. Decidir el nombre (Pilas o Riel) en un ADR nuevo que reemplace al 0008.
2. Pasar la mascota-tren al asistente: `Asistente` ya acepta `Mascota` por props (`apps/web/src/asistente/index.tsx`); la interfaz es la misma.
3. Copiar logo, iconos y favicon del nombre elegido a `apps/web/public/marca/` y al manifiesto (los PNG con `--png`).
4. Añadir los tokens de §7 a `tokens.css` y `movimiento.css`.
5. Cambiar el nombre visible en carcasa, README, PRODUCT y pitch.

Todo es dibujo y código propios. Ningún recurso del Metro de Quito; app no oficial; sin datos del Metro.
