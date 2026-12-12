# Marca Pilas v3 · la P-tren, la mascota de frente y el tren-toggle (TMP-73)

Sustituye a la v2 (`docs/diseno/marca-v2/`, TMP-57). Nombre: **Pilas** (ADR 0009). Todo es dibujo propio en SVG; las fotos del tren son públicas y solo se usaron para mirar, no están en el repo.

- Código: `apps/web/src/marca/` (`LogoPilas`, `Mascota`, `TrenToggle`, `GaleriaMarca`, `geometria.ts`, `paleta.ts`, `marca.css`).
- Galería: ruta `/marca` de la app, con claro y Túnel lado a lado.
- SVG sueltos: `logo/`, `mascota/`, `toggle/`, `iconos/` de esta carpeta. Favicon e iconos PWA: `apps/web/public/`.
- Regenerar todo (falla si un contraste no llega):

```sh
npx tsx --tsconfig apps/web/tsconfig.json --import ./docs/diseno/marca/v3/ignorar-css.mjs docs/diseno/marca/v3/construir.tsx --png
```

## 1. Qué pidió el propietario y qué responde la v3

| Pedido sobre la v2 | Respuesta v3 |
| --- | --- |
| «La P queda metida a la izquierda y no se ve bien» | La P ya no va pintada en el costado: **la P es el tren**. Encabeza el logotipo y hace de P de «Pilas». |
| «El tren se hace pequeñito y parece un carro» | El tren se ve **de frente**, alto y grande: cabina que se cierra hacia el techo, máscara de parabrisas, placas de faros y librea facetada del CAF de Quito. |
| «Unificar el tren y la P en un solo sistema» | Una sola geometría (`geometria.ts`) para símbolo, logotipo, mascota, favicon e iconos. |
| «Nada de rayas rojas al lado del logo» | Sin rayas. El rojo Metro `#E6223D` vive solo en el bloque de la librea. |
| Mascota: le gustan «trabajando» y «alerta», quiere más estilo | La mascota es el símbolo con cara: siete estados que se distinguen quietos, con el traqueteo de «trabajando» y el respingo de «alerta» conservados. |
| Toggle: prefiere el de B (riel y boca de túnel) | Base de B con el tren de la mascota visto de lado. Vapor finito en claro y ventanas encendidas en rojo cálido y tenue en Túnel. |
| El hover de vaivén no convence | Hover nuevo sin desplazamiento: en claro se enciende el haz del faro, el ojo mira al túnel y sale una bocanada; en Túnel las ventanas brillan un poco más (§4). |

## 2. Investigación

### 2.1 El frente del CAF MQ117 del Metro de Quito

