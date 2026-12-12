# ADR 0009 · Marca «Pilas» con mascota-tren (sustituye a ADR 0008)

Estado · Aceptada  
Fecha y responsable · 2026-12-09 23:58 GYE · titular T-3  
Ticket · TMP-57 (MARCA-V2)

## Contexto y decisión

El propietario rechazó «Velador» (suena solo nocturno) y pidió una mascota-tren fundida con el logo (`docs/orchestration/audits/idea-feedback-ui-v3-2026-12-09.md`). MARCA-V2 propuso cinco nombres con criterios y búsqueda de choques (`docs/diseno/marca-v2/MARCA-V2.md`).

Decisión: **«Pilas»**. En Ecuador «¡pilas!» es «¡atento!»: describe la actitud del supervisor a cualquier hora, no solo de noche; es corto, local y memorable para un jurado de Quito; y encaja con un tren eléctrico «con las pilas puestas». Lema de trabajo: «Pilas · supervisión del mantenimiento del Metro». Alternativa seria descartada: «Riel» (genérica).
- **Logo:** el tren lleva el nombre en el costado; la caja se estira y conserva nariz, cara, faro, pantógrafo y bogies de la mascota. Versiones clara, oscura y Túnel; icono de app y favicon propios.
- **Mascota:** el mismo tren, con 5 estados animados (`reposo`, `trabajando`, `listo`, `alerta`, `sin-red`) y movimiento reducido; el toggle-tren del Modo Túnel (encendido con vapor / apagado) sale de la misma figura.
- **Metro de Quito:** sin su logotipo. El rojo y el azul de la Línea 1 se resuelven con el concurso de diseño v3 (ADR 0010) con contraste medido por tema: el azul oficial #244376 da 1,78:1 sobre el fondo de Túnel, así que necesita un valor por tema.

## Consecuencias y evidencia

Pendiente del dictamen REV-MARCA-V2 (T-87) para integrar. El nombre vive en una constante (`MARCA_V2`); hay que cambiarlo en el manifiesto, la carcasa, README, PRODUCT y el pitch. Choque de marca: búsqueda rápida, no registral. Reconsiderar si el jurado del Metro lo percibe poco serio en el ensayo de pitch.

## Nota · homónimo (titular, 10-dic 01:30)

MARCA-V3 detectó una app «Pilas!» de estudiantes en Ecuador en Google Play. Se mantiene «Pilas» porque es de otro dominio, es un prototipo de hackathon sin registro de marca y el nombre es una palabra común. En el pitch y en el README se publica siempre con el descriptor de la marca. Si hubiera piloto con la EPMMQ, se revisa el registro de marca antes de publicar.

## Nota · descriptor (10-dic, TMP-146)

El descriptor es «Pilas · supervisión del mantenimiento del Metro». Abarca el mantenimiento a cualquier hora del día. «Esta noche» sigue nombrando el turno de vía.
