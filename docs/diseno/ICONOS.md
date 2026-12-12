# Iconos y botones de Ventana Segura (TMP-32)

**Decisión:** un solo set, **Streamline Core Line (free), CC BY 4.0**: 31 iconos de Streamline (2 adaptados) y 8 propios dibujados en su misma rejilla de 14 px. Atribución obligatoria con enlace. Nunca emojis. Muestra visual: artifact «CompuFest · Iconos y botones» (`docs/diseno/iconos/muestra.html`).

## 1. Por qué este set

1. **Licencia apta para el Metro.** Core está entre los sets de código abierto de Streamline y su licencia CC BY 4.0 permite uso comercial, modificar y redistribuir, también en un repositorio privado entregado a un cliente, con atribución (§2).
2. **Voz de autor, no de plantilla.** Lucide es el set por defecto de shadcn/ui y el más repetido en las apps generadas con IA que verá el jurado. Core trae un dibujo geométrico de rejilla pequeña, coherente con la señalética de «La linterna de túnel», y es el estilo que el propietario eligió.
3. **Legible en el túnel.** Trazo 1 en rejilla de 14 px: a 28 px (2x) da un trazo de 2 px nítido; a 21 px (1,5x) da 1,5 px y queda nítido en pantallas 2x. El grosor se ajusta por CSS (§4).
4. **Coste conocido.** El set gratuito no trae tren de metro, señal ferroviaria, bomba, interestación ni planilla. De los 28 conceptos se dibujan 4 y se adaptan 2; ningún set comparado trae bomba, así que algo había que dibujar de todos modos (§3).

Si la titular prefiere más cobertura con menos dibujo propio, la alternativa es **Tabler (MIT)**: 27 de 28 conceptos, sin atribución visible, a costa de un aspecto más genérico.

## 2. Licencias verificadas (9-dic-2026)

La red del lugar bloquea `streamlinehq.com` (FortiGuard, categoría «Freeware and Software Downloads», con inspección TLS de Fortinet). Las páginas oficiales de licencia se leyeron completas en su espejo oficial de Intercom (`intercom.help/streamlinehq`, certificado válido) y en el repositorio oficial de Streamline en GitHub. Copias de texto en `/var/tmp/COMPUFEST/ICONOS/` (fuera del repo).

| Set | Licencia | Atribución | Fuente | Estado |
| --- | --- | --- | --- | --- |
| Streamline **Core** free (8 estilos, 998 iconos cada uno) | CC BY 4.0 | sí, enlace a streamlinehq.com | License tl;dr + `core/README.md` oficial | **verificada** |
| Streamline **Guidance** (366) | CC BY 4.0 | sí | License tl;dr + `guidance/README.md` | verificada; descartada: pictogramas de señalética sin QR, sincronizar, filtro, Excel ni marca de aprobado |
| Streamline **Freehand** free | contradictoria: el tl;dr no la lista entre las abiertas («Free but not open-source»: atribución y prohibido incrustar el set completo); el README del repositorio dice CC BY 4.0 | sí | License tl;dr; `freehand/README.md`; la ficha del set está bloqueada | no verificada; descartada también por estilo (trazo a mano de grosor variable) |
| Lucide 1.89.0 | ISC (iconos de Feather: MIT) | aviso de copyright en el código | `LICENSE` del paquete | verificada |
| Phosphor core 2.1.1 | MIT | aviso de copyright en el código | `LICENSE` del paquete | verificada |
| Tabler Icons 3.56.0 | MIT | aviso de copyright en el código | `LICENSE` del paquete | verificada |

### Texto literal de Streamline

