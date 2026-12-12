# ADR 0003 · Stack: PWA React + API Node con SQLite, todo local en la laptop

Estado · Aceptada  
Fecha y responsable · 2026-12-09 21:15 GYE · titular T-3  
Ticket · TMP-11 (ESQUELETO)

## Contexto y decisión

Hay unas 35 h hasta el cierre del código (vie 11-dic 08:30). La demo debe correr en vivo con los datos del Metro, que no pueden salir de nuestras máquinas ni publicarse (compromiso 3.2 y 3.3). El Track 3 pide app también móvil, checklists en campo con evidencias, cadena entre tres roles y carga de Excel con avisos. Las investigaciones (síntesis privada v1) piden modo sin conexión en túnel y reglas de conflicto explicables.

Decisión:

- **Monorepo npm workspaces**, TypeScript estricto en todo, Node 22.
  - `packages/dominio`: contratos (tipos y esquemas Zod), motor de reglas de conflicto y de cumplimiento como **funciones puras**. Es el módulo profundo: lo usan la API y la web, y se prueba sin red.
  - `apps/api`: Hono sobre Node + SQLite (`better-sqlite3`), modelo de **eventos append-only** con ids de cliente (`crypto.randomUUID()`), importación de Excel (`exceljs`, MIT), exportación a Excel para Power BI.
  - `apps/web`: React + Vite + `vite-plugin-pwa` (service worker, manifiesto), IndexedDB (`idb`) como cola local sin conexión, UI con `ui-sdk` (ADR 0004).
- **Pruebas**: Vitest (dominio, API, componentes) y Playwright (recorrido E2E, incluido el modo sin red). Script único `npm run check` = lint + tipos + pruebas + guarda de datos.
- **Despliegue de la demo**: la laptop sirve API y web por HTTPS local (certificado de `mkcert` con su CA instalada en el teléfono de la demo), con el teléfono en el hotspot de la laptop. Respaldo: flag de Chrome Android «insecure origins treated as secure» para la IP de la laptop. Nada se publica con datos reales.
- **Datos**: los reales se leen en tiempo de ejecución desde `datos/` (ignorada por Git). En el repo solo hay fixtures **sintéticos** marcados como tales en `fixtures/sinteticos/`. Una guarda en `check` falla si se rastrea un `.xlsx`, `.pdf` o `.csv` fuera de esa carpeta.

## Consecuencias y evidencia

| Alternativa | Por qué no |
| --- | --- |
| Next.js full-stack | Más superficie (SSR, rutas de servidor) sin beneficio para una PWA local; el service worker y el modo sin conexión son más simples con Vite. |
| Solo navegador (sin API) | La cadena mantenedor → operador → supervisor necesita varios dispositivos que compartan estado. |
| Supabase/Firebase u otro backend en la nube | Pondría los datos del Metro en un servicio externo y depende de la red del evento. |
| Power BI o low-code | No cubre la app móvil sin conexión ni las reglas; se exporta a Excel para Power BI en su lugar. |

- Riesgo principal: HTTPS en el teléfono. Se prueba en el esqueleto (propiedad de GO 4) y se ensaya antes de la demo.
- Se puede revertir sin coste hasta que existan cortes verticales; después, cambiar el stack es una puerta de una vía.
- Reconsiderar si el esqueleto no consigue que el teléfono abra la PWA por HTTPS en 30 min de intento.
