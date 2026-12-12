# ADR 0005 · Dirección visual v2: tipografía editorial-técnica y movimiento fluido

Estado · Aceptada; color, radios y Newsreader sustituidos por [0010](0010-diseno-v4-pilas-suave.md)  
Fecha y responsable · 2026-12-09 21:58 GYE · titular T-3  
Ticket · TMP-42 (DIRECCION-V2)

## Contexto y decisión

El propietario rechazó la tipografía actual (Atkinson Hyperlegible + Barlow Condensed) y ve la interfaz aún inmadura y genérica. Referencias que pidió: el titular de deskathon.deska.dev (Newsreader 500, medido en `UI-Ayuda/`) y la fluidez de su proyecto DePaso (`UI-Reference-V2/`, no versionado): curva maestra `cubic-bezier(0.22, 1, 0.36, 1)`, píldoras de navegación con fondo compartido que se desliza, resortes para hojas y transiciones direccionales lista → detalle.

Decisión:
- **Tipografía (tres roles):** títulos y cifras grandes en **Newsreader** (variable, óptica, SIL OFL), interfaz y cuerpo en **Geist** (SIL OFL), códigos, horas, contadores y tablas en **Geist Mono** con `tabular-nums`. Todas empaquetadas en local (Fontsource). En Modo Túnel el cuerpo nunca baja de 16 px y Newsreader solo se usa en títulos. Si la verificación de lectura en Túnel falla, el cuerpo vuelve a Atkinson Hyperlegible Next (una línea en `tokens.css`).
- **Movimiento:** se adopta la física de DePaso como base y se integra con `docs/diseno/MOVIMIENTO.md`: curva maestra para todo, resortes (`stiffness 420, damping 34` en píldoras; `380/36` en hojas), cambio de pantalla de 160 ms (opacidad y 6 px), lista → detalle direccional (entra +24 px desde la derecha, vuelve invertido). Librería `motion` (MIT) para `layoutId` y resortes; `prefers-reduced-motion` respetado.
- **Color:** se mantiene la disciplina de un único acento de chaleco para lo accionable y estados con forma + palabra; la pieza DIRECCION-V2 puede afinar superficies (capas tonales mate, vidrio suave solo en superficies flotantes) con contraste medido.

## Consecuencias y evidencia

- Alternativas: Plus Jakarta Sans + DM Sans (DePaso), descartada como titular porque es la combinación más común en interfaces generadas; Inter, descartada por genérica.
- Comprobación: artifact «CompuFest · Dirección visual v2» con antes y después, contraste medido y recorrido de navegación grabado; los cortes heredan por tokens y por `apps/web/src/carcasa/`.
- Reconsiderar si Newsreader se lee mal a distancia en la demo o si `motion` supera 40 KB gzip en la carga inicial.