Fuentes públicas: [EPMMQ, avance UT 16](https://metrodequito.gob.ec/avances-ut-16/), [Ineco, ITRANSPORTE](https://www.revistaitransporte.com/wp-content/uploads/2020/04/68-reportajes-quito-11.jpg), [EPMMQ, pruebas de movimiento](https://metrodequito.gob.ec/wp-content/uploads/2020/07/20-07-31-Movimiento-trenes-TyC-07-web.jpg), [EPMMQ, ventilación](https://metrodequito.gob.ec/soluciones-ventilacion-trenes/) y la lectura de geometría de METRO-PUBLICO (TMP-65, `docs/producto/METRO-PUBLICO.md` en su rama).

Lo que se conserva en el dibujo:

1. Caja frontal alta, hombros redondeados, lados que se cierran hacia el techo y techo gris.
2. Gran máscara oscura en trapecio invertido, más ancha arriba y con el borde inferior curvo; franja de destino arriba.
3. En cada esquina baja, una placa gris con lente roja arriba y luz blanca abajo.
4. Banda roja de polígonos en el tercio inferior, que sube por los costados y deja una línea clara cerca de la base.
5. Enganche negro centrado debajo.

Lo que se deja fuera: el logotipo del Metro de Quito y el de CAF (no son nuestros), las facetas azules del costado (añadirían un color más al toggle) y el limpiaparabrisas.

### 2.2 Logos que funden letra e imagen

FedEx (espacio negativo), Pinterest (P como alfiler), Baskin-Robbins (31 dentro de BR), Tour de France (ciclista en la r), LG (cara con letras) y los metros de Londres, París, Madrid, Lisboa y Santiago. Fuentes y notas completas en `/var/tmp/COMPUFEST/MARCA-V3/INVESTIGACION.md` (fuera del repo).

Lo que decide el diseño:

- **Contorno compartido, no hueco escondido.** El truco de FedEx desaparece a 16 px; el de Pinterest no, porque la imagen vive en una parte que la letra ya tiene. Aquí el fuste de la P es el cuerpo del tren y la contraforma de la P es la máscara del parabrisas.
- **La segunda lectura se separa con un bloque de color, no con una línea** (Baskin-Robbins): la librea roja es un bloque, separado por una junta de 2 unidades que también funciona a una tinta.
- **Una forma cerrada y simple** (Tour de France, Lisboa): la silueta completa es un frente de tren cerrado.

### 2.3 Mascotas de marca

Duolingo (silueta primero, formas primitivas, la expresión en ojos y antifaz), Mailchimp (un gesto propio, versión de una tinta, no habla), Headspace (ojos entornados para la calma), el oso de inicio de sesión de Rive (pocos estados con nombre que vuelven al reposo; el interruptor día/noche como dos capas recortadas), el pingüino de Suica y los Rombitos del Metro de Santiago (la mascota sale del símbolo) y Thomas como contraejemplo (una cara realista que ocupa todo el frente inquieta).

Reglas que salen de ahí y se cumplen:

1. La silueta va primero; el detalle (faros, facetas) solo desde 24 px (`ALTO_DETALLE`).
2. La mascota es el símbolo con cara: mismo frente, misma máscara, misma librea.
3. Un solo par de ojos, dentro del parabrisas; los faros siguen siendo faros.
4. La expresión vive en ojos y párpados; la boca es un trazo corto.
5. Ningún estado se distingue solo por color ni solo por movimiento.
6. Sobria: no habla ni firma textos; no aparece en tablas ni en avisos críticos de seguridad.

## 3. Logo

### 3.1 Construcción (rejilla de 48)

- **Frente:** de x = 6 a 42 en la base y de 7,1 a 40,9 en el techo (los lados se cierran 1,1 unidades), de y = 3 a 45. Techo con radio de unas 12 unidades.
- **La P:** fuste de x = 6 a 16 hasta la base; panza hasta y = 27. Se pinta con `fill-rule: evenodd` para que la máscara quede hueca.
- **Máscara (contraforma):** centrada en x = 24, de y = 8,6 a 22, más ancha arriba y con el borde inferior curvo.
- **Librea:** bloque de x = 18 a 42 y de y = 29 a 45, con una junta de 2 unidades respecto a la P; dos facetas (luz arriba a la izquierda, sombra abajo a la derecha) recortadas por el bloque.
- **Faros:** uno en el fuste y otro en la librea, simétricos respecto a x = 24 (11,1 y 36,9).
- **Logotipo:** «ilas» en Geist (SIL OFL 1.1, la tipografía del sistema) a peso 760, convertida a curvas y llevada a la rejilla: línea base y = 45 y altura de mayúscula 42, la de la P. La P-tren hace de P. Ancho total 146.

### 3.2 Variantes y tamaños

| Variante | Archivo | Uso | Mínimo |
| --- | --- | --- | --- |
| Logotipo completo | `logo/pilas-completo-{claro,tunel}.svg`, `<LogoPilas variante="completo" />` | Cabecera (32 px de alto), portada, pitch | 24 px de alto |
| Símbolo | `logo/pilas-simbolo-{claro,tunel}.svg`, `<LogoPilas variante="simbolo" />` | Avatar, insignia, carga | 16 px; por debajo de 24 px se dibuja sin faros ni facetas (`ALTO_DETALLE`) |
| Una tinta | `logo/pilas-simbolo-una-tinta-{tinta,blanco}.svg` | Sellos, grabado, fondos de color | 16 px |
| Favicon | `iconos/favicon.svg`, `apps/web/public/favicon.svg` | Pestaña; cambia de tinta con el tema del navegador | 16 px |
| Icono de app | `iconos/icono.svg`, `icono-maskable.svg`; PNG 192, 512, maskable 512 y Apple 180 en `apps/web/public/` | PWA y pantalla de inicio: símbolo crema sobre grafito | — |

### 3.3 Color

| Pieza | Claro | Túnel |
| --- | --- | --- |
| P y letras | tinta `#1F211F` | `#F5F5F7` |
| Librea | rojo Metro `#E6223D`, facetas `#EF4A60` y `#C91D36` | `#E6223D`, facetas `#EC4259` y `#C41C34` |
| Faros | `#FFE2A0` | `#FFD98A` |

El rojo Metro solo aparece en la librea. Nunca como subrayado, borde lateral, raya junto al logo ni relleno grande de interfaz (BRIEF v4 §2).

### 3.4 Usos prohibidos

- Rayas, filetes o subrayados de color al lado o debajo del logo.
- Separar la P de «ilas», cambiar la tipografía o reescribir «Pilas» con otra letra.
- Rellenar la máscara de la P con otro color en el símbolo (es la contraforma; en la mascota sí es vidrio).
- Girar, inclinar, añadir sombra, contorno o degradado.
- Poner la mascota en lugar del símbolo por debajo de 24 px: ahí manda el símbolo.

## 4. Tren-toggle del Modo Túnel

- **Base de B:** pastilla de 36 px de alto (unos 80 de ancho), riel y boca de túnel a la derecha.
- **El tren de la mascota de lado:** cuerpo blanco con techo gris, librea facetada, tres ventanas, nariz con su máscara y un ojo, faro, pantógrafo y bogies.
- **Claro (apagado):** el tren espera fuera del túnel con el faro encendido. Suelta vapor dos veces por nube al cargar o al volver a claro y para (unos 4,5 s): vapor finito.
- **Túnel (encendido):** el tren entra en la boca (`--mov-detalle`, 200 ms con la curva maestra) y sus ventanas se encienden en rojo cálido y tenue `#E8806F` con un brillo suave. No es rojo de alarma: es la luz de un vagón en la noche. Las ventanas son adorno (2,25:1 sobre el cuerpo blanco): el estado lo dicen la posición del tren (16:1 sobre la boca) y `aria-pressed`.
- **Hover nuevo (sin vaivén).** El de B adelantaba y retrocedía el tren, que es justo lo que no convenció. Ahora nada se desplaza hasta pulsar:
  - en claro, se enciende el haz del faro hacia el túnel, el ojo mira hacia la boca y sale una bocanada: «¿entramos?»;
  - en Túnel, las ventanas brillan un poco más.
  - Los cambios usan `--mov-rapido` (160 ms).
- **Accesibilidad:**
  - `<button aria-pressed>` con nombre estable «Modo Túnel» que no cambia con el estado.
  - El estado se ve por la posición del tren (fuera o dentro), no solo por el color.
  - Anillo de foco de 3 px y área de toque de 44 px aunque el control mida 36.
  - Con `prefers-reduced-motion`, cambio instantáneo y vapor quieto.
- **Etiqueta visible opcional** (`conEtiqueta`): envuelve en vez de cortarse y el botón nunca pasa del ancho disponible (arreglo del P1-1 del dictamen v2, probado a 320 px con texto al 200 %).

## 5. Mascota

El frente del símbolo, entero y con cara en la máscara. Lleva pantógrafo, techo gris, franja de destino, placas de faros, librea con línea clara cerca de la base, enganche y riel.

| Estado | Quieta (se distingue sin movimiento) | Movimiento | Breve |
| --- | --- | --- | --- |
| `reposo` | Ojos abiertos, sonrisa corta | Un parpadeo | 3,2 s |
| `trabajando` | Mira abajo con los párpados rectos; tres puntos | Traqueteo sobre el riel, el pantógrafo roza la catenaria, los ojos repasan la tarea y los puntos se encienden en orden | 3,6 s |
| `alerta` | Ojos muy abiertos con pupila chica, boca en «o»; triángulo ámbar | Respingo con aplastamiento, faros destellan dos veces, el triángulo tiembla | 1 s |
| `exito` | Ojos que sonríen, boca abierta; visto verde | Se agacha, salta y cae; el visto se dibuja | 0,8 s |
| `sin-senal` | Párpados a media asta, faros apagados, boca ondulada; barras tachadas | Baja un poco y los párpados caen | 1,2 s |
| `en-camino` | Mira al frente con brillo; rayas de velocidad | Vaivén de marcha, rayas que bajan, halo de faros | 3,6 s |
| `sincronizando` | Mira arriba, hacia las barras de señal | Las barras se llenan 1, 2, 3, como el indicador de la cabecera | 3,9 s |

- **Dónde va:**
  - en avisos emergentes, de 32 a 40 px, en el estado del aviso;
  - montada encima de la barra de progreso, de 28 a 36 px, en `en-camino` sobre el paso actual (como el colibrí de DePaso);
  - en estados vacíos, de 80 a 96 px, en `reposo`.
- **Dónde no va:** tablas, fichas de supervisión y avisos críticos de seguridad (ahí manda el texto). Tampoco habla en primera persona.
- **Movimiento (WCAG 2.2.2):**
  - `breve` (por defecto) termina en 5 s o menos;
  - `continuo` repite solo con un control de pausa a la vista (la galería tiene «Pausar animaciones»);
  - `quieto` deja la pose.
  - Con `prefers-reduced-motion` siempre queda quieta. `marca.test.tsx` mide cada animación del CSS y falla si alguna pasa de 5 s.

## 6. Contrato React (BRIEF v4 §3)

```tsx
<LogoPilas variante="completo" | "simbolo" alto?={32} decorativo?={false} />
<Mascota estado="reposo|trabajando|alerta|exito|sin-senal|en-camino|sincronizando" tamano={32}
         etiqueta?="Pilas sincronizando" decorativa?={false} movimiento?="breve|continuo|quieto" />
<TrenToggle activo={tunel} onCambio={setTunel} conEtiqueta?={false} />
```

Se importan desde `apps/web/src/marca` (el índice `index.tsx`). Las props obligatorias son las del BRIEF; las opcionales (`alto`, `decorativo`, `etiqueta`, `decorativa`, `movimiento`, `conEtiqueta`) no cambian el contrato y conviene anotarlas en él. Cada componente trae `marca.css`. Varias instancias en una página no comparten identificadores de recorte (`useId`; prueba unitaria y E2E).

- **`BarraProgreso` (V4-SISTEMA):** `marcador={<Mascota estado="en-camino" tamano={32} decorativa />}`.
- **`Aviso` (V4-SISTEMA):** `ilustracion={<Mascota estado="alerta" tamano={36} decorativa />}`, porque el aviso ya dice el estado en texto.

## 7. Tokens

- **Color:** `--marca-*` en `apps/web/src/marca/marca.css`, por tema (`:root`/`[data-tema="claro"]` y `[data-tema="oscuro"]`/`[data-modo="tunel"]`). Fuente: `paleta.ts`; una prueba exige que coincidan.
- **Movimiento de interacción:** solo tokens del sistema. Hover, foco y pulsación usan `--mov-rapido` (160 ms); la entrada y salida del túnel, `--mov-detalle` (200 ms). Las dos con la curva maestra.
- **Gestos de ilustración** (mascota y vapor, no son interacciones): `--mov-marca-gesto` (400 ms), `-salto` (800 ms), `-paso`, `-vaiven` (1,2 s), `-barras` (1,3 s), `-vapor` (1,8 s) y `-parpadeo` (3,2 s). Sus curvas y pasos también son tokens: `--mov-marca-curva-vaiven` (`ease-in-out`), `-curva-vapor` (`ease-out`, también la bocanada del hover de 1,8 s), `-curva-raya` (`linear`), `-pasos-destello` (`steps(2, jump-none)`) y `-pasos-barra` (`steps(1, end)`). Viven en `marca.css`; ninguna regla de animación o transición lleva un tiempo o una curva literal (prueba unitaria, MARCA-V3-FIX). Propuestos para `docs/diseno/movimiento.css` y MOVIMIENTO.md: el 10-dic `origin/main` aún no trae los tokens v4 de V4-SISTEMA (`--mov-progreso`, `--mov-tren`…), así que se quedan aquí con el prefijo `--mov-marca-` hasta que la titular los suba.

## 8. Contraste

23 pares exigidos, 0 fallos (gráficos 3:1). Los más justos son la librea roja sobre la superficie de Túnel (3,62:1) y sobre grafito en el icono (3,60:1). Se mide además un adorno sin mínimo: las ventanas encendidas sobre el cuerpo (2,25:1). La tabla completa la genera `construir.tsx` en `contraste.md`.

## 9. Dictamen de la v2 (REV-MARCA-V2, T-87): cómo queda cada hallazgo

| Hallazgo | Estado en v3 |
| --- | --- |
| **P1-1** La etiqueta del interruptor rebasa a 320 px con texto al 200 % | Cerrado. `TrenToggle` limita el botón a `max-inline-size: 100%` y la etiqueta envuelve (`white-space: normal`, `min-inline-size: 0`, `overflow-wrap: anywhere`). La prueba E2E `marca.spec.ts` lo mide en la galería. |
| **P2-1** La búsqueda omitió homónimos | Registrados abajo y elevados a la titular. |
| **P2-2** IDs de recorte repetidos en la muestra | Cerrado. Cada instancia usa `useId`. Hay prueba unitaria (marcas mezcladas en un árbol) y E2E (IDs únicos y referencias válidas en `/marca`). Los SVG sueltos son archivos separados. |
| **P2-3** Tiempos y curvas fuera de tokens | Cerrado en la interacción: `--mov-rapido` y `--mov-detalle` con la curva maestra; ya no hay 320 ni 420 ms. Pendiente de aceptación: los gestos de ilustración usan `--mov-marca-*` (§7), sin tiempos sueltos en las reglas, propuestos para `movimiento.css`. La galería usa tokens de color, texto (`--texto-etiqueta`) y fuente (`--fuente-dato`) del sistema. |
| **P3-1** El botón de pausa mezclaba acción y estado | Cerrado. En `/marca`, «Pausar animaciones» y «Reanudar animaciones» es un botón de acción sin `aria-pressed`; prueba E2E. |

**Homónimos públicos (P2-1).** Búsqueda rápida, no registral, citada del dictamen:

- **«Pilas! Horario y Moodle»:** app para estudiantes de Ecuador en [Google Play](https://play.google.com/store/apps/details?id=dev.teodev.pilas). Es de otro sector, pero comparte país y tienda.
- **[RielApp](https://rielapp.com/)** (seguimiento ferroviario) y **[RIEL Invest](https://play.google.com/store/apps/details?id=com.intdevelop.riel.android):** afectan a la alternativa Riel, que queda más expuesta por ser del mismo sector.

Recomendación para la titular: mantener «Pilas» (ADR 0009) y publicar siempre con el lema para no confundirse en tiendas. El descriptor vigente según la nota de TMP-146 en el ADR 0009 es «Pilas · supervisión del mantenimiento del Metro». Se publica en `index.html` y en el manifiesto PWA.

## 10. Integración pendiente (fuera de la zona de MARCA-V3)

MARCA-V3-FIX (TMP-73) integró estos cambios con permiso de la titular. La configuración del manifiesto recoge también TMP-146.

- **Manifiesto PWA** (`apps/web/vite.config.ts`): `name` «Pilas · supervisión del mantenimiento del Metro», `short_name` «Pilas» y `lang` «es». Iconos `icon.svg` (any), `pilas-icono-192.png`, `pilas-icono-512.png` y `pilas-icono-maskable-512.png` (maskable). `theme_color` y `background_color` usan `#f3f1eb` para fundir la pantalla de arranque con el fondo de la aplicación.
- **`apps/web/index.html`:** título y `meta description` con el descriptor; `favicon-32.png`, `favicon.svg` y `apple-touch-icon.png` enlazados. `document.title` pasa a «Pilas · <pantalla>».
- **Ruta `/marca`:** registrada en la tabla de `rutas.tsx` con `lugar: 'aparte'` (título propio, fuera de la navegación).

Sigue pendiente:

- **Carcasa (V4-SISTEMA):**
  - `<LogoPilas variante="completo" />` a la izquierda;
  - `<TrenToggle activo={tunel} onCambio={setTunel} />` en lugar del interruptor actual;
  - la galería `/marca` puede enlazarse desde `/sistema`.
- **Textos con el nombre viejo:** la marca de la cabecera (`App.tsx`), «Buscar en Ventana Segura» y la página «Pantalla no disponible» siguen diciendo «Ventana Segura».
- **`Asistente`:** su prop de mascota espera la interfaz anterior; adaptarla a `<Mascota estado tamano />`.
- **`DESIGN.md`:** los radios 16, 20 y 24 de `galeria.css` entran con V4-SISTEMA.

## 11. Dictamen de la v3 (REV-MARCA-V3, T-117): cómo queda cada hallazgo

| Hallazgo | Arreglo en MARCA-V3-FIX | Prueba |
| --- | --- | --- |
| **P1-1** La galería desborda con la carcasa en Túnel y el texto al 200 % | `.galeria-marca__usos` con `grid-template-columns: minmax(0, 1fr)`; los hijos del estado vacío envuelven. | E2E de reflujo a 320 px con la carcasa en claro y en Túnel. |
| **P2-1** Seis columnas parten las etapas del progreso | El contenedor toma el tamaño del rótulo y `@container (inline-size < 34em)` apila una etapa por fila; la mascota sube al tramo, sobre su etapa, sin columna propia. Así también salta con el rótulo mayor de Túnel y con el texto ampliado. | E2E a 320 px (texto al 200 %) y a 1280 px, con la carcasa en claro y en Túnel: un renglón por etapa. |
| **P2-2** La pestaña decía «Pantalla no disponible» | `/marca` entra en la tabla de rutas con `lugar: 'aparte'`. | E2E: «Pilas · Marca Pilas», cambia al salir y no hay enlace en la navegación. |
| **P2-3** Valores de interacción fuera de tokens | `--radio-pildora`, sin respaldos que repiten tokens del sistema, curvas y pasos como `--mov-marca-*`. | Unitaria que lee las dos hojas. |
| **P2-4** Toque real de 43 px | La caja del botón mide `--objetivo-min` (44, 56 en Túnel) y la pastilla de 36 px se dibuja dentro; la pausa mide 44 sin pseudo-elemento. | E2E con `elementFromPoint` a 390 y 1280 px. |
| **P2-5** Botones nativos en lugar de las primitivas | `TrenToggle` sobre `Toggle` de ui-sdk, la pausa sobre `Button`. Props públicas iguales. | Unitaria (`data-slot`) y las E2E de teclado de siempre. |
| **P3-1** Las nubes salían a la vez | Los retrasos van en reglas más específicas que el shorthand. | E2E: retrasos de 0, 450 y 900 ms; la última nube acaba a los 4,5 s. |

La galería añade además una fila de lista del tablero (ADR 0011) con la mascota a 16, 20 y 24 px. A 20 y 24 px se leen la cara, la librea y la insignia; a 16 px se lee el tren con cara, pero la insignia de estado es apenas un punto, así que en una fila el estado lo dice el texto, nunca la mascota sola. En lista estrecha la medida baja bajo el título y el título solo corta entre palabras (E2E).
