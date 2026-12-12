# ADR 0014 · Una sola noche operativa, de 12:00 a 12:00 en Guayaquil, para pantallas, API y demo

Estado · Aceptada  
Fecha y responsable · 2026-12-11 01:40 GYE · autora de FECHAS-MEDIANOCHE para la titular T-164  
Ticket · TMP-168 (FECHAS-MEDIANOCHE)

## Contexto

Desde la medianoche del 11-dic fallaban en `main` 11 pruebas de `alta-rapida` y 2 de `tablero-medidas`. Se sospechó que «el día operativo cambió a medianoche». Con el reloj controlado a 22:00, 23:30, 00:30, 03:00, 05:00, 06:00, 09:00 y 14:00:

- Las 11 de `alta-rapida` no dependían de la hora: el estándar de importación (TMP-152, integrado el 10-dic a las 23:04) añadió a `leerPlan` campos del reporte (aviso, PK, cierre, checklist) y dejó la zona opcional; el contrato estricto del alta (`PlanEntradaV2Schema`) rechazaba esos campos vacíos y el formulario dejaba de exigir la zona.
- Las 2 de `tablero-medidas` (Túnel al 200 % a 1280 × 720 y 1024 × 768) fallan igual a las 21:00 con el reloj fijo: son de geometría del tablero, no de fechas.
- Sí había un fallo de fechas en el producto: Cumplimiento abría el período con la fecha civil de hoy, que cambia a medianoche; el resto ya usaba el corte de las 12:00, pero con cinco copias de la fórmula.

## Decisión

- La noche operativa D va de D 12:00 a D+1 12:00 en Guayaquil. Cubre el cierre (23:00), el mantenimiento (23:00–03:30), la comprobación previa y la apertura (05:30), y la entrega, la recepción y la revisión de la mañana.
- La única función es `nocheActual(ahora)` de `packages/dominio/src/conflictos/tiempo.ts` (exportada por `@compufest/dominio`), con `nocheDeInstante` e `inicioNocheUtc` para lo mismo desde un instante o hacia un rango. Pantallas, API y `scripts/demo-sintetica.mjs` la llaman; no se copian fórmulas con `17 * 3_600_000`.
- Se descarta cortar en la apertura (05:30): a las 09:00, «Esta noche» dejaría de mostrar la noche recién entregada, que es la de la demo, y movería trabajos diurnos de una noche a otra a pocas horas de la final.

## Consecuencias

- A las 05:00 y a las 09:00 del 11-dic, tablero, alta rápida, «Esta noche», Cumplimiento y la demo sintética abren la noche del 10. A las 14:00 pasan a la del 11.
- Con `PILAS_NOCHE_DEMO` (la sala con `--noche`), tablero, alta rápida y Cumplimiento usan esa noche y no la del reloj.
- Línea (`GET /noche` sin `fecha`) abre la misma noche que el Tablero aunque esté vacía; ya no salta a la siguiente o a la última noche con trabajos. Esas noches se navegan con el selector y sus flechas (r2, 02:20).
- La noche de la sala viaja con el alcance guardado en el dispositivo (`AlcanceLocal.nocheDemo`): al recargar sin API, el alta sigue proponiendo la noche de la sala, como el Tablero con su copia. Auditar y Riesgo usan también la función común (r2).
- `apps/api/src/rutas/entrega.ts` (`aperturaConfigurada`) aplica la misma regla con su propia fórmula; se cambia a la función común cuando Entrega termine su integración.
- Las pruebas que dependen de la hora fijan el reloj (`page.clock`, `vi.setSystemTime` o `--ahora`).