License tl;dr (<https://help.streamlinehq.com/en/articles/6021970-license-tl-dr>, Vincent Le Moign):

> Open-source sets
> Core free sets (8 styles, 998 icons each)
> Guidance (366 icons )
> […]
> All these sets are licensed under Creative Commons 4.0 licenses.
>
> Free but not open-source sets
> All other free vector sets require attribution (link to our site) and you can't embed a full set into your app (like a Canva style app).

Streamline Free License (<https://help.streamlinehq.com/en/articles/5354376-streamline-free-license>, 25-sep-2026):

> The Streamline Free License allows you to use Streamline's free assets in personal and commercial projects, subject to the attribution requirements and usage limits outlined below.
>
> Attribution is required for all assets used under the Streamline Free License, not just open-source sets.
>
> The link should be easily readable as hyperlink text, like "Free icons from Streamline" or "Free illustrations from Streamline." The link should direct to https://streamlinehq.com.
>
> Web applications and websites: Include a link to our website on all pages where our icons are used (you may place it in your footer). If space is limited, you can put the link on a Credits or About page.
>
> When a set is licensed under CC BY 4.0, this will be explicitly stated in the set description.
>
> Downloads of Free Assets are unlimited. However, usage is limited to the following per project: 50 icons […]
>
> Redistributing our open-source content is encouraged. You can add Streamline's vector SVGs to your software and extend them to your end users. […] Do not squeeze in a 'no-follow' attribute.

Repositorio oficial, `core/README.md` (commit `52d750c`):

> Licensed under the Creative Commons - CC BY 4.0
>
> Share: copy and redistribute the material in any medium or format.
> Adapt: remix, transform, and build upon the material for any purpose, even commercially.
>
> Attribution: You must give appropriate credit and provide a link to the Streamline website (http://streamlinehq.com).

### Atribución exacta

```html
Iconos: <a href="https://streamlinehq.com">Free icons from Streamline</a>
(Core Line, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, modificados).
```

Pie de cada página de Planificación; página «Créditos» enlazada desde el menú en Modo Túnel; README del repositorio. Usamos 31 iconos de Streamline, por debajo del tope de 50 por proyecto. Detalle en [`iconos/LICENCIA.md`](iconos/LICENCIA.md).

## 3. Comparación

Cobertura de los 28 conceptos del encargo (nombres comprobados en los listados de cada paquete):

| Set | Directos | Faltan | Trazo |
| --- | --- | --- | --- |
| **Streamline Core Line (elegido)** | 22 | tren de metro (solo trae alta velocidad), señal, bomba, interestación, planilla; el octágono con barra de Bloqueado | 1 en 14 px, ajustable |
| Lucide (ISC) | 25 | pozo, señal, bomba | 2 en 24 px, ajustable |
| Phosphor (MIT) | 25 | interestación, señal, bomba | relleno; 6 pesos en archivos distintos |
| Tabler (MIT) | 27 | bomba | 2 en 24 px, ajustable |

## 4. Uso

- **Archivos:** `iconos/<id>.svg` (uno por concepto), `iconos/sprite.svg` (símbolos `i-<id>`), `iconos/catalogo.json` (origen y licencia de cada uno).
- **Regenerar:** `node docs/diseno/iconos/construir.mjs <carpeta-originales>`. Descarga del repositorio oficial lo que falte, en el commit fijado, y actualiza también el artifact.
- **En la interfaz:** `<svg class="icono" aria-hidden="true"><use href="#i-conflicto"/></svg>` junto a una palabra. El icono nunca va solo: si el botón solo tiene icono, lleva `aria-label`.
- **Tamaño y trazo** (tokens propuestos; el grosor va en unidades de la rejilla de 14):

| Token | Planificación | Modo Túnel |
| --- | --- | --- |
| `--icono-tam` | 21 px (1,5x) | 28 px (2x) |
| `--icono-trazo` (junto a texto 400) | 1 = 1,5 px | 1 = 2 px |
| `--icono-trazo-medio` (texto 600) | 1.333 = 2 px | 1 = 2 px |
| `--icono-trazo-fuerte` (texto 700) | 1.667 = 2,5 px | 1.25 = 2,5 px |

```css
.icono {
  width: var(--icono-tam); height: var(--icono-tam); flex: none; overflow: visible;
  fill: none; stroke: currentColor; stroke-width: var(--icono-trazo);
  stroke-linecap: round; stroke-linejoin: round;
}
```

- **Estados:** las formas de `DESIGN.md` se mantienen: Conflicto = `conflicto` (triángulo), Bloqueado = `bloqueado` (octágono con barra), Aprobado = `aprobado` (círculo con marca), Pendiente = `pendiente` (círculo discontinuo con reloj). `critico` es el octágono con exclamación y marca la severidad de un hallazgo.

## 5. Botones

**Webs de Streamline: no medidas.** `www.`, `home.` y `support.streamlinehq.com` están bloqueadas en esta red y no se saltó la inspección TLS. Los valores de abajo salen de `DESIGN.md`, `tokens.css`, `MOVIMIENTO.md` y de la skill `better-ui`. Para medir desde otra red (datos del móvil), abrir <https://home.streamlinehq.com>, consola del navegador, pegar:

```js
[...document.querySelectorAll("a,button")].filter(e => e.offsetHeight >= 32 && e.offsetHeight <= 64).slice(0, 12).map(e => { const s = getComputedStyle(e); return { texto: e.innerText.trim().slice(0, 30), alto: e.offsetHeight, relleno: s.padding, radio: s.borderRadius, peso: s.fontWeight, tamano: s.fontSize, fondo: s.backgroundColor, color: s.color, borde: s.border, transicion: s.transition }; })
```

### Valores (Planificación / Túnel)

| Propiedad | Principal | Secundario | Peligro |
| --- | --- | --- | --- |
| Alto mínimo | 48 / **64** px | 44 / **56** px | 44 / **56** px |
| Relleno horizontal | 20 / 24 px; −2 px del lado del icono | 20 / 24 px; −2 px | 19 / 23 px (borde de 2 px) |
| Radio | 10 px (`--radio-md`) | 10 px | 10 px |
| Texto | Atkinson 700, 16 / 20 px, interlínea 1,2 | Atkinson 600 | Atkinson 700 |
| Icono | 21 / 28 px, trazo 2,5 px | 21 / 28 px, trazo 2 px | 21 / 28 px, trazo 2,5 px, octágono |
| Hueco icono-texto | 8 / 12 px | 8 / 12 px | 8 / 12 px |
| Reposo | fondo `acento`, texto `sobre-acento`, borde 1 px `acento-borde` | fondo `superficie`, texto `tinta`, borde 1 px `linea` | fondo `bloqueado-fondo`, texto `bloqueado`, borde 2 px `bloqueado` |
| Hover (solo `@media (hover: hover)`) | fondo `acento-hover` | fondo `superficie-alta` | fondo `bloqueado`, texto `superficie` |
| Foco (`:focus-visible`) | contorno 3 px `foco`, separación 2 px | igual | igual |
| Activo | fondo `acento-hover`, baja 1 px | fondo `superficie-alta`, borde `tinta`, baja 1 px | fondo `bloqueado`, texto `superficie`, baja 1 px |
| No disponible | `aria-disabled="true"` y enfocable; fondo `superficie-alta`, borde 1 px discontinuo `linea`, texto `tinta-suave`; motivo al lado con `aria-describedby` | igual | igual |
| Transición | fondo, borde y color 160 ms `cubic-bezier(0.2, 0, 0, 1)` (`--mov-rapido`); al pulsar 0 ms; con movimiento reducido, nada se mueve | igual | igual |

Reglas: un principal por pantalla («la regla del único amarillo»); peligro para lo que detiene o bloquea (Bloquear entrega, Sin corte de tracción) y nunca a menos de 12 px del principal en Túnel; `-webkit-tap-highlight-color: transparent` y `touch-action: manipulation` en los tres.

### Contraste medido

| Par | Claro | Oscuro y Túnel |
| --- | --- | --- |
| `sobre-acento` / `acento` | 11,70 | 11,70 |
| `sobre-acento` / `acento-hover` | 9,96 | 13,20 |
| `bloqueado` / `bloqueado-fondo` (peligro en reposo) | 5,57 | 6,21 |
| `superficie` / `bloqueado` (peligro en hover y activo) | 7,19 | 6,89 |
| `tinta-suave` / `superficie-alta` (no disponible) | 6,22 | 6,60 |
| `linea` / `superficie-alta` (borde discontinuo) | 3,29 | 3,21 |
| `acento` / `fondo` (borde del principal) | **1,38**: por eso el borde `acento-borde` = `#5f5000` (7,1) | 12,12 |

### Tokens nuevos que propone esta pieza (para `tokens.css`, fuera de esta zona)

```css
:root, [data-tema="claro"] { --color-acento-borde: #5f5000; }
[data-tema="oscuro"], [data-modo="tunel"] { --color-acento-borde: #e8cf3f; }
:root {
  --icono-tam: 21px; --icono-trazo: 1; --icono-trazo-medio: 1.333; --icono-trazo-fuerte: 1.667;
  --boton-alto-principal: 48px; --boton-alto: 44px; --boton-relleno: 20px; --boton-hueco: 8px; --boton-texto: 1rem;
}
[data-modo="tunel"] {
  --icono-tam: 28px; --icono-trazo: 1; --icono-trazo-medio: 1; --icono-trazo-fuerte: 1.25;
  --boton-alto-principal: 64px; --boton-alto: 56px; --boton-relleno: 24px; --boton-hueco: 12px; --boton-texto: 1.25rem;
}
```

El CSS completo de los botones está en `iconos/muestra.html` (bloque «Botones (propuesta TMP-32)»).

## 6. Catálogo

| id | Nombre | Origen (`core/line/…`) | Licencia |
| --- | --- | --- | --- |
| `zona` | Zona | `map-travel/location-pin-3.svg` | CC BY 4.0 |
| `interestacion` | Interestación | propio | propio |
| `pozo` | Pozo | `map-travel/ladder.svg` | CC BY 4.0 |
| `tren` | Tren | propio | propio |
| `energia` | Energía | `images-photography/flash-1.svg` | CC BY 4.0 |
| `corte-traccion` | Corte de tracción | `images-photography/flash-off.svg` | CC BY 4.0 |
| `senal` | Señal | propio | propio |
| `bomba` | Bomba | propio | propio |
| `ventilacion` | Ventilación | `interface-essential/wind-flow-1.svg` | CC BY 4.0 |
| `pci` | PCI (extintor) | `map-travel/fire-extinguisher-sign.svg` | CC BY 4.0 |
| `puerta-emergencia` | Puerta de emergencia | `map-travel/emergency-exit.svg` | CC BY 4.0 |
| `conflicto` | Conflicto | `interface-essential/warning-triangle.svg` | CC BY 4.0 |
| `hallazgo` | Hallazgo | `interface-essential/search-visual.svg` | CC BY 4.0 |
| `critico` | Crítico | `interface-essential/warning-octagon.svg` | CC BY 4.0 |
| `evidencia` | Evidencia (foto) | `images-photography/camera-1.svg` | CC BY 4.0 |
| `qr` | QR | `money-shopping/qr-code.svg` | CC BY 4.0 |
| `sin-red` | Sin red | `computer-devices/wifi-disabled.svg` | CC BY 4.0 |
| `en-cola` | En cola | `mail/inbox-tray-1.svg` | CC BY 4.0 |
| `sincronizado` | Sincronizado | `programming/cloud-check.svg` | CC BY 4.0 |
| `entregar` | Entregar | `interface-essential/upload-box-1.svg` | CC BY 4.0 |
| `recibir` | Recibir | `interface-essential/download-box-1.svg` | CC BY 4.0 |
| `verificar` | Verificar | `interface-essential/shield-check.svg` | CC BY 4.0 |
| `aprobar` | Aprobar | `interface-essential/user-check-validate.svg` | CC BY 4.0 |
| `bloqueado` | Bloqueado | `interface-essential/warning-octagon.svg` | CC BY 4.0, adaptado: barra en lugar de exclamación |
| `exportar` | Exportar | `interface-essential/download-file.svg` | CC BY 4.0 |
| `excel` | Excel | `interface-essential/new-file.svg` | CC BY 4.0, adaptado: rejilla de tabla |
| `filtro` | Filtro | `interface-essential/filter-2.svg` | CC BY 4.0 |
| `rol` | Rol | `interface-essential/user-identifier-card.svg` | CC BY 4.0 |
| `aprobado` | Aprobado | propio | propio |
| `pendiente` | Pendiente | propio | propio |
| `sincronizando` | Sincronizando | `programming/cloud-refresh.svg` | CC BY 4.0 |
| `traspaso` | Traspaso | `money-shopping/business-handshake.svg` | CC BY 4.0 |
| `editar` | Editar | `interface-essential/pencil.svg` | CC BY 4.0 |
| `telefono` | Guardado en el teléfono | `phone/phone-mobile-phone.svg` | CC BY 4.0 |
| `hora` | Hora | `interface-essential/circle-clock.svg` | CC BY 4.0 |
| `checklist` | Checklist | `work-education/task-list.svg` | CC BY 4.0 |
| `herramienta` | Mantenimiento | `interface-essential/wrench.svg` | CC BY 4.0 |
| `atras` | Atrás | propio | propio |
| `siguiente` | Siguiente | propio | propio |
