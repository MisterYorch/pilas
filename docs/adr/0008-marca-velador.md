# ADR 0008 · Marca: «Velador», mascota y relación con el Metro de Quito

Estado · Sustituida por [ADR 0009](0009-marca-pilas.md) (9-dic 23:58)  
Fecha y responsable · 2026-12-09 22:34 GYE · titular T-3  
Ticket · TMP-45 (MARCA)

## Contexto y decisión

El propietario pidió un nombre menos genérico que «Ventana Segura», un logo cuidado y una mascota al estilo de la de Deska (auditoría `idea-marca-mascota-asistente-2026-12-09.md`). MARCA propuso Velador, Sereno y Relevo, con la actual como control.

Decisión:
- **Nombre: Velador.** En Ecuador el velador es quien cuida de noche; en buena parte de Latinoamérica también es la lámpara de noche, coherente con «La linterna de túnel». Une nombre y mascota (el propio velador, con casco y linterna; la luz vive en el vértice de la V del logotipo). Lema de trabajo: «Velador · supervisión nocturna del mantenimiento».
- **Logotipo y monograma** en Newsreader y Geist ajustados a mano (SIL OFL), versiones clara, oscura y Túnel; icono PWA y favicon propios.
- **Mascota** con 5 estados (`reposo`, `trabajando`, `listo`, `alerta`, `sin-red`), legible a 24 y 64 px, nombre accesible «Velador <estado>», sin movimiento infinito salvo «trabajando» y con `prefers-reduced-motion`.
- **Metro de Quito:** no usamos su logotipo ni su rojo de marca (#e6223d queda a 1,60:1 de nuestro «bloqueado»). La **Línea 1 se dibuja en el azul marino de su diagrama oficial (#244376)**, como guiño fiel y sin chocar con los estados. Corrige la auditoría inicial, que suponía rojo.

## Consecuencias y evidencia

Contraste 16 pares, 0 fallos; `npm run check` verde en la rama de MARCA. Choque de marca: búsqueda rápida sin conflictos evidentes (no es un estudio registral; Vía Libre y Ronda descartados). El nombre cambia en `apps/web/src/marca/marca.ts`, el manifiesto, README, PRODUCT y el pitch; se integra tras DIRECCION-V2 para no pisar la carcasa. Reconsiderar si aparece un conflicto de marca serio.
